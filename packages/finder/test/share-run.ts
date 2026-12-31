// Registers the tests of `shareOf`: every line of the table, both edges of each limit, the order of
// the rows and what holds for any facts. `share.test.ts` (happy-dom) and `share.node.test.ts`
// (node) both call it.
import { beforeEach, describe, expect, it } from 'vitest';
import { SHARE_RULE, shareOf } from '../src/share.ts';
import type { ShareFacts } from '../src/types.ts';
import { mulberry32, picker } from './random.ts';

/** A tenant that gets rule 6: 40 % of 100,000 at 500 each, well under the capacity. */
const FACTS: ShareFacts = {
  staffBp: null,
  measuredBp: null,
  running: true,
  sellsTo: 'businesses',
  confirmedByStaff: true,
  channels: ['email'],
  openCountries: 1,
  matching: 1000,
  monthBudgetMinor: 100000,
  priceMinor: 500,
  monthCapacity: 660,
};

const of = (changed: Partial<ShareFacts> = {}) => shareOf({ ...FACTS, ...changed }, SHARE_RULE);
const got = (shareBp: number, minor: number, rule: number | string) => ({
  shareBp,
  minor,
  rule,
});
const nothing = (rule: number | string) => got(0, 0, rule);

export function registerShareTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('the table of the share', () => {
    it('has the numbers of the design', () => {
      expect(SHARE_RULE).toEqual({
        businessesBp: 4000,
        bothBp: 2000,
        aiBp: 1000,
        minPlaces: 200,
        minApproaches: 40,
      });
    });

    it.each<[string, Partial<ShareFacts>, ReturnType<typeof got>]>([
      ['not running', { running: false }, nothing('not_running')],
      ['1: no channel', { channels: [] }, nothing(1)],
      ['1: a caller is a channel', { channels: ['call'] }, got(4000, 40000, 6)],
      ['2: staff', { staffBp: 7000 }, got(7000, 70000, 2)],
      ['2: staff give all', { staffBp: 10000 }, got(10000, 100000, 2)],
      ['2: staff give nothing', { staffBp: 0 }, nothing('too_small')],
      ['3: households', { sellsTo: 'households' }, nothing(3)],
      ['4: no open country', { openCountries: 0 }, nothing(4)],
      ['5: 199 places', { matching: 199 }, nothing(5)],
      ['200 places', { matching: 200 }, got(4000, 40000, 6)],
      ['6: businesses', {}, got(4000, 40000, 6)],
      ['7: both', { sellsTo: 'both' }, got(2000, 20000, 7)],
      ['8: the AI alone', { confirmedByStaff: false, priceMinor: 250 }, got(1000, 10000, 8)],
    ])('%s', (_name, changed, expected) => {
      expect(of(changed)).toEqual(expected);
    });

    it('8: at most 10 % while only the AI says so', () => {
      const ai = { confirmedByStaff: false, priceMinor: 100 };
      expect(of(ai)).toEqual(got(1000, 10000, 8));
      expect(of({ ...ai, sellsTo: 'both' })).toEqual(got(1000, 10000, 8));
      expect(of({ ...ai, measuredBp: 3000 })).toEqual(got(1000, 10000, 8));
      expect(of({ ...ai, measuredBp: 1001 })).toEqual(got(1000, 10000, 8));
      expect(of({ ...ai, measuredBp: 999 })).toEqual(got(999, 9990, 8));
    });

    it('takes the measured share in place of 40 and 20 %', () => {
      expect(of({ measuredBp: 5500 })).toEqual(got(5500, 55000, 6));
      expect(of({ measuredBp: 2500, sellsTo: 'both' })).toEqual(got(2500, 25000, 7));
      expect(of({ measuredBp: 0 })).toEqual(nothing('too_small'));
      // It stands only behind the rows before 6.
      expect(of({ measuredBp: 5500, sellsTo: 'households' })).toEqual(nothing(3));
      expect(of({ measuredBp: 5500, staffBp: 3000 })).toEqual(got(3000, 30000, 2));
    });

    it('reads every number from the rule it is given', () => {
      const rule = {
        businessesBp: 6000,
        bothBp: 3000,
        aiBp: 1500,
        minPlaces: 10,
        minApproaches: 5,
      };
      const by = (changed: Partial<ShareFacts>) => shareOf({ ...FACTS, ...changed }, rule);
      expect(by({ matching: 10 })).toEqual(got(6000, 60000, 6));
      expect(by({ matching: 9 })).toEqual(nothing(5));
      expect(by({ sellsTo: 'both' })).toEqual(got(3000, 30000, 7));
      expect(by({ confirmedByStaff: false })).toEqual(got(1500, 15000, 8));
      expect(by({ monthCapacity: 5 })).toEqual(got(6000, 2500, 'capacity'));
      expect(by({ monthCapacity: 4 })).toEqual(nothing('too_small'));
    });

    it.each<[string, Partial<ShareFacts>, number | string]>([
      ['not running before 1', { running: false, channels: [] }, 'not_running'],
      ['not running before 2', { running: false, staffBp: 5000 }, 'not_running'],
      ['1 before 2', { channels: [], staffBp: 5000 }, 1],
      ['2 before 3', { staffBp: 5000, sellsTo: 'households' }, 2],
      ['2 before 4 and 5', { staffBp: 5000, openCountries: 0, matching: 0 }, 2],
      ['3 before 4', { sellsTo: 'households', openCountries: 0 }, 3],
      ['4 before 5', { openCountries: 0, matching: 0 }, 4],
      ['5 before 6', { matching: 0 }, 5],
      ['5 before 7', { matching: 0, sellsTo: 'both' }, 5],
      ['5 before 8', { matching: 0, confirmedByStaff: false }, 5],
    ])('%s', (_name, changed, rule) => {
      expect(of(changed).rule).toBe(rule);
    });
  });

  describe('the amount of the share', () => {
    it('is rounded down', () => {
      expect(of({ monthBudgetMinor: 1001, priceMinor: 10 })).toEqual(got(4000, 400, 6));
    });

    it('is never more than the mailbox can send', () => {
      expect(of({ monthCapacity: 80 })).toEqual(got(4000, 40000, 6));
      expect(of({ monthCapacity: 79 })).toEqual(got(4000, 39500, 'capacity'));
      expect(of({ monthCapacity: 70 })).toEqual(got(4000, 35000, 'capacity'));
      expect(of({ monthCapacity: 40 })).toEqual(got(4000, 20000, 'capacity'));
      expect(of({ monthCapacity: 39 })).toEqual(nothing('too_small'));
      expect(of({ monthCapacity: 0 })).toEqual(nothing('too_small'));
      expect(of({ staffBp: 10000, monthCapacity: 70 })).toEqual(got(10000, 35000, 'capacity'));
    });

    it('is nothing below 40 approaches', () => {
      expect(of({ monthBudgetMinor: 50000 })).toEqual(got(4000, 20000, 6));
      expect(of({ monthBudgetMinor: 49999 })).toEqual(nothing('too_small'));
      expect(of({ staffBp: 1999 })).toEqual(nothing('too_small'));
      expect(of({ staffBp: 2000 })).toEqual(got(2000, 20000, 2));
    });

    it.each([0, -1, 0.5, Number.NaN])('is nothing at a price of %d', (priceMinor) => {
      expect(of({ priceMinor })).toEqual(nothing('too_small'));
      expect(shareOf({ ...FACTS, priceMinor }, { ...SHARE_RULE, minApproaches: 0 })).toEqual(
        nothing('too_small'),
      );
    });

    it.each([-1, 1000.5, 2 ** 53, Number.NaN, Number.POSITIVE_INFINITY])(
      'counts a budget or capacity of %d as 0',
      (value) => {
        expect(of({ monthBudgetMinor: value })).toEqual(nothing('too_small'));
        expect(of({ monthCapacity: value })).toEqual(nothing('too_small'));
      },
    );

    it('cuts basis points to 0 to 10,000', () => {
      expect(of({ staffBp: 20000 })).toEqual(got(10000, 100000, 2));
      expect(of({ staffBp: -5 })).toEqual(nothing('too_small'));
      expect(of({ measuredBp: 12000 })).toEqual(got(10000, 100000, 6));
      expect(of({ staffBp: 2500.9 })).toEqual(got(2500, 25000, 2));
      expect(of({ staffBp: Number.NaN })).toEqual(nothing('too_small'));
    });

    it('is exact when a product passes 2^53', () => {
      const big = Number.MAX_SAFE_INTEGER;
      const facts = {
        monthBudgetMinor: big,
        priceMinor: 1,
        monthCapacity: big,
        staffBp: 9999,
      };
      expect(of(facts).minor).toBe(Number((BigInt(big) * BigInt(9999)) / BigInt(10000)));
      // Here plain numbers would answer one more.
      expect(of({ ...facts, staffBp: 7777 }).minor).toBe(7004898860412068);
      expect(of({ ...facts, monthBudgetMinor: big - 1 }).minor).toBe(9006298534815515);
      expect(of({ ...facts, priceMinor: 3 })).toMatchObject({ rule: 2 });
    });

    it('gives no share without an amount', () => {
      const facts = { ...FACTS, monthBudgetMinor: 0 };
      expect(shareOf(facts, { ...SHARE_RULE, minApproaches: 0 })).toEqual(got(0, 0, 6));
    });

    it('holds its bounds for 20,000 generated facts', () => {
      const random = mulberry32(39108);
      const { below, pick, chance } = picker(random);
      const bp = () => (chance(0.7) ? null : below(12001) - 1000);
      const seen = new Set<number | string>();
      const broken: ShareFacts[] = [];
      for (let i = 0; i < 20000; i += 1) {
        const facts: ShareFacts = {
          staffBp: bp(),
          measuredBp: bp(),
          running: chance(0.9),
          sellsTo: pick(['businesses', 'both', 'households'] as const),
          confirmedByStaff: chance(0.6),
          channels: pick([[], ['email'], ['call'], ['email', 'call']] as const).slice(),
          openCountries: below(4),
          matching: below(1000),
          monthBudgetMinor: below(pick([1000, 100000, 10000000])),
          priceMinor: below(pick([3, 100, 1000])),
          monthCapacity: below(pick([50, 700])),
        };
        const { shareBp, minor, rule } = shareOf(facts, SHARE_RULE);
        seen.add(rule);
        const inBounds =
          Number.isSafeInteger(minor) &&
          minor >= 0 &&
          minor <= facts.monthBudgetMinor &&
          minor <= facts.monthCapacity * facts.priceMinor &&
          (minor === 0 || minor >= 40 * facts.priceMinor) &&
          (minor === 0) === (shareBp === 0) &&
          shareBp <= 10000;
        if (!inBounds) broken.push(facts);
      }
      expect(broken).toEqual([]);
      expect(seen.size).toBe(11);
    });
  });
}
