// The copy engine that moves a tenant's records from the old tables (`tenant.records`,
// `tenant.record_index`) to the split ones (`tenant.records_v2`, `tenant.record_index_v2`) while
// people keep working (docs/design/part-02.md 2.15 and section 3, "the online step"). The online
// step `packages/db/online/0250_records_split.ts` runs it on every tenant of every tenant database
// of the run; tests run it on their own tenants with an in-memory database default.
// It does not ask `move-guard.ts` itself: `pnpm db:online` starts no step while a tenant is being
// moved, and no move begins to copy or opens its window while a step runs or is half done, also when
// the step lost its lock (`stepsRunning` of copy/preflight.ts).
//
// Per tenant, five stages, each write one change of `commitChange` as the migrator (tenancy.md
// §5.1), object `{ kind: 'tenant_storage', id: <tenant> }`, one event `record_storage.changed`:
//   1. begin: under the exclusive tenant lock, state `copying` (writers from then on note the ids
//      they change in `tenant.records_copy_dirty`, through the guard triggers of migration 0250);
//   2. copy: batches of 1,000 by id, each with the index rows of its records;
//   3. catch up: while more than 200 ids are noted, 1,000 noted rows at a time are copied again;
//   4. flip: under the exclusive tenant lock, the remaining noted ids, then state `split`;
//   5. check: every old row has a v2 row with the same or a higher version; one that has not is
//      copied by the same rule and counted as repaired.
// The exclusive lock is the key every app-role write of the tenant holds shared (tenant-db.ts),
// so writers wait while the migrator holds it, and only for the begin and the flip. A row is
// copied over a v2 row only when its version is higher; nothing is deleted from the old tables.
// Per database: walk its tenants until a full pass finds none left to move, set its default to
// `split`, then walk once more for the tenants without a state row (made between the last pass
// and the default change: see `adopt`). Progress is saved after every batch, so a stopped run
// continues where it was.
import type {
  Change,
  Json,
  OnlineStepContext,
  RecordStorage,
  TenantDb,
  TenantWriteTx,
} from './contract.ts';
import { commandEnv, type Env, loadDbEnv } from './env.ts';
import { ownerTargets, registryEnv } from './migrate-targets.ts';
import {
  type RecordStorageDefault,
  recordStorageDefault,
  setRecordStorageDefault,
} from './storage.ts';
import { tenantDbFor } from './tenant-db.ts';
import { commitChange } from './write-path.ts';

/** Old rows per copy batch and per check batch. */
export const SPLIT_BATCH = 1000;
/** The catch-up goes on while more noted rows than this are waiting. */
const CATCH_UP_ABOVE = 200;
/** Noted rows taken per catch-up round. */
const CATCH_UP_ROUND = 1000;
/**
 * A tenant written faster than a round copies would keep the catch-up going for ever; after this
 * many rounds the flip takes what is left (its lock is held longer, once).
 */
const MAX_CATCH_UP_ROUNDS = 1000;
/** How long the begin and the flip wait for the exclusive lock before they let writers go on. */
const LOCK_TIMEOUT = '500ms';
const PAUSE_MS = 100;
const MAX_ATTEMPTS = 600;
/**
 * SQLSTATEs after which a change of the engine is run again after a pause: a lock wait past
 * `lock_timeout` (the begin and the flip), and a deadlock PostgreSQL broke by ending the engine's
 * transaction (its `for share` meets a writer that changes several records in another order).
 * Each change is whole or not at all, so running it again is safe.
 */
const RETRIED = new Set(['55P03', '40P01']);
const NIL = '00000000-0000-0000-0000-000000000000';

/** The stages that write, each its own audit action. */
export type SplitStage = 'begin' | 'copy' | 'catch_up' | 'flip' | 'repair';
const ACTIONS: Record<SplitStage, string> = {
  begin: 'record_storage.begin',
  copy: 'record_storage.copy',
  catch_up: 'record_storage.catch_up',
  flip: 'record_storage.flip',
  repair: 'record_storage.repair',
};
const STAGES = Object.keys(ACTIONS) as SplitStage[];

/**
 * Where the engine calls `at` (tests stop or pace a run there; a throw stops the run). `begin`,
 * `copy`, `catch_up`, `flip` and `adopt` are inside their transaction, before it commits; `begun`,
 * `copied`, `caught_up` and `flipped` after it committed and before the progress is saved;
 * `check` after a check batch was read; `tenant` once a tenant is done, before its progress is
 * cleared; `pass` after a full walk; `default` after a database default was set to `split`.
 */
export type SplitPoint =
  | 'begin'
  | 'begun'
  | 'copy'
  | 'copied'
  | 'catch_up'
  | 'caught_up'
  | 'flip'
  | 'flipped'
  | 'check'
  | 'adopt'
  | 'tenant'
  | 'pass'
  | 'default';
export interface SplitPlace {
  tenantId: string | null;
  databaseId: string | null;
  /** The walk of this run, from 1. */
  pass: number;
}

/** The records default of each tenant database: `storage.defaults` in the step, a map in tests. */
export interface SplitDefaults {
  get(databaseId: string): Promise<RecordStorageDefault>;
  set(databaseId: string, value: 'split'): Promise<void>;
}

