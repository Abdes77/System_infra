// The switch of the audit log to the dated tables (docs/design/part-11.md 2.3, 2.4 and 3.1, "Online
// step `1150_logs_switch`"; track T11A). The online step `packages/db/online/1150_logs_switch.ts`
// runs it once after a release, while people work; `pnpm db:logs switch` runs it again on demand
// and `pnpm db:logs status` shows where each database and tenant stands.
//
//   1. Per tenant database, the flag `logs` of `lifecycle.settings` is set to `v2` as the migrator
//      unless it is `v2` already; the time is saved (`flippedAt`) before the flag is written, so a
//      stop between the two never loses the wait. Then the run waits until `flippedAt` plus
//      `LOGS_SWITCH_WAIT_MS`, after which no process can still write the old tables (a process keeps
//      the flag 30 seconds, a worker transaction lasts at most 30 seconds). A database that was `v2`
//      before the step ever ran needs no wait.
//   2. Per active tenant (the walk), as the migrator: the owner run of the dated parts
//      (`maintainDatedParts`) from the time of the tenant's oldest UUID version 7 audit id, outside
//      any transaction of the tenant, so the months its rows belong to exist; then the copy of
//      `audit_log` into `audit_log_v2` in batches of 1,000 by id (`on conflict do nothing`); then
//      the delete pass: every old row without a twin is copied first (late rows a process wrote
//      after the copy passed them), then in batches of 1,000 only rows whose twin is equal in every
//      column are deleted. A row whose twin differs stays and is counted `mismatched`.
//
// Every copy and delete batch is one `commitChange` of the tenant as the migrator (tenancy §5.1),
// audit action `logs.copy`, `logs.catch_up` or `logs.delete` with `{ stage, rows }`, object
// `{ kind: 'tenant_logs', id: <tenant> }`, one event `logs.switched`. Every statement names the
// tenant (`$1`) in its `where`, and row-level security keeps it to that tenant too. Progress is
// saved after every batch, so a stopped run continues where it was; every write is safe to repeat.
// Not exported from the package entry: only owner code (the online step, `tools/db/logs.mjs`)
// holds the migrator's URLs; it imports this file by path.
import type { Change, Json, OnlineStepContext, TenantDb, TenantWriteTx } from './contract.ts';
import { DatedPartsError, formatDatedPartAction, maintainDatedParts } from './dated-parts.ts';
import { commandEnv, type Env, loadDbEnv } from './env.ts';
import { AUDIT_LOG_SOURCE, LOG_FLAG_CACHE_MS, type LogFlag, resetLogFlagCache } from './logs.ts';
import { connect } from './migrate.ts';
import { ownerTargets, registryEnv } from './migrate-targets.ts';
import { withToolLocks } from './move-guard.ts';
import { platformApi } from './platform-api.ts';
import { openTenantPool, tenantDbFor, tenantStatement } from './tenant-db.ts';
import { commitChange } from './write-path.ts';

/** Old rows per copy, catch-up and delete batch. */
export const LOGS_SWITCH_BATCH = 1000;
/** A worker's transaction limit (`setTransactionLimitMs(30000)` of the workers, design part-02 2.10). */
const WORKER_TRANSACTION_MS = 30_000;
/** Beyond the two: the server's idle backstop (2 s past the limit), clock skew, a slow commit. */
const WAIT_MARGIN_MS = 15_000;
/**
 * How long the switch waits after setting the flag before it copies: the flag cache of a process
 * plus a worker's transaction limit plus a margin (75 s; docs/DECISIONS.md T11AS07).
 */
export const LOGS_SWITCH_WAIT_MS = LOG_FLAG_CACHE_MS + WORKER_TRANSACTION_MS + WAIT_MARGIN_MS;
/** Rounds of the delete pass: another round runs while late rows without a twin turn up. */
const MAX_ROUNDS = 3;
/** Tenants with mismatched rows kept by name in the state; the total counts them all. */
const MAX_LISTED = 100;
const PAUSE_MS = 100;
const MAX_ATTEMPTS = 600;
/** A lock wait past `lock_timeout` and a deadlock: the change is whole or not at all, so retried. */
const RETRIED = new Set(['55P03', '40P01']);
const NIL = '00000000-0000-0000-0000-000000000000';

