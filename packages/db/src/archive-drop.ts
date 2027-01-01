// The owner side of the archive runs (track T11F, T11FS09; docs/design/part-11.md 2.16 as the
// "T11F plan" lines of docs/DECISIONS.md change it). The lifecycle tick copies an old audit month
// into retained files and sets its `platform.archive_runs` row `copied` with the rows per tenant
// (`expected`); `finishArchiveRuns`, called by `pnpm db:parts`, drops the part through
// `dropArchivedPartOn`, which refuses unless the part holds exactly those rows (it counts them
// first, with the rows locked against change, gives its exclusive lock back, and only then asks
// for the parent's lock, so a read that waited for the count finishes instead of stopping it).
// Owner code only: not exported from the package entry, because no app process holds the owner's
// URL.
//
// A tenant deleted since its rows were counted has its certificate and no tenant row: its rows
// were retained by its deletion, so it is taken out of `expected`. This never hides a row: the
// drop then expects none of that tenant and refuses if the part still holds one.
//
// Before the drop the files of the month are looked for in the ops store, once per run: this package
// knows no ops store, so the caller hands the look in (`archiveLook` of `packages/server-admin`).
// Without one nothing is dropped that has a file, and the run stays `copied` (`unseen`), as it does
// when the store cannot be asked. A file that is missing or has another size ends the run `failed`
// with its code, the part attached, and `retryArchiveRun` has the month copied again. A run of no
// rows has no file to look for; one whose part is gone has nothing left to lose.
//
// `cursor` keeps the number of the copy, `attempt`, from the second on (`retryArchiveRun`): the tick
// writes each copy's files under names of their own, so it is never taken out here.
//
// One run is finished by one process: the claim is a lease on the row, and each write after it
// matches only that lease on a `copied` row (as the tick's). Right before the drop the row is
// marked `dropping`. A process that ends between the drop and its note leaves that mark, so the
// next one, finding the part gone, ends the run `done` instead of refusing it. A run whose lease ran
// out sees that its write matched no row and answers `waits` for the other run, which has the row
// now; a run that gives up leaves the mark it found, because the run that set it may still drop the
// part. That the part is gone may be noted by any run while nobody holds the lease.
//
// While a tenant of the database moves (track TS6D), the part holds rows the run has not counted, or
// loses rows it has. The run then waits as for a deletion; `archive-moves.ts` says for which moves,
// and why the two never wait in a circle.
// A sealed credential can be replaced by one of another database, where the part is missing too. So
// the own id of the database is compared with the run's on the connection that drops: another id, or
// none, is an error and the run stays `copied`.
import type postgres from 'postgres';
import { moveNeedsRunSql, runMetMoveEndSql, runWaitsForMoveSql } from './archive-moves.ts';
import { DatedPartsError, type DatedPartsRefusal, dropArchivedPartOn } from './dated-parts.ts';
import { type Env, loadDbEnv } from './env.ts';
import { connect, ownDatabaseId } from './migrate.ts';
import {
  codeSuffix,
  type MigrationTarget,
  ownerTargets,
  TARGET_PROBLEMS,
} from './migrate-targets.ts';
import { pausedDeletionSql, removalBegunSql } from './paused-deletion.ts';
import { DatabasesError } from './registry-write.ts';

/** A month copied into files: its bounds (ISO) and the rows of each tenant that has some. */
export interface ArchivedMonth {
  periodFrom: string;
  periodTo: string;
  expected: Record<string, number>;
}

/** What is wrong with the files of a month, in a sentence that names them. */
export interface ArchiveFault {
  code: 'archive_file_missing' | 'archive_file_size';
  detail: string;
}

/** One statement on the platform database. */
export type PlatformQuery = (
  sql: string,
  params: readonly unknown[],
) => Promise<Record<string, unknown>[]>;

/**
 * Looks for every registered file of a month in the ops store: null when each was found with its
 * registered size. It throws when it cannot tell; that is no fault of a file.
 */
