// TS9CS04: a totals query with `groupBy` and `thenBy` from stored totals (docs/design/part-32.md 2.4,
// docs/contracts/records.md §6.7). Every stored answer is compared with the expected result and with
// that of a store without `rollups` (`served`); what stored totals cannot hold is computed live and
// says why. On both storage settings (`pnpm test:legacy` runs the legacy layout). The generated proof
// of two keys is `oracle.test.ts`.
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { beforeAll, describe, expect, it } from 'vitest';
import { rangeFilter } from '../../../print/src/report/range.ts';
import { formulaHash, plansOf } from '../../src/formula/server.ts';
import {
  type AccessRule,
  type FieldDef,
  type RecordTypeDef,
  TOTALS_GROUPS_MAX,
  type TotalsQuery,
  type TotalsResult,
} from '../../src/index.ts';
import type { PlannedRollup, RollupDefinition } from '../../src/rollup/index.ts';
import { setRollupState } from '../../src/store/rollup/index.ts';
import { recordingDb } from '../totals/support.ts';
import {
  A,
  B,
  both,
  COUNT,
  cond,
  type Deps,
  eq,
  OWN,
  op,
  policyFor,
  type Query,
  refusalOf,
  served,
  storeOf,
  wentLive,
  when,
} from './store-support.ts';
import {
  announce,
  buildAll,
  definition,
  idOf,
  inChange,
  putRecords,
  record,
  rollupOf,
  runPass,
  STORAGES,
  sampleType,
  startRollup,
  type TestRecord,
  testTenants,
} from './support.ts';

const tenantDb = testTenants();
const eur = (amount: number) => ({ amount, currency: 'EUR' });
const usd = (amount: number) => ({ amount, currency: 'USD' });
const [JAN, FEB] = ['2026-01-01', '2026-02-01'];

/** The groups as `[key, key2, ...values]`. */
const pairs = (r: TotalsResult) => r.groups.map((g) => [g.key, g.key2, ...g.values]);

/** A live rollup over the records as they are. */
async function live(db: TenantDb, type: RecordTypeDef, def: PlannedRollup): Promise<string> {
  const id = await startRollup(db, def);
  await buildAll(db, id, type);
  expect((await rollupOf(db, id)).state).toBe('live');
  return id;
}

/** Why the query is computed live, where the answer is that of a store without stored totals. */
async function adviceOf(db: TenantDb, type: RecordTypeDef, q: Query, deps: Deps = {}) {
  await wentLive(db, type, q, deps);
  const store = storeOf(db, type, { ...deps, rollups: true, explainTotals: true });
  const { advice, computedAt } = await store.totals({ typeId: type.id, ...q });
  expect(computedAt).toBeUndefined();
  return advice?.reason;
}

// ---------- the cases of T10BS01 ----------

/** The rows of "two-level totals" in `totals-then-by.test.ts`; the last is another person's. */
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

interface Case {
  name: string;
  /** The rollup made for the case. */
  def: Partial<Omit<RollupDefinition, 'typeId'>>;
  /** Each query, its groups as `[key, key2, ...values]`, and who asks. */
  asks: [Query, unknown[][], Deps?][];
}

