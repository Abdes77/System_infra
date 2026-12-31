// What other parts add to a tenant restore, and the guards of its check phase
// (docs/design/part-38.md §2.10 to §2.12, §10; track TRST1):
// - `registerRestoreGuard(name, check)`: a guard that may refuse a run at the check phase (T11F
//   adds "an open deletion or export");
// - `registerRestoreReplay({ name, before?, run })`: a hook of the swap's transaction. `before`
//   reads what is in force before the rows are replaced; `run` comes after the rows are loaded and
//   the built-in steps `records.versions.raise`, `config.republish`, `records.imports.stop` and
//   `records.totals.rebuild` have run (intake.ts registers `intake.stop`,
//   T12I `privacy.erasures`);
// - `registerRestoreExcludedUsers(provider)`: users the auth phase never adds back;
// - `REPLAY_REQUIRED`: a live table that needs a hook of that name, else the run is refused.
// Each register function answers a function that removes what it registered.
//
// The built-in guards: `tenant_absent_at` (the snapshot has no `platform.tenants` row of the
// tenant), `moved_since` (the tenant lived in another database at the restore point, or was moved
// since: the swap asks it again), `online_step_since:<id>` (an online step done live but not in the snapshot, in the
// platform database or the tenant's), `changed_since:<table>` (a `guard` table whose tenant rows
// differ between live and snapshot), `records_copying` and `changed_since:storage_state` by
// layout (the record layout of design part-02 2.15, below) and `replay_missing:<name>`. The
// engine's check phase adds `no_owner_after` (access.ts, TRST1S07).
// Guards answer codes only.
import type { Row, SqlRunner, TenantDb, TenantTableInfo, TenantWriteTx } from '@erp/db';
import { REFUSAL_CODE } from './errors.ts';
import { LINKS_REVOKE } from './links.ts';
import { SENT_KEEP, TAKEOVER_KEEP } from './outcomes.ts';

/** What a guard reads: the tenant and the run, live and in the snapshot, all read only. */
export interface RestoreGuardContext {
  runId: string;
  tenantId: string;
  at: Date;
  dryRun: boolean;
  /** The tenant's database id (`main`, ...). */
  databaseId: string;
  /** The tenant's live data (`getTenantDb(tenantId, 'admin')`). */
  live: TenantDb;
  /** The live platform database, admin role. */
  livePlatform: SqlRunner;
  /** The tenant's data in the snapshot (`snapshotTenantDb`). */
  snapshot: TenantDb;
  /** The platform database in the snapshot (`snapshotPlatformDb`). */
  snapshotPlatform: SqlRunner;
  /** The restore manifest the run uses (`TENANT_TABLES` unless a test gives another). */
  manifest: Readonly<Record<string, TenantTableInfo>>;
}

/** A guard: no refusal (null, undefined or an empty list), or one or more refusal codes. */
export type RestoreGuardCheck = (
  ctx: RestoreGuardContext,
) => Promise<string | readonly string[] | null | undefined>;

/** What a replay hook is given besides the swap's transaction. */
export interface RestoreReplayContext {
  runId: string;
  tenantId: string;
  /** The restore point. */
  at: Date;
}

export interface RestoreReplayHook<Before = unknown> {
  name: string;
  /**
   * Runs inside the swap's transaction before any row is replaced, with no other write of the
   * tenant under way; it only reads. A hook that must keep what was in force (the stricter of now
   * and then) reads it here, from the live rows. Never from the times or ids of audit rows: they
   * are given before the commit, so they do not say which change came last, nor whether one that
   * began before the restore point is in the snapshot (docs/DECISIONS.md KR3-9, KR3-11).
   */
  before?(tx: TenantWriteTx, ctx: RestoreReplayContext): Promise<Before>;
  /**
   * Runs after the rows are replaced, given the answer of `before`; a throw rolls the whole swap
   * back. It writes through `tx` only: another write of the tenant would wait for the swap.
   * Both steps may be called again for one run (a swap rolled back is tried again), so neither has
   * an effect outside `tx`.
   */
  run(tx: TenantWriteTx, ctx: RestoreReplayContext, before: Before): Promise<void>;
}

/** What an excluded-users provider is given: the tenant's live data, read only. */
export interface RestoreExcludedUsersContext {
  runId: string;
  tenantId: string;
  live: TenantDb;
}

/** Names user ids the auth phase never adds back to the tenant. */
export type RestoreExcludedUsersProvider = (
  ctx: RestoreExcludedUsersContext,
) => Promise<Iterable<string>>;