// ---------- SQL. Every statement names the tenant ($1) in its `where`. ----------

/** The columns of `tenant.audit_log` in its order, the same in `tenant.audit_log_v2` (1121). */
const COLUMNS = [
  'tenant_id',
  'id',
  'at',
  'actor_user_id',
  'actor_staff_id',
  'action',
  'object_kind',
  'object_id',
  'detail',
  'request_id',
] as const;
const cols = (alias: string): string => COLUMNS.map((c) => `${alias}.${c}`).join(', ');
const ALL = COLUMNS.join(', ');
/** True when the twin `v` of the old row `o` is equal in every column (nulls equal). */
const EQUAL = `row(${cols('o')}) is not distinct from row(${cols('v')})`;
const TWIN = `select from tenant.audit_log_v2 v where v.tenant_id = $1::uuid and v.id = o.id`;

/** Whether the tenant has old rows, and the time of its oldest UUID version 7 id. */
const HEAD = `select exists (select from tenant.audit_log o where o.tenant_id = $1::uuid) as any,
  (select tenant_fn.uuid7_time(o.id) from tenant.audit_log o
    where o.tenant_id = $1::uuid and substr(o.id::text, 15, 1) = '7'
    order by o.id limit 1) as oldest`;
/** Whether old rows follow the cursor `$2`. */
const MORE = `select exists (select from tenant.audit_log o
  where o.tenant_id = $1::uuid and o.id > $2::uuid) as more`;
/** Copies the next batch after `$2`; the rows seen, the rows inserted and the last id. */
const COPY = `with batch as (
    select ${cols('o')} from tenant.audit_log o
     where o.tenant_id = $1::uuid and o.id > $2::uuid
     order by o.id limit ${LOGS_SWITCH_BATCH}),
  ins as (
    insert into tenant.audit_log_v2 (${ALL})
    select ${cols('b')} from batch b where b.tenant_id = $1::uuid
    on conflict (tenant_id, id) do nothing
    returning 1)
  select (select count(*) from batch)::int as seen, (select count(*) from ins)::int as rows,
         (select b.id::text from batch b order by b.id desc limit 1) as last`;
/** Whether an old row has no twin. */
const TWINLESS = `select exists (select from tenant.audit_log o
  where o.tenant_id = $1::uuid and not exists (${TWIN})) as any`;
/** Copies up to a batch of old rows that have no twin. */
const CATCH_UP = `with ins as (
    insert into tenant.audit_log_v2 (${ALL})
    select ${cols('o')} from tenant.audit_log o
     where o.tenant_id = $1::uuid and not exists (${TWIN})
     order by o.id limit ${LOGS_SWITCH_BATCH}
    on conflict (tenant_id, id) do nothing
    returning 1)
  select (select count(*) from ins)::int as seen, (select count(*) from ins)::int as rows,
         null::text as last`;
/** Deletes, of the next batch after `$2`, the rows whose twin is equal in every column. */
const DELETE = `with batch as (
    select o.id from tenant.audit_log o
     where o.tenant_id = $1::uuid and o.id > $2::uuid
     order by o.id limit ${LOGS_SWITCH_BATCH}),
  gone as (
    delete from tenant.audit_log o
     using tenant.audit_log_v2 v
     where o.tenant_id = $1::uuid and o.id in (select b.id from batch b)
       and v.tenant_id = $1::uuid and v.id = o.id and ${EQUAL}
    returning 1)
  select (select count(*) from batch)::int as seen, (select count(*) from gone)::int as rows,
         (select b.id::text from batch b order by b.id desc limit 1) as last`;
/** The old rows without a twin, and those whose twin differs in a column. */
const LEFT = `select
    (select count(*) from tenant.audit_log o
      where o.tenant_id = $1::uuid and not exists (${TWIN}))::int as twinless,
    (select count(*) from tenant.audit_log o
       join tenant.audit_log_v2 v on v.tenant_id = $1::uuid and v.id = o.id
      where o.tenant_id = $1::uuid and not (${EQUAL}))::int as mismatched`;
