// The review of the guard (TAB7S07): histories written by hand from the rules, before the reviewer opened the other
// tests or the generator, and after them one case for each finding. Every expected answer comes from the rules.
import { describe, expect, it } from 'vitest';
import type {
  Facts,
  GoalRules,
  GuardInput,
  Key,
  LimitAnswer,
  LimitSpec,
  MoveInput,
  StaffLimits,
  Total,
  VerdictInput,
} from '../src/index.ts';
import {
  checkFacts,
  chooseVersion,
  leadOf,
  limitsComplete,
  missingCodes,
  nextMove,
  splitIsBroken,
  verdictOf,
  verdictOfRates,
} from '../src/index.ts';

const DAY = 86_400_000;
const START = Date.parse('2026-03-01T00:00:00.000Z');
const at = (ms: number) => new Date(START + ms).toISOString();

/** `n` units of which `hits` did it. */
const of = (n: number, hits: number): Total => ({ n, sum: hits, squares: hits, hits });
/** `n` units of which `payers` paid `each`. */
const paid = (n: number, payers: number, each: number): Total => ({
  n,
  sum: payers * each,
  squares: payers * each * each,
  hits: payers,
});

const SIGNUPS: GoalRules = {
  measure: 'share',
  better: 'more',
  baseline: 0.2,
  tolerance: 0.1,
  uncutBaseline: null,
};
const REFUNDS: GoalRules = { ...SIGNUPS, better: 'less', baseline: 0.1 };
const REVENUE: GoalRules = {
  measure: 'amount',
  better: 'more',
  baseline: 30,
  tolerance: 0.1,
  uncutBaseline: 30,
};

const verdict = (over: Partial<VerdictInput>) =>
  verdictOf({
    goal: SIGNUPS,
    guards: [],
    stages: [],
    challengers: ['b'],
    drawnCounts: [],
    days: 14,
    minDays: 14,
    complete: false,
    watching: false,
    ...over,
  });

const move = (over: Partial<MoveInput>) =>
  nextMove({
    state: 'running',
    verdict: null,
    mode: 'ai_applies',
    limitsComplete: true,
    applied: null,
    dropped: [],
    returnCode: null,
    refusals: [],
    off: false,
    now: at(DAY),
    since: at(0),
    offMs: 0,
    ...over,
  });

type Open = NonNullable<GuardInput['open']>;
const OPEN: Open = {
  state: 'running',
  winner: null,
  returnWanted: false,
  dropped: [],
  watchedUntil: at(3_600_000),
  limitsRev: 4,
};
const OK: LimitAnswer = { ok: true };
const NO = (code: string): LimitAnswer => ({ ok: false, code, kind: 'never' });

/** The guard's answer, and in `asked` which versions it had checked. */
function guard(open: Partial<Open> | null, over: Partial<GuardInput> = {}) {
  const asked: Key[] = [];
  let draws = 0;
  const { check = () => OK, draw = () => 'b' as const, ...rest } = over;
  const answer = chooseVersion({
    open: open && { ...OPEN, ...open },
    now: at(0),
    readAt: at(0),
    off: false,
    takesPart: true,
    limitsRev: 4,
    ...rest,
    draw: () => {
      draws += 1;
      return draw();
    },
    check: (key) => {
      asked.push(key);
      return check(key);
    },
  });
  return { ...answer, asked: asked.join(''), draws };
}

const FLOOR: LimitSpec = {
  code: 'price_floor',
  kind: 'never',
  act: 'charge',
  fact: 'amount',
  op: 'at_least',
  value: { staff: true, type: 'number', per: 'currency' },
};
const list = (values: StaffLimits['values'], rev = 4): StaffLimits => ({
  rev,
  values,
  complete: true,
});

const EVEN = { a: 1, b: 1 };
const BETTER = [{ shares: EVEN, totals: { a: of(1000, 200), b: of(1000, 300) } }];
const WORSE = [{ shares: EVEN, totals: { a: of(1000, 200), b: of(1000, 100) } }];

