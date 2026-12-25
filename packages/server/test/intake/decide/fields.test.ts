// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { decideField, decideRecord, fieldHash } from '../../../src/intake/decide/fields.ts';
import type { FieldAnswer, FieldFacts, Stored } from '../../../src/intake/decide/types.ts';
import { type Decide, type Played, playHistories } from './history.ts';
import { fieldsSuite } from './suites/fields.ts';

fieldsSuite({ fieldHash, decideField, decideRecord });

describe('Q40.609 odd values', () => {
  const ODD: readonly Stored[] = [
    ...[
      null,
      '',
      ' ',
      'null',
      '\u0000',
      '\ud800',
      '\ufffd',
      '__proto__',
      'a\nb',
      'a b',
      'x'.repeat(100_000),
    ],
    ...[0, -0, Number.MAX_SAFE_INTEGER, 1e-9, true, false, [], ['']],
    ...[['a', 'b'], ['a,b'], { amount: -0, currency: 'EUR' }, { currency: 'EUR', amount: 1 }],
  ];
  for (const value of ODD) Object.freeze(value);

  it('never throws and changes nothing it was given', () => {
    const bases = [null, 'no hash at all', ...ODD.map((v) => fieldHash('p', 'f', v))];
    for (const value of ODD) {
      const source = Object.freeze({ read: true as const, value });
      for (const here of ODD) {
        for (const base of bases) {
          const facts = { fieldId: 'f', required: false, wins: null, source, here, base };
          const { does } = decideField('p', Object.freeze(facts));
          // Two values are the same one exactly when their bases are.
          expect(does === 'same').toBe(fieldHash('p', 'f', value) === fieldHash('p', 'f', here));
        }
      }
    }
  });
});

const SEED = 51;
let played: Played | undefined;
/** The 10,000 histories, played once for all tests that ask about them. */
const all = (): Played => {
  played ??= playHistories(decideField, { seed: SEED, histories: 10_000, start: 'any' });
  return played;
};

describe('KIMP51 nothing lost', () => {
  it('overwrites nothing a person typed here unless a person said so', () => {
    const { losses, firstLoss } = all();
    expect(losses, firstLoss).toBe(0);
  });
  it('and plenty happened in these histories', () => {
    const { takes, asks, decided, refilled, settled } = all();
    expect(takes).toBeGreaterThanOrEqual(5_000);
    expect(asks).toBeGreaterThanOrEqual(1_000);
    expect(decided).toBeGreaterThanOrEqual(200);
    expect(refilled).toBeGreaterThanOrEqual(300);
    expect(settled).toBeGreaterThanOrEqual(5_000);
  });
  it('nor when every field starts as a first match', () => {
    const first = playHistories(decideField, { seed: SEED, histories: 2_000, start: 'first' });
    expect(first.losses, first.firstLoss).toBe(0);
    expect(first.unexplained, first.firstUnexplained).toBe(0);
    expect(first.takes).toBeGreaterThan(1_000);
  });
});

describe('KIMP51 both sides equal', () => {
  it('leaves no field different without a reason, and asks about none without one', () => {
    const { unexplained, firstUnexplained, groundless, firstGroundless } = all();
    expect(unexplained, firstUnexplained).toBe(0);
    expect(groundless, firstGroundless).toBe(0);
  });
  // A field asks after it was read empty while it is required (line 3 moves the base), or after its
  // base was lost while the source changed (line 9 moves it): `groundless` counts every other ask.
  it('where nobody touches a field here, asks only for a named reason', () => {
    const options = { seed: SEED, histories: 5_000, start: 'any', nobodyHere: true } as const;
    const quiet = playHistories(decideField, options);
    expect(quiet.groundless, quiet.firstGroundless).toBe(0);
    expect(quiet.unexplained, quiet.firstUnexplained).toBe(0);
    expect(quiet.losses, quiet.firstLoss).toBe(0);
    expect(quiet.refilled).toBe(0);
    expect(quiet.asks - quiet.askedAfterLostBase).toBeGreaterThan(100);
    expect(quiet.settled).toBeGreaterThan(5_000);
  });
});

describe('KIMP51 the model catches a wrong rule', () => {
  /** The real rules, but the fields `where` picks are taken. */
  const taking =
    (where: (f: FieldFacts, a: FieldAnswer) => boolean): Decide =>
    (projectId, f) => {
      const answer = decideField(projectId, f);
      if (!f.source.read || !where(f, answer)) return answer;
      const base = fieldHash(projectId, f.fieldId, f.source.value);
      return { ...answer, does: 'take', base, differs: false };
    };
  const play = (decide: Decide, start: 'any' | 'first' = 'any') =>
    playHistories(decide, { seed: SEED, histories: 2_000, start });

  it('line 6 takes when nothing is said', () => {
    const wrong = play(taking((f, a) => a.does === 'ask' && f.base !== null && f.wins === null));
    expect(wrong.losses).toBeGreaterThan(0);
    // The log says what happened, for whoever has to find the mistake.
    expect(wrong.firstLoss).toMatch(/^history \d+, field-\d\n {2}(created|first match)/);
    expect(wrong.firstLoss).toMatch(/\n {2}run.*: take .*\n {2}LOSS: .*$/);
  });
  it('line 9 takes when nothing is said', () => {
    const wrong = play(
      taking((f, a) => a.differs && f.wins === null),
      'first',
    );
    expect(wrong.losses).toBeGreaterThan(0);
  });
  it('line 7 takes', () => {
    const empty = (f: FieldFacts) => f.source.read && f.source.value === null;
    const wrong = play(
      taking((f, a) => a.does === 'keep' && f.base === null && empty(f) && a.issue === null),
    );
    expect(wrong.losses).toBeGreaterThan(0);
  });
  it('whatever would ask takes', () => {
    expect(play(taking((_, a) => a.does === 'ask')).losses).toBeGreaterThan(0);
  });
  it('line 6 takes after the decision here', () => {
    // Only line 6 keeps the value of a field with a known base, without an issue, and moves the base.
    const line6 = (f: FieldFacts, a: FieldAnswer) =>
      a.does === 'keep' && f.base !== null && a.base !== f.base && a.issue === null;
    expect(play(taking((f, a) => f.wins === 'here' && line6(f, a))).losses).toBeGreaterThan(0);
  });
  it('line 5 keeps', () => {
    const wrong = play((projectId, f) => {
      const answer = decideField(projectId, f);
      const unchanged = f.base === fieldHash(projectId, f.fieldId, f.here);
      return answer.does === 'take' && unchanged ? { ...answer, does: 'keep' } : answer;
    });
    expect(wrong.unexplained).toBeGreaterThan(0);
    expect(wrong.firstUnexplained).toMatch(/\n {2}UNEXPLAINED: .*$/);
  });
});
