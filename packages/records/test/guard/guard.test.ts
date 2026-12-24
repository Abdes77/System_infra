// T02BS14, the guard on large lists and totals (docs/contracts/records.md §6.13, docs/design/
// part-02.md 2.17). The live count comes from `tenant.record_counts`, written here as the job
// `records.counts` would, so the thresholds are the real ones (25,000 and 50,000) on a few rows;
// only the stop uses a lowered time limit (`setGuardLimits`), so these cases run fast. The real
// 2-second stop and the 100 ms refusal are `timing.slow.test.ts` (ERP_SLOW_TESTS=1). The suite
// runs in the layout of the run (`RECORDS_TEST_LAYOUT=legacy` for the old one).
import { type TenantDb, type TenantReadTx, TransactionTimeoutError } from '@erp/db';
import { newId } from '@erp/db/id';
import { testRecordLayout } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ensureRecordIndexFields,
  fillRecordIndex,
  type ListQuery,
  QueryLimitError,
  type RecordStore,
  type TotalsQuery,
} from '../../src/index.ts';
import {
  COUNT_CAP,
  GUARD_REFUSE_FROM,
  GUARD_SLOW_FROM,
  GUARD_TIME_LIMIT_MS,
  guardLimits,
  resetGuardLimits,
  runGuarded,
  setGuardLimits,
} from '../../src/store/guard.ts';
import {
  indexPlanCounts,
  resetIndexPlanCounts,
  resetIndexPlanLimits,
  setIndexPlanLimits,
} from '../../src/store/index-plan.ts';
import {
  costly,
  dropTenant,
  eq,
  expr,
  fieldId,
  type GuardTenant,
  guardTenant,
  guardType,
  insertRows,
  ownRecordsPolicy,
  recording,
  rejection,
  type Sent,
  setLiveCount,
  shown,
  storeOf,
  viewOf,
} from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

// The index must be free to answer, and the sample fields flagged only where a case says so.
vi.stubEnv('SAMPLE_FORCE_INDEXED', '');
vi.stubEnv('RECORD_INDEX', '');

const ROWS = 60;
/** `number` is flagged and filled (ready); `date` is flagged with its index still filling. */
const TYPE = guardType(['number', 'date']);
/** The same type before `date` was flagged: the view the fill of `number` ran on. */
const FILLED = guardType(['number'], TYPE.id);
const VIEW = viewOf(TYPE);
const f = (key: string) => fieldId(TYPE, key);

let t: GuardTenant;

/** A store of the view that records every statement it sends in `sent`. */
function watched(sent: Sent[], policy = undefined as Parameters<typeof storeOf>[2]): RecordStore {
  return storeOf(recording(t.db, sent), VIEW, policy);
}
const texts = (sent: Sent[]) => sent.map((s) => s.text).join('\n');
const guardedIn = (sent: Sent[]) => /savepoint erp_guard/.test(texts(sent));

const textEq: ListQuery = { typeId: TYPE.id, filter: expr(eq(f('text'), 'row 7')) };
const dateEq: ListQuery = { typeId: TYPE.id, filter: expr(eq(f('date'), '2031-01-01')) };
const numberEq: ListQuery = { typeId: TYPE.id, filter: expr(eq(f('number'), 7)) };
const groupedTotals: TotalsQuery = {
  typeId: TYPE.id,
  filter: expr(eq(f('text'), 'row 7')),
  groupBy: { field: f('text') },
  measures: [{ fn: 'count' }],
};

beforeAll(async () => {
  resetGuardLimits();
  resetIndexPlanLimits();
  t = await guardTenant();
  await insertRows(t, TYPE, ROWS, { longChars: 4_000 });
  // `number` gets its state row and is filled to ready; `date` only gets its state row.
  const filledView = viewOf(FILLED);
  await ensureRecordIndexFields(t.db, filledView);
  const later = () => new Date(Date.now() + 61_000);
  for (let i = 0; i < 20; i++) {
    const r = await fillRecordIndex(
      t.db,
      filledView,
      { remainingMs: () => 10_000, expired: () => false },
      { now: later },
    );
    if (r.done) break;
  }
  await ensureRecordIndexFields(t.db, VIEW);
}, 60_000);

