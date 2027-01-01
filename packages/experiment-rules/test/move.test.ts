// @vitest-environment node
// What holds for every input of the next move, beside the frozen cases (`cases.test.ts`), with `fast-check` and a
// fixed seed, and the doubts the cases do not name.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Key, Move, MoveInput, Verdict } from '../src/index.ts';
import { nextMove } from '../src/index.ts';
import { frozen } from './generate.ts';

const RUN = { seed: 709, numRuns: 10_000 };
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 2, 5, 12);
const iso = (ms: number) => new Date(NOW + ms).toISOString();

const challenger = fc.constantFrom<Key>('b', 'c', 'd');
const challengers = fc.subarray<Key>(['b', 'c', 'd']);

const verdict: fc.Arbitrary<Verdict> = fc
  .record({
    state: fc.constantFrom<Verdict['state']>(
      'too_early',
      'winner',
      'winner',
      'winner',
      'no_better',
      'no_difference',
      'undecided',
      'broken',
    ),
    named: challenger,
    worse: fc.oneof(
      { weight: 2, arbitrary: fc.constant<Key[]>([]) },
      { weight: 1, arbitrary: challengers },
    ),
    goals: fc.tuple(fc.nat(2), fc.nat(2), fc.nat(2)),
    leadsDiffer: fc.boolean(),
  })
  .map(({ state, named, worse, goals, leadsDiffer }) => ({
    state,
    winner: state === 'winner' ? named : null,
    drop: worse.map((key, i) => ({ key, goal: goals[i] ?? 0 })),
    leads: {},
    leadsDiffer,
  }));

/** For each code a row of `a`, and rows of some challengers, in any order. */
const refusals: fc.Arbitrary<MoveInput['refusals']> = fc
  .uniqueArray(fc.constantFrom('price_floor', 'cap'), { maxLength: 2 })
  .chain((codes) =>
    fc.tuple(
      ...codes.map((code) =>
        challengers.chain((keys) =>
          fc.tuple(
            ...(['a', ...keys] as Key[]).map((key) =>
              fc.record({
                code: fc.constant(code),
                key: fc.constant(key),
                refused: key === 'a' ? fc.nat(3) : fc.nat(25),
                acts: fc.nat(100),
              }),
            ),
          ),
        ),
      ),
    ),
  )
  .chain((rows) => fc.shuffledSubarray(rows.flat(), { minLength: rows.flat().length }));

const input: fc.Arbitrary<MoveInput> = fc
  .record({
    state: fc.constantFrom('running' as const, 'running' as const, 'waits' as const, 'watching'),
    verdict: fc.option(verdict, { freq: 8 }),
    mode: fc.constantFrom('staff_first' as const, 'ai_applies' as const),
    limitsComplete: fc.boolean(),
    applied: fc.record({
      by: fc.constantFrom('ai' as const, 'kind' as const, 'staff' as const),
      winner: challenger,
    }),
    dropped: challengers,
    returnCode: fc.option(fc.constantFrom('undo', 'no_claims'), { freq: 3 }),
    refusals: fc.oneof(
      { weight: 2, arbitrary: fc.constant([]) },
      { weight: 1, arbitrary: refusals },
    ),
    off: fc.boolean(),
    days: fc.constantFrom(0, 1, 14, 15, 30, 31),
    lessMs: fc.constantFrom(0, 1, DAY),
  })
  .map(({ days, lessMs, applied, ...rest }) =>
    frozen({
      ...rest,
      state: rest.state as MoveInput['state'],
      applied: rest.state === 'watching' ? applied : null,
      now: iso(0),
      since: iso(-days * DAY),
      offMs: lessMs,
    }),
  );

const holds = (property: (given: MoveInput) => void) =>
  fc.assert(fc.property(input, property), RUN);

/** `given` with neither switch-off nor a wanted return. */
const calm = (given: MoveInput): MoveInput => ({ ...given, off: false, returnCode: null });

const base: MoveInput = {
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
};
const refusedB = (refused: number, acts: number, baseActs: number): Move =>
  nextMove({
    ...base,
    refusals: [
      { code: 'cap', key: 'a', refused: 0, acts: baseActs },
      { code: 'cap', key: 'b', refused, acts },
    ],
  });

