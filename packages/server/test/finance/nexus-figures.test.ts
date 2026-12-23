// The pure nexus arithmetic (T15NS02, KN2) over the `us` pack's own rows. Every expected value is
// written by hand.
import { type CountryPack, type NexusRule, packFor } from '@erp/country-packs';
import type { NexusRange } from '@erp/tax';
import { describe, expect, it } from 'vitest';
import {
  type NexusPlan,
  type NexusRegionRow,
  newAlertRange,
  nexusAnswer,
  nexusPlan,
} from '../../src/finance/nexus-figures.ts';

const us = (() => {
  const answer = packFor('US');
  if (answer === null) throw new Error('no us pack');
  return answer.pack;
})();

function planOn(day: string, pack: CountryPack = us): NexusPlan {
  const plan = nexusPlan(pack, day);
  if (plan === null) throw new Error('no plan');
  return plan;
}

function row(region: string | null, amount: number, count = 1, credit = 0): NexusRegionRow {
  return { region, invoices: { count, amount }, credits: { amount: credit } };
}

/** Totals for every range of the plan: the rows named under `from/to`, else none. */
function totalsOf(plan: NexusPlan, rows: Record<string, NexusRegionRow[]> = {}) {
  const known = plan.ranges.map((r) => `${r.from}/${r.to}`);
  for (const key of Object.keys(rows)) expect(known).toContain(key);
  return plan.ranges.map((range) => ({ range, rows: rows[`${range.from}/${range.to}`] ?? [] }));
}

function figureOf(
  day: string,
  region: string,
  rows: Record<string, NexusRegionRow[]> = {},
  options: { registered?: string[]; pack?: CountryPack } = {},
) {
  const plan = planOn(day, options.pack);
  const found = nexusAnswer(plan, totalsOf(plan, rows), options.registered ?? []).find(
    (f) => f.region === region,
  );
  if (found === undefined) throw new Error(`no figure for ${region}`);
  return found;
}

/** A pack of one state per rule given, to reach what no `us` row holds. */
function packOf(...rules: Partial<NexusRule>[]): CountryPack {
  const nexus = rules.map((r, i) => ({
    region: `S${i}`,
    validFrom: '2020-01-01',
    salesThreshold: 1000,
    transactionThreshold: 10,
    combine: 'or',
    period: 'previous_calendar_year',
    measure: 'gross',
    ...r,
  }));
  const regions = nexus.map((r) => ({ code: r.region, name: r.region, salesTax: true }));
  return { tax: { regions, nexus } } as unknown as CountryPack;
}

/** Whether 999 and 1000 sales, with 9 and then 10 invoices, reach a rule of the previous year. */
function reachedByFour(rule: Partial<NexusRule>): boolean[] {
  const pack = packOf(rule);
  return [row('S0', 999, 9), row('S0', 1000, 9), row('S0', 999, 10), row('S0', 1000, 10)].map(
    (r) => figureOf('2026-06-15', 'S0', { '2025-01-01/2025-12-31': [r] }, { pack }).reached,
  );
}

const DAY = '2026-12-23';
const THIS_YEAR = '2026-01-01/2026-12-23';
const LAST_YEAR = '2025-01-01/2025-12-31';
const ROLLING = '2025-12-24/2026-12-23';
const QUARTERS = '2025-10-01/2026-09-30';

function reachedAt(region: string, key: string, sales: number, count = 1): boolean {
  return figureOf(DAY, region, { [key]: [row(region, sales, count)] }).reached;
}

/** Every day of `count` days from `first`, fed back as the caller does: the days that raise. */
function alertDays(region: string, first: string, count: number): string[] {
  const raised: string[] = [];
  let lastPeriodTo: string | null = null;
  const start = Date.parse(`${first}T00:00:00Z`);
  for (let i = 0; i < count; i += 1) {
    const day = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
    const plan = planOn(day);
    const totals = plan.ranges.map((range) => ({ range, rows: [row(region, 90_000_000)] }));
    const figure = nexusAnswer(plan, totals, []).find((f) => f.region === region);
    if (figure === undefined) throw new Error(`no figure for ${region}`);
    expect(figure.reached).toBe(true);
    const range: NexusRange | null = newAlertRange(figure, lastPeriodTo);
    if (range !== null) {
      raised.push(day);
      lastPeriodTo = range.to;
    }
  }
  return raised;
}

