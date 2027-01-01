// The swap of a real tenant restore (docs/design/part-38.md §2.1, §2.2, §2.6, §2.10, §2.14, §3.2,
// §4.4; TRST1S06): one `commitChange` on the tenant's database as the admin role, the requesting
// staff member as actor, action `tenant.restore.applied`, object the run. Its `apply`, in order:
// 1. takes a lock of the run for the transaction (a second worker that finds it taken stops, and the
//    run is resumed: `swap_running`) and looks for the run's `tenant.restore.applied`
//    entry: when there is one, the swap committed before a stop, nothing is done again and the
//    run goes on from that entry (a swap never runs twice). Then it asks the run row whether the run
//    is still this worker's to swap: whoever ends the run holds the same lock while it writes that
//    (`decideSwap`), so a swap and an end of the run never both happen;
// 2. takes the tenant's records lock, which every write of an app role holds shared, exclusively:
//    writes under way commit first and are rewound with the rest, later ones wait for the swap.
//    Then it reads what is in force: the greatest live configuration version (and the draft's
//    revision), the greatest version per table with one (versions.ts), and what each replay hook
//    asks for in its step `before`. It also asks again what would give a right back (review.ts) and
//    who would come back or be the owner (access.ts): anything the start did not confirm ends the
//    run `access_review_required` (or `no_owner_after`) with nothing changed;
// 3. locks the tenant's rows of every table the manifest marks `lockBeforeSwap` (the rows other
//    writers of the tenant serialize on), so such a writer either committed before any row is
//    replaced, and is rewound with the rest, or waits until the swap has committed. Then it
//    calls the owner function `tenant_fn.restore_swap` (`RESTORE_SWAP_SQL`): the tenant's rows of
//    every `restore` table that exists live, and of every `guard` table the function's rule does
//    not leave alone, are replaced by the staged rows, the staged `counter` rows are merged to the
//    greater value of each named column, the stage is deleted. The function takes only the tables
//    its rule lets through (`tenant_fn.rule_of_restore`, migration 3811) and never writes the
//    `guard` table `storage_state`, a document table or the payments (3815, 3816): it compares the
//    staged rows with the live ones and raises `changed_since:<table>` before it deletes anything when they differ (the
//    check phase's guard could not see a change made after it). The record layout (design part-02 2.15) is also
//    checked around it, under the shared tenant lock every write holds, so the copy engine cannot
//    begin or flip meanwhile: refused `records_copying` when the tenant's records are being moved,
//    and `changed_since:storage_state` when the layout after the rows were replaced is not the one
//    before. For the same reason every `guard` table must still hold the snapshot's rows, and the
//    same rows after the swap as before it, else the run is refused `changed_since:<table>`: an
//    invoice posted after the check is never lost;
//    Records that stay deleted (deleted.ts) are deleted again before anything counts them;
// 4. the built-in replay step `records.versions.raise` (versions.ts): every replaced row that carries
//    a version a client can hold gets one above all the tenant ever had, so a save based on what
//    was read before the swap is refused;
//    then the built-in replay step `config.republish`: the restored published configuration becomes a
//    new version above the greatest live one, so a version number a cache keys on never comes
//    back with another document (the loader caches by version);
//    Then the built-in replay step `records.imports.stop`: every CSV import the restore leaves
//    `queued` or `running` becomes `failed` (`finished_at` now, an error `restored`) and its
//    chunks are deleted, because `tenant.command_log` is kept and a resumed import would skip the
//    rows whose commands were claimed after the restore point;
//    Then the built-in replay step `records.totals.rebuild` (track TS9B): every stored total of the
//    tenant that is kept up to date is replaced by a new one, built from the restored records after
//    the swap. It waits for the tenant's lock on them, so it runs before step 5: a job that holds
//    the lock may have closed its own event, and nothing here may hold an event it waits for. Nor
//    may step 5 wait for the event of a job that waits for the lock: see `lockTotalsAndEvents`;
// 5. sets aside the tenant's unprocessed outbox events made after the restore point (point.ts: also
//    those of a change that began before it and committed after it), staff jobs
//    (`job.staff.*`) excepted: they belong to the undone time and never go out;
//    Then, for an undo, the events the undone restore had set aside wait again (outcomes.ts), and
//    the built-in steps `notifications.sent.keep` and `inbox.takeover.keep` (outcomes.ts): what was
//    sent stays sent, and a conversation a person took over stays with the person;
//    Then the built-in step `portal.links.revoke` (links.ts): every public link of the portal ends;
// 6. runs every registered replay hook (none is needed for the built-in steps);
// 7. answers the audit detail: per-table counts, the set-aside totals, `undoAt` (the second
//    before the swap had the lock), the version each table got, with the event `tenant.restore.applied`.
// A throw anywhere rolls all of it back. A swap ended by the transaction limit of its process
// (or a cancelled statement) changes nothing live and keeps the stage: the run waits in
// `needs_command` for `pnpm tenant:restore resume`, which sets no limit.
//
// The order of its locks (docs/DECISIONS.md KR3-13); a new one takes its place here, and nothing
// takes a row lock before the fourth:
//   1. as every write, `commitChange` takes the hosting lock and the tenant's records lock SHARED;
//   2. the run's own lock, only tried;
//   3. [the place of part 54's lock `erp.restore:<tenant>`, taken whole; it comes with that part];
//   4. the tenant's records lock, exclusively (`LOCK_WRITERS`), 500 ms at a time;
//   5. the rows of the tables marked `lockBeforeSwap`;
//   6. the rows of the `guard` tables an app role may change, by id (`lockedGuardPrints`);
//   7. the replaced rows, then the lock of the stored totals with the events set aside;
//   8. the rows of `portal_links` that end (links.ts): every app role that writes the table holds
//      the tenant's records lock shared, so none can hold one of them now.
// A write of the migrator takes no records lock, so it can meet the swap in a deadlock (KR3-20).
import { setTimeout as pause } from 'node:timers/promises';
import {
  AUDIT_LOG_SOURCE,
  type Change,
  commitChange,
  getTenantDb,
  type Json,
  type JsonObject,
  OUTBOX_SOURCE,
  OUTBOX_TABLES,
  type OutboxEvent,
  RESTORE_SWAP_SQL,
  type Row,
  type TenantDb,
  TenantReachOffError,
  type TenantWriteTx,
  TransactionTimeoutError,
} from '@erp/db';
import { jobEvent } from '@erp/jobs';
import {
  lockTotals,
  rebuildRollups,
  storedRollups,
  TotalsBusy,
} from '@erp/records/rollup-maintenance';
import { checkAccessBeforeSwap, keepAccessPoint } from './access.ts';
import { OUTBOX_IDS_MAX } from './count.ts';
import {
  cascadeFields,
  checkFiles,
  commentsToKeep,
  DELETE_RULES_JOB,
  deletedToKeep,
  filesNotNamed,
  INDEX_JOB,
  type KnownDeletions,
  keepComments,
  keepDeleted,
  knownDeletions,
} from './deleted.ts';
import type { PhaseContext, RestorePhase, RestoreRun, RestoreRunState } from './engine.ts';
import { failureCode, LeaseLost, RestoreRefusal } from './errors.ts';
import { endLinks } from './links.ts';
import {
  keepSent,
  keepTakeovers,
  liveOutcomes,
  reopenEvents,
  type SendsAtPoint,
  sendsAtPoint,
  setAsideSince,
} from './outcomes.ts';
import { afterPoint, eventsAtPoint } from './point.ts';
import {
  BUILT_IN_REPLAYS,
  type GuardPrints,
  guardPrints,
  guardsChanged,
  guardTableRewound,
  lockedGuardPrints,
  RECORDS_COPYING,
  restoreReplays,
} from './replay.ts';
import {
  accessReview,
  type ConfirmedAccess,
  confirmedAccess,
  type ReviewPoint,
  reviewPoint,
  unconfirmed,
} from './review.ts';
import { publishedObjects } from './roles.ts';
import { stagedTables } from './stage.ts';
import {
  fixedKeys,
  LOCK_WRITERS,
  type LoggedVersions,
  leaveEmptyForms,
  liveVersions,
  loggedVersions,
  raiseVersions,
  versionedTables,
} from './versions.ts';

