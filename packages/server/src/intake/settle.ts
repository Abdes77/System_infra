// One end for every run (docs/design/part-40-core.md C3, C11 and 5.4; autobuild/SPEC.md Q40.116):
// what each row of the ledger (`tenant.intake_writes`) became, and with it the links, so that the
// next import knows every record that was written, however the run ended.
//
// Settling records what happened. It asks the history of the records (`writtenBy`), nothing of a
// person's rights, and answers numbers only, to jobs only. It works at any time later: after the
// command log forgot the ids and after staging was cleaned.
//
// Audit entries and events hold ids, codes and numbers; the ids of a source may be e-mail addresses.
import { type Actor, commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import { RUN_LIMIT_MS } from '@erp/jobs';
import { untouchedSince, WRITTEN_BY_MAX, writtenBy } from '@erp/records';
import { SLICE_MS } from '../limits/bulk.ts';
import { change, type RunState, runChanged, UUID } from './store.ts';

/** A row of the ledger: a write a run asked for, and what became of it. */
export interface LedgerRow {
  commandId: string;
  /** From 1 in the order of the hand-over. */
  seq: number;
  /** The `tenant.imports` row it was handed over with, and its line there; null in passes 3 and 4. */
  importId: string | null;
  line: number | null;
  /** Where the row stood in staging. A later collect may have put another one there. */
  objectNo: number;
  rowNo: number;
  /** 1 the row, 2 its references to its own object, 3 owner or person field, 4 files. */
  pass: number;
  typeId: string;
  recordId: string;
  sourceObject: string;
  sourceKey: string;
  state: 'open' | 'handed' | 'written' | 'refused' | 'undone' | 'kept';
  action: 'create' | 'update' | null;
  version: number | null;
  undoCommandId: string | null;
  keptReason: string | null;
}
/** A row of the ledger the history knows. */
export type WrittenRow = LedgerRow & { action: 'create' | 'update'; version: number };

/** A staged row that is still the one the ledger names. */
export interface StagedRow {
  commandId: string;
  sourceObject: string;
  sourceKey: string;
  objectNo: number;
  rowNo: number;
  columns: string[];
  cells: (string | null)[];
  /** What the source says; null for files. As the database writes it: a `Date` loses microseconds. */
  sourceChangedAt: string | null;
}
type Known = { contentHash: string | null; sourceOwner: string | null };
/**
 * What only the caller can work out of staged rows, by command id: the hash of the handed cells and
 * the owner at the source. Called inside the transaction. A row it leaves out gets neither: a null
 * hash makes the next import write the record again.
 */
export type KnownOf = (rows: readonly StagedRow[]) => Promise<ReadonlyMap<string, Known>>;

export interface SettleOptions {
  /** The clock the slice is measured with, in milliseconds; default `Date.now`. */
  clock?: () => number;
  /** The work of one call in milliseconds; default `SLICE_MS`. */
  sliceMs?: number;
  /** Default: hash and owner stay null. */
  knownOf?: KnownOf;
}

/**
 * How long after its cancel an import may still write. A cancel sets the status at once, while the
 * slice of `records.import` at work looks at it only when it begins and when it ends. The runner
 * cuts a slice off after `RUN_LIMIT_MS`; the rest is for the row it is writing then.
 */
export const CANCELLED_WRITES_MS = RUN_LIMIT_MS + 10_000;

const COLUMNS = `w.command_id::text as "commandId", w.seq::float8 as seq,
  w.import_id::text as "importId", w.line, w.object_no as "objectNo", w.row_no as "rowNo", w.pass,
  w.type_id::text as "typeId", w.record_id::text as "recordId", w.source_object as "sourceObject",
  w.source_key as "sourceKey", w.state, w.action, w.written_version as version,
  w.undo_command_id::text as "undoCommandId", w.kept_reason as "keptReason"`;

/** The last row of the page before. */
type After = Pick<LedgerRow, 'seq' | 'commandId'> | undefined;
const AFTER = '($3::bigint is null or (w.seq, w.command_id) > ($3::bigint, $4::uuid))';

/** A page of a run's ledger in the order of the hand-over; `after` is the last row of the page before. */
export async function ledgerOf(
  db: TenantDb,
  runId: string,
  page: { after?: After; limit?: number } = {},
): Promise<LedgerRow[]> {
  if (!UUID.test(runId)) return [];
  return db.read((tx) =>
    tx.query<LedgerRow & Record<string, unknown>>(
      `select ${COLUMNS} from tenant.intake_writes w
        where w.tenant_id = $1::uuid and w.run_id = $2::uuid and ${AFTER}
        order by w.seq, w.command_id limit $5::int`,
      [
        tx.tenantId,
        runId,
        page.after?.seq ?? null,
        page.after?.commandId ?? null,
        page.limit ?? WRITTEN_BY_MAX,
      ],
    ),
  );
}

type Unsettled = LedgerRow & {
  projectId: string;
  /** Its import was cancelled a moment ago and may still write the row. */
  waits: boolean;
};

/**
 * The next rows without an end whose write is over: with an import, once that is neither queued nor
 * running, or gone; without one, once the run itself is not active.
 */
const unsettledOf = (db: TenantDb, runId: string, after: After): Promise<Unsettled[]> =>
  db.read((tx) =>
    tx.query<Unsettled & Record<string, unknown>>(
      `select ${COLUMNS}, r.project_id::text as "projectId",
              (i.status = 'cancelled' and coalesce(i.finished_at, i.created_at)
                 > now() - $6::int * interval '1 millisecond') is true as waits
         from tenant.intake_writes w
         join tenant.intake_runs r on r.tenant_id = w.tenant_id and r.id = w.run_id
         left join tenant.imports i on i.tenant_id = w.tenant_id and i.id = w.import_id
        where w.tenant_id = $1::uuid and w.run_id = $2::uuid and ${AFTER}
          and w.state in ('open', 'handed')
          and case when w.import_id is null then r.state not in ('queued', 'running', 'paused')
                   else i.id is null or i.status not in ('queued', 'running') end
        order by w.seq, w.command_id limit $5::int`,
      [
        tx.tenantId,
        runId,
        after?.seq ?? null,
        after?.commandId ?? null,
        WRITTEN_BY_MAX,
        CANCELLED_WRITES_MS,
      ],
    ),
  );

/** The rows of `rows` the history knows, in their order; asked in the caller's transaction. */
async function writtenOf(tx: TenantWriteTx, rows: readonly LedgerRow[]): Promise<WrittenRow[]> {
  const found = new Map<string, { version: number; action: 'create' | 'update' }>();
  for (const typeId of new Set(rows.map((row) => row.typeId))) {
    const writes = rows.filter((row) => row.typeId === typeId);
    for (const [id, write] of await writtenBy({ read: (fn) => fn(tx) }, typeId, writes))
      found.set(id, write);
  }
  return rows.flatMap((row) => {
    const write = found.get(row.commandId);
    return write ? [{ ...row, ...write }] : [];
  });
}

/**
 * Writes `result` on the staged rows of `rows` and answers those that are still known. A place in a
 * table proves nothing, since a new collect puts other rows there: the row counts only when the key
 * of its table and its own key are the ledger's, in a table that is ready (a restore leaves tables
 * of another time behind, `stale`). A row that already has a result does not become `skipped`.
 */
async function setResults(
  tx: TenantWriteTx,
  projectId: string,
  rows: readonly LedgerRow[],
  resultOf: (row: LedgerRow) => 'created' | 'updated' | 'skipped',
): Promise<StagedRow[]> {
  // Pass 1 is the row itself; the later passes add to a record whose row has its result.
  const own = rows.filter((row) => row.pass === 1);
  if (own.length === 0) return [];
  return tx.query<StagedRow & Record<string, unknown>>(
    `update tenant.intake_rows r
        set result = g.result,
            reason = case when g.result = 'skipped' then 'not_reached' else r.reason end
       from unnest($3::uuid[], $4::int[], $5::int[], $6::text[], $7::text[], $8::text[])
              as g(command_id, object_no, row_no, source_object, source_key, result)
       join tenant.intake_objects o on o.tenant_id = $1::uuid and o.project_id = $2::uuid
        and o.object_no = g.object_no and o.object_key = g.source_object and o.state = 'ready'
      where r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.object_no = g.object_no
        and r.row_no = g.row_no and r.source_key = g.source_key
        and (g.result <> 'skipped' or r.result is null)
      returning g.command_id::text as "commandId", g.source_object as "sourceObject",
                r.source_key as "sourceKey", r.object_no as "objectNo", r.row_no as "rowNo",
                o.columns, r.cells, r.source_changed_at::text as "sourceChangedAt"`,
    [
      tx.tenantId,
      projectId,
      own.map((row) => row.commandId),
      own.map((row) => row.objectNo),
      own.map((row) => row.rowNo),
      own.map((row) => row.sourceObject),
      own.map((row) => row.sourceKey),
      own.map(resultOf),
    ],
  );
}

/** A link as its row holds it. */
export type Link = {
  source_object: string;
  source_key: string;
  type_id: string;
  record_id: string;
  record_version: number;
  content_hash: string | null;
  source_owner: string | null;
  source_changed_at: string | null;
  run_id: string;
};
const keyOf = (object: string, key: string): string => JSON.stringify([object, key]);

/**
 * Inserts or moves the links of `rows`, in the caller's transaction, which holds the project's
 * lock: `move` gives the link of a row as it is to be, from the one there is, or nothing when that
 * one stays. The rows come in the order of their writes: a second one of the same key sees what the
 * first made of the link.
 */
export async function moveLinks<Row extends Pick<LedgerRow, 'sourceObject' | 'sourceKey'>>(
  tx: TenantWriteTx,
  projectId: string,
  rows: readonly Row[],
  move: (row: Row, link: Link | undefined) => Link | undefined,
): Promise<void> {
  if (rows.length === 0) return;
  const present = await tx.query<Link>(
    `select l.source_object, l.source_key, l.type_id::text as type_id,
            l.record_id::text as record_id, l.record_version, l.content_hash, l.source_owner,
            l.source_changed_at::text as source_changed_at, l.run_id::text as run_id
       from tenant.intake_links l
      where l.tenant_id = $1::uuid and l.project_id = $2::uuid
        and (l.source_object, l.source_key) in (select * from unnest($3::text[], $4::text[]))
        for update`,
    [tx.tenantId, projectId, rows.map((r) => r.sourceObject), rows.map((r) => r.sourceKey)],
  );
  const links = new Map(present.map((l) => [keyOf(l.source_object, l.source_key), l]));
  const moved = new Map<string, Link>();
  for (const row of rows) {
    const key = keyOf(row.sourceObject, row.sourceKey);
    const link = move(row, links.get(key));
    if (!link) continue;
    links.set(key, link);
    moved.set(key, link);
  }
  if (moved.size === 0) return;
  // A restore between the write and now raised the record's version, with no row in the history: the
  // link of a record nobody wrote after it goes along, as `intake.stop` does for the settled ones.
  const all = [...moved.values()];
  const untouched = await untouchedSince(
    tx,
    all.map((l) => ({ typeId: l.type_id, recordId: l.record_id, version: l.record_version })),
  );
  const lifted = all.map((l, i) => ({ ...l, record_version: untouched[i] ?? l.record_version }));
  await tx.query(
    `insert into tenant.intake_links
       (tenant_id, project_id, source_object, source_key, type_id, record_id, record_version,
        content_hash, source_owner, source_changed_at, run_id)
     select $1::uuid, $2::uuid, source_object, source_key, type_id, record_id, record_version,
            content_hash, source_owner, source_changed_at, run_id
       from jsonb_populate_recordset(null::tenant.intake_links, $3::jsonb)
     on conflict (tenant_id, project_id, source_object, source_key) do update
        set record_version = excluded.record_version, content_hash = excluded.content_hash,
            source_owner = excluded.source_owner, source_changed_at = excluded.source_changed_at,
            run_id = excluded.run_id`,
    [tx.tenantId, projectId, JSON.stringify(lifted)],
  );
}

/** Inserts or moves the links of written rows, which come in the order they were handed over. */
async function setLinks(
  tx: TenantWriteTx,
  run: { projectId: string; runId: string },
  rows: readonly WrittenRow[],
  knownOf: KnownOf | undefined,
  staged: readonly StagedRow[],
): Promise<void> {
  const changedAt = new Map(staged.map((row) => [row.commandId, row.sourceChangedAt]));
  const known: ReadonlyMap<string, Known> =
    knownOf && staged.length > 0 ? await knownOf(staged) : new Map();
  await moveLinks(tx, run.projectId, rows, (row, link) => {
    // What the row itself brings; the later passes only add to the same record.
    const own = row.pass === 1 && {
      run_id: run.runId,
      content_hash: known.get(row.commandId)?.contentHash ?? null,
      source_owner: known.get(row.commandId)?.sourceOwner ?? null,
      source_changed_at: changedAt.get(row.commandId) ?? null,
    };
    if (!link) {
      if (!own) return undefined;
      return {
        source_object: row.sourceObject,
        source_key: row.sourceKey,
        type_id: row.typeId,
        record_id: row.recordId,
        record_version: row.version,
        ...own,
      };
    }
    // The link of another record stays, and so does one that already tells of a later write.
    if (link.type_id !== row.typeId || link.record_id !== row.recordId) return undefined;
    if (row.version < link.record_version) return undefined;
    // Any other step leaves the version behind the record's: a change made here still shows.
    const next = row.version === link.record_version + 1;
    if (!next && !own) return undefined;
    return { ...link, ...(next && { record_version: row.version }), ...own };
  });
}

/**
 * The one place where rows of the ledger become `written`: the ledger, the result of the staged
 * rows and the links, in the caller's transaction, which holds the project's lock and that of the
 * rows. `rows` come in the order they were handed over. What else has to follow a written row in
 * the same commit is called from here.
 */
export async function afterWritten(
  tx: TenantWriteTx,
  run: { projectId: string; runId: string },
  rows: readonly WrittenRow[],
  knownOf?: KnownOf,
): Promise<void> {
  if (rows.length === 0) return;
  await tx.query(
    `update tenant.intake_writes w
        set state = 'written', action = g.action, written_version = g.version
       from unnest($2::uuid[], $3::text[], $4::int[]) as g(command_id, action, version)
      where w.tenant_id = $1::uuid and w.command_id = g.command_id`,
    [
      tx.tenantId,
      rows.map((row) => row.commandId),
      rows.map((row) => row.action),
      rows.map((row) => row.version),
    ],
  );
  const staged = await setResults(tx, run.projectId, rows, (row) =>
    row.action === 'create' ? 'created' : 'updated',
  );
  await setLinks(tx, run, rows, knownOf, staged);
}

/** Rows no write was made for: `refused`, their staged rows skipped as `not_reached`, no link. */
async function setRefused(
  tx: TenantWriteTx,
  projectId: string,
  rows: readonly LedgerRow[],
): Promise<void> {
  if (rows.length === 0) return;
  await tx.query(
    `update tenant.intake_writes set state = 'refused'
      where tenant_id = $1::uuid and command_id = any($2::uuid[])`,
    [tx.tenantId, rows.map((row) => row.commandId)],
  );
  await setResults(tx, projectId, rows, () => 'skipped');
}

/** Settles one page of rows in one commit; a row somebody else settled or handed over again is left. */
async function settleBatch(
  db: TenantDb,
  actor: Actor,
  run: { projectId: string; runId: string },
  rows: readonly LedgerRow[],
  knownOf: KnownOf | undefined,
): Promise<{ written: number; refused: number }> {
  const { counts } = await commitChange(db, {
    ...change(actor, 'run.settle', 'run', run.runId),
    authorize: async () => {},
    apply: async (tx) => {
      // The project first, as every writer of the intake. Settling is no use of the project:
      // `touched_at`, from which the days of its raw data count, stays.
      await tx.query(
        `select 1 from tenant.intake_projects
          where tenant_id = $1::uuid and id = $2::uuid for update`,
        [tx.tenantId, run.projectId],
      );
      const [now] = await tx.query<{ state: RunState }>(
        'select state from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid',
        [tx.tenantId, run.runId],
      );
      const locked = await tx.query<{ id: string; import_id: string | null }>(
        `select command_id::text as id, import_id::text as import_id from tenant.intake_writes
          where tenant_id = $1::uuid and command_id = any($2::uuid[])
            and state in ('open', 'handed')
          for update`,
        [tx.tenantId, rows.map((row) => row.commandId)],
      );
      const importOf = new Map(locked.map((row) => [row.id, row.import_id]));
      const mine = (row: LedgerRow) => importOf.get(row.commandId) === row.importId;
      const ours = rows.filter(mine);
      // Their writes were over when the rows were read, so what the history lacks now it will never
      // have. Asked in here, where no restore can come between: one takes writes back.
      const done = await writtenOf(tx, ours);
      const known = new Set(done.map((row) => row.commandId));
      const not = ours.filter((row) => !known.has(row.commandId));
      await afterWritten(tx, run, done, knownOf);
      await setRefused(tx, run.projectId, not);
      return {
        state: now?.state ?? 'failed',
        counts: { written: done.length, refused: not.length },
      };
    },
    audit: (settled) => ({ ...run, ...settled.counts }),
    events: ({ state }) => [runChanged(run.projectId, run.runId, state)],
  });
  return counts;
}

/**
 * Gives every row of a run's ledger that is `open` or `handed` its end, `written` or `refused`, once
 * its write is over (`unsettledOf`), 1,000 rows a commit, for as long as a slice lasts. Rows of an
 * import still at work are left as they are. A second call, or two at once, change nothing twice.
 * For a run that ends or has ended: one that goes on hands its `open` rows over again.
 *
 * `done: false` means: call again. When it comes with nothing written and nothing refused, the rows
 * left are those of an import cancelled less than `CANCELLED_WRITES_MS` ago: call again in some
 * seconds, and take nothing for not written until then.
 */
export async function settleRun(
  db: TenantDb,
  actor: Actor,
  runId: string,
  options: SettleOptions = {},
): Promise<{ done: boolean; written: number; refused: number }> {
  const { clock = Date.now, sliceMs = SLICE_MS, knownOf } = options;
  const total = { written: 0, refused: 0 };
  if (!UUID.test(runId)) return { done: true, ...total };
  const started = clock();
  let waiting = false;
  let after: After;
  for (;;) {
    const page = await unsettledOf(db, runId, after);
    const over = page.filter((row) => !row.waits);
    if (over.length < page.length) waiting = true;
    const [first] = over;
    if (first) {
      const run = { projectId: first.projectId, runId };
      const settled = await settleBatch(db, actor, run, over, knownOf);
      total.written += settled.written;
      total.refused += settled.refused;
    }
    if (page.length < WRITTEN_BY_MAX) return { done: !waiting, ...total };
    if (clock() - started >= sliceMs) return { done: false, ...total };
    after = page.at(-1);
  }
}
