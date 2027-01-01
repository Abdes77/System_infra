// @vitest-environment node
// The rules of `policy.ts`: each table is written out by hand, and `fast-check` with a fixed seed holds what
// must be true whatever is given.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type {
  FactValue,
  GoalRules,
  Key,
  LimitSpec,
  Mode,
  Origin,
  StaffLimits,
  Verdict,
} from '../src/index.ts';
import {
  applyRefusal,
  checkFacts,
  ENGINE_LIMITS,
  engineLimitsHold,
  heldTo,
  leftToStaff,
  limitsComplete,
  mayFinish,
  missingCodes,
  modeInForce,
  recheckEffect,
  refusalsToJudge,
  touchEffect,
  valueFaults,
  withEngineValues,
} from '../src/index.ts';

const SEED = { seed: 4303, numRuns: 1000 };
/** Anything a caller may hand over instead of what the type says. */
const junk = [undefined, null, Number.NaN, 0, 1, '', 'constructor', '__proto__', true, {}, []];
const holes = <T>(length: number) => new Array<T>(length);
/** `value` as if it were of the wanted type. */
const as = <T>(value: unknown) => value as T;

describe('modeInForce', () => {
  const STORED = [null, 'staff_first', 'ai_applies'] as const;
  // Per row: own none, staff_first, ai_applies; within each: family none, staff_first, ai_applies.
  // S: staff_first, A: ai_applies.
  it.each([
    [false, true, 'SSA SSS AAA'],
    [true, true, 'ASA SSS AAA'],
    [false, false, 'SSS SSS SSS'],
    [true, false, 'SSS SSS SSS'],
  ])('isAutomation %s, complete %s: %s', (isAutomation, complete, row) => {
    const got = STORED.map((own) =>
      STORED.map((family) =>
        modeInForce({ own, family, isAutomation, complete }) === 'ai_applies' ? 'A' : 'S',
      ).join(''),
    ).join(' ');
    expect(got).toBe(row);
  });

  it('counts anything but the two words as none stored', () => {
    for (const other of junk) {
      const own = as<Mode>(other);
      const rest = { isAutomation: false, complete: true };
      expect(modeInForce({ own, family: 'ai_applies', ...rest })).toBe('ai_applies');
      expect(modeInForce({ own, family: own, ...rest })).toBe('staff_first');
    }
  });

  it('takes only true for complete and for an automation', () => {
    for (const other of junk.filter((value) => value !== true)) {
      const flag = as<boolean>(other);
      const open = {
        own: 'ai_applies',
        family: 'ai_applies',
        isAutomation: true,
      } as const;
      expect(modeInForce({ ...open, complete: flag })).toBe('staff_first');
      const none = { own: null, family: null, complete: true };
      expect(modeInForce({ ...none, isAutomation: flag })).toBe('staff_first');
    }
    expect(modeInForce(as({}))).toBe('staff_first');
  });

  it('never gives ai_applies for an incomplete list, whatever is stored', async () => {
    await fc.assert(
      fc.property(fc.anything(), fc.anything(), fc.anything(), (own, family, isAutomation) => {
        const input = { own, family, isAutomation, complete: false };
        expect(modeInForce(as(input))).toBe('staff_first');
      }),
      SEED,
    );
  });
});

const NUMBER: LimitSpec = {
  code: 'cap',
  kind: 'never',
  act: 'price.set',
  fact: 'amount',
  op: 'at_most',
  value: { staff: true, type: 'number', min: 10, max: 20 },
};
const SWITCH: LimitSpec = {
  ...NUMBER,
  code: 'sw',
  value: { staff: true, type: 'switch' },
};
const LIST: LimitSpec = {
  ...NUMBER,
  code: 'ls',
  value: { staff: true, type: 'list' },
};
const PRICE: LimitSpec = {
  ...NUMBER,
  code: 'floor',
  value: { staff: true, type: 'number', per: 'currency' },
};
const FIXED: LimitSpec = { ...NUMBER, code: 'fix', value: { fixed: 1 } };
const SPECS = [NUMBER, SWITCH, LIST, PRICE, FIXED];

