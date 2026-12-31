// @vitest-environment node
// The histories of the independent reviewer of step TAB7S07 ("Review F"): written from the rules file and `src`
// alone, before the generator, the judge or `review.test.ts` were opened. Each is a list of calls with the answer
// the rules file gives (autobuild/archive/TAB7/steps/TAB7-rules.md, the section named at each).
import { describe, expect, it } from 'vitest';
import type {
  GoalRules,
  GuardInput,
  Key,
  LimitAnswer,
  LimitSpec,
  MoveInput,
  StageTotals,
  Verdict,
} from '../src/index.ts';
import {
  checkFacts,
  chooseVersion,
  leadOf,
  limitsComplete,
  missingCodes,
  nextMove,
  verdictOf,
} from '../src/index.ts';

const NOW = Date.UTC(2026, 11, 23, 9);
const iso = (ms: number) => new Date(NOW + ms).toISOString();
const DAY = 86_400_000;
const OK: LimitAnswer = { ok: true };
const refusedBy = (code: string): LimitAnswer => ({ ok: false, code, kind: 'never' });

/** One call of the guard, with what it asked. */
function guard(
  change: Partial<Omit<GuardInput, 'open'>> & { open?: Partial<NonNullable<GuardInput['open']>> },
  drawn: Key | null,
  answers: Partial<Record<Key, LimitAnswer>> = {},
) {
  const asked: Key[] = [];
  let draws = 0;
  const input: GuardInput = {
    now: iso(0),
    readAt: iso(0),
    off: false,
    takesPart: true,
    limitsRev: 7,
    ...change,
    open: {
      state: 'running',
      winner: null,
      returnWanted: false,
      dropped: [],
      watchedUntil: iso(3_600_000),
      limitsRev: 7,
      ...change.open,
    },
    draw: () => {
      draws += 1;
      return drawn;
    },
    check: (key) => {
      asked.push(key);
      return answers[key] ?? OK;
    },
  };
  return { answer: chooseVersion(input), asked, draws };
}

function move(change: Partial<MoveInput>) {
  return nextMove({
    state: 'running',
    verdict: null,
    mode: 'ai_applies',
    limitsComplete: true,
    applied: null,
    dropped: [],
    returnCode: null,
    refusals: [],
    off: false,
    now: iso(0),
    since: iso(-DAY),
    offMs: 0,
    ...change,
  });
}

const verdict = (change: Partial<Verdict>): Verdict => ({
  state: 'too_early',
  winner: null,
  drop: [],
  leads: {},
  leadsDiffer: false,
  ...change,
});

