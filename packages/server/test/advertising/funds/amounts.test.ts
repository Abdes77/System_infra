/** What a budget costs (Q41.514, Q41.515, contract section 8). Expected amounts are worked out by hand. */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  daysIn,
  daysLeft,
  firstCost,
  inForce,
  nextMonth,
  raiseCost,
  shareUp,
} from '../../../src/advertising/funds/amounts.ts';

const at = (day: string, time = '12:00:00') => new Date(`${day}T${time}Z`);

describe('amounts: first', () => {
  it.each([
    // 1,000.00 × 22 of 31 days: 70,967.74
    ['2026-12-10', 100_000, 0, 70_968, '2026-12'],
    ['2026-12-01', 100_000, 0, 100_000, '2026-12'],
    // 10 days left: 32,258.06; with 9 left the whole next month is added to 29,032.26.
    ['2026-12-22', 100_000, 0, 32_259, '2026-12'],
    ['2026-12-23', 100_000, 0, 129_033, '2027-01'],
    // The last day: 3,225.81 and a month.
    ['2026-12-31', 100_000, 0, 103_226, '2027-01'],
    // What is left from before is taken off, never below 0.
    ['2026-12-10', 100_000, 20_000, 50_968, '2026-12'],
    ['2026-12-10', 100_000, 70_968, 0, '2026-12'],
    ['2026-12-10', 100_000, 500_000, 0, '2026-12'],
    ['2026-12-31', 100_000, 100_000, 3_226, '2027-01'],
  ])('on %s, a budget of %i with %i left: %i through %s', (day, budget, left, media, through) => {
    expect(firstCost(budget, left, at(day))).toEqual({ mediaMinor: media, throughMonth: through });
  });
});

describe('amounts: raise', () => {
  it.each([
    // 1,000.00 more × 22 of 31 days
    ['2026-12-10', 200_000, 100_000, null, 70_968, '2026-12'],
    // The next month is paid at the same budget: its whole difference too.
    ['2026-12-28', 200_000, 100_000, 100_000, 12_904 + 100_000, '2027-01'],
    // It is paid at more, but not all that is asked for: 300,000 × 4 of 31 days, and 100,000.
    ['2026-12-28', 400_000, 100_000, 300_000, 38_710 + 100_000, '2027-01'],
    // It is paid at what is asked for, or at more: only this month.
    ['2026-12-28', 300_000, 100_000, 300_000, 25_807, '2027-01'],
    ['2026-12-28', 200_000, 100_000, 300_000, 12_904, '2027-01'],
    ['2026-12-28', 100_000, 100_000, 100_000, 0, '2027-01'],
    ['2026-12-28', 50_000, 100_000, 100_000, 0, '2027-01'],
  ])('on %s to %i from %i, the next month paid at %s: %i through %s', (...given) => {
    const [day, budget, presentMinor, nextMinor, mediaMinor, throughMonth] = given;
    expect(raiseCost(budget, { presentMinor, nextMinor }, at(day))).toEqual({
      mediaMinor,
      throughMonth,
    });
  });

  it('the budget in force is the next one as soon as its month begins', () => {
    const funding = { budgetMinor: 100, nextBudgetMinor: 300, nextFrom: '2027-01' };
    expect(inForce(funding, at('2026-12-31', '23:59:59'))).toBe(100);
    expect(inForce(funding, at('2027-01-01', '00:00:00'))).toBe(300);
  });
});

describe('amounts: calendar', () => {
  it.each([
    ['2026-12', 31],
    ['2026-11', 30],
    ['2027-02', 28],
    ['2028-02', 29],
    ['2100-02', 28],
  ])('%s has %i days, all of them left on the first and one on the last', (month, days) => {
    expect(daysIn(month)).toBe(days);
    expect(daysLeft(at(`${month}-01`, '00:00:00'))).toBe(days);
    expect(daysLeft(at(`${month}-${days}`, '23:59:59'))).toBe(1);
    expect(firstCost(days * 100, 0, at(`${month}-01`)).mediaMinor).toBe(days * 100);
    expect(raiseCost(days * 100, { presentMinor: 0, nextMinor: null }, at(`${month}-${days}`)))
      // One day of 100.
      .toEqual({ mediaMinor: 100, throughMonth: month });
  });

  it.each([
    ['2026-11-21', 10, '2026-11'],
    ['2026-11-22', 9, '2026-12'],
    ['2027-02-19', 10, '2027-02'],
    ['2027-02-20', 9, '2027-03'],
    ['2028-02-20', 10, '2028-02'],
    ['2028-02-21', 9, '2028-03'],
  ])('on %s %i days are left: a first charge pays through %s', (day, left, through) => {
    expect(daysLeft(at(day))).toBe(left);
    expect(firstCost(1_000, 0, at(day)).throughMonth).toBe(through);
  });

  it('the year ends, in UTC', () => {
    expect(nextMonth('2026-12')).toBe('2027-01');
    expect(nextMonth('2027-01')).toBe('2027-02');
    // New Year in Stockholm is still the last day of December here.
    const newYear = new Date('2027-01-01T00:30:00+01:00');
    expect(firstCost(3_100, 0, newYear)).toEqual({ mediaMinor: 3_200, throughMonth: '2027-01' });
  });

  it('one minor unit costs one, however few days are left', () => {
    expect(firstCost(1, 0, at('2026-12-02')).mediaMinor).toBe(1);
    expect(firstCost(1, 0, at('2026-12-31')).mediaMinor).toBe(2);
    expect(raiseCost(1, { presentMinor: 0, nextMinor: null }, at('2026-12-31')).mediaMinor).toBe(1);
  });

  it('never below the exact share, never a whole unit per part above it', async () => {
    const minor = fc.integer({ min: 0, max: 1_000_000_000_000 });
    const day = fc.date({
      min: new Date('2026-01-01T00:00:00Z'),
      max: new Date('2032-12-31T23:59:59Z'),
      noInvalidDate: true,
    });
    /** `amount` × the days is within [exact, exact + parts × days) in whole numbers. */
    const expectShare = (amount: number, exactTimesDays: bigint, days: number, parts: number) => {
      const above = BigInt(amount) * BigInt(days) - exactTimesDays;
      expect(above >= 0n && above < BigInt(parts * days)).toBe(true);
    };
    await fc.assert(
      fc.property(minor, minor, minor, day, (budget, present, next, now) => {
        const days = new Date(
          Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0),
        ).getUTCDate();
        const left = days - now.getUTCDate() + 1;
        const share = (amount: number) => BigInt(amount) * BigInt(left);
        const whole = (amount: number) => BigInt(amount) * BigInt(days);

        const first = firstCost(budget, 0, now).mediaMinor;
        expectShare(first, share(budget) + (left < 10 ? whole(budget) : 0n), days, 1);
        const more = Math.max(0, budget - present);
        const moreNext = Math.max(0, budget - next);
        const alone = raiseCost(budget, { presentMinor: present, nextMinor: null }, now);
        expectShare(alone.mediaMinor, share(more), days, 1);
        const both = raiseCost(budget, { presentMinor: present, nextMinor: next }, now);
        expectShare(both.mediaMinor, share(more) + whole(moreNext), days, 1);
      }),
    );
  });

  it('an amount that is no safe integer is refused, not rounded', () => {
    expect(shareUp(Number.MAX_SAFE_INTEGER, 30, 31)).toBe(8_716_644_440_071_927);
    expect(() => shareUp(Number.MAX_SAFE_INTEGER, 31, 30)).toThrow('bad_entry');
  });
});