/**
 * The replay step built into the swap (swap.ts): the restored configuration is published again as
 * a new version above the live one. Its name cannot be registered.
 */
export const CONFIG_REPUBLISH = 'config.republish';
/**
 * The replay step built into the swap (swap.ts) for CSV imports (design part 6, 2.11): every
 * import the restore leaves `queued` or `running` becomes `failed` and its chunks are deleted.
 * `tenant.command_log` is kept by a restore, so such an import resumed would skip the rows whose
 * commands were claimed after the restore point. Its name cannot be registered.
 */
export const IMPORTS_STOP = 'records.imports.stop';
/**
 * The replay step built into the swap (swap.ts) for stored totals (track TS9B): they are copies of
 * record data and no copy is restored, so every one kept up to date is replaced by a new one that is
 * built from the restored records. Its name cannot be registered.
 */
export const TOTALS_REBUILD = 'records.totals.rebuild';
/**
 * The replay step built into the swap (versions.ts): every replaced row that carries a version a
 * client can hold gets one above all the tenant ever had. Its name cannot be registered.
 */
export const VERSIONS_RAISE = 'records.versions.raise';
/** The names of the swap's built-in replay steps, in the order the swap runs them. */
export const BUILT_IN_REPLAYS: ReadonlySet<string> = new Set([
  VERSIONS_RAISE,
  CONFIG_REPUBLISH,
  IMPORTS_STOP,
  TOTALS_REBUILD,
  SENT_KEEP,
  TAKEOVER_KEEP,
  LINKS_REVOKE,
]);

/** A live table of schema `tenant` that needs the replay hook of that name (design 2.10). */
export const REPLAY_REQUIRED: Readonly<Record<string, string>> = Object.freeze({
  erasures: 'privacy.erasures',
  // restore/intake.ts: no import goes on by itself after a restore, nothing staged is previewed.
  intake_runs: 'intake.stop',
});

const NAME = /^[a-z][a-z0-9_]*(?:[.:-][a-z0-9_]+)*$/;
const TABLE = /^[a-z_][a-z0-9_]{0,62}$/;

const guards = new Map<string, RestoreGuardCheck>();
const replays = new Map<string, RestoreReplayHook>();
const excludedUsers = new Set<{ provider: RestoreExcludedUsersProvider }>();

function checkName(fn: string, name: unknown): string {
  if (typeof name !== 'string' || !NAME.test(name) || name.length > 100) {
    throw new TypeError(`${fn}: the name must be lower-case words joined by ".", ":", "-" or "_"`);
  }
  return name;
}

/** Adds a guard of the check phase; a name is registered once. */
export function registerRestoreGuard(name: string, check: RestoreGuardCheck): () => void {
  const key = checkName('registerRestoreGuard', name);
  if (typeof check !== 'function') throw new TypeError('registerRestoreGuard: check is a function');
  if (guards.has(key)) throw new Error(`registerRestoreGuard: "${key}" is already registered`);
  guards.set(key, check);
  return () => {
    if (guards.get(key) === check) guards.delete(key);
  };
}

/** Adds a replay hook of the swap; a name is registered once. */
export function registerRestoreReplay<Before>(hook: RestoreReplayHook<Before>): () => void {
  const key = checkName('registerRestoreReplay', hook?.name);
  if (typeof hook.run !== 'function')
    throw new TypeError('registerRestoreReplay: run is a function');
  if (hook.before !== undefined && typeof hook.before !== 'function')
    throw new TypeError('registerRestoreReplay: before is a function');
  if (replays.has(key) || BUILT_IN_REPLAYS.has(key)) {
    throw new Error(`registerRestoreReplay: "${key}" is already registered`);
  }
  replays.set(key, hook as RestoreReplayHook);
  return () => {
    if (replays.get(key) === (hook as RestoreReplayHook)) replays.delete(key);
  };
}

/** Adds a provider of users the auth phase never adds back. */
export function registerRestoreExcludedUsers(provider: RestoreExcludedUsersProvider): () => void {
  if (typeof provider !== 'function') {
    throw new TypeError('registerRestoreExcludedUsers: the provider is a function');
  }
  const entry = { provider };
  excludedUsers.add(entry);
  return () => {
    excludedUsers.delete(entry);
  };
}

/** The replay hooks in the order they were registered. */
export function restoreReplays(): RestoreReplayHook[] {
  return [...replays.values()];
}

