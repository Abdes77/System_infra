// TS9MS02: `matchRollup` (design part 32, 2.4 rules 1 to 5, 2.5, 2.9, 2.10, 2.12; spec Q32.12).
// Per check a passing and a failing case; every operator on a `date` field (grain `day`) and on a
// `dateTime` field (grain `hour`, whole and non-whole hours); every advice; invalid definitions;
// the advice order across candidates; the choice among usable rollups; `empty` on every grain.
import { describe, expect, it } from 'vitest';
import type { Measure, RecordTypeDef } from '../../src/contract.ts';
import {
  type Advice,
  type Constraints,
  defHash,
  definitionAllowed,
  type GroupKey,
  type MatchInput,
  matchRollup,
  mayBeStored,
  type RollupDef,
  type RollupPlan,
} from '../../src/rollup/index.ts';
import { allFieldsType } from './gen.ts';

const TYPE: RecordTypeDef = allFieldsType();
const F = (key: string): string => {
  const f = TYPE.fields.find((x) => x.key === key);
  if (!f) throw new Error(`no field ${key}`);
  return f.id;
};
const TEXT = F('f_text');
const CHOICE = F('f_choice');
const NUMBER = F('f_number');
const MONEY = F('f_money');
const DATE = F('f_date');
const DT = F('f_datetime');
const LONG = F('f_longtext');
const REF = F('f_reference');
const MULTI = F('f_multichoice');
const BOOL = F('f_boolean');

let next = 0;
/** A live rollup of TYPE with a correct definition hash (`defHash` overrides it). */
function rollup(def: Partial<RollupDef> = {}): RollupDef {
  next += 1;
  const base = {
    typeId: TYPE.id,
    dateField: null as string | null,
    grain: 'none' as RollupDef['grain'],
    dims: [] as string[],
    measures: [] as string[],
    ...def,
  };
  return {
    id: def.id ?? `0190a5e0-0000-7000-8000-${String(next).padStart(12, '0')}`,
    state: 'live',
    rowCount: 10,
    memberCount: 100,
    ...base,
    defHash: def.defHash ?? defHash(base, TYPE),
  };
}
const dayRollup = (def: Partial<RollupDef> = {}) =>
  rollup({ dateField: DATE, grain: 'day', dims: [CHOICE, TEXT], measures: [NUMBER], ...def });
const hourRollup = (def: Partial<RollupDef> = {}) =>
  rollup({ dateField: DT, grain: 'hour', dims: [CHOICE], measures: [NUMBER], ...def });

const COUNT: Measure[] = [{ fn: 'count' }];
function match(rollups: RollupDef[], q: Partial<MatchInput> = {}) {
  return matchRollup({
    type: TYPE,
    filter: null,
    read: null,
    groupKeys: [],
    measures: COUNT,
    rollups,
    unknownMembers: false,
    ...q,
  });
}
function planOf(r: ReturnType<typeof match>): RollupPlan {
  if (!('plan' in r)) throw new Error(`advice ${r.advice}, expected a plan`);
  return r.plan;
}
const adviceOf = (r: ReturnType<typeof match>): Advice | 'plan' =>
  'advice' in r ? r.advice : 'plan';

const set = (...values: (string | number | boolean)[]) => ({ kind: 'set' as const, values });
const range = (lo?: [string | number, boolean], hi?: [string | number, boolean]) => ({
  kind: 'range' as const,
  ...(lo ? { lo: { v: lo[0], incl: lo[1] } } : {}),
  ...(hi ? { hi: { v: hi[0], incl: hi[1] } } : {}),
});
const gt = (v: string | number) => range([v, false]);
const gte = (v: string | number) => range([v, true]);
const lt = (v: string | number) => range(undefined, [v, false]);
const lte = (v: string | number) => range(undefined, [v, true]);
const on = (ref: string, c: Constraints[string]): Constraints => ({ [ref]: c });
const day = (d: string) => `${d}T00:00:00.000Z`;

