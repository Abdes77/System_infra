// T10BS01: two-level totals, `thenBy` on `store.totals` (docs/contracts/records.md §6.7, design
// part 10, 2.22). `thenBy` has the rules of `groupBy` and needs it; each group then has `key2`;
// groups are pairs ordered by `key`, then `key2`, each as §6.3 orders its field with null last;
// `TOTALS_GROUPS_MAX` counts pairs; the policy and the guard apply as for `groupBy`.
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  type AccessRule,
  createRecordStore,
  type ExprNode,
  QueryLimitError,
  type RecordStore,
  type RecordTypeDef,
  TOTALS_GROUPS_MAX,
  type TotalsQuery,
  type TypePolicy,
} from '../src/index.ts';
import { resetGuardLimits, setGuardLimits, totalsNeedsGuard } from '../src/store/guard.ts';
import { systemPolicy } from '../src/system.ts';
import { insertRawRecord, sampleSchema } from '../src/testing.ts';
import {
  costly,
  dropTenant,
  expr,
  fieldId,
  type GuardTenant,
  guardTenant,
  guardType,
  insertRows,
  recording,
  rejection,
  type Sent,
  setLiveCount,
  shown,
  storeOf,
  viewOf,
} from './guard/support.ts';

const STORAGES = ['json', 'table'] as const;
const USER = newId();
const OTHER = newId();
const actor = { userId: USER, staffId: null, requestId: 'test.totals-then-by' };
const ALLOW: AccessRule = { allow: true };

function sampleType(storage: (typeof STORAGES)[number]): RecordTypeDef {
  const type = sampleSchema().types.find((t) => t.storage === storage);
  if (!type) throw new Error(`no ${storage} sample type`);
  return type;
}
const idOf = (type: RecordTypeDef, key: string): string => {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
const byId = (type: RecordTypeDef, values: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [idOf(type, k), v])) as never;

const eur = (amount: number) => ({ currency: 'EUR', amount });
const usd = (amount: number) => ({ currency: 'USD', amount });

/** The issues of the `ValidationError` `run` rejects with; anything else as it is. */
async function issuesOf(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (e) {
    return e instanceof ValidationError ? e.issues : e;
  }
  return 'no error was thrown';
}

// Eight rows; the owner of the last is another user (for the read condition).
const ROWS: Record<string, unknown>[] = [
  {
    choice: 'todo',
    text: 'cherry',
    number: 10,
    date: '2026-01-15',
    date_time: '2026-01-05T10:00:00.000Z',
    money: eur(100),
  },
  {
    choice: 'todo',
    text: 'Banana',
    number: 2,
    date: '2026-02-01',
    // A Sunday in UTC: its week starts on Monday 29 December 2025.
    date_time: '2026-01-04T23:00:00.000Z',
    money: usd(5),
  },
  { choice: 'todo', text: 'apple', number: 2, date: '2026-01-31', money: eur(7) },
  { choice: 'todo', number: -1, money: eur(3) },
  {
    choice: 'done',
    text: 'apple',
    number: 10,
    date: '2026-01-02',
    date_time: '2026-01-06T00:00:00.000Z',
    money: usd(1),
  },
  { text: 'Banana', date: '2026-02-28', date_time: '2026-01-11T12:00:00.000Z', money: eur(2) },
  { choice: 'doing', text: 'cherry', number: 2, money: eur(4) },
  {
    choice: 'todo',
    text: 'apple',
    number: 2,
    date: '2026-01-20',
    date_time: '2026-01-07T00:00:00.000Z',
    money: usd(6),
  },
];