describe('valueFaults', () => {
  const faults = (values: Record<string, unknown>, specs: readonly LimitSpec[] = SPECS) =>
    valueFaults(specs, as(values));

  it('accepts a well formed list, both bounds included', () => {
    expect(faults({ cap: 10, sw: false, ls: [], 'floor:EUR': -1, 'floor:SEK': 0 })).toEqual([]);
    expect(faults({ cap: 20, ls: ['a'] })).toEqual([]);
    expect(faults({})).toEqual([]);
  });

  it.each([
    ['nothing', 1],
    ['fix', 1],
    ['floor', 1],
    ['floor:eur', 1],
    ['floor:EURO', 1],
    ['floor:EU', 1],
    ['floor:', 1],
    ['cap:EUR', 15],
    ['constructor', 1],
    ['__proto__', 1],
  ])('unknown_code: %s', (key, value) => {
    const values = Object.fromEntries([[key, value]]);
    expect(faults(values)).toEqual([{ path: key, code: 'unknown_code' }]);
  });

  it.each([
    ['cap', '15'],
    ['cap', 15.5],
    ['cap', Number.NaN],
    ['cap', undefined],
    ['cap', null],
    ['floor:EUR', true],
    ['sw', 1],
    ['sw', 'true'],
    ['ls', 'a'],
    ['ls', [1]],
    ['ls', holes<string>(2)],
  ])('wrong_type: %s = %j', (key, value) => {
    expect(faults({ [key]: value })).toEqual([{ path: key, code: 'wrong_type' }]);
  });

  it('below_min and above_max', () => {
    expect(faults({ cap: 9 })).toEqual([{ path: 'cap', code: 'below_min' }]);
    expect(faults({ cap: 21 })).toEqual([{ path: 'cap', code: 'above_max' }]);
  });

  it('refuses a bound that cannot be compared with', () => {
    const broken = {
      ...NUMBER,
      value: { staff: true, type: 'number', min: Number.NaN },
    };
    expect(faults({ cap: 15 }, [as(broken)])).toEqual([{ path: 'cap', code: 'below_min' }]);
  });

  it('judges a value by every limit of its code', () => {
    const narrow: LimitSpec = {
      ...NUMBER,
      value: { staff: true, type: 'number', max: 12 },
    };
    expect(faults({ cap: 15 }, [NUMBER, narrow])).toEqual([{ path: 'cap', code: 'above_max' }]);
  });

  it('takes no value for a limit that is fixed, also when it names a type for staff', () => {
    const both: LimitSpec = { ...NUMBER, value: { fixed: 1, staff: true, type: 'number' } };
    expect(faults({ cap: 1 }, [both])).toEqual([{ path: 'cap', code: 'unknown_code' }]);
  });

  it('accepts only the key the checks read', () => {
    for (const key of ['EUR', ':EUR', 'floor::EUR', 'floor:EUR:EUR', 'floor:EUR\n', 'Floor:EUR']) {
      expect(faults({ [key]: 1 })).toEqual([{ path: key, code: 'unknown_code' }]);
    }
    const values = { 'floor:EUR': 1 };
    expect(faults(values)).toEqual([]);
    expect(missingCodes([PRICE], values, ['EUR'])).toEqual([]);
  });

  it('reads own members only', () => {
    expect(faults(Object.create({ nothing: 1 }))).toEqual([]);
  });

  it('knows no key with a list of holes, and throws for what is no list of values', () => {
    expect(faults({ cap: 15 }, holes<LimitSpec>(3))).toEqual([
      { path: 'cap', code: 'unknown_code' },
    ]);
    for (const other of [undefined, null, 1, 'cap', [], true]) {
      expect(() => valueFaults(SPECS, as(other))).toThrow(TypeError);
    }
  });

  it('accepts no key that missingCodes still names', async () => {
    const code = fc.constantFrom('cap', 'sw', 'ls', 'floor', 'constructor');
    const key = code.chain((c) => fc.constantFrom(c, `${c}:EUR`, `${c}:SEK`, `${c}:eur`));
    const value: fc.Arbitrary<FactValue> = fc.oneof(
      fc.integer({ min: 0, max: 30 }),
      fc.boolean(),
      fc.array(fc.constantFrom('a', 'b'), { maxLength: 2 }),
      fc.constantFrom('a', 1.5, Number.NaN),
    );
    await fc.assert(
      fc.property(
        fc.subarray([...SPECS, ...ENGINE_LIMITS]),
        fc.dictionary(key, value, { maxKeys: 8 }),
        fc.subarray(['EUR', 'SEK']),
        (specs, values, currencies) => {
          const faulty = new Set(valueFaults(specs, values).map((fault) => fault.path));
          const missing = missingCodes(specs, values, currencies);
          for (const accepted of Object.keys(values).filter((name) => !faulty.has(name))) {
            expect(missing).not.toContain(accepted);
          }
        },
      ),
      SEED,
    );
  });
});