function casesOf(type: RecordTypeDef): Case[] {
  const f = (key: string) => idOf(type, key);
  const by = (key: string, period?: 'week' | 'month' | 'year') =>
    period ? { field: f(key), period } : { field: f(key) };
  const all: Query['measures'] = [
    { fn: 'count' },
    { fn: 'sum', field: f('money') },
    { fn: 'avg', field: f('number') },
    { fn: 'sum', field: f('number') },
  ];
  const day = { dateField: f('date'), grain: 'day' } as const;
  const hour = { dateField: f('date_time'), grain: 'hour' } as const;
  const amounts = [f('money'), f('number')];
  return [
    {
      name: 'choice then text, every measure',
      def: { dims: [f('choice'), f('text')], measures: amounts },
      asks: [
        [
          { groupBy: by('choice'), thenBy: by('text'), measures: all },
          [
            ['todo', 'apple', 2, [eur(7), usd(6)], 2, 4],
            ['todo', 'Banana', 1, [usd(5)], 2, 2],
            ['todo', 'cherry', 1, [eur(100)], 10, 10],
            ['todo', null, 1, [eur(3)], -1, -1],
            ['doing', 'cherry', 1, [eur(4)], 2, 2],
            ['done', 'apple', 1, [usd(1)], 10, 10],
            [null, 'Banana', 1, [eur(2)], null, 0],
          ],
        ],
      ],
    },
    {
      name: 'text then choice',
      def: { dims: [f('choice'), f('text')] },
      asks: [
        [
          { ...COUNT, groupBy: by('text'), thenBy: by('choice') },
          [
            ['apple', 'todo', 2],
            ['apple', 'done', 1],
            ['Banana', 'todo', 1],
            ['Banana', null, 1],
            ['cherry', 'todo', 1],
            ['cherry', 'doing', 1],
            [null, 'todo', 1],
          ],
        ],
      ],
    },
    {
      name: 'number then a month and back',
      def: { ...day, dims: [f('number')] },
      asks: [
        [
          { ...COUNT, groupBy: by('number'), thenBy: by('date', 'month') },
          [
            [-1, null, 1],
            [2, JAN, 2],
            [2, FEB, 1],
            [2, null, 1],
            [10, JAN, 2],
            [null, FEB, 1],
          ],
        ],
        [
          { ...COUNT, groupBy: by('date', 'month'), thenBy: by('number') },
          [
            [JAN, 2, 2],
            [JAN, 10, 2],
            [FEB, 2, 1],
            [FEB, null, 1],
            [null, -1, 1],
            [null, 2, 1],
          ],
        ],
      ],
    },
    {
      name: 'a week then choice and back',
      def: { ...hour, dims: [f('choice')] },
      asks: [
        [
          { ...COUNT, groupBy: by('date_time', 'week'), thenBy: by('choice') },
          [
            ['2025-12-29', 'todo', 1],
            ['2026-01-05', 'todo', 2],
            ['2026-01-05', 'done', 1],
            ['2026-01-05', null, 1],
            [null, 'todo', 2],
            [null, 'doing', 1],
          ],
        ],
        [
          { ...COUNT, groupBy: by('choice'), thenBy: by('date_time', 'week') },
          [
            ['todo', '2025-12-29', 1],
            ['todo', '2026-01-05', 2],
            ['todo', null, 2],
            ['doing', null, 1],
            ['done', '2026-01-05', 1],
            [null, '2026-01-05', 1],
          ],
        ],
      ],
    },
    {
      name: 'month then year of one date field',
      def: day,
      asks: [
        [
          { ...COUNT, groupBy: by('date', 'month'), thenBy: by('date', 'year') },
          [
            [JAN, JAN, 4],
            [FEB, JAN, 2],
            [null, null, 2],
          ],
        ],
      ],
    },
    {
      name: 'thenBy equal to groupBy',
      def: { dims: [f('choice')] },
      asks: [
        [
          { ...COUNT, groupBy: by('choice'), thenBy: by('choice') },
          [
            ['todo', 'todo', 5],
            ['doing', 'doing', 1],
            ['done', 'done', 1],
            [null, null, 1],
          ],
        ],
      ],
    },
    {
      name: 'no key2 without thenBy',
      def: { ...day, dims: [f('choice')] },
      asks: [
        [
          { ...COUNT, groupBy: by('choice') },
          [
            ['todo', undefined, 5],
            ['doing', undefined, 1],
            ['done', undefined, 1],
            [null, undefined, 1],
          ],
        ],
        [COUNT, [[null, undefined, 8]]],
        [
          { ...COUNT, groupBy: by('choice'), thenBy: by('date') },
          [
            ['todo', '2026-01-15', 1],
            ['todo', '2026-01-20', 1],
            ['todo', '2026-01-31', 1],
            ['todo', '2026-02-01', 1],
            ['todo', null, 1],
            ['doing', null, 1],
            ['done', '2026-01-02', 1],
            [null, '2026-02-28', 1],
          ],
        ],
      ],
    },
    {
      name: 'filter and read condition first',
      def: { dims: ['ownerId', f('choice'), f('text')] },
      asks: [
        [
          {
            ...COUNT,
            filter: cond(eq(f('text'), 'apple')),
            groupBy: by('text'),
            thenBy: by('choice'),
          },
          [
            ['apple', 'todo', 1],
            ['apple', 'done', 1],
          ],
          { user: A, policy: policyFor(type, { read: when(OWN) }) },
        ],
      ],
    },
  ];
}

/** The cases answered from stored totals: one that is computed live is missing in the list found. */
const STORED_CASES = [
  'choice then text, every measure',
  'text then choice',
  'number then a month and back',
  'a week then choice and back',
  'month then year of one date field',
  'thenBy equal to groupBy',
  'no key2 without thenBy',
  'filter and read condition first',
];