/** The object kind of the tenant's entries about a run. */
export const RUN_OBJECT = 'tenant_restore_run';
/** The action (and event topic) of the swap's entry in the tenant's audit log. */
export const APPLIED_ACTION = 'tenant.restore.applied';
/** The state a run goes to once its swap has committed. */
export const AFTER_SWAP: RestoreRunState = 'auth';
/** The note of the configuration version the swap publishes. */
const REPUBLISH_NOTE = 'tenant restore';
const STAFF_TOPIC = 'job.staff.';
/**
 * The rows `o` of an outbox table step 5 sets aside, for the tenant `$1`, the restore point `$2`
 * and the events `$3` the snapshot holds (`eventsAtPoint`).
 */
const TO_SET_ASIDE = `o.tenant_id = $1::uuid and o.processed_at is null and ${afterPoint('o', 2, 3)}
          and left(o.topic, ${STAFF_TOPIC.length}) <> '${STAFF_TOPIC}'`;

/**
 * A stop of the swap phase that must not end the run `failed`: the swap is known to have
 * committed, or whether it did could not be read. The run stays in its phase and is resumed.
 */
export class SwapUnsettled extends RestoreRefusal {}

/** Thrown inside the swap's transaction when the run's entry is already there. */
class AlreadyApplied extends Error {
  readonly detail: JsonObject;
  constructor(detail: JsonObject) {
    super('applied');
    this.detail = detail;
  }
}

type Query = (text: string, params?: readonly unknown[]) => Promise<Row[]>;

const asObject = (value: unknown): JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as JsonObject) : {};

const queryOf =
  (tx: { query: TenantWriteTx['query'] }): Query =>
  (text, params) =>
    tx.query(text, params ?? []);

/** The detail of the run's `tenant.restore.applied` entry, or null when there is none. */
async function appliedDetail(
  q: Query,
  tenantId: string,
  runId: string,
): Promise<JsonObject | null> {
  const [row] = await q(
    `select a.detail from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.object_kind = $2 and a.object_id = $3 and a.action = $4
      order by a.at, a.id limit 1`,
    [tenantId, RUN_OBJECT, runId, APPLIED_ACTION],
  );
  return row ? asObject(row.detail) : null;
}

// ---- records.imports.stop ----

