// The timing of a portal list (spec Q20.31, KP7, report only), run by `portal-list.mjs` on the K3
// data set of `erp_perf`. The big tenant's `perf_item` stands for the invoice: its `assignee`
// (a UUID held by 50 values) is presented in the harness's own schema view as a `reference` to a
// second type `perf_customer`, whose records have those ids. They are written for the run as the
// migrator with the tenant set, and removed after it, also after an error. The policy is the
// customer role of design part 20, 2.11, built for the portal user of one of those customers, so
// `list` sends the SQL a portal user's list sends: the link rule over `assignee`. It times
// `store.list` with a page of 50 over page 1 and over a late page, prints the plan of the slower
// statement and one line `KP7_RESULT {json}`; it exits 1 with the reason when nothing was measured.
import { performance } from 'node:perf_hooks';
import { newId } from '../../packages/db/src/id.ts';
import { getTenantDb, type TenantDb } from '../../packages/db/src/index.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { buildAccessPolicy } from '../../packages/permissions/src/index.ts';
import type {
  AccessPolicy,
  Expr,
  ListQuery,
  RecordStore,
  SchemaView,
  VarName,
} from '../../packages/records/src/index.ts';
import { createRecordStore } from '../../packages/records/src/index.ts';
import { tableOf } from '../../packages/records/src/store/get.ts';
import { isMain } from '../kpi/lib.mjs';
import { NotMeasured, notMeasuredReason, Refusal } from './k3-run.ts';
import { clip, recording, type Sent } from './k3-scoped.ts';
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

/** The second type of the harness's schema view; its ids are new with every run. */
export interface CustomerType {
  typeId: string;
  titleId: string;
}

/** K3's schema with `assignee` as a reference to `perf_customer`; nothing else changes. */
export function portalSchema(state: PerfState, customer: CustomerType): SchemaView {
  const base = schemaOf(state);
  return {
    types: [
      ...base.types.map((t) => ({
        ...t,
        fields: t.fields.map((f) =>
          f.id === state.fields.assignee
            ? { ...f, type: 'reference' as const, targetTypeId: customer.typeId }
            : f,
        ),
      })),
      {
        id: customer.typeId,
        key: 'perf_customer',
        storage: 'json',
        labelFieldId: customer.titleId,
        fields: [{ id: customer.titleId, key: 'title', type: 'text' }],
      },
    ],
  };
}

/**
 * The policy of the portal user `userId` of the customer record `portalRecord` under the customer
 * role of design 2.11: `perf_customer` when `id eq user.portalRecord`, `perf_item` via `assignee`.
 */
export function portalPolicy(
  state: PerfState,
  customer: CustomerType,
  userId: string,
  portalRecord: string,
): AccessPolicy {
  // A role's condition may name a role variable, which `VarName` does not list.
  const record = 'user.portalRecord' as string as VarName;
  const own: Expr = {
    v: 1,
    root: { op: 'eq', left: { field: 'id' }, right: { var: record } },
  };
  const role = {
    id: newId(),
    grants: {},
    rules: {
      [customer.typeId]: { read: { allow: true, when: own } },
      [state.typeId]: { read: { allow: true, via: [{ field: state.fields.assignee }] } },
    },
  };
  return buildAccessPolicy([role], { id: userId, portalRecord });
}

/** One statement and its parameters. */
export interface Statement {
  text: string;
  params: unknown[];
}

const RELATION = /^(tenant|tenant_part)\.("?)[a-z][a-z0-9_]*\2$/;
const SET_TENANT = `select set_config('app.tenant_id', $1, true)`;

/**
 * What writes and what removes the customer records in `table`, the record table of the tenant's
 * layout: one transaction each, as the migrator with the tenant set. Writing first removes the
 * records of these ids that a killed run left under its own type; a record of the data set's type
 * is never touched, and the removal takes only records of this run's type and ids.
 */
export function customerStatements(
  state: PerfState,
  customer: CustomerType,
  table: string,
): { write: Statement[]; remove: Statement[] } {
  if (!RELATION.test(table)) throw new Error(`not a record table: ${table}`);
  const tenant: Statement = { text: SET_TENANT, params: [state.bigTenantId] };
  return {
    write: [
      tenant,
      {
        text: `delete from ${table}
                where tenant_id = $1::uuid and id = any($2::uuid[]) and type_id <> $3::uuid`,
        params: [state.bigTenantId, state.userIds, state.typeId],
      },
      {
        text: `insert into ${table}
                 (tenant_id, id, type_id, created_at, updated_at, version, data)
               select $1::uuid, c.id, $2::uuid, now(), now(), 1,
                      jsonb_build_object($3::text, 'Customer ' || c.n)
                 from unnest($4::uuid[]) with ordinality as c(id, n)`,
        params: [state.bigTenantId, customer.typeId, customer.titleId, state.userIds],
      },
    ],
    remove: [
      tenant,
      {
        text: `delete from ${table}
                where tenant_id = $1::uuid and type_id = $2::uuid and id = any($3::uuid[])`,
        params: [state.bigTenantId, customer.typeId, state.userIds],
      },
    ],
  };
}

/** Runs `statements` in one transaction of the migrator. */
export async function runStatements(statements: readonly Statement[]): Promise<void> {
  const sql = connect(migratorUrl());
  try {
    await sql.begin(async (tx) => {
      for (const s of statements) await tx.unsafe(s.text, s.params as never[]);
    });
  } finally {
    await sql.end({ timeout: 5 });
  }
}

const p95 = (ms: number[]): number => {
  const sorted = [...ms].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] as number;
};
const round = (n: number): number => Math.round(n * 10) / 10;