export type LookAtArchive = (
  month: ArchivedMonth,
  query: PlatformQuery,
) => Promise<ArchiveFault | null>;

export interface FinishArchiveRunsOptions {
  /**
   * The variables of the target (`registryEnv`): the migrator's URLs of the platform database and
   * of the tenant databases it names, and the keys of the sealed credentials of the others.
   */
  env: Env;
  /** The time the 13 months are counted back from; default the database's `now()`. */
  now?: Date;
  /** Only runs of these tenant databases; default every one `ownerTargets` answers. */
  databaseIds?: readonly string[];
  /** The look for the files of a run; without it no month that has files is dropped. */
  look?: LookAtArchive | null;
}

/** What became of one `copied` run. */
export type ArchiveRunOutcome = { databaseId: string; part: string } & (
  | { outcome: 'dropped'; rows: number }
  /** The run is `failed` with the code; the part is attached with every row. */
  | { outcome: 'refused'; code: DatedPartsRefusal | ArchiveFault['code']; detail: string | null }
  /** The run stays `copied`: there is no ops store to look for its files in, or it did not answer. */
  | { outcome: 'unseen'; why: 'no_store' }
  | { outcome: 'unseen'; why: 'store_failed'; message: string }
  /** The run stays `copied` for the next owner run. */
  | { outcome: 'waits'; for: 'deletion' | 'move' | 'lock' | 'other_run' }
  /** The run stays `copied`: its database could not be reached, or the like. */
  | { outcome: 'error'; message: string }
);

/** How long a claim holds a run: longer than the count of the largest month. */
const LEASE = '15 minutes';

/**
 * The deletions among the tenants of a run: whether one is open, and which are over. A paused one
 * removes nothing, perhaps for years, and is waited for no more than none. Nor is one that has not
 * come to its line and waits for a move that needs this run to end: it has removed nothing, and
 * cannot pass the line before that move has ended.
 */
async function deletionsOf(
  platform: postgres.Sql,
  databaseId: string,
  part: string,
  tenantIds: string[],
): Promise<{ open: boolean; gone: Set<string> }> {
  const [open] = await platform.unsafe(
    `select exists (select 1 from platform.tenant_operations o
                     where o.kind = 'delete' and o.state in ('queued', 'running')
                       and not ${pausedDeletionSql('o')}
                       and o.tenant_id = any($1::uuid[])
                       and (${removalBegunSql('o')}
                            or not exists (
                              select 1 from platform.archive_runs r
                                join platform.tenant_moves m on ${moveNeedsRunSql('m', 'r')}
                               where r.database_id = $2 and r.part = $3
                                 and m.tenant_id = o.tenant_id))) as open`,
    [tenantIds, databaseId, part],
  );
  const gone = await platform.unsafe(
    `select c.tenant_id::text as id from platform.deletion_certificates c
      where c.tenant_id = any($1::uuid[])
        and not exists (select 1 from platform.tenants t where t.id = c.tenant_id)`,
    [tenantIds],
  );
  return { open: open?.open === true, gone: new Set(gone.map((r) => String(r.id))) };
}

/**
 * Whether the run waits for a move. `countedSince`: the part held other rows than the run expects, which
 * the cleaning of a tenant that the run does not name explains as well, and so does the end of any move
 * of the database since that time, the one of the claim.
 */
async function waitsForMove(
  platform: postgres.Sql,
  databaseId: string,
  part: string,
  countedSince: string | null,
): Promise<boolean> {
  const [run] = await platform.unsafe(
    `select ${runWaitsForMoveSql('r')}
            or ($3::timestamptz is not null and ${runMetMoveEndSql('r', '$3::timestamptz')}) as waits
       from platform.archive_runs r where r.database_id = $1 and r.part = $2`,
    [databaseId, part, countedSince],
  );
  return run?.waits === true;
}

async function partExists(url: string, part: string): Promise<boolean> {
  const owner = connect(url);
  try {
    const [row] = await owner.unsafe('select to_regclass($1) is not null as present', [part]);
    return row?.present === true;
  } finally {
    await owner.end({ timeout: 5 });
  }
}