// ---------- the tests ----------

describe.each(STORAGES)('two group keys from stored totals, %s storage', (storage) => {
  const sample = sampleType(storage);
  const entity: FieldDef = { id: newId(), key: 'entity', type: 'legalEntity' };
  const target: RecordTypeDef = {
    ...sampleType('json'),
    id: newId(),
    key: 'target',
  };
  /** The sample type with a legal entity, its reference pointing at a type of its own. */
  const type: RecordTypeDef = {
    ...sample,
    fields: [
      ...sample.fields.map(
        (x): FieldDef => (x.key === 'reference' ? { ...x, targetTypeId: target.id } : x),
      ),
      entity,
    ],
  };
  const f = (key: string) => idOf(type, key);
  const by = (key: string) => ({ field: f(key) });
  const month = { field: f('date'), period: 'month' } as const;
  const [NORTH, SOUTH] = [newId(), newId()].sort() as [string, string];
  const [X, Y] = [newId(), newId()].sort() as [string, string];
  const owned = (owner: string, values: Record<string, unknown>) =>
    record(values, { system: { owner_id: owner } });

  const RECORDS: TestRecord[] = [
    owned(A, {
      choice: 'todo',
      text: 'a',
      number: 1,
      money: eur(10),
      date: '2026-01-05',
      date_time: '2026-01-05T10:00:00.000Z',
      reference: X,
      entity: NORTH,
    }),
    owned(A, {
      choice: 'todo',
      text: 'b',
      number: 2,
      money: usd(20),
      date: '2026-01-20',
      reference: Y,
      entity: SOUTH,
    }),
    owned(B, {
      choice: 'todo',
      text: 'a',
      number: 4,
      money: eur(30),
      date: '2026-01-25',
      date_time: '2026-01-06T00:00:00.000Z',
      reference: X,
      entity: SOUTH,
    }),
    owned(B, {
      choice: 'done',
      text: 'a',
      number: 8,
      money: usd(5),
      date: '2026-02-03',
      reference: X,
      entity: NORTH,
    }),
    owned(A, {
      choice: 'doing',
      text: 'a',
      number: 16,
      money: eur(1),
      date: '2026-02-10',
      reference: Y,
    }),
    owned(B, { choice: 'done', text: 'b', number: 32 }),
    owned(A, { text: 'a', number: 64, money: eur(7), date: '2026-02-11' }),
    owned(A, { choice: 'todo', text: 'a', number: 128, money: eur(3), date: '2026-01-06' }),
  ];
  const SUM: Query['measures'] = [{ fn: 'count' }, { fn: 'sum', field: f('number') }];
  const readers = (read: AccessRule, hidden: string[] = []) => ({
    policy: policyFor(type, { read, hidden }),
  });

  let db: TenantDb;
  beforeAll(async () => {
    db = await tenantDb();
    await putRecords(db, type, RECORDS);
    const defs = [
      definition(type, {
        dateField: f('date'),
        grain: 'day',
        dims: ['ownerId', f('choice'), f('text')],
        measures: [f('number'), f('money')],
      }),
      definition(type, {
        dateField: f('date_time'),
        grain: 'hour',
        dims: [f('choice')],
      }),
      definition(type, { dims: [f('choice'), f('text'), f('reference'), entity.id] }),
    ];
    for (const def of defs) await live(db, type, def);
  }, 60_000);

  it('thenby-cases: every two-level case of T10B is answered from a rollup made for it, built over other values and then synced', async () => {
    const own = await tenantDb();
    const ids = [...ROWS, {}].map(() => newId());
    let version = 0;
    /** The rows, each `shift` places further on; the last of the list is deleted. */
    const write = (shift: number) => {
      version += 1;
      const rows = [
        ...ROWS.map((values, i) => ({
          values,
          system: { owner_id: i === ROWS.length - 1 ? B : A },
          deleted: false,
        })),
        { values: { choice: 'todo', text: 'apple' }, system: { owner_id: A }, deleted: true },
      ];
      return putRecords(
        own,
        sample,
        ids.map((id, i) => ({
          id,
          version,
          ...(rows[(i + shift) % rows.length] as (typeof rows)[number]),
        })),
      );
    };
    const found: string[] = [];
    const cases = casesOf(sample);
    for (const { name, def, asks } of cases) {
      await write(1);
      const id = await live(own, sample, definition(sample, def));
      await write(0);
      await announce(own, sample, ids);
      expect(await runPass(own, id, sample), name).toBe(ids.length);
      const times: (string | undefined)[] = [];
      for (const [q, expected, deps] of asks) {
        const [{ computedAt, ...stored }, computed] = await both(own, sample, q, deps);
        times.push(computedAt);
        expect(stored, name).toEqual(computed);
        expect(stored.truncated, name).toBe(false);
        expect(pairs(stored), name).toEqual(expected);
        const members = q.thenBy ? ['key', 'key2', 'values'] : ['key', 'values'];
        for (const g of stored.groups) expect(Object.keys(g), name).toEqual(members);
      }
      if (times.every((t) => t !== undefined)) found.push(name);
      // The next case has its own rollup alone.
      await inChange(own, (tx) => setRollupState(tx, [id], 'disabled', 'test'));
    }
    expect(found).toEqual(STORED_CASES);
  });

  it('thenby-live: two date fields are in no one rollup, so a month then a week of the other field is computed live', async () => {
    const q: Query = {
      ...COUNT,
      groupBy: month,
      thenBy: { field: f('date_time'), period: 'week' },
    };
    expect(await adviceOf(db, type, q)).toBe('group');
    expect(pairs(await wentLive(db, type, q))).toEqual([
      [JAN, '2026-01-05', 2],
      [JAN, null, 2],
      [FEB, null, 3],
      [null, null, 1],
    ]);
    // Each of the two alone is stored.
    await served(db, type, { ...COUNT, groupBy: month });
    await served(db, type, { ...COUNT, groupBy: q.thenBy as Query['groupBy'] });
    // Neither is a second key that is no dimension of any rollup.
    const byEmail = { ...COUNT, groupBy: by('choice'), thenBy: by('email') };
    expect(await adviceOf(db, type, byEmail)).toBe('group');
  });

  it('unknown-member-live: a member the code does not know, of the query, a key or a measure, is never answered from stored totals', async () => {
    const known = {
      groupBy: month,
      thenBy: by('choice'),
      measures: SUM,
      filter: cond(eq(f('choice'), 'todo')),
      scope: { vars: { which: 'todo' } },
      exactCount: true,
      moneyCounts: true,
    } satisfies Query;
    await served(db, type, known);
    const more: Record<string, unknown> = {
      'of the query': { ...known, having: { min: 2 } },
      'of the query, null': { ...known, having: null },
      'of the query, false': { ...known, having: false },
      'of an ungrouped query': { ...COUNT, having: { min: 2 } },
      'of groupBy': { ...known, groupBy: { ...month, x: 1 } },
      'of groupBy alone': { ...COUNT, groupBy: { ...month, x: 1 } },
      'of thenBy': { ...known, thenBy: { ...by('choice'), x: 1 } },
      'of a measure': { ...known, measures: [{ fn: 'count', x: 1 }] },
      'of the last measure': {
        ...known,
        measures: [{ fn: 'count' }, { fn: 'sum', field: f('number'), x: 1 }],
      },
    };
    for (const [name, q] of Object.entries(more)) {
      expect(await adviceOf(db, type, q as Query), name).toBe('group');
    }
    // A member that is undefined says nothing: the client sends such members now and then.
    const silent = {
      ...known,
      having: undefined,
      groupBy: { ...month, x: undefined },
      measures: [{ fn: 'count', x: undefined }],
    };
    await served(db, type, silent as unknown as Query);
  });

  it('thenby-refusals: every refusal of the live path is the same and comes before stored totals are looked at, a hidden second key that is a dimension included', async () => {
    const hidden = readers({ allow: true }, [f('text')]);
    const choice = { ...COUNT, groupBy: by('choice') };
    const measured: Query = { measures: SUM, groupBy: by('choice'), thenBy: by('text') };
    const noNumber = readers({ allow: true }, [f('number')]);
    const cases: [string, unknown, string, string, Deps?][] = [
      ['alone', { ...COUNT, thenBy: by('text') }, 'thenBy', 'needs_groupBy'],
      ['alone, unknown', { ...COUNT, thenBy: { field: 'nope' } }, 'thenBy', 'needs_groupBy'],
      ['alone, no group', { ...COUNT, thenBy: by('long_text') }, 'thenBy', 'needs_groupBy'],
      ['unknown', { ...choice, thenBy: { field: newId() } }, 'thenBy', 'unknown_field'],
      ['a short key', { ...choice, thenBy: { field: 'text' } }, 'thenBy', 'unknown_field'],
      ['no field', { ...choice, thenBy: {} }, 'thenBy', 'unknown_field'],
      ['null', { ...choice, thenBy: null }, 'thenBy', 'unknown_field'],
      ['hidden', { ...choice, thenBy: by('text') }, 'thenBy', 'unknown_field', hidden],
      [
        'hidden, a member more',
        { ...choice, thenBy: { ...by('text'), x: 1 } },
        'thenBy',
        'unknown_field',
        hidden,
      ],
      ['long text', { ...choice, thenBy: by('long_text') }, 'thenBy', 'not_groupable'],
      ['money', { ...choice, thenBy: by('money') }, 'thenBy', 'not_groupable'],
      ['a list', { ...choice, thenBy: by('multi_choice') }, 'thenBy', 'not_groupable'],
      ['a date-time', { ...choice, thenBy: by('date_time') }, 'thenBy', 'not_groupable'],
      ['the id', { ...choice, thenBy: { field: 'id' } }, 'thenBy', 'not_groupable'],
      [
        'a period of a text',
        { ...choice, thenBy: { ...by('text'), period: 'month' } },
        'thenBy',
        'not_groupable',
      ],
      [
        'no period',
        { ...choice, thenBy: { ...by('date'), period: 'decade' } },
        'thenBy',
        'not_groupable',
      ],
      // The first key decides before the second, a measure before both.
      [
        'both unknown',
        { ...COUNT, groupBy: { field: newId() }, thenBy: { field: newId() } },
        'groupBy',
        'unknown_field',
      ],
      ['no measure', { measures: [], thenBy: by('text') }, 'measures', 'invalid_measures'],
      // The first rollup measures the field and holds both keys.
      ['a hidden measure', measured, 'measures', 'unknown_field', noNumber],
    ];
    const run = async (q: unknown, deps: Deps, of = type) => {
      const sent: string[] = [];
      const store = storeOf(recordingDb(db, sent), of, deps);
      const refusal = await refusalOf(() =>
        store.totals({ typeId: type.id, ...(q as Query) } as TotalsQuery),
      );
      return { refusal, sent };
    };
    for (const [name, q, path, code, deps = {}] of cases) {
      const stored = await run(q, { ...deps, rollups: true, explainTotals: true });
      expect(stored, name).toEqual(await run(q, deps));
      expect(stored.sent, name).toEqual([]);
      expect(stored.refusal, name).toMatchObject({ issues: [{ path, code }] });
    }
    // Hidden and unknown cannot be told apart, and who sees the field is served.
    const seen = { ...choice, thenBy: by('text') };
    const option = { ...hidden, rollups: true };
    expect(await run(seen, option)).toEqual(
      await run({ ...choice, thenBy: { field: newId() } }, option),
    );
    await served(db, type, seen);
    await served(db, type, measured);

    // A stored computed second key that is still being calculated, though a rollup holds the field
    // from the time it was a plain one.
    const twice = newId();
    const withTwice = (more: Partial<FieldDef>): RecordTypeDef => ({
      ...type,
      fields: [...type.fields, { id: twice, key: 'twice', type: 'number', ...more }],
    });
    const plain = withTwice({});
    const rich = withTwice({ computed: { formula: 'number * 2' } });
    await inChange(db, (tx) =>
      tx.query(
        `insert into tenant.computed_fields (tenant_id, field_id, type_id, formula_hash, state)
         values ($1::uuid, $2::uuid, $3::uuid, $4, 'filling')`,
        [tx.tenantId, twice, rich.id, formulaHash(plansOf({ types: [rich] }), twice)],
      ),
    );
    await live(db, plain, definition(plain, { dims: [f('choice'), twice] }));
    const byTwice = { ...choice, thenBy: { field: twice } };
    await served(db, plain, byTwice);
    const waiting = await run(byTwice, { rollups: true, explainTotals: true }, rich);
    expect(waiting).toEqual(await run(byTwice, {}, rich));
    expect(waiting.refusal).toMatchObject({
      issues: [{ path: 'thenBy', code: 'field_not_ready' }],
    });
    // The state of the computed fields is read first, as without the option; nothing else is.
    expect(waiting.sent.filter((s) => !s.includes('tenant.computed_fields'))).toEqual([]);
  });

  it('thenby-policy: the own records of two people, and a condition on a hidden field that is a dimension: each gets their own live pairs', async () => {
    const q: Query = { measures: SUM, groupBy: by('choice'), thenBy: month };
    const mine = readers(when(OWN));
    const [ofA, ofB, nobody] = [
      await served(db, type, q, { ...mine, user: A }),
      await served(db, type, q, { ...mine, user: B }),
      await wentLive(db, type, q, { ...mine, user: null }),
    ];
    expect(pairs(ofA)).toEqual([
      ['todo', JAN, 3, 131],
      ['doing', FEB, 1, 16],
      [null, FEB, 1, 64],
    ]);
    expect(pairs(ofB)).toEqual([
      ['todo', JAN, 1, 4],
      ['done', FEB, 1, 8],
      ['done', null, 1, 32],
    ]);
    expect(pairs(nobody)).toEqual([]);

    const todo = readers(when(eq(f('choice'), 'todo')), [f('choice')]);
    const byText: Query = { measures: SUM, groupBy: by('text'), thenBy: month };
    expect(pairs(await served(db, type, byText, todo))).toEqual([
      ['a', JAN, 3, 133],
      ['b', JAN, 1, 2],
    ]);
    // The hidden field itself is refused as either key.
    const store = storeOf(db, type, { ...todo, rollups: true });
    for (const [path, keys] of [
      ['groupBy', { groupBy: by('choice'), thenBy: month }],
      ['thenBy', { groupBy: month, thenBy: by('choice') }],
    ] as const) {
      expect(
        await refusalOf(() => store.totals({ typeId: type.id, measures: SUM, ...keys })),
      ).toMatchObject({ issues: [{ path, code: 'unknown_field' }] });
    }
  });

  it('thenby-money: sums and averages per currency of each pair, with and without the counts', async () => {
    const q: Query = {
      groupBy: by('choice'),
      thenBy: month,
      measures: [
        { fn: 'count' },
        { fn: 'sum', field: f('money') },
        { fn: 'avg', field: f('money') },
      ],
    };
    expect(pairs(await served(db, type, q))).toEqual([
      // EUR: 10, 30 and 3: 43 / 3 is rounded to 14, and 14 × 3 is not the exact sum.
      ['todo', JAN, 4, [eur(43), usd(20)], [eur(14), usd(20)]],
      ['doing', FEB, 1, [eur(1)], [eur(1)]],
      ['done', FEB, 1, [usd(5)], [usd(5)]],
      ['done', null, 1, [], []],
      [null, FEB, 1, [eur(7)], [eur(7)]],
    ]);
    const one = (m: { amount: number }) => ({ ...m, count: 1 });
    const mean = (m: { amount: number }) => ({ ...m, count: 1, sum: m.amount });
    expect(pairs(await served(db, type, { ...q, moneyCounts: true }))).toEqual([
      [
        'todo',
        JAN,
        4,
        [{ ...eur(43), count: 3 }, one(usd(20))],
        [{ ...eur(14), count: 3, sum: 43 }, mean(usd(20))],
      ],
      ['doing', FEB, 1, [one(eur(1))], [mean(eur(1))]],
      ['done', FEB, 1, [one(usd(5))], [mean(usd(5))]],
      ['done', null, 1, [], []],
      [null, FEB, 1, [one(eur(7))], [mean(eur(7))]],
    ]);
  });

  it('thenby-kinds: a reference whose target is closed, a legal entity and a removed option as second key are stored; a computed field and a rule with `via` are live', async () => {
    // The person may read nothing of the target's type: the ids are what a live answer gives.
    const closed: Deps = {
      ...readers({ allow: true }),
      schema: { types: [type, target] },
    };
    const refusal = await refusalOf(() =>
      storeOf(db, type, closed).totals({ typeId: target.id, ...COUNT }),
    );
    expect(refusal).toMatchObject({ name: 'ForbiddenError' });
    const byReference = { ...COUNT, groupBy: by('choice'), thenBy: by('reference') };
    expect(pairs(await served(db, type, byReference, closed))).toEqual([
      ['todo', X, 2],
      ['todo', Y, 1],
      ['todo', null, 1],
      ['doing', Y, 1],
      ['done', X, 1],
      ['done', null, 1],
      [null, null, 1],
    ]);
    const byEntity = { ...COUNT, groupBy: by('choice'), thenBy: { field: entity.id } };
    expect(pairs(await served(db, type, byEntity))).toEqual([
      ['todo', NORTH, 1],
      ['todo', SOUTH, 2],
      ['todo', null, 1],
      ['doing', null, 1],
      ['done', NORTH, 1],
      ['done', null, 1],
      [null, null, 1],
    ]);
    // An option the records still hold and the type no longer offers.
    const fewer: RecordTypeDef = {
      ...type,
      fields: type.fields.map((x) =>
        x.key === 'choice' ? { ...x, options: x.options?.filter((o) => o.id !== 'doing') } : x,
      ),
    };
    const byChoice = { ...COUNT, groupBy: by('text'), thenBy: by('choice') };
    expect(pairs(await served(db, fewer, byChoice))).toEqual([
      ['a', 'todo', 3],
      ['a', 'done', 1],
      ['a', 'doing', 1],
      ['a', null, 1],
      ['b', 'todo', 1],
      ['b', 'done', 1],
    ]);
    // A rule `in` on the second key itself.
    const some = op('in', f('choice'), [{ value: 'todo' }, { value: 'done' }]);
    expect(pairs(await served(db, type, byChoice, readers(when(some))))).toEqual([
      ['a', 'todo', 3],
      ['a', 'done', 1],
      ['b', 'todo', 1],
      ['b', 'done', 1],
    ]);

    const via = { ...when(eq(f('choice'), 'todo')), via: [{ field: f('reference') }] };
    expect(await adviceOf(db, type, byChoice, readers(via as AccessRule))).toBe('scope');

    const twice: FieldDef = {
      id: newId(),
      key: 'twice',
      type: 'number',
      computed: { formula: 'number * 2' },
    };
    const rich: RecordTypeDef = { ...type, fields: [...type.fields, twice] };
    const hash = formulaHash(plansOf({ types: [rich] }), twice.id);
    await inChange(db, (tx) =>
      tx.query(
        `insert into tenant.computed_fields (tenant_id, field_id, type_id, formula_hash, state)
         values ($1::uuid, $2::uuid, $3::uuid, $4, 'ready')`,
        [tx.tenantId, twice.id, rich.id, hash],
      ),
    );
    const byTwice = { ...COUNT, groupBy: by('choice'), thenBy: { field: twice.id } };
    expect(await adviceOf(db, rich, byTwice)).toBe('group');
    // Nor from a rollup that holds the field, built while it was a plain one: its hash is the same.
    const plain: RecordTypeDef = {
      ...type,
      fields: [...type.fields, { id: twice.id, key: 'twice', type: 'number' }],
    };
    await live(db, plain, definition(plain, { dims: [f('choice'), twice.id] }));
    await served(db, plain, byTwice);
    expect(await adviceOf(db, rich, byTwice)).toBe('group');
    await served(db, rich, byChoice);
  });

  describe('the range of report blocks', () => {
    const OWN_FILTER = cond(eq(f('text'), 'in')) as Parameters<typeof rangeFilter>[4];
    /** The filter a block sends for March 2026. */
    const march = (key: 'date' | 'date_time', zone: string) =>
      rangeFilter(
        { id: f(key), type: key === 'date' ? 'date' : 'dateTime' },
        '2026-03-01',
        '2026-03-31',
        zone,
        OWN_FILTER,
      ) as Query['filter'];
    const instants = [
      '2026-02-28T18:29:59.999Z',
      '2026-02-28T18:30:00.000Z', // midnight in Kolkata
      '2026-02-28T22:59:59.999Z',
      '2026-02-28T23:00:00.000Z', // in Amsterdam, winter time
      '2026-03-01T04:59:59.999Z',
      '2026-03-01T05:00:00.000Z', // in New York, winter time
      '2026-03-29T01:30:00.000Z',
      '2026-03-31T18:29:59.999Z',
      '2026-03-31T18:30:00.000Z', // the end in Kolkata
      '2026-03-31T21:59:59.999Z',
      '2026-03-31T22:00:00.000Z', // in Amsterdam, summer time
      '2026-04-01T03:59:59.999Z',
      '2026-04-01T04:00:00.000Z', // in New York, summer time
    ];
    const days = ['2026-02-28', '2026-03-01', '2026-03-31', '2026-04-01'];
    let ranges: TenantDb;
    beforeAll(async () => {
      ranges = await tenantDb();
      // The numbers are powers of two: a sum says which records are in it.
      const rows = ['in', 'out'].flatMap((text) =>
        instants.map((date_time, i) =>
          record({
            text,
            date_time,
            choice: i % 2 === 0 ? 'todo' : 'done',
            number: 2 ** i,
            ...(days[i] ? { date: days[i] } : {}),
          }),
        ),
      );
      await putRecords(ranges, type, rows);
      for (const [dateField, grain] of [
        [f('date'), 'day'],
        [f('date_time'), 'hour'],
      ] as const) {
        const dims = [f('text'), f('choice')];
        await live(
          ranges,
          type,
          definition(type, { dateField, grain, dims, measures: [f('number')] }),
        );
      }
    }, 60_000);

    /** The query without a key, with one and with two. */
    const forms = (key: 'date' | 'date_time', zone: string): Query[] => {
      const q: Query = { measures: SUM, filter: march(key, zone) };
      const week = { field: f(key), period: 'week' } as const;
      return [
        q,
        { ...q, groupBy: by('choice') },
        { ...q, groupBy: week },
        { ...q, groupBy: week, thenBy: by('choice') },
        { ...q, groupBy: by('choice'), thenBy: { field: f(key), period: 'month' } },
      ];
    };
    /** The sum of the numbers over all groups. */
    const sumOf = (r: TotalsResult) => r.groups.reduce((n, g) => n + Number(g.values[1]), 0);

    it.each([
      ['date', 'Europe/Amsterdam', ['2026-03-01', '2026-04-01'], 2 + 4],
      [
        'date_time',
        'Europe/Amsterdam',
        ['2026-02-28T23:00:00.000Z', '2026-03-31T22:00:00.000Z'],
        8 + 16 + 32 + 64 + 128 + 256 + 512,
      ],
      [
        'date_time',
        'America/New_York',
        ['2026-03-01T05:00:00.000Z', '2026-04-01T04:00:00.000Z'],
        32 + 64 + 128 + 256 + 512 + 1024 + 2048,
      ],
    ] as const)(
      'thenby-range: a month of %s with the midnights of %s is stored, ungrouped, with one key and with two',
      async (key, zone, [from, to], sum) => {
        expect(march(key, zone)?.root).toEqual({
          op: 'and',
          args: [
            eq(f('text'), 'in'),
            op('gte', f(key), { value: from }),
            op('lt', f(key), { value: to }),
          ],
        });
        for (const q of forms(key, zone)) expect(sumOf(await served(ranges, type, q))).toBe(sum);
      },
    );

    it('thenby-range-live: midnights on the half hour (Asia/Kolkata) are computed live, with advice `filter`', async () => {
      for (const q of forms('date_time', 'Asia/Kolkata')) {
        expect(await adviceOf(ranges, type, q)).toBe('filter');
        expect(sumOf(await wentLive(ranges, type, q))).toBe(2 + 4 + 8 + 16 + 32 + 64 + 128);
      }
    });
  });

  describe('the limit of 1,000 pairs', () => {
    const q: Query = { ...COUNT, groupBy: by('choice'), thenBy: by('number') };
    /** `count` records, each its own pair: `done` below 500, `todo` from there. */
    const filled = async (count: number) => {
      const own = await tenantDb();
      await putRecords(
        own,
        type,
        Array.from({ length: count }, (_, number) =>
          record({ choice: number < 500 ? 'done' : 'todo', number }),
        ),
      );
      await live(own, type, definition(type, { dims: [f('choice'), f('number')] }));
      return own;
    };
    const numbered = (key: string, from: number, length: number) =>
      Array.from({ length }, (_, i) => [key, from + i, 1]);
    let over: TenantDb;
    beforeAll(async () => {
      over = await filled(TOTALS_GROUPS_MAX + 1);
    }, 60_000);

    it('thenby-limit: of 1,001 pairs the first 1,000 and `truncated`, of exactly 1,000 all, both stored', async () => {
      const cut = await served(over, type, q);
      expect(cut.truncated).toBe(true);
      expect(pairs(cut)).toEqual([...numbered('todo', 500, 501), ...numbered('done', 0, 499)]);
      const whole = await served(await filled(TOTALS_GROUPS_MAX), type, q);
      expect(whole.truncated).toBe(false);
      expect(pairs(whole)).toEqual([...numbered('todo', 500, 500), ...numbered('done', 0, 500)]);
    });

    it('thenby-live: the 1,000 pairs below a number are computed live: a range on a number is in no rollup', async () => {
      const below = { ...q, filter: cond(op('lt', f('number'), { value: 1000 })) };
      expect(await adviceOf(over, type, below)).toBe('filter');
      const r = await wentLive(over, type, below);
      expect([r.groups.length, r.truncated]).toEqual([TOTALS_GROUPS_MAX, false]);
    });
  });
});