describe('two things at the same moment', () => {
  it('1: a touch and a winner: the touch drops it, and the older verdict applies nothing', () => {
    const won = verdict({ stages: BETTER });
    expect(won).toMatchObject({ state: 'winner', winner: 'b', drop: [] });
    const refusals = [
      { code: 'words', key: 'a', refused: 0, acts: 100 },
      { code: 'words', key: 'b', refused: 10, acts: 100 },
    ] as const;
    expect(move({ verdict: won, refusals })).toEqual({ do: 'drop', key: 'b', code: 'words' });
    expect(move({ verdict: won, refusals, dropped: ['b'] })).toEqual({ do: 'stay' });
    expect(guard({ dropped: ['b'] })).toMatchObject({ give: 'a', why: 'dropped', counts: 'b' });
    // The next verdict is asked without the dropped one.
    const none = verdict({ stages: BETTER, challengers: [] });
    expect(none.state).toBe('no_better');
    expect(move({ verdict: none, dropped: ['b'] })).toEqual({ do: 'end', as: 'no_better' });
  });

  it('2: a return and the switch: the undo is done, and nobody is drawn before or after', () => {
    const open = { state: 'watching', winner: 'b', returnWanted: true } as const;
    expect(guard(open, { off: true })).toMatchObject({ give: 'a', why: 'off', draws: 0 });
    for (const state of ['running', 'waits', 'watching'] as const) {
      const undo = { do: 'return', code: 'undo' };
      expect(move({ state, off: true, returnCode: 'undo', now: 'never' })).toEqual(undo);
    }
    expect(guard(open)).toMatchObject({ give: 'a', why: 'returning', counts: null, draws: 0 });
  });

  it('3: 14 days are over and a figure is worse: the AI returns, staff keep it', () => {
    const worse = verdict({ stages: WORSE, watching: true });
    expect(worse).toMatchObject({ state: 'no_better', drop: [{ key: 'b', goal: 0 }] });
    const watch = (by: 'ai' | 'kind' | 'staff', now: string) =>
      move({ state: 'watching', verdict: worse, applied: { by, winner: 'b' }, now });
    expect(watch('ai', at(14 * DAY))).toEqual({ do: 'return', code: 'worse:0' });
    expect(watch('kind', at(14 * DAY))).toEqual({ do: 'return', code: 'worse:0' });
    expect(watch('staff', at(14 * DAY - 1))).toEqual({ do: 'warn', code: 'worse:0' });
    expect(watch('staff', at(14 * DAY))).toEqual({ do: 'end', as: 'applied' });
  });

  it('4: 14 days are over and a limit is touched: it returns, whoever applied it', () => {
    const refusals = [
      { code: 'words', key: 'b', refused: 66, acts: 9000 },
      { code: 'words', key: 'a', refused: 0, acts: 1000 },
    ] as const;
    const watch = (refused: number) =>
      move({
        state: 'watching',
        applied: { by: 'staff', winner: 'b' },
        now: at(20 * DAY),
        refusals: [{ ...refusals[0], refused }, refusals[1]],
      });
    // At 90/10: 0.9^65 = 0.00106 is a chance, 0.9^66 = 0.000955 is none.
    expect(watch(65)).toEqual({ do: 'end', as: 'applied' });
    expect(watch(66)).toEqual({ do: 'return', code: 'words' });
  });

  it('5: a broken split, a winner and a worse one: only the broken split counts', () => {
    const stages = [
      {
        shares: { a: 1, b: 1, c: 1 },
        totals: { a: of(1000, 200), b: of(1000, 300), c: of(1000, 100) },
      },
    ];
    const both = { stages, challengers: ['b', 'c'] as const };
    expect(verdict(both)).toMatchObject({ winner: 'b', drop: [{ key: 'c', goal: 0 }] });
    const broken = verdict({
      ...both,
      drawnCounts: [{ shares: EVEN, counts: { a: 250, b: 150 } }],
    });
    expect(broken).toEqual({
      state: 'broken',
      winner: null,
      drop: [],
      leads: {},
      leadsDiffer: false,
    });
    expect(move({ verdict: broken })).toEqual({ do: 'end', as: 'broken' });
    const watch = (by: 'ai' | 'staff', days: number) =>
      move({
        state: 'watching',
        verdict: broken,
        applied: { by, winner: 'b' },
        now: at(days * DAY),
      });
    expect(watch('ai', 14)).toEqual({ do: 'return', code: 'broken_split' });
    expect(watch('staff', 13)).toEqual({ do: 'warn', code: 'broken_split' });
    expect(watch('staff', 14)).toEqual({ do: 'end', as: 'applied' });
  });
});