/** Refuses a database that does not hold the id `databaseId` itself. */
async function requireDatabase(owner: postgres.Sql, databaseId: string): Promise<void> {
  const own = await ownDatabaseId(owner);
  if (own === databaseId.toLowerCase()) return;
  const holds = own === null ? 'no id of its own' : 'the id of another database';
  throw new DatabasesError(`the database its URL reaches holds ${holds}`);
}

/** `sealed`: the URL is that of the registry, so a failure is told without the driver's message. */
async function finishRun(
  platform: postgres.Sql,
  { url, sealed }: { url: string; sealed: boolean },
  databaseId: string,
  part: string,
  now: Date | undefined,
  look: LookAtArchive | null | undefined,
): Promise<ArchiveRunOutcome> {
  const about = { databaseId, part };
  const [claimed] = await platform.unsafe(
    `update platform.archive_runs set lease_until = now() + interval '${LEASE}'
      where database_id = $1 and part = $2 and state = 'copied'
        and (lease_until is null or lease_until < now())
      returning lease_until::text as lease, now()::text as since, expected,
                cursor ? 'dropping' as dropping, period_from, period_to`,
    [databaseId, part],
  );
  if (!claimed) return { ...about, outcome: 'waits', for: 'other_run' };
  const mine = 'lease_until = $3::timestamptz';
  /** Whether the row was still this run's and was written. */
  const write = async (
    set: string,
    params: (string | null)[] = [],
    whose = mine,
  ): Promise<boolean> => {
    const written = await platform.unsafe(
      `update platform.archive_runs set ${set}
        where database_id = $1 and part = $2 and state = 'copied' and (${whose})
        returning part`,
      [databaseId, part, String(claimed.lease), ...params],
    );
    return written.length === 1;
  };
  const release = () =>
    write(
      claimed.dropping === true
        ? 'lease_until = null'
        : `lease_until = null, cursor = cursor - 'dropping'`,
    );
  const end = (state: 'done' | 'failed', code: string | null, whose?: string) =>
    write(
      `state = $4, error_code = $5, finished_at = coalesce($6::timestamptz, now()),
       lease_until = null, cursor = cursor - 'dropping'`,
      [state, code, now ? now.toISOString() : null],
      whose,
    );
  /** Notes that the part is gone; whether the run is `done`, by this run or by another one. */
  const endDropped = async (): Promise<boolean> => {
    if (await end('done', null, `${mine} or lease_until is null or lease_until < now()`)) {
      return true;
    }
    const [row] = await platform.unsafe(
      'select state from platform.archive_runs where database_id = $1 and part = $2',
      [databaseId, part],
    );
    return row?.state === 'done';
  };
  const lost = { ...about, outcome: 'waits', for: 'other_run' } as const;

  try {
    const expected = (claimed.expected ?? {}) as Record<string, number>;
    const tenantIds = Object.keys(expected);
    const before = await deletionsOf(platform, databaseId, part, tenantIds);
    if (before.open) {
      // Its rows may be half purged.
      await write('lease_until = null');
      return { ...about, outcome: 'waits', for: 'deletion' };
    }
    if (await waitsForMove(platform, databaseId, part, null)) {
      await write('lease_until = null');
      return { ...about, outcome: 'waits', for: 'move' };
    }
    const want = Object.fromEntries(
      Object.entries(expected).filter(([tenant]) => !before.gone.has(tenant)),
    );
    // Right before the drop, and not once the part is gone: that only has to be noted.
    if (Object.keys(want).length > 0 && (await partExists(url, part))) {
      if (!look) {
        await write('lease_until = null');
        return { ...about, outcome: 'unseen', why: 'no_store' };
      }
      let fault: ArchiveFault | null;
      try {
        fault = await look(
          {
            periodFrom: new Date(claimed.period_from).toISOString(),
            periodTo: new Date(claimed.period_to).toISOString(),
            expected: want,
          },
          (sql, params) => platform.unsafe(sql, params as string[]),
        );
      } catch (e) {
        await write('lease_until = null');
        const message = e instanceof Error ? e.message : String(e);
        return { ...about, outcome: 'unseen', why: 'store_failed', message };
      }
      if (fault) {
        if (!(await end('failed', fault.code))) return lost;
        return { ...about, outcome: 'refused', ...fault };
      }
      // The look asks the store for every file, which takes its time: a move may have begun meanwhile.
      if (await waitsForMove(platform, databaseId, part, null)) {
        await write('lease_until = null');
        return { ...about, outcome: 'waits', for: 'move' };
      }
    }
    if (!(await write(`cursor = cursor || '{"dropping": true}'`))) return lost;
    let rows: number;
    try {
      const owner = connect(url);
      try {
        if (sealed) await requireDatabase(owner, databaseId);
        ({ rows } = await dropArchivedPartOn(owner, { part, expected: want, now }));
      } finally {
        await owner.end({ timeout: 5 });
      }
    } catch (e) {
      if (!(e instanceof DatedPartsError)) throw e;
      if (e.code === 'lock_timeout') {
        await release();
        return { ...about, outcome: 'waits', for: 'lock' };
      }
      if (e.code === 'unexpected_rows') {
        // A deletion that began after the look above purged rows: it is waited for as any other.
        const after = await deletionsOf(platform, databaseId, part, tenantIds);
        if (after.open || after.gone.size > before.gone.size) {
          await release();
          return { ...about, outcome: 'waits', for: 'deletion' };
        }
        // So is a move that began to copy after it, or that ended while the rows were counted.
        if (await waitsForMove(platform, databaseId, part, String(claimed.since))) {
          await release();
          return { ...about, outcome: 'waits', for: 'move' };
        }
      }
      const droppedBefore =
        e.code === 'not_archive_part' &&
        claimed.dropping === true &&
        !(await partExists(url, part));
      if (!droppedBefore) {
        if (!(await end('failed', e.code))) return lost;
        return { ...about, outcome: 'refused', code: e.code, detail: e.detail };
      }
      rows = Object.values(want).reduce((sum, n) => sum + n, 0);
    }
    return (await endDropped()) ? { ...about, outcome: 'dropped', rows } : lost;
  } catch (e) {
    // The mark stays: whether the drop was committed may be unknown.
    await write('lease_until = null').catch(() => {});
    const message = e instanceof Error ? e.message : String(e);
    return {
      ...about,
      outcome: 'error',
      message:
        sealed && !(e instanceof DatabasesError)
          ? `the run could not be finished${codeSuffix(e)}`
          : message,
    };
  }
}