describe('candidates', () => {
  it('no rollup, a rollup of another type, or only disabled and failed ones: none', () => {
    expect(match([])).toEqual({ advice: 'none' });
    expect(match([rollup({ typeId: '0190a5e0-0000-7000-8000-0000000009ff' })])).toEqual({
      advice: 'none',
    });
    expect(match([rollup({ state: 'disabled' }), rollup({ state: 'failed' })])).toEqual({
      advice: 'none',
    });
  });

  it('a live rollup of the type with no condition, no group and a count: a plan', () => {
    const r = rollup();
    expect(match([r])).toEqual({
      plan: { rollup: r, dimSets: [], groups: [], measures: [{ fn: 'count' }] },
    });
  });
});

describe('the definition is checked against the current type', () => {
  const cases: [string, Partial<RollupDef>, Advice][] = [
    ['a non-groupable dimension (long text)', { dims: [LONG] }, 'group'],
    ['a non-groupable dimension (multi choice)', { dims: [MULTI] }, 'group'],
    ['a non-groupable dimension (date-time)', { dims: [DT] }, 'group'],
    ['a non-groupable dimension (money)', { dims: [MONEY] }, 'group'],
    ['the id as a dimension', { dims: ['id'] }, 'group'],
    ['a dimension the type lacks', { dims: ['0190a5e0-0000-7000-8000-00000000ffff'] }, 'group'],
    ['five dimensions', { dims: [TEXT, CHOICE, NUMBER, BOOL, REF] }, 'group'],
    ['grain day on a date-time field', { dateField: DT, grain: 'day' }, 'group'],
    ['grain hour on a date field', { dateField: DATE, grain: 'hour' }, 'group'],
    ['grain none with a date field', { dateField: DATE, grain: 'none' }, 'group'],
    ['grain day without a date field', { dateField: null, grain: 'day' }, 'group'],
    ['an unknown grain', { dateField: DATE, grain: 'week' as RollupDef['grain'] }, 'group'],
    ['a date field the type lacks', { dateField: 'closedAt', grain: 'hour' }, 'group'],
    ['a non-totalable measured field (text)', { measures: [TEXT] }, 'measure'],
    ['a non-totalable measured field (date)', { measures: [DATE] }, 'measure'],
    ['a measured field the type lacks', { measures: ['nope'] }, 'measure'],
    ['eleven measured fields', { measures: Array(11).fill(NUMBER) }, 'measure'],
  ];
  for (const [name, def, advice] of cases) {
    it(`${name}: ${advice}, never a plan`, () => {
      expect(match([rollup(def)])).toEqual({ advice });
    });
  }

  it('valid: system fields as dimension and date field, money and version measured', () => {
    const r = rollup({
      dims: ['ownerId', CHOICE, REF, BOOL],
      dateField: 'createdAt',
      grain: 'hour',
      measures: [MONEY, NUMBER, 'version'],
    });
    expect(adviceOf(match([r]))).toBe('plan');
  });
});

describe('a condition that is not reducible', () => {
  it('read unmappable: scope; filter unmappable: filter; read first', () => {
    const r = dayRollup();
    expect(match([r], { read: 'unmappable' })).toEqual({ advice: 'scope' });
    expect(match([r], { filter: 'unmappable' })).toEqual({ advice: 'filter' });
    expect(match([r], { read: 'unmappable', filter: 'unmappable' })).toEqual({ advice: 'scope' });
  });
});

describe('rule 1: every set is on a dimension (or the days of grain day)', () => {
  it('sets on dimensions: dimSets by dimension position', () => {
    const r = rollup({ dims: [TEXT, NUMBER, CHOICE] });
    const p = planOf(
      match([r], {
        filter: { [CHOICE]: set('done', 'todo'), [TEXT]: set('acme') },
        read: on(NUMBER, set(1, 3)),
      }),
    );
    expect(p.dimSets).toEqual([
      { dim: 1, values: ['acme'] },
      { dim: 2, values: [1, 3] },
      { dim: 3, values: ['done', 'todo'] },
    ]);
    expect(p.buckets).toBeUndefined();
  });

  it('the read and the filter on one dimension: their intersection', () => {
    const r = rollup({ dims: [CHOICE] });
    const p = planOf(
      match([r], { read: on(CHOICE, set('doing', 'done')), filter: on(CHOICE, set('done')) }),
    );
    expect(p.dimSets).toEqual([{ dim: 1, values: ['done'] }]);
  });

  it('a set on a field that is no dimension: named by the side that holds it', () => {
    const r = rollup({ dims: [CHOICE] });
    expect(match([r], { filter: on(TEXT, set('acme')) })).toEqual({ advice: 'filter' });
    expect(match([r], { read: on(TEXT, set('acme')) })).toEqual({ advice: 'scope' });
    expect(match([r], { read: on(TEXT, set('acme', 'b')), filter: on(TEXT, set('acme')) })).toEqual(
      { advice: 'scope' },
    );
    expect(match([r], { read: on('ownerId', set('x')), filter: on(TEXT, set('b')) })).toEqual({
      advice: 'scope',
    });
  });

  it('a set within a range on a non-dimension: the set is the failing atom', () => {
    const r = rollup({ dims: [CHOICE] });
    expect(match([r], { read: on(NUMBER, gt(0)), filter: on(NUMBER, set(1, 3)) })).toEqual({
      advice: 'filter',
    });
    expect(match([r], { read: on(NUMBER, set(1, 3)), filter: on(NUMBER, gt(0)) })).toEqual({
      advice: 'scope',
    });
  });
});