describe('exact borders of time', () => {
  it('6: the watch ends at its millisecond, and the next tick opens it again', () => {
    const until = { watchedUntil: at(1000) };
    const when = (ms: number) => ({ now: at(ms), readAt: at(ms) });
    expect(guard(until, when(999))).toMatchObject({ give: 'b', why: 'drawn', counts: 'b' });
    const paused = { give: 'a', why: 'paused', counts: null, draws: 0, asked: 'a' };
    expect(guard(until, when(1000))).toMatchObject(paused);
    expect(guard({ watchedUntil: at(5000) }, when(1000))).toMatchObject({ give: 'b' });
  });

  it('7: what was read 10 seconds before or after now is fresh, one millisecond more is not', () => {
    for (const ms of [-10_000, 10_000]) {
      expect(guard({}, { readAt: at(ms) })).toMatchObject({ give: 'b', why: 'drawn' });
    }
    for (const readAt of [at(-10_001), at(10_001), '', 'yesterday']) {
      expect(guard({}, { readAt })).toMatchObject({ give: 'a', why: 'paused', draws: 0 });
    }
    expect(guard({}, { now: 'now' })).toMatchObject({ give: 'a', why: 'paused' });
    expect(guard({ watchedUntil: '' })).toMatchObject({ give: 'a', why: 'paused' });
  });

  it('8: a winner waits 30 days, without the time it was switched off', () => {
    const wait = (ms: number, over: Partial<MoveInput> = {}) =>
      move({ state: 'waits', verdict: verdict({ stages: BETTER }), now: at(ms), ...over });
    expect(wait(30 * DAY - 1)).toEqual({ do: 'stay' });
    expect(wait(30 * DAY, { off: true })).toEqual({ do: 'stay' });
    expect(wait(30 * DAY, { offMs: 1 })).toEqual({ do: 'stay' });
    expect(wait(30 * DAY + 1, { offMs: 1 })).toEqual({ do: 'end', as: 'declined' });
  });

  it('9: a winner is named on day 14, a worse one on day 0', () => {
    expect(verdict({ stages: BETTER, days: 13.999 }).state).toBe('too_early');
    expect(verdict({ stages: BETTER, days: 13.999, complete: true }).state).toBe('undecided');
    expect(verdict({ stages: BETTER, days: 14 }).state).toBe('winner');
    const worse = verdict({ stages: WORSE, days: 0 });
    expect(worse).toMatchObject({ state: 'no_better', drop: [{ key: 'b', goal: 0 }] });
  });

  it('10: rates decide from day 7 and end on the last day, not in the hours before it', () => {
    const rates = (days: number, hits: number) =>
      verdictOfRates(of(1000, 50), of(1000, hits), days, 28);
    expect(rates(6.9, 100).state).toBe('too_early');
    expect(rates(7, 100)).toMatchObject({ state: 'winner', winner: 'b', leads: {} });
    expect(rates(7, 20)).toMatchObject({ state: 'no_better', drop: [{ key: 'b', goal: 0 }] });
    expect(rates(27.9, 65).state).toBe('too_early');
    expect(rates(28, 65).state).toBe('undecided');
  });
});