/**
 * Drops the part of every `copied` archive run of the databases the migrator visits
 * (`ownerTargets`: the environment's and those of the registry in use; runs of other databases are
 * left alone), the oldest month first, and answers what became of each. The run of a database
 * without a URL is an `error` and stays as it is; it holds up no other. A run waits (stays `copied`)
 * while a tenant of its `expected` has an open deletion (not a paused one), while a tenant moves from
 * or to its database (`archive-moves.ts`), a lock is refused or its files cannot be looked for
 * (`unseen`); it ends `failed` with the refusal's code when a file is not there whole or the drop
 * refuses, the part staying attached.
 */
export async function finishArchiveRuns(
  options: FinishArchiveRunsOptions,
): Promise<ArchiveRunOutcome[]> {
  const { platformUrl, tenantUrls } = loadDbEnv('migrator', options.env);
  const only = options.databaseIds?.map((id) => id.toLowerCase());
  const targets = new Map(
    (await ownerTargets(options.env))
      .filter(({ id }) => !only || only.includes(id))
      .map((target) => [target.id, target]),
  );
  const platform = connect(platformUrl);
  try {
    const [table] = await platform.unsafe(
      `select to_regclass('platform.archive_runs') is not null
              and to_regclass('platform.tenant_moves') is not null as present`,
    );
    // A platform database not migrated to this release yet: its runs wait for the migration.
    if (table?.present !== true) return [];
    const runs = await platform.unsafe(
      `select database_id, part from platform.archive_runs
        where state = 'copied' and lower(database_id) = any($1::text[])
        order by database_id, period_from, part`,
      [[...targets.keys()]],
    );
    const out: ArchiveRunOutcome[] = [];
    for (const run of runs) {
      const databaseId = String(run.database_id);
      const part = String(run.part);
      const id = databaseId.toLowerCase();
      const { url, problem } = targets.get(id) as MigrationTarget;
      if (url === null) {
        const message = TARGET_PROBLEMS[problem ?? 'no_credential'];
        out.push({ databaseId, part, outcome: 'error', message });
        continue;
      }
      const reached = { url, sealed: !Object.hasOwn(tenantUrls, id) };
      out.push(await finishRun(platform, reached, databaseId, part, options.now, options.look));
    }
    return out;
  } finally {
    await platform.end({ timeout: 5 });
  }
}

