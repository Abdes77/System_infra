// Tests of the verdict of TOF3-KOF5 (tools/kpi/plans-places.mjs): one taker in every round passes; two, none, or
// one that is counted twice misses; a round or a person lost is no reading. Nothing is measured here.
import { describe, expect, it } from 'vitest';
import { wanted } from '../plans.mjs';
import { KPI, kof5Reading, ROUNDS } from '../plans-places.mjs';

const run = () =>
  Array.from({ length: ROUNDS }, (_, i) => ({
    card: i % 2,
    cardless: 1 - (i % 2),
    refused: 49,
    uses: 1,
  }));
const first = (over: object) => {
  const [one, ...more] = run();
  return { rounds: [{ ...one, ...over }, ...more] as ReturnType<typeof run> };
};

describe('TOF3-KOF5', () => {
  it('one taker in every round: 20', () => {
    const reading = kof5Reading({ rounds: run() });
    expect(reading).toMatchObject({ value: 20, pass: true });
    expect(reading.detail).toContain('10 got it with a card and paid, 10 without; 980 were told');
  });

  it.each([
    ['two takers', { card: 1, refused: 48, uses: 2 }],
    ['two takers of which one is not counted', { card: 1, refused: 48 }],
    ['nobody', { cardless: 0, refused: 50, uses: 0 }],
    ['one taker counted twice', { uses: 2 }],
  ])('%s in one round: missed', (_, over) => {
    expect(kof5Reading(first(over))).toMatchObject({ value: 19, pass: false });
  });

  it('no reading: a round lost, an answer lost', () => {
    expect(() => kof5Reading({ rounds: run().slice(1) })).toThrow('19 rounds');
    expect(() => kof5Reading(first({ refused: 48 }))).toThrow('49 answers');
  });
});

it('the command measures it by its id, with the track or without', () => {
  expect(wanted(['node', 'plans.mjs', '--only', KPI])).toEqual([KPI]);
  expect(wanted(['node', 'plans.mjs', '--only', 'KOF5'])).toEqual([KPI]);
});