/** The switch's own counts of one tenant, from its audit rows (`detail.rows`) in both tables. */
const COUNTS = `select
    coalesce(sum((a.detail->>'rows')::bigint)
      filter (where a.action in ('logs.copy', 'logs.catch_up')), 0)::bigint as copied,
    coalesce(sum((a.detail->>'rows')::bigint) filter (where a.action = 'logs.delete'), 0)::bigint
      as deleted,
    count(*)::int as batches
   from ${AUDIT_LOG_SOURCE} a
  where a.tenant_id = $1::uuid and a.object_kind = 'tenant_logs'
    and a.action in ('logs.copy', 'logs.catch_up', 'logs.delete')`;
const OLD_ROWS = `select count(*)::bigint as old from tenant.audit_log o where o.tenant_id = $1::uuid`;

/** The flag of one database and how long ago it last changed (the database's clock). */
const READ_FLAG = `select value, (extract(epoch from now() - updated_at) * 1000)::float8 as age_ms,
  updated_at from lifecycle.settings where key = 'logs'`;
const SET_V2 = `insert into lifecycle.settings (key, value, updated_at) values ('logs', 'v2', now())
  on conflict (key) do update set value = 'v2', updated_at = now()
  where lifecycle.settings.value <> 'v2'`;

// ---------- options, state and result ----------

/** The stages that write, each its own audit action. */
export type LogsSwitchStage = 'copy' | 'catch_up' | 'delete';

/**
 * Where the engine calls `at` (tests stop or pace a run there; a throw stops the run): `flipped`
 * once every flag is `v2` and saved; `waiting` just before the wait; `parts` after a tenant's
 * owner run of the parts; `copied`, `caught_up` and `deleted` after a batch committed and before
 * its progress is saved; `tenant` once a tenant is done, before its progress is cleared.
 */
export type LogsSwitchPoint =
  | 'flipped'
  | 'waiting'
  | 'parts'
  | 'copied'
  | 'caught_up'
  | 'deleted'
  | 'tenant';
export interface LogsSwitchPlace {
  tenantId: string | null;
  databaseId: string | null;
}

export interface LogsSwitchOptions {
  /** Database settings of the run (`ctx.env`); the process environment when absent. */
  env?: Env;
  /** The tenant databases of the run, by id. */
  databases: readonly string[];
  /** The walk over the tenants (the step: the active ones, continuing after a stopped walk). */
  walk(fn: (tenantId: string) => Promise<void>): Promise<void>;
  /** The tenant database of a tenant; null for a tenant that no longer exists. */
  databaseOf(tenantId: string): Promise<string | null>;
  /** What `saveState` stored last, or null. */
  state: Json | null;
  saveState(state: Json): Promise<void>;
  log?: (line: string) => void;
  at?: (point: LogsSwitchPoint, place: LogsSwitchPlace) => void | Promise<void>;
  /** The clock of the wait, in ms (default `Date.now`). */
  clock?: () => number;
  /** Waits `ms` (default a timer). Tests pass one that moves their clock. */
  wait?: (ms: number) => Promise<void>;
  /** The wait after the flag (default `LOGS_SWITCH_WAIT_MS`). */
  waitMs?: number;
  /**
   * A database that is `v2` without a saved `flippedAt` waits the rest of the wait counted from
   * the flag's last change (`updated_at`): for runs that keep no state (`pnpm db:logs switch`).
   * The online step leaves it off: such a database was `v2` before the step ever ran.
   */
  waitForRecentFlag?: boolean;
}

/** One tenant this run switched. */
export interface TenantLogsSwitch {
  tenantId: string;
  databaseId: string;
  /** Old rows copied into the new table (copy and catch-up) by this run. */
  copied: number;
  /** Old rows deleted by this run, each with an equal twin. */
  deleted: number;
  /** Old rows left whose twin differs in a column (target 0). */
  mismatched: number;
  /** Old rows left without a twin (rows still written after the last round; read through the union). */
  left: number;
}
export interface LogsSwitchResult {
  /** The databases whose flag this run set to `v2`. */
  flipped: string[];
  /** How long this run waited, ms. */
  waitedMs: number;
  tenants: TenantLogsSwitch[];
  copied: number;
  deleted: number;
  mismatched: number;
}