/** The error entry an import stopped by a restore gets (the form of `records.importCsv`). */
const RESTORED_ERROR = { row: 0, field: null, message: 'restored' };

/**
 * The built-in replay step `records.imports.stop` (design part 6, 2.11): the tenant's imports that
 * the restored rows leave `queued` or `running` become `failed` with `finished_at` now and the
 * error `restored`, and their chunks (raw CSV cells) are deleted. Answers how many it stopped.
 */
async function stopImports(q: Query, tenantId: string): Promise<number> {
  const [present] = await q(
    `select to_regclass('tenant.imports') is not null
        and to_regclass('tenant.import_chunks') is not null as present`,
  );
  if (present?.present !== true) return 0;
  const stopped = await q(
    `update tenant.imports
        set status = 'failed', finished_at = now(), errors = errors || $2::jsonb
      where tenant_id = $1::uuid and status in ('queued', 'running')
      returning id::text as id`,
    [tenantId, JSON.stringify([RESTORED_ERROR])],
  );
  if (stopped.length === 0) return 0;
  await q(
    `delete from tenant.import_chunks
      where tenant_id = $1::uuid and import_id = any($2::uuid[])`,
    [tenantId, stopped.map((row) => String(row.id))],
  );
  return stopped.length;
}

// ---- records.totals.rebuild ----

/** How long the swap leaves the lock on the stored totals to a job that holds an event. */
const EVENTS_HELD_PAUSE_MS = 50;

/**
 * The tenant's lock on its stored totals together with the rows step 5 sets aside. Jobs take the
 * two in either order: a run locks its event before its change does anything (`totals.plan` then
 * waits for the lock), a later change of `totals.sync` closes its event under the lock. So the swap
 * waits for the lock holding no event, and for an event never holding the lock: while another
 * transaction has one, the lock is given back (with the savepoint) and both are tried again.
 */
async function lockTotalsAndEvents(
  tx: TenantWriteTx,
  at: Date,
  known: readonly string[],
): Promise<void> {
  for (;;) {
    await tx.query('savepoint restore_totals');
    await lockTotals(tx, 'wait');
    let held = 0;
    for (const table of OUTBOX_TABLES) {
      // `skip locked` and a comparison, not `nowait`: a failed statement ends the transaction,
      // whatever is done about its error (the driver rejects it at its end).
      const [row] = await tx.query<{ held: number }>(
        `with ours as materialized (
           select 1 from ${table} o where ${TO_SET_ASIDE} for update skip locked)
         select ((select count(*) from ${table} o where ${TO_SET_ASIDE})
                 - (select count(*) from ours))::int as held`,
        [tx.tenantId, at.toISOString(), known],
      );
      held += Number(row?.held);
    }
    if (held > 0) await tx.query('rollback to savepoint restore_totals');
    await tx.query('release savepoint restore_totals');
    if (held === 0) return;
    await pause(EVENTS_HELD_PAUSE_MS);
  }
}

/**
 * The built-in replay step `records.totals.rebuild` (track TS9B): the restored rows have no
 * change-log row each, so upkeep could not follow them. Every `building` or `live` stored total of
 * the tenant is switched off with the reason `restore` and its definition stored as a new one: from
 * this commit on every answer is live until `totals.sync` has built the new ones, and the old data
 * is deleted by it (by `totals.check` for a tenant without the feature). An upkeep change that held
 * the lock before has committed; one that waits for it finds its rollup switched off. Answers how
 * many were switched off.
 */
async function rebuildTotals(
  tx: TenantWriteTx,
  at: Date,
  known: readonly string[],
): Promise<number> {
  await lockTotalsAndEvents(tx, at, known);
  for (;;) {
    const active = await storedRollups(tx, { states: ['building', 'live'] });
    if (active.length === 0) return 0;
    try {
      const ids = active.map((r) => r.id);
      return (await rebuildRollups(tx, ids, 'restore')).disabled;
    } catch (error) {
      // A save switched all of them off since they were read (`switchOffRollupsOf` takes no lock).
      // Off is final and only a holder of the lock adds one, so this ends.
      if (!(error instanceof TotalsBusy)) throw error;
    }
  }
}

// ---- config.republish ----

interface LiveConfig {
  /** The greatest version of `config_versions`; 0 when there is none. */
  version: number;
  /** The draft's revision; 0 when there is no state row. */
  draftRev: number;
}

async function configTablesPresent(q: Query): Promise<boolean> {
  const [row] = await q(
    `select to_regclass('tenant.config_versions') is not null
        and to_regclass('tenant.config_state') is not null as present`,
  );
  return row?.present === true;
}

/** Step 2: the live configuration's greatest version and draft revision, before the swap. */
async function liveConfig(q: Query, tenantId: string): Promise<LiveConfig> {
  if (!(await configTablesPresent(q))) return { version: 0, draftRev: 0 };
  const [row] = await q(
    `select (select coalesce(max(v.version), 0)::int from tenant.config_versions v
               where v.tenant_id = $1::uuid) as version,
            (select coalesce(max(s.draft_rev), 0)::int from tenant.config_state s
               where s.tenant_id = $1::uuid) as draft_rev`,
    [tenantId],
  );
  return { version: Number(row?.version ?? 0), draftRev: Number(row?.draft_rev ?? 0) };
}