/**
 * The `copied` runs `finishArchiveRuns` leaves alone without a word because their database is not
 * one the migrator visits (`ownerTargets`): `env` has no URL of it, and the registry does not know
 * it or has it out of use (`disabled` after the month was copied, say). The oldest month of each
 * database first: `pnpm db:parts` names them.
 */
export async function unreachedArchiveRuns(
  env: Env,
): Promise<{ databaseId: string; part: string }[]> {
  const visited = (await ownerTargets(env)).map(({ id }) => id);
  const platform = connect(loadDbEnv('migrator', env).platformUrl);
  try {
    const [table] = await platform.unsafe(
      `select to_regclass('platform.archive_runs') is not null as present`,
    );
    if (table?.present !== true) return [];
    const runs = await platform.unsafe(
      `select database_id, part from platform.archive_runs
        where state = 'copied' and lower(database_id) <> all($1::text[])
        order by database_id, period_from, part`,
      [visited],
    );
    return runs.map((r) => ({ databaseId: String(r.database_id), part: String(r.part) }));
  } finally {
    await platform.end({ timeout: 5 });
  }
}

/**
 * Puts a `failed` run back to `queued` with nothing copied, so the next ticks copy its month again
 * and the next owner run drops it. False when there is no such failed run.
 *
 * The next copy gets the next number (`cursor.attempt`; the first copy has none), because the tick
 * names its files by it: this one statement is all that gives a number, and only to a `failed` run,
 * so every worker of one copy reads the same number and no two copies ever have the same. A run that
 * code from before the numbers ended has lost its own, so the next one is also over every number
 * registered for the month and a tenant of the run. A run that failed before it had copied anything
 * has no file and keeps its number.
 */
export async function retryArchiveRun(options: {
  env: Env;
  databaseId: string;
  part: string;
}): Promise<boolean> {
  const platform = connect(loadDbEnv('migrator', options.env).platformUrl);
  try {
    const rows = await platform.unsafe(
      `update platform.archive_runs
          set state = 'queued', expected = '{}', error_code = null,
              cursor = case when expected = '{}' and cursor - 'dropping' = '{}' then '{}'
                            else jsonb_build_object(
                              'attempt', 1 + greatest(coalesce((cursor ->> 'attempt')::int, 1), (
                                select max(substring(a.object_key
                                             from '-archive-([0-9]{1,6})[.]jsonl')::int)
                                  from platform.retained_archives a
                                 where a.kind = 'audit' and a.source = 'archive'
                                   and a.period_from = archive_runs.period_from
                                   and a.period_to = archive_runs.period_to
                                   and expected ? a.tenant_id::text))) end,
              lease_until = null, copied_at = null, finished_at = null
        where lower(database_id) = lower($1) and part = $2 and state = 'failed'
        returning part`,
      [options.databaseId, options.part],
    );
    return rows.length === 1;
  } finally {
    await platform.end({ timeout: 5 });
  }
}