describe('rule 2 on a date field, grain day', () => {
  const r = dayRollup();
  const cases: [string, Constraints[string], RollupPlan['buckets']][] = [
    ['eq', set('2026-03-15'), { days: [day('2026-03-15')] }],
    ['in', set('2025-12-31', '2026-03-15'), { days: [day('2025-12-31'), day('2026-03-15')] }],
    ['gt (from the next day)', gt('2026-03-15'), { from: day('2026-03-16') }],
    ['gte', gte('2026-03-15'), { from: day('2026-03-15') }],
    ['lt', lt('2026-03-15'), { to: day('2026-03-15') }],
    ['lte (to the next day)', lte('2026-03-15'), { to: day('2026-03-16') }],
    ['gt at a year end', gt('2025-12-31'), { from: day('2026-01-01') }],
    ['lte at a year end', lte('0099-12-31'), { to: day('0100-01-01') }],
    ['gte below year 100', gte('0050-03-01'), { from: day('0050-03-01') }],
    ['lt 0001-01-01', lt('0001-01-01'), { to: day('0001-01-01') }],
    ['lte 9999-12-31 (open: no later day)', lte('9999-12-31'), {}],
    ['gt 0001-01-01', gt('0001-01-01'), { from: day('0001-01-02') }],
    [
      'both ends',
      range(['2026-02-28', false], ['2026-03-01', true]),
      { from: day('2026-03-01'), to: day('2026-03-02') },
    ],
    ['a leap day', gt('2024-02-28'), { from: day('2024-02-29') }],
  ];
  for (const [name, c, buckets] of cases) {
    it(`${name}`, () => {
      const p = planOf(match([r], { filter: on(DATE, c) }));
      expect(p.buckets).toEqual(buckets);
      expect(p.empty).toBeUndefined();
    });
  }

  it('gt 9999-12-31: no date can follow, the plan is empty', () => {
    const p = planOf(match([r], { filter: on(DATE, gt('9999-12-31')) }));
    expect(p.empty).toBe(true);
    expect(p.buckets).toBeUndefined();
    expect(p.dimSets).toEqual([]);
  });

  it('a range on a field that is not the date field fails, even on a dimension', () => {
    const r2 = dayRollup({ dims: [CHOICE, NUMBER] });
    expect(match([r2], { filter: on(NUMBER, gt(3)) })).toEqual({ advice: 'filter' });
    expect(match([r2], { read: on(NUMBER, lte(3)) })).toEqual({ advice: 'scope' });
  });

  it('a value that is no date fails', () => {
    expect(match([r], { filter: on(DATE, gt('2026-02-30')) })).toEqual({ advice: 'filter' });
    expect(match([r], { filter: on(DATE, set('acme')) })).toEqual({ advice: 'filter' });
  });

  it('the date field of grain none takes no range and no set', () => {
    const none = rollup({ dims: [CHOICE] });
    expect(match([none], { filter: on(DATE, gte('2026-03-15')) })).toEqual({
      advice: 'filter',
    });
    expect(match([none], { filter: on(DATE, set('2026-03-15')) })).toEqual({ advice: 'filter' });
  });

  it('a date field that is also a dimension: a set on it is a dimension set', () => {
    const both = dayRollup({ dims: [DATE] });
    const p = planOf(match([both], { filter: on(DATE, set('2026-03-15')) }));
    expect(p.dimSets).toEqual([{ dim: 1, values: ['2026-03-15'] }]);
    expect(p.buckets).toBeUndefined();
  });
});