/**
 * The built-in replay step `config.republish`: the published configuration as restored becomes a
 * new version (source `rollback`), above both the greatest live version read before the swap and
 * every restored one, through the configuration store's own rows (the pattern of `writePatches`
 * in `@erp/config`): the version row copies the restored published row's document and pins; in
 * the per-object form (`config_object_revs`) an entry changed after that version gets a row of
 * the new version that says what the published version held, so the new version reads as the
 * restored one; the state row points at it, a draft based on the restored version is based on it,
 * and the draft's revision moves past both the live and the restored one. Answers the new and the
 * restored version, or null when the tenant had no configuration at the restore point.
 */
async function republishConfig(
  q: Query,
  tenantId: string,
  live: LiveConfig,
): Promise<{ version: number; from: number } | null> {
  if (!(await configTablesPresent(q))) return null;
  const [state] = await q(
    `select published_version from tenant.config_state where tenant_id = $1::uuid for update`,
    [tenantId],
  );
  if (!state) return null;
  const from = Number(state.published_version);
  const [top] = await q(
    `select coalesce(max(version), 0)::int as v from tenant.config_versions
      where tenant_id = $1::uuid`,
    [tenantId],
  );
  const version = Math.max(live.version, Number(top?.v ?? 0)) + 1;
  const written = await q(
    `insert into tenant.config_versions (tenant_id, version, doc, pins, source, note, created_by)
     select v.tenant_id, $2::int, v.doc, v.pins, 'rollback', $4, null
       from tenant.config_versions v
      where v.tenant_id = $1::uuid and v.version = $3::int
     returning version`,
    [tenantId, version, from, REPUBLISH_NOTE],
  );
  if (written.length !== 1) throw new Error(`restore swap: config version ${from} is missing`);
  const [revs] = await q(`select to_regclass('tenant.config_object_revs') is not null as present`);
  if (revs?.present === true) {
    await q(
      `insert into tenant.config_object_revs (tenant_id, object_id, from_version, format, entry)
       select $1::uuid, o.object_id, $2::int, coalesce(b.format, o.format), b.entry
         from (select distinct on (r.object_id) r.object_id, r.format
                 from tenant.config_object_revs r
                where r.tenant_id = $1::uuid and r.from_version > $3::int
                order by r.object_id, r.from_version) o
         left join lateral (
           select r.format, r.entry from tenant.config_object_revs r
            where r.tenant_id = $1::uuid and r.object_id = o.object_id and r.from_version <= $3::int
            order by r.from_version desc limit 1) b on true`,
      [tenantId, version, from],
    );
  }
  await q(
    `update tenant.config_state
        set published_version = $2::int,
            draft_base_version = case when draft_base_version = $3::int then $2::int
                                      else draft_base_version end,
            draft_rev = greatest(draft_rev, $4::int) + 1
      where tenant_id = $1::uuid`,
    [tenantId, version, from, live.draftRev],
  );
  return { version, from };
}

// ---- the outbox ----

interface SetAside {
  setAside: number;
  byTopic: JsonObject;
  ids: string[];
}

/** Step 5: the unprocessed events made after the restore point, staff jobs aside, marked processed. */
async function setAsideEvents(
  q: Query,
  tenantId: string,
  at: Date,
  known: readonly string[],
): Promise<SetAside> {
  const [row] = await q(
    `with ${OUTBOX_TABLES.map(
      (table, n) => `aside_${n} as (
       update ${table} o set processed_at = now()
        where ${TO_SET_ASIDE}
       returning o.id, o.topic, o.created_at)`,
    ).join(',\n     ')},
     aside as (${OUTBOX_TABLES.map((_, n) => `select id, topic, created_at from aside_${n}`).join(
       ' union all ',
     )})
     select (select coalesce(jsonb_object_agg(s.topic, s.n), '{}'::jsonb)
               from (select topic, count(*)::int as n from aside group by topic) s) as by_topic,
            (select count(*)::int from aside) as total,
            (select coalesce(array_agg(i.id::text order by i.created_at, i.id), '{}'::text[])
               from (select id, created_at from aside order by created_at, id
                      limit ${OUTBOX_IDS_MAX}) i) as ids`,
    [tenantId, at.toISOString(), known],
  );
  return {
    setAside: Number(row?.total ?? 0),
    byTopic: asObject(row?.by_topic),
    ids: Array.isArray(row?.ids) ? (row.ids as unknown[]).map(String) : [],
  };
}

/** The ids of the events a committed swap set aside (found again after a stop). */
async function setAsideIds(q: Query, run: RestoreRun, swappedAt: string): Promise<string[]> {
  const rows = await q(
    `select o.id::text as id from ${OUTBOX_SOURCE} o
      where o.tenant_id = $1::uuid and o.processed_at = $2::timestamptz
        and left(o.topic, ${STAFF_TOPIC.length}) <> '${STAFF_TOPIC}'
      order by o.created_at, o.id limit ${OUTBOX_IDS_MAX}`,
    [run.tenantId, swappedAt],
  );
  return rows.map((r) => String(r.id));
}

// ---- the locks before the rows ----

/**
 * Locks, `for update`, the tenant's rows of every table of the manifest marked `lockBeforeSwap`
 * that exists live, in name order; a marked table that does not exist live is skipped.
 */