describe('ENGINE_LIMITS and withEngineValues', () => {
  const list = (values: Record<string, FactValue>): StaffLimits => ({
    rev: 3,
    values,
    complete: false,
  });
  const stage = (values: Record<string, FactValue>, share: number) =>
    checkFacts(
      ENGINE_LIMITS,
      withEngineValues(list(values)),
      'test.stage',
      { challengersShare: share },
      { waived: [] },
    );
  const start = (values: Record<string, FactValue>, openTests: number) =>
    checkFacts(
      ENGINE_LIMITS,
      withEngineValues(list(values)),
      'test.start',
      { openTests },
      { waived: [] },
    );

  it('are the two limits, and nothing can change them', () => {
    const value = { staff: true, type: 'number', min: 1 };
    expect(ENGINE_LIMITS).toEqual([
      {
        code: 'test_share_most',
        kind: 'most',
        act: 'test.stage',
        fact: 'challengersShare',
        op: 'at_most',
        value: { ...value, max: 5000, suggested: 2000 },
      },
      {
        code: 'tests_at_once_most',
        kind: 'most',
        act: 'test.start',
        fact: 'openTests',
        op: 'at_most',
        value: { ...value, max: 100, suggested: 3 },
      },
    ]);
    expect(Object.isFrozen(ENGINE_LIMITS)).toBe(true);
    for (const spec of ENGINE_LIMITS) {
      expect(Object.isFrozen(spec) && Object.isFrozen(spec.value)).toBe(true);
    }
  });

  it('stops above 20 % and above 3 tests where staff wrote nothing', () => {
    expect(stage({}, 2000).ok).toBe(true);
    expect(stage({}, 2001)).toEqual({
      ok: false,
      code: 'test_share_most',
      kind: 'most',
    });
    expect(start({}, 3).ok).toBe(true);
    expect(start({}, 4)).toEqual({
      ok: false,
      code: 'tests_at_once_most',
      kind: 'most',
    });
  });

  it('lets a stored value win, narrower, wider or unreadable', () => {
    expect(stage({ test_share_most: 100 }, 101).ok).toBe(false);
    expect(stage({ test_share_most: 5000 }, 5000).ok).toBe(true);
    expect(start({ tests_at_once_most: 1 }, 2).ok).toBe(false);
    for (const other of [undefined, null, Number.NaN, '50']) {
      expect(stage({ test_share_most: as(other) }, 1).ok).toBe(false);
    }
  });

  it('keeps the other members and values, and changes nothing given', () => {
    const given = list({ other: 1 });
    expect(withEngineValues(given)).toEqual({
      rev: 3,
      complete: false,
      values: { other: 1, test_share_most: 2000, tests_at_once_most: 3 },
    });
    expect(given).toEqual(list({ other: 1 }));
    expect(limitsComplete(ENGINE_LIMITS, given.values, [], true)).toBe(false);
  });

  it('throws without a list of values', () => {
    for (const other of [undefined, null, 1, []]) {
      expect(() => withEngineValues(as({ rev: 1, values: other }))).toThrow(TypeError);
    }
  });
});

