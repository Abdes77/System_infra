// Registers the tests of `totals`, `rates` and `smoothedRate`: every case of their files, and what
// the cases cannot say. `rates.test.ts` (happy-dom) and `rates.node.test.ts` (node) both call it.
import { beforeEach, describe, expect, it } from 'vitest';
import { rates, smoothedRate, totals } from '../src/index.ts';
import { CASES as rateCases } from './cases/rates.ts';
import { CASES as smoothedCases } from './cases/smoothedRate.ts';
import { CASES as totalCases } from './cases/totals.ts';
import { registerCases } from './cases-run.ts';

const row = (day: string, leads: number, customers: number) => ({
  day,
  spendMinor: 100,
  impressions: 1000,
  clicks: 10,
  leads,
  customers,
  valueMinor: 500,
});

type Row = ReturnType<typeof row>;

/** Every order of three members. */
const orders = <T>([a, b, c]: [T, T, T]): T[][] => [
  [a, b, c],
  [a, c, b],
  [b, a, c],
  [b, c, a],
  [c, a, b],
  [c, b, a],
];

export function registerRatesTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('totals', () => {
    registerCases(totals, totalCases, windowType);

    it('gives a new object that shares nothing with the series', () => {
      const series = { id: 's', days: [row('2026-03-01', 1, 1)] };
      const before = structuredClone(series);
      const first = totals(series, '2026-03-01', '2026-03-01');
      const second = totals(series, '2026-03-01', '2026-03-01');
      expect(second).toStrictEqual(first);
      expect(second).not.toBe(first);
      expect(Object.values(first).every((value) => typeof value === 'number')).toBe(true);
      first.spendMinor = 1;
      first.leads = 7;
      expect(series).toStrictEqual(before);
      expect(totals(series, '2026-03-01', '2026-03-01')).toStrictEqual(second);
    });

    it('adds parts to the same sum in every order of rows and days', () => {
      const days = ['2026-03-01', '2026-03-02', '2026-03-03'];
      let calls = 0;
      for (const parts of orders<number>([0.1, 0.2, 0.3])) {
        const rows = parts.map((part, i) => row(days[i] as string, part, part));
        for (const shuffled of orders(rows as [Row, Row, Row])) {
          const sum = totals({ id: 's', days: shuffled }, '2026-03-01', '2026-03-31');
          expect(sum.leads).toBe(0.6);
          expect(sum.customers).toBe(0.6);
          calls += 1;
        }
      }
      expect(calls).toBe(36);
    });
  });

  describe('rates', () => {
    registerCases(rates, rateCases, windowType);

    it('gives a new object and leaves the totals as they are', () => {
      const given = totals(
        { id: 's', days: [row('2026-03-01', 2, 1)] },
        '2026-03-01',
        '2026-03-01',
      );
      const before = { ...given };
      const first = rates(given);
      expect(rates(given)).toStrictEqual(first);
      expect(rates(given)).not.toBe(first);
      expect(first).not.toBe(given);
      first.clickRate = 9;
      expect(given).toStrictEqual(before);
      expect(rates(given).clickRate).toBe(0.01);
    });
  });

  describe('smoothedRate', () => {
    registerCases(smoothedRate, smoothedCases, windowType);
  });
}