async function lockBeforeSwap(
  q: Query,
  tenantId: string,
  manifest: PhaseContext['manifest'],
): Promise<void> {
  const names = Object.keys(manifest).filter((name) => manifest[name]?.lockBeforeSwap === true);
  if (names.length === 0) return;
  const tables = await q(
    `select quote_ident(c.relname) as ident
       from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
        and c.relname::text = any($1::text[])
      order by c.relname`,
    [names],
  );
  for (const { ident } of tables) {
    await q(`select 1 from tenant.${String(ident)} where tenant_id = $1::uuid for update`, [
      tenantId,
    ]);
  }
}

// ---- whether the swap was applied ----

/** The run's own lock for the transaction, only tried: whoever holds it may be in the swap. */
async function takeRunLock(q: Query, runId: string): Promise<void> {
  const [own] = await q(`select pg_try_advisory_xact_lock(hashtextextended($1, 0)) as mine`, [
    `tenant_restore:${runId}`,
  ]);
  if (own?.mine !== true) throw new SwapUnsettled('swap_running');
}

/**
 * The detail of the run's applied swap, or null when it is known not to have been applied: asked
 * with the run's lock held, which a swap holds until its commit or its end is in the database. So a
 * swap still open is never read as rolled back. With null, `write` runs before the lock is given
 * back: what it writes into the run row (its end, its wait for the command) is there before any
 * other swap of the run can begin. Throws `SwapUnsettled` when nobody can tell now. It opens the
 * tenant by the reach of the database (T12H); a `TenantReachOffError` goes through, and the engine
 * leaves the run to a host that reaches it.
 */
export async function decideSwap(
  run: Pick<RestoreRun, 'id' | 'tenantId'>,
  write?: () => Promise<void>,
): Promise<JsonObject | null> {
  try {
    return await getTenantDb(run.tenantId).read(async (tx) => {
      const q = queryOf(tx);
      await takeRunLock(q, run.id);
      // A statement of its own, after the lock: it sees what the last holder committed.
      const applied = await appliedDetail(q, run.tenantId, run.id);
      if (applied === null) await write?.();
      return applied;
    });
  } catch (error) {
    if (
      error instanceof SwapUnsettled ||
      error instanceof LeaseLost ||
      error instanceof TenantReachOffError
    ) {
      throw error;
    }
    throw new SwapUnsettled(failureCode(error));
  }
}

const ident = (name: string): string => `"${name.replaceAll('"', '""')}"`;

/**
 * Whether the swap did not put back every row the run counted in the snapshot. The function asks for
 * one page per table before it deletes, so a stage cleared or cut short by then or later would empty
 * a table in silence; seen here, all of it is taken back. A table the function only compares
 * answers zero for both counts and still has the snapshot's rows.
 */
async function lostRows(
  q: Query,
  tenantId: string,
  run: RestoreRun,
  manifest: PhaseContext['manifest'],
  tables: readonly string[],
  counts: JsonObject,
): Promise<boolean> {
  const counted = asObject(run.report.tables);
  for (const table of tables) {
    const rows = asObject(counted[table]).snapshot;
    if (manifest[table]?.restore !== 'restore' || typeof rows !== 'number') continue;
    const { deleted, inserted } = asObject(counts[table]);
    if (inserted === rows) continue;
    if (deleted !== 0 || inserted !== 0) return true;
    const [any] = await q(
      `select exists (select 1 from tenant.${ident(table)} t where t.tenant_id = $1::uuid) as rows`,
      [tenantId],
    );
    if (any?.rows !== true) return true;
  }
  return false;
}

// ---- the change ----

interface SwapOutcome {
  detail: JsonObject;
  ids: string[];
  config: { version: number; from: number } | null;
  /** The jobs of the delete rules of the records that stay deleted. */
  rules: JsonObject[];
}

/** What the swap reads before its lock: the restore point never changes, the live rows do. */
interface Prepared {
  /** The pending events the snapshot holds (`eventsAtPoint`). */
  known: readonly string[];
  kept: Awaited<ReturnType<typeof keepAccessPoint>>;
  review: ReviewPoint;
  confirmed: ConfirmedAccess;
  /** The snapshot's `guard` tables. */
  guards: GuardPrints;
  /** What the snapshot still had to send (outcomes.ts). */
  sends: SendsAtPoint;
  /** The events an earlier restore set aside that this one brings back. */
  reopen: readonly string[];
  /** The fields whose rule is `cascade`, now or at the restore point (deleted.ts). */
  cascade: readonly string[];
  /** The deletions since the point, read before the lock. */
  deletions: KnownDeletions;
  /** The versions the audit log names, read before the lock. */
  logged: LoggedVersions;
}

/** The tables whose rows get a new version. */
async function versionedNow(ctx: PhaseContext, q: Query, records: string): Promise<string[]> {
  const tables = await stagedTables(q, ctx.manifest);
  // A `guard` table is the snapshot's already, and a raised row would refuse the undo.
  return versionedTables(
    q,
    tables.filter((t) => ctx.manifest[t]?.restore === 'restore'),
    records,
  );
}

