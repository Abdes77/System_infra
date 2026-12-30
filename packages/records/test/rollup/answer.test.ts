// TS9BS05: a plan of the matcher read from the stored rows gives the answer of a live query, and
// `rollupsOf` says what may be relied on. On the real database and on both storage settings (`pnpm
// test:legacy` runs the legacy layout). `same` compares every expected answer with the stored one
// and with the one the store computes over the records.
import { bumpFeedEpoch, type TenantDb, type TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  createRecordStore,
  type FieldDef,
  type GroupBy,
  type Measure,
  type RecordTypeDef,
  TOTALS_GROUPS_MAX,
  type TotalsGroup,
  type TotalsQuery,
  type TotalsResult,
} from '../../src/index.ts';
import {
  type GroupKey,
  matchRollup,
  type PlannedRollup,
  type RollupDefinition,
  type RollupPlan,
  storedTypeIn,
  toConstraints,
} from '../../src/rollup/index.ts';
import { fieldSql } from '../../src/sql/field-sql.ts';
import { tableOf } from '../../src/store/get.ts';
import { answerFromRollup } from '../../src/store/rollup/answer.ts';
import { rollupsOf, TOTALS_TRUST_SECONDS } from '../../src/store/rollup/directory.ts';
import { purgeBatch, readPass, setRollupState } from '../../src/store/rollup/index.ts';
import { GROUP_BY, groupKey, type Level, THEN_BY } from '../../src/store/totals-sql.ts';
import { systemPolicy } from '../../src/system.ts';
import {
  ACTOR,
  applyIds,
  buildAll,
  byId,
  columnOf,
  definition,
  idOf,
  inChange,
  putRecords,
  record,
  rollupOf,
  STORAGES,
  type Storage,
  sampleType,
  startRollup,
  type TestRecord,
  testTenants,
  trace,
  underLock,
} from './support.ts';

const tenantDb = testTenants();
const eur = (amount: number) => ({ amount, currency: 'EUR' });
const usd = (amount: number) => ({ amount, currency: 'USD' });
const COUNT: Measure[] = [{ fn: 'count' }];

/** The sample type with an organisation unit, a second amount, a second date and a legal entity. */
function typeOf(storage: Storage): RecordTypeDef {
  const type = sampleType(storage);
  const more: [string, FieldDef['type']][] = [
    ['unit', 'orgUnit'],
    ['fee', 'money'],
    ['due', 'date'],
    ['entity', 'legalEntity'],
  ];
  return {
    ...type,
    fields: [
      ...type.fields,
      ...more.map(([key, t], i): FieldDef => {
        const n = (storage === 'json' ? 0x380 : 0x480) + i;
        return { id: `0190a5e0-0000-7000-8000-${n.toString(16).padStart(12, '0')}`, key, type: t };
      }),
    ],
  };
}

const storeOf = (db: TenantDb, type: RecordTypeDef) =>
  createRecordStore({ db, schema: { types: [type] }, policy: systemPolicy(), actor: ACTOR });

/** `records` in a new tenant with one live rollup of `def` over them. */
async function built(
  type: RecordTypeDef,
  def: PlannedRollup,
  records: readonly TestRecord[],
): Promise<{ db: TenantDb; id: string }> {
  const db = await tenantDb();
  if (records.length > 0) await putRecords(db, type, records);
  return { db, id: await addRollup(db, type, def) };
}

async function addRollup(db: TenantDb, type: RecordTypeDef, def: PlannedRollup): Promise<string> {
  const id = await startRollup(db, def);
  await buildAll(db, id, type);
  expect((await rollupOf(db, id)).state).toBe('live');
  return id;
}

type Query = Omit<TotalsQuery, 'typeId'>;

/** The plan of the matcher for `q` on the rollup `id`; the advice as an error when it has none. */
async function planOf(
  db: TenantDb,
  id: string,
  type: RecordTypeDef,
  q: Query,
): Promise<RollupPlan> {
  const scope = { user: { id: null }, now: '2026-12-20T12:00:00.000Z' };
  const { rollups } = await db.read((tx) => rollupsOf(tx, type.id));
  const m = matchRollup({
    type,
    read: null,
    filter: q.filter ? (toConstraints(q.filter, scope, storedTypeIn(type)) ?? 'unmappable') : null,
    groupKeys: [q.groupBy, q.thenBy].filter((g): g is GroupBy => g !== undefined) as GroupKey[],
    measures: q.measures,
    rollups: rollups.filter((r) => r.def.id === id).map((r) => r.def),
    unknownMembers: false,
  });
  if (!('plan' in m)) throw new Error(`no plan: ${m.advice}`);
  return m.plan;
}