describe.each(STORAGES)('two-level totals on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  let store: RecordStore;
  const type = sampleType(storage);
  const other = sampleType(storage === 'json' ? 'table' : 'json');
  const f = (key: string) => idOf(type, key);
  const count = [{ fn: 'count' }] as TotalsQuery['measures'];
  const q = (over: Partial<TotalsQuery>): TotalsQuery => ({
    typeId: type.id,
    measures: count,
    ...over,
  });
  const rule = (over: Partial<TypePolicy> = {}): TypePolicy => ({
    read: ALLOW,
    create: ALLOW,
    update: ALLOW,
    delete: ALLOW,
    hidden: [],
    readonly: [],
    ...over,
  });
  const as = (policy: AccessPolicy): RecordStore =>
    createRecordStore({ db, schema: sampleSchema(), policy, actor });

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    for (const [i, values] of ROWS.entries()) {
      await insertRawRecord(db, type.id, byId(type, values), {
        ownerId: i === ROWS.length - 1 ? OTHER : USER,
      });
    }
    // A deleted row is in no total.
    await insertRawRecord(db, type.id, byId(type, { choice: 'todo', text: 'apple' }), {
      deletedAt: new Date().toISOString(),
    });
    store = createRecordStore({ db, schema: sampleSchema(), policy: systemPolicy(), actor });
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  describe('refusals', () => {
    it('thenBy without groupBy is needs_groupBy, checked before its field', async () => {
      const needs = [{ path: 'thenBy', code: 'needs_groupBy' }];
      expect(await issuesOf(() => store.totals(q({ thenBy: { field: f('text') } })))).toEqual(
        needs,
      );
      expect(await issuesOf(() => store.totals(q({ thenBy: { field: 'nope' } })))).toEqual(needs);
      expect(await issuesOf(() => store.totals(q({ thenBy: { field: f('long_text') } })))).toEqual(
        needs,
      );
    });

    it('an unknown field, a field of another type, a short key or no field is unknown_field', async () => {
      const unknown = [{ path: 'thenBy', code: 'unknown_field' }];
      const by = { groupBy: { field: f('choice') } };
      for (const thenBy of [
        { field: newId() },
        { field: idOf(other, 'text') },
        { field: 'text' },
        {},
        null,
      ]) {
        expect(
          await issuesOf(() => store.totals(q({ ...by, thenBy: thenBy as TotalsQuery['thenBy'] }))),
        ).toEqual(unknown);
      }
    });

    it('a field that is not groupable, or a period on another type, is not_groupable', async () => {
      const notGroupable = [{ path: 'thenBy', code: 'not_groupable' }];
      const by = { groupBy: { field: f('choice') } };
      for (const thenBy of [
        { field: f('long_text') },
        { field: f('money') },
        { field: f('multi_choice') },
        { field: f('date_time') },
        { field: 'id' },
        { field: f('text'), period: 'month' },
        { field: f('date'), period: 'decade' },
      ]) {
        expect(
          await issuesOf(() => store.totals(q({ ...by, thenBy: thenBy as TotalsQuery['thenBy'] }))),
        ).toEqual(notGroupable);
      }
    });

    it('a hidden thenBy field is unknown_field, exactly as an unknown one', async () => {
      const hidden = as({ types: { [type.id]: rule({ hidden: [f('text')] }) } });
      const by = { groupBy: { field: f('choice') } };
      const refused = await issuesOf(() =>
        hidden.totals(q({ ...by, thenBy: { field: f('text') } })),
      );
      expect(refused).toEqual([{ path: 'thenBy', code: 'unknown_field' }]);
      expect(refused).toEqual(
        await issuesOf(() => hidden.totals(q({ ...by, thenBy: { field: newId() } }))),
      );
      // The same field is still a valid groupBy for a caller who sees it.
      expect((await store.totals(q({ ...by, thenBy: { field: f('text') } }))).groups.length).toBe(
        7,
      );
    });
  });

  it('groups by choice then text: pairs in order, null last on both levels, every measure', async () => {
    const measures = [
      { fn: 'count' },
      { fn: 'sum', field: f('money') },
      { fn: 'avg', field: f('number') },
      { fn: 'sum', field: f('number') },
    ] as TotalsQuery['measures'];
    expect(
      await store.totals(
        q({ groupBy: { field: f('choice') }, thenBy: { field: f('text') }, measures }),
      ),
    ).toEqual({
      groups: [
        // Text in `und-x-icu` order: apple, Banana, cherry (byte order would put Banana first).
        { key: 'todo', key2: 'apple', values: [2, [eur(7), usd(6)], 2, 4] },
        { key: 'todo', key2: 'Banana', values: [1, [usd(5)], 2, 2] },
        { key: 'todo', key2: 'cherry', values: [1, [eur(100)], 10, 10] },
        { key: 'todo', key2: null, values: [1, [eur(3)], -1, -1] },
        { key: 'doing', key2: 'cherry', values: [1, [eur(4)], 2, 2] },
        { key: 'done', key2: 'apple', values: [1, [usd(1)], 10, 10] },
        // No number: the average is null and the sum 0.
        { key: null, key2: 'Banana', values: [1, [eur(2)], null, 0] },
      ],
      truncated: false,
    });
  });

  it('groups by text then choice: the choice level in option order, null last', async () => {
    const r = await store.totals(
      q({ groupBy: { field: f('text') }, thenBy: { field: f('choice') } }),
    );
    expect(r.groups).toEqual([
      { key: 'apple', key2: 'todo', values: [2] },
      { key: 'apple', key2: 'done', values: [1] },
      { key: 'Banana', key2: 'todo', values: [1] },
      { key: 'Banana', key2: null, values: [1] },
      { key: 'cherry', key2: 'todo', values: [1] },
      { key: 'cherry', key2: 'doing', values: [1] },
      { key: null, key2: 'todo', values: [1] },
    ]);
  });

  it('groups by number then a date by month, and a date by month then number', async () => {
    const byNumber = await store.totals(
      q({ groupBy: { field: f('number') }, thenBy: { field: f('date'), period: 'month' } }),
    );
    expect(byNumber.groups).toEqual([
      { key: -1, key2: null, values: [1] },
      { key: 2, key2: '2026-01-01', values: [2] },
      { key: 2, key2: '2026-02-01', values: [1] },
      { key: 2, key2: null, values: [1] },
      // Numeric order: 10 after 2.
      { key: 10, key2: '2026-01-01', values: [2] },
      { key: null, key2: '2026-02-01', values: [1] },
    ]);
    const byMonth = await store.totals(
      q({ groupBy: { field: f('date'), period: 'month' }, thenBy: { field: f('number') } }),
    );
    expect(byMonth.groups).toEqual([
      { key: '2026-01-01', key2: 2, values: [2] },
      { key: '2026-01-01', key2: 10, values: [2] },
      { key: '2026-02-01', key2: 2, values: [1] },
      { key: '2026-02-01', key2: null, values: [1] },
      { key: null, key2: -1, values: [1] },
      { key: null, key2: 2, values: [1] },
    ]);
  });

  it('groups by a date-time by week (UTC, Monday) then choice, and choice then the week', async () => {
    const byWeek = await store.totals(
      q({ groupBy: { field: f('date_time'), period: 'week' }, thenBy: { field: f('choice') } }),
    );
    expect(byWeek.groups).toEqual([
      { key: '2025-12-29', key2: 'todo', values: [1] },
      { key: '2026-01-05', key2: 'todo', values: [2] },
      { key: '2026-01-05', key2: 'done', values: [1] },
      { key: '2026-01-05', key2: null, values: [1] },
      { key: null, key2: 'todo', values: [2] },
      { key: null, key2: 'doing', values: [1] },
    ]);
    const byChoice = await store.totals(
      q({ groupBy: { field: f('choice') }, thenBy: { field: f('date_time'), period: 'week' } }),
    );
    expect(byChoice.groups).toEqual([
      { key: 'todo', key2: '2025-12-29', values: [1] },
      { key: 'todo', key2: '2026-01-05', values: [2] },
      { key: 'todo', key2: null, values: [2] },
      { key: 'doing', key2: null, values: [1] },
      { key: 'done', key2: '2026-01-05', values: [1] },
      { key: null, key2: '2026-01-05', values: [1] },
    ]);
  });

  it('takes a period on both keys', async () => {
    const monthWeek = await store.totals(
      q({
        groupBy: { field: f('date'), period: 'month' },
        thenBy: { field: f('date_time'), period: 'week' },
        measures: [{ fn: 'count' }, { fn: 'sum', field: f('money') }],
      }),
    );
    expect(monthWeek.groups).toEqual([
      { key: '2026-01-01', key2: '2026-01-05', values: [3, [eur(100), usd(7)]] },
      { key: '2026-01-01', key2: null, values: [1, [eur(7)]] },
      { key: '2026-02-01', key2: '2025-12-29', values: [1, [usd(5)]] },
      { key: '2026-02-01', key2: '2026-01-05', values: [1, [eur(2)]] },
      { key: null, key2: null, values: [2, [eur(7)]] },
    ]);
    const monthYear = await store.totals(
      q({
        groupBy: { field: f('date'), period: 'month' },
        thenBy: { field: f('date'), period: 'year' },
      }),
    );
    expect(monthYear.groups).toEqual([
      { key: '2026-01-01', key2: '2026-01-01', values: [4] },
      { key: '2026-02-01', key2: '2026-01-01', values: [2] },
      { key: null, key2: null, values: [2] },
    ]);
  });

  it('allows thenBy equal to groupBy', async () => {
    const by = { field: f('choice') };
    const r = await store.totals(q({ groupBy: by, thenBy: by }));
    expect(r).toEqual({
      groups: [
        { key: 'todo', key2: 'todo', values: [5] },
        { key: 'doing', key2: 'doing', values: [1] },
        { key: 'done', key2: 'done', values: [1] },
        { key: null, key2: null, values: [1] },
      ],
      truncated: false,
    });
  });

  it('has no key2 without thenBy', async () => {
    const grouped = await store.totals(q({ groupBy: { field: f('choice') } }));
    expect(grouped).toEqual({
      groups: [
        { key: 'todo', values: [5] },
        { key: 'doing', values: [1] },
        { key: 'done', values: [1] },
        { key: null, values: [1] },
      ],
      truncated: false,
    });
    for (const g of grouped.groups) expect(Object.keys(g)).toEqual(['key', 'values']);
    const ungrouped = await store.totals(q({}));
    expect(ungrouped).toEqual({ groups: [{ key: null, values: [8] }], truncated: false });
    expect(Object.keys(ungrouped.groups[0] ?? {})).toEqual(['key', 'values']);
    // With thenBy every group has key2, null included.
    const paired = await store.totals(
      q({ groupBy: { field: f('choice') }, thenBy: { field: f('date') } }),
    );
    for (const g of paired.groups) expect(Object.keys(g)).toEqual(['key', 'key2', 'values']);
  });

  it('applies the filter and the read condition before pairing', async () => {
    const own: AccessRule = {
      allow: true,
      when: { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } },
    };
    const mine = as({ types: { [type.id]: rule({ read: own }) } });
    const filter = {
      v: 1 as const,
      root: { op: 'eq', left: { field: f('text') }, right: { value: 'apple' } } as ExprNode,
    };
    const r = await mine.totals(
      q({ filter, groupBy: { field: f('text') }, thenBy: { field: f('choice') } }),
    );
    // The last row (todo, apple) belongs to another user.
    expect(r.groups).toEqual([
      { key: 'apple', key2: 'todo', values: [1] },
      { key: 'apple', key2: 'done', values: [1] },
    ]);
  });
});

