// @vitest-environment node
// What holds for every input of the guard, beside the frozen cases (`cases.test.ts`), with `fast-check` and a fixed
// seed. Each reason to pause is drawn as such, so that the tests know it without reading a time.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { GuardAnswer, GuardInput, Key, LimitAnswer } from '../src/index.ts';
import { chooseVersion } from '../src/index.ts';

const RUN = { seed: 708, numRuns: 10_000 };
const NOW = Date.UTC(2026, 2, 5, 12);
const iso = (ms: number) => new Date(NOW + ms).toISOString();

const key = fc.constantFrom<Key>('a', 'b', 'c', 'd');
const often = <T>(usual: T, ...others: T[]) =>
  fc.oneof(
    { weight: 4, arbitrary: fc.constant(usual) },
    { weight: 1, arbitrary: fc.constantFrom(...others) },
  );

/** Milliseconds from now, or null for a text that is no time. */
const readAt = often<number | null>(0, -10_001, -10_000, 10_000, 10_001, -3_600_000, null);
const watchedUntil = often<number | null>(3_600_000, 1, 0, -1, -3_600_000, null);
const time = (ms: number | null) => (ms === null ? 'soon' : iso(ms));

const answer: fc.Arbitrary<LimitAnswer> = fc.oneof(
  fc.constant({ ok: true } as const),
  fc.record({
    ok: fc.constant(false as const),
    code: fc.constantFrom('price_floor', 'no_claims'),
    kind: fc.constantFrom('never', 'most', 'fact_missing', 'limit_missing'),
  }),
);

const situation = fc.record({
  isOpen: often(true, false),
  state: fc.constantFrom('running' as const, 'waits' as const, 'watching' as const),
  winner: fc.constantFrom<Key | null>('b', 'c', 'd', null),
  returnWanted: often(false, true),
  // Never `a`: the old version cannot be dropped.
  dropped: fc.subarray<Key>(['b', 'c', 'd']),
  watchedUntil,
  readAt,
  nowIsRead: often(true, true, true, false),
  revDiffers: often(0, 1, -1),
  off: often(false, true),
  takesPart: often(true, false),
  drawn: fc.option(key, { freq: 6 }),
  answers: fc.record({ a: answer, b: answer, c: answer, d: answer }),
});
type Situation = typeof situation extends fc.Arbitrary<infer T> ? T : never;

interface Seen {
  got: GuardAnswer;
  draws: number;
  checked: Key[];
}

function run(s: Situation): Seen {
  let draws = 0;
  const checked: Key[] = [];
  const input: GuardInput = {
    open: s.isOpen
      ? {
          state: s.state,
          winner: s.winner,
          returnWanted: s.returnWanted,
          dropped: s.dropped,
          watchedUntil: time(s.watchedUntil),
          limitsRev: 7,
        }
      : null,
    now: s.nowIsRead ? iso(0) : 'now',
    readAt: time(s.readAt),
    off: s.off,
    takesPart: s.takesPart,
    limitsRev: 7 + s.revDiffers,
    draw: () => {
      draws += 1;
      return s.drawn;
    },
    check: (asked) => {
      checked.push(asked);
      return s.answers[asked];
    },
  };
  return { got: chooseVersion(input), draws, checked };
}

const isPaused = (s: Situation): boolean =>
  !s.nowIsRead ||
  s.revDiffers !== 0 ||
  s.readAt === null ||
  Math.abs(s.readAt) > 10_000 ||
  s.watchedUntil === null ||
  s.watchedUntil <= 0;

const holds = (property: (s: Situation, seen: Seen) => void) =>
  fc.assert(
    fc.property(situation, (s) => property(s, run(s))),
    RUN,
  );

describe('chooseVersion', () => {
  it('never gives a dropped version', async () => {
    await holds((s, { got }) => {
      expect(s.dropped).not.toContain(got.give);
    });
  });

  it('gives only a version that check was asked for and allowed, with at most two questions', async () => {
    await holds((s, { got, checked }) => {
      expect([1, 2]).toContain(checked.length);
      if (got.give === 'none') {
        expect(checked).toContain('a');
        expect(checked.some((asked) => s.answers[asked].ok)).toBe(false);
      } else {
        expect(checked).toContain(got.give);
        expect(s.answers[got.give].ok).toBe(true);
      }
    });
  });

  it('gives a or none, and draws nothing, when there is no test or it is off, returning or paused', async () => {
    const seen = new Set<string>();
    await holds((s, { got, draws, checked }) => {
      if (s.isOpen && !s.off && !s.returnWanted && !isPaused(s)) return;
      seen.add(got.why);
      expect(['a', 'none']).toContain(got.give);
      expect(draws).toBe(0);
      expect(got.counts).toBeNull();
      expect(checked).toEqual(['a']);
    });
    expect([...seen].sort()).toEqual(['no_test', 'none_allowed', 'off', 'paused', 'returning']);
  });

  it('pauses for every reason alone, also a time that cannot be read', async () => {
    await holds((s) => {
      const calm = { ...s, isOpen: true, off: false, returnWanted: false };
      const allowed = { ...calm, answers: { ...s.answers, a: { ok: true } as const } };
      const { got } = run(allowed);
      expect(got.why === 'paused').toBe(isPaused(s));
    });
  });

  it('counts the unit in the drawn version whenever one was drawn, and draws once at most', async () => {
    await holds((s, { got, draws }) => {
      expect(draws).toBeLessThanOrEqual(1);
      expect(got.counts).toBe(draws === 1 ? s.drawn : null);
    });
  });

  it('gives the version in use to a unit outside the test: the winner only while it is watched', async () => {
    await holds((s, { got }) => {
      if (got.why !== 'not_taking_part') return;
      const isWinner = s.state === 'watching' && s.winner !== null && !s.dropped.includes(s.winner);
      expect(got.give).toBe(isWinner ? s.winner : 'a');
    });
  });

  it('while watching gives nothing only when no version that may stand in is allowed', async () => {
    const seen = new Set<string>();
    await holds((s, { got }) => {
      const isGoing = s.isOpen && !s.off && !s.returnWanted && !isPaused(s);
      if (!isGoing || s.state !== 'watching' || !s.winner || s.dropped.includes(s.winner)) return;
      const refused = (asked: Key) => !s.answers[asked].ok;
      const drawn = got.counts;
      if (got.give === s.winner && refused('a') && drawn !== s.winner) seen.add(`for ${drawn}`);
      if (got.give !== 'none') return;
      const isLeft = drawn !== null && drawn !== s.winner && !s.dropped.includes(drawn);
      const isOther = isLeft && drawn !== 'a';
      expect(refused('a') && refused(isOther ? drawn : s.winner)).toBe(true);
    });
    // The unit of `a`, of a challenger that is out, and nobody.
    expect([...seen].sort()).toEqual(['for a', 'for b', 'for c', 'for d', 'for null']);
  });

  it('reports the first refusal, and only a refusal', async () => {
    await holds((s, { got, checked }) => {
      const refused = checked.find((asked) => !s.answers[asked].ok);
      const first = refused && s.answers[refused];
      expect(got.touch).toEqual(first && !first.ok ? { key: refused, code: first.code } : null);
    });
  });
});
