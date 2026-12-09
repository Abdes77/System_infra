// The K3 timing harness: times a filtered, sorted list page and grouped totals through the
// record store on database `erp_perf`, prints one line `K3_RESULT {json}` and exits 0. It
// exits 1 with the reason, and no result line, when a timed page is not full or the total
// count differs from the seeded rows. Run by tools/kpi/k3.mjs after the seed and migrations.
// Before its first app-role call it reads the data set into memory as the migrator
// (`warmDataSet`), so each of its client transactions holds one store call of warm-read length
// and stays inside the 5 s tenant transaction limit (requirement Q2.14) on a cold cache too.
import { performance } from 'node:perf_hooks';
import { newId } from '../../packages/db/src/id.ts';
import { getTenantDb } from '../../packages/db/src/index.ts';
import { buildAccessPolicy } from '../../packages/permissions/src/index.ts';
import type { Expr, ListQuery, RecordStore } from '../../packages/records/src/index.ts';
import { createRecordStore } from '../../packages/records/src/index.ts';
import { systemPolicy } from '../../packages/records/src/system.ts';
import { isMain } from '../kpi/lib.mjs';
import { readMarker, schemaOf, usePerfEnv, warmDataSet } from './model.ts';

const PAGE_SIZE = 50;
const RUNS = 100;
const WARMUP = 5;
const CURSORS = 20;
const TOTAL_RUNS = 5;

export class Refusal extends Error {}

const p95 = (ms: number[]): number => {
  const sorted = [...ms].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] as number;
};
const round = (n: number): number => Math.round(n * 10) / 10;

async function timed<T>(fn: () => Promise<T>): Promise<{ ms: number; value: T }> {
  const start = performance.now();
  const value = await fn();
  return { ms: performance.now() - start, value };
}