export interface RecordsSplitOptions {
  /** Database settings of the run (`ctx.env`); the process environment when absent. */
  env?: Env;
  /** The tenant databases of the run, by id. */
  databases: readonly string[];
  /**
   * One full walk over the tenants in id order, continuing after the last tenant a stopped walk
   * finished (`ctx.forEachTenant(fn, { all: true })`).
   */
  walk(fn: (tenantId: string) => Promise<void>): Promise<void>;
  /** The tenant database of a tenant; null for a tenant that no longer exists. */
  databaseOf(tenantId: string): Promise<string | null>;
  defaults: SplitDefaults;
  /** What `saveState` stored last, or null. */
  state: Json | null;
  saveState(state: Json): Promise<void>;
  log?: (line: string) => void;
  at?: (point: SplitPoint, place: SplitPlace) => void | Promise<void>;
}

/** One tenant moved by this run. */
export interface TenantSplit {
  tenantId: string;
  databaseId: string;
  /**
   * `moved`: the five stages; `resumed`: the check of a tenant a stopped run had flipped;
   * `adopted`: a tenant without a state row once its database's default was `split`.
   */
  kind: 'moved' | 'resumed' | 'adopted';
  /** Old rows the copy went through (for `adopted`: the rows it copied). */
  rows: number;
  ms: number;
  /** The longest time the exclusive lock was held, from acquired to commit. */
  lockMs: number;
  repaired: number;
  /** The changes this run committed for the tenant, by stage. */
  changes: Record<SplitStage, number>;
}
export interface RecordsSplitResult {
  tenants: TenantSplit[];
  rows: number;
  ms: number;
  lockMs: number;
  repaired: number;
  /** The walks this run made. */
  passes: number;
}

type Phase = 'walking' | 'final' | 'done';
/** The tenant being moved, saved after every batch. */
interface Progress {
  tenantId: string;
  stage: 'copy' | 'catch_up' | 'check';
  /** The last id the copy or the check finished. */
  after: string | null;
  rows: number;
  ms: number;
  lockMs: number;
  repaired: number;
}
interface SavedState {
  v: 1;
  /** Per database, at the start of the current walk. */
  phases: Record<string, Phase>;
  /** Databases where the current walk found a tenant still to move. */
  dirty: string[];
  tenant: Progress | null;
}

// ---------- SQL. Every statement names the tenant ($1) in its `where`. ----------

const RECORD_COLUMNS = [
  'tenant_id',
  'id',
  'type_id',
  'owner_id',
  'created_at',
  'created_by',
  'updated_at',
  'updated_by',
  'version',
  'deleted_at',
  'data',
] as const;
const INDEX_COLUMNS = [
  'tenant_id',
  'type_id',
  'record_id',
  'field_id',
  'v_num',
  'v_date',
  'v_time',
  'v_text',
  'v_id',
] as const;
const listOf = (columns: readonly string[], prefix: string): string =>
  columns.map((c) => `${prefix}${c}`).join(', ');
const UPDATE_SET = RECORD_COLUMNS.filter((c) => c !== 'tenant_id' && c !== 'id')
  .map((c) => `${c} = excluded.${c}`)
  .join(', ');
/**
 * The ids of a JSON array parameter as one array, for `id = any(…)`: an index condition on the
 * primary key `(tenant_id, id)`. An `in (select …)` let the planner hash the ids and scan the
 * tenant's whole part (T02BS18a).
 */
const IDS_OF = (n: number): string =>
  `array(select x::uuid from jsonb_array_elements_text($${n}::jsonb) as t(x))`;

/**
 * Copies the old rows `where` selects, locked `for share`, by the version rule: a v2 row is
 * written only when it is missing or older, and then with an empty `data_long` (a row copied again
 * after a revert must not keep long text that would win the read). Each row of the batch comes
 * back with `written` and `current` (the v2 row, before this statement, was not newer).
 *
 * `current` reads the v2 row of each batch id by a subselect on the primary key `(tenant_id, id)`,
 * never by a join: the planner has no statistics for the CTE `batch`, and a join let it pick a
 * merge join that scanned and sorted the tenant's whole v2 part on every batch, so the copy grew
 * quadratic with the tenant (T02BS18, T02BS18a). The main query of a data-modifying `with` sees
 * the snapshot from before the insert, so the subselect sees the v2 row as it was before this
 * statement, and no row (`coalesce(…, true)`) when it was missing.
 */
function upsertSql(where: string, limit: string): string {
  return `with batch as (
    select ${listOf(RECORD_COLUMNS, 'r.')}
      from tenant.records r
     where ${where}
     order by r.id${limit}
       for share of r
  ), written as (
    insert into tenant.records_v2 as v (${listOf(RECORD_COLUMNS, '')}, data_long)
    select ${listOf(RECORD_COLUMNS, 'b.')}, '{}'::jsonb from batch b
    on conflict (tenant_id, id) do update set ${UPDATE_SET}, data_long = '{}'::jsonb
     where v.version < excluded.version
    returning v.id
  )
  select b.id::text as id, b.type_id::text as type_id,
         exists (select from written w where w.id = b.id) as written,
         coalesce((select v.version <= b.version from tenant.records_v2 v
                    where v.tenant_id = $1::uuid and v.id = b.id), true) as current
    from batch b
   order by b.id`;
}
const COPY_AFTER = upsertSql(
  `r.tenant_id = $1::uuid and r.id > coalesce($2::uuid, '${NIL}'::uuid)`,
  ` limit ${SPLIT_BATCH}`,
);
const COPY_IDS = upsertSql(`r.tenant_id = $1::uuid and r.id = any(${IDS_OF(2)})`, '');
/**
 * A noted id whose old row is gone is gone in v2 too. The old row is looked for by a subselect on
 * the primary key: a `not exists` became an anti join the planner could run as a merge or hash
 * join over the tenant's whole old table (T02BS18a).
 */