/** The tenant being switched, saved after every batch. */
interface Progress {
  tenantId: string;
  stage: 'copy' | 'delete';
  /** The last id the copy or the delete finished. */
  after: string | null;
  round: number;
  copied: number;
  deleted: number;
}
interface SavedState {
  v: 1;
  /** Per database: when this switch set its flag (ISO), or null when it was `v2` before. */
  flippedAt: Record<string, string | null>;
  tenant: Progress | null;
  /**
   * The last tenant finished: the runner saves its walk cursor only after the tenant returns, so
   * a stop in between walks it again, and its counts must not be added twice.
   */
  done: string | null;
  /** Tenants done, and their counts, over every run of this step. */
  tenants: number;
  copied: number;
  deleted: number;
  mismatched: number;
  /** Tenants with mismatched rows (the first 100). */
  mismatches: { tenantId: string; mismatched: number }[];
}

const isText = (x: unknown): x is string => typeof x === 'string';
const isCount = (x: unknown): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
const isObject = (x: unknown): x is Record<string, Json> =>
  x !== null && typeof x === 'object' && !Array.isArray(x);

/** The saved state, or a fresh one when there is none or it is not one this engine wrote. */
function parseState(state: Json | null): SavedState {
  const fresh: SavedState = {
    v: 1,
    flippedAt: {},
    tenant: null,
    done: null,
    tenants: 0,
    copied: 0,
    deleted: 0,
    mismatched: 0,
    mismatches: [],
  };
  if (!isObject(state) || state.v !== 1) return fresh;
  if (isObject(state.flippedAt)) {
    for (const [d, at] of Object.entries(state.flippedAt)) {
      if (at === null || (isText(at) && !Number.isNaN(Date.parse(at)))) fresh.flippedAt[d] = at;
    }
  }
  const t = state.tenant;
  if (
    isObject(t) &&
    isText(t.tenantId) &&
    (t.stage === 'copy' || t.stage === 'delete') &&
    (t.after === null || isText(t.after)) &&
    isCount(t.round) &&
    isCount(t.copied) &&
    isCount(t.deleted)
  ) {
    fresh.tenant = {
      tenantId: t.tenantId,
      stage: t.stage,
      after: t.after,
      round: t.round,
      copied: t.copied,
      deleted: t.deleted,
    };
  }
  if (isText(state.done)) fresh.done = state.done;
  for (const key of ['tenants', 'copied', 'deleted', 'mismatched'] as const) {
    const value = state[key];
    if (isCount(value)) fresh[key] = value;
  }
  if (Array.isArray(state.mismatches)) {
    for (const m of state.mismatches) {
      if (isObject(m) && isText(m.tenantId) && isCount(m.mismatched)) {
        fresh.mismatches.push({ tenantId: m.tenantId, mismatched: m.mismatched });
      }
    }
  }
  return fresh;
}

const toJson = (s: SavedState): Json => ({
  v: s.v,
  flippedAt: { ...s.flippedAt },
  tenant: s.tenant ? { ...s.tenant } : null,
  done: s.done,
  tenants: s.tenants,
  copied: s.copied,
  deleted: s.deleted,
  mismatched: s.mismatched,
  mismatches: s.mismatches.map((m) => ({ ...m })),
});

// ---------- the flag ----------

interface FlagRow {
  value: string | null;
  ageMs: number;
  updatedAt: Date | null;
}

/** The flag `logs` of one tenant database, as the migrator; a missing row counts as `legacy`. */
async function readFlag(databaseId: string, env: Env | undefined): Promise<FlagRow> {
  const sql = await openTenantPool(databaseId, 'migrator', env);
  const [row] = await tenantStatement(sql, databaseId, 'migrator', env, READ_FLAG);
  if (!row) return { value: null, ageMs: Number.POSITIVE_INFINITY, updatedAt: null };
  return {
    value: String(row.value),
    ageMs: Number(row.age_ms),
    updatedAt: row.updated_at === null ? null : new Date(row.updated_at as string | Date),
  };
}

// ---------- batches ----------

interface Batch {
  seen: number;
  rows: number;
  last: string | null;
}

const ACTIONS: Record<LogsSwitchStage, string> = {
  copy: 'logs.copy',
  catch_up: 'logs.catch_up',
  delete: 'logs.delete',
};

