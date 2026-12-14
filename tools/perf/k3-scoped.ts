// The scoped K3 reading (T12CS11, TPERFS02a; autobuild/SPEC.md QPERF.2): K3's list page read by a
// role "my units" (`user.orgUnits`) and by a role "my units and below" (`user.orgUnitsBelow`) over
// an indexed, ready unit field, on the K3 data set, at the real unit ids (a quarter of the
// distinct values) and padded to 201, 2,000 and 10,000 ids. Prints one line
// `K3_SCOPED_RESULT {json}` and exits 0; it exits 1 with the reason, and no result line, when the
// reading is not measured (the record index is off, the big tenant is not split, a K3 indexed
// field or the unit field is not ready, a timed page is not full, the pages differ from the pages
// read without the index, the data set is not seeded). Run by `pnpm kpi:k3 --scoped`
// (tools/kpi/k3.mjs) after the seed, the migrations and the online steps.
//
// `--explain <file>`: prepares as usual (the unit field ready), then writes, for each scope at
// 10,000 ids, every statement `list` sent for page 1 and for the late page with its
// `EXPLAIN (ANALYZE, BUFFERS)`, run with the same parameters, as the same role, the tenant set.
// No timed runs and no result line; exit 0 once the file is written.
//
// The data set has no `orgUnit` field: the harness presents the `assignee` field as type
// `orgUnit`, flagged `indexed`, in its own schema view. Both are stored as a lower-case UUID in
// `data`, have the kind `uuid`, the class `id` and the index column `v_id`, so the SQL is the one
// an `orgUnit` field gets. The seeded user ids stand for unit ids.
//
// The unit field's index: before measuring, the harness makes the field's entries complete for the
// big tenant with one set-based statement built from the store's own expressions (`indexValueSql`,
// `indexColumnOf`, the tables `tableOf` and `indexTableOf` name for the tenant's layout), and its
// state row ready, as the migrator with the tenant set, in one transaction, then
// `vacuum (analyze)` of the index part. `fillRecordIndex` is not used: a `commitChange` per 1,000
// records over 2,000,000 records would take hours and write audit rows into the K3 tenant.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import type postgres from 'postgres';
import { newId } from '../../packages/db/src/id.ts';
import { getTenantDb, type TenantDb, type TenantReadTx } from '../../packages/db/src/index.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import type { AccessPolicy } from '../../packages/permissions/src/index.ts';
import { buildAccessPolicy } from '../../packages/permissions/src/index.ts';
import type {
  Expr,
  FieldDef,
  ListQuery,
  RecordStore,
  RecordTypeDef,
  SchemaView,
} from '../../packages/records/src/index.ts';
import {
  createRecordStore,
  guardLimits,
  indexPlanCounts,
  resetIndexPlanCounts,
  setGuardLimits,
} from '../../packages/records/src/index.ts';
import { indexTableOf, tableOf } from '../../packages/records/src/store/get.ts';
import {
  COLUMN_CAST,
  type IndexColumn,
  indexColumnOf,
  indexValueSql,
} from '../../packages/records/src/store/index-entries.ts';
import { LIST_P95_MAX_MS, scopedPass } from '../kpi/k3.mjs';
import { isMain } from '../kpi/lib.mjs';
import { NotMeasured, notMeasuredReason, Refusal } from './k3-run.ts';
import {
  indexReadiness,
  migratorUrl,
  type PerfState,
  readMarker,
  schemaOf,
  usePerfEnv,
  warmDataSet,
} from './model.ts';

const PAGE_SIZE = 50;
const RUNS = 100;
const WARMUP = 5;
const CURSORS = 20;
const BUILDS = 20;
/** The unit list sizes of the padded readings (ids no row holds are added up to this count). */
export const PADDED_SIZES = [201, 2000, 10000] as const;
/** The size whose statements `--explain` writes. */
export const EXPLAIN_SIZE = 10000;
/** The target of a size: list p95 plus the policy build (K3's list page; design part 12 has none). */
export const TARGET_MS: number = LIST_P95_MAX_MS;

