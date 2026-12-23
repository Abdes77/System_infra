// The form of the expected results of managed accounts (TADMS02b). The numbers are the spec's, worked out
// by hand; what is tested here is that they can be read, are complete and agree with themselves. The
// rules are held to them in the tests of choose-rules.ts, deposit-amount.ts and deposit-loss.ts.
import { describe, expect, it } from 'vitest';
import {
  choiceCase,
  choiceCases,
  moneyState,
  moneyStates,
  moneyTimeline,
  moneyTimelines,
} from './read.ts';

const ids = (list: readonly { id: string }[]) => list.map((one) => one.id);

/** Every member below a value with its name, so that a new member is looked at too. */
function* members(value: unknown, name = ''): Generator<[string, unknown]> {
  yield [name, value];
  if (typeof value !== 'object' || value === null) return;
  for (const [key, inner] of Object.entries(value)) yield* members(inner, key);
}

describe('the expected results', () => {
  it('are 12 tenants, 30 states of the money and 6 timelines, each id once', () => {
    for (const [list, size] of [
      [choiceCases(), 12],
      [moneyStates(), 30],
      [moneyTimelines(), 6],
    ] as const) {
      expect(list).toHaveLength(size);
      expect(new Set(ids(list)).size).toBe(size);
    }
    expect(ids(moneyTimelines())).toEqual([1, 2, 3, 4, 5, 6].map((n) => `money-${n}`));
  });

  it('have safe integers for numbers and a filled why wherever there is one', () => {
    let whys = 0;
    for (const one of [...choiceCases(), ...moneyStates(), ...moneyTimelines()]) {
      for (const [name, value] of members(one)) {
        if (typeof value === 'number') expect(value, one.id).toSatisfy(Number.isSafeInteger);
        if (name !== 'why') continue;
        whys++;
        expect(String(value).trim().length, one.id).toBeGreaterThan(10);
      }
    }
    expect(whys).toBeGreaterThan(12 + 30 + 6);
  });

  it('are refused when an amount is no safe integer, a why is empty or a member is unknown', () => {
    const [state] = moneyStates();
    const [tenant] = choiceCases();
    const [timeline] = moneyTimelines();
    if (!state || !tenant || !timeline) throw new Error('nothing to read');
    const free = (value: unknown) => ({ ...state, expect: { ...state.expect, free: value } });
    expect(moneyState.safeParse(free(-1)).success).toBe(true);
    for (const wrong of [1.5, 2 ** 53, '1', null, undefined]) {
      expect(moneyState.safeParse(free(wrong)).success, String(wrong)).toBe(false);
    }
    for (const [schema, one] of [
      [choiceCase, tenant],
      [moneyState, state],
    ] as const) {
      expect(schema.safeParse(one).success).toBe(true);
      expect(schema.safeParse({ ...one, why: ' ' }).success).toBe(false);
      expect(schema.safeParse({ ...one, more: 1 }).success).toBe(false);
    }
    expect(moneyTimeline.safeParse(timeline).success).toBe(true);
    const back = { ...timeline, steps: timeline.steps.toReversed() };
    expect(moneyTimeline.safeParse(back).success).toBe(false);
  });
});

describe('a tenant and its answer', () => {
  it('have at least one place, nothing begun beyond the answer, and only a ready request that ends', () => {
    for (const { id, given, expect: answer } of choiceCases().flatMap((one) => [
      one,
      ...(one.next ?? []).map((later) => ({ ...later, id: `${one.id}, later` })),
    ])) {
      expect(answer.places, id).toBe(Math.max(1, answer.open.length));
      expect(answer.open, id).toEqual(expect.arrayContaining(answer.begin));
      for (const p of answer.leave) expect(given.platforms[p].request?.state, id).toBe('ready');
      for (const s of answer.states) {
        const { request, managedAccountId, connectedAccountId } = given.platforms[s.platform];
        if (s.state === 'ready') expect([managedAccountId, connectedAccountId], id).toContain(s.id);
        if (s.state === 'preparing') expect(s.id, id).toBe(request?.accountId);
      }
      const waits = Object.entries(given.platforms).filter(([, p]) =>
        ['waiting', 'ready'].includes(p.request?.state ?? ''),
      );
      expect(Object.keys(answer.passedOverAt).sort(), id).toEqual(waits.map(([p]) => p).sort());
    }
  });
});

describe('a timeline', () => {
  it('ends with what really left, and never sends or counts more than was paid', () => {
    for (const { id, steps, expect: end } of moneyTimelines()) {
      let paid = 0;
      const moves: { at: number; minor: number }[] = [];
      const seen = new Set<string>();
      const deposits = new Set<string>();
      for (const step of steps) {
        const at = `${id}, hour ${step.hour}`;
        if (step.event === 'paid') paid += step.minor;
        if ('account' in step) seen.add(step.account);
        if ((step.event === 'in' || step.event === 'back') && step.sent !== null) {
          const { deposit, answer, movedAtHour } = step.sent;
          expect(deposits.has(deposit), at).toBe(false);
          deposits.add(deposit);
          if (answer !== 'none') expect(movedAtHour, at).toBe(answer === 'done' ? step.hour : null);
          if (movedAtHour !== null) moves.push({ at: movedAtHour, minor: step.deltaMinor });
        }
        if (step.event === 'list') {
          for (const name of [step.deposit, step.silence ?? null]) {
            if (name !== null) expect(deposits.has(name), at).toBe(true);
          }
        }
        const accounts = step.event === 'deleted' ? [] : [...seen];
        const known = Object.values(step.putIn).reduce((sum, n) => sum + n, 0);
        if (step.event !== 'paid') expect(Object.keys(step.putIn), at).toEqual(accounts);
        expect(known, at).toBeLessThanOrEqual(paid);
        const out = moves.filter((m) => m.at <= step.hour).reduce((sum, m) => sum + m.minor, 0);
        expect(out, at).toBeLessThanOrEqual(paid);
      }
      expect(
        moves.reduce((sum, m) => sum + m.minor, 0),
        id,
      ).toBe(end.outMinor);
      expect(end.outMinor, id).toBeLessThanOrEqual(paid);
    }
  });
});