/** The excluded-users providers in the order they were registered. */
export function restoreExcludedUsersProviders(): RestoreExcludedUsersProvider[] {
  return [...excludedUsers].map((e) => e.provider);
}

/** The registered guards by name, in the order they were registered. */
export function restoreGuards(): [string, RestoreGuardCheck][] {
  return [...guards.entries()];
}

// ---- the built-in guards ----

/** What `checkRestoreGuards` reads besides the context; tests give their own. */
export interface RestoreGuardOptions {
  /** Table to hook name; `REPLAY_REQUIRED` unless given. */
  replayRequired?: Readonly<Record<string, string>>;
  /** The schema of the bookkeeping tables (`meta`); tests give a scratch schema. */
  metaSchema?: string;
}

type Query = (text: string, params?: readonly unknown[]) => Promise<Row[]>;

const onTenant =
  (db: TenantDb): ((fn: (q: Query) => Promise<unknown>) => Promise<unknown>) =>
  (fn) =>
    db.read(async (tx) => {
      // Times inside `to_jsonb` are written in the session's zone: the same zone on both sides.
      await tx.query(`select set_config('TimeZone', 'UTC', true)`);
      return fn((text, params) => tx.query(text, params ?? []));
    });

const MISSING_RELATION = new Set(['42P01', '3F000']);

/** The ids of the online steps `done` in one database; empty when it has no such table. */
async function doneSteps(query: Query, schema: string): Promise<Set<string>> {
  try {
    const rows = await query(`select id from "${schema}".online_steps where status = 'done'`);
    return new Set(rows.map((r) => String(r.id)));
  } catch (error) {
    if (MISSING_RELATION.has(String((error as { code?: unknown }).code))) return new Set();
    throw error;
  }
}

/** The columns of `tenant.<table>` in order, or null when the table is not there. */
async function columnsOf(query: Query, table: string): Promise<string[] | null> {
  const rows = await query(
    `select a.attname::text as name, c.oid is not null as present
       from (select to_regclass(format('tenant.%I', $1::text)) as oid) c
       left join pg_catalog.pg_attribute a
         on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      order by a.attnum`,
    [table],
  );
  if (rows.length === 0 || rows[0]?.present !== true) return null;
  return rows.filter((r) => typeof r.name === 'string').map((r) => String(r.name));
}

/** The number of the tenant's rows of a table and one hash of them all, `leaveOut` columns aside. */
async function fingerprint(
  query: Query,
  table: string,
  tenantId: string,
  leaveOut: readonly string[],
): Promise<string> {
  const [row] = await query(
    `select count(*)::int as n, coalesce(md5(string_agg(h, '' order by h)), '') as h
       from (select md5((to_jsonb(t) - $2::text[])::text) as h
               from tenant."${table}" t where t.tenant_id = $1::uuid) s`,
    [tenantId, [...leaveOut]],
  );
  return `${Number(row?.n ?? 0)}:${String(row?.h ?? '')}`;
}

/** Per `guard` table, the snapshot's columns (null: no such table then) and one hash of its rows. */
export type GuardPrints = Map<string, { columns: string[] | null; print: string }>;

/** The tenant's rows of every `guard` table of the manifest in the snapshot, in name order. */
export async function guardPrints(
  snapshot: TenantDb,
  manifest: Readonly<Record<string, TenantTableInfo>>,
): Promise<GuardPrints> {
  const out: GuardPrints = new Map();
  const tables = Object.keys(manifest)
    .filter((table) => manifest[table]?.restore === 'guard')
    .sort((a, b) => a.localeCompare(b));
  for (const table of tables) {
    if (!TABLE.test(table)) throw new TypeError(`checkRestoreGuards: "${table}" is not a name`);
    out.set(
      table,
      (await onTenant(snapshot)(async (q) => {
        const columns = await columnsOf(q, table);
        return columns === null
          ? { columns: null, print: '0:' }
          : { columns, print: await fingerprint(q, table, snapshot.tenantId, []) };
      })) as { columns: string[] | null; print: string },
    );
  }
  return out;
}

/**
 * The `guard` tables whose live rows of the tenant are not those of `prints`. The check phase asks
 * it, and the swap again under its lock: the rows are replaced there, and a change made since the
 * check would be lost without a word (docs/DECISIONS.md F12-5).
 */
