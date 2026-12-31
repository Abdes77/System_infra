// KPI KB1 (docs/design/part-10.md section 9, step T10BS14): the totals of one `report.pivot` over
// 100,000 records of one type. The pivot is rows: the date by `month`, columns: the owner (a `user`
// field), measure: the `sum` of a money field, row totals, column totals and the grand total on,
// so four `store.totals` calls. They are the needs of the pivot's own `needs` (`reportPivot`,
// `@erp/print/report`, imported by relative path: tests are outside the import rules), sent to the
// store as the loader of the print package sends a report need (`exactCount: true`). The store is
// one whose policy has a read condition (the caller reads the records they own, as K3 measures
// "with the read condition"), and the live count row `tenant.record_counts` holds the real count,
// so the guard of records.md §6.13 watches the queries as in production.
//
// The records are written by plain SQL as the migrator, 10,000 to a statement, into the record
// table of the tenant's storage state (`legacy` or `split`, as `recordTablesOf` reads it): the
// date over 12 months, 20 owners and a money amount. The date and owner fields are flagged
// `indexed` and their index is filled to ready before the measurement, as the K3 data set is.
//
// A measured run is the four calls one after the other, as the loader makes them. Two warm-up
// runs, then 10 timed runs; the p95 (nearest rank: the slowest of ten) is at most 1,000 ms. The
// reading goes to `.tmp/report-kpi/KB1.json` as `{ value, target, pass, runs, detail }`; the test
// fails when `pass` is false. Skipped unless `KB1_RUN` is set, so `pnpm verify` does not measure:
//   KB1_RUN=1 pnpm test packages/records/test/totals-then-by.kpi.test.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { reportPivot } from '../../print/src/report/index.ts';
import {
  ensureRecordIndexFields,
  fillRecordIndex,
  type RecordStore,
  type TotalsQuery,
  type TotalsResult,
} from '../src/index.ts';
import { recordTablesOf } from '../src/testing.ts';
import {
  ACTOR,
  asMigrator,
  dropTenant,
  fieldId,
  type GuardTenant,
  guardTenant,
  guardType,
  ownRecordsPolicy,
  setLiveCount,
  storeOf,
  viewOf,
} from './guard/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

/** How many timed runs are measured, and how many warm-up runs come before them. */
export const KB1_RUNS = 10;
export const KB1_WARMUPS = 2;
/** The most the p95 of the runs may take, in milliseconds. */
export const KB1_TARGET_MS = 1000;
/** The records of the type, the months of the date, the owners. */
const ROWS = 100_000;
const OWNERS = 20;
const MONTHS = 12;
const BATCH = 10_000;

const repoRoot = join(import.meta.dirname, '..', '..', '..');

// The index must be free to answer; only the date and the owner field are flagged.
vi.stubEnv('SAMPLE_FORCE_INDEXED', '');
vi.stubEnv('RECORD_INDEX', '');

const TYPE = guardType(['date', 'user']);
const VIEW = viewOf(TYPE);
const DATE = fieldId(TYPE, 'date');
const OWNER = fieldId(TYPE, 'user');
const MONEY = fieldId(TYPE, 'money');

/** The 95th percentile of `samples` (nearest rank). */
export function p95(samples: readonly number[]): number {
  if (samples.length === 0) return Number.NaN;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] as number;
}

/** The pivot of the KPI, as the settings of a `report.pivot` block. */
const SETTINGS = reportPivot.settings.parse({
  typeId: TYPE.id,
  rows: { field: DATE, period: 'month' },
  columns: { field: OWNER },
  measure: { fn: 'sum', field: MONEY },
  rowTotals: true,
  columnTotals: true,
});

/** The totals queries of one pivot, from its own `needs`, as the loader sends them. */
function pivotQueries(): TotalsQuery[] {
  const needs = reportPivot.needs?.(SETTINGS, {}, undefined) ?? [];
  return needs.map((need) => {
    if (need.source !== 'records' || need.kind !== 'totals') throw new Error('not a totals need');
    return {
      typeId: need.typeId,
      ...(need.filter ? { filter: need.filter } : {}),
      ...(need.groupBy ? { groupBy: need.groupBy } : {}),
      ...(need.thenBy ? { thenBy: need.thenBy } : {}),
      measures: need.measures,
      ...(need.report ? { exactCount: true } : {}),
    };
  });
}

