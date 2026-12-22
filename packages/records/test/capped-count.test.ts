// T02BS15, capped counts (docs/contracts/records.md §6.7, docs/design/part-02.md 2.19): a `count`
// without `groupBy` reads at most 10,001 rows and answers 10,000 with `capped: true` beyond that;
// grouped counts, sums and averages stay exact; `exactCount` (server code) gives the exact number.
// The suite runs in the layout of the run (`RECORDS_TEST_LAYOUT=legacy` for the old one).
import { newId } from '@erp/db/id';
import { testRecordLayout } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TotalsQuery } from '../src/index.ts';
import { COUNT_CAP } from '../src/store/guard.ts';
import {
  ACTOR,
  dropTenant,
  expr,
  fieldId,
  type GuardTenant,
  guardTenant,
  guardType,
  insertRows,
  ownRecordsPolicy,
  recording,
  type Sent,
  storeOf,
  viewOf,
} from './guard/support.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

vi.stubEnv('SAMPLE_FORCE_INDEXED', '');
vi.stubEnv('RECORD_INDEX', '');

const type = guardType();
const view = viewOf(type);
const number = fieldId(type, 'number');
const choice = fieldId(type, 'choice');
const OWNER = newId();
const OTHER = newId();
const owner = { ...ACTOR, userId: OWNER };
const other = { ...ACTOR, userId: OTHER };

let t: GuardTenant;
beforeAll(async () => {
  t = await guardTenant();
  // OWNER holds COUNT_CAP records (numbers 0 to 9,999), OTHER one more (number 0): 10,001 in all.
  await insertRows(t, type, COUNT_CAP, { ownerId: OWNER, longChars: 32 });
  await insertRows(t, type, 1, { ownerId: OTHER, longChars: 32 });
}, 120_000);
afterAll(() => dropTenant(t));

const all = () => storeOf(t.db, view);
const count = { fn: 'count' } as const;
const q = (extra: Partial<TotalsQuery> = {}): TotalsQuery => ({
  typeId: type.id,
  measures: [count],
  ...extra,
});

describe(`capped count (${testRecordLayout()} layout)`, () => {
  it('answers 10,000 with capped when 10,001 rows match', async () => {
    expect(await all().totals(q())).toEqual({
      groups: [{ key: null, values: [COUNT_CAP] }],
      truncated: false,
      capped: true,
    });
  });

  it('answers 10,000 without capped when exactly 10,000 rows match', async () => {
    const own = storeOf(t.db, view, ownRecordsPolicy(view), owner);
    const result = await own.totals(q());
    expect(result).toEqual({ groups: [{ key: null, values: [COUNT_CAP] }], truncated: false });
    expect('capped' in result).toBe(false);
  });

  it('keeps sums and averages exact beside a capped count', async () => {
    const result = await all().totals(
      q({ measures: [count, { fn: 'sum', field: number }, { fn: 'avg', field: number }, count] }),
    );
    const sum = (COUNT_CAP * (COUNT_CAP - 1)) / 2;
    expect(result.capped).toBe(true);
    expect(result.groups).toEqual([
      { key: null, values: [COUNT_CAP, sum, sum / (COUNT_CAP + 1), COUNT_CAP] },
    ]);
  });

  it('keeps a sum alone exact and without capped', async () => {
    const result = await all().totals(q({ measures: [{ fn: 'sum', field: number }] }));
    expect(result).toEqual({
      groups: [{ key: null, values: [(COUNT_CAP * (COUNT_CAP - 1)) / 2] }],
      truncated: false,
    });
  });

  it('keeps a grouped count exact', async () => {
    const result = await all().totals(q({ groupBy: { field: choice } }));
    expect(result).toEqual({ groups: [{ key: null, values: [COUNT_CAP + 1] }], truncated: false });
    const byOwner = await all().totals(
      q({
        groupBy: { field: number },
        filter: expr({ op: 'lt', left: { field: number }, right: { value: 2 } }),
      }),
    );
    expect(byOwner.groups).toEqual([
      { key: 0, values: [2] },
      { key: 1, values: [1] },
    ]);
    expect('capped' in byOwner).toBe(false);
  });

  it('gives the exact number to server code that asks for it', async () => {
    const result = await all().totals(q({ exactCount: true }));
    expect(result).toEqual({ groups: [{ key: null, values: [COUNT_CAP + 1] }], truncated: false });
  });

  it('applies the filter before the cap', async () => {
    const small = await all().totals(
      q({ filter: expr({ op: 'lt', left: { field: number }, right: { value: 3 } }) }),
    );
    expect(small).toEqual({ groups: [{ key: null, values: [4] }], truncated: false });
    const wide = await all().totals(
      q({ filter: expr({ op: 'gte', left: { field: number }, right: { value: 0 } }) }),
    );
    expect(wide.capped).toBe(true);
    expect(wide.groups[0]?.values).toEqual([COUNT_CAP]);
  });

  it('applies the read condition before the cap', async () => {
    const theirs = storeOf(t.db, view, ownRecordsPolicy(view), other);
    expect(await theirs.totals(q())).toEqual({
      groups: [{ key: null, values: [1] }],
      truncated: false,
    });
  });

  it('reads at most 10,001 rows for the count', async () => {
    const sent: Sent[] = [];
    await storeOf(recording(t.db, sent), view).totals(q());
    const counts = sent.filter((s) => /limit 10001\b/.test(s.text));
    expect(counts).toHaveLength(1);
    expect(counts[0]?.text).toMatch(/select count\(\*\) as n from \(select 1 from /);
    sent.length = 0;
    await storeOf(recording(t.db, sent), view).totals(q({ exactCount: true }));
    expect(sent.some((s) => /limit 10001\b/.test(s.text))).toBe(false);
  });
});