describe('engineLimitsHold', () => {
  const ORIGINS: readonly Origin[] = ['ai', 'kind', 'staff', 'watch'];

  it('holds a test the engine watches when the AI wrote it down or moves it now, and no other', () => {
    for (const origin of ORIGINS) {
      for (const by of ORIGINS) {
        const holds = engineLimitsHold({ watchedBy: 'engine', origin, by });
        expect(holds, `${origin} by ${by}`).toBe(origin === 'ai' || by === 'ai');
      }
    }
  });

  it('holds no test of a kind that watches itself, whoever wrote or moves it', () => {
    for (const origin of ORIGINS) {
      for (const by of ORIGINS) {
        expect(engineLimitsHold({ watchedBy: 'kind', origin, by })).toBe(false);
      }
    }
  });

  it('holds whatever it cannot read: only a known watcher or two known others are let off', async () => {
    await fc.assert(
      fc.property(
        fc.constantFrom(...junk, 'engine', 'kind'),
        fc.constantFrom(...junk, ...ORIGINS),
        fc.constantFrom(...junk, ...ORIGINS),
        (watchedBy, origin, by) => {
          const others: readonly unknown[] = ['kind', 'staff', 'watch'];
          const isLetOff = watchedBy === 'kind' || (others.includes(origin) && others.includes(by));
          const input = as<Parameters<typeof engineLimitsHold>[0]>({ watchedBy, origin, by });
          expect(engineLimitsHold(input)).toBe(!isLetOff);
        },
      ),
      SEED,
    );
  });
});

describe('touchEffect', () => {
  const STATES = ['running', 'waits', 'watching'] as const;
  const KINDS = ['never', 'most', 'fact_missing', 'limit_missing'] as const;
  const KEYS = ['a', 'b', 'c', 'd'] as const;
  type State = (typeof STATES)[number];

  // The winner is `b`. Four groups, versions a to d; in each: never, most, fact_missing, limit_missing.
  // c: count, D: drop, R: return. `dropped` says whether the version asked about is dropped.
  it.each<[State, 'engine' | 'kind', boolean, string]>([
    ['running', 'engine', false, 'cccc Dccc Dccc Dccc'],
    ['running', 'engine', true, 'cccc cccc cccc cccc'],
    ['running', 'kind', false, 'cccc cccc cccc cccc'],
    ['running', 'kind', true, 'cccc cccc cccc cccc'],
    ['waits', 'engine', false, 'cccc Dccc Dccc Dccc'],
    ['waits', 'engine', true, 'cccc cccc cccc cccc'],
    ['waits', 'kind', false, 'cccc cccc cccc cccc'],
    ['waits', 'kind', true, 'cccc cccc cccc cccc'],
    ['watching', 'engine', false, 'cccc Rccc cccc cccc'],
    ['watching', 'engine', true, 'cccc Rccc cccc cccc'],
    ['watching', 'kind', false, 'cccc cccc cccc cccc'],
    ['watching', 'kind', true, 'cccc cccc cccc cccc'],
  ])('%s, watched by %s, dropped %s: %s', (state, watchedBy, isDropped, row) => {
    const got = KEYS.map((key) => {
      const test = {
        state,
        watchedBy,
        winner: 'b' as const,
        dropped: isDropped ? [key] : [],
      };
      return KINDS.map(
        (kind) => ({ count: 'c', drop: 'D', return: 'R' })[touchEffect(test, key, kind)],
      ).join('');
    }).join(' ');
    expect(got).toBe(row);
  });

  const running = {
    state: 'running' as State,
    watchedBy: 'engine' as const,
    winner: null,
    dropped: [] as Key[],
  };

  it('only counts for a state, a watcher, a version or a sort it cannot read', () => {
    for (const other of junk) {
      expect(touchEffect({ ...running, state: as(other) }, 'b', 'never')).toBe('count');
      expect(touchEffect({ ...running, watchedBy: as(other) }, 'b', 'never')).toBe('count');
      expect(touchEffect(running, as(other), 'never')).toBe('count');
      expect(touchEffect(running, 'b', as(other))).toBe('count');
    }
  });

  it('drops when nothing says that the version is out, and returns only the winner', () => {
    for (const other of [...junk, holes<Key>(3)]) {
      expect(touchEffect({ ...running, dropped: as(other) }, 'b', 'never')).toBe('drop');
      const watched = {
        ...running,
        state: 'watching' as const,
        winner: as<Key>(other),
      };
      expect(touchEffect(watched, 'b', 'never')).toBe('count');
    }
    const odd = {
      ...running,
      state: 'watching' as const,
      winner: 'a' as const,
    };
    expect(touchEffect(odd, 'a', 'never')).toBe('count');
  });
});

