// The report-only scoped K3 reading (T12CS11): K3's list page read by a role "my units and below"
// over a unit field, on the K3 data set. Prints one line `K3_SCOPED_RESULT {json}` and exits 0; it
// exits 1 with the reason, and no result line, when the reading is not measured (the record index
// is off or a K3 indexed field is not ready, a timed page is not full, the data set is not
// seeded). Run by `pnpm kpi:k3 --scoped` (tools/kpi/k3.mjs) after the seed and migrations.
//
// The data set has no `orgUnit` field: the harness presents the `assignee` field as type
// `orgUnit` in its own schema view. Both are stored as a lower-case UUID in `data`, have the kind
// `uuid`, the class `id` and the index column `v_id`, so the SQL is the one an `orgUnit` field
// gets. The seeded user ids stand for unit ids.
import { performance } from 'node:perf_hooks';
import { newId } from '../../packages/db/src/id.ts';
import { getTenantDb } from '../../packages/db/src/index.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import type { AccessPolicy } from '../../packages/permissions/src/index.ts';
import { buildAccessPolicy } from '../../packages/permissions/src/index.ts';
import type { Expr, ListQuery, SchemaView } from '../../packages/records/src/index.ts';
import {
  createRecordStore,
  indexPlanCounts,
  resetIndexPlanCounts,
} from '../../packages/records/src/index.ts';
import { isMain } from '../kpi/lib.mjs';
import { Refusal } from './k3-run.ts';
import {
  INDEXED_KEYS,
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

/** The schema of K3 with the `assignee` field presented as type `orgUnit`; nothing else changes. */
export function scopedSchema(state: PerfState): SchemaView {
  const base = schemaOf(state);
  return {
    ...base,
    types: base.types.map((t) => ({
      ...t,
      fields: t.fields.map((f) => (f.id === state.fields.assignee ? { ...f, type: 'orgUnit' } : f)),
    })),
  } as SchemaView;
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

/** The read condition of the scoped role: the unit field `in [user.orgUnitsBelow]`. */
export function scopeCondition(state: PerfState): Expr {
  return {
    v: 1,
    root: {
      op: 'in',
      left: { field: state.fields.assignee },
      right: [{ var: 'user.orgUnitsBelow' }],
    },
  } as unknown as Expr;
}

/** The policy of a user whose units "and below" are `ids`, under the scoped role. */
export function scopedPolicy(
  state: PerfState,
  userId: string,
  ids: readonly string[],
): AccessPolicy {
  const role = {
    id: newId(),
    grants: {},
    rules: { [state.typeId]: { read: { allow: true, when: scopeCondition(state) } } },
  };
  return buildAccessPolicy([role as never], { id: userId, orgUnitsBelow: [...ids] });
}

export interface SizeReading {
  unitIds: number;
  listP95Ms: number;
  policyBuildMs: number;
}

export async function main(): Promise<void> {
  usePerfEnv();
  const state = await readMarker();
  if (!state) throw new Refusal('the data set is not seeded (no marker row in erp_perf)');
  if (process.env.RECORD_INDEX === 'off') {
    throw new Refusal('not measured: RECORD_INDEX=off, the record index is not in use');
  }
  // The state rows of the index: the K3 indexed fields must be ready; the unit field is reported.
  const sql = connect(migratorUrl());
  let unitFieldReady = false;
  try {
    // The state rows are protected by `app.tenant_id`; the migrator reads them in one transaction.
    const rows = (await sql.begin(async (tx) => {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [state.bigTenantId]);
      return tx.unsafe(
        `select field_id::text as id, ready from tenant.record_index_fields where type_id = $1::uuid`,
        [state.typeId],
      );
    })) as unknown as { id: string; ready: boolean }[];
    const ready = new Map(rows.map((r) => [r.id, r.ready]));
    const notReady = INDEXED_KEYS.filter(
      (k) => ready.get(state.fields[k as keyof PerfState['fields']]) !== true,
    );
    if (notReady.length > 0) {
      throw new Refusal(
        `not measured: the K3 indexed field(s) ${notReady.join(', ')} are not ready`,
      );
    }
    unitFieldReady = ready.get(state.fields.assignee) === true;
  } finally {
    await sql.end({ timeout: 5 });
  }
  const warm = await warmDataSet();
  console.error(
    `k3-scoped: warmed tenant.records as the migrator: ${warm.pagesRead} of ${warm.heapPages} heap pages in ${Math.round(warm.ms)} ms`,
  );

  const schema = scopedSchema(state);
  const f = state.fields;
  const userId = state.userIds[0] as string;
  const actor = { userId, staffId: null, requestId: 'k3-scoped' };
  const db = getTenantDb(state.bigTenantId, 'client');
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

  const quarter = quarterOf(state.userIds);
  const sizes = [quarter.length, ...PADDED_SIZES.filter((n) => n > quarter.length)];
  const readings: SizeReading[] = [];
  let plan: Record<string, number> = {};
  let visible = 0;
  for (const [index, size] of sizes.entries()) {
    const ids = padIds(quarter, size);
    const builds: number[] = [];
    let policy = scopedPolicy(state, userId, ids);
    for (let i = 0; i < BUILDS; i++) {
      const start = performance.now();
      policy = scopedPolicy(state, userId, ids);
      builds.push(performance.now() - start);
    }
    const rule = policy.types[state.typeId]?.read;
    if (!rule?.allow || !rule.when) throw new Refusal('the policy carries no read condition');
    const store = createRecordStore({ db, schema, policy, actor });

    let cursor = (await store.list(base)).nextCursor;
    for (let i = 0; i < CURSORS && cursor; i++) {
      cursor = (await store.list({ ...base, cursor })).nextCursor;
    }
    if (!cursor) throw new Refusal(`the scoped list has fewer than ${CURSORS + 1} pages`);
    const lateCursor: string = cursor;

    resetIndexPlanCounts();
    let worst = 0;
    for (const query of [base, { ...base, cursor: lateCursor }]) {
      const times: number[] = [];
      for (let i = 0; i < WARMUP + RUNS; i++) {
        const { ms, value } = await timed(() => store.list(query));
        if (value.rows.length !== PAGE_SIZE) {
          throw new Refusal(`a scoped page returned ${value.rows.length} rows, not ${PAGE_SIZE}`);
        }
        if (i >= WARMUP) times.push(ms);
      }
      worst = Math.max(worst, p95(times));
    }
    if (index === 0) {
      plan = { ...indexPlanCounts() } as unknown as Record<string, number>;
      const total = await store.totals({ typeId: state.typeId, measures: [{ fn: 'count' }] });
      visible = (total.groups[0]?.values[0] as number) ?? 0;
    }
    readings.push({
      unitIds: ids.length,
      listP95Ms: round(worst),
      policyBuildMs: round(median(builds)),
    });
  }

  const first = readings[0] as SizeReading;
  console.log(
    `K3_SCOPED_RESULT ${JSON.stringify({
      records: state.bigRecords,
      pageSize: PAGE_SIZE,
      visible,
      unitIds: first.unitIds,
      listP95Ms: first.listP95Ms,
      plan,
      unitFieldIndexReady: unitFieldReady,
      sizes: readings,
    })}`,
  );
}

if (isMain(import.meta.url)) {
  try {
    await main();
    process.exit(0);
  } catch (e) {
    console.error(`k3-scoped: not measured: ${(e as Error).message}`);
    process.exit(1);
  }
}