afterAll(async () => {
  resetGuardLimits();
  resetIndexPlanLimits();
  await dropTenant(t);
});

afterEach(() => {
  resetGuardLimits();
  resetIndexPlanLimits();
});

describe(`the guard (${testRecordLayout()} layout)`, () => {
  it('has the numbers of the design', () => {
    expect([GUARD_SLOW_FROM, GUARD_REFUSE_FROM, GUARD_TIME_LIMIT_MS, COUNT_CAP]).toEqual([
      25_000, 50_000, 2_000, 10_000,
    ]);
    expect(guardLimits()).toEqual({ slowFrom: 25_000, refuseFrom: 50_000, timeLimitMs: 2_000 });
    expect(() => setGuardLimits({ slowFrom: 0 })).toThrow();
    expect(() => setGuardLimits({ slowFrom: 10, refuseFrom: 5 })).toThrow();
  });

  it('below 25,000 nothing changes: no limit, no notice, the same rows and statements as without a count', async () => {
    await setLiveCount(t, TYPE.id, null);
    const none: Sent[] = [];
    const without = await watched(none).list(textEq);
    const withoutTotals = await watched(none).totals(groupedTotals);
    expect(without.rows.map((r) => r.values[f('text')])).toEqual(['row 7']);
    expect(without.notice).toBeUndefined();
    expect(withoutTotals.groups).toEqual([{ key: 'row 7', values: [1] }]);

    await setLiveCount(t, TYPE.id, GUARD_SLOW_FROM - 1);
    const below: Sent[] = [];
    const store = watched(below);
    expect(await store.list(textEq)).toEqual(without);
    expect(await store.totals(groupedTotals)).toEqual(withoutTotals);
    // The count is read once per query; no savepoint and no time limit is set.
    expect(texts(below)).toBe(texts(none));
    expect(below.filter((s) => s.text.includes('record_counts'))).toHaveLength(2);
    expect(guardedIn(below)).toBe(false);
    expect(texts(below)).not.toMatch(/statement_timeout/);
  });

  it('reads no count for a list on id, ownerId and createdAt only, nor for a plain total', async () => {
    await setLiveCount(t, TYPE.id, GUARD_REFUSE_FROM * 4);
    const sent: Sent[] = [];
    const store = watched(sent);
    const page = await store.list({
      typeId: TYPE.id,
      filter: expr({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } }),
      sort: [
        { field: 'createdAt', dir: 'desc' },
        { field: 'id', dir: 'asc' },
      ],
    });
    expect(page.notice).toBeUndefined();
    const all = await store.list({ typeId: TYPE.id, limit: 5 });
    expect(all.rows).toHaveLength(5);
    const total = await store.totals({ typeId: TYPE.id, measures: [{ fn: 'count' }] });
    expect(total.groups[0]?.values[0]).toBe(ROWS);
    expect(texts(sent)).not.toMatch(/record_counts|savepoint|statement_timeout/);
  });

  it('at 25,000 a guarded list that finishes carries the notice naming the field to index', async () => {
    await setLiveCount(t, TYPE.id, GUARD_SLOW_FROM);
    const sent: Sent[] = [];
    const page = await watched(sent).list(textEq);
    expect(page.rows.map((r) => r.values[f('text')])).toEqual(['row 7']);
    expect(page.notice).toEqual({ code: 'INDEX_SUGGESTED', fields: [f('text')] });
    expect(guardedIn(sent)).toBe(true);
    // The notice names fields, and the result carries no count.
    expect(Object.keys(page).sort()).toEqual(['nextCursor', 'notice', 'rows']);

    // Guarded without a field an index would help: no notice (a sort by updatedAt, long text).
    const bare: Sent[] = [];
    const updated = await watched(bare).list({
      typeId: TYPE.id,
      sort: [{ field: 'updatedAt', dir: 'desc' }],
      limit: 3,
    });
    expect(updated.rows).toHaveLength(3);
    expect(updated.notice).toBeUndefined();
    expect(guardedIn(bare)).toBe(true);
    const long = await watched([]).list({
      typeId: TYPE.id,
      filter: expr({ op: 'contains', left: { field: f('long_text') }, right: { value: 'qq' } }),
    });
    expect(long.notice).toBeUndefined();

    // A total with a filter or a grouping is guarded too and keeps its result.
    const totals: Sent[] = [];
    const grouped = await watched(totals).totals(groupedTotals);
    expect(grouped.groups).toEqual([{ key: 'row 7', values: [1] }]);
    expect(guardedIn(totals)).toBe(true);
  });

  it('at 25,000 a guarded list or total past the time limit is stopped with QUERY_TOO_SLOW', async () => {
    await setLiveCount(t, TYPE.id, GUARD_SLOW_FROM);
    setGuardLimits({ timeLimitMs: 1 });
    // Every row runs the costly filter; `date_time`, the sort key, is the field an index would help.
    const slow = expr(costly(f('long_text')));
    const stopped = await rejection(() =>
      storeOf(t.db, VIEW).list({
        typeId: TYPE.id,
        filter: slow,
        sort: [{ field: f('date_time'), dir: 'asc' }],
      }),
    );
    expect(stopped).toBeInstanceOf(QueryLimitError);
    expect(shown(stopped)).toMatchObject({
      code: 'QUERY_TOO_SLOW',
      typeId: TYPE.id,
      field: f('date_time'),
    });
    // No index helps a costly filter on long text alone: no field.
    const bare = await rejection(() =>
      storeOf(t.db, VIEW).list({ typeId: TYPE.id, filter: expr(costly(f('long_text'))) }),
    );
    expect(shown(bare)).toMatchObject({ code: 'QUERY_TOO_SLOW', typeId: TYPE.id });
    expect((bare as QueryLimitError).field).toBeUndefined();
    expect('field' in (bare as object)).toBe(false);
    // A total is stopped the same way and names no field.
    const total = await rejection(() =>
      storeOf(t.db, VIEW).totals({ typeId: TYPE.id, filter: slow, measures: [{ fn: 'count' }] }),
    );
    expect(total).toBeInstanceOf(QueryLimitError);
    expect(shown(total)).toMatchObject({ code: 'QUERY_TOO_SLOW', typeId: TYPE.id });
    expect((total as QueryLimitError).field).toBeUndefined();
  });

  it('at 50,000 refuses a scan an index would help, naming the field: not indexed, or filling', async () => {
    await setLiveCount(t, TYPE.id, GUARD_REFUSE_FROM);
    const sent: Sent[] = [];
    const notIndexed = await rejection(() => watched(sent).list(textEq));
    expect(notIndexed).toBeInstanceOf(QueryLimitError);
    expect(shown(notIndexed)).toMatchObject({
      code: 'FILTER_NOT_INDEXED',
      typeId: TYPE.id,
      field: f('text'),
    });
    // Refused before the page statement ran: no savepoint, no time limit.
    expect(guardedIn(sent)).toBe(false);

    const filling = await rejection(() => storeOf(t.db, VIEW).list(dateEq));
    expect(shown(filling)).toMatchObject({
      code: 'FILTER_INDEX_FILLING',
      typeId: TYPE.id,
      field: f('date'),
    });
    // With a field to flag and a field filling, the refusal names the one filling.
    const both = await rejection(() =>
      storeOf(t.db, VIEW).list({
        typeId: TYPE.id,
        filter: expr({ op: 'and', args: [eq(f('text'), 'row 7'), eq(f('date'), '2031-01-01')] }),
      }),
    );
    expect(shown(both)).toMatchObject({ code: 'FILTER_INDEX_FILLING', field: f('date') });
    // Far above 50,000 the refusal is the same.
    await setLiveCount(t, TYPE.id, 9_000_000);
    expect(shown(await rejection(() => storeOf(t.db, VIEW).list(textEq)))).toEqual(
      shown(notIndexed),
    );
  });

  it('at 50,000 refuses neither a list served by a ready index, nor one without a suggestion, nor a total', async () => {
    await setLiveCount(t, TYPE.id, GUARD_REFUSE_FROM);
    const store = storeOf(t.db, VIEW);
    resetIndexPlanCounts();
    const looked = await store.list(numberEq);
    expect(looked.rows.map((r) => r.values[f('number')])).toEqual([7]);
    expect(looked.notice).toBeUndefined();
    const walked = await store.list({
      typeId: TYPE.id,
      sort: [{ field: f('number'), dir: 'desc' }],
      limit: 3,
    });
    expect(walked.rows.map((r) => r.values[f('number')])).toEqual([59, 58, 57]);
    expect(indexPlanCounts()).toMatchObject({ lookup: 1, walk1: 1, scan: 0 });

    const updated = await store.list({
      typeId: TYPE.id,
      sort: [{ field: 'updatedAt', dir: 'asc' }],
    });
    expect(updated.rows).toHaveLength(50);
    expect(updated.notice).toBeUndefined();

    expect((await store.totals(groupedTotals)).groups).toEqual([{ key: 'row 7', values: [1] }]);
    const byDate = await store.totals({
      typeId: TYPE.id,
      filter: expr(eq(f('date'), '2031-01-01')),
      measures: [{ fn: 'count' }],
    });
    expect(byDate.groups).toEqual([{ key: null, values: [0] }]);
  });

  it('guards the scan a lookup fell back to, without refusing it', async () => {
    await setLiveCount(t, TYPE.id, GUARD_REFUSE_FROM);
    setIndexPlanLimits({ lookupMax: 1 });
    const sent: Sent[] = [];
    resetIndexPlanCounts();
    const page = await watched(sent).list({
      typeId: TYPE.id,
      filter: expr({ op: 'in', left: { field: f('number') }, right: [{ value: 7 }, { value: 8 }] }),
    });
    expect(page.rows.map((r) => r.values[f('number')]).sort()).toEqual([7, 8]);
    expect(indexPlanCounts()).toMatchObject({ lookup: 0, scan: 1 });
    expect(guardedIn(sent)).toBe(true);
    // The field's index is ready: nothing to suggest.
    expect(page.notice).toBeUndefined();

    setGuardLimits({ timeLimitMs: 1 });
    const stopped = await rejection(() =>
      storeOf(t.db, VIEW).list({
        typeId: TYPE.id,
        filter: expr({
          op: 'and',
          args: [
            costly(f('long_text')),
            // Every record passes this part, so every record runs the costly one.
            {
              op: 'in',
              left: { field: f('number') },
              right: Array.from({ length: ROWS }, (_, i) => ({ value: i })),
            },
          ],
        }),
      }),
    );
    expect(shown(stopped)).toMatchObject({ code: 'QUERY_TOO_SLOW', typeId: TYPE.id });
    expect((stopped as QueryLimitError).field).toBeUndefined();
  });

  it('refuses the same for a caller who may read every record and one who may read none', async () => {
    await setLiveCount(t, TYPE.id, GUARD_REFUSE_FROM);
    const all = storeOf(t.db, VIEW);
    // The records have no owner: this caller may read none of them.
    const none = storeOf(t.db, VIEW, ownRecordsPolicy(VIEW), {
      userId: newId(),
      staffId: null,
      requestId: 'test.guard.none',
    });
    expect((await none.list({ typeId: TYPE.id })).rows).toEqual([]);
    expect((await all.list({ typeId: TYPE.id, limit: 1 })).rows).toHaveLength(1);
    for (const q of [textEq, dateEq]) {
      const a = shown(await rejection(() => all.list(q)));
      const b = shown(await rejection(() => none.list(q)));
      expect(b).toEqual(a);
      // A field, never a count.
      expect(JSON.stringify(a)).not.toMatch(/50[,.]?000|\b6\d\b/);
    }
    setGuardLimits({ timeLimitMs: 1 });
    const slow: ListQuery = { typeId: TYPE.id, filter: expr(costly(f('long_text'))) };
    expect(shown(await rejection(() => none.list(slow)))).toEqual(
      shown(await rejection(() => all.list(slow))),
    );
  });

  it('with RECORD_INDEX=off stops a guarded list but neither refuses nor suggests', async () => {
    await setLiveCount(t, TYPE.id, GUARD_REFUSE_FROM);
    vi.stubEnv('RECORD_INDEX', 'off');
    try {
      const page = await storeOf(t.db, VIEW).list(textEq);
      expect(page.rows).toHaveLength(1);
      expect(page.notice).toBeUndefined();
    } finally {
      vi.stubEnv('RECORD_INDEX', '');
    }
  });
});