describe('rule 2 on a date-time field, grain hour', () => {
  const r = hourRollup();
  const H10 = '2026-03-15T10:00:00.000Z';
  const H1030 = '2026-03-15T10:30:00.000Z';
  const cases: [string, Constraints[string], RollupPlan['buckets'] | 'filter'][] = [
    ['gte a whole hour', gte(H10), { from: H10 }],
    ['gte a non-whole hour', gte(H1030), 'filter'],
    ['gte a whole minute that is no whole hour', gte('2026-03-15T10:01:00.000Z'), 'filter'],
    ['gte off by a millisecond', gte('2026-03-15T10:00:00.001Z'), 'filter'],
    ['lt a whole hour', lt(H10), { to: H10 }],
    ['lt a non-whole hour', lt(H1030), 'filter'],
    ['gt a whole hour', gt(H10), 'filter'],
    ['gt a non-whole hour', gt(H1030), 'filter'],
    ['lte a whole hour', lte(H10), 'filter'],
    ['lte a non-whole hour', lte(H1030), 'filter'],
    ['eq a whole hour', set(H10), 'filter'],
    ['in whole hours', set(H10, '2026-03-15T11:00:00.000Z'), 'filter'],
    [
      'gte and lt',
      range([H10, true], ['2026-03-15T12:00:00.000Z', false]),
      { from: H10, to: '2026-03-15T12:00:00.000Z' },
    ],
    ['gte below year 100', gte('0050-01-01T00:00:00.000Z'), { from: '0050-01-01T00:00:00.000Z' }],
    ['lt the last hour', lt('9999-12-31T23:00:00.000Z'), { to: '9999-12-31T23:00:00.000Z' }],
    ['a time without milliseconds', gte('2026-03-15T10:00:00Z'), 'filter'],
  ];
  for (const [name, c, expected] of cases) {
    it(`${name}`, () => {
      const out = match([r], { filter: on(DT, c) });
      if (expected === 'filter') expect(out).toEqual({ advice: 'filter' });
      else expect(planOf(out).buckets).toEqual(expected);
    });
  }

  it('A10: filter gt 09:00 and read gte 10:00 give a plan from 10:00', () => {
    const p = planOf(
      match([r], { filter: on(DT, gt('2026-03-15T09:00:00.000Z')), read: on(DT, gte(H10)) }),
    );
    expect(p.buckets).toEqual({ from: H10 });
  });

  it('the side of the surviving bound is named', () => {
    // The filter's `gt` survives: filter.
    expect(
      match([r], {
        read: on(DT, gte('2026-03-15T08:00:00.000Z')),
        filter: on(DT, gt('2026-03-15T09:00:00.000Z')),
      }),
    ).toEqual({ advice: 'filter' });
    // The read's `gt` survives: scope.
    expect(
      match([r], {
        read: on(DT, gt('2026-03-15T09:00:00.000Z')),
        filter: on(DT, gte('2026-03-15T08:00:00.000Z')),
      }),
    ).toEqual({ advice: 'scope' });
    // A tie: the exclusive end (the filter's) survives.
    expect(match([r], { read: on(DT, gte(H10)), filter: on(DT, gt(H10)) })).toEqual({
      advice: 'filter',
    });
    // Both give the same failing bound: scope.
    expect(match([r], { read: on(DT, gt(H10)), filter: on(DT, gt(H10)) })).toEqual({
      advice: 'scope',
    });
    // One end each fails: scope.
    expect(
      match([r], { read: on(DT, lte('2026-03-15T12:00:00.000Z')), filter: on(DT, gt(H1030)) }),
    ).toEqual({
      advice: 'scope',
    });
    // The read's end is aligned, the filter's other end is not: filter.
    expect(match([r], { read: on(DT, gte(H10)), filter: on(DT, lte(H1030)) })).toEqual({
      advice: 'filter',
    });
  });
});