describe('recheckEffect', () => {
  const KEYS = ['a', 'b', 'c'] as const;
  const staff = { staff: true, type: 'number' } as const;
  const SPECS: LimitSpec[] = [
    { code: 'floor', kind: 'never', act: 'use', fact: 'price', op: 'at_least', value: staff },
    { code: 'cap', kind: 'most', act: 'use', fact: 'discount', op: 'at_most', value: staff },
  ];
  const KEEPS = { price: 9, discount: 1 };
  const LIST = { floor: 5, cap: 5 };
  type Checked = Parameters<typeof recheckEffect>[0];
  const running: Checked = {
    state: 'running',
    watchedBy: 'engine',
    winner: 'b',
    dropped: [],
    waived: [],
  };
  const ask = (
    test: Partial<Checked>,
    key: Key,
    facts: Record<string, number>,
    values: Record<string, number> = LIST,
  ) =>
    recheckEffect(
      { ...running, ...test },
      key,
      SPECS,
      { rev: 1, values, complete: true },
      'use',
      facts,
    );

  // The winner is `b`. Per state the versions a, b, c; each: keeps the list, breaks `never`, breaks `most`, a missing
  // fact. `.`: stays as it is, c: count, D: drop, R: return.
  it.each([
    ['running', '.cc. .DD. .DD.'],
    ['waits', '.cc. .DD. .DD.'],
    ['watching', '.cc. .RR. .DD.'],
  ] as const)('%s: %s', (state, row) => {
    const letters = { count: 'c', drop: 'D', return: 'R' };
    const got = KEYS.map((key) =>
      [KEEPS, { ...KEEPS, price: 1 }, { ...KEEPS, discount: 9 }, {}]
        .map((facts) => {
          const found = ask({ state }, key, facts);
          return found ? letters[found.effect] : '.';
        })
        .join(''),
    ).join(' ');
    expect(got).toBe(row);
  });

  it('answers the refusal: the code of the limit and its sort', () => {
    expect(ask({}, 'b', { price: 1, discount: 9 })).toEqual({
      effect: 'drop',
      answer: { ok: false, code: 'floor', kind: 'never' },
    });
  });

  it('a value nobody set moves nothing, a waived code that got one does', () => {
    const cheap = { price: 1, discount: 1 };
    for (const waived of [[], ['floor']]) {
      for (const key of KEYS) expect(ask({ waived }, key, cheap, { cap: 5 })).toBeNull();
      expect(ask({ waived }, 'b', cheap)).toMatchObject({ effect: 'drop' });
    }
  });

  it('leaves a dropped version, a test its kind watches and what it cannot read', () => {
    const broken = { price: 1, discount: 1 };
    expect(ask({ dropped: ['b'] }, 'b', broken)).toBeNull();
    expect(ask({ dropped: ['b'], state: 'watching' }, 'b', broken)).toBeNull();
    expect(ask({ dropped: ['b'] }, 'c', broken)).toMatchObject({ effect: 'drop' });
    for (const key of KEYS) expect(ask({ watchedBy: 'kind' }, key, broken)).toBeNull();
    for (const other of junk) {
      expect(ask({ watchedBy: as(other) }, 'b', broken)).toBeNull();
      expect(ask({}, as(other), broken)).toBeNull();
      // Without a list nothing says that the version is out already.
      expect(ask({ dropped: as(other) }, 'b', broken)).toMatchObject({ effect: 'drop' });
    }
  });
});

const ORIGINS = ['ai', 'kind', 'staff', 'watch'] as const;
const MEASURES = ['share', 'amount', 'rate'] as const;

const verdictWith = (change: Partial<Record<keyof Verdict, unknown>> = {}): Verdict =>
  as({
    state: 'winner',
    winner: 'b',
    drop: [],
    leads: {},
    leadsDiffer: false,
    ...change,
  });