/** The answer of the stored rows, with measures and keys built as the live query builds them. */
function answer(tx: TenantReadTx, plan: RollupPlan, type: RecordTypeDef, q: Query) {
  // As in a live query: the type is the first parameter, and the positions of a choice follow.
  const params: unknown[] = [type.id];
  const keyOf = (g: GroupBy | undefined, level: Level) =>
    g ? groupKey(fieldSql(type, g.field), g.period, params, level) : null;
  return answerFromRollup(tx, {
    plan,
    type,
    query: { typeId: type.id, ...q },
    measures: q.measures.map((m) =>
      m.fn === 'count' ? { fn: 'count' } : { fn: m.fn, f: fieldSql(type, m.field) },
    ),
    key: keyOf(q.groupBy, GROUP_BY),
    key2: keyOf(q.thenBy, THEN_BY),
  });
}

async function storedAnswer(
  db: TenantDb,
  id: string,
  type: RecordTypeDef,
  q: Query,
): Promise<TotalsResult | null> {
  const plan = await planOf(db, id, type, q);
  return db.read((tx) => answer(tx, plan, type, q));
}

/** The stored answer, after it was compared with the live one. */
async function same(
  db: TenantDb,
  id: string,
  type: RecordTypeDef,
  q: Query,
): Promise<TotalsResult> {
  const stored = await storedAnswer(db, id, type, q);
  const live = await storeOf(db, type).totals({ typeId: type.id, ...q, exactCount: true });
  expect(stored).toEqual(live);
  return stored as TotalsResult;
}

const cond = (root: unknown) => ({ v: 1, root }) as TotalsQuery['filter'];
const op = (name: string, field: string, value: unknown) => ({
  op: name,
  left: { field },
  right: { value },
});
const oneOf = (field: string, values: unknown[]) =>
  cond({ op: 'in', left: { field }, right: values.map((value) => ({ value })) });
const all = (...args: unknown[]) => cond({ op: 'and', args });

/** The groups as `[key, ...values]`, with a second key as `[key, key2, ...values]`. */
const lines = (r: TotalsResult) =>
  r.groups.map((g: TotalsGroup) => [g.key, ...('key2' in g ? [g.key2] : []), ...g.values]);

