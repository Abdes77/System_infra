// T02BS14, KS3 (docs/design/part-02.md section 9): the guard's real timings. 20,000 records with
// a long text of 2,000 characters are written by plain SQL; a filter of 90 `contains` tests on
// that text scans them for far longer than 2 seconds. With the live count at 25,000 (as
// `records.counts` writes it) the list and the total are stopped with `QUERY_TOO_SLOW` within
// 2.5 s of the call, by the guard's own 2-second limit; below 25,000 the same list is not stopped
// by the guard (only the transaction's 5-second deadline ends it). At 50,000 the refusal comes
// within 100 ms. A slow test: collected only with `ERP_SLOW_TESTS=1` (vitest.config.ts); it runs
// in the layout of the run (`RECORDS_TEST_LAYOUT=legacy` for the old one).
import { TransactionTimeoutError } from '@erp/db';
import { testRecordLayout } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ensureRecordIndexFields,
  type ListQuery,
  QueryLimitError,
  type RecordStore,
} from '../../src/index.ts';
import {
  GUARD_REFUSE_FROM,
  GUARD_SLOW_FROM,
  GUARD_TIME_LIMIT_MS,
  resetGuardLimits,
} from '../../src/store/guard.ts';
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
  rejection,
  setLiveCount,
  shown,
  storeOf,
  viewOf,
} from './support.ts';

vi.stubEnv('SAMPLE_FORCE_INDEXED', '');
vi.stubEnv('RECORD_INDEX', '');

const RECORDS = 20_000;
/** KS3: the stop ends within 2.5 s of the call; the refusal answers within 100 ms. */
const STOP_WITHIN_MS = 2_500;
const REFUSE_WITHIN_MS = 100;

/** `date` is flagged and its index is not ready. */
const TYPE = guardType(['date']);
const VIEW = viewOf(TYPE);
const f = (key: string) => fieldId(TYPE, key);

let t: GuardTenant;
let store: RecordStore;

const slowList: ListQuery = {
  typeId: TYPE.id,
  // Every row runs the costly filter; `number`, the sort key, is the field an index would help.
  filter: expr(costly(f('long_text'))),
  sort: [{ field: f('number'), dir: 'asc' }],
};

async function timed(run: () => Promise<unknown>): Promise<{ error: unknown; ms: number }> {
  const started = performance.now();
  const error = await rejection(run);
  return { error, ms: performance.now() - started };
}

beforeAll(async () => {
  resetGuardLimits();
  t = await guardTenant();
  await insertRows(t, TYPE, RECORDS, { longChars: 2_000 });
  await ensureRecordIndexFields(t.db, VIEW);
  store = storeOf(t.db, VIEW);
  // Warm: the pool holds its connection and the table is read once.
  await store.list({ typeId: TYPE.id, limit: 1 });
}, 240_000);

afterAll(async () => {
  resetGuardLimits();
  await dropTenant(t);
}, 60_000);

describe(`the guard's timings, KS3 (${testRecordLayout()} layout)`, () => {
  it('below 25,000 the costly list is not stopped by the guard: it scans past 2 seconds', async () => {
    await setLiveCount(t, TYPE.id, GUARD_SLOW_FROM - 1);
    const started = performance.now();
    let outcome: unknown = 'finished';
    try {
      await store.list(slowList);
    } catch (error) {
      outcome = error;
    }
    const ms = performance.now() - started;
    // It finishes, or only the transaction's own deadline ends it; never the guard.
    if (outcome !== 'finished') expect(outcome).toBeInstanceOf(TransactionTimeoutError);
    expect(ms).toBeGreaterThan(GUARD_TIME_LIMIT_MS + 1_000);
  }, 30_000);

  it('at 25,000 the list is stopped with QUERY_TOO_SLOW within 2.5 s of the call', async () => {
    await setLiveCount(t, TYPE.id, GUARD_SLOW_FROM);
    const { error, ms } = await timed(() => store.list(slowList));
    expect(error).toBeInstanceOf(QueryLimitError);
    expect(shown(error)).toMatchObject({
      code: 'QUERY_TOO_SLOW',
      typeId: TYPE.id,
      field: f('number'),
    });
    expect(ms).toBeGreaterThanOrEqual(GUARD_TIME_LIMIT_MS - 50);
    expect(ms).toBeLessThan(STOP_WITHIN_MS);
  }, 30_000);

  it('at 25,000 the total is stopped with QUERY_TOO_SLOW within 2.5 s of the call', async () => {
    await setLiveCount(t, TYPE.id, GUARD_SLOW_FROM);
    const { error, ms } = await timed(() =>
      store.totals({ typeId: TYPE.id, filter: slowList.filter, measures: [{ fn: 'count' }] }),
    );
    expect(error).toBeInstanceOf(QueryLimitError);
    expect(shown(error)).toMatchObject({ code: 'QUERY_TOO_SLOW', typeId: TYPE.id });
    expect((error as QueryLimitError).field).toBeUndefined();
    expect(ms).toBeGreaterThanOrEqual(GUARD_TIME_LIMIT_MS - 50);
    expect(ms).toBeLessThan(STOP_WITHIN_MS);
  }, 30_000);

  it('at 50,000 the refusal comes within 100 ms, for a field not indexed and one filling', async () => {
    await setLiveCount(t, TYPE.id, GUARD_REFUSE_FROM);
    const cases: [ListQuery, string, string][] = [
      [slowList, 'FILTER_NOT_INDEXED', f('number')],
      [{ typeId: TYPE.id, filter: expr(eq(f('text'), 'row 7')) }, 'FILTER_NOT_INDEXED', f('text')],
      [
        { typeId: TYPE.id, filter: expr(eq(f('date'), '2031-01-01')) },
        'FILTER_INDEX_FILLING',
        f('date'),
      ],
    ];
    for (const [q, code, field] of cases) {
      for (let i = 0; i < 5; i++) {
        const { error, ms } = await timed(() => store.list(q));
        expect(shown(error)).toMatchObject({ code, typeId: TYPE.id, field });
        expect(ms, `${code}, call ${i + 1}`).toBeLessThan(REFUSE_WITHIN_MS);
      }
    }
  }, 30_000);

  it('a statement after the stop runs with the normal limit: the next list of the store answers', async () => {
    await setLiveCount(t, TYPE.id, GUARD_SLOW_FROM);
    await rejection(() => store.list(slowList));
    const page = await store.list({ typeId: TYPE.id, filter: expr(eq(f('text'), 'row 7')) });
    expect(page.rows.map((r) => r.values[f('text')])).toEqual(['row 7']);
    expect(page.notice).toEqual({ code: 'INDEX_SUGGESTED', fields: [f('text')] });
  }, 30_000);
});