describe('several challengers', () => {
  it('11: a drop does not make the bar lower for the one that is left', () => {
    // 262 of 1,000: the bar is at 259 with one challenger from the start, at 264 with two.
    const three = {
      shares: { a: 1, b: 1, c: 1 },
      totals: { a: of(1000, 200), b: of(1000, 262), c: of(1000, 100) },
    };
    const first = verdict({ stages: [three], challengers: ['b', 'c'] });
    expect(first).toMatchObject({ state: 'too_early', drop: [{ key: 'c', goal: 0 }] });
    expect(move({ verdict: first })).toEqual({ do: 'drop', key: 'c', code: 'worse:0' });
    const second = { shares: { a: 1, b: 1, c: 0 }, totals: {} };
    const later = verdict({ stages: [three, second], challengers: ['b'] });
    expect(later).toMatchObject({ state: 'too_early', drop: [] });
    expect(later.leads.b).toEqual(leadOf([three], SIGNUPS, 'b', 0.0125));
    const alone = { shares: EVEN, totals: { a: of(1000, 200), b: of(1000, 262) } };
    expect(verdict({ stages: [alone] }).state).toBe('winner');
  });

  it('12: the leader is dropped for the second guard goal, then the next one is applied', () => {
    const shares = { a: 1, b: 1, c: 1 };
    const stages = [{ shares, totals: { a: of(1000, 200), b: of(1000, 320), c: of(1000, 300) } }];
    const same = [{ shares, totals: { a: of(1000, 100), b: of(1000, 100), c: of(1000, 100) } }];
    const refunds = [{ shares, totals: { a: of(1000, 100), b: of(1000, 200), c: of(1000, 100) } }];
    const now = verdict({
      stages,
      challengers: ['b', 'c'],
      guards: [
        { goal: REFUNDS, stages: same },
        { goal: REFUNDS, stages: refunds },
      ],
    });
    expect(now).toMatchObject({ state: 'winner', winner: 'c', drop: [{ key: 'b', goal: 2 }] });
    expect(now.leads.b?.lead).toBeCloseTo(0.12, 12);
    expect(move({ verdict: now })).toEqual({ do: 'drop', key: 'b', code: 'worse:2' });
    expect(move({ verdict: now, dropped: ['b'] })).toEqual({ do: 'apply', winner: 'c' });
  });

  it('13: two drops in one verdict are two moves, then the test goes on with the third', () => {
    const shares = { a: 1, b: 1, c: 1, d: 1 };
    const totals = { a: of(1000, 200), b: of(1000, 100), c: of(1000, 200), d: of(1000, 90) };
    const now = verdict({ stages: [{ shares, totals }], challengers: ['d', 'c', 'b'] });
    expect(now).toMatchObject({
      state: 'too_early',
      drop: [
        { key: 'b', goal: 0 },
        { key: 'd', goal: 0 },
      ],
    });
    expect(move({ verdict: now })).toEqual({ do: 'drop', key: 'b', code: 'worse:0' });
    expect(move({ verdict: now, dropped: ['b'] })).toEqual({
      do: 'drop',
      key: 'd',
      code: 'worse:0',
    });
    expect(move({ verdict: now, dropped: ['b', 'd'] })).toEqual({ do: 'stay' });
  });

  it('14: of equal leads the first is named; one whose uncut lead is below 0 gives its place to nobody', () => {
    const shares = { a: 1, b: 1, c: 1 };
    const stagesOf = (b: Total, c: Total) => [
      { shares, totals: { a: paid(1000, 300, 100), b, c } },
    ];
    const good = paid(1000, 450, 100);
    const revenue = (b: Total, c: Total, uncutC: Total, complete = false) =>
      verdict({
        goal: REVENUE,
        challengers: ['c', 'b'],
        stages: stagesOf(b, c),
        uncut: stagesOf(b, uncutC),
        complete,
      });
    expect(revenue(good, good, good)).toMatchObject({ state: 'winner', winner: 'b' });
    const best = paid(1000, 500, 100);
    expect(revenue(good, best, best)).toMatchObject({ state: 'winner', winner: 'c' });
    const hidden = paid(1000, 500, 40);
    expect(revenue(good, best, hidden)).toMatchObject({ state: 'too_early', winner: null });
    expect(revenue(good, best, hidden, true)).toMatchObject({ state: 'undecided', winner: null });
  });
});

describe('the two totals of an amount', () => {
  const a = paid(1000, 300, 100);
  const stages = [{ shares: EVEN, totals: { a, b: paid(1000, 450, 100) } }];
  const withUncut = (b: Total) =>
    verdict({ goal: REVENUE, stages, uncut: [{ shares: EVEN, totals: { a, b } }] });

  it('15: leads that differ go to staff, also in the mode "the AI applies it"', () => {
    const near = withUncut(paid(1000, 450, 100));
    expect(near).toMatchObject({ state: 'winner', leadsDiffer: false });
    expect(move({ verdict: near })).toEqual({ do: 'apply', winner: 'b' });
    expect(move({ verdict: near, mode: 'staff_first' })).toEqual({
      do: 'wait_for_staff',
      winner: 'b',
    });
    expect(move({ verdict: near, limitsComplete: false }).do).toBe('wait_for_staff');
    const far = withUncut(paid(1000, 300, 101));
    expect(far).toMatchObject({ state: 'winner', leadsDiffer: true });
    expect(move({ verdict: far })).toEqual({ do: 'wait_for_staff', winner: 'b' });
  });

  it('16: a second total that is missing, or read one unit later, names no winner', () => {
    expect(verdict({ goal: REVENUE, stages })).toMatchObject({ state: 'too_early', winner: null });
    const later = withUncut(paid(1001, 450, 100));
    expect(later.leads.b?.uncutLead).toBeNull();
    expect(later).toMatchObject({ state: 'too_early', winner: null });
  });
});

