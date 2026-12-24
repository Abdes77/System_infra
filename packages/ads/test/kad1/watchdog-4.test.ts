// @vitest-environment node
// The last 500 of the 2,000 stories of the watchdog alone (`watchdog.ts`), and what they are worth: a watchdog that is
// a little too slow, or that counts a little too little, passes a limit in them.
import * as fc from 'fast-check';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CAPABILITIES } from '../../src/capabilities.ts';
import type { AdsPlatform } from '../../src/model.ts';
import { PLATFORMS } from '../spend-items.ts';
import type { Totals } from './tally.ts';
import {
  allHold,
  KIRITIMATI,
  lacking,
  type Options,
  PAGO_PAGO,
  type Story,
  story,
  tellStory,
} from './watchdog.ts';

// ---------- the watchdog, and the same one with a fault ----------

interface Fault {
  /** The pause works at once when it is there. */
  noEffect?: boolean;
  /** The pause is there at once. */
  noWay?: boolean;
  /** Each account counts up to its touched days also at a month end, as before TADKS13A. */
  noMonthEnd?: boolean;
}

let fault: Fault = {};

// loaded once for all, as in `month-inputs.ts`; the platform and the stories have the real table
vi.doMock('../../src/capabilities.ts', () => ({
  CAPABILITIES: Object.fromEntries(
    Object.entries(CAPABILITIES).map(([platform, one]) => {
      const spend = {
        ...one.spend,
        get effectMinutes() {
          return fault.noEffect ? 0 : one.spend.effectMinutes;
        },
      };
      return [platform, { ...one, spend }];
    }),
  ),
}));
vi.doMock('../../src/spend.ts', async (original) => ({
  ...(await original<typeof import('../../src/spend.ts')>()),
  get WAY_MINUTES() {
    return fault.noWay ? 0 : 60;
  },
}));
vi.doMock('../../src/funds.ts', async (original) => {
  const funds = await original<typeof import('../../src/funds.ts')>();
  const beginsOverADayAfter: typeof funds.beginsOverADayAfter = (...given) =>
    !fault.noMonthEnd && funds.beginsOverADayAfter(...given);
  return { ...funds, beginsOverADayAfter };
});
const { watchSpend } = await import('../../src/watch.ts');
for (const file of ['capabilities', 'spend', 'funds']) vi.doUnmock(`../../src/${file}.ts`);

/** The limits that a watchdog with this fault lets pass. */
function passed(told: Story, planted: Fault, options?: Options): string[] {
  fault = planted;
  try {
    return tellStory(told, watchSpend, options).over;
  } finally {
    fault = {};
  }
}

const TOO_SLOW: [name: string, planted: Fault, options: Options][] = [
  ['looks half as often as it says', {}, { slower: 2 }],
  ['takes 0 for `effectMinutes`', { noEffect: true }, {}],
  ['takes 0 for the 60 minutes on the way', { noWay: true }, {}],
];

describe('the watchdog alone', () => {
  const watched: Totals = {};

  it.each([13, 14, 15, 16])('leaves no limit passed in 125 stories of seed %i', async (seed) => {
    await allHold(watchSpend, seed, 125, watched);
  });

  it('was asked in stories of every kind', () => {
    expect(watched.stories).toEqual([500, 500]);
    expect(lacking(watched)).toEqual([]);
  });
});

describe('the stories see a watchdog with a fault', () => {
  let stories: Story[] = [];
  beforeAll(async () => {
    stories = await fc.sample(story, { seed: 17, numRuns: 400 });
  });

  it.each(TOO_SLOW)('that %s', (_, planted, options) => {
    expect(stories.some((told) => passed(told, planted, options).length > 0)).toBe(true);
  });

  it('that forgets the days to the end of the month beside clocks 25 hours ahead', () => {
    const farApart = stories.filter(({ accounts }) => {
      const zones = accounts.map(({ timeZone }) => timeZone);
      return zones.includes(KIRITIMATI) && zones.includes(PAGO_PAGO);
    });
    const atOnce = { isAtOnce: true };
    const old = { noWay: true, noMonthEnd: true };
    const seen = farApart.find((told) => passed(told, old, atOnce).length > 0) as Story;
    expect(seen).toBeDefined();
    expect(passed(seen, old, atOnce).join()).toMatch(/^total \d{4}-\d\d: \d+ of \d+$/);
    // it is that rule alone that holds there
    expect(passed(seen, { noWay: true }, atOnce)).toEqual([]);
  });
});

/**
 * The worst moment, by hand: 1,000 a day in UTC since the day before, and a limit one unit under two days. At the
 * first look the midnight is 5 minutes later than a pause of the next look can work, so there is nothing to do yet;
 * 15 minutes later there is, and that pause works 5 minutes before midnight.
 */
function worstMoment(platform: AdsPlatform): Story {
  const { effectMinutes } = CAPABILITIES[platform].spend;
  return {
    seed: 1,
    greed: 'max',
    day: '2027-01-14',
    lead: 15 + 60 + effectMinutes + 5,
    tail: 30,
    hasOwnClocks: false,
    total: null,
    funds: null,
    accounts: [
      {
        platform,
        origin: 'connected',
        currency: 'EUR',
        timeZone: 'UTC',
        limit: { minutes: 15 + 60 + effectMinutes + 5, more: -1 },
        campaigns: [{ dailyMinor: 1000, ago: 600, endsIn: 25 }],
      },
    ],
    ways: [60],
  };
}

describe.each(PLATFORMS)('the worst moment between two looks at %s', (platform) => {
  const told = worstMoment(platform);
  const day = CAPABILITIES[platform].spend.dayPerMille;
  const isPassed = [`a0 ${platform} 2027-01: ${2 * day} of ${2 * day - 1}`];

  it('is held by the second look, not by the first', () => {
    const { over, tally } = tellStory(told, watchSpend);
    expect(over).toEqual([]);
    expect(tally['pause:limit']).toBe(1);
    expect(tally['pause:later']).toBe(1);
  });

  it.each(TOO_SLOW)('is missed by one that %s', (_, planted, options) => {
    expect(passed(told, planted, options)).toEqual(isPassed);
  });
});