/** The two scopes: the role variable each reads and the attribute of the user that fills it. */
export const SCOPES = [
  { scope: 'orgUnits', variable: 'user.orgUnits', attribute: 'orgUnits' },
  { scope: 'orgUnitsBelow', variable: 'user.orgUnitsBelow', attribute: 'orgUnitsBelow' },
] as const;
export type ScopeName = (typeof SCOPES)[number]['scope'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RELATION = /^(tenant|tenant_part)\.("?)[a-z][a-z0-9_]*\2$/;

const p95 = (ms: number[]): number => {
  const sorted = [...ms].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] as number;
};
const median = (ms: number[]): number => {
  const sorted = [...ms].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] as number;
};
const round = (n: number): number => Math.round(n * 10) / 10;

async function timed<T>(fn: () => Promise<T>): Promise<{ ms: number; value: T }> {
  const start = performance.now();
  const value = await fn();
  return { ms: performance.now() - start, value };
}

/**
 * The schema of K3 with the `assignee` field presented as type `orgUnit` and flagged `indexed`;
 * nothing else changes.
 */
export function scopedSchema(state: PerfState): SchemaView {
  const base = schemaOf(state);
  return {
    ...base,
    types: base.types.map((t) => ({
      ...t,
      fields: t.fields.map((f) =>
        f.id === state.fields.assignee ? { ...f, type: 'orgUnit', indexed: true } : f,
      ),
    })),
  } as SchemaView;
}

/** The type of the data set and its unit field, as the scoped schema presents them. */
export function unitFieldOf(state: PerfState): { type: RecordTypeDef; field: FieldDef } {
  const type = scopedSchema(state).types[0];
  const field = type?.fields.find((f) => f.id === state.fields.assignee);
  if (!type || !field) throw new Error('the perf type has no assignee field');
  return { type, field };
}

/** About a quarter of the distinct unit ids (at least one), in the order of the seed. */
export function quarterOf(ids: readonly string[]): string[] {
  const distinct = [...new Set(ids)];
  return distinct.slice(0, Math.max(1, Math.ceil(distinct.length / 4)));
}

/** `base` and as many new ids no row holds as it takes to reach `total` ids (never fewer). */
export function padIds(base: readonly string[], total: number): string[] {
  const ids = [...base];
  while (ids.length < total) ids.push(newId());
  return ids;
}

/** The read condition of a scope: the unit field `in [user.orgUnits]` or `[user.orgUnitsBelow]`. */
export function scopeCondition(state: PerfState, scope: ScopeName): Expr {
  const s = SCOPES.find((x) => x.scope === scope);
  if (!s) throw new Error(`unknown scope ${scope}`);
  return {
    v: 1,
    root: { op: 'in', left: { field: state.fields.assignee }, right: [{ var: s.variable }] },
  } as unknown as Expr;
}

/** The policy of a user whose units of `scope` are `ids`, under the role of that scope. */
export function scopedPolicy(
  state: PerfState,
  userId: string,
  ids: readonly string[],
  scope: ScopeName,
): AccessPolicy {
  const s = SCOPES.find((x) => x.scope === scope);
  if (!s) throw new Error(`unknown scope ${scope}`);
  const role = {
    id: newId(),
    grants: {},
    rules: { [state.typeId]: { read: { allow: true, when: scopeCondition(state, scope) } } },
  };
  return buildAccessPolicy([role as never], { id: userId, [s.attribute]: [...ids] });
}

// ---------- the unit field's index ----------

/** The record and index tables of the big tenant's layout, as the store names them. */
export interface UnitTables {
  /** The layout of the transaction that named them: `legacy`, `copying` or `split`. */
  layout: string;
  records: string;
  index: string;
}

/** One statement and its parameters. */
export interface Statement {
  text: string;
  params: string[];
  /** Set on the statement whose one row's `value` must be the layout the tables were named for. */
  checksLayout?: true;
}

/**
 * The tables `tableOf` and `indexTableOf` name for the tenant's layout, read in a tenant
 * transaction of the migrator (the store's naming needs one). The fill re-reads the layout under
 * the tenant's shared records lock and refuses when it changed in between.
 */
export async function unitTables(tenantId: string, state: PerfState): Promise<UnitTables> {
  const { type } = unitFieldOf(state);
  return getTenantDb(tenantId, 'migrator').read(async (tx) => ({
    layout: tx.storage.records,
    records: tableOf(type),
    index: indexTableOf(),
  }));
}