export async function guardsChanged(live: TenantDb, prints: GuardPrints): Promise<string[]> {
  const out: string[] = [];
  for (const [table, before] of prints) {
    const changed = (await onTenant(live)(async (q) => {
      const liveColumns = await columnsOf(q, table);
      if (liveColumns === null) return false;
      // Columns added since the restore point are left out of the live rows: the snapshot's rows
      // have only the columns it knew. A table the snapshot did not have counts as empty there.
      const known = new Set(before.columns ?? liveColumns);
      const newer = liveColumns.filter((c) => !known.has(c));
      return (await fingerprint(q, table, live.tenantId, newer)) !== before.print;
    })) as boolean;
    if (changed) out.push(table);
  }
  return out;
}

/**
 * The rows of the `guard` tables as the swap finds them, each table's rows locked first so that no
 * change of them commits until the swap ends. They are locked by id, the order in which every
 * writer of several documents or lines locks them (records/src/store/documents.ts); any other order
 * ends in a deadlock with one. A table the role may not update has no lock: no app role changes its
 * rows.
 */
export async function lockedGuardPrints(
  query: Query,
  tables: readonly string[],
  tenantId: string,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const table of tables) {
    if (!TABLE.test(table)) throw new TypeError(`lockedGuardPrints: "${table}" is not a name`);
    const [may] = await query(
      `select has_table_privilege(to_regclass(format('tenant.%I', $1::text)), 'UPDATE') as lock`,
      [table],
    );
    if (may?.lock === true) {
      const order = (await columnsOf(query, table))?.includes('id') ? 'id' : 'ctid';
      await query(
        `select count(*)::int as n
           from (select 1 from tenant."${table}" t where t.tenant_id = $1::uuid
                  order by t.${order} for update) l`,
        [tenantId],
      );
    }
    out.set(table, await fingerprint(query, table, tenantId, []));
  }
  return out;
}

/**
 * The first `guard` table that a swap did not leave exactly as `before` had it, or null. A row
 * written after `before` was read and then deleted by the swap shows in `deleted`, the rows the
 * swap deleted per table; null for a table it did not write, whose rows are compared only.
 */
export async function guardTableRewound(
  query: Query,
  before: ReadonlyMap<string, string>,
  deleted: (table: string) => number | null,
  tenantId: string,
): Promise<string | null> {
  for (const [table, print] of before) {
    const gone = deleted(table);
    if (gone !== null && gone !== Number(print.split(':', 1)[0])) return table;
    if ((await fingerprint(query, table, tenantId, [])) !== print) return table;
  }
  return null;
}

/** The refusal of a restore that would reach back across a move of the tenant between databases. */
export const MOVED_SINCE = 'moved_since';