describe('runGuarded: the limit is for the guarded statement alone', () => {
  const setting = async (db: TenantDb) => {
    const [row] = await db.read((tx) =>
      tx.query<{ s: string }>(`select current_setting('statement_timeout') as s`),
    );
    return row?.s;
  };
  const current = async (tx: TenantReadTx) => {
    const [row] = (await tx.query(`select current_setting('statement_timeout') as s`)) as {
      s: string;
    }[];
    return row?.s;
  };

  it('sets the limit for the statement and gives the transaction its value back after it', async () => {
    const normal = await setting(t.db);
    expect(normal).not.toBe('2s');
    const seen = await t.db.read(async (tx) => {
      const during = await runGuarded(
        tx,
        () => current(tx),
        () => new Error('stopped'),
      );
      const after = await current(tx);
      // Longer than a lowered guard limit would allow: the next statement has the normal one.
      setGuardLimits({ timeLimitMs: 50 });
      await runGuarded(
        tx,
        () => tx.query(`select 1`),
        () => new Error('stopped'),
      );
      const started = performance.now();
      await tx.query(`select pg_sleep(0.2)`);
      return { during, after, ms: performance.now() - started };
    });
    expect(seen.during).toBe('2s');
    expect(seen.after).toBe(normal);
    expect(seen.ms).toBeGreaterThanOrEqual(190);
  });

  // A failed statement fails its transaction in the driver (postgres.js remembers the error and
  // rejects the transaction with it even when the caller caught it), so after a stop the store
  // throws its `QueryLimitError` out of the transaction. The savepoint still puts the transaction
  // back, with its own limit, before any other statement runs.
  it('after a stopped statement the next one in the transaction runs with the normal limit', async () => {
    const normal = await setting(t.db);
    setGuardLimits({ timeLimitMs: 50 });
    const seen: { stopped?: unknown; after?: string; ms?: number } = {};
    const failure = await rejection(() =>
      t.db.read(async (tx) => {
        seen.stopped = await rejection(() =>
          runGuarded(
            tx,
            () => tx.query(`select pg_sleep(0.5)`),
            () => new Error('stopped by the guard'),
          ),
        );
        seen.after = await current(tx);
        // Longer than the guard's 50 ms: it would be cancelled if the limit had leaked.
        const started = performance.now();
        await tx.query(`select pg_sleep(0.2)`);
        seen.ms = performance.now() - started;
      }),
    );
    expect((seen.stopped as Error).message).toBe('stopped by the guard');
    expect(seen.after).toBe(normal);
    expect(seen.ms).toBeGreaterThanOrEqual(190);
    // The transaction itself ends with the cancel, as every failed statement ends it.
    expect((failure as { code?: string }).code).toBe('57014');
    // The store's own transactions end with the guard's error instead.
    expect(await setting(t.db)).toBe(normal);
  });

  it('keeps a lower limit of the transaction, whose cancel stays its own error', async () => {
    const seen: { failure?: unknown; after?: string } = {};
    await rejection(() =>
      t.db.read(async (tx) => {
        await tx.query(`select set_config('statement_timeout', '30ms', true)`);
        seen.failure = await rejection(() =>
          runGuarded(
            tx,
            () => tx.query(`select pg_sleep(0.3)`),
            () => new Error('stopped by the guard'),
          ),
        );
        seen.after = await current(tx);
      }),
    );
    expect((seen.failure as { code?: string }).code).toBe('57014');
    expect(seen.failure).not.toBeInstanceOf(TransactionTimeoutError);
    expect(seen.after).toBe('30ms');
  });

  it('passes any other failure on, and the next statement still runs', async () => {
    const seen: { failure?: unknown; n?: number } = {};
    await rejection(() =>
      t.db.read(async (tx) => {
        seen.failure = await rejection(() =>
          runGuarded(
            tx,
            () => tx.query(`select 1 / 0`),
            () => new Error('stopped by the guard'),
          ),
        );
        const [row] = await tx.query<{ n: number }>(`select 2 as n`);
        seen.n = row?.n;
      }),
    );
    expect((seen.failure as { code?: string }).code).toBe('22012');
    expect(seen.n).toBe(2);
  });
});