function checked(state: PerfState, tables: UnitTables): { type: RecordTypeDef; field: FieldDef } {
  for (const t of [tables.records, tables.index]) {
    if (!RELATION.test(t)) throw new Error(`not a record table: ${t}`);
  }
  const { type, field } = unitFieldOf(state);
  for (const id of [type.id, field.id]) {
    if (!UUID.test(id)) throw new Error(`not a UUID: ${id}`);
  }
  return { type, field };
}

const VALUE_COLUMNS = Object.keys(COLUMN_CAST) as IndexColumn[];
const SET_TENANT = `select set_config('app.tenant_id', $1, true)`;
/** The tenant's state of the record tables (as the tenant transaction's prologue reads it). */
const LAYOUT_SQL = `select coalesce(
    (select s.value from tenant.storage_state s where s.tenant_id = $1::uuid and s.key = 'records'),
    (select d.value from storage.defaults d where d.key = 'records')) as value`;

/**
 * What says whether the unit field is ready for tenant $1: its state row's `ready`, its entries
 * in the index table, and the live records of the type with a value (each needs one entry).
 */
export function unitStatusSql(state: PerfState, tables: UnitTables): Statement {
  const { type, field } = checked(state, tables);
  const value = indexValueSql(type, field);
  return {
    text: `select
      coalesce((select s.ready from tenant.record_index_fields s
                 where s.tenant_id = $1::uuid and s.type_id = $2::uuid and s.field_id = $3::uuid),
               false) as ready,
      (select count(*) from ${tables.index} i
        where i.tenant_id = $1::uuid and i.type_id = $2::uuid and i.field_id = $3::uuid)::bigint::text as entries,
      (select count(*) from ${tables.records} r
        where r.tenant_id = $1::uuid and r.type_id = $2::uuid and r.deleted_at is null
          and ${value} is not null)::bigint::text as needed,
      (select i.tableoid::regclass::text from ${tables.index} i
        where i.tenant_id = $1::uuid limit 1) as part`,
    params: [state.bigTenantId, type.id, field.id],
  };
}

/**
 * The statements of the fill, in order, one transaction as the migrator: the tenant set, the
 * tenant's shared records lock (the online step takes it exclusively for its flip), the layout
 * re-read, the state row made not ready, the field's entries removed, every live record's entry
 * written with the store's expression into the index table of the layout (a record without a value
 * gets none, as `maintainIndex` writes it), and the state row made ready.
 */
export function unitFillStatements(state: PerfState, tables: UnitTables): Statement[] {
  const { type, field } = checked(state, tables);
  const own = indexColumnOf(field);
  if (own === null) throw new Error('the unit field has a type the index does not keep');
  const value = indexValueSql(type, field);
  const values = VALUE_COLUMNS.map((c) => (c === own ? value : `null::${COLUMN_CAST[c]}`));
  const ids = [state.bigTenantId, type.id, field.id];
  return [
    { text: SET_TENANT, params: [state.bigTenantId] },
    {
      text: `select pg_advisory_xact_lock_shared(hashtextextended('erp.records:' || ($1::uuid)::text, 0))`,
      params: [state.bigTenantId],
    },
    { text: LAYOUT_SQL, params: [state.bigTenantId], checksLayout: true },
    {
      text: `insert into tenant.record_index_fields (tenant_id, type_id, field_id, ready, ready_at)
             values ($1::uuid, $2::uuid, $3::uuid, false, null)
             on conflict (tenant_id, type_id, field_id)
             do update set ready = false, ready_at = null, fill_after = null`,
      params: ids,
    },
    {
      text: `delete from ${tables.index} i
              where i.tenant_id = $1::uuid and i.type_id = $2::uuid and i.field_id = $3::uuid`,
      params: ids,
    },
    {
      text: `insert into ${tables.index} (tenant_id, type_id, record_id, field_id, ${VALUE_COLUMNS.join(', ')})
             select r.tenant_id, r.type_id, r.id, $3::uuid, ${values.join(', ')}
               from ${tables.records} r
              where r.tenant_id = $1::uuid and r.type_id = $2::uuid and r.deleted_at is null
                and ${value} is not null`,
      params: ids,
    },
    {
      text: `update tenant.record_index_fields set ready = true, ready_at = now(), fill_after = null
              where tenant_id = $1::uuid and type_id = $2::uuid and field_id = $3::uuid`,
      params: ids,
    },
  ];
}