describe('Review F: histories written before the proof was read', () => {
  it('1. a winner that was dropped while it is watched is never given, and the check is never left out (8, [S20])', () => {
    const open = { state: 'watching' as const, winner: 'b' as const, dropped: ['b' as const] };
    // The unit drew the winner before it was dropped: `a`, counted where it was drawn.
    expect(guard({ open }, 'b')).toEqual({
      answer: { give: 'a', counts: 'b', why: 'dropped', touch: null },
      asked: ['a'],
      draws: 1,
    });
    // And `a` refused at the same moment: nothing, with the touch of `a`; `b` is not even asked.
    expect(guard({ open }, 'b', { a: refusedBy('price_floor') })).toEqual({
      answer: {
        give: 'none',
        counts: 'b',
        why: 'none_allowed',
        touch: { key: 'a', code: 'price_floor' },
      },
      asked: ['a'],
      draws: 1,
    });
    // No unit: the version in use is `a` again, not the dropped winner.
    expect(guard({ open, takesPart: false }, 'b')).toEqual({
      answer: { give: 'a', counts: null, why: 'not_taking_part', touch: null },
      asked: ['a'],
      draws: 0,
    });
    // The winner in use and refused: `a`, a touch of the winner, not counted [S18].
    expect(guard({ open: { ...open, dropped: [] } }, null, { b: refusedBy('price_cap') })).toEqual({
      answer: { give: 'a', counts: null, why: 'refused', touch: { key: 'b', code: 'price_cap' } },
      asked: ['b', 'a'],
      draws: 1,
    });
    // `watching` without a winner [S20].
    expect(guard({ open: { state: 'watching', winner: null } }, null).answer.give).toBe('a');
  });

  it('2. the borders of the pause: 10,000 ms on both sides, the end of the watch, a revision that went back (8, [S19], [S27])', () => {
    const paused = { give: 'a', counts: null, why: 'paused', touch: null };
    const drawn = { give: 'c', counts: 'c', why: 'drawn', touch: null };
    expect(guard({ readAt: iso(10_000) }, 'c').answer).toEqual(drawn);
    expect(guard({ readAt: iso(-10_000) }, 'c').answer).toEqual(drawn);
    expect(guard({ readAt: iso(10_001) }, 'c')).toEqual({ answer: paused, asked: ['a'], draws: 0 });
    expect(guard({ readAt: iso(-10_001) }, 'c')).toEqual({
      answer: paused,
      asked: ['a'],
      draws: 0,
    });
    expect(guard({ open: { watchedUntil: iso(1) } }, 'c').answer).toEqual(drawn);
    expect(guard({ open: { watchedUntil: iso(0) } }, 'c').answer).toEqual(paused);
    expect(guard({ limitsRev: 6 }, 'c').answer).toEqual(paused);
    expect(guard({ limitsRev: 8 }, 'c').answer).toEqual(paused);
    for (const time of ['', 'soon', '2026-13-01T00:00:00Z']) {
      expect(guard({ now: time }, 'c').answer).toEqual(paused);
      expect(guard({ readAt: time }, 'c').answer).toEqual(paused);
      expect(guard({ open: { watchedUntil: time } }, 'c').answer).toEqual(paused);
    }
    // Paused and `a` refused: nothing is given, and nobody is drawn.
    expect(guard({ limitsRev: 8 }, 'c', { a: refusedBy('tax') })).toEqual({
      answer: { give: 'none', counts: null, why: 'none_allowed', touch: { key: 'a', code: 'tax' } },
      asked: ['a'],
      draws: 0,
    });
    // The order of the lines: a return before the pause, off before the return.
    expect(guard({ limitsRev: 8, open: { returnWanted: true } }, 'c').answer.why).toBe('returning');
    expect(guard({ off: true, open: { returnWanted: true } }, 'c').answer.why).toBe('off');
  });

  it('3. a touch and a winner at the same moment, a drop followed by a winner, and who may apply (9)', () => {
    const winnerB = verdict({ state: 'winner', winner: 'b' });
    const rows = [
      { code: 'offer_trial_days_most', key: 'a' as const, refused: 0, acts: 100 },
      { code: 'offer_trial_days_most', key: 'b' as const, refused: 10, acts: 100 },
    ];
    // The touch is line 5 b, the winner 5 d: the winner is dropped, not applied.
    expect(move({ verdict: winnerB, refusals: rows })).toEqual({
      do: 'drop',
      key: 'b',
      code: 'offer_trial_days_most',
    });
    // The stored verdict is older than the drop [S23].
    expect(move({ verdict: winnerB, refusals: rows, dropped: ['b'] })).toEqual({ do: 'stay' });
    // Nine refusals to none at 50/50 are 0.00195: no touch, so the winner is applied.
    const nine = [rows[0], { ...rows[1], refused: 9 }] as MoveInput['refusals'];
    expect(move({ verdict: winnerB, refusals: nine })).toEqual({ do: 'apply', winner: 'b' });

    // `c` wins while `b` is shown worse: first the drop, then the winner.
    const winnerC = verdict({ state: 'winner', winner: 'c', drop: [{ key: 'b', goal: 2 }] });
    expect(move({ verdict: winnerC })).toEqual({ do: 'drop', key: 'b', code: 'worse:2' });
    expect(move({ verdict: winnerC, dropped: ['b'] })).toEqual({ do: 'apply', winner: 'c' });
    const waits = { do: 'wait_for_staff', winner: 'c' };
    expect(move({ verdict: winnerC, dropped: ['b'], mode: 'staff_first' })).toEqual(waits);
    expect(move({ verdict: winnerC, dropped: ['b'], limitsComplete: false })).toEqual(waits);
    expect(move({ verdict: { ...winnerC, leadsDiffer: true }, dropped: ['b'] })).toEqual(waits);

    // It waits: neither the mode nor a complete list applies it; only the 30 days end it.
    const waiting = { state: 'waits' as const, verdict: winnerC, dropped: ['b' as const] };
    expect(move({ ...waiting, since: iso(-29 * DAY) })).toEqual({ do: 'stay' });
    expect(move({ ...waiting, since: iso(-30 * DAY) })).toEqual({ do: 'end', as: 'declined' });
    expect(move({ ...waiting, since: iso(-30 * DAY), offMs: 1 })).toEqual({ do: 'stay' });
    expect(move({ ...waiting, since: iso(-30 * DAY), off: true })).toEqual({ do: 'stay' });
  });

  it('4. the 14 days are over and the figure is worse at the same moment (9, line 4, [S21])', () => {
    const worse = verdict({ state: 'no_better', drop: [{ key: 'b', goal: 2 }] });
    const watching = (by: 'ai' | 'kind' | 'staff', ms: number, more: Partial<MoveInput> = {}) =>
      move({
        state: 'watching',
        applied: { by, winner: 'b' },
        verdict: worse,
        since: iso(-ms),
        ...more,
      });
    // Applied by the AI or the kind: back, also on the last moment.
    expect(watching('ai', 14 * DAY)).toEqual({ do: 'return', code: 'worse:2' });
    expect(watching('kind', 14 * DAY)).toEqual({ do: 'return', code: 'worse:2' });
    // Applied by staff: it warns until the 14 days are over, and then it ends.
    expect(watching('staff', 14 * DAY - 1)).toEqual({ do: 'warn', code: 'worse:2' });
    expect(watching('staff', 14 * DAY)).toEqual({ do: 'end', as: 'applied' });
    // Switched off for one millisecond of them: not over yet.
    expect(watching('staff', 14 * DAY, { offMs: 1 })).toEqual({ do: 'warn', code: 'worse:2' });
    // A touch brings the old version back, whoever applied it, also after the 14 days.
    const refusals = [
      { code: 'price_change_most', key: 'a' as const, refused: 0, acts: 900 },
      { code: 'price_change_most', key: 'b' as const, refused: 3, acts: 100 },
    ];
    expect(watching('staff', 15 * DAY, { refusals })).toEqual({
      do: 'return',
      code: 'price_change_most',
    });
    // A broken split while watching: back for the AI, a warning for staff.
    const broken = verdict({ state: 'broken' });
    expect(watching('ai', DAY, { verdict: broken })).toEqual({
      do: 'return',
      code: 'broken_split',
    });
    expect(watching('staff', DAY, { verdict: broken })).toEqual({
      do: 'warn',
      code: 'broken_split',
    });
    // An undo is answered in every state, switched off, and before a figure that cannot be read [S30].
    expect(watching('ai', DAY, { returnCode: 'undo', off: true, now: 'never', offMs: -1 })).toEqual(
      { do: 'return', code: 'undo' },
    );
    expect(watching('ai', 14 * DAY, { off: true })).toEqual({ do: 'stay' });
    expect(() => watching('ai', DAY, { applied: null })).toThrow(
      new TypeError('nextMove: applied'),
    );
  });

  it('5. a currency that appears after the start, names of the prototype, and numbers at 2^53 (7)', () => {
    const specs: LimitSpec[] = [
      {
        code: 'price_floor',
        kind: 'never',
        act: 'charge',
        fact: 'amount',
        op: 'at_least',
        value: { staff: true, type: 'number', per: 'currency' },
      },
      {
        code: 'price_whole',
        kind: 'never',
        act: 'charge',
        fact: 'amount',
        op: 'at_least',
        value: { fixed: 1 },
      },
    ];
    const limits = { rev: 3, values: { 'price_floor:EUR': 1000 }, complete: true };
    const check = (facts: Record<string, unknown>, missing: 'skip' | { waived: string[] }) =>
      checkFacts(specs, limits, 'charge', facts as never, missing);
    const none = { waived: [] };

    expect(check({ amount: 1000, currency: 'EUR' }, none)).toEqual(OK);
    expect(check({ amount: 999, currency: 'EUR' }, 'skip')).toEqual({
      ok: false,
      code: 'price_floor:EUR',
      kind: 'never',
    });
    // The new currency: the version in use goes on, the challenger does not, unless that very key was waived.
    const dollars = { amount: 1500, currency: 'USD' };
    const missing = { ok: false, code: 'price_floor:USD', kind: 'limit_missing' };
    expect(check(dollars, 'skip')).toEqual(OK);
    expect(check(dollars, none)).toEqual(missing);
    expect(check(dollars, { waived: ['price_floor', 'price_floor:EUR'] })).toEqual(missing);
    expect(check(dollars, { waived: ['price_floor:USD'] })).toEqual(OK);
    // The limit of the code binds the new currency all the same.
    expect(check({ amount: 0, currency: 'USD' }, 'skip')).toEqual({
      ok: false,
      code: 'price_whole',
      kind: 'never',
    });
    // No currency, or one that is no text: the fact is missing, also for the version in use.
    const noFact = { ok: false, code: 'price_floor', kind: 'fact_missing' };
    expect(check({ amount: 1500 }, 'skip')).toEqual(noFact);
    expect(check({ amount: 1500, currency: 978 }, 'skip')).toEqual(noFact);
    expect(check({ amount: 1500, currency: '' }, 'skip')).toEqual(noFact);
    // A name every object has is no value of the staff and no fact.
    for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      expect(check({ amount: 1500, currency: name }, none)).toEqual({
        ok: false,
        code: `price_floor:${name}`,
        kind: 'limit_missing',
      });
      expect(check({ amount: 1500, currency: name }, 'skip')).toEqual(OK);
      const named: LimitSpec[] = [{ ...(specs[1] as LimitSpec), fact: name, code: name }];
      expect(checkFacts(named, limits, 'charge', {}, 'skip')).toEqual({
        ok: false,
        code: name,
        kind: 'fact_missing',
      });
      expect(checkFacts(specs, limits, name, dollars, 'skip')).toEqual({
        ok: false,
        code: 'unknown_act',
        kind: 'fact_missing',
      });
      const staffNamed: LimitSpec[] = [
        { ...(specs[0] as LimitSpec), code: name, value: { staff: true, type: 'number' } },
      ];
      expect(checkFacts(staffNamed, limits, 'charge', dollars, none)).toEqual({
        ok: false,
        code: name,
        kind: 'limit_missing',
      });
      expect(missingCodes(staffNamed, limits.values, [])).toEqual([name]);
    }
    // 2^53 is no amount anybody can compare.
    expect(check({ amount: 2 ** 53, currency: 'EUR' }, 'skip').ok).toBe(false);
    expect(check({ amount: 2 ** 53 - 1, currency: 'EUR' }, 'skip')).toEqual(OK);
    expect(check({ amount: 1000.5, currency: 'EUR' }, 'skip').ok).toBe(false);
    expect(check({ amount: '1500', currency: 'EUR' }, 'skip').ok).toBe(false);

    expect(missingCodes(specs, limits.values, ['EUR', 'USD', 'EUR'])).toEqual(['price_floor:USD']);
    expect(missingCodes(specs, limits.values, [])).toEqual(['price_floor']);
    expect(limitsComplete(specs, limits.values, ['EUR'], true)).toBe(true);
    expect(limitsComplete(specs, limits.values, ['EUR'], false)).toBe(false);
    expect(limitsComplete(specs, limits.values, ['EUR', 'USD'], true)).toBe(false);
    expect(limitsComplete(specs, limits.values, [], true)).toBe(false);
  });

  it('6. the number of challengers stays after a drop, and the sign turns for a goal where less is better (2, 3, [S4])', () => {
    const share = (n: number, hits: number) => ({ n, sum: hits, squares: hits, hits });
    const goal: GoalRules = {
      measure: 'share',
      better: 'more',
      baseline: 0.2,
      tolerance: 0.1,
      uncutBaseline: null,
    };
    // The second stage began after `b` was dropped: its share is gone there, but the test began with two.
    const stages: StageTotals[] = [
      {
        shares: { a: 50, b: 25, c: 25 },
        totals: { a: share(2000, 400), b: share(1000, 150), c: share(1000, 260) },
      },
      { shares: { a: 50, c: 50 }, totals: { a: share(3000, 600), c: share(3000, 780) } },
    ];
    const input = {
      goal,
      guards: [],
      stages,
      challengers: ['c' as const],
      drawnCounts: [],
      days: 20,
      minDays: 14,
      complete: false,
      watching: false,
    };
    const answer = verdictOf(input);
    expect(answer.leads.c).toEqual(leadOf(stages, goal, 'c', 0.025 / 2));
    expect(answer.leads.c).not.toEqual(leadOf(stages, goal, 'c', 0.025));
    expect(answer).toMatchObject({ state: 'winner', winner: 'c', drop: [] });
    // While it is watched the error is halved, and the stages since then show one challenger.
    const since = [stages[1] as StageTotals];
    const watched = verdictOf({ ...input, stages: since, watching: true });
    expect(watched.leads.c).toEqual(leadOf(since, goal, 'c', 0.0125));

    // The same figures read as "less is better": every bound turns, and the winner is the worse one.
    const less: GoalRules = { ...goal, better: 'less' };
    const more = leadOf(stages, goal, 'c', 0.0125);
    const turned = leadOf(stages, less, 'c', 0.0125);
    expect(turned.lead).toBe(-more.lead);
    expect(turned.low).toBe(-more.high);
    expect(turned.high).toBe(-more.low);
    expect(turned.enough).toBe(more.enough);
    expect(verdictOf({ ...input, goal: less })).toMatchObject({
      state: 'no_better',
      winner: null,
      drop: [{ key: 'c', goal: 0 }],
    });
    // As a guard goal it turns too: `c` wins by the winner goal and is dropped by the guard.
    expect(verdictOf({ ...input, guards: [{ goal: less, stages }] })).toMatchObject({
      state: 'no_better',
      drop: [{ key: 'c', goal: 1 }],
    });
    // A stage with one unit says nothing and breaks nothing.
    const one: StageTotals[] = [{ shares: { a: 1, c: 1 }, totals: { c: share(1, 1) } }];
    expect(verdictOf({ ...input, stages: one })).toMatchObject({ state: 'too_early', drop: [] });
    expect(leadOf(one, goal, 'c', 0.025)).toMatchObject({ units: 1, enough: false });
  });
});