/**
 * The query statement of one `list` call that took longest, with its plan: every statement the
 * call sent is run again in order in one read transaction, the queries under EXPLAIN ANALYZE.
 */
async function slowestPlan(
  db: TenantDb,
  storeOn: (db: TenantDb) => RecordStore,
  query: ListQuery,
): Promise<string> {
  const sent: Sent[] = [];
  await storeOn(recording(db, sent)).list(query);
  return db.read(async (tx) => {
    let worst = { ms: -1, text: '' };
    for (const s of sent) {
      if (!/^\s*(select|with)\b/i.test(s.text)) {
        await tx.query(s.text, s.params);
        continue;
      }
      const rows = await tx.query<{ 'QUERY PLAN': string }>(
        `explain (analyze, buffers) ${s.text}`,
        s.params,
      );
      const lines = rows.map((r) => String(r['QUERY PLAN']));
      const ms = Number(/Execution Time: ([\d.]+) ms/.exec(lines.join('\n'))?.[1] ?? 0);
      if (ms > worst.ms) {
        const text = [clip(s.text.replace(/\s+/g, ' ')), ...lines.map((l) => clip(l, 400))];
        worst = { ms, text: text.join('\n') };
      }
    }
    return worst.text;
  });
}

/** The readings of the two pages for the portal user of `portalRecord`. */
async function measure(state: PerfState, customer: CustomerType) {
  const portalRecord = state.userIds[0] as string;
  const userId = newId();
  const policy = portalPolicy(state, customer, userId, portalRecord);
  const read = policy.types[state.typeId]?.read;
  if (!read?.allow || !read.via) throw new Refusal('the policy carries no link rule');
  const db = getTenantDb(state.bigTenantId, 'client');
  const schema = portalSchema(state, customer);
  const storeOn = (on: TenantDb): RecordStore =>
    createRecordStore({
      db: on,
      schema,
      policy,
      actor: { userId, staffId: null, requestId: 'kp7' },
    });
  const store = storeOn(db);

  const own = await store.list({ typeId: customer.typeId, limit: PAGE_SIZE });
  if (own.rows.length !== 1 || own.rows[0]?.id !== portalRecord) {
    throw new Refusal(`the portal user reads ${own.rows.length} customers, not their own one`);
  }

  // The invoice list as a portal user opens it: newest day first.
  const base: ListQuery = {
    typeId: state.typeId,
    sort: [{ field: state.fields.day, dir: 'desc' }],
    limit: PAGE_SIZE,
  };
  let cursor = (await store.list(base)).nextCursor;
  for (let i = 0; i < CURSORS && cursor; i++) {
    cursor = (await store.list({ ...base, cursor })).nextCursor;
  }
  if (!cursor) throw new Refusal(`the portal list has fewer than ${CURSORS + 2} pages`);
  const queries = { page1: base, late: { ...base, cursor } as ListQuery };

  const p95Ms = { page1: 0, late: 0 };
  for (const name of ['page1', 'late'] as const) {
    const times: number[] = [];
    for (let i = 0; i < WARMUP + RUNS; i++) {
      const start = performance.now();
      const { rows } = await store.list(queries[name]);
      const ms = performance.now() - start;
      if (rows.length !== PAGE_SIZE) {
        throw new Refusal(`${name} returned ${rows.length} rows, not ${PAGE_SIZE}`);
      }
      if (rows.some((r) => r.values[state.fields.assignee] !== portalRecord)) {
        throw new Refusal(`${name} returned a record of another customer`);
      }
      if (i >= WARMUP) times.push(ms);
    }
    p95Ms[name] = round(p95(times));
  }
  const slower = p95Ms.late > p95Ms.page1 ? 'late' : 'page1';
  const plan = await slowestPlan(db, storeOn, queries[slower]);
  console.log(`KP7: page 1 p95 ${p95Ms.page1} ms; late page p95 ${p95Ms.late} ms`);
  console.log(`KP7: the plan of the slower statement (${slower}):\n${plan}`);
  return {
    records: state.bigRecords,
    customers: state.userIds.length,
    page1P95Ms: p95Ms.page1,
    latePageP95Ms: p95Ms.late,
  };
}

export async function main(): Promise<void> {
  usePerfEnv();
  const state = await readMarker();
  if (!state) throw new Refusal('the data set is not seeded (no marker row in erp_perf)');
  const readiness = await indexReadiness(state);
  const reason = notMeasuredReason(process.env.RECORD_INDEX === 'off', readiness);
  if (reason) throw new NotMeasured(reason);

  const customer: CustomerType = { typeId: newId(), titleId: newId() };
  const table = await getTenantDb(state.bigTenantId, 'migrator').read(async () =>
    tableOf(portalSchema(state, customer).types[1] as SchemaView['types'][number]),
  );
  const statements = customerStatements(state, customer, table);
  try {
    await runStatements(statements.write);
    const warm = await warmDataSet(readiness.tables, state.bigTenantId);
    console.error(
      `kp7: warmed ${readiness.tables.join(', ')}: ${warm.pagesRead} of ${warm.heapPages} heap pages in ${Math.round(warm.ms)} ms`,
    );
    console.log(`KP7_RESULT ${JSON.stringify(await measure(state, customer))}`);
  } finally {
    await runStatements(statements.remove);
  }
}

if (isMain(import.meta.url)) {
  try {
    await main();
    process.exit(0);
  } catch (e) {
    console.error(`kp7: not measured: ${(e as Error).message}`);
    process.exit(1);
  }
}