describe.each(STORAGES)('answering from stored rows, %s storage', (storage) => {
  const type = typeOf(storage);
  const f = (key: string) => idOf(type, key);
  const def = (d: Partial<Omit<RollupDefinition, 'typeId'>>) => definition(type, d);
  const byDay = def({
    dateField: f('date'),
    grain: 'day',
    dims: [f('choice')],
    measures: [f('number'), f('money')],
  });
  const byHour = def({ dateField: f('date_time'), grain: 'hour', measures: [f('number')] });

  describe('keys', () => {
    const [A, B] = ['0190a5e0-0000-7000-8000-0000000000aa', '0190a5e0-0000-7000-8000-0000000000bb'];
    // Per groupable type two values and their order, and a filter on the second.
    const CASES: [key: string, first: unknown, second: unknown][] = [
      ['text', 'a "b" \\ \u{1F600}', "it's %_"],
      ['number', -3, 0.5],
      ['date', '0050-03-01', '2026-02-28'],
      ['boolean', false, true],
      ['choice', 'todo', 'done'],
      ['reference', A, B],
      ['user', A, B],
      ['email', 'a@example.test', 'b@example.test'],
      ['phone', '+31201234567', '+31207654321'],
      ['url', 'https://a.example/x?y=1', 'https://b.example/'],
      ['unit', A, B],
      ['entity', A, B],
    ];
    let db: TenantDb;
    const records = [
      record(Object.fromEntries(CASES.map(([key, first]) => [key, first]))),
      record(Object.fromEntries(CASES.map(([key, , second]) => [key, second]))),
      record(Object.fromEntries(CASES.map(([key, , second]) => [key, second]))),
      record({}),
    ];
    beforeAll(async () => {
      db = await tenantDb();
      await putRecords(db, type, records);
    });

    it.each(CASES)(
      'answer-keys: %s: a group per value, a missing one as null, and a filter on one',
      async (key, first, second) => {
        const id = await addRollup(db, type, def({ dims: [f(key)], measures: [f('number')] }));
        const groupBy = { field: f(key) };
        const all = await same(db, id, type, { groupBy, measures: COUNT });
        expect(lines(all)).toEqual([
          [first, 1],
          [second, 2],
          [null, 1],
        ]);
        const filter = key === 'boolean' ? cond(op('eq', f(key), second)) : oneOf(f(key), [second]);
        expect(lines(await same(db, id, type, { filter, groupBy, measures: COUNT }))).toEqual([
          [second, 2],
        ]);
        expect(lines(await same(db, id, type, { filter, measures: COUNT }))).toEqual([[null, 2]]);
        // A boolean has no `in`; its two values in an `or` are the same set.
        const both =
          key === 'boolean'
            ? cond({ op: 'or', args: [op('eq', f(key), first), op('eq', f(key), second)] })
            : oneOf(f(key), [first, second]);
        expect(lines(await same(db, id, type, { filter: both, measures: COUNT }))).toEqual([
          [null, 3],
        ]);
      },
    );

    it('answer-keys: the system fields a rollup may have as dimension', async () => {
      const own = await tenantDb();
      await putRecords(own, type, [record({ number: 1 }), record({ number: 2 }, { version: 7 })]);
      await inChange(own, (tx) =>
        tx.query(
          `update ${tableOf(type)} set owner_id = $2::uuid, created_by = $2::uuid
            where tenant_id = $1::uuid and version = 7`,
          [tx.tenantId, A],
        ),
      );
      for (const ref of ['ownerId', 'createdBy', 'version']) {
        const id = await addRollup(own, type, def({ dims: [ref] }));
        const r = await same(own, id, type, { groupBy: { field: ref }, measures: COUNT });
        expect(lines(r)).toEqual(
          ref === 'version'
            ? [
                [1, 1],
                [7, 1],
              ]
            : [
                [A, 1],
                [null, 1],
              ],
        );
      }
    });

    it('answer-keys: `1` and `1.0` are two stored rows and one group', async () => {
      const [a, b] = [record({ number: 1 }), record({ number: 1 })];
      const own = await tenantDb();
      await putRecords(own, type, [a, b]);
      await inChange(own, (tx) => {
        const column = columnOf(type, 'number');
        return tx.query(
          column === null
            ? `update ${tableOf(type)} set data = jsonb_set(data, array[$3::text], '1.0')
                where tenant_id = $1::uuid and id = $2::uuid`
            : `update ${tableOf(type)} set ${column} = 1.0
                where tenant_id = $1::uuid and id = $2::uuid and $3::text is not null`,
          [tx.tenantId, b.id, f('number')],
        );
      });
      const id = await addRollup(own, type, def({ dims: [f('number')] }));
      expect((await rollupOf(own, id)).rowCount).toBe(2);
      const groupBy = { field: f('number') };
      const filter = cond(op('eq', f('number'), 1));
      for (const q of [{ groupBy }, { groupBy, filter }]) {
        expect(lines(await same(own, id, type, { ...q, measures: COUNT }))).toEqual([[1, 2]]);
      }
    });

    it('answer-keys: a filter text that is no whole Unicode matches nothing, as live', async () => {
      const id = await addRollup(db, type, def({ dims: [f('text'), f('email')] }));
      const filter = cond(op('eq', f('text'), 'a\ud800'));
      expect(lines(await same(db, id, type, { filter, measures: COUNT }))).toEqual([[null, 0]]);
    });
  });

  it('answer-order: a choice by the position of its options, a value without one after them, null last', async () => {
    const { db, id } = await built(type, def({ dims: [f('choice')] }), [
      record({}),
      ...['gone', 'done', 'also gone', 'todo', 'doing'].map((choice) => record({ choice })),
    ]);
    const r = await same(db, id, type, { groupBy: { field: f('choice') }, measures: COUNT });
    expect(r.groups.map((g) => g.key)).toEqual([
      'todo',
      'doing',
      'done',
      'also gone',
      'gone',
      null,
    ]);
  });

  it('answer-order: text by the ICU order, numbers by value, null last', async () => {
    const texts = ['cherry', 'Banana', 'apple', 'Zebra', 'Äpfel', 'Apple', 'zoo'];
    const numbers = [10, 9, -1, 100, 2.5];
    const { db, id } = await built(type, def({ dims: [f('text'), f('number')] }), [
      record({}),
      ...texts.map((text) => record({ text })),
      ...numbers.map((number) => record({ number })),
    ]);
    const byText = await same(db, id, type, { groupBy: { field: f('text') }, measures: COUNT });
    expect(byText.groups.map((g) => g.key)).toEqual([
      // f comes before p; case and accents only decide between equal letters.
      'Äpfel',
      'apple',
      'Apple',
      'Banana',
      'cherry',
      'Zebra',
      'zoo',
      null,
    ]);
    const byNumber = await same(db, id, type, { groupBy: { field: f('number') }, measures: COUNT });
    expect(byNumber.groups.map((g) => g.key)).toEqual([-1, 2.5, 9, 10, 100, null]);
  });

  describe('periods', () => {
    /** Day, week, month, quarter and year of a few moments; the last three are far from today. */
    const DAYS = [
      // A Sunday: its week starts in the year before.
      '2026-01-04',
      '2026-01-05',
      '2026-03-31',
      '2026-04-01',
      '0050-03-01',
      '9999-12-31',
    ];
    const FIRST = {
      day: ['0050-03-01', '2026-01-04', '2026-01-05', '2026-03-31', '2026-04-01', '9999-12-31'],
      week: ['0050-02-28', '2025-12-29', '2026-01-05', '2026-03-30', '9999-12-27'],
      month: ['0050-03-01', '2026-01-01', '2026-03-01', '2026-04-01', '9999-12-01'],
      quarter: ['0050-01-01', '2026-01-01', '2026-04-01', '9999-10-01'],
      year: ['0050-01-01', '2026-01-01', '9999-01-01'],
    } as const;

    it('answer-period: the five periods and the day itself over grain `day`, in any time zone of the session', async () => {
      const { db, id } = await built(type, byDay, [
        record({ number: 100 }),
        ...DAYS.map((date, i) => record({ date, number: i })),
      ]);
      const measures: Measure[] = [{ fn: 'count' }, { fn: 'sum', field: f('number') }];
      for (const period of ['day', 'week', 'month', 'quarter', 'year', undefined] as const) {
        const groupBy = { field: f('date'), ...(period ? { period } : {}) };
        const q = { groupBy, measures };
        const r = await same(db, id, type, q);
        expect(
          r.groups.map((g) => g.key),
          period,
        ).toEqual([...FIRST[period ?? 'day'], null]);
        expect(r.groups.at(-1)?.values).toEqual([1, 100]);
        const plan = await planOf(db, id, type, q);
        for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
          const elsewhere = await db.read(async (tx) => {
            await tx.query(`select set_config('timezone', $1, true)`, [zone]);
            return answer(tx, plan, type, q);
          });
          expect(elsewhere, `${period} in ${zone}`).toEqual(r);
        }
      }
    });

    it('answer-period: ranges and sets of days', async () => {
      const { db, id } = await built(type, byDay, [
        record({ number: 100 }),
        ...DAYS.map((date, i) => record({ date, number: i })),
      ]);
      const d = f('date');
      const cases: [string, TotalsQuery['filter'], string[]][] = [
        ['from', cond(op('gte', d, '2026-03-31')), ['2026-03-31', '2026-04-01', '9999-12-31']],
        ['after', cond(op('gt', d, '2026-03-31')), ['2026-04-01', '9999-12-31']],
        ['before', cond(op('lt', d, '2026-01-05')), ['0050-03-01', '2026-01-04']],
        ['until', cond(op('lte', d, '2026-01-05')), ['0050-03-01', '2026-01-04', '2026-01-05']],
        ['until the last day there is', cond(op('lte', d, '9999-12-31')), [...FIRST.day]],
        [
          'between',
          all(op('gte', d, '2026-01-05'), op('lt', d, '2026-04-01')),
          ['2026-01-05', '2026-03-31'],
        ],
        [
          'a set',
          oneOf(d, ['0050-03-01', '2026-04-01', '2026-04-02']),
          ['0050-03-01', '2026-04-01'],
        ],
      ];
      for (const [name, filter, days] of cases) {
        const r = await same(db, id, type, { filter, groupBy: { field: d }, measures: COUNT });
        expect(
          r.groups.map((g) => g.key),
          name,
        ).toEqual(days);
      }
    });

    it('answer-period: the five periods over grain `hour` in UTC, and ranges of whole hours', async () => {
      const at = [
        '2026-01-04T23:59:59.999Z',
        '2026-01-05T00:00:00.000Z',
        '2026-03-31T23:30:00.000Z',
        '2026-04-01T00:00:00.000Z',
        '2026-04-01T09:59:00.000Z',
        '2026-04-01T10:00:00.000Z',
      ];
      const { db, id } = await built(type, byHour, [
        record({ number: 100 }),
        ...at.map((date_time, i) => record({ date_time, number: i })),
      ]);
      const field = f('date_time');
      const measures: Measure[] = [{ fn: 'count' }, { fn: 'sum', field: f('number') }];
      const expected = {
        day: [
          ['2026-01-04', 1, 0],
          ['2026-01-05', 1, 1],
          ['2026-03-31', 1, 2],
          ['2026-04-01', 3, 12],
        ],
        week: [
          ['2025-12-29', 1, 0],
          ['2026-01-05', 1, 1],
          ['2026-03-30', 4, 14],
        ],
        month: [
          ['2026-01-01', 2, 1],
          ['2026-03-01', 1, 2],
          ['2026-04-01', 3, 12],
        ],
        quarter: [
          ['2026-01-01', 3, 3],
          ['2026-04-01', 3, 12],
        ],
        year: [['2026-01-01', 6, 15]],
      } as const;
      for (const period of ['day', 'week', 'month', 'quarter', 'year'] as const) {
        const r = await same(db, id, type, { groupBy: { field, period }, measures });
        expect(lines(r), period).toEqual([...expected[period], [null, 1, 100]]);
      }
      const from = op('gte', field, '2026-04-01T00:00:00.000Z');
      const to = op('lt', field, '2026-04-01T10:00:00.000Z');
      for (const [filter, values] of [
        [cond(from), [3, 12]],
        [cond(to), [5, 10]],
        [all(from, to), [2, 7]],
      ] as const) {
        expect(lines(await same(db, id, type, { filter, measures }))).toEqual([[null, ...values]]);
      }
      // Half an hour is inside a bucket: no plan.
      const half = cond(op('gte', field, '2026-04-01T00:30:00.000Z'));
      await expect(planOf(db, id, type, { filter: half, measures })).rejects.toThrow('filter');
    });
  });

  describe('money and numbers', () => {
    let db: TenantDb;
    let id: string;
    beforeAll(async () => {
      const d = def({
        dateField: f('date'),
        grain: 'day',
        dims: [f('choice')],
        measures: [f('money'), f('fee'), f('number')],
      });
      ({ db, id } = await built(type, d, [
        record({ choice: 'todo', money: eur(1), fee: usd(5), number: 1, date: '2026-01-01' }),
        record({ choice: 'todo', money: eur(2), fee: eur(3), number: 2, date: '2026-01-02' }),
        record({ choice: 'todo', money: usd(10), fee: usd(8), date: '2026-01-02' }),
        record({ choice: 'todo', number: 0.5 }),
        record({ choice: 'done', money: usd(-3), fee: usd(0) }),
        record({ choice: 'done', money: usd(-4) }),
        record({ choice: 'done', fee: eur(9_007_199_254_740_991) }),
        record({ choice: 'doing' }),
      ]));
    });
    const sum = (field: string): Measure => ({ fn: 'sum', field: f(field) });
    const avg = (field: string): Measure => ({ fn: 'avg', field: f(field) });

    it('answer-money: per currency in code order, an average rounded half away from zero, two amounts in one query', async () => {
      const measures = [
        COUNT[0] as Measure,
        sum('money'),
        avg('money'),
        sum('fee'),
        avg('fee'),
        sum('number'),
        avg('number'),
      ];
      const r = await same(db, id, type, { groupBy: { field: f('choice') }, measures });
      expect(lines(r)).toEqual([
        [
          'todo',
          4,
          [eur(3), usd(10)],
          // 1.5 and 6.5.
          [eur(2), usd(10)],
          [eur(3), usd(13)],
          [eur(3), usd(7)],
          3.5,
          3.5 / 3,
        ],
        ['doing', 1, [], [], [], [], 0, null],
        [
          'done',
          3,
          [usd(-7)],
          // -3.5.
          [usd(-4)],
          [eur(9_007_199_254_740_991), usd(0)],
          [eur(9_007_199_254_740_991), usd(0)],
          0,
          null,
        ],
      ]);
      const whole = await same(db, id, type, { measures });
      expect(whole.groups[0]?.values.slice(0, 3)).toEqual([8, [eur(3), usd(3)], [eur(2), usd(1)]]);
    });

    it('answer-money: `moneyCounts` gives each entry its number of values and, for an average, the exact sum', async () => {
      const measures = [sum('money'), avg('money'), avg('fee'), avg('number')];
      const q = { groupBy: { field: f('choice') }, measures, moneyCounts: true };
      const r = await same(db, id, type, q);
      expect(r.groups[0]?.values).toEqual([
        [
          { ...eur(3), count: 2 },
          { ...usd(10), count: 1 },
        ],
        [
          { ...eur(2), count: 2, sum: 3 },
          { ...usd(10), count: 1, sum: 10 },
        ],
        [
          { ...eur(3), count: 1, sum: 3 },
          { ...usd(7), count: 2, sum: 13 },
        ],
        3.5 / 3,
      ]);
    });

    it('answer-money: `count` alone and a filter count every record once, however many currencies its row holds', async () => {
      const filter = cond(op('eq', f('date'), '2026-01-02'));
      expect(lines(await same(db, id, type, { filter, measures: COUNT }))).toEqual([[null, 2]]);
      const r = await same(db, id, type, { filter, measures: [...COUNT, sum('money'), ...COUNT] });
      expect(lines(r)).toEqual([[null, 2, [eur(2), usd(10)], 2]]);
    });
  });

  // A column refuses such an amount; `fee` is JSON in both storages.
  it('answer-money: an amount without a currency counts as a record and is in no list', async () => {
    const { db, id } = await built(type, def({ measures: [f('fee')] }), [
      record({ fee: { amount: 5 } }),
      record({ fee: eur(3) }),
    ]);
    const measures: Measure[] = [{ fn: 'count' }, { fn: 'sum', field: f('fee') }];
    expect(lines(await same(db, id, type, { measures }))).toEqual([[null, 2, [eur(3)]]]);
  });

  it('answer-no-date: a record without a date is in no range, also not in an open one, and under null in a period', async () => {
    const { db, id } = await built(type, byDay, [
      record({ choice: 'todo', number: 5 }),
      record({ choice: 'todo', number: 1, date: '2026-01-02' }),
      record({ choice: 'done', number: 2, date: '2026-02-02' }),
    ]);
    const measures: Measure[] = [{ fn: 'count' }, { fn: 'sum', field: f('number') }];
    const d = f('date');
    const month = { field: d, period: 'month' } as const;
    expect(lines(await same(db, id, type, { groupBy: month, measures }))).toEqual([
      ['2026-01-01', 1, 1],
      ['2026-02-01', 1, 2],
      [null, 1, 5],
    ]);
    expect(lines(await same(db, id, type, { measures }))).toEqual([[null, 3, 8]]);
    for (const filter of [
      cond(op('lt', d, '2027-01-01')),
      cond(op('gte', d, '0001-01-01')),
      // Open at both ends: no bound is left, and yet only records with a date match.
      cond(op('lte', d, '9999-12-31')),
    ]) {
      expect(lines(await same(db, id, type, { filter, measures }))).toEqual([[null, 2, 3]]);
      const r = await same(db, id, type, { filter, groupBy: month, measures });
      expect(r.groups.map((g) => g.key)).toEqual(['2026-01-01', '2026-02-01']);
    }
  });

  it('answer-empty: a filter nothing can match, a filter nothing matches and no record at all give the totals of no record', async () => {
    const measures: Measure[] = [
      { fn: 'count' },
      { fn: 'sum', field: f('number') },
      { fn: 'avg', field: f('number') },
      { fn: 'sum', field: f('money') },
    ];
    const none: TotalsResult = {
      groups: [{ key: null, values: [0, 0, null, []] }],
      truncated: false,
    };
    const groupBy = { field: f('choice') };
    const full = await built(type, byDay, [
      record({ choice: 'todo', number: 5, money: eur(1), date: '2026-01-02' }),
      record({ choice: 'done', number: 5, money: eur(1) }),
    ]);
    const both = all(op('eq', f('choice'), 'todo'), op('eq', f('choice'), 'done'));
    const never = cond(op('gt', f('date'), '9999-12-31'));
    for (const filter of [both, never]) {
      const plan = await planOf(full.db, full.id, type, { filter, measures });
      expect(plan.empty).toBe(true);
    }
    for (const filter of [both, never, cond(op('eq', f('choice'), 'doing'))]) {
      expect(await same(full.db, full.id, type, { filter, measures })).toEqual(none);
      expect(await same(full.db, full.id, type, { filter, groupBy, measures })).toEqual({
        groups: [],
        truncated: false,
      });
    }
    const bare = await built(type, byDay, []);
    expect(await same(bare.db, bare.id, type, { measures })).toEqual(none);
    expect((await same(bare.db, bare.id, type, { groupBy, measures })).groups).toEqual([]);
  });

  it('answer-limit: 1,000 groups are whole, of 1,001 the first 1,000 are given and `truncated`', async () => {
    const text = (i: number) => `t${String(i).padStart(4, '0')}`;
    const records = Array.from({ length: TOTALS_GROUPS_MAX }, (_, i) => record({ text: text(i) }));
    const { db, id } = await built(type, def({ dims: [f('text')] }), records);
    const q = { groupBy: { field: f('text') }, measures: COUNT };
    const whole = await same(db, id, type, q);
    expect([whole.groups.length, whole.truncated]).toEqual([TOTALS_GROUPS_MAX, false]);
    // The new one is the first, so the last falls out.
    const more = record({ text: 'a' });
    await putRecords(db, type, [more]);
    await applyIds(db, id, type, [more.id]);
    const cut = await same(db, id, type, q);
    expect([cut.groups.length, cut.truncated]).toEqual([TOTALS_GROUPS_MAX, true]);
    expect([cut.groups[0]?.key, cut.groups.at(-1)?.key]).toEqual(['a', text(998)]);
  });

  it('answer-limit: an ungrouped count over 10,000 is exact and not capped', async () => {
    const { db, id } = await built(type, def({ dims: [f('choice')] }), [
      record({ choice: 'todo' }),
    ]);
    await inChange(db, (tx) =>
      tx.query(
        `update tenant.totals_rollup_rows set n = 12345
          where tenant_id = $1::uuid and rollup_id = $2::uuid`,
        [tx.tenantId, id],
      ),
    );
    expect(await storedAnswer(db, id, type, { measures: COUNT })).toEqual({
      groups: [{ key: null, values: [12345] }],
      truncated: false,
    });
  });

  it('answer-two-keys: pairs in the order of the first key, then of the second, nulls last, money per pair', async () => {
    const { db, id } = await built(
      type,
      def({
        dateField: f('date'),
        grain: 'day',
        dims: [f('choice'), f('text')],
        measures: [f('money')],
      }),
      [
        record({ choice: 'done', text: 'b', date: '2026-01-05', money: eur(1) }),
        record({ choice: 'todo', text: 'Banana', date: '2026-02-05', money: eur(2) }),
        record({ choice: 'todo', text: 'apple', date: '2026-01-05', money: usd(3) }),
        record({ choice: 'todo', text: 'apple', date: '2026-01-31', money: eur(5) }),
        record({ choice: 'todo', text: 'apple' }),
        record({ text: 'apple', date: '2026-01-05', money: eur(7) }),
        record({}),
      ],
    );
    const [choice, text] = [{ field: f('choice') }, { field: f('text') }];
    const month = { field: f('date'), period: 'month' } as const;
    const measures: Measure[] = [{ fn: 'count' }, { fn: 'sum', field: f('money') }];
    const jan = '2026-01-01';
    const feb = '2026-02-01';
    expect(lines(await same(db, id, type, { groupBy: choice, thenBy: month, measures }))).toEqual([
      ['todo', jan, 2, [eur(5), usd(3)]],
      ['todo', feb, 1, [eur(2)]],
      ['todo', null, 1, []],
      ['done', jan, 1, [eur(1)]],
      [null, jan, 1, [eur(7)]],
      [null, null, 1, []],
    ]);
    expect(lines(await same(db, id, type, { groupBy: month, thenBy: choice, measures }))).toEqual([
      [jan, 'todo', 2, [eur(5), usd(3)]],
      [jan, 'done', 1, [eur(1)]],
      [jan, null, 1, [eur(7)]],
      [feb, 'todo', 1, [eur(2)]],
      [null, 'todo', 1, []],
      [null, null, 1, []],
    ]);
    // Two choices of positions, each bound to its own parameter.
    const twice = await same(db, id, type, { groupBy: choice, thenBy: choice, measures: COUNT });
    expect(lines(twice)).toEqual([
      ['todo', 'todo', 4],
      ['done', 'done', 1],
      [null, null, 2],
    ]);
    const filter = all(op('eq', f('text'), 'apple'), op('gte', f('date'), jan));
    const some = await same(db, id, type, { filter, groupBy: text, thenBy: choice, measures });
    expect(lines(some)).toEqual([
      ['apple', 'todo', 2, [eur(5), usd(3)]],
      ['apple', null, 1, [eur(7)]],
    ]);
  });

  it('answer-switched-off: disabled and partly purged between the plan and the answer: null, never a number', async () => {
    const records = Array.from({ length: 20 }, (_, i) =>
      record({ choice: 'todo', number: 1, date: `2026-01-${String(i + 1).padStart(2, '0')}` }),
    );
    const { db, id } = await built(type, byDay, records);
    const never = all(op('eq', f('choice'), 'todo'), op('eq', f('choice'), 'done'));
    const queries: Query[] = [
      { measures: COUNT },
      { groupBy: { field: f('choice') }, measures: COUNT },
      { filter: never, measures: COUNT },
    ];
    const plans = await Promise.all(queries.map((q) => planOf(db, id, type, q)));
    const answers = () =>
      Promise.all(
        queries.map((q, i) => db.read((tx) => answer(tx, plans[i] as RollupPlan, type, q))),
      );
    expect((await answers()).map((r) => r && lines(r))).toEqual([
      [[null, 20]],
      [['todo', 20]],
      [[null, 0]],
    ]);

    await inChange(db, async (tx) => {
      await setRollupState(tx, [id], 'disabled', 'test');
      await tx.query(
        `delete from tenant.totals_rollup_rows
          where tenant_id = $1::uuid and rollup_id = $2::uuid and bucket < '2026-01-11'`,
        [tx.tenantId, id],
      );
    });
    expect(await answers()).toEqual([null, null, null]);
    await underLock(db, id, (tx) => purgeBatch(tx, id));
    expect(await answers()).toEqual([null, null, null]);
  });

  it('answer-switched-off: disabled while the statement runs, or failed: null; the answer writes nothing', async () => {
    const { db, id } = await built(type, byDay, [record({ choice: 'todo' })]);
    const q = { measures: COUNT };
    const plan = await planOf(db, id, type, q);
    const before = await trace(db, id);
    expect(await storedAnswer(db, id, type, q)).not.toBeNull();
    expect(await trace(db, id)).toEqual(before);
    let sent = 0;
    const during = await db.read((tx) =>
      answer(
        {
          ...tx,
          query: async (text, params) => {
            const rows = await tx.query(text, params);
            sent++;
            if (sent === 1) {
              expect(rows).toHaveLength(1);
              await inChange(db, (w) => setRollupState(w, [id], 'failed', 'test'));
            }
            return rows as never;
          },
        } as TenantReadTx,
        plan,
        type,
        q,
      ),
    );
    expect(sent).toBeGreaterThan(1);
    expect(during).toBeNull();
  });
});