describe('the list of the staff changes under a test', () => {
  const checkWith =
    (limits: StaffLimits, facts: Facts, waived: readonly string[] = []) =>
    (key: Key) =>
      checkFacts([FLOOR], limits, 'charge', facts, key === 'a' ? 'skip' : { waived });

  it('17: a currency appears between the start and the first charge', () => {
    const euros = list({ 'price_floor:EUR': 1000 });
    expect(limitsComplete([FLOOR], euros.values, ['EUR'], true)).toBe(true);
    const inEuro = checkWith(euros, { amount: 1000, currency: 'EUR' });
    expect(guard({}, { check: inEuro })).toMatchObject({ give: 'b', touch: null });
    // The first company with dollars: the tested price stops, the price in use goes on.
    const inDollar = checkWith(euros, { amount: 1000, currency: 'USD' });
    expect(guard({}, { check: inDollar })).toMatchObject({
      give: 'a',
      counts: 'b',
      why: 'refused',
      touch: { key: 'b', code: 'price_floor:USD' },
      asked: 'ba',
    });
    expect(missingCodes([FLOOR], euros.values, ['EUR', 'USD'])).toEqual(['price_floor:USD']);
    const limitsAre = limitsComplete([FLOOR], euros.values, ['EUR', 'USD'], true);
    expect(limitsAre).toBe(false);
    const won = verdict({ stages: BETTER });
    expect(move({ verdict: won, limitsComplete: limitsAre }).do).toBe('wait_for_staff');
    // Waived for euros is not waived for dollars.
    const waived = checkWith(list({}), { amount: 1, currency: 'USD' }, ['price_floor:EUR']);
    expect(waived('b')).toEqual({ ok: false, code: 'price_floor:USD', kind: 'limit_missing' });
  });

  it('18: the list is saved while an act runs: old, paused, then judged by the new value', () => {
    const facts = { amount: 1500, currency: 'EUR' };
    const before = checkWith(list({ 'price_floor:EUR': 1000 }), facts);
    const after = checkWith(list({ 'price_floor:EUR': 2000 }, 5), facts);
    expect(guard({}, { check: before })).toMatchObject({ give: 'b', why: 'drawn' });
    // Read after the save, before the tick: paused, and `a` is held to the new value.
    const between = guard({}, { check: after, limitsRev: 5 });
    expect(between).toMatchObject({ give: 'none', why: 'none_allowed', counts: null, asked: 'a' });
    expect(between.touch).toEqual({ key: 'a', code: 'price_floor:EUR' });
    // The test is already at the new list, but this process read the old one.
    expect(guard({ limitsRev: 5 }, { check: before })).toMatchObject({ give: 'a', why: 'paused' });
    const cheaper = (key: Key) => (key === 'a' ? OK : after(key));
    expect(guard({ limitsRev: 5 }, { check: cheaper, limitsRev: 5 })).toMatchObject({
      give: 'a',
      why: 'refused',
      counts: 'b',
      touch: { key: 'b', code: 'price_floor:EUR' },
    });
  });

  it('19: a value written wrong is no value: it refuses a challenger also when waived', () => {
    const facts = { amount: 5, currency: 'EUR' };
    const wrong = checkWith(list({ 'price_floor:EUR': '1000' }), facts, ['price_floor:EUR']);
    expect(wrong('b')).toEqual({ ok: false, code: 'price_floor:EUR', kind: 'limit_missing' });
    expect(wrong('a')).toEqual(OK);
    expect(checkWith(list({}), facts, ['price_floor:EUR'])('b')).toEqual(OK);
    // A missing fact binds the version in use too, before the missing value is looked at.
    const noFact = checkWith(list({}), { currency: 'EUR' });
    expect(guard(null, { check: noFact })).toMatchObject({
      give: 'none',
      touch: { key: 'a', code: 'price_floor' },
      asked: 'a',
    });
  });
});