async function prepare(ctx: PhaseContext, db: TenantDb): Promise<Prepared> {
  const run = ctx.run;
  const snapshot = await ctx.snapshotTenant();
  const kept = await keepAccessPoint(ctx);
  const review = await reviewPoint(snapshot);
  const confirmed = await confirmedAccess(run);
  const cascade = cascadeFields([review.config, await publishedObjects(db)]);
  // Saved before anything is replaced: the auth phase after the swap needs no snapshot.
  await ctx.renew();
  return {
    known: await eventsAtPoint(db, snapshot, run.tenantId, run.at),
    kept,
    review,
    cascade,
    deletions: await knownDeletions(db, run, confirmed.preview, cascade),
    confirmed,
    guards: await guardPrints(snapshot, ctx.manifest),
    sends: await sendsAtPoint(snapshot),
    reopen: await setAsideSince(db, snapshot, run.at, {
      outbox: OUTBOX_TABLES,
      audit: AUDIT_LOG_SOURCE,
      action: APPLIED_ACTION,
      staffTopic: STAFF_TOPIC,
    }),
    logged: await db.read(async (tx) => {
      const q = queryOf(tx);
      return loggedVersions(q, run.tenantId, await versionedNow(ctx, q, tx.storage.records), {
        kind: RUN_OBJECT,
        action: APPLIED_ACTION,
      });
    }),
  };
}

/** The transaction as a database handle, for what reads through one. */
const within = (tx: TenantWriteTx): TenantDb => ({
  tenantId: tx.tenantId,
  read: (fn) => fn(tx),
});

/**
 * Only what the start confirmed comes back (docs/DECISIONS.md F12-1): asked once more with every
 * write of the tenant held, so nothing can change between this answer and the swap. The run may
 * have waited hours since it counted (`needs_command`).
 */
async function checkReviewed(
  ctx: PhaseContext,
  tx: TenantWriteTx,
  { review, confirmed, kept }: Prepared,
): Promise<void> {
  const now = await accessReview(within(tx), review);
  const more = unconfirmed(now.review, confirmed.review);
  if (more.length > 0) throw new RestoreRefusal('access_review_required', more);
  await checkAccessBeforeSwap(ctx, kept, confirmed.giveBack);
}