/** The unit field's state: ready exactly when its state row is ready and every entry is there. */
export interface UnitStatus {
  ready: boolean;
  stateRowReady: boolean;
  entries: number;
  needed: number;
  /** The table that holds the tenant's entries (a part in `split`), or null without one. */
  part: string | null;
}

async function unitStatus(
  sql: postgres.Sql,
  state: PerfState,
  tables: UnitTables,
): Promise<UnitStatus> {
  const s = unitStatusSql(state, tables);
  const rows = (await sql.begin(async (tx) => {
    await tx.unsafe(SET_TENANT, [state.bigTenantId]);
    return tx.unsafe(s.text, s.params);
  })) as unknown as { ready: boolean; entries: string; needed: string; part: string | null }[];
  const row = rows[0];
  const entries = Number(row?.entries ?? 0);
  const needed = Number(row?.needed ?? 0);
  const stateRowReady = row?.ready === true;
  return {
    ready: stateRowReady && entries === needed,
    stateRowReady,
    entries,
    needed,
    part: row?.part ?? null,
  };
}

/** What `prepareUnitField` did: `filled` false when the field was ready already. */
export interface UnitPrep extends UnitStatus {
  filled: boolean;
}

/**
 * Makes the unit field's index ready for the tenant of `state.bigTenantId` on `sql`, a migrator
 * connection: nothing when it is ready (state row ready, as many entries as records with a value);
 * otherwise the statements of `unitFillStatements` in one transaction (a run stopped half way
 * leaves the state before it, and the next run fills again), then `vacuum (analyze)` of the table
 * that holds the tenant's entries. A ready state row with missing entries (a resplit copies the old
 * index table, which never had them) is filled again.
 */
export async function prepareUnitField(
  sql: postgres.Sql,
  state: PerfState,
  tables: UnitTables,
): Promise<UnitPrep> {
  const before = await unitStatus(sql, state, tables);
  if (before.ready) return { ...before, filled: false };
  await sql.begin(async (tx) => {
    for (const s of unitFillStatements(state, tables)) {
      const rows = await tx.unsafe(s.text, s.params);
      if (s.checksLayout && rows[0]?.value !== tables.layout) {
        throw new Error(
          `the layout changed from ${tables.layout} to ${String(rows[0]?.value)} while the fill began`,
        );
      }
    }
  });
  const filled = await unitStatus(sql, state, tables);
  const part = filled.part ?? tables.index;
  if (!RELATION.test(part)) throw new Error(`not a record table: ${part}`);
  await sql.unsafe(`vacuum (analyze) ${part}`);
  return { ...filled, filled: true };
}

// ---------- the reading ----------

export interface SizeReading {
  unitIds: number;
  visible: number;
  listP95Ms: number;
  policyBuildMs: number;
  plan: { lookup: number; walk1: number; walk2: number; scan: number };
}
export interface ScopeReading {
  scope: ScopeName;
  sizes: SizeReading[];
}

const planOf = (): SizeReading['plan'] => {
  const c = indexPlanCounts();
  return { lookup: c.lookup, walk1: c.walk1, walk2: c.walk2, scan: c.scan };
};

/** Everything a reading needs once the data set is checked, the unit field ready and warm. */
interface Bench {
  state: PerfState;
  schema: SchemaView;
  userId: string;
  db: TenantDb;
  base: ListQuery;
  sizes: number[];
  idsOf: Map<number, string[]>;
}