describe('Review F: findings', () => {
  const revenue: GoalRules = {
    measure: 'amount',
    better: 'more',
    baseline: 30,
    tolerance: 0.1,
    uncutBaseline: 30,
  };
  const even = { a: 1, b: 1 };
  /** 500 of 1,000 units paid 30. */
  const usual = { n: 1000, sum: 15_000, squares: 450_000, hits: 500 };
  const verdictWith = (stages: StageTotals[]) =>
    verdictOf({
      goal: revenue,
      guards: [],
      stages,
      uncut: stages,
      challengers: ['b'],
      drawnCounts: [],
      days: 20,
      minDays: 14,
      complete: false,
      watching: false,
    });

  it('RF1: squares too small for their sum are refused also where the sum cannot be squared (2)', () => {
    // 1,000 units with a sum of 1e156 have squares of at least 1e309, which no number holds: sum² and n · squares
    // both overflowed, compared as equal, and the spread came out as 0: a winner without any doubt, applied by the AI.
    for (const [sum, squares] of [
      [1e156, 1e306],
      [1e200, 1e306],
      [4e307, 1.7e308],
      [1.7e308, 1.7e308],
    ] as const) {
      const large = { n: 1000, sum, squares, hits: 500 };
      for (const key of ['a', 'b'] as const) {
        const totals = { a: usual, b: usual, [key]: large };
        const stages = [{ shares: even, totals }];
        const path = `stages[0].totals.${key}.squares`;
        expect(() => leadOf(stages, revenue, 'b', 0.025)).toThrow(new TypeError(`leadOf: ${path}`));
        expect(() => verdictWith(stages)).toThrow(new TypeError(`verdictOf: ${path}`));
      }
      // The second total is held to the same.
      const sound = [{ shares: even, totals: { a: usual, b: usual } }];
      const uncut = [{ shares: even, totals: { a: usual, b: large } }];
      expect(() => leadOf(sound, revenue, 'b', 0.025, uncut)).toThrow(
        new TypeError('leadOf: uncut[0].totals.b.squares'),
      );
    }
  });

  it('RF1: figures of that size that do fit are still read, and prove what they show (2)', () => {
    // Every one of a million units paid 1e150: the sum cannot be squared, but the squares are the ones it needs.
    const all = { n: 1e6, sum: 1e156, squares: 1e306, hits: 1e6 };
    const same = leadOf([{ shares: even, totals: { a: all, b: all } }], revenue, 'b', 0.025);
    expect(same).toMatchObject({ units: 2e6, lead: 0, enough: true });
    expect(same.low).toBeLessThan(0);
    expect(same.high).toBeGreaterThan(0);
    expect(Number.isFinite(same.high - same.low)).toBe(true);
    // Short by rounding only, and short by two parts in a billion.
    const total = (squares: number) => [
      { shares: even, totals: { a: all, b: { ...all, squares } } },
    ];
    expect(leadOf(total(1e306 * (1 - 0.5e-9)), revenue, 'b', 0.025).units).toBe(2e6);
    expect(() => leadOf(total(1e306 * (1 - 2e-9)), revenue, 'b', 0.025)).toThrow(
      new TypeError('leadOf: stages[0].totals.b.squares'),
    );
    // Half of them paid twice as much: more than the old version, and the bounds say how sure.
    const half = { n: 1e6, sum: 1e156, squares: 2e306, hits: 5e5 };
    const mixed = leadOf([{ shares: even, totals: { a: half, b: all } }], revenue, 'b', 0.025);
    expect(mixed.lead).toBe(0);
    expect(mixed.high).toBeGreaterThan(mixed.low);
  });
});