const DELETE_GONE = `delete from tenant.records_v2 v
  where v.tenant_id = $1::uuid and v.id = any(${IDS_OF(2)})
    and (select true from tenant.records r where r.tenant_id = $1::uuid and r.id = v.id) is null
  returning v.id::text as id, v.type_id::text as type_id`;
// The index rows of records, by tenant, type and record id (the primary key of both tables).
const DELETE_INDEX = `delete from tenant.record_index_v2 i
  using jsonb_to_recordset($2::jsonb) as k(type_id uuid, record_id uuid)
  where i.tenant_id = $1::uuid and i.type_id = k.type_id and i.record_id = k.record_id`;
const COPY_INDEX = `insert into tenant.record_index_v2 (${listOf(INDEX_COLUMNS, '')})
  select ${listOf(INDEX_COLUMNS, 'i.')}
    from tenant.record_index i
    join jsonb_to_recordset($2::jsonb) as k(type_id uuid, record_id uuid)
      on i.type_id = k.type_id and i.record_id = k.record_id
   where i.tenant_id = $1::uuid`;
/** The old rows v2 does not hold yet; what is there was written since, so it is newer. */
const ADOPT_ROWS = `with written as (
    insert into tenant.records_v2 as v (${listOf(RECORD_COLUMNS, '')}, data_long)
    select ${listOf(RECORD_COLUMNS, 'r.')}, '{}'::jsonb
      from tenant.records r
     where r.tenant_id = $1::uuid
    on conflict (tenant_id, id) do nothing
    returning v.id, v.type_id
  )
  select w.id::text as id, w.type_id::text as type_id from written w`;

const STATE_ROW = `select s.value from tenant.storage_state s
  where s.tenant_id = $1::uuid and s.key = 'records'`;
const SET_STATE = `insert into tenant.storage_state (tenant_id, key, value, updated_at)
  values ($1::uuid, 'records', $2, now())
  on conflict (tenant_id, key) do update set value = excluded.value, updated_at = now()`;
const SET_LOCK_TIMEOUT = `set local lock_timeout = '${LOCK_TIMEOUT}'`;
/** The key of the shared lock of tenant-db.ts, taken exclusively until the transaction ends. */
const EXCLUSIVE_LOCK = `select pg_advisory_xact_lock(hashtextextended('erp.records:' || ($1::uuid)::text, 0))`;
const CLEAR_NOTES = `delete from tenant.records_copy_dirty d where d.tenant_id = $1::uuid`;
/** Counts noted rows up to one more than the catch-up threshold. */
const COUNT_NOTES = `select count(*)::int as n from (
    select 1 from tenant.records_copy_dirty d where d.tenant_id = $1::uuid limit ${CATCH_UP_ABOVE + 1}
  ) x`;
const TAKE_NOTES = `with taken as (
    delete from tenant.records_copy_dirty d
     where d.tenant_id = $1::uuid
       and d.seq in (select n.seq from tenant.records_copy_dirty n
                      where n.tenant_id = $1::uuid order by n.seq limit ${CATCH_UP_ROUND})
    returning d.id
  )
  select distinct t.id::text as id from taken t`;
const TAKE_ALL_NOTES = `with taken as (
    delete from tenant.records_copy_dirty d where d.tenant_id = $1::uuid returning d.id
  )
  select distinct t.id::text as id from taken t`;
/**
 * Whether an old row follows `after`: the first one in id order, read from the primary key (an
 * `exists` let the planner scan the table until a row matched, past every row already copied).
 */
const MORE_AFTER = `select (
    select r.id from tenant.records r
     where r.tenant_id = $1::uuid and r.id > coalesce($2::uuid, '${NIL}'::uuid)
     order by r.id limit 1
  ) is not null as more`;
/**
 * One check batch: its last id, and the ids whose v2 row is missing or older. The v2 row of each id
 * is read by a subselect on the primary key: a `not exists` became an anti join that the planner
 * could run as a hash join over the tenant's whole v2 part (T02BS18a).
 */
const CHECK_BATCH = `with batch as (
    select r.id, r.version from tenant.records r
     where r.tenant_id = $1::uuid and r.id > coalesce($2::uuid, '${NIL}'::uuid)
     order by r.id limit ${SPLIT_BATCH}
  )
  select (select b.id::text from batch b order by b.id desc limit 1) as last,
         coalesce((select jsonb_agg(b.id::text order by b.id) from batch b
                    where not coalesce((select v.version >= b.version from tenant.records_v2 v
                                         where v.tenant_id = $1::uuid and v.id = b.id), false)),
                  '[]'::jsonb) as failing`;

/**
 * The engine's statements, exported for the plan test (`test/records-split-plan.test.ts`), which
 * explains them as they are on a large tenant. The engine itself uses the constants above.
 */
export const SPLIT_SQL = {
  COPY_AFTER,
  COPY_IDS,
  DELETE_GONE,
  DELETE_INDEX,
  COPY_INDEX,
  ADOPT_ROWS,
  COUNT_NOTES,
  TAKE_NOTES,
  TAKE_ALL_NOTES,
  MORE_AFTER,
  CHECK_BATCH,
} as const;

// ---------- one transaction's work ----------

type CopiedRow = {
  id: string;
  type_id: string;
  written: boolean;
  current: boolean;
};
interface IndexKey {
  type_id: string;
  record_id: string;
}
/** What a change applied: its rows, when it took the exclusive lock, the last id of a batch. */
interface Applied {
  rows: number;
  written: number;
  acquired: number | null;
  last?: string | null;
}

