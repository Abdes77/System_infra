// @vitest-environment node
// `shouldReturn` where the cases show only points: the whole table of failures, and that worse news
// never keeps a version.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { burstLeast, type ReturnFacts, shouldReturn, splitLeast } from '../src/index.ts';
import { load } from './cases/load.ts';

const { returnFacts } = load('starts.json');
const STARTS = ['stage1', 'stage2', 'stage3', 'stage4', 'later', 'tenants2'] as const;
const start = (name: (typeof STARTS)[number], set: Partial<ReturnFacts> = {}): ReturnFacts => ({
  ...(returnFacts[name] as ReturnFacts),
  ...set,
});
const goesBack = (facts: ReturnFacts) => {
  const answer = shouldReturn(facts);
  return answer !== null && 'cause' in answer;
};

describe('the rule of failures', () => {
  it.each([
    ['stage1', 0.05],
    ['stage2', 0.15],
    ['stage3', 0.5],
    ['stage4', 0.9],
  ] as const)(
    '%s: the same as splitLeast for 0 to 200 old units at a share of %d',
    (name, share) => {
      const table = splitLeast(share);
      expect(start(name).share).toBe(share);
      expect(table).toHaveLength(201);
      const none = { new: 0, old: 0 };
      for (const [old, least] of table.entries()) {
        for (const units of [0, 1, 2, least - 1, least, least + 1, 2 * least]) {
          const count = { new: units, old };
          const kinds: [string, Partial<ReturnFacts>][] = [
            ['failures', { failures: count, most: none, quietEnds: [] }],
            ['most', { failures: none, most: count, quietEnds: [] }],
            ['stop', { failures: none, most: none, quietEnds: [{ code: 'stop', ...count }] }],
          ];
          for (const [code, set] of kinds) {
            const wanted = units >= least ? { cause: 'failures', code } : null;
            expect(shouldReturn(start(name, set)), `${units} against ${old}`).toEqual(wanted);
          }
        }
      }
    },
  );

  it('does not stop at the end of that table', () => {
    const at = (units: number) =>
      shouldReturn(start('stage3', { failures: { new: units, old: 5000 } }));
    // Of 10,000 the deviation is 50: about 3.1 of them are one in a thousand.
    expect(at(5100)).toBeNull();
    expect(at(5400)).toEqual({ cause: 'failures', code: 'failures' });
  });

  it('asks for the share of the draw, and after a touched limit only', () => {
    expect(() => shouldReturn(start('stage1', { share: null }))).toThrow(TypeError);
    const touches = { units: 1, tenants: 1, code: 'x' };
    expect(shouldReturn(start('stage1', { share: null, touches }))).toEqual({
      cause: 'limit',
      code: 'x',
    });
  });
});