describe('names and numbers', () => {
  it('20: names of every object are names like others', () => {
    const plain = (code: string, fact: string): LimitSpec => ({
      code,
      kind: 'most',
      act: 'send',
      fact,
      op: 'at_most',
      value: { staff: true, type: 'number' },
    });
    const ask = (spec: LimitSpec, values: StaffLimits['values'], facts: Facts) =>
      checkFacts([spec], list(values), 'send', facts, { waived: [] });
    for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      const missing = { ok: false, code: 'x', kind: 'fact_missing' };
      expect(ask(plain('x', name), { x: 5 }, {})).toEqual(missing);
      const noValue = { ok: false, code: name, kind: 'limit_missing' };
      expect(ask(plain(name, 'n'), {}, { n: 1 })).toEqual(noValue);
      expect(missingCodes([plain(name, 'n')], {}, [])).toEqual([name]);
      const own = JSON.parse(`{"${name}": 5}`) as Record<string, number>;
      expect(ask(plain(name, name), own, own)).toEqual(OK);
      const four = JSON.parse(`{"${name}": 4}`) as Record<string, number>;
      expect(ask(plain(name, name), four, own)).toEqual({ ok: false, code: name, kind: 'most' });
      const facts = { amount: 1, currency: name };
      expect(checkFacts([FLOOR], list({}), 'charge', facts, { waived: [] })).toEqual({
        ok: false,
        code: `price_floor:${name}`,
        kind: 'limit_missing',
      });
      expect(checkFacts([FLOOR], list({}), name, facts, 'skip')).toMatchObject({
        code: 'unknown_act',
      });
    }
    // An inherited currency is no currency.
    const heir = Object.assign(Object.create({ currency: 'EUR' }), { amount: 5 }) as Facts;
    expect(checkFacts([FLOOR], list({}), 'charge', heir, 'skip')).toMatchObject({
      kind: 'fact_missing',
    });
  });

  it('21: numbers from 2^53 on are no facts and no limits', () => {
    const most = 2 ** 53 - 1;
    const ask = (amount: number, floor: number, key: 'a' | 'b') =>
      checkFacts(
        [FLOOR],
        list({ 'price_floor:EUR': floor }),
        'charge',
        { amount, currency: 'EUR' },
        key === 'a' ? 'skip' : { waived: [] },
      );
    expect(ask(most, most, 'b')).toEqual(OK);
    expect(ask(most - 1, most, 'b')).toMatchObject({ kind: 'never' });
    expect(ask(2 ** 53, 1, 'a')).toMatchObject({ kind: 'fact_missing' });
    expect(ask(5, 2 ** 53, 'b')).toMatchObject({ kind: 'limit_missing' });
    // Everybody paid the same 2^46: sums of 2^53 and squares of 2^99 say "equal", exactly.
    const total = { n: 128, sum: 2 ** 53, squares: 2 ** 99, hits: 128 };
    const stages = [{ shares: EVEN, totals: { a: total, b: total } }];
    const goal = { ...REVENUE, baseline: 2 ** 46 };
    const { leads, state } = verdict({ goal, stages });
    expect(state).toBe('no_difference');
    expect(leads.b).toMatchObject({ units: 256, lead: 0, low: 0, high: 0, enough: true });
  });

  it('22: a stage with one unit decides nothing', () => {
    for (const totals of [{ a: of(1, 1) }, { b: of(1, 1) }, { b: of(1, 0) }]) {
      const stages = [{ shares: { a: 95, b: 5 }, totals }];
      const now = verdict({ stages, drawnCounts: [{ shares: { a: 95, b: 5 }, counts: { b: 1 } }] });
      // One unit in the version with 5 of 100: x = 19, far beyond 15.137, so the caller must not ask so early.
      expect(now.state).toBe('broken');
      const quiet = verdict({ stages });
      expect(quiet).toMatchObject({ state: 'too_early', drop: [] });
      expect(quiet.leads.b).toMatchObject({ units: 1, enough: false });
      expect(Number.isFinite(quiet.leads.b?.high)).toBe(true);
      expect(verdict({ stages, complete: true }).state).toBe('undecided');
    }
    expect(splitIsBroken(EVEN, { a: 1 })).toBe(false);
  });

  it('23: growing shares: a stage of one version only plays no part, the bar of 50 is per version', () => {
    const only = { shares: { a: 1 }, totals: { a: of(5000, 5000) } };
    const small = { shares: { a: 95, b: 5 }, totals: { a: of(950, 190), b: of(50, 0) } };
    const goal = { ...SIGNUPS, baseline: 0.5 };
    const lead = leadOf([only, small], goal, 'b', 0.025);
    expect(lead).toMatchObject({ units: 1000, enough: true });
    const less = { shares: { a: 95, b: 5 }, totals: { a: of(950, 190), b: of(49, 0) } };
    expect(leadOf([only, less], goal, 'b', 0.025).enough).toBe(false);
  });

  it('24: for "less is better" everything turns, the second total too', () => {
    const goal = { ...REVENUE, better: 'less' } as const;
    const stages = [
      { shares: { a: 3, b: 1 }, totals: { a: paid(3000, 1200, 100), b: paid(1000, 300, 90) } },
    ];
    const more = leadOf(stages, REVENUE, 'b', 0.025, stages);
    const less = leadOf(stages, goal, 'b', 0.025, stages);
    expect(less.lead).toBeCloseTo(-more.lead, 12);
    expect(less.low).toBeCloseTo(-more.high, 12);
    expect(less.high).toBeCloseTo(-more.low, 12);
    expect(less.uncutLead).toBeCloseTo(-(more.uncutLead ?? 0), 12);
    expect(verdict({ goal, stages, uncut: stages })).toMatchObject({ state: 'winner' });
    expect(verdict({ goal: REVENUE, stages, uncut: stages }).state).toBe('no_better');
    // Compared with the lead of staff before: a goal with "less" and a winner is applied like any other.
    expect(move({ verdict: verdict({ goal, stages, uncut: stages }) }).do).toBe('apply');
  });
});