function batchChange(tenantId: string, stage: LogsSwitchStage, text: string, after: string | null) {
  const change: Change<Batch> = {
    actor: { userId: null, staffId: null, requestId: 'logs-switch' },
    action: ACTIONS[stage],
    object: { kind: 'tenant_logs', id: tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx: TenantWriteTx) => {
      const params = stage === 'catch_up' ? [tx.tenantId] : [tx.tenantId, after ?? NIL];
      const [row] = await tx.query<{ seen: number; rows: number; last: string | null }>(
        text,
        params,
      );
      return { seen: row?.seen ?? 0, rows: row?.rows ?? 0, last: row?.last ?? null };
    },
    audit: (r) => ({ stage, rows: r.rows }),
    events: (r) => [{ topic: 'logs.switched', payload: { stage, rows: r.rows } }],
  };
  return change;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Commits a batch, again after a short pause while it ends as `RETRIED` says. */
async function commitRetrying(db: TenantDb, change: Change<Batch>): Promise<Batch> {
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

/** One fixed read of the tenant as the migrator. */
async function readOne<R extends Record<string, unknown>>(
  db: TenantDb,
  text: string,
  params: (tenantId: string) => unknown[],
): Promise<R> {
  const [row] = await db.read((tx) => tx.query<R>(text, params(tx.tenantId)));
  if (!row) throw new Error('logs-switch: a read returned no row');
  return row;
}

// ---------- the engine ----------

/**
 * Sets the flag of every database to `v2`, waits, then copies and deletes the old audit rows of
 * every tenant of the walk. A second run on a switched target changes nothing.
 */
export async function switchLogs(options: LogsSwitchOptions): Promise<LogsSwitchResult> {
  const log = options.log ?? ((line: string) => console.log(line));
  const clock = options.clock ?? Date.now;
  const wait = options.wait ?? sleep;
  const waitMs = options.waitMs ?? LOGS_SWITCH_WAIT_MS;
  const env = options.env;
  const databases = [...new Set(options.databases.map((d) => d.toLowerCase()))].sort();
  const result: LogsSwitchResult = {
    flipped: [],
    waitedMs: 0,
    tenants: [],
    copied: 0,
    deleted: 0,
    mismatched: 0,
  };
  let state = parseState(options.state);
  const save = async (next: SavedState): Promise<void> => {
    state = next;
    await options.saveState(toJson(next));
  };
  const at = async (point: LogsSwitchPoint, place: LogsSwitchPlace): Promise<void> => {
    if (options.at) await options.at(point, place);
  };

  // 1. The flags. The time is saved before the flag is written: a stop in between flips again
  // with a new time, so the wait always counts from a time at or before the flag changed.
  for (const databaseId of databases) {
    const flag = await readFlag(databaseId, env);
    if (flag.value !== 'v2') {
      await save({
        ...state,
        flippedAt: { ...state.flippedAt, [databaseId]: new Date(clock()).toISOString() },
      });
      const sql = await openTenantPool(databaseId, 'migrator', env);
      await tenantStatement(sql, databaseId, 'migrator', env, SET_V2);
      result.flipped.push(databaseId);
      log(
        `logs.switch.flag ${JSON.stringify({ databaseId, from: flag.value ?? 'none', to: 'v2' })}`,
      );
    } else if (!(databaseId in state.flippedAt)) {
      const recent = options.waitForRecentFlag === true && flag.ageMs < waitMs;
      await save({
        ...state,
        flippedAt: {
          ...state.flippedAt,
          [databaseId]: recent ? new Date(clock() - Math.max(0, flag.ageMs)).toISOString() : null,
        },
      });
    }
  }
  // This process writes the new tables from here on (its own batches included).
  resetLogFlagCache();
  await at('flipped', { tenantId: null, databaseId: null });

  // 2. The wait, from the latest flip of the run's databases.
  const times = databases
    .map((d) => state.flippedAt[d])
    .filter((t): t is string => isText(t))
    .map((t) => Date.parse(t));
  if (times.length > 0) {
    const left = Math.max(...times) + waitMs - clock();
    if (left > 0) {
      log(`logs.switch.wait ${JSON.stringify({ ms: Math.round(left) })}`);
      await at('waiting', { tenantId: null, databaseId: null });
      await wait(left);
      result.waitedMs = left;
    }
  }

  // 3. The tenants.
  await options.walk(async (tenantId) => {
    // Finished and counted by an earlier run that stopped before the walk saved its cursor.
    if (state.tenant === null && state.done === tenantId) return;
    const found = await options.databaseOf(tenantId);
    if (found === null) return;
    const databaseId = found.toLowerCase();
    if (!databases.includes(databaseId)) {
      throw new Error(
        `logs-switch: tenant ${tenantId} is in database "${databaseId}", which this run does not reach`,
      );
    }
    const place = { tenantId, databaseId };
    const done = await switchTenant({
      tenantId,
      databaseId,
      env,
      log,
      named: state.tenant?.tenantId === tenantId ? state.tenant : null,
      save: (tenant) => save({ ...state, tenant }),
      at: (point) => at(point, place),
    });
    if (done === null) {
      if (state.tenant !== null) await save({ ...state, tenant: null });
      return;
    }
    result.tenants.push(done);
    result.copied += done.copied;
    result.deleted += done.deleted;
    result.mismatched += done.mismatched;
    log(
      `logs.switch ${JSON.stringify({
        tenantId,
        databaseId,
        copied: done.copied,
        deleted: done.deleted,
        mismatched: done.mismatched,
        left: done.left,
      })}`,
    );
    await at('tenant', place);
    const mismatches = state.mismatches.filter((m) => m.tenantId !== tenantId);
    if (done.mismatched > 0 && mismatches.length < MAX_LISTED) {
      mismatches.push({ tenantId, mismatched: done.mismatched });
    }
    await save({
      ...state,
      tenant: null,
      done: tenantId,
      tenants: state.tenants + 1,
      copied: state.copied + done.copied,
      deleted: state.deleted + done.deleted,
      mismatched: state.mismatched + done.mismatched,
      mismatches,
    });
  });

  log(
    `logs.switch.done ${JSON.stringify({
      tenants: result.tenants.length,
      copied: result.copied,
      deleted: result.deleted,
      mismatched: result.mismatched,
    })}`,
  );
  return result;
}

interface TenantContext {
  tenantId: string;
  databaseId: string;
  env: Env | undefined;
  log: (line: string) => void;
  /** The saved progress when it names this tenant. */
  named: Progress | null;
  save(progress: Progress | null): Promise<void>;
  at(point: LogsSwitchPoint): Promise<void>;
}

/** Switches one tenant; resolves to what it did, or null when it had no old row. */
async function switchTenant(c: TenantContext): Promise<TenantLogsSwitch | null> {
  const db = tenantDbFor(c.tenantId, 'migrator', c.env);
  let p = c.named;
  if (p === null) {
    const head = await readOne<{ any: boolean; oldest: Date | string | null }>(db, HEAD, (t) => [
      t,
    ]);
    if (!head.any) return null;
    if (head.oldest !== null) {
      // The months back to the oldest row, made by the owner outside any tenant transaction. A
      // `skipped` part only leaves its rows in the default part until the next owner run.
      try {
        const actions = await maintainDatedParts(c.databaseId, {
          from: new Date(head.oldest),
          env: c.env,
        });
        for (const a of actions.filter((x) => x.action === 'skipped')) {
          c.log(
            `logs.switch.parts ${JSON.stringify({ tenantId: c.tenantId, databaseId: c.databaseId, action: formatDatedPartAction(a) })}`,
          );
        }
      } catch (e) {
        if (e instanceof DatedPartsError) {
          throw new Error(
            `logs-switch: tenant ${c.tenantId}: the owner run of the dated parts refused: ${e.code}${e.detail ? ` (${e.detail})` : ''}`,
          );
        }
        throw e;
      }
    }
    await c.at('parts');
    p = { tenantId: c.tenantId, stage: 'copy', after: null, round: 1, copied: 0, deleted: 0 };
    await c.save(p);
  }

  // The copy, by id from the saved cursor.
  while (p.stage === 'copy') {
    const after: string | null = p.after;
    const { more } = await readOne<{ more: boolean }>(db, MORE, (t) => [t, after ?? NIL]);
    if (!more) {
      p = { ...p, stage: 'delete', after: null };
      await c.save(p);
      break;
    }
    const batch = await commitRetrying(db, batchChange(c.tenantId, 'copy', COPY, after));
    await c.at('copied');
    p = { ...p, after: batch.last ?? after, copied: p.copied + batch.rows };
    await c.save(p);
  }

  // The delete pass, in rounds: the rows without a twin first, then the equal ones go.
  let left = 0;
  for (;;) {
    for (;;) {
      const { any } = await readOne<{ any: boolean }>(db, TWINLESS, (t) => [t]);
      if (!any) break;
      const batch = await commitRetrying(db, batchChange(c.tenantId, 'catch_up', CATCH_UP, null));
      await c.at('caught_up');
      p = { ...p, copied: p.copied + batch.rows };
      await c.save(p);
      if (batch.rows === 0) break;
    }
    for (;;) {
      const after: string | null = p.after;
      const { more } = await readOne<{ more: boolean }>(db, MORE, (t) => [t, after ?? NIL]);
      if (!more) break;
      const batch = await commitRetrying(db, batchChange(c.tenantId, 'delete', DELETE, after));
      await c.at('deleted');
      p = { ...p, after: batch.last ?? after, deleted: p.deleted + batch.rows };
      await c.save(p);
    }
    const counts = await readOne<{ twinless: number }>(db, LEFT, (t) => [t]);
    left = counts.twinless;
    if (left === 0 || p.round >= MAX_ROUNDS) break;
    p = { ...p, round: p.round + 1, after: null };
    await c.save(p);
  }
  const { mismatched } = await readOne<{ mismatched: number }>(db, LEFT, (t) => [t]);
  return {
    tenantId: c.tenantId,
    databaseId: c.databaseId,
    copied: p.copied,
    deleted: p.deleted,
    mismatched,
    left,
  };
}

/**
 * The databases the environment names. The online step and `pnpm db:logs switch` put
 * `migratorDatabaseIds` (migrate-targets.ts) in their place, which adds those of the registry
 * (TS6BS09), as for records-split.ts.
 */
function databasesOf(env: Env | undefined): string[] {
  return Object.keys(loadDbEnv('migrator', commandEnv(undefined, env)).tenantUrls);
}

/** The engine's options for the online step: its state, its walk over the active tenants. */
export function stepLogsSwitchOptions(ctx: OnlineStepContext): LogsSwitchOptions {
  const env = ctx.env;
  return {
    env,
    databases: databasesOf(env),
    walk: (fn) => ctx.forEachTenant((_db, tenantId) => fn(tenantId)),
    async databaseOf(tenantId) {
      const runtime = await ctx.platform.tenant_runtime(tenantId);
      return runtime ? runtime.databaseId : null;
    },
    state: ctx.state,
    saveState: (state) => ctx.saveState(state),
  };
}

/**
 * The engine's options for `pnpm db:logs switch`: every active tenant of the platform in id
 * order, its state kept in memory (each run starts over; every write is safe to repeat), and a
 * database whose flag changed less than the wait ago waits the rest. Each tenant is switched under
 * its lock against a move (`move-guard.ts`), which is looked at after every batch, so before the
 * next one: a run whose lock was lost stops there. A tenant that is being moved is left out with a
 * line and given to `onMoving`: the run is then not complete. `lockMs`: how long to try for a lock.
 */
export function commandLogsSwitchOptions(
  env: Env,
  log?: (line: string) => void,
  onMoving?: (tenantId: string) => void,
  lockMs?: number,
): LogsSwitchOptions {
  const api = platformApi('migrator', env);
  let assertHeld: (() => Promise<void>) | undefined;
  return {
    env,
    databases: databasesOf(env),
    walk: (fn) =>
      withToolLocks(env, { lockMs }, async (guarded) => {
        let after: string | null = null;
        for (;;) {
          const ids = await api.sweep_tenants(after, 100);
          if (ids.length === 0) return;
          for (const id of ids) {
            const { refused } = await guarded(id, (held) => {
              assertHeld = held;
              return fn(id);
            });
            if (refused) {
              (log ?? console.log)(`tenant ${id}: skipped: ${refused.reason}`);
              onMoving?.(id);
            }
            after = id;
          }
        }
      }),
    async databaseOf(tenantId) {
      const runtime = await api.tenant_runtime(tenantId);
      return runtime ? runtime.databaseId : null;
    },
    state: null,
    saveState: async () => {},
    waitForRecentFlag: true,
    at: async (_point, { tenantId }) => {
      if (tenantId !== null) await assertHeld?.();
    },
    ...(log ? { log } : {}),
  };
}

// ---------- status (`pnpm db:logs status`) ----------

/** One tenant of `platform.tenants` with its status and tenant database. */
export interface LogsStatusTenant {
  id: string;
  status: string;
  databaseId: string;
}
/** Where one tenant stands: the switch's counts from its audit rows, and what is left. */
export interface TenantLogsStatus {
  tenantId: string;
  status: string;
  /** Old rows the switch copied (its `logs.copy` and `logs.catch_up` audit rows). */
  copied: number;
  /** Old rows the switch deleted (its `logs.delete` audit rows). */
  deleted: number;
  /** Old rows whose twin differs in a column. */
  mismatched: number;
  /** Rows still in the old table. */
  old: number;
  /** Batches the switch committed for this tenant. */
  batches: number;
}
export interface DatabaseLogsStatus {
  databaseId: string;
  /** The flag; null when the target does not reach the database or it has no flag row. */
  flag: LogFlag | null;
  /** When the flag last changed. */
  since: Date | null;
  reached: boolean;
  /** Tenants the switch wrote for or with rows still in the old table. */
  tenants: TenantLogsStatus[];
  /** Tenants of this database with nothing to show (or not read: the database is not reached). */
  quiet: number;
}

/**
 * The tenants of `platform.tenants`, any status, with their database (one read-only statement on
 * the migrator's platform connection); with `tenantId`, that tenant only.
 */
export async function listLogsTenants(env: Env, tenantId?: string): Promise<LogsStatusTenant[]> {
  const sql = connect(loadDbEnv('migrator', commandEnv(undefined, env)).platformUrl);
  try {
    const rows = await sql.begin('read only', (q) =>
      q.unsafe(
        `select t.id::text as id, t.status, t.database_id from platform.tenants t
          where $1::uuid is null or t.id = $1::uuid order by t.id`,
        [tenantId ?? null],
      ),
    );
    return rows.map((r) => ({
      id: String(r.id),
      status: String(r.status),
      databaseId: String(r.database_id).toLowerCase(),
    }));
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Where the switch stands on a target: per database (the environment's and those of the registry
 * in use that have a URL) its flag, and per tenant of `list` in a reached database the switch's
 * counts and the rows left, each read in a read transaction of the tenant as the migrator. Writes
 * nothing.
 */
export async function logsSwitchStatus(
  list: readonly LogsStatusTenant[],
  env?: Env,
): Promise<DatabaseLogsStatus[]> {
  const vars = registryEnv(undefined, env);
  const reached = (await ownerTargets(vars)).filter((t) => t.url !== null).map((t) => t.id);
  const ids = [...new Set([...reached, ...list.map((t) => t.databaseId.toLowerCase())])].sort(
    (a, b) => (a === 'main' ? -1 : b === 'main' ? 1 : a < b ? -1 : a > b ? 1 : 0),
  );
  const out: DatabaseLogsStatus[] = [];
  for (const databaseId of ids) {
    const mine = list.filter((t) => t.databaseId.toLowerCase() === databaseId);
    if (!reached.includes(databaseId)) {
      out.push({
        databaseId,
        flag: null,
        since: null,
        reached: false,
        tenants: [],
        quiet: mine.length,
      });
      continue;
    }
    const flag = await readFlag(databaseId, vars);
    const status: DatabaseLogsStatus = {
      databaseId,
      flag: flag.value === 'v2' || flag.value === 'legacy' ? flag.value : null,
      since: flag.updatedAt,
      reached: true,
      tenants: [],
      quiet: 0,
    };
    for (const t of mine) {
      const db = tenantDbFor(t.id, 'migrator', vars);
      const row = await db.read(async (tx) => {
        const [counts] = await tx.query(COUNTS, [tx.tenantId]);
        const [old] = await tx.query(OLD_ROWS, [tx.tenantId]);
        const [left] = await tx.query(LEFT, [tx.tenantId]);
        return {
          copied: Number(counts?.copied ?? 0),
          deleted: Number(counts?.deleted ?? 0),
          batches: Number(counts?.batches ?? 0),
          old: Number(old?.old ?? 0),
          mismatched: Number(left?.mismatched ?? 0),
        };
      });
      if (row.batches === 0 && row.old === 0) status.quiet += 1;
      else status.tenants.push({ tenantId: t.id, status: t.status, ...row });
    }
    out.push(status);
  }
  return out;
}