const LETTERS = {
  null: '.',
  staff_only: 'O',
  staff_first: 'F',
  no_winner: 'W',
  leads_differ: 'L',
} as const;

type ApplyInput = Parameters<typeof applyRefusal>[0];
const letter = (input: ApplyInput) => LETTERS[`${applyRefusal(input)}`];

describe('heldTo', () => {
  const waived = ['price_floor'];

  it('holds the version in use to no limit without a value: `a`, and the winner while it is watched', () => {
    expect(heldTo(null, 'a')).toBe('skip');
    for (const state of ['running', 'waits', 'watching'] as const) {
      expect(heldTo({ state, winner: 'b', waived }, 'a'), state).toBe('skip');
    }
    expect(heldTo({ state: 'watching', winner: 'b', waived }, 'b')).toBe('skip');
  });

  it('holds every other version to all but what the test waived', () => {
    for (const [state, winner, key] of [
      ['running', null, 'b'],
      // It is named already, and not in use yet.
      ['waits', 'b', 'b'],
      ['running', 'b', 'b'],
      ['watching', 'b', 'c'],
      ['watching', null, 'b'],
    ] as const) {
      expect(heldTo({ state, winner, waived }, key), `${state} ${key}`).toEqual({ waived });
    }
    expect(heldTo(null, 'b'), 'without a test there is no challenger').toEqual({ waived: [] });
  });
});

describe('mayFinish', () => {
  it('needs the revision of the list as it is now on the test', () => {
    expect(mayFinish({ checkedRev: 3, listRev: 3 })).toBe(true);
    expect(mayFinish({ checkedRev: 0, listRev: 0 })).toBe(true);
    expect(mayFinish({ checkedRev: 2, listRev: 3 })).toBe(false);
    expect(mayFinish({ checkedRev: 4, listRev: 3 })).toBe(false);
  });

  it('refuses whatever is no revision, also twice the same', () => {
    for (const other of [null, undefined, Number.NaN, -1, 0.5, '3']) {
      expect(mayFinish({ checkedRev: as(other), listRev: as(other) })).toBe(false);
      expect(mayFinish({ checkedRev: as(other), listRev: 3 })).toBe(false);
    }
  });
});

describe('leftToStaff', () => {
  it('leaves a winner that waits, or is in use, to staff alone', () => {
    const rows = (['running', 'waits', 'watching'] as const).map((state) =>
      ORIGINS.map((by) => leftToStaff({ state, by })),
    );
    // The order of ORIGINS: ai, kind, staff, watch.
    expect(rows).toEqual([
      [false, false, false, false],
      [true, true, false, true],
      [true, true, false, true],
    ]);
  });

  it('leaves to staff what it cannot read', () => {
    for (const other of junk) {
      expect(leftToStaff({ state: as(other), by: 'ai' })).toBe(true);
      expect(leftToStaff({ state: 'waits', by: as(other) })).toBe(true);
    }
  });
});