describe('a winner in use', () => {
  const watching = { state: 'watching', winner: 'b' } as const;

  it('25: it is checked for a unit that takes no part, and its refusal is a touch', () => {
    const out = { takesPart: false };
    expect(guard(watching, out)).toMatchObject({ give: 'b', counts: null, asked: 'b', draws: 0 });
    const check = (key: Key) => (key === 'b' ? NO('words') : OK);
    expect(guard(watching, { ...out, check })).toMatchObject({
      give: 'a',
      counts: null,
      why: 'refused',
      touch: { key: 'b', code: 'words' },
      asked: 'ba',
    });
    expect(guard(watching, { draw: () => null, check: () => NO('all') })).toMatchObject({
      give: 'none',
      why: 'none_allowed',
      touch: { key: 'b', code: 'all' },
      asked: 'ba',
    });
    // The touch becomes a return; until it is done, and after it, `a` is given.
    expect(guard({ ...watching, returnWanted: true })).toMatchObject({ give: 'a' });
    expect(guard({ ...watching, dropped: ['b'] }, out)).toMatchObject({ give: 'a' });
    expect(guard({ ...watching, winner: null }, out)).toMatchObject({ give: 'a' });
  });

  it('26: a winner that waits is given to nobody new', () => {
    const waits = { state: 'waits', winner: 'b' } as const;
    expect(guard(waits, { draw: () => null })).toMatchObject({ give: 'a', why: 'not_taking_part' });
    expect(guard(waits)).toMatchObject({ give: 'b', why: 'drawn' });
    const won = verdict({ stages: BETTER });
    expect(move({ state: 'waits', verdict: won, now: at(29 * DAY) })).toEqual({ do: 'stay' });
  });

  it('27: the split is broken from 0.0001 on, not at 0.001', () => {
    // 400 units at 50/50: x = (2d)² / 400 with d units away from 200.
    expect(splitIsBroken(EVEN, { a: 238, b: 162 })).toBe(false); // 14.44
    expect(splitIsBroken(EVEN, { a: 239, b: 161 })).toBe(true); // 15.21
  });

  it('28: one unit that is refused again and again: tries, not units, are compared', () => {
    const rows = (refused: number, acts: number, base: number) =>
      move({
        refusals: [
          { code: 'most', key: 'b', refused, acts },
          { code: 'most', key: 'a', refused: base, acts: 1000 },
        ],
      });
    // 40 refusals of 5 units count as 40 tries: 40 of 1,040 would be all refusals there are.
    expect(rows(40, 5, 0)).toEqual({ do: 'drop', key: 'b', code: 'most' });
    // Two are never a touch, and less than three times the rate is none.
    expect(rows(2, 2, 0)).toEqual({ do: 'stay' });
    expect(rows(299, 1000, 100)).toEqual({ do: 'stay' });
    expect(rows(300, 1000, 100)).toEqual({ do: 'drop', key: 'b', code: 'most' });
  });
});