describe.skipIf(!process.env.KB1_RUN)('KB1: the totals of a pivot over 100,000 records', () => {
  let t: GuardTenant;
  let store: RecordStore;
  let owners: string[];
  let layout: { records: string; index: string };
  let storage: string;

  beforeAll(async () => {
    t = await guardTenant();
    owners = Array.from({ length: OWNERS }, () => newId());
    layout = await recordTablesOf(t.db);
    storage = await t.db.read(async (tx) => tx.storage.records);
    // 100,000 records in 10 statements, each one `insert … select` over a batch of ids made by
    // `newId()`, into the record table of the tenant's storage state. They are all owned by the
    // caller (`ACTOR`), so the read condition of the policy keeps every one of them.
    for (let start = 0; start < ROWS; start += BATCH) {
      const ids = Array.from({ length: BATCH }, () => newId());
      await asMigrator(
        t.tenantId,
        `insert into ${layout.records} (tenant_id, id, type_id, owner_id, data)
         select $1::uuid, r.id, $2::uuid, $3::uuid,
                jsonb_build_object(
                  $4::text, to_char(date '2026-01-01' + ((r.i + $8::int) * 7 % 360)::int, 'YYYY-MM-DD'),
                  $5::text, ($9::text[])[1 + (r.i + $8::int) % $10::int],
                  $6::text, jsonb_build_object('amount', 100 * (1 + (r.i + $8::int) % 997),
                                               'currency', 'EUR'))
           from unnest($7::uuid[]) with ordinality as r(id, i)`,
        [t.tenantId, TYPE.id, ACTOR.userId, DATE, OWNER, MONEY, ids, start, owners, OWNERS],
      );
    }
    await asMigrator(t.tenantId, `analyze ${layout.records}`);
    // The index of the date and the owner field: state rows, then filled to ready.
    await ensureRecordIndexFields(t.db, VIEW);
    const later = () => new Date(Date.now() + 61_000);
    for (let i = 0; i < 500; i++) {
      const r = await fillRecordIndex(
        t.db,
        VIEW,
        { remainingMs: () => 10_000, expired: () => false },
        { now: later },
      );
      if (r.done) break;
    }
    await asMigrator(t.tenantId, `analyze ${layout.index}`);
    // The live count `records.counts` would have written, the real one.
    const [{ n }] = await asMigrator<{ n: string }>(
      t.tenantId,
      `select count(*)::text as n from ${layout.records}
        where type_id = $1::uuid and deleted_at is null`,
      [TYPE.id],
    ).then((rows) => rows as [{ n: string }]);
    expect(Number(n)).toBe(ROWS);
    await setLiveCount(t, TYPE.id, ROWS);
    store = storeOf(t.db, VIEW, ownRecordsPolicy(VIEW));
  }, 900_000);

  afterAll(async () => {
    await dropTenant(t);
  }, 120_000);

  it('totals one pivot over 100,000 records in at most 1,000 ms at p95 of 10 runs', async () => {
    const queries = pivotQueries();
    // Rows by columns, by columns, by rows and the grand total: four calls.
    expect(queries).toHaveLength(4);
    expect(queries.map((q) => [q.groupBy?.field, q.thenBy?.field])).toEqual([
      [DATE, OWNER],
      [OWNER, undefined],
      [DATE, undefined],
      [undefined, undefined],
    ]);
    expect(queries[0]?.groupBy?.period).toBe('month');

    const pivot = async (): Promise<TotalsResult[]> => {
      const results: TotalsResult[] = [];
      for (const q of queries) results.push(await store.totals(q));
      return results;
    };

    // The state of the index, as the measurement saw it.
    const indexState = await asMigrator<{ field_id: string; ready: boolean }>(
      t.tenantId,
      `select field_id::text as field_id, ready from tenant.record_index_fields
        where type_id = $1::uuid`,
      [TYPE.id],
    );
    const stateOf = (id: string) => {
      const row = indexState.find((r) => r.field_id === id);
      return row ? (row.ready ? 'ready' : 'filling') : 'none';
    };

    for (let n = 0; n < KB1_WARMUPS; n++) await pivot();
    const runs: number[] = [];
    let last: TotalsResult[] = [];
    for (let n = 0; n < KB1_RUNS; n++) {
      const started = performance.now();
      last = await pivot();
      runs.push(Math.round(performance.now() - started));
    }
    expect(runs).toHaveLength(KB1_RUNS);

    // The pivot is what it says: the cells, the columns, the rows and the corner of 100,000 rows.
    const [cells, columns, rows, corner] = last as [
      TotalsResult,
      TotalsResult,
      TotalsResult,
      TotalsResult,
    ];
    expect(cells.truncated).toBe(false);
    expect(columns.groups).toHaveLength(OWNERS);
    expect(rows.groups).toHaveLength(MONTHS);
    expect(cells.groups).toHaveLength(MONTHS * OWNERS);
    expect(corner.groups).toHaveLength(1);
    const amount = (r: TotalsResult) =>
      r.groups.reduce((sum, g) => sum + ((g.values[0] as { amount: number }[])[0]?.amount ?? 0), 0);
    expect(amount(corner)).toBeGreaterThan(0);
    expect(amount(cells)).toBe(amount(corner));
    expect(amount(columns)).toBe(amount(corner));
    expect(amount(rows)).toBe(amount(corner));

    const value = p95(runs);
    const reading = {
      value,
      target: `<= ${KB1_TARGET_MS} ms`,
      pass: value <= KB1_TARGET_MS,
      runs,
      detail: [
        `storage layout ${storage} (record table ${layout.records})`,
        `${ROWS} records, ${OWNERS} owners, ${MONTHS} months, live count ${ROWS}`,
        `${queries.length} totals calls per run, ${KB1_WARMUPS} warm-ups`,
        `read condition ownerId = user.id (every record is the caller's)`,
        `date field indexed, index state ${stateOf(DATE)}`,
        `owner field indexed, index state ${stateOf(OWNER)}`,
      ].join('; '),
    };
    const dir = join(repoRoot, '.tmp', 'report-kpi');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'KB1.json'), `${JSON.stringify(reading, null, 2)}\n`);
    console.info(`KB1: p95 ${value} ms of ${runs.join(', ')} (target <= ${KB1_TARGET_MS} ms)`);
    expect(reading.pass, `KB1 p95 ${value} ms`).toBe(true);
  }, 600_000);
});
