// @vitest-environment node
// Broken data and the watchdog (Q41.116, Q41.123): it never throws, pauses the account that cannot be read,
// and takes a limit that is none as passed.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { GuardAccount, GuardInput } from '../src/guard.ts';
import { watchSpend } from '../src/watch.ts';
import { broken, deepFreeze, shuffled } from './guard-inputs.ts';
import { watchCases } from './run/guard.ts';
import { runsOurs, watchInput } from './watch-inputs.ts';

const seeds = fc.integer({ min: 1, max: 1 << 30 });
const textOf = (input: GuardInput): string => JSON.stringify(watchSpend(input));

const breaks: ((account: GuardAccount) => Partial<GuardAccount>)[] = [
  () => ({ timeZone: 'nowhere' }),
  () => ({ from: 'no day' }),
  () => ({ from: '2099-01-01' }),
  () => ({ figuresReadAt: 'never' }),
  () => ({ limitMinor: Number.NaN }),
  () => ({ spentBeforeMinor: -1 }),
  ({ items }) => ({ items: [...items, ...items] }),
  ({ items }) => ({ items: items.map((item) => ({ ...item, dailyMinor: 0.5 })) }),
  ({ items }) => ({ items: items.map((item) => ({ ...item, endDay: '2027-02-30' })) }),
  () => ({ spend: [{ itemId: 'c', day: '2027-13-01', minor: 1 }] }),
];

describe('broken data', () => {
  // both in one property, because making an input is a good part of the time
  it.each([5, 6, 7, 8])(
    'one value: nothing throws; one account: it is paused, and the total of all: 500 inputs, seed %i',
    async (seed) => {
      let others = 0;
      await fc.assert(
        fc.property(watchInput, seeds, seeds, (input, pick, which) => {
          const one = deepFreeze(broken(input, pick, which));
          expect(textOf(shuffled(one, pick))).toBe(textOf(one));

          const [first, ...rest] = input.accounts as [GuardAccount, ...GuardAccount[]];
          const bad = { ...first, ...breaks[pick % breaks.length]?.(first) };
          const answers = watchSpend({ ...input, accounts: [bad, ...rest] });
          const verdicts = rest.map((account) => (runsOurs(input, account) ? 'pause' : 'near'));
          expect(answers.map(({ verdict }) => verdict)).toEqual(['pause', ...verdicts]);
          expect(answers[0]).toEqual({
            accountId: first.id,
            verdict: 'pause',
            cause: 'blind',
            knownMinor: 0,
            couldComeMinor: 0,
            nextCheckMinutes: 15,
          });
          others += rest.length;
        }),
        { numRuns: 500, seed },
      );
      expect(others).toBeGreaterThan(300);
    },
  );
});

describe('a sum outside the safe integers', () => {
  // 1,700 campaigns at Google with 10^11 a day: each can cost 12 x 2 x 10^11 from the 20th to the 31st and 30.4 x
  // 10^11 in February, 5.44 x 10^12 up to its end day, together 9.248 x 10^15. The largest is 9.007 x 10^15.
  it('pauses the account as malformed', () => {
    const { input } = watchCases.find(
      (c) => c.name === 'Known 45,000 at noon',
    ) as (typeof watchCases)[0];
    const accounts = input.accounts.map((account) => ({
      ...account,
      items: Array.from({ length: 1700 }, (_, n) => ({
        ...(account.items[0] as GuardAccount['items'][0]),
        id: `c${n}`,
        dailyMinor: 100_000_000_000,
        endDay: '2027-02-28',
      })),
    }));
    expect(watchSpend({ ...input, accounts })).toEqual([
      {
        accountId: 'acc',
        verdict: 'pause',
        cause: 'blind',
        knownMinor: 0,
        couldComeMinor: 0,
        nextCheckMinutes: 15,
      },
    ]);
  });
});

describe('a limit that is no whole number from 0 up', () => {
  const one = watchCases.find(
    ({ name }) => name === 'Known 45,000 at noon',
  ) as (typeof watchCases)[0];
  const { input } = one;

  // `x > NaN` is false: compared that way, a broken limit would let everything pass
  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 2 ** 53, 0.5, -1])(
    '%s is over',
    (minor) => {
      const total = watchSpend({ ...input, total: { ...input.total, limitMinor: minor } });
      expect(total.map(({ cause }) => cause)).toEqual(['total']);
      const funds = watchSpend({ ...input, funds: { receivedMinor: minor, currency: 'USD' } });
      expect(funds.map(({ cause }) => cause)).toEqual(['funds']);
    },
  );
});