/** The database the tenant lived in at the restore point; null when it did not exist then. */
export async function databaseAtPoint(
  snapshotPlatform: SqlRunner,
  tenantId: string,
): Promise<string | null> {
  const [row] = await snapshotPlatform.query<{ id: string }>(
    'select database_id as id from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  return row?.id ?? null;
}

/**
 * Whether the tenant was moved between databases after `at` (Q30.57). The past of its present database
 * then holds none of its rows, or those of an earlier stay, and a swap would put these in the place of
 * the live ones. Asked of its moves, which also know of one there and back, and of the database it lived
 * in at the point (`databaseThen`), which also knows of a move whose row is gone.
 */
export async function movedSince(
  livePlatform: SqlRunner,
  tenantId: string,
  at: Date,
  databaseThen: string | null,
): Promise<boolean> {
  const [row] = await livePlatform.query<{ moved: boolean }>(
    `select exists (select 1 from platform.tenant_moves m
                     where m.tenant_id = $1::uuid and m.switched_at > $2::timestamptz)
         or exists (select 1 from platform.tenants t
                     where t.id = $1::uuid and t.database_id <> $3::text) as moved`,
    [tenantId, at.toISOString(), databaseThen],
  );
  // Never read a missing answer as "no".
  return row?.moved !== false;
}

/** The refusal of a run whose tenant's records are being moved to the split table. */
export const RECORDS_COPYING = 'records_copying';

/** The record layout of the tenant a transaction reads (`legacy`, `copying` or `split`). */
export const recordLayoutOf = (db: TenantDb): Promise<string> =>
  db.read(async (tx) => tx.storage.records);

/** The refusals of the record layout guard for a live and a snapshot layout, in order. */
export function layoutRefusals(now: string, then: string): string[] {
  const out: string[] = [];
  if (now !== then) out.push('changed_since:storage_state');
  if (now === 'copying' || then === 'copying') out.push(RECORDS_COPYING);
  return out;
}

/**
 * The record layout guard (design part-02 2.15; TRST1 merge review). `records_copying`: the
 * tenant's records are being moved to the split table, live or in the snapshot. The ids the copy
 * engine still has to copy again are its working rows (`records_copy_dirty`, `transient`, never
 * restored): a swap would leave the snapshot's old and new record tables apart with nothing noting
 * where (a record deleted before the point but not yet removed from the new table would come back
 * at the flip). `changed_since:storage_state`: the layout of the tenant differs between live and
 * snapshot although its `storage_state` rows may not (a tenant without a row follows the default
 * of its database). The swap checks both again under the tenant's lock (swap.ts).
 */
export async function recordLayoutRefusals(live: TenantDb, snapshot: TenantDb): Promise<string[]> {
  return layoutRefusals(await recordLayoutOf(live), await recordLayoutOf(snapshot));
}

/**
 * The refusals of the check phase, in order: the built-in guards, then the registered ones. Empty
 * when the run may go on. A registered guard that answers something other than codes refuses
 * with `internal`. After `moved_since` nothing more is asked: the snapshot's database is not the one
 * the tenant lived in.
 */
export async function checkRestoreGuards(
  ctx: RestoreGuardContext,
  opts: RestoreGuardOptions = {},
): Promise<string[]> {
  const refusals: string[] = [];
  const add = (code: string) => {
    if (!refusals.includes(code)) refusals.push(code);
  };

  // tenant_absent_at: the tenant did not exist at the restore point.
  const databaseThen = await databaseAtPoint(ctx.snapshotPlatform, ctx.tenantId);
  if (databaseThen === null) add('tenant_absent_at');

  // moved_since: it lived in another database, or was in another one since.
  if (await movedSince(ctx.livePlatform, ctx.tenantId, ctx.at, databaseThen)) {
    add(MOVED_SINCE);
    return refusals;
  }

  // online_step_since:<id>: done live, not done in the snapshot, per database.
  const schema = opts.metaSchema ?? 'meta';
  if (!TABLE.test(schema)) throw new TypeError('checkRestoreGuards: the meta schema is not a name');
  const tenantSteps = (db: TenantDb) =>
    onTenant(db)((q) => doneSteps(q, schema)) as Promise<Set<string>>;
  const pairs: [Set<string>, Set<string>][] = [
    [
      await doneSteps((t, p) => ctx.livePlatform.query(t, p), schema),
      await doneSteps((t, p) => ctx.snapshotPlatform.query(t, p), schema),
    ],
    [await tenantSteps(ctx.live), await tenantSteps(ctx.snapshot)],
  ];
  const since = new Set<string>();
  for (const [live, snap] of pairs) for (const id of live) if (!snap.has(id)) since.add(id);
  for (const id of [...since].sort()) {
    const code = `online_step_since:${id}`;
    add(REFUSAL_CODE.test(code) ? code : 'online_step_since');
  }

  // changed_since:<table>: a legally fixed table whose rows differ.
  const prints = await guardPrints(ctx.snapshot, ctx.manifest);
  for (const table of await guardsChanged(ctx.live, prints)) add(`changed_since:${table}`);

  // records_copying, changed_since:storage_state: the record layout, live and in the snapshot.
  for (const code of await recordLayoutRefusals(ctx.live, ctx.snapshot)) add(code);

  // replay_missing:<name>: a table that needs a hook is there live, the hook is not registered.
  const required = opts.replayRequired ?? REPLAY_REQUIRED;
  for (const [table, hook] of Object.entries(required)) {
    if (!TABLE.test(table)) throw new TypeError(`checkRestoreGuards: "${table}" is not a name`);
    if (replays.has(hook) || BUILT_IN_REPLAYS.has(hook)) continue;
    const there = (await onTenant(ctx.live)(async (q) => {
      const [row] = await q(
        `select to_regclass(format('tenant.%I', $1::text)) is not null as present`,
        [table],
      );
      return row?.present === true;
    })) as boolean;
    if (there)
      add(
        REFUSAL_CODE.test(`replay_missing:${hook}`) ? `replay_missing:${hook}` : 'replay_missing',
      );
  }

  // The registered guards.
  for (const [, check] of restoreGuards()) {
    const answer = await check(ctx);
    if (answer === null || answer === undefined) continue;
    const codes = typeof answer === 'string' ? [answer] : answer;
    if (!Array.isArray(codes)) {
      add('internal');
      continue;
    }
    for (const code of codes)
      add(typeof code === 'string' && REFUSAL_CODE.test(code) ? code : 'internal');
  }
  return refusals;
}