/** Replaces the v2 index rows of `keys` (`fill`: with the old ones; else only removes them). */
async function replaceIndex(
  tx: TenantWriteTx,
  remove: readonly IndexKey[],
  fill: readonly IndexKey[],
): Promise<void> {
  if (remove.length > 0) await tx.query(DELETE_INDEX, [tx.tenantId, JSON.stringify(remove)]);
  if (fill.length > 0) await tx.query(COPY_INDEX, [tx.tenantId, JSON.stringify(fill)]);
}

const keyOf = (r: { id: string; type_id: string }): IndexKey => ({
  type_id: r.type_id,
  record_id: r.id,
});

/**
 * Copies the given record ids again. Before the flip (`all`) nobody but this engine writes v2 rows
 * of the tenant, so the index rows of every id whose v2 row is not newer are replaced (an index
 * change alone leaves the record's version as it was), and an id with no old row left is removed
 * from v2. After the flip (`written`) the tenant's writers own v2: only the rows this statement
 * wrote, and so locked, get their index rows replaced.
 */
async function copyIds(
  tx: TenantWriteTx,
  ids: readonly string[],
  mode: 'all' | 'written',
): Promise<Applied> {
  if (ids.length === 0) return { rows: 0, written: 0, acquired: null };
  const param = JSON.stringify(ids);
  const rows = await tx.query<CopiedRow>(COPY_IDS, [tx.tenantId, param]);
  const gone =
    mode === 'all'
      ? await tx.query<{ id: string; type_id: string }>(DELETE_GONE, [tx.tenantId, param])
      : [];
  const fill = rows.filter((r) => (mode === 'all' ? r.current : r.written)).map(keyOf);
  await replaceIndex(tx, [...fill, ...gone.map(keyOf)], fill);
  const written = rows.filter((r) => r.written).length + gone.length;
  return { rows: rows.length + gone.length, written, acquired: null };
}

/** Takes the tenant's exclusive records lock; resolves to the time it was granted. */
async function lockExclusively(tx: TenantWriteTx): Promise<number> {
  await tx.query(SET_LOCK_TIMEOUT);
  await tx.query(EXCLUSIVE_LOCK, [tx.tenantId]);
  return performance.now();
}

function stageChange(
  tenantId: string,
  stage: SplitStage,
  apply: (tx: TenantWriteTx) => Promise<Applied>,
): Change<Applied> {
  return {
    actor: { userId: null, staffId: null, requestId: 'records-split' },
    action: ACTIONS[stage],
    object: { kind: 'tenant_storage', id: tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: (r) => ({ stage, rows: r.rows }),
    events: (r) => [{ topic: 'record_storage.changed', payload: { stage, rows: r.rows } }],
  };
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Commits a change of the engine, again after a short pause while it ends as `RETRIED` says. */
async function commitRetrying(db: TenantDb, change: Change<Applied>): Promise<Applied> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await commitChange(db, change);
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (typeof code !== 'string' || !RETRIED.has(code) || attempt >= MAX_ATTEMPTS) throw error;
      await sleep(PAUSE_MS);
    }
  }
}

// ---------- saved state ----------

const PHASES: readonly string[] = ['walking', 'final', 'done'] satisfies Phase[];
const isText = (x: unknown): x is string => typeof x === 'string';
const isCount = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0;

/** The saved state, or null when there is none or it is not one this engine wrote. */
function parseState(state: Json | null): SavedState | null {
  if (state === null || typeof state !== 'object' || Array.isArray(state) || state.v !== 1) {
    return null;
  }
  const phases: Record<string, Phase> = {};
  const saved = state.phases;
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
    for (const [d, p] of Object.entries(saved))
      if (isText(p) && PHASES.includes(p)) phases[d] = p as Phase;
  }
  const dirty = Array.isArray(state.dirty) ? state.dirty.filter(isText) : [];
  const t = state.tenant;
  let tenant: Progress | null = null;
  if (t && typeof t === 'object' && !Array.isArray(t)) {
    const stage = t.stage;
    if (
      isText(t.tenantId) &&
      (stage === 'copy' || stage === 'catch_up' || stage === 'check') &&
      (t.after === null || isText(t.after)) &&
      isCount(t.rows) &&
      isCount(t.ms) &&
      isCount(t.lockMs) &&
      isCount(t.repaired)
    ) {
      tenant = {
        tenantId: t.tenantId,
        stage,
        after: t.after,
        rows: t.rows,
        ms: t.ms,
        lockMs: t.lockMs,
        repaired: t.repaired,
      };
    }
  }
  return { v: 1, phases, dirty, tenant };
}

const toJson = (s: SavedState): Json => ({
  v: s.v,
  phases: { ...s.phases },
  dirty: [...s.dirty],
  tenant: s.tenant ? { ...s.tenant } : null,
});

const round = (ms: number): number => Math.round(ms);

// ---------- the engine ----------

/**
 * Moves every tenant of the given databases to the split tables and sets each database's default
 * to `split` once its tenants are; resolves when every database is done. A second run on finished
 * databases changes nothing.
 */