describe('rule 3: group keys', () => {
  const r = dayRollup();
  const g = (groupKeys: GroupKey[], rr: RollupDef = r) => match([rr], { groupKeys });

  it('a dimension, the date field by a period, the day key; in query order', () => {
    expect(planOf(g([{ field: TEXT }])).groups).toEqual([{ dim: 2 }]);
    expect(planOf(g([{ field: DATE, period: 'month' }, { field: CHOICE }])).groups).toEqual([
      { bucket: 'month' },
      { dim: 1 },
    ]);
    expect(planOf(g([{ field: DATE }])).groups).toEqual([{ bucket: 'day-key' }]);
    expect(planOf(g([{ field: DT, period: 'week' }], hourRollup())).groups).toEqual([
      { bucket: 'week' },
    ]);
  });

  it('two keys pass, three fail', () => {
    expect(adviceOf(g([{ field: TEXT }, { field: CHOICE }]))).toBe('plan');
    expect(g([{ field: TEXT }, { field: CHOICE }, { field: DATE, period: 'year' }])).toEqual({
      advice: 'group',
    });
  });

  it('fails: a field that is no dimension, a dimension with a period, a bad period', () => {
    expect(g([{ field: NUMBER }])).toEqual({ advice: 'group' });
    expect(g([{ field: CHOICE, period: 'month' }])).toEqual({ advice: 'group' });
    expect(g([{ field: DATE, period: 'decade' as GroupKey['period'] }])).toEqual({
      advice: 'group',
    });
    expect(g([{ field: 'id' }])).toEqual({ advice: 'group' });
  });

  it('the date-time field without a period on grain hour fails; grain none takes no period', () => {
    expect(g([{ field: DT }], hourRollup())).toEqual({ advice: 'group' });
    expect(g([{ field: DATE, period: 'day' }], rollup({ dims: [CHOICE] }))).toEqual({
      advice: 'group',
    });
  });

  it('unknown members always fail', () => {
    expect(match([r], { unknownMembers: true })).toEqual({ advice: 'group' });
  });
});

describe('rule 4: measures', () => {
  const r = dayRollup({ measures: [NUMBER, MONEY] });
  it('sum and avg of measured fields, a count without any', () => {
    const measures: Measure[] = [
      { fn: 'sum', field: MONEY },
      { fn: 'count' },
      { fn: 'avg', field: NUMBER },
    ];
    expect(planOf(match([r], { measures })).measures).toEqual(measures);
    expect(adviceOf(match([dayRollup({ measures: [] })]))).toBe('plan');
  });
  it('a field that is not measured fails', () => {
    expect(match([r], { measures: [{ fn: 'avg', field: 'version' }] })).toEqual({
      advice: 'measure',
    });
    expect(
      match([dayRollup({ measures: [] })], { measures: [{ fn: 'sum', field: NUMBER }] }),
    ).toEqual({
      advice: 'measure',
    });
  });
});

describe('empty: the read and the filter can match no record', () => {
  const contradict = {
    read: on(CHOICE, set('done')),
    filter: on(CHOICE, set('todo')),
  };
  it.each([
    ['day', dayRollup()],
    ['hour', hourRollup()],
    ['none', rollup({ dims: [CHOICE] })],
  ])('grain %s: a plan with empty, without dimension sets or buckets', (_g, r) => {
    const p = planOf(match([r], contradict));
    expect(p).toEqual({
      rollup: r,
      empty: true,
      dimSets: [],
      groups: [],
      measures: [{ fn: 'count' }],
    });
  });

  it('rules 1 and 2 are skipped: an empty set on any field, aligned or not', () => {
    const r = rollup({ dims: [CHOICE] });
    expect(planOf(match([r], { filter: on(TEXT, set()) })).empty).toBe(true);
    expect(
      planOf(
        match([r], { read: on(DT, gt('2026-03-15T10:30:00.000Z')), filter: on(NUMBER, set()) }),
      ).empty,
    ).toBe(true);
  });

  it('rules 3 and 4 still apply to an empty plan, and so do read and filter not reducible', () => {
    const r = rollup({ dims: [CHOICE] });
    expect(match([r], { ...contradict, groupKeys: [{ field: TEXT }] })).toEqual({
      advice: 'group',
    });
    expect(match([r], { ...contradict, measures: [{ fn: 'sum', field: NUMBER }] })).toEqual({
      advice: 'measure',
    });
    expect(match([r], { read: 'unmappable', filter: on(CHOICE, set()) })).toEqual({
      advice: 'scope',
    });
  });

  it('a building rollup gives preparing, not an empty plan', () => {
    expect(match([rollup({ dims: [CHOICE], state: 'building' })], contradict)).toEqual({
      advice: 'preparing',
    });
  });
});

