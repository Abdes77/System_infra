// The tests of a page that draws by itself. `page.test.ts` (happy-dom) and `page.node.test.ts` (node)
// both call it.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  drawArm,
  drawTestUnit,
  type PageAnswer,
  pageArm,
  type Stage,
  type VersionKey,
} from '../src/index.ts';

const ID = '0190f200-0000-7000-8000-00000000ab01';
const NOW = '2026-12-23T10:00:00.000Z';
const at = (ms: number): Date => new Date(Date.parse(NOW) + ms);

const stage = (no: number, shares: Stage['shares']): Stage => ({ no, from: NOW, shares });
/** Units with these versions: in stage 1 all four versions have a part, in stage 2 `b` has none. */
const STAGES = [
  stage(1, { a: 2500, b: 2500, c: 2500, d: 2500 }),
  stage(2, { a: 5000, b: 0, c: 5000 }),
];
const TEST = { id: ID, stages: STAGES };

/** A unit that is drawn into `first` in stage 1 and into `second` in stage 2. */
function unitOf(first: VersionKey, second: VersionKey): string {
  for (let i = 0; ; i += 1) {
    const unit = `visitor:${i}`;
    if (drawArm(TEST, unit, 1).version === first && drawArm(TEST, unit, 2).version === second) {
      return unit;
    }
  }
}
const allow = (...keys: VersionKey[]): PageAnswer['allowed'] =>
  keys.map((version) => ({ version, ref: `ref-${version}`, content: null }));

const ANSWER: PageAnswer = {
  testId: ID,
  allowed: allow('a', 'b', 'c'),
  stages: STAGES,
  current: 'a',
  newUnitsUntil: at(5_000).toISOString(),
  validUntil: at(10_000).toISOString(),
};
/** The winner `b` is in use. */
const WATCHING = { current: 'b' } as const;
/** No test, or one that is paused, off or going back. */
const NOBODY = { allowed: allow('a'), stages: [], newUnitsUntil: null } as const;
const BC = unitOf('b', 'c');
const DC = unitOf('d', 'c');
const AA = unitOf('a', 'a');
const ONLY_WINNER = { ...WATCHING, allowed: allow('b') } as const;

type Case = [
  name: string,
  over: Partial<PageAnswer>,
  unit: { unit: string; stage?: number } | null,
  ms: number,
  version: VersionKey | 'none',
  counts: VersionKey | null,
  stage: number | null,
];
const CASES: readonly Case[] = [
  ['a new unit is drawn in the newest stage', {}, { unit: BC }, 0, 'c', 'c', 2],
  ['a unit keeps its stage', {}, { unit: BC, stage: 1 }, 0, 'b', 'b', 1],
  ['a stage the test does not have is none', {}, { unit: BC, stage: 7 }, 0, 'c', 'c', 2],
  ['not allowed: `a`, counted where it was drawn', {}, { unit: DC, stage: 1 }, 0, 'a', 'd', 1],
  ['the same while a winner is in use', WATCHING, { unit: DC, stage: 1 }, 0, 'a', 'd', 1],
  ['no unit', {}, null, 0, 'a', null, null],
  ['no unit while a winner is in use', WATCHING, null, 0, 'b', null, null],
  [
    'no unit, the winner is not allowed',
    { ...WATCHING, allowed: allow('a', 'c') },
    null,
    0,
    'a',
    null,
    null,
  ],
  ['the last moment for a new unit', {}, { unit: BC }, 4_999, 'c', 'c', 2],
  ['after it', {}, { unit: BC }, 5_000, 'a', null, null],
  ['after it with a stage of the test', {}, { unit: BC, stage: 1 }, 5_000, 'b', 'b', 1],
  ['after it with another stage', {}, { unit: BC, stage: 7 }, 5_000, 'a', null, null],
  ['no new units', { newUnitsUntil: null }, { unit: BC }, 0, 'a', null, null],
  [
    'no new units while a winner is in use',
    { ...WATCHING, newUnitsUntil: null },
    { unit: BC },
    0,
    'b',
    null,
    null,
  ],
  ['no stages', NOBODY, { unit: BC, stage: 1 }, 0, 'a', null, null],
  [
    'no stages, whatever else is said',
    { stages: [], ...WATCHING },
    { unit: BC },
    0,
    'b',
    null,
    null,
  ],
  ['no test', { ...NOBODY, testId: null }, { unit: BC }, 0, 'a', null, null],
  ['the last moment', {}, { unit: BC, stage: 1 }, 10_000, 'b', 'b', 1],
  ['after `validUntil`', {}, { unit: BC, stage: 1 }, 10_001, 'a', null, null],
  ['after it while a winner is in use', WATCHING, { unit: BC, stage: 1 }, 10_001, 'a', null, null],
  ['after it without a unit', WATCHING, null, 10_001, 'a', null, null],
  ['a time that cannot be read', { ...WATCHING, validUntil: '' }, null, 0, 'a', null, null],
  ['nothing is allowed', { allowed: [] }, { unit: BC, stage: 1 }, 0, 'none', 'b', 1],
  ['nothing is allowed, no unit', { allowed: [] }, null, 0, 'none', null, null],
  ['nothing is allowed, too late', { allowed: [] }, null, 10_001, 'none', null, null],
  // A limit stops `a`, and the watched winner may be given.
  ['`a` is stopped: its unit has the winner', ONLY_WINNER, { unit: AA }, 0, 'b', 'a', 2],
  ['`a` is stopped: so has a unit of one that is out', ONLY_WINNER, { unit: DC }, 0, 'b', 'c', 2],
  ['`a` is stopped: the unit of the winner', ONLY_WINNER, { unit: BC, stage: 1 }, 0, 'b', 'b', 1],
  ['`a` is stopped: nobody is known', ONLY_WINNER, null, 0, 'b', null, null],
  ['`a` is stopped, too late', ONLY_WINNER, { unit: AA }, 10_001, 'none', null, null],
  [
    '`a` and the version in use are stopped',
    { ...ONLY_WINNER, allowed: allow('c') },
    { unit: DC, stage: 1 },
    0,
    'none',
    'd',
    1,
  ],
];

export function registerPageTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('pageArm', () => {
    it.each(CASES)('%s', (_, over, unit, ms, version, counts, no) => {
      const answer = { ...ANSWER, ...over };
      expect(pageArm(answer, unit, at(ms))).toEqual({ version, counts, stage: no });
    });

    it('takes an answer that was sent as JSON', () => {
      const sent = JSON.parse(JSON.stringify(ANSWER)) as PageAnswer;
      expect(pageArm(sent, { unit: BC, stage: 1 }, at(0))).toEqual({
        version: 'b',
        counts: 'b',
        stage: 1,
      });
    });
  });

  describe('drawTestUnit', () => {
    it('draws a known unit always, any other one only while the test takes new units', () => {
      for (const takesNew of [true, false]) {
        expect(drawTestUnit(TEST, { unit: BC, stage: 1 }, takesNew)).toEqual({
          version: 'b',
          stage: 1,
          share: 2500,
        });
      }
      const drawn = { version: 'c', stage: 2, share: 5000 };
      for (const unit of [{ unit: BC }, { unit: BC, stage: undefined }, { unit: BC, stage: 0 }]) {
        expect(drawTestUnit(TEST, unit, true)).toEqual(drawn);
        expect(drawTestUnit(TEST, unit, false)).toBeNull();
      }
    });
  });
}
