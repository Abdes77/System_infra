// The K3 timing harness: times a filtered, sorted list page and grouped totals through the
// record store on database `erp_perf`, prints one line `K3_RESULT {json}` and exits 0. It
// exits 1 with the reason, and no result line, when a timed page is not full or the total
// count differs from the seeded rows. Run by tools/kpi/k3.mjs after the seed, the migrations
// and the online step that splits the data set (T02BS18).
// K3 is measured in the split layout with a ready record index only (owner, 9 December 2026):
// with `RECORD_INDEX=off`, a big tenant that is not `split`, an indexed field without a ready
// state row, or fewer entries in the split index than records × indexed fields, the harness
// prints `K3_NOT_MEASURED not measured: <reason>` instead of a result and exits 1.
// Before its first app-role call it reads the big tenant's tables into memory as the migrator
// (`warmDataSet`), so each of its client transactions holds one store call of warm-read length
// and stays inside the 5 s tenant transaction limit (requirement Q2.14) on a cold cache too.
import { performance } from 'node:perf_hooks';
import { newId } from '../../packages/db/src/id.ts';
import { getTenantDb } from '../../packages/db/src/index.ts';
import { buildAccessPolicy } from '../../packages/permissions/src/index.ts';
import type { Expr, ListQuery, RecordStore } from '../../packages/records/src/index.ts';
import {
  createRecordStore,
  indexPlanCounts,
  recordIndexOff,
  resetIndexPlanCounts,
} from '../../packages/records/src/index.ts';
import { systemPolicy } from '../../packages/records/src/system.ts';
import { isMain } from '../kpi/lib.mjs';
import {
  type IndexReadiness,
  indexReadiness,
  readMarker,
  schemaOf,
  usePerfEnv,
  warmDataSet,
} from './model.ts';

const PAGE_SIZE = 50;
const RUNS = 100;
const WARMUP = 5;
const CURSORS = 20;
const TOTAL_RUNS = 5;

export class Refusal extends Error {}

/** A refusal by the owner's rule: no reading without a ready index in the split layout. */
export class NotMeasured extends Refusal {
  constructor(reason: string) {
    super(`not measured: ${reason}`);
  }
}

/** The line the harness prints for a `NotMeasured` refusal; tools/kpi/k3.mjs reads it. */
export const NOT_MEASURED_LINE = 'K3_NOT_MEASURED ';

/**
 * Why K3 cannot be measured, or null when it can: `RECORD_INDEX=off`, a big tenant that is not
 * `split`, an indexed field without a ready state row, or an index table of the layout holding
 * fewer entries than records × indexed fields.
 */
export function notMeasuredReason(indexOff: boolean, r: IndexReadiness | null): string | null {
  if (indexOff) return 'RECORD_INDEX=off: the record index is switched off';
  if (r === null) return null;
  if (r.layout !== 'split') return `the big tenant is ${r.layout}, not split`;
  if (r.readyFields < r.fields) {
    return `${r.fields - r.readyFields} of the ${r.fields} indexed fields have no ready state row`;
  }
  if (r.entries < r.needed) {
    return `the split index holds ${r.entries} entries, fewer than ${r.needed} (records × indexed fields)`;
  }
  return null;
}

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
  // The owner's rule first: no reading without the index, whatever else holds.
  const off = notMeasuredReason(recordIndexOff(), null);
  if (off) throw new NotMeasured(off);
  usePerfEnv();
  const state = await readMarker();
  if (!state) throw new Refusal('the data set is not seeded (no marker row in erp_perf)');
  const readiness = await indexReadiness(state);
  const reason = notMeasuredReason(recordIndexOff(), readiness);
  if (reason) throw new NotMeasured(reason);
  // K3 reports warm readings. The totals below read the whole of the big tenant's part of the
  // record table; the first such read after it left memory is bound by the disk and can pass the
  // 5 s limit of a client transaction. So its parts are read first, outside any app-role
  // transaction, as the migrator, which the limit exempts by design.
  const warm = await warmDataSet(readiness.tables, state.bigTenantId);
  console.error(
    `k3: warmed ${readiness.tables.join(', ')} as the migrator: ${warm.pagesRead} of ${warm.heapPages} heap pages in ${Math.round(warm.ms)} ms`,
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
  resetIndexPlanCounts();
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
  // How the timed pages were found (lookup, walk or scan), for the detail of the reading.
  const paths = Object.fromEntries(
    Object.entries(indexPlanCounts()).filter(([, n]) => n > 0),
  ) as Record<string, number>;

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
    `K3_RESULT ${JSON.stringify({
      conditionApplied,
      listP95Ms,
      totalMs,
      records: state.bigRecords,
      pageSize: PAGE_SIZE,
      layout: readiness.layout,
      index: {
        fields: readiness.fields,
        readyFields: readiness.readyFields,
        entries: readiness.entries,
        needed: readiness.needed,
      },
      paths,
      list: listResults,
      totals: totalResults,
    })}`,
  );
}

if (isMain(import.meta.url)) {
  try {
    await main();
    process.exit(0);
  } catch (e) {
    if (e instanceof NotMeasured) console.log(`${NOT_MEASURED_LINE}${e.message}`);
    console.error(`k3: refusing to record a reading: ${(e as Error).message}`);
    process.exit(1);
  }
}