export async function splitRecords(options: RecordsSplitOptions): Promise<RecordsSplitResult> {
  const started = performance.now();
  const log = options.log ?? ((line: string) => console.log(line));
  const databases = [...new Set(options.databases.map((d) => d.toLowerCase()))];
  const result: RecordsSplitResult = {
    tenants: [],
    rows: 0,
    ms: 0,
    lockMs: 0,
    repaired: 0,
    passes: 0,
  };
  let saved: SavedState | null = parseState(options.state);
  const save = async (state: SavedState): Promise<void> => {
    saved = state;
    await options.saveState(toJson(state));
  };

  for (;;) {
    // The phase of each database for this walk: a default of `split` means every tenant without a
    // state row already writes v2, so the walk only adopts those and moves the pinned ones.
    const phases: Record<string, Phase> = {};
    const defaults: Record<string, RecordStorageDefault> = {};
    for (const d of databases) {
      if (saved?.phases[d] === 'done') {
        phases[d] = 'done';
        continue;
      }
      const value = await options.defaults.get(d);
      defaults[d] = value;
      phases[d] = value === 'split' ? 'final' : 'walking';
    }
    if (databases.every((d) => phases[d] === 'done')) break;

    result.passes += 1;
    const pass = result.passes;
    const dirty = new Set<string>((saved?.dirty ?? []).filter((d) => phases[d] === 'walking'));
    let state: SavedState = { v: 1, phases, dirty: [...dirty], tenant: saved?.tenant ?? null };
    saved = state;

    const at = async (
      point: SplitPoint,
      tenantId: string | null,
      databaseId: string | null,
    ): Promise<void> => {
      if (options.at) await options.at(point, { tenantId, databaseId, pass });
    };

    await options.walk(async (tenantId) => {
      const found = await options.databaseOf(tenantId);
      if (found === null) return;
      const databaseId = found.toLowerCase();
      const phase = phases[databaseId];
      if (phase === undefined) {
        throw new Error(
          `records-split: tenant ${tenantId} is in database "${databaseId}", which this run does not reach`,
        );
      }
      if (phase === 'done') return;
      const moved = await moveTenant({
        tenantId,
        databaseId,
        defaultValue: defaults[databaseId] ?? 'legacy',
        env: options.env,
        named: state.tenant?.tenantId === tenantId ? state.tenant : null,
        markDirty: () => {
          dirty.add(databaseId);
        },
        save: async (tenant) => {
          state = { ...state, dirty: [...dirty], tenant };
          await save(state);
        },
        at: (point) => at(point, tenantId, databaseId),
      });
      if (moved) {
        result.tenants.push(moved);
        result.rows += moved.rows;
        result.repaired += moved.repaired;
        result.lockMs = Math.max(result.lockMs, moved.lockMs);
        log(
          `records-split: tenant ${tenantId}: ${moved.rows} rows in ${round(moved.ms)} ms, longest lock ${round(moved.lockMs)} ms, repaired ${moved.repaired}`,
        );
      }
    });
    await at('pass', null, null);

    // A database whose walk found nothing to move gets the default `split`, and one more walk for
    // the tenants made meanwhile without a state row; after that walk it is done.
    const next: Record<string, Phase> = {};
    for (const d of databases) {
      const phase = phases[d] ?? 'walking';
      if (phase === 'walking' && !dirty.has(d)) {
        await options.defaults.set(d, 'split');
        log(`records-split: database ${d}: default split after walk ${pass}`);
        await at('default', null, d);
        next[d] = 'final';
      } else {
        next[d] = phase === 'final' ? 'done' : phase;
      }
    }
    await save({ v: 1, phases: next, dirty: [], tenant: null });
  }

  result.ms = performance.now() - started;
  log(
    `records-split: done: ${result.tenants.length} tenants, ${result.rows} rows in ${round(result.ms)} ms, longest lock ${round(result.lockMs)} ms, repaired ${result.repaired}`,
  );
  return result;
}

interface MoveContext {
  tenantId: string;
  databaseId: string;
  /** The default of the tenant's database when this walk began. */
  defaultValue: RecordStorageDefault;
  env: Env | undefined;
  /** The saved progress when it names this tenant. */
  named: Progress | null;
  markDirty(): void;
  save(progress: Progress | null): Promise<void>;
  at(point: SplitPoint): Promise<void>;
}