/** Checks the data set, makes the unit field ready and warms the big tenant's tables. */
async function prepare(): Promise<Bench> {
  if (process.env.RECORD_INDEX === 'off') {
    throw new NotMeasured('RECORD_INDEX=off: the record index is switched off');
  }
  usePerfEnv();
  const state = await readMarker();
  if (!state) throw new Refusal('the data set is not seeded (no marker row in erp_perf)');
  const readiness = await indexReadiness(state);
  const reason = notMeasuredReason(false, readiness);
  if (reason) throw new NotMeasured(reason);

  const tables = await unitTables(state.bigTenantId, state);
  const sql = connect(migratorUrl());
  let prep: UnitPrep;
  try {
    const started = performance.now();
    prep = await prepareUnitField(sql, state, tables);
    console.error(
      `k3-scoped: unit field ${prep.filled ? `filled in ${Math.round(performance.now() - started)} ms` : 'ready already'}: ${prep.entries} entries of ${prep.needed} in ${tables.index}`,
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
  if (!prep.ready) {
    throw new NotMeasured(
      `the unit field index is not ready (${prep.entries} of ${prep.needed} entries, state row ${prep.stateRowReady ? 'ready' : 'not ready'})`,
    );
  }
  const warm = await warmDataSet(readiness.tables, state.bigTenantId);
  console.error(
    `k3-scoped: warmed ${readiness.tables.join(', ')} as the migrator: ${warm.pagesRead} of ${warm.heapPages} heap pages in ${Math.round(warm.ms)} ms`,
  );

  const f = state.fields;
  const filter: Expr = {
    v: 1,
    root: {
      op: 'and',
      args: [
        { op: 'eq', left: { field: f.status }, right: { value: state.statusOptions[0] as string } },
        { op: 'gte', left: { field: f.amount }, right: { value: 2000 } },
        { op: 'lte', left: { field: f.amount }, right: { value: 6000 } },
      ],
    },
  };
  const quarter = quarterOf(state.userIds);
  const sizes = [quarter.length, ...PADDED_SIZES.filter((n) => n > quarter.length)];
  // The same ids for both scopes, so the two read the same records at each size.
  const idsOf = new Map(sizes.map((n) => [n, padIds(quarter, n)]));
  return {
    state,
    schema: scopedSchema(state),
    userId: state.userIds[0] as string,
    db: getTenantDb(state.bigTenantId, 'client'),
    base: {
      typeId: state.typeId,
      filter,
      sort: [{ field: f.day, dir: 'desc' }],
      limit: PAGE_SIZE,
    },
    sizes,
    idsOf,
  };
}

function storeOf(b: Bench, policy: AccessPolicy, db: TenantDb = b.db): RecordStore {
  const rule = policy.types[b.state.typeId]?.read;
  if (!rule?.allow || !rule.when) throw new Refusal('the policy carries no read condition');
  return createRecordStore({
    db,
    schema: b.schema,
    policy,
    actor: { userId: b.userId, staffId: null, requestId: 'k3-scoped' },
  });
}

/** The cursor of the late page: page 1 and `CURSORS` pages after it. */
async function lateCursorOf(store: RecordStore, base: ListQuery): Promise<string> {
  let cursor = (await store.list(base)).nextCursor;
  for (let i = 0; i < CURSORS && cursor; i++) {
    cursor = (await store.list({ ...base, cursor })).nextCursor;
  }
  if (!cursor) throw new Refusal(`the scoped list has fewer than ${CURSORS + 2} pages`);
  return cursor;
}

/** The settings the untimed calls lift: no transaction limit, a statement may run an hour. */
const UNTIMED = { TENANT_TX_LIMIT_MS: '0', TENANT_STATEMENT_TIMEOUT_MS: String(60 * 60 * 1000) };

/** Sets `values` in the environment of this process; returns what puts the old ones back. */
function setEnv(values: Record<string, string>): () => void {
  const saved = Object.keys(values).map((name) => [name, process.env[name]] as const);
  Object.assign(process.env, values);
  return () => {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
}

/**
 * Runs `fn` untimed: with the record index off when `indexOff`, without the transaction limit, with
 * an hour's statement timeout and no guard time limit. Its calls read up to every record of the
 * big tenant against a 10,000-id list; they are checks, never timed.
 */
async function untimed<T>(indexOff: boolean, fn: () => Promise<T>): Promise<T> {
  const guard = guardLimits();
  const restore = setEnv(indexOff ? { ...UNTIMED, RECORD_INDEX: 'off' } : UNTIMED);
  setGuardLimits({ timeLimitMs: 24 * 60 * 60 * 1000 });
  try {
    return await fn();
  } finally {
    setGuardLimits(guard);
    restore();
  }
}

/** One scope at one size: the policy build, the timed pages, the plan counts, the check, the count. */
async function readSize(b: Bench, scope: ScopeName, size: number): Promise<SizeReading> {
  const ids = b.idsOf.get(size) as string[];
  const builds: number[] = [];
  let policy = scopedPolicy(b.state, b.userId, ids, scope);
  for (let i = 0; i < BUILDS; i++) {
    const start = performance.now();
    policy = scopedPolicy(b.state, b.userId, ids, scope);
    builds.push(performance.now() - start);
  }
  const store = storeOf(b, policy);
  const late = await lateCursorOf(store, b.base);
  const queries = [b.base, { ...b.base, cursor: late }];

  resetIndexPlanCounts();
  let worst = 0;
  const pages: string[][] = [];
  for (const query of queries) {
    const times: number[] = [];
    let rows: string[] = [];
    for (let i = 0; i < WARMUP + RUNS; i++) {
      const { ms, value } = await timed(() => store.list(query));
      if (value.rows.length !== PAGE_SIZE) {
        throw new Refusal(`a scoped page returned ${value.rows.length} rows, not ${PAGE_SIZE}`);
      }
      if (i >= WARMUP) times.push(ms);
      rows = value.rows.map((r) => r.id);
    }
    pages.push(rows);
    worst = Math.max(worst, p95(times));
  }
  const plan = planOf();

  // The pages are the right ones: the same ids in the same order as the scan without the index.
  const unindexed = await untimed(true, async () => {
    const out: string[][] = [];
    for (const query of queries) out.push((await store.list(query)).rows.map((r) => r.id));
    return out;
  });
  for (const [i, name] of ['page 1', 'the late page'].entries()) {
    if (JSON.stringify(unindexed[i]) !== JSON.stringify(pages[i])) {
      throw new Refusal(
        `${scope} at ${size} ids: ${name} differs from the same page read with RECORD_INDEX=off`,
      );
    }
  }
  // The visible records: one exact count (server code may ask for it; without it a count stops at
  // 10,000), without the transaction limit (it reads every record).
  const total = await untimed(false, () =>
    store.totals({ typeId: b.state.typeId, measures: [{ fn: 'count' }], exactCount: true }),
  );
  if (total.capped) throw new Refusal(`${scope} at ${size} ids: the visible count is capped`);
  const visible = Number(total.groups[0]?.values[0] ?? 0);
  const reading: SizeReading = {
    unitIds: ids.length,
    visible,
    listP95Ms: round(worst),
    policyBuildMs: round(median(builds)),
    plan,
  };
  console.error(`k3-scoped: ${scope} ${JSON.stringify(reading)}`);
  return reading;
}

/** The result line's object: the members T12CS11 printed (of `orgUnitsBelow`) and the scopes. */
export function resultOf(
  state: Pick<PerfState, 'bigRecords'>,
  scopes: ScopeReading[],
  unitFieldIndexReady: boolean,
): Record<string, unknown> {
  const below = scopes.find((s) => s.scope === 'orgUnitsBelow') ?? scopes[0];
  const first = below?.sizes[0];
  const all = scopes.flatMap((s) => s.sizes);
  const r = {
    records: state.bigRecords,
    pageSize: PAGE_SIZE,
    visible: first?.visible ?? 0,
    unitIds: first?.unitIds ?? 0,
    listP95Ms: first?.listP95Ms ?? 0,
    plan: first?.plan ?? {},
    unitFieldIndexReady,
    sizes: below?.sizes ?? [],
    targetMs: TARGET_MS,
    scopes,
    worstListP95Ms: all.length > 0 ? Math.max(...all.map((s) => s.listP95Ms)) : 0,
  };
  return { ...r, pass: scopedPass(r, TARGET_MS) };
}

export async function main(): Promise<void> {
  const b = await prepare();
  const scopes: ScopeReading[] = [];
  for (const { scope } of SCOPES) {
    const sizes: SizeReading[] = [];
    for (const size of b.sizes) sizes.push(await readSize(b, scope, size));
    scopes.push({ scope, sizes });
  }
  console.log(`K3_SCOPED_RESULT ${JSON.stringify(resultOf(b.state, scopes, true))}`);
}

// ---------- the plans ----------

/** One statement `list` sent: its text and its parameters. */
export interface Sent {
  text: string;
  params: unknown[];
}

/** A handle on `db` whose read transactions record every statement into `sent`. */
export function recording(db: TenantDb, sent: Sent[]): TenantDb {
  return {
    tenantId: db.tenantId,
    read: (fn) =>
      db.read((tx) =>
        fn({
          tenantId: tx.tenantId,
          storage: tx.storage,
          query: (text, params = []) => {
            sent.push({ text, params: [...params] });
            return tx.query(text, params);
          },
        } satisfies TenantReadTx),
      ),
  };
}

const CLIP = 2000;
/** A line of at most `CLIP` characters; the rest is named, not written (id lists run to 400 kB). */
export function clip(line: string, max = CLIP): string {
  return line.length <= max
    ? line
    : `${line.slice(0, max)} … [${line.length - max} more characters]`;
}

/**
 * Each statement of `sent` explained in one read transaction of `db` (the role and tenant of the
 * list), in the order sent: `EXPLAIN (ANALYZE, BUFFERS)` runs each, so the settings statement
 * applies to the ones after it as it did in the list.
 */
async function explainAll(db: TenantDb, sent: Sent[]): Promise<string[]> {
  return db.read(async (tx) => {
    const out: string[] = [];
    for (const [i, s] of sent.entries()) {
      // A query is explained (and so run); anything else the list sent (a savepoint or a setting
      // of the guard) is run as it was sent.
      const query = /^\s*(select|with)\b/i.test(s.text);
      let rows = [{ 'QUERY PLAN': '(not a query: run as sent)' }];
      if (query) {
        rows = await tx.query<{ 'QUERY PLAN': string }>(
          `explain (analyze, buffers) ${s.text}`,
          s.params,
        );
      } else {
        await tx.query(s.text, s.params);
      }
      const shown = s.params.slice(0, 12).map((p) => JSON.stringify(p));
      out.push(
        `### statement ${i + 1} of ${sent.length}`,
        '',
        clip(s.text.replace(/\s+/g, ' ')),
        '',
        `parameters: ${s.params.length}${s.params.length > 0 ? ` (first ${shown.length}: ${shown.join(', ')})` : ''}`,
        '',
        ...rows.map((r) => clip(String(r['QUERY PLAN']))),
        '',
      );
    }
    return out;
  });
}

/** `--explain <file>`: the statements of page 1 and the late page of each scope at 10,000 ids. */
export async function explain(file: string): Promise<void> {
  const b = await prepare();
  // The plans are taken untimed (no transaction limit, an hour per statement): EXPLAIN ANALYZE
  // adds its own time.
  setEnv(UNTIMED);
  const size = b.sizes.includes(EXPLAIN_SIZE) ? EXPLAIN_SIZE : (b.sizes.at(-1) as number);
  const lines = [
    `# K3 scoped: the plans of list at ${size} unit ids (tools/perf/k3-scoped.ts --explain)`,
    '',
    `${new Date().toISOString()}; ${b.state.bigRecords} records; page ${PAGE_SIZE}; the unit field indexed and ready; role erp_client, the tenant set; lines over ${CLIP} characters are cut.`,
    '',
  ];
  for (const { scope, variable } of SCOPES) {
    const policy = scopedPolicy(b.state, b.userId, b.idsOf.get(size) as string[], scope);
    const late = await lateCursorOf(storeOf(b, policy), b.base);
    for (const [name, query] of [
      ['page 1', b.base],
      ['the late page', { ...b.base, cursor: late }],
    ] as const) {
      const sent: Sent[] = [];
      resetIndexPlanCounts();
      await storeOf(b, policy, recording(b.db, sent)).list(query);
      const path = Object.entries(planOf())
        .filter(([, n]) => n > 0)
        .map(([k]) => k)
        .join(', ');
      lines.push(
        `## ${scope} (${variable}), ${size} ids, ${name}: ${sent.length} statements, answered by ${path}`,
        '',
        ...(await explainAll(b.db, sent)),
      );
      console.error(`k3-scoped: explained ${scope}, ${name}`);
    }
  }
  const target = resolve(process.cwd(), file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${lines.join('\n')}\n`);
  console.error(`k3-scoped: wrote ${target}`);
}

if (isMain(import.meta.url)) {
  try {
    const at = process.argv.indexOf('--explain');
    if (at >= 0) {
      const file = process.argv[at + 1];
      if (!file || file.startsWith('--')) throw new Refusal('--explain needs a file');
      await explain(file);
    } else {
      await main();
    }
    process.exit(0);
  } catch (e) {
    console.error(`k3-scoped: not measured: ${(e as Error).message}`);
    process.exit(1);
  }
}