describe('rule 5 and the advice order', () => {
  it('building: preparing; a stale definition hash: preparing; behind: behind', () => {
    expect(match([dayRollup({ state: 'building' })])).toEqual({ advice: 'preparing' });
    expect(match([dayRollup({ defHash: '0'.repeat(64) })])).toEqual({ advice: 'preparing' });
    const r = dayRollup();
    expect(match([r], { behind: [r.id] })).toEqual({ advice: 'behind' });
    expect(adviceOf(match([r], { behind: ['other'] }))).toBe('plan');
  });

  it('a schema change (a dimension changes its type) stops the rollup at once', () => {
    const r = dayRollup();
    const changed: RecordTypeDef = {
      ...TYPE,
      fields: TYPE.fields.map((f) => (f.id === TEXT ? { ...f, type: 'email' } : f)),
    };
    expect(
      matchRollup({
        type: changed,
        filter: null,
        read: null,
        groupKeys: [],
        measures: COUNT,
        rollups: [r],
        unknownMembers: false,
      }),
    ).toEqual({ advice: 'preparing' });
  });

  it('a failing rule wins over the state of the same rollup', () => {
    expect(match([dayRollup({ state: 'building' })], { filter: on(NUMBER, gt(1)) })).toEqual({
      advice: 'filter',
    });
  });

  const order: Advice[] = ['preparing', 'behind', 'scope', 'filter', 'group', 'measure'];
  /** A rollup and a query part that give `advice`. */
  function giving(advice: Advice): { r: RollupDef; behind?: string[] } {
    switch (advice) {
      case 'preparing':
        return {
          r: rollup({ dims: [CHOICE, NUMBER, TEXT], measures: [NUMBER], state: 'building' }),
        };
      case 'behind': {
        const r = rollup({ dims: [CHOICE, NUMBER, TEXT], measures: [NUMBER] });
        return { r, behind: [r.id] };
      }
      case 'scope':
        return { r: rollup({ dims: [] }) };
      case 'filter':
        return { r: rollup({ dims: [CHOICE] }) };
      case 'group':
        return { r: rollup({ dims: [CHOICE, TEXT] }) };
      default:
        return { r: rollup({ dims: [CHOICE, NUMBER, TEXT], measures: [MONEY] }) };
    }
  }
  // The query: read on CHOICE, filter on TEXT, group by NUMBER, sum of NUMBER.
  const query: Partial<MatchInput> = {
    read: on(CHOICE, set('done')),
    filter: on(TEXT, set('acme')),
    groupKeys: [{ field: NUMBER }],
    measures: [{ fn: 'sum', field: NUMBER }],
  };
  it('each advice alone', () => {
    for (const a of order) {
      const { r, behind } = giving(a);
      expect(match([r], { ...query, ...(behind ? { behind } : {}) }), a).toEqual({ advice: a });
    }
  });
  it('across two candidates the earliest advice wins, in either order', () => {
    for (let i = 0; i < order.length; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const a = giving(order[i] as Advice);
        const b = giving(order[j] as Advice);
        const behind = [...(a.behind ?? []), ...(b.behind ?? [])];
        for (const rollups of [
          [a.r, b.r],
          [b.r, a.r],
        ]) {
          expect(match(rollups, { ...query, behind }), `${order[i]} ${order[j]}`).toEqual({
            advice: order[i],
          });
        }
      }
    }
  });
  it('a usable candidate wins over every advice', () => {
    const ok = rollup({ dims: [CHOICE, NUMBER, TEXT], measures: [NUMBER] });
    const others = order.map((a) => giving(a));
    const behind = others.flatMap((o) => o.behind ?? []);
    const p = planOf(match([...others.map((o) => o.r), ok], { ...query, behind }));
    expect(p.rollup).toBe(ok);
    expect(p.dimSets).toEqual([
      { dim: 1, values: ['done'] },
      { dim: 3, values: ['acme'] },
    ]);
    expect(p.groups).toEqual([{ dim: 2 }]);
    expect(p.measures).toEqual([{ fn: 'sum', field: NUMBER }]);
  });
});