/** The swap's change; `locked` is called once the tenant's records lock is held. */
function swapChange(
  ctx: PhaseContext,
  prepared: Prepared,
  locked: () => void,
): Change<SwapOutcome> {
  const run = ctx.run;
  const { known } = prepared;
  const actor = { userId: null, staffId: run.requestedBy, requestId: run.id };
  const object = { kind: RUN_OBJECT, id: run.id };
  return {
    actor,
    action: APPLIED_ACTION,
    object,
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx: TenantWriteTx): Promise<SwapOutcome> => {
      const began = performance.now();
      const q = queryOf(tx);
      // The transaction limit of the process bounds the swap; one statement of it (the owner
      // function) may take longer than the statement timeout of an API request. `now()` is the
      // time the transaction began.
      const [clock] = await q(
        `select set_config('statement_timeout', '0', true) as off,
                to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as swapped_at`,
      );
      const swappedAt = String(clock?.swapped_at);
      // One swap of a run at a time. The second never waits here: it holds the tenant's records
      // lock shared, as every write, and the first may be about to take that one exclusively
      // (step 2), so each would wait for the other. It stops, is resumed and finds the entry below.
      await takeRunLock(q, run.id);
      // 1. The applied-row check: a swap that committed before a stop is never run again.
      const applied = await appliedDetail(q, tx.tenantId, run.id);
      if (applied !== null) throw new AlreadyApplied(applied);
      // Under the run's lock: ended or taken over meanwhile, this swap replaces nothing.
      await ctx.keepLease().catch((error) => {
        // Not asked, so not known: nothing is replaced, and the run is resumed.
        throw error instanceof LeaseLost ? error : new SwapUnsettled(failureCode(error));
      });
      if (ctx.refuseSwap !== undefined) throw new RestoreRefusal(ctx.refuseSwap);
      // 2. No write of the tenant from here on: one under way commits first and is rewound with
      // the rest. So what is read now is what was in force, and no version is given meanwhile.
      // While this waits, every later write of the tenant waits behind it, so it gives up soon and
      // the whole change is tried again (`swapOnce`).
      await q(`select set_config('lock_timeout', $1, true)`, [`${WRITERS_WAIT_MS}ms`]);
      await q(LOCK_WRITERS, [tx.tenantId]);
      locked();
      await q(`select set_config('lock_timeout', '0', true)`);
      const [clockNow] = await q(
        `select date_trunc('second', clock_timestamp()) - interval '1 second' as undo_at`,
      );
      const undoAt = new Date(clockNow?.undo_at as string | Date).toISOString();
      // The greatest live configuration version, before the rows are replaced.
      const live = await liveConfig(q, tx.tenantId);
      // 3. The rows, never while the tenant's records are being moved to the split table.
      if (tx.storage.records === 'copying') throw new RestoreRefusal(RECORDS_COPYING);
      // The restored records belong to the `guard` rows of the point: one written since refuses.
      const [guarded] = await guardsChanged(within(tx), prepared.guards);
      if (guarded !== undefined) throw new RestoreRefusal(`changed_since:${guarded}`);
      await checkReviewed(ctx, tx, prepared);
      // The locks first: the deletes below do not see a row a writer commits after they began.
      await lockBeforeSwap(q, tx.tenantId, ctx.manifest);
      const tables = await stagedTables(q, ctx.manifest);
      const replace = tables.filter((t) => ctx.manifest[t]?.restore !== 'counter');
      const merge: Record<string, string[]> = {};
      for (const t of tables) {
        const info = ctx.manifest[t];
        if (info?.restore === 'counter') merge[t] = [...(info.columns ?? [])];
      }
      const guardTables = replace.filter((t) => ctx.manifest[t]?.restore === 'guard');
      const guardedBefore = await lockedGuardPrints(q, guardTables, tx.tenantId);
      const versioned = await versionedNow(ctx, q, tx.storage.records);
      const held = await liveVersions(
        q,
        tx.tenantId,
        versioned,
        { kind: RUN_OBJECT, action: APPLIED_ACTION },
        prepared.logged,
      );
      const records = tx.storage.records === 'split' ? 'records_v2' : 'records';
      const deletions = await deletedToKeep(
        tx,
        run,
        records,
        prepared.confirmed.preview,
        prepared.cascade,
        prepared.deletions,
      );
      const files = await filesNotNamed(q, run, records, prepared.confirmed.preview);
      const comments = await commentsToKeep(q, run, prepared.confirmed.preview);
      const outcomes = await liveOutcomes(q, tx.tenantId, prepared.sends);
      const keys = await fixedKeys(q, tx.tenantId, versioned);
      const hooks = restoreReplays();
      const hookContext = () => ({ runId: run.id, tenantId: tx.tenantId, at: new Date(run.at) });
      const before: unknown[] = [];
      for (const hook of hooks) before.push(await hook.before?.(tx, hookContext()));
      const [swapped] = await q(RESTORE_SWAP_SQL, [
        tx.tenantId,
        run.id,
        replace,
        JSON.stringify(merge),
      ]);
      const counts = asObject(swapped?.result);
      // The old record tables of a tenant in the split layout are left alone (the function's rule).
      const unread = tx.storage.records === 'split' ? ['records', 'record_index'] : [];
      const written = replace.filter((t) => !unread.includes(t));
      const lost = await lostRows(q, tx.tenantId, run, ctx.manifest, written, counts);
      if (lost) throw new RestoreRefusal('stage_missing');
      // The layout after the swap is the one the tenant had: its state row, else the default of its
      // database, as every transaction reads it (tenancy §4.1). The function left the row alone, so
      // this holds unless the database is one from before migration 3811.
      const [layout] = await q(
        `select coalesce(
           (select s.value from tenant.storage_state s
             where s.tenant_id = $1::uuid and s.key = 'records'),
           (select d.value from storage.defaults d where d.key = 'records')) as value`,
        [tx.tenantId],
      );
      if (layout?.value !== tx.storage.records) {
        throw new RestoreRefusal('changed_since:storage_state');
      }
      const rewound = await guardTableRewound(
        q,
        guardedBefore,
        (t) => {
          const { deleted, inserted } = asObject(counts[t]);
          // A table the function's rule compares or leaves alone is not written: zero for both.
          return deleted === 0 && inserted === 0 ? null : Number(deleted);
        },
        tx.tenantId,
      );
      if (rewound !== null) throw new RestoreRefusal(`changed_since:${rewound}`);
      // The records that stay deleted, before anything counts the restored ones.
      const keptDeleted = await keepDeleted(tx, records, deletions, prepared.cascade);
      await checkFiles(q, tx.tenantId, files);
      const keptComments = await keepComments(q, tx.tenantId, comments);
      // 4. records.versions.raise, before any step that reads a version.
      await leaveEmptyForms(q, tx.tenantId, keys);
      const versions = await raiseVersions(q, tx.tenantId, held);
      // 4. config.republish.
      const config = await republishConfig(q, tx.tenantId, live);
      // 4. records.imports.stop.
      const imports = await stopImports(q, tx.tenantId);
      // 4. records.totals.rebuild.
      const totals = await rebuildTotals(tx, run.at, known);
      // 5. The outbox.
      const outbox = await setAsideEvents(q, tx.tenantId, run.at, known);
      // 5. An undo: the events the restore it undoes had set aside.
      const reopened = await reopenEvents(q, tx.tenantId, prepared.reopen, OUTBOX_TABLES);
      // 5. notifications.sent.keep and inbox.takeover.keep.
      await keepSent(q, tx.tenantId, prepared.sends, outcomes);
      await keepTakeovers(q, tx.tenantId, outcomes);
      // 5. portal.links.revoke.
      const links = await endLinks(tx, actor, object);
      // 6. The replay hooks, after the rows are loaded.
      for (const [n, hook] of hooks.entries()) await hook.run(tx, hookContext(), before[n]);
      // 7. The detail: counts and times only.
      const detail: JsonObject = {
        runId: run.id,
        tables: counts,
        outbox: { setAside: outbox.setAside, byTopic: outbox.byTopic, ...reopened },
        undoAt,
        swappedAt,
        ms: Math.round(performance.now() - began),
        replays: [...BUILT_IN_REPLAYS, ...hooks.map((h) => h.name)],
        versions,
        imports: { stopped: imports },
        totals: { marked: totals },
        links: { revoked: links },
      };
      if (config !== null) detail.config = config;
      if (keptDeleted.total > 0) {
        detail.keptDeleted = keptDeleted.total;
        detail.keptAlong = keptDeleted.along;
      }
      if (keptComments > 0) detail.keptComments = keptComments;
      return { detail, ids: outbox.ids, config, rules: keptDeleted.rules };
    },
    audit: (o: SwapOutcome): Json => o.detail,
    events: (o: SwapOutcome): OutboxEvent[] => {
      // The restored rows have no change-log row each: open pages re-read everything (T06AS04b).
      const events: OutboxEvent[] = [
        { topic: APPLIED_ACTION, payload: o.detail, feed: { subject: 'feed.all' } },
      ];
      // As every new published version: the configuration store's own event.
      if (o.config !== null) {
        events.push({
          topic: 'config.published',
          payload: { version: o.config.version, source: 'rollback' },
        });
      }
      for (const rule of o.rules) events.push(jobEvent(DELETE_RULES_JOB, rule));
      if (Number(o.detail.keptDeleted) > 0) {
        events.push(jobEvent(INDEX_JOB, { restoreRun: run.id }));
      }
      return events;
    },
  };
}