describe('findings: what is missing or malformed never lets a challenger act', () => {
  const missing = undefined as never;

  it('F1: the guard gives a when a switch, a revision or a state cannot be read', () => {
    for (const off of [missing, null as never, 0 as never, 'false' as never]) {
      expect(guard({}, { off })).toMatchObject({ give: 'a', why: 'off', counts: null, draws: 0 });
    }
    const returnWanted = guard({ returnWanted: missing });
    expect(returnWanted).toMatchObject({ give: 'a', why: 'returning', draws: 0 });
    for (const limitsRev of [missing, null as never, '4' as never]) {
      const unread = guard({ limitsRev }, { limitsRev });
      expect(unread).toMatchObject({ give: 'a', why: 'paused', draws: 0 });
    }
    expect(guard({ state: 'ended' as never })).toMatchObject({
      give: 'a',
      why: 'paused',
      draws: 0,
    });
    expect(guard(missing)).toMatchObject({ give: 'a', why: 'no_test' });
  });

  it('F1: a unit that does not clearly take part, and a draw of no version, get the one in use', () => {
    const watching = { state: 'watching', winner: 'c' } as const;
    for (const [open, give] of [[{}, 'a'] as const, [watching, 'c'] as const]) {
      const out = { give, why: 'not_taking_part', counts: null };
      expect(guard(open, { takesPart: 'no' as never })).toMatchObject({ ...out, draws: 0 });
      expect(guard(open, { draw: () => missing })).toMatchObject({ ...out, draws: 1 });
      expect(guard(open, { draw: () => 'e' as never })).toMatchObject({ ...out, draws: 1 });
    }
    const winner = guard({ state: 'watching', winner: missing }, { takesPart: false });
    expect(winner).toMatchObject({ give: 'a', asked: 'a' });
  });

  it('F1: only a check that says true lets a version act', () => {
    for (const ok of ['false', 1, missing]) {
      const check = () => ({ ok }) as never;
      expect(guard({}, { check })).toMatchObject({
        give: 'none',
        why: 'none_allowed',
        asked: 'ba',
      });
    }
  });

  it('F2: a stored verdict that lacks a member applies nothing', () => {
    const won = verdict({ stages: BETTER });
    expect(move({ verdict: won })).toEqual({ do: 'apply', winner: 'b' });
    const staff = { do: 'wait_for_staff', winner: 'b' };
    expect(move({ verdict: { ...won, leadsDiffer: missing } })).toEqual(staff);
    expect(move({ verdict: won, limitsComplete: 'false' as never })).toEqual(staff);
    expect(move({ verdict: won, off: missing })).toEqual({ do: 'stay' });
    for (const winner of [missing, 'a' as const, 'e' as never]) {
      expect(() => move({ verdict: { ...won, winner } })).toThrow('nextMove: verdict.winner');
    }
  });

  it('F3: a state that is none of the three moves nothing, also after 30 days', () => {
    const now = at(31 * DAY);
    expect(() => move({ state: 'ended' as never, now })).toThrow('nextMove: state');
    expect(move({ state: 'ended' as never, now, off: true })).toEqual({ do: 'stay' });
  });

  it('F4: exactly 15 expected are enough on both sides of a half', () => {
    // 1 − 0.8 and 1 − 0.9 are a hair below 0.2 and 0.1.
    for (const [baseline, n] of [
      [0.2, 75],
      [0.8, 75],
      [0.1, 150],
      [0.9, 150],
      [0.7, 50],
    ] as const) {
      const goal = { ...SIGNUPS, baseline };
      const enough = (units: number) =>
        leadOf([{ shares: EVEN, totals: { a: of(n, 9), b: of(units, 9) } }], goal, 'b', 0.025)
          .enough;
      expect(enough(n)).toBe(true);
      expect(enough(n - 1)).toBe(false);
    }
  });

  it('F6: `is` takes no number from 2^53 on, and only a true confirmation completes a list', () => {
    // 2^53 and 2^53 + 1 are one and the same number, so "equal" would say nothing.
    const spec: LimitSpec = {
      code: 'plan',
      kind: 'never',
      act: 'sell',
      fact: 'plan',
      op: 'is',
      value: { fixed: 2 ** 53 },
    };
    const facts = { plan: 2 ** 53 };
    const refused = { ok: false, code: 'plan', kind: 'fact_missing' };
    expect(checkFacts([spec], list({}), 'sell', facts, 'skip')).toEqual(refused);
    for (const confirmed of ['false', 1, missing]) {
      expect(limitsComplete([], {}, [], confirmed as never)).toBe(false);
    }
  });
});