describe('applyRefusal', () => {
  const VERDICTS: Record<string, Verdict | null> = {
    none: null,
    winner: verdictWith(),
    another: verdictWith({ winner: 'c' }),
    undecided: verdictWith({ state: 'undecided', winner: null }),
    brokenSplit: verdictWith({ state: 'broken', winner: null }),
    dropped: verdictWith({ drop: [{ key: 'b', goal: 0 }] }),
    otherDropped: verdictWith({ drop: [{ key: 'c', goal: 1 }] }),
    differ: verdictWith({ leadsDiffer: true }),
    droppedAndDiffer: verdictWith({
      drop: [{ key: 'b', goal: 0 }],
      leadsDiffer: true,
    }),
    anotherAndDiffer: verdictWith({ winner: 'c', leadsDiffer: true }),
  };

  // The gate is open (ai_applies, complete) and the version is `b`. Groups: ai, kind, staff, watch; in each the
  // measure share, amount, rate. `.` yes, W no_winner, L leads_differ.
  it.each([
    ['none', 'WWW .W. ... WWW'],
    ['winner', '... ... ... ...'],
    ['another', 'WWW .W. ... WWW'],
    ['undecided', 'WWW .W. ... WWW'],
    ['brokenSplit', 'WWW .W. ... WWW'],
    ['dropped', 'WWW WWW ... WWW'],
    ['otherDropped', '... ... ... ...'],
    ['differ', 'LLL LLL ... LLL'],
    ['droppedAndDiffer', 'WWW WWW ... WWW'],
    ['anotherAndDiffer', 'WWW LWL ... WWW'],
  ])('with the verdict %s: %s', (name, row) => {
    const verdict = VERDICTS[name] as Verdict | null;
    const got = ORIGINS.map((by) =>
      MEASURES.map((measure) =>
        letter({
          by,
          mode: 'ai_applies',
          complete: true,
          version: 'b',
          verdict,
          measure,
        }),
      ).join(''),
    ).join(' ');
    expect(got).toBe(row);
  });

  // Columns ai, kind, staff, watch; O staff_only, F staff_first. The same for every verdict and measure.
  it.each<[Key | null, Mode, boolean, string]>([
    [null, 'ai_applies', true, 'OO.O'],
    [null, 'ai_applies', false, 'OO.O'],
    [null, 'staff_first', true, 'OO.O'],
    [null, 'staff_first', false, 'OO.O'],
    ['b', 'ai_applies', false, 'FF.F'],
    ['b', 'staff_first', true, 'FF.F'],
    ['b', 'staff_first', false, 'FF.F'],
  ])('version %s, %s, complete %s: %s', (version, mode, complete, row) => {
    for (const verdict of Object.values(VERDICTS)) {
      for (const measure of MEASURES) {
        const got = ORIGINS.map((by) =>
          letter({ by, mode, complete, version, verdict, measure }),
        ).join('');
        expect(got).toBe(row);
      }
    }
  });

  const open: ApplyInput = {
    by: 'ai',
    mode: 'ai_applies',
    complete: true,
    version: 'b',
    verdict: verdictWith(),
    measure: 'share',
  };
  const itself: ApplyInput = { ...open, by: 'kind', verdict: null };

  it('asks a kind for a verdict when the engine watches the test, also with a share', () => {
    for (const measure of MEASURES) {
      expect(applyRefusal({ ...itself, measure, watchedBy: 'engine' })).toBe('no_winner');
      expect(applyRefusal({ ...open, by: 'kind', measure, watchedBy: 'engine' })).toBeNull();
    }
    expect(applyRefusal({ ...itself, watchedBy: 'kind' })).toBeNull();
    for (const other of junk.filter((one) => one !== undefined && one !== null)) {
      expect(applyRefusal({ ...itself, watchedBy: as(other) })).toBe('no_winner');
    }
    // Nobody else has a test of his own.
    for (const by of ['ai', 'watch'] as const) {
      expect(applyRefusal({ ...itself, by, watchedBy: 'kind' })).toBe('no_winner');
    }
  });

  it('refuses every member that is missing or of another type', () => {
    expect(applyRefusal(open)).toBeNull();
    expect(applyRefusal(itself)).toBeNull();
    for (const other of junk) {
      for (const base of [open, itself]) {
        expect(applyRefusal({ ...base, by: as(other) })).toBe('staff_only');
        expect(applyRefusal({ ...base, version: as(other) })).toBe('staff_only');
        expect(applyRefusal({ ...base, mode: as(other) })).toBe('staff_first');
        if (other !== true) {
          expect(applyRefusal({ ...base, complete: as(other) })).toBe('staff_first');
        }
        // Null alone says that there is no verdict.
        if (other !== null) {
          expect(applyRefusal({ ...base, verdict: as(other) })).toBe('no_winner');
        }
      }
      expect(applyRefusal({ ...itself, measure: as(other) })).toBe('no_winner');
    }
    expect(applyRefusal(as({}))).toBe('staff_only');
  });

  it('refuses a verdict whose members are missing', () => {
    const without = (name: keyof Verdict) => verdictWith({ [name]: undefined });
    for (const base of [open, { ...itself, verdict: verdictWith() }]) {
      expect(applyRefusal({ ...base, verdict: without('drop') })).toBe('no_winner');
      expect(applyRefusal({ ...base, verdict: without('leadsDiffer') })).toBe('leads_differ');
    }
    for (const drop of [holes(1), [undefined], [{}], [{ key: 'constructor' }]]) {
      expect(applyRefusal({ ...open, verdict: verdictWith({ drop }) })).toBe('no_winner');
    }
    expect(applyRefusal({ ...open, verdict: without('state') })).toBe('no_winner');
    expect(applyRefusal({ ...open, verdict: without('winner') })).toBe('no_winner');
  });

  it('lets only staff pass in the mode staff_first', async () => {
    const key = fc.constantFrom<Key | null>(null, 'a', 'b', 'c', 'd');
    const verdict = fc.constantFrom(...Object.values(VERDICTS));
    await fc.assert(
      fc.property(
        fc.constantFrom<Origin>(...ORIGINS),
        fc.boolean(),
        key,
        verdict,
        fc.constantFrom<GoalRules['measure']>(...MEASURES),
        (by, complete, version, given, measure) => {
          const answer = applyRefusal({
            by,
            mode: 'staff_first',
            complete,
            version,
            verdict: given,
            measure,
          });
          expect(answer === null).toBe(by === 'staff');
        },
      ),
      SEED,
    );
  });
});