describe('nextMove', () => {
  it('applies only a clean winner of a running test in the right mode', async () => {
    let applies = 0;
    await holds((given) => {
      for (const asked of [given, calm(given)]) {
        const move = nextMove(asked);
        if (move.do !== 'apply') continue;
        applies += 1;
        expect(asked).toMatchObject({ state: 'running', mode: 'ai_applies', limitsComplete: true });
        expect(asked.off).toBe(false);
        expect(asked.verdict).toMatchObject({
          state: 'winner',
          winner: move.winner,
          leadsDiffer: false,
        });
      }
    });
    expect(applies).toBeGreaterThan(100);
  });

  it('answers only stay, declined or return while it waits', async () => {
    const seen = new Set<string>();
    await holds((given) => {
      const waits: MoveInput = { ...given, state: 'waits', applied: null };
      for (const asked of [waits, calm(waits)]) {
        const move = nextMove(asked);
        seen.add(move.do === 'end' ? move.as : move.do);
      }
    });
    expect([...seen].sort()).toEqual(['declined', 'return', 'stay']);
  });

  it('answers only stay or return while switched off', async () => {
    await holds((given) => {
      const code = given.returnCode;
      expect(nextMove({ ...given, off: true })).toEqual(
        code === null ? { do: 'stay' } : { do: 'return', code },
      );
    });
  });

  it('returns for every return code, also with times and figures that cannot be read', async () => {
    const text = fc.constantFrom('soon', '', iso(0));
    const figure = fc.constantFrom(Number.NaN, -1, 0.5, Number.POSITIVE_INFINITY, 3);
    const row = fc.record({
      code: fc.constant('cap'),
      key: challenger,
      refused: figure,
      acts: figure,
    });
    await fc.assert(
      fc.property(
        input,
        fc.string(),
        fc.record({ now: text, since: text, offMs: figure, refusals: fc.array(row) }),
        (given, code, bad) => {
          const move = nextMove({ ...given, ...bad, applied: null, returnCode: code });
          expect(move).toEqual({ do: 'return', code });
        },
      ),
      RUN,
    );
  });

  it('never drops or applies a version that is dropped already', async () => {
    await holds((given) => {
      const move = nextMove(calm(given));
      if (move.do === 'drop') expect(given.dropped).not.toContain(move.key);
      if (move.do === 'apply') expect(given.dropped).not.toContain(move.winner);
    });
  });

  it('comes to another answer when each drop is added to dropped', async () => {
    let longest = 0;
    await holds((given) => {
      let asked = calm(given);
      let drops = 0;
      for (let move = nextMove(asked); move.do === 'drop'; move = nextMove(asked)) {
        asked = { ...asked, dropped: [...asked.dropped, move.key] };
        drops += 1;
        expect(drops).toBeLessThanOrEqual(3);
      }
      longest = Math.max(longest, drops);
    });
    expect(longest).toBe(3);
  });

  it('does not ask the mode while it waits or is watched', async () => {
    await holds((given) => {
      if (given.state === 'running') return;
      const answers = (['staff_first', 'ai_applies'] as const).map((mode) =>
        nextMove({ ...calm(given), mode }),
      );
      expect(answers[0]).toEqual(answers[1]);
    });
  });

  it('counts a chance of exactly 0.001 as a touch, whatever the rounding', () => {
    // A tenth of the acts and 3 refusals to none: 0.1³.
    for (const acts of [3, 7, 10, 11, 123, 5000]) {
      expect(refusedB(3, acts, 9 * acts)).toEqual({ do: 'drop', key: 'b', code: 'cap' });
      expect(refusedB(3, acts * 10 + 1, 90 * acts)).toEqual({ do: 'stay' });
    }
  });

  it('refuses two rows of one version and code: each alone would look small', () => {
    const row = { code: 'cap', key: 'b', refused: 5, acts: 100 } as const;
    const a = { code: 'cap', key: 'a', refused: 0, acts: 200 } as const;
    expect(() => nextMove({ ...base, refusals: [a, row, { ...row }] })).toThrow(
      new TypeError('nextMove: refusals[2] (repeated)'),
    );
  });

  it.each(['waits', 'watching', 'running'] as const)(
    'refuses a bad row also where it is not read: %s, and switched off',
    (state) => {
      const applied = { by: 'ai', winner: 'b' } as const;
      const refusals = [{ code: 'cap', key: 'c', refused: 1, acts: 9 }] as const;
      for (const off of [true, false]) {
        expect(() => nextMove({ ...base, state, applied, refusals, off })).toThrow(
          new TypeError('nextMove: refusals[0] (no row of a)'),
        );
      }
    },
  );

  it('refuses a winner without a name', () => {
    const nameless: Verdict = {
      state: 'winner',
      winner: null,
      drop: [],
      leads: {},
      leadsDiffer: false,
    };
    expect(() => nextMove({ ...base, verdict: nameless })).toThrow(
      new TypeError('nextMove: verdict.winner'),
    );
  });
});