/** Moves one tenant; resolves to what it did, or null when there was nothing to do. */
async function moveTenant(c: MoveContext): Promise<TenantSplit | null> {
  const db = tenantDbFor(c.tenantId, 'migrator', c.env);
  const startedAt = performance.now();
  const changes = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<SplitStage, number>;
  const [row] = await db.read((tx) => tx.query<{ value: string }>(STATE_ROW, [tx.tenantId]));
  const value = (row?.value ?? null) as RecordStorage | null;

  if (value === null && c.defaultValue === 'split') {
    return adopt(c, db, startedAt, changes);
  }
  // Already moved, unless a stopped run flipped it and its progress still names it.
  if (value === 'split' && c.named === null) return null;

  c.markDirty();
  const fresh = (): Progress => ({
    tenantId: c.tenantId,
    stage: 'copy',
    after: null,
    rows: 0,
    ms: 0,
    lockMs: 0,
    repaired: 0,
  });
  let p: Progress;
  let kind: TenantSplit['kind'] = 'moved';
  if (value === 'split') {
    // A stopped run flipped this tenant: its check is all that is left.
    const named = c.named ?? fresh();
    // Flipped before the progress said `check`: the check starts at the first row.
    p = named.stage === 'check' ? { ...named } : { ...named, stage: 'check', after: null };
    kind = 'resumed';
  } else if (value === 'copying') {
    // The begin committed before the stop; the noted ids are kept, so the copy goes on where its
    // progress says (from the start when the progress was not saved).
    p = c.named && c.named.stage !== 'check' ? { ...c.named } : fresh();
  } else {
    p = fresh();
    const applied = await commitRetrying(
      db,
      stageChange(c.tenantId, 'begin', async (tx) => {
        const acquired = await lockExclusively(tx);
        const [current] = await tx.query<{ value: string }>(STATE_ROW, [tx.tenantId]);
        if (current?.value === 'split' || current?.value === 'copying') {
          throw new Error(
            `records-split: tenant ${c.tenantId} became ${current.value} while the step began`,
          );
        }
        await tx.query(CLEAR_NOTES, [tx.tenantId]);
        await tx.query(SET_STATE, [tx.tenantId, 'copying']);
        await c.at('begin');
        return { rows: 0, written: 0, acquired };
      }),
    );
    changes.begin += 1;
    p.lockMs = Math.max(p.lockMs, heldSince(applied));
    await c.at('begun');
  }
  const base = p.ms;
  const progress = (): Progress => ({ ...p, ms: base + (performance.now() - startedAt) });
  await c.save(progress());

  if (p.stage === 'copy') {
    // Copy: keyset batches of SPLIT_BATCH rows. The read before a batch keeps a full last batch
    // from leaving an empty change behind.
    let more = (
      await db.read((tx) => tx.query<{ more: boolean }>(MORE_AFTER, [tx.tenantId, p.after]))
    )[0]?.more;
    while (more) {
      const after = p.after;
      const batch = await commitRetrying(
        db,
        stageChange(c.tenantId, 'copy', async (tx) => {
          const rows = await tx.query<CopiedRow>(COPY_AFTER, [tx.tenantId, after]);
          const fill = rows.filter((r) => r.current).map(keyOf);
          await replaceIndex(tx, fill, fill);
          await c.at('copy');
          return {
            rows: rows.length,
            written: rows.filter((r) => r.written).length,
            acquired: null,
            last: rows[rows.length - 1]?.id ?? null,
          };
        }),
      );
      changes.copy += 1;
      await c.at('copied');
      if (batch.last) p.after = batch.last;
      p.rows += batch.rows;
      await c.save(progress());
      more =
        batch.rows >= SPLIT_BATCH &&
        (await db.read((tx) => tx.query<{ more: boolean }>(MORE_AFTER, [tx.tenantId, p.after])))[0]
          ?.more;
    }
    p.stage = 'catch_up';
    p.after = null;
    await c.save(progress());
  }

  if (p.stage === 'catch_up') {
    // Catch up: the ids writers noted meanwhile, a round at a time, until few are left.
    for (let rounds = 0; rounds < MAX_CATCH_UP_ROUNDS; rounds += 1) {
      const [count] = await db.read((tx) => tx.query<{ n: number }>(COUNT_NOTES, [tx.tenantId]));
      if ((count?.n ?? 0) <= CATCH_UP_ABOVE) break;
      await commitRetrying(
        db,
        stageChange(c.tenantId, 'catch_up', async (tx) => {
          const ids = (await tx.query<{ id: string }>(TAKE_NOTES, [tx.tenantId])).map((r) => r.id);
          const applied = await copyIds(tx, ids, 'all');
          await c.at('catch_up');
          return applied;
        }),
      );
      changes.catch_up += 1;
      await c.at('caught_up');
    }

    // Flip: under the exclusive lock no writer of the tenant runs, so the remaining noted ids are
    // all there is; then the state `split`, which every later transaction reads after the lock.
    const applied = await commitRetrying(
      db,
      stageChange(c.tenantId, 'flip', async (tx) => {
        const acquired = await lockExclusively(tx);
        const ids = (await tx.query<{ id: string }>(TAKE_ALL_NOTES, [tx.tenantId])).map(
          (r) => r.id,
        );
        const copied = await copyIds(tx, ids, 'all');
        await tx.query(SET_STATE, [tx.tenantId, 'split']);
        await c.at('flip');
        return { ...copied, acquired };
      }),
    );
    changes.flip += 1;
    p.lockMs = Math.max(p.lockMs, heldSince(applied));
    await c.at('flipped');
    p.stage = 'check';
    p.after = null;
    await c.save(progress());
  }

  // Check: every old row has a v2 row with the same or a higher version. The old rows no longer
  // change (the guard refuses writes of the app roles to them), so a batch read is stable.
  for (;;) {
    const after = p.after;
    const [batch] = await db.read((tx) =>
      tx.query<{ last: string | null; failing: string[] }>(CHECK_BATCH, [tx.tenantId, after]),
    );
    if (!batch?.last) break;
    await c.at('check');
    if (batch.failing.length > 0) {
      const failing = batch.failing;
      const applied = await commitRetrying(
        db,
        stageChange(c.tenantId, 'repair', async (tx) => {
          const copied = await copyIds(tx, failing, 'written');
          return { rows: copied.written, written: copied.written, acquired: null };
        }),
      );
      changes.repair += 1;
      p.repaired += applied.written;
    }
    p.after = batch.last;
    await c.save(progress());
  }

  await c.at('tenant');
  const done = progress();
  await c.save(null);
  return {
    tenantId: c.tenantId,
    databaseId: c.databaseId,
    kind,
    rows: done.rows,
    ms: done.ms,
    lockMs: done.lockMs,
    repaired: done.repaired,
    changes,
  };
}

/** How long the exclusive lock of a committed change was held: from granted until now. */
function heldSince(applied: Applied): number {
  return applied.acquired === null ? 0 : performance.now() - applied.acquired;
}

/**
 * A tenant without a state row once its database's default is `split` (made between the last
 * walk and the default change). Its writes since the change went to v2, so writing `copying` would
 * hide them: under the exclusive lock, the old rows v2 does not hold yet are copied with their
 * index rows (what v2 holds was written since, so it is newer), then the state `split`.
 */