describe('more of what is bad', () => {
  const count = fc.record({ new: fc.nat({ max: 80 }), old: fc.nat({ max: 60 }) });
  const now = Date.parse(start('later').now);
  const facts = fc
    .record({
      name: fc.constantFrom(...STARTS),
      isBase: fc.boolean(),
      touches: fc.option(
        fc.record({
          units: fc.nat({ max: 4 }),
          tenants: fc.nat({ max: 3 }),
          code: fc.constant('x'),
        }),
      ),
      failures: count,
      most: count,
      quiet: count,
      burst: fc.option(
        fc.record({
          units: fc.nat({ max: 30 }),
          least: fc.option(fc.integer({ min: 10, max: 25 })),
        }),
      ),
      switched: fc.option(
        fc.record({ tenants: fc.nat({ max: 6 }), active: fc.integer({ min: 6, max: 120 }) }),
      ),
      hoursAgo: fc.option(fc.nat({ max: 200 })),
    })
    .map(({ name, quiet, hoursAgo, ...set }) =>
      start(name, {
        ...set,
        quietEnds: [{ code: 'stop', ...quiet }],
        burstPutInUse:
          hoursAgo === null
            ? null
            : { lastBurstAt: new Date(now - hoursAgo * 3_600_000).toISOString() },
      }),
    );
  const more = fc.record({
    touches: fc.nat({ max: 3 }),
    failures: fc.nat({ max: 20 }),
    most: fc.nat({ max: 20 }),
    quiet: fc.nat({ max: 20 }),
    burst: fc.nat({ max: 20 }),
    switched: fc.nat({ max: 3 }),
  });

  it('never keeps a version that would have gone back', async () => {
    let returns = 0;
    let stays = 0;
    await fc.assert(
      fc.property(facts, more, (before, by) => {
        if (!goesBack(before)) {
          stays++;
          return;
        }
        returns++;
        const { touches, failures, most, burst, switched } = before;
        const after: ReturnFacts = {
          ...before,
          touches: touches && {
            ...touches,
            units: touches.units + by.touches,
            tenants: touches.tenants + by.touches,
          },
          failures: { ...failures, new: failures.new + by.failures },
          most: { ...most, new: most.new + by.most },
          quietEnds: before.quietEnds.map((end) => ({ ...end, new: end.new + by.quiet })),
          burst: burst && { ...burst, units: burst.units + by.burst },
          switched: switched && { ...switched, tenants: switched.tenants + by.switched },
        };
        expect(goesBack(after)).toBe(true);
      }),
      { seed: 44109, numRuns: 5000 },
    );
    expect(returns).toBeGreaterThan(1000);
    expect(stays).toBeGreaterThan(500);
  });

  it('never sends back the base outside a trial', async () => {
    let elsewhere = 0;
    await fc.assert(
      fc.property(facts, (some) => {
        const answer = shouldReturn({ ...some, stage: null, isBase: true });
        if (answer !== null) {
          elsewhere++;
          expect(answer).toEqual({ stay: 'elsewhere' });
        }
      }),
      { seed: 44109, numRuns: 2000 },
    );
    expect(elsewhere).toBeGreaterThan(50);
  });
});

describe('a burst', () => {
  it('is not held back by a time that cannot be read', () => {
    const burst = { units: 12, least: 12 };
    const burstPutInUse = { lastBurstAt: 'unreadable' };
    expect(shouldReturn(start('later', { burst, burstPutInUse }))).toEqual({
      cause: 'burst',
      code: 'burst',
    });
  });

  it('needs 10 failing units also when a smaller least was stored', () => {
    const at = (units: number, least: number) =>
      shouldReturn(start('later', { burst: { units, least } }));
    expect(at(0, 0)).toBeNull();
    expect(at(9, 3)).toBeNull();
    expect(at(10, 3)).toEqual({ cause: 'burst', code: 'burst' });
  });

  it('has a least that rises by half a day at most and never falls below 10', () => {
    let least = burstLeast(3, 7, null) as number;
    const days = [least];
    for (let day = 8; day < 14; day++) {
      least = burstLeast(1000, day, least) as number;
      days.push(least);
    }
    expect(days).toEqual([10, 15, 23, 35, 53, 80, 120]);
    expect(burstLeast(0, 14, least)).toBe(10);
  });

  it('has no least that is no number: a day before that is missing is an error', () => {
    // NaN as the least would say "no burst" for ever.
    expect(() => burstLeast(5, 14, undefined as unknown as null)).toThrow(TypeError);
    expect(() => burstLeast(5, 14, Number.NaN)).toThrow(TypeError);
    expect(burstLeast(5, 14, null)).toBe(15);
  });
});

describe('a ratio', () => {
  it('without its count of results that are not zero is an error, not a silent "not worse"', () => {
    const total = { n: 60, sum: 60, squares: 120 };
    const figures: ReturnFacts['figures'] = [
      {
        key: 'income',
        type: 'ratio',
        better: 'more',
        after: 48,
        mean: 1,
        stages: [{ stage: 2, share: 0.15, new: total, old: total }],
      },
    ];
    expect(() => shouldReturn(start('stage2', { figures }))).toThrow(TypeError);
  });
});