describe.each(STORAGES)('two-level totals truncate at 1000 pairs on %s storage', (storage) => {
  let tenant: TestTenant;
  let store: RecordStore;
  const type = sampleType(storage);
  const f = (key: string) => idOf(type, key);
  const total = TOTALS_GROUPS_MAX + 1;

  beforeAll(async () => {
    tenant = await createTestTenant();
    const db = getTenantDb(tenant.tenantId);
    // 1001 rows, each its own pair: choice `done` for numbers below 500, `todo` from 500.
    for (let i = 0; i < total; i += 25) {
      const batch = Array.from({ length: Math.min(25, total - i) }, (_, j) => {
        const n = i + j;
        return insertRawRecord(
          db,
          type.id,
          byId(type, { choice: n < 500 ? 'done' : 'todo', number: n }),
        );
      });
      await Promise.all(batch);
    }
    store = createRecordStore({ db, schema: sampleSchema(), policy: systemPolicy(), actor });
  }, 120_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('counts pairs, returns the first 1000 in order and says it truncated', async () => {
    const byChoice = await store.totals({
      typeId: type.id,
      groupBy: { field: f('choice') },
      measures: [{ fn: 'count' }],
    });
    expect(byChoice).toEqual({
      groups: [
        { key: 'todo', values: [501] },
        { key: 'done', values: [500] },
      ],
      truncated: false,
    });
    const pairs = await store.totals({
      typeId: type.id,
      groupBy: { field: f('choice') },
      thenBy: { field: f('number') },
      measures: [{ fn: 'count' }],
    });
    expect(pairs.truncated).toBe(true);
    expect(pairs.groups).toEqual([
      ...Array.from({ length: 501 }, (_, i) => ({ key: 'todo', key2: 500 + i, values: [1] })),
      ...Array.from({ length: 499 }, (_, i) => ({ key: 'done', key2: i, values: [1] })),
    ]);
  });

  it('is not truncated at exactly 1000 pairs', async () => {
    const root: ExprNode = { op: 'lt', left: { field: f('number') }, right: { value: 1000 } };
    const r = await store.totals({
      typeId: type.id,
      filter: { v: 1, root },
      groupBy: { field: f('choice') },
      thenBy: { field: f('number') },
      measures: [{ fn: 'count' }],
    });
    expect([r.groups.length, r.truncated]).toEqual([TOTALS_GROUPS_MAX, false]);
  });
});

describe('the guard and thenBy', () => {
  const TYPE = guardType();
  const VIEW = viewOf(TYPE);
  let t: GuardTenant;

  beforeAll(async () => {
    resetGuardLimits();
    t = await guardTenant();
    await insertRows(t, TYPE, 60, { longChars: 4_000 });
  }, 60_000);
  afterAll(async () => {
    resetGuardLimits();
    await dropTenant(t);
  });
  afterEach(() => resetGuardLimits());

  it('watches a total with thenBy', () => {
    expect(totalsNeedsGuard({ thenBy: { field: 'x' } })).toBe(true);
    expect(totalsNeedsGuard({ groupBy: { field: 'x' }, thenBy: { field: 'y' } })).toBe(true);
    expect(totalsNeedsGuard({})).toBe(false);
  });

  it('stops a thenBy total past the time limit with QUERY_TOO_SLOW and no field', async () => {
    await setLiveCount(t, TYPE.id, 25_000);
    // Below the limit it runs guarded and answers pairs.
    const sent: Sent[] = [];
    const quick = await storeOf(recording(t.db, sent), VIEW).totals({
      typeId: TYPE.id,
      filter: expr({ op: 'eq', left: { field: fieldId(TYPE, 'text') }, right: { value: 'row 7' } }),
      groupBy: { field: fieldId(TYPE, 'text') },
      thenBy: { field: fieldId(TYPE, 'number') },
      measures: [{ fn: 'count' }],
    });
    expect(quick.groups).toEqual([{ key: 'row 7', key2: 7, values: [1] }]);
    expect(sent.some((s) => /savepoint erp_guard/.test(s.text))).toBe(true);

    setGuardLimits({ timeLimitMs: 1 });
    const stopped = await rejection(() =>
      storeOf(t.db, VIEW).totals({
        typeId: TYPE.id,
        filter: expr(costly(fieldId(TYPE, 'long_text'))),
        groupBy: { field: fieldId(TYPE, 'text') },
        thenBy: { field: fieldId(TYPE, 'number') },
        measures: [{ fn: 'count' }],
      }),
    );
    expect(stopped).toBeInstanceOf(QueryLimitError);
    expect(shown(stopped)).toMatchObject({ code: 'QUERY_TOO_SLOW', typeId: TYPE.id });
    expect((stopped as QueryLimitError).field).toBeUndefined();
  });
});