describe('nexus figures', () => {
  it('KN2 1: a calendar year state (CA, current or previous) just below, at and above', () => {
    expect(reachedAt('CA', THIS_YEAR, 49_999_999)).toBe(false);
    expect(reachedAt('CA', THIS_YEAR, 50_000_000)).toBe(true);
    expect(reachedAt('CA', THIS_YEAR, 50_000_001)).toBe(true);
  });

  it('KN2 2: a previous calendar year state (AL) just below, at and above; this year is not read', () => {
    expect(reachedAt('AL', LAST_YEAR, 24_999_999)).toBe(false);
    expect(reachedAt('AL', LAST_YEAR, 25_000_000)).toBe(true);
    expect(reachedAt('AL', LAST_YEAR, 25_000_001)).toBe(true);
    const figure = figureOf(DAY, 'AL', { [THIS_YEAR]: [row('AL', 99_000_000)] });
    expect(figure.ranges).toEqual([
      { from: '2025-01-01', to: '2025-12-31', sales: 0, transactions: 0 },
    ]);
    expect(figure.reached).toBe(false);
  });

  it('KN2 3: a rolling state (TX) just below, at and above', () => {
    expect(reachedAt('TX', ROLLING, 49_999_999)).toBe(false);
    expect(reachedAt('TX', ROLLING, 50_000_000)).toBe(true);
    expect(reachedAt('TX', ROLLING, 50_000_001)).toBe(true);
  });

  it('KN2 4: a four quarter state (CT, and) just below, at and above', () => {
    expect(reachedAt('CT', QUARTERS, 9_999_999, 200)).toBe(false);
    expect(reachedAt('CT', QUARTERS, 10_000_000, 199)).toBe(false);
    expect(reachedAt('CT', QUARTERS, 10_000_000, 200)).toBe(true);
    expect(reachedAt('CT', QUARTERS, 10_000_001, 201)).toBe(true);
  });

  it('KN2 5: or with both thresholds is reached by either (NJ, sales or invoices)', () => {
    expect(reachedAt('NJ', THIS_YEAR, 9_999_999, 199)).toBe(false);
    expect(reachedAt('NJ', THIS_YEAR, 10_000_000, 1)).toBe(true);
    expect(reachedAt('NJ', THIS_YEAR, 1, 200)).toBe(true);
  });

  it('KN2 6: or with a null threshold on either side reads the other one alone', () => {
    expect(reachedByFour({ combine: 'or', transactionThreshold: null })).toEqual([
      false,
      true,
      false,
      true,
    ]);
    expect(reachedByFour({ combine: 'or', salesThreshold: null })).toEqual([
      false,
      false,
      true,
      true,
    ]);
  });

  it('KN2 7: and with a null threshold on either side reads the other one alone', () => {
    expect(reachedByFour({ combine: 'and' })).toEqual([false, false, false, true]);
    expect(reachedByFour({ combine: 'and', transactionThreshold: null })).toEqual([
      false,
      true,
      false,
      true,
    ]);
    expect(reachedByFour({ combine: 'and', salesThreshold: null })).toEqual([
      false,
      false,
      true,
      true,
    ]);
  });

  it('KN2 8: credits bring sales below the threshold and do not lower the invoice count', () => {
    const figure = figureOf(DAY, 'CA', { [THIS_YEAR]: [row('CA', 50_000_100, 3, 101)] });
    expect(figure.ranges[0]).toEqual({
      from: '2026-01-01',
      to: '2026-12-23',
      sales: 49_999_999,
      transactions: 3,
    });
    expect(figure.reached).toBe(false);
  });

  it('KN2 9: a credit in a later range lowers that range, not the range of its invoice', () => {
    const figure = figureOf(DAY, 'CA', {
      [LAST_YEAR]: [row('CA', 60_000_000, 1)],
      [THIS_YEAR]: [row('CA', 0, 0, 20_000_000)],
    });
    expect(figure.ranges).toEqual([
      { from: '2026-01-01', to: '2026-12-23', sales: -20_000_000, transactions: 0 },
      { from: '2025-01-01', to: '2025-12-31', sales: 60_000_000, transactions: 1 },
    ]);
    expect(figure.reachedRange).toEqual({ from: '2025-01-01', to: '2025-12-31' });
  });

  it('KN2 10: negative sales are given as they are and reach nothing', () => {
    const figure = figureOf(DAY, 'TX', { [ROLLING]: [row('TX', 100, 1, 350)] });
    expect(figure.ranges[0]?.sales).toBe(-250);
    expect(figure.reached).toBe(false);
    expect(figure.reachedRange).toBeNull();
  });

  it('KN2 11: a state without sales tax (OR) is not in the plan and its rows are left out', () => {
    const plan = planOn(DAY);
    expect(plan.regions.map((r) => r.code)).not.toContain('OR');
    expect(plan.regions).toHaveLength(47);
    expect(plan.regions.slice(0, 3).map((r) => [r.code, r.name])).toEqual([
      ['AL', 'Alabama'],
      ['AR', 'Arkansas'],
      ['AZ', 'Arizona'],
    ]);
    const rows = [row('OR', 90_000_000), row('ZZ', 90_000_000), row(null, 90_000_000)];
    const figures = nexusAnswer(plan, totalsOf(plan, { [THIS_YEAR]: rows }), ['OR']);
    expect(figures.filter((f) => f.reached || f.registered)).toEqual([]);
    expect(figures.every((f) => f.ranges.every((r) => r.sales === 0))).toBe(true);
    // `salesTax: false` alone keeps a state out: the pack has no OR rule, so one is given here.
    const pack = packOf({}, {});
    const second = pack.tax?.regions?.[1];
    if (second === undefined) throw new Error('no second region');
    second.salesTax = false;
    expect(planOn(DAY, pack).regions.map((r) => r.code)).toEqual(['S0']);
  });

  it('KN2 12: a registered state is reached all the same and raises no alert', () => {
    const rows = { [THIS_YEAR]: [row('CA', 50_000_000)] };
    const figure = figureOf(DAY, 'CA', rows, { registered: ['CA'] });
    expect(figure.reached).toBe(true);
    expect(figure.registered).toBe(true);
    expect(newAlertRange(figure, null)).toBeNull();
    expect(newAlertRange(figureOf(DAY, 'CA', rows), null)).toEqual({
      from: '2026-01-01',
      to: '2026-12-23',
    });
    expect(newAlertRange(figureOf(DAY, 'CA'), null)).toBeNull();
  });

  it('KN2 13: the previous year alone reaches', () => {
    const figure = figureOf(DAY, 'CA', { [LAST_YEAR]: [row('CA', 50_000_000)] });
    expect(figure.reached).toBe(true);
    expect(figure.reachedRange).toEqual({ from: '2025-01-01', to: '2025-12-31' });
    expect(newAlertRange(figure, null)).toEqual({ from: '2025-01-01', to: '2025-12-31' });
    expect(newAlertRange(figure, '2025-05-02')).toBeNull();
    expect(newAlertRange(figure, '2024-12-31')).toEqual({ from: '2025-01-01', to: '2025-12-31' });
  });

  it('KN2 14: both years reach and the current one is the reached range', () => {
    const figure = figureOf(DAY, 'CA', {
      [LAST_YEAR]: [row('CA', 50_000_000)],
      [THIS_YEAR]: [row('CA', 50_000_000)],
    });
    expect(figure.reachedRange).toEqual({ from: '2026-01-01', to: '2026-12-23' });
    // An alert for the year before does not hide the current year.
    expect(newAlertRange(figure, '2025-12-31')).toEqual({ from: '2026-01-01', to: '2026-12-23' });
    expect(newAlertRange(figure, '2026-01-01')).toBeNull();
  });

  it('KN2 15: IL counts invoices on 2025-12-31 and no longer on 2026-01-01', () => {
    const before = figureOf('2025-12-31', 'IL', {
      '2024-10-01/2025-09-30': [row('IL', 500, 200)],
    });
    expect(before.threshold).toEqual({
      sales: 10_000_000,
      transactions: 200,
      combine: 'or',
      period: 'previous_four_quarters',
    });
    expect(before.reached).toBe(true);
    const after = figureOf('2026-01-01', 'IL', { '2025-01-01/2025-12-31': [row('IL', 500, 200)] });
    expect(after.threshold.transactions).toBeNull();
    expect(after.reached).toBe(false);
  });

  it('KN2 16: the rule of the day holds for the earlier year too, from the day it starts', () => {
    const pack = packOf(
      { period: 'current_or_previous_calendar_year', salesThreshold: 2000 },
      { region: 'S0', validFrom: '2026-03-01', period: 'current_or_previous_calendar_year' },
    );
    const rows = [row('S0', 1500)];
    const before = figureOf('2026-02-28', 'S0', { '2025-01-01/2025-12-31': rows }, { pack });
    expect(before.reached).toBe(false);
    const on = figureOf('2026-03-01', 'S0', { '2025-01-01/2025-12-31': rows }, { pack });
    expect(on.threshold.sales).toBe(1000);
    expect(on.reached).toBe(true);
    // A state whose first rule has not started has no entry.
    expect(planOn('2019-12-31', pack).regions).toEqual([]);
  });

  it('KN2 17: 29 February as the day', () => {
    expect(planOn('2028-02-29').ranges).toEqual([
      { from: '2027-01-01', to: '2027-12-31' },
      { from: '2028-01-01', to: '2028-02-29' },
      { from: '2027-03-01', to: '2028-02-29' },
    ]);
    expect(figureOf('2028-02-29', 'IL').ranges.map((r) => [r.from, r.to])).toEqual([
      ['2027-01-01', '2027-12-31'],
    ]);
  });

  it('KN2 18: 1 January', () => {
    expect(planOn('2027-01-01').ranges).toEqual([
      { from: '2026-01-01', to: '2026-12-31' },
      { from: '2027-01-01', to: '2027-01-01' },
      { from: '2026-01-02', to: '2027-01-01' },
    ]);
  });

  it('KN2 19: the first day of a quarter', () => {
    expect(figureOf('2026-07-01', 'CT').ranges.map((r) => [r.from, r.to])).toEqual([
      ['2025-07-01', '2026-06-30'],
    ]);
    expect(figureOf('2026-06-30', 'CT').ranges.map((r) => [r.from, r.to])).toEqual([
      ['2025-04-01', '2026-03-31'],
    ]);
  });

  it('KN2 20: the plan asks each distinct range once, at most four for the us pack', () => {
    // In the order the pack's states first need them: AL, AR, CT, MS.
    expect(planOn(DAY).ranges).toEqual([
      { from: '2025-01-01', to: '2025-12-31' },
      { from: '2026-01-01', to: '2026-12-23' },
      { from: '2025-10-01', to: '2026-09-30' },
      { from: '2025-12-24', to: '2026-12-23' },
    ]);
    expect(planOn(DAY).ranges).toHaveLength(4);
  });

  it('KN2 21: a pack without nexus rules has no plan', () => {
    const bare = { tax: { regions: [{ code: 'A', name: 'A', salesTax: true }] } };
    expect(nexusPlan(bare as unknown as CountryPack, DAY)).toBeNull();
    expect(nexusPlan({} as CountryPack, DAY)).toBeNull();
  });

  it('KN2 22: a region without rows has 0 and 0', () => {
    expect(figureOf(DAY, 'CA').ranges).toEqual([
      { from: '2026-01-01', to: '2026-12-23', sales: 0, transactions: 0 },
      { from: '2025-01-01', to: '2025-12-31', sales: 0, transactions: 0 },
    ]);
  });

  it('KN2 23: a missing range throws', () => {
    const plan = planOn(DAY);
    expect(() => nexusAnswer(plan, totalsOf(plan).slice(1), [])).toThrow(/is missing/);
  });

  it('KN2 24: a range given twice throws, and so does one that was not asked for', () => {
    const plan = planOn(DAY);
    const totals = totalsOf(plan);
    const first = totals[0];
    if (first === undefined) throw new Error('no range');
    expect(() => nexusAnswer(plan, [...totals, first], [])).toThrow(/given twice/);
    const other = { range: { from: '2020-01-01', to: '2020-12-31' }, rows: [] };
    expect(() => nexusAnswer(plan, [...totals, other], [])).toThrow(/not asked for/);
  });

  it('KN2 25: a region twice in one range throws', () => {
    const plan = planOn(DAY);
    const totals = totalsOf(plan, { [THIS_YEAR]: [row('CA', 1), row('CA', 2)] });
    expect(() => nexusAnswer(plan, totals, [])).toThrow(/region CA of .* given twice/);
  });

  it('KN2 26: a number that is not a safe integer throws', () => {
    const plan = planOn(DAY);
    for (const bad of [
      row('CA', 1.5),
      row('CA', Number.NaN),
      row('CA', 2 ** 53),
      row('CA', 1, 0.5),
      row('CA', 1, 1, Number.POSITIVE_INFINITY),
      row('CA', -Number.MAX_SAFE_INTEGER, 1, 1),
      row(null, 1.5),
    ]) {
      expect(() => nexusAnswer(plan, totalsOf(plan, { [THIS_YEAR]: [bad] }), [])).toThrow(
        /not an integer/,
      );
    }
  });

  it('KN2 27: the basis is gross only for a rule that measures gross sales', () => {
    expect(figureOf(DAY, 'CA').basis).toBe('gross');
    expect(figureOf(DAY, 'AL').basis).toBe('gross_approximation');
    expect(figureOf(DAY, 'AR').basis).toBe('gross_approximation');
  });

  it('KN2 28: a rolling state reached for 400 days raises on day 1 and after a year', () => {
    // The first range ends 2027-03-01; the range of 2028-02-29 still starts on that day.
    expect(alertDays('TX', '2027-03-01', 400)).toEqual(['2027-03-01', '2028-03-01']);
  });

  it('KN2 29: a calendar year state that stays reached raises once per year', () => {
    expect(alertDays('CA', '2026-06-01', 800)).toEqual(['2026-06-01', '2027-01-01', '2028-01-01']);
    expect(alertDays('AL', '2026-06-01', 800)).toEqual(['2026-06-01', '2027-01-01', '2028-01-01']);
  });

  it('KN2 30: a four quarter state that stays reached raises once in twelve months', () => {
    // Day 1 raises 2025-04-01 to 2026-03-31; the first range starting later is that of 2027-04-01.
    expect(alertDays('MN', '2026-05-10', 600)).toEqual(['2026-05-10', '2027-04-01']);
  });
});