async function adopt(
  c: MoveContext,
  db: TenantDb,
  startedAt: number,
  changes: Record<SplitStage, number>,
): Promise<TenantSplit> {
  const applied = await commitRetrying(
    db,
    stageChange(c.tenantId, 'flip', async (tx) => {
      const acquired = await lockExclusively(tx);
      const [current] = await tx.query<{ value: string }>(STATE_ROW, [tx.tenantId]);
      if (current) {
        throw new Error(
          `records-split: tenant ${c.tenantId} got the state ${current.value} while it was adopted`,
        );
      }
      const rows = await tx.query<{ id: string; type_id: string }>(ADOPT_ROWS, [tx.tenantId]);
      const keys = rows.map(keyOf);
      await replaceIndex(tx, keys, keys);
      await tx.query(SET_STATE, [tx.tenantId, 'split']);
      await c.at('adopt');
      return { rows: rows.length, written: rows.length, acquired };
    }),
  );
  changes.flip += 1;
  return {
    tenantId: c.tenantId,
    databaseId: c.databaseId,
    kind: 'adopted',
    rows: applied.rows,
    ms: performance.now() - startedAt,
    lockMs: heldSince(applied),
    repaired: 0,
    changes,
  };
}

/**
 * The options of the online step: every tenant of `platform.tenants` whatever its status (the
 * runner's tenant cursor), the tenant databases the environment names (the step file puts
 * `migratorDatabaseIds` in their place, which adds those of the registry) and their
 * `storage.defaults`, the step's saved state.
 */
export function stepSplitOptions(ctx: OnlineStepContext): RecordsSplitOptions {
  const env = ctx.env;
  return {
    env,
    databases: Object.keys(loadDbEnv('migrator', commandEnv(undefined, env)).tenantUrls),
    walk: (fn) => ctx.forEachTenant((_db, tenantId) => fn(tenantId), { all: true }),
    async databaseOf(tenantId) {
      const runtime = await ctx.platform.tenant_runtime(tenantId);
      return runtime ? runtime.databaseId : null;
    },
    defaults: {
      get: (databaseId) => recordStorageDefault(databaseId, env),
      set: (databaseId, value) => setRecordStorageDefault(databaseId, value, env),
    },
    state: ctx.state,
    saveState: (state) => ctx.saveState(state),
  };
}

// ---------- status and the way back (`pnpm db:storage`) ----------

/** The tenants of one tenant database by their effective records state. */
export interface DatabaseStorageStatus {
  databaseId: string;
  /** Its `storage.defaults` row; null for a database this target does not reach. */
  default: RecordStorageDefault | null;
  /** Tenants per state; all zero when the database is not reached. */
  counts: Record<RecordStorage, number>;
  /** Tenants of `platform.tenants` in this database that were not read (it is not reached). */
  unread: number;
}

/** One tenant of `platform.tenants`, any status, with its tenant database. */
export interface StatusTenant {
  id: string;
  databaseId: string;
}

/**
 * Where the tenant databases of a target (the environment's and those of the registry in use that
 * have a URL) stand in the switch: per database its default and the given tenants (every row of
 * `platform.tenants`, any status, which the caller lists on its platform connection) by their
 * effective state (their row, else the default), each read in a read transaction of the tenant as
 * the migrator. Writes nothing.
 */
export async function recordStorageStatus(
  list: readonly StatusTenant[],
  env?: Env,
): Promise<DatabaseStorageStatus[]> {
  const commandVars = registryEnv(undefined, env);
  const reached = (await ownerTargets(commandVars)).filter((t) => t.url !== null).map((t) => t.id);
  const tenants = list.map((t) => ({ id: t.id, databaseId: t.databaseId.toLowerCase() }));
  const ids = [...new Set([...reached, ...tenants.map((t) => t.databaseId)])].sort((a, b) =>
    a === 'main' ? -1 : b === 'main' ? 1 : a < b ? -1 : a > b ? 1 : 0,
  );
  const out: DatabaseStorageStatus[] = [];
  for (const databaseId of ids) {
    const counts: Record<RecordStorage, number> = { legacy: 0, copying: 0, split: 0 };
    const mine = tenants.filter((t) => t.databaseId === databaseId);
    if (!reached.includes(databaseId)) {
      out.push({ databaseId, default: null, counts, unread: mine.length });
      continue;
    }
    const value = await recordStorageDefault(databaseId, commandVars);
    for (const t of mine) {
      const state = await tenantDbFor(t.id, 'migrator', commandVars).read(
        async (tx) => tx.storage.records,
      );
      counts[state] += 1;
    }
    out.push({ databaseId, default: value, counts, unread: 0 });
  }
  return out;
}

/** What `revertTenantRecords` did. */
export interface TenantRevert {
  tenantId: string;
  /** The tenant's effective state before; `legacy` means nothing was done. */
  previous: RecordStorage;
  /** Old rows written from the split table (missing or older there). */
  records: number;
  /** Old rows removed because the split table no longer holds them. */
  removed: number;
  /** The tenant's index rows now in `tenant.record_index` (copied from `record_index_v2`). */
  indexRows: number;
  /** How long the exclusive lock was held. */
  lockMs: number;
}

/** How long the revert waits for the exclusive tenant lock. */
const REVERT_LOCK_TIMEOUT = '10s';