describe('the directory of stored totals', () => {
  const type = typeOf('json');
  const def = definition(type, { dims: [idOf(type, 'choice')] });
  const rollups = async (db: TenantDb, typeId = type.id) =>
    (await db.read((tx) => rollupsOf(tx, typeId))).rollups;
  const only = async (db: TenantDb) => {
    const [r, ...more] = await rollups(db);
    expect(more).toEqual([]);
    return { pending: r?.pending, trusted: r?.trusted };
  };
  const change = (db: TenantDb) =>
    storeOf(db, type).create(type.id, { values: byId(type, { choice: 'todo' }) });
  const set = (db: TenantDb, id: string, sql: string) =>
    inChange(db, (tx) =>
      tx.query(
        `update tenant.totals_rollups set ${sql} where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id],
      ),
    );

  it('directory-guards: each guard alone makes a rollup untrusted, with and without pending changes', async () => {
    const age = TOTALS_TRUST_SECONDS;
    expect(age).toBe(3600);
    for (const pending of [false, true]) {
      const { db, id } = await built(type, def, [record({ choice: 'todo' })]);
      if (pending) await change(db);
      const good = { pending, trusted: true };
      expect(await only(db)).toEqual(good);

      // Age: of the last pass, or of the rollup when there was none.
      await set(db, id, `synced_at = now() - interval '${age + 60} seconds'`);
      expect(await only(db)).toEqual({ pending, trusted: false });
      await set(db, id, `synced_at = now() - interval '${age - 60} seconds'`);
      expect(await only(db)).toEqual(good);
      await set(db, id, `synced_at = null, created_at = now() - interval '${age + 60} seconds'`);
      expect(await only(db)).toEqual({ pending, trusted: false });
      await set(db, id, 'synced_at = now()');
      expect(await only(db)).toEqual(good);

      // Epoch: another one than the tenant's, whichever is higher.
      expect(await bumpFeedEpoch(db.tenantId)).toBe(2);
      expect(await only(db)).toEqual({ pending, trusted: false });
      await set(db, id, 'epoch = 3');
      expect(await only(db)).toEqual({ pending, trusted: false });
      await set(db, id, 'epoch = 2');
      expect(await only(db)).toEqual(good);

      // Cursor above the horizon: an open transaction holds the horizon below a later change.
      await inChange(db, async (tx) => {
        const [row] = await tx.query<{ x: string }>('select pg_current_xact_id()::text as x');
        const open = BigInt(row?.x ?? 'none');
        if (pending) await change(db);
        await set(db, id, `cursor_txid = ${open + 1n}`);
        expect(await only(db)).toEqual({ pending, trusted: false });
        // At the horizon itself, which never goes back (other test files hold it lower at times).
        const { horizon } = await db.read((r) => readPass(r));
        await set(db, id, `cursor_txid = ${horizon}`);
        expect(await only(db)).toEqual(good);
      });
    }
  });

  it('directory-guards: a cursor of other transaction numbers hides every change, and is not trusted', async () => {
    const { db, id } = await built(type, def, []);
    await set(db, id, 'cursor_txid = cursor_txid + 1000000000');
    await change(db);
    expect(await only(db)).toEqual({ pending: false, trusted: false });
  });

  it('directory-guards: the active rollups of the type alone, with their definition, their last pass and the time of the transaction', async () => {
    const { db, id } = await built(type, def, [record({ choice: 'todo' })]);
    const second = await startRollup(db, definition(type, { dims: [idOf(type, 'text')] }));
    const off = await startRollup(db, definition(type, { dims: [idOf(type, 'email')] }));
    await inChange(db, (tx) => setRollupState(tx, [off], 'disabled', 'test'));
    const other = typeOf('table');
    const foreign = await startRollup(db, definition(other, {}));
    const elsewhere = await built(type, def, []);
    await set(db, id, `synced_at = '2026-12-01T10:00:00.123Z'`);

    const { now, listed, time } = await db.read(async (tx) => {
      const r = await rollupsOf(tx, type.id);
      const [t] = await tx.query<{ time: Date }>('select now() as time');
      return { now: r.now, listed: r.rollups, time: t?.time };
    });
    expect(now).toEqual(time);
    expect(listed.map((r) => [r.def.id, r.def.state])).toEqual([
      [id, 'live'],
      [second, 'building'],
    ]);
    expect(listed[0]?.def).toEqual({ ...def, id, state: 'live', rowCount: 1, memberCount: 1 });
    expect(listed.map((r) => r.syncedAt)).toEqual([new Date('2026-12-01T10:00:00.123Z'), null]);
    expect((await rollups(db, other.id)).map((r) => r.def.id)).toEqual([foreign]);
    expect((await rollups(elsewhere.db)).map((r) => r.def.id)).toEqual([elsewhere.id]);

    // A change of another type is not pending here; none at all still gives the time.
    await storeOf(elsewhere.db, other).create(other.id, { values: {} });
    expect(await only(elsewhere.db)).toEqual({ pending: false, trusted: true });
    const none = await db.read((tx) => rollupsOf(tx, newId()));
    expect([none.now instanceof Date, none.rollups]).toEqual([true, []]);
  });
});