describe('refusalsToJudge', () => {
  const spec = (code: string, kind: LimitSpec['kind'], value: LimitSpec['value']): LimitSpec => ({
    ...{ code, kind, act: 'use', fact: 'price', op: 'at_most', value },
  });
  const STAFF_VALUE = { staff: true, type: 'number' } as const;
  const SPECS = [
    spec('price_floor', 'never', STAFF_VALUE),
    spec('discount_most', 'most', STAFF_VALUE),
    spec('fixed_most', 'most', { fixed: 5 }),
    spec('each_most', 'most', { ...STAFF_VALUE, per: 'currency' }),
    spec('each_floor', 'never', { ...STAFF_VALUE, per: 'currency' }),
  ];
  const codesOf = (...codes: string[]) =>
    refusalsToJudge(
      SPECS,
      codes.map((code) => ({ code, refused: 3 })),
    ).map(({ code }) => code);

  it('takes the codes of `most` limits, one per currency with its currency', () => {
    const counted = ['discount_most', 'fixed_most', 'each_most:EUR', 'each_most:USD'];
    expect(codesOf(...counted)).toEqual(counted);
  });

  it.each([
    ['a `never` limit', 'price_floor'],
    ['a `never` limit per currency', 'each_floor:EUR'],
    ['a currency that is missing', 'each_most'],
    ['what is no currency', 'each_most:euro'],
    ['a currency behind a limit without one', 'discount_most:EUR'],
    ['an act no limit names', 'unknown_act'],
    ['the engine', 'engine.away'],
    ['no limit of the kind', 'constructor'],
  ])('leaves out %s', (_, code) => {
    expect(codesOf(code)).toEqual([]);
    expect(codesOf(code, 'fixed_most')).toEqual(['fixed_most']);
  });

  it('is empty until one row has three, and then has every row as it was given', () => {
    const row = (key: Key, refused: number) => ({ key, code: 'discount_most', refused });
    expect(refusalsToJudge(SPECS, [])).toEqual([]);
    expect(refusalsToJudge(SPECS, [row('a', 2), row('b', 2)])).toEqual([]);
    const rows = [row('a', 1), row('b', 3)];
    expect(refusalsToJudge(SPECS, rows)).toEqual(rows);
    // Many refusals by another limit do not make these enough.
    const never = { key: 'b' as Key, code: 'price_floor', refused: 9 };
    expect(refusalsToJudge(SPECS, [never, row('b', 2)])).toEqual([]);
  });

  it('hands on a count that is no number, which `nextMove` refuses', () => {
    for (const other of junk.filter((one) => !(Number(one) < 3))) {
      const rows = [{ code: 'discount_most', refused: as<number>(other) }];
      expect(refusalsToJudge(SPECS, rows)).toEqual(rows);
    }
  });
});