/** How long one try waits for the tenant's writes under way, the pause after it, and the tries. */
const WRITERS_WAIT_MS = 500;
const WRITERS_PAUSE_MS = 250;
const WRITERS_TRIES = 20;

/**
 * The swap's change, tried again while a write of the tenant stays under way: the writes that came
 * behind it go on between two tries, also one the first write itself waits for (an event handler
 * that saves). It is tried again too when PostgreSQL ended it to break a deadlock (40P01), which
 * rolls all of it back: no write of the app can be the other side (it takes the records lock before
 * a row), a tool of the migrator can. A lock not granted later on, in a hook say, is an error as any
 * other. After the last try the run stays in its phase (`swap_busy`) and is resumed.
 */
async function swapOnce(db: TenantDb, ctx: PhaseContext, prepared: Prepared): Promise<SwapOutcome> {
  for (let n = 1; ; n++) {
    let held = false;
    const change = swapChange(ctx, prepared, () => {
      held = true;
    });
    try {
      return await commitChange(db, change);
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (code !== '40P01' && (held || code !== '55P03')) throw error;
      if (n >= WRITERS_TRIES) throw new SwapUnsettled('swap_busy');
      await pause(WRITERS_PAUSE_MS);
    }
  }
}

/** Whether a failure is the end of the transaction by its limit (or a cancelled statement). */
const limitEnded = (error: unknown): boolean =>
  error instanceof TransactionTimeoutError ||
  (error as { code?: unknown } | null)?.code === '57014';

/** The run's report after its swap: the same from the swap itself and from its entry. */
function reportSwap(ctx: PhaseContext, detail: JsonObject, ids: string[]): void {
  const outbox = asObject(detail.outbox);
  ctx.run.report = {
    ...ctx.run.report,
    swap: { ms: Number(detail.ms) || 0, tables: asObject(detail.tables) },
    undoAt: typeof detail.undoAt === 'string' ? detail.undoAt : null,
    keptDeleted: Number(detail.keptDeleted) || 0,
    keptAlong: Number(detail.keptAlong) || 0,
    keptComments: Number(detail.keptComments) || 0,
    links: { revoked: Number(asObject(detail.links).revoked) || 0 },
    outbox: {
      setAside: Number(outbox.setAside) || 0,
      byTopic: asObject(outbox.byTopic),
      ids,
      reopened: Number(outbox.reopened) || 0,
    },
  };
}

/**
 * The `swapping` phase (and the resume of `needs_command`): the swap's one change, or, when its
 * entry is already there, the report from that entry. On to `auth` (TRST1S07) with `swapped_at`.
 * A failure that is known to have changed nothing ends the run `failed` (the engine); one that
 * might have committed stops it with `SwapUnsettled` (it stays and is resumed).
 */
export const swappingPhase: RestorePhase = async (ctx) => {
  const run = ctx.run;
  const db = getTenantDb(run.tenantId);
  let detail: JsonObject;
  let ids: string[];
  try {
    const outcome = await swapOnce(db, ctx, await prepare(ctx, db));
    detail = outcome.detail;
    ids = outcome.ids;
  } catch (error) {
    // Raised by an opening, before any statement of it: the swap has not begun, or its change had no
    // connection. The engine leaves the run to a host that reaches the database.
    if (error instanceof TenantReachOffError) throw error;
    // The run is another worker's now, or has ended: nothing here decides about it.
    if (error instanceof LeaseLost) throw error;
    const found = error instanceof AlreadyApplied ? error.detail : await decideSwap(run);
    if (found === null) {
      // Rolled back: nothing live changed, the stage is kept.
      if (limitEnded(error)) return { next: 'needs_command' };
      throw error;
    }
    detail = found;
    try {
      const swappedAt = String(found.swappedAt);
      ids = await db.read((tx) => setAsideIds(queryOf(tx), run, swappedAt));
    } catch (again) {
      throw new SwapUnsettled(failureCode(again));
    }
  }
  reportSwap(ctx, detail, ids);
  const swappedAt = typeof detail.swappedAt === 'string' ? new Date(detail.swappedAt) : ctx.now();
  return { next: AFTER_SWAP, patch: { swappedAt } };
};