export async function main(): Promise<void> {
  usePerfEnv();
  const state = await readMarker();
  if (!state) throw new Refusal('the data set is not seeded (no marker row in erp_perf)');
  // K3 reports warm readings. Every list and totals query below reads the whole heap of
  // `tenant.records`; the first such read after the heap left memory is bound by the disk and
  // can pass the 5 s limit of a client transaction. So the heap is read first, outside any
  // app-role transaction, as the migrator, which the limit exempts by design.
  const warm = await warmDataSet();
  console.error(
    `k3: warmed tenant.records as the migrator: ${warm.pagesRead} of ${warm.heapPages} heap pages in ${Math.round(warm.ms)} ms`,
  );
  const schema = schemaOf(state);
  const f = state.fields;
  const userId = state.userIds[0] as string;

  // A role that reads everything, with one read condition on a single-choice field. No row has
  // the unused option, so every row passes and the count stays the seeded count; the condition
  // is still compiled into every query and evaluated for every row.
  const condition: Expr = {
    v: 1,
    root: { op: 'ne', left: { field: f.category }, right: { value: state.unusedCategory } },
  };
  const roleFor = (when: Expr | undefined) => ({
    id: newId(),
    grants: {},
    rules: { [state.typeId]: { read: when ? { allow: true, when } : { allow: true } } },
  });
  let policy = buildAccessPolicy([roleFor(condition)], { id: userId });
  const rule = policy.types[state.typeId]?.read;
  if (!rule?.allow || !rule.when) throw new Refusal('the policy carries no read condition');

  const actor = { userId, staffId: null, requestId: 'k3' };
  const db = getTenantDb(state.bigTenantId, 'client');
  let store: RecordStore = createRecordStore({ db, schema, policy, actor });
  // Until the read enforcement step (S022) the store refuses any policy with a condition. The
  // reading is then taken with the same role without the condition and says so; once the
  // store applies conditions this probe passes and the condition is part of every timing.
  let conditionApplied = true;
  try {
    await store.list({ typeId: state.typeId, limit: 1 });
  } catch (e) {
    if (!/restricting read policies are applied/.test((e as Error).message)) throw e;
    conditionApplied = false;
    policy = buildAccessPolicy([roleFor(undefined)], { id: userId });
    store = createRecordStore({ db, schema, policy, actor });
  }
  const open: RecordStore = createRecordStore({ db, schema, policy: systemPolicy(), actor });

  // The seeded count, through the store without a condition: the data must really be there.
  const all = await open.totals({
    typeId: state.typeId,
    measures: [{ fn: 'count' }],
    exactCount: true,
  });
  const seeded = all.groups[0]?.values[0];
  if (seeded !== state.bigRecords) {
    throw new Refusal(
      `the tenant holds ${String(seeded)} records, the seed says ${state.bigRecords}`,
    );
  }

  // (a) list: filtered by one status and a number range, newest date first.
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
  const base: ListQuery = {
    typeId: state.typeId,
    filter,
    sort: [{ field: f.day, dir: 'desc' }],
    limit: PAGE_SIZE,
  };
  const firstPage = await store.list(base);
  let cursor = firstPage.nextCursor;
  for (let i = 0; i < CURSORS && cursor; i++) {
    cursor = (await store.list({ ...base, cursor })).nextCursor;
  }
  if (!cursor) throw new Refusal(`the filtered list has fewer than ${CURSORS + 1} pages`);
  const lateCursor: string = cursor;

  const listResults: Record<string, { p95Ms: number; maxMs: number; runs: number }> = {};
  for (const [name, query] of [
    ['page 1', base],
    [`page ${CURSORS + 1}`, { ...base, cursor: lateCursor }],
  ] as const) {
    const times: number[] = [];
    for (let i = 0; i < WARMUP + RUNS; i++) {
      const { ms, value } = await timed(() => store.list(query));
      if (value.rows.length !== PAGE_SIZE) {
        throw new Refusal(`${name} returned ${value.rows.length} rows, not ${PAGE_SIZE}`);
      }
      if (i >= WARMUP) times.push(ms);
    }
    listResults[name] = { p95Ms: round(p95(times)), maxMs: round(Math.max(...times)), runs: RUNS };
  }

  // (b) totals: count and money sum by status, count by month.
  const totalQueries = {
    'count and money sum by status': {
      typeId: state.typeId,
      groupBy: { field: f.status },
      measures: [{ fn: 'count' as const }, { fn: 'sum' as const, field: f.price }],
    },
    'count by month': {
      typeId: state.typeId,
      groupBy: { field: f.day, period: 'month' as const },
      measures: [{ fn: 'count' as const }],
    },
  };
  const totalResults: Record<string, { maxMs: number; runs: number; groups: number }> = {};
  for (const [name, query] of Object.entries(totalQueries)) {
    const times: number[] = [];
    let groups = 0;
    for (let i = 0; i < 1 + TOTAL_RUNS; i++) {
      const { ms, value } = await timed(() => store.totals(query));
      if (value.truncated) throw new Refusal(`${name}: the groups were truncated`);
      const count = value.groups.reduce((n, g) => n + (g.values[0] as number), 0);
      if (count !== state.bigRecords) {
        throw new Refusal(`${name}: the groups count ${count} records, not ${state.bigRecords}`);
      }
      groups = value.groups.length;
      if (i >= 1) times.push(ms);
    }
    totalResults[name] = { maxMs: round(Math.max(...times)), runs: TOTAL_RUNS, groups };
  }

  const listP95Ms = Math.max(...Object.values(listResults).map((r) => r.p95Ms));
  const totalMs = Math.max(...Object.values(totalResults).map((r) => r.maxMs));
  console.log(
    `K3_RESULT ${JSON.stringify({ conditionApplied, listP95Ms, totalMs, records: state.bigRecords, pageSize: PAGE_SIZE, list: listResults, totals: totalResults })}`,
  );
}

if (isMain(import.meta.url)) {
  try {
    await main();
    process.exit(0);
  } catch (e) {
    console.error(`k3: refusing to record a reading: ${(e as Error).message}`);
    process.exit(1);
  }
}