// Every statement names the tenant ($1) in its `where`.
const REVERT_RECORDS = `with written as (
    insert into tenant.records as r (${listOf(RECORD_COLUMNS, '')})
    select ${listOf(
      RECORD_COLUMNS.filter((c) => c !== 'data'),
      'v.',
    )}, v.data || coalesce(v.data_long, '{}'::jsonb)
      from tenant.records_v2 v
     where v.tenant_id = $1::uuid
    on conflict (tenant_id, id) do update set ${UPDATE_SET}
     where r.version < excluded.version
    returning r.id
  )
  select count(*)::int as n from written`;
/** An old row whose record the split table no longer holds was removed there since the split. */
const REVERT_GONE = `with gone as (
    delete from tenant.records r
     where r.tenant_id = $1::uuid
       and not exists (select from tenant.records_v2 v where v.tenant_id = $1::uuid and v.id = r.id)
    returning r.id
  )
  select count(*)::int as n from gone`;
const REVERT_INDEX_CLEAR = `delete from tenant.record_index i where i.tenant_id = $1::uuid`;
/**
 * The old index rows of the records the split tables hold (a record row or an index row there):
 * for a tenant not adopted yet, whose old records missing from v2 keep their own index rows.
 */
const REVERT_INDEX_CLEAR_HELD = `delete from tenant.record_index i
  where i.tenant_id = $1::uuid
    and (exists (select from tenant.records_v2 v where v.tenant_id = $1::uuid and v.id = i.record_id)
      or exists (select from tenant.record_index_v2 j
                  where j.tenant_id = $1::uuid and j.type_id = i.type_id and j.record_id = i.record_id))`;
const REVERT_INDEX_FILL = `with filled as (
    insert into tenant.record_index (${listOf(INDEX_COLUMNS, '')})
    select ${listOf(INDEX_COLUMNS, 'i.')} from tenant.record_index_v2 i where i.tenant_id = $1::uuid
    returning 1
  )
  select count(*)::int as n from filled`;

/**
 * Puts one tenant back on the old tables (an emergency tool, design part-02 section 3): one
 * `commitChange` as the migrator under the exclusive tenant lock (waited for up to 10 seconds; the
 * tenant's writes wait or fail meanwhile). Every row of `records_v2` goes into `tenant.records`
 * with `data || data_long` as `data` when the old row is missing or older; an old row the split
 * table no longer holds is removed; the tenant's old index rows are replaced by its v2 ones; the
 * state becomes `legacy`. Nothing is deleted from the v2 tables. A tenant already `legacy` is left
 * as it is. A tenant being copied is refused: its writes still go to the old tables, and the
 * online step would flip it back over writes it never noted.
 */
export async function revertTenantRecords(tenantId: string, env?: Env): Promise<TenantRevert> {
  const db = tenantDbFor(tenantId, 'migrator', env);
  const previous = await db.read(async (tx) => tx.storage.records);
  const nothing = { tenantId, records: 0, removed: 0, indexRows: 0, lockMs: 0 };
  if (previous === 'legacy') return { ...nothing, previous };
  if (previous === 'copying') {
    throw new Error(
      `tenant ${tenantId} is being copied by the online step; its records are still in the old tables`,
    );
  }
  const applied = await commitChange(db, {
    actor: { userId: null, staffId: null, requestId: 'records-revert' },
    action: 'record_storage.revert',
    object: { kind: 'tenant_storage', id: tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(`set local lock_timeout = '${REVERT_LOCK_TIMEOUT}'`);
      await tx.query(EXCLUSIVE_LOCK, [tx.tenantId]);
      const acquired = performance.now();
      // The state as the lock leaves it: another revert may have run while this one waited.
      const [row] = await tx.query<{ value: string }>(STATE_ROW, [tx.tenantId]);
      const [fallback] = await tx.query<{ value: string }>(
        `select d.value from storage.defaults d where d.key = 'records'`,
      );
      const now = row?.value ?? fallback?.value;
      if (now !== 'split') {
        throw new Error(`tenant ${tenantId} became ${String(now)} while the revert waited`);
      }
      // A tenant without a state row follows a `split` default. When it was made before the
      // default changed and the online step has not adopted it yet, its old tables still hold rows
      // the split tables never got (T02BS07, the residual window): they are kept with their index
      // rows. Only a state row `split` (the engine's flip or adoption, after which every old row
      // had a v2 row) makes an old row missing from v2 a removal.
      const adopted = row !== undefined;
      const [records] = await tx.query<{ n: number }>(REVERT_RECORDS, [tx.tenantId]);
      const [removed] = adopted
        ? await tx.query<{ n: number }>(REVERT_GONE, [tx.tenantId])
        : [{ n: 0 }];
      await tx.query(adopted ? REVERT_INDEX_CLEAR : REVERT_INDEX_CLEAR_HELD, [tx.tenantId]);
      const [index] = await tx.query<{ n: number }>(REVERT_INDEX_FILL, [tx.tenantId]);
      await tx.query(SET_STATE, [tx.tenantId, 'legacy']);
      return {
        records: records?.n ?? 0,
        removed: removed?.n ?? 0,
        indexRows: index?.n ?? 0,
        acquired,
      };
    },
    audit: (r) => ({
      stage: 'revert',
      rows: r.records,
      removed: r.removed,
      index_rows: r.indexRows,
    }),
    events: (r) => [
      { topic: 'record_storage.changed', payload: { stage: 'revert', rows: r.records } },
    ],
  });
  return {
    tenantId,
    previous,
    records: applied.records,
    removed: applied.removed,
    indexRows: applied.indexRows,
    lockMs: performance.now() - applied.acquired,
  };
}