describe('the choice among usable rollups', () => {
  it('fewest dimensions, then fewest measures, then smallest id', () => {
    const a = rollup({ id: 'c', dims: [CHOICE, TEXT], measures: [] });
    const b = rollup({ id: 'b', dims: [CHOICE], measures: [NUMBER, MONEY] });
    const c = rollup({ id: 'z', dims: [CHOICE], measures: [NUMBER] });
    const d = rollup({ id: 'a', dims: [CHOICE], measures: [MONEY] });
    const q = { filter: on(CHOICE, set('done')) };
    expect(planOf(match([a, b, c, d], q)).rollup).toBe(d);
    expect(planOf(match([a, b, c], q)).rollup).toBe(c);
    expect(planOf(match([a, b], q)).rollup).toBe(b);
    expect(planOf(match([d, c, b, a], q)).rollup).toBe(d);
  });

  it('the smaller one is chosen only among usable ones', () => {
    const small = rollup({ dims: [], state: 'building' });
    const big = rollup({ dims: [CHOICE, TEXT] });
    expect(planOf(match([small, big])).rollup).toBe(big);
  });
});

describe('a computed field is in no stored totals', () => {
  /** TYPE while the fields of `ids` have a formula; the hash of a definition stays the same. */
  const computedType = (...ids: string[]): RecordTypeDef => ({
    ...TYPE,
    fields: TYPE.fields.map((f) =>
      ids.includes(f.id) ? { ...f, computed: { formula: '1', stored: true } } : f,
    ),
  });
  const cases: [string, string, () => RollupDef, Advice][] = [
    ['dimension', CHOICE, () => rollup({ dims: [CHOICE] }), 'group'],
    ['date field of days', DATE, () => dayRollup(), 'group'],
    ['date field of hours', DT, () => hourRollup(), 'group'],
    ['measured field', NUMBER, () => rollup({ measures: [NUMBER] }), 'measure'],
    ['measured money field', MONEY, () => rollup({ measures: [MONEY] }), 'measure'],
  ];
  for (const [name, ref, build, advice] of cases) {
    it(`computed-refused: as ${name}: ${advice}, never a plan, and not allowed`, () => {
      const r = build();
      const type = computedType(ref);
      expect(defHash(r, type)).toBe(r.defHash);
      expect(adviceOf(match([r]))).toBe('plan');
      expect(definitionAllowed(r, TYPE)).toBe(true);
      expect(match([r], { type })).toEqual({ advice });
      expect(definitionAllowed(r, type)).toBe(false);
    });
  }

  it('computed-refused: as scope field of the read rule: group with it, scope without it', () => {
    const type = computedType(CHOICE);
    const read = on(CHOICE, set('a'));
    const withIt = rollup({ dims: [CHOICE] });
    const without = rollup({ dims: [TEXT] });
    expect(adviceOf(match([withIt], { read }))).toBe('plan');
    expect(match([withIt], { type, read })).toEqual({ advice: 'group' });
    expect(match([without], { type, read })).toEqual({ advice: 'scope' });
  });

  it('computed-refused: as filter field: group with it, filter without it', () => {
    const type = computedType(CHOICE);
    const filter = on(CHOICE, set('a'));
    const withIt = rollup({ dims: [CHOICE] });
    const without = rollup({ dims: [TEXT] });
    expect(adviceOf(match([withIt], { filter }))).toBe('plan');
    expect(match([withIt], { type, filter })).toEqual({ advice: 'group' });
    expect(match([without], { type, filter })).toEqual({ advice: 'filter' });
  });

  it('a system field and a plain field may be stored; a computed or unknown one may not', () => {
    const type = computedType(NUMBER);
    expect(
      ['id', 'ownerId', 'createdAt', 'version', TEXT].map((f) => mayBeStored(type, f)),
    ).toEqual([true, true, true, true, true]);
    expect([NUMBER, 'nope'].map((f) => mayBeStored(type, f))).toEqual([false, false]);
  });
});
