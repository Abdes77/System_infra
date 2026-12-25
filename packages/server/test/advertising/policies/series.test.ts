// The series, the objects a rule may judge, the target and the month (Q41.1314, Q41.1315).
import type { DayPoint } from '@erp/ads-signals';
import { describe, expect, it } from 'vitest';
import { RULE_SET_1 } from '../../../src/advertising/policies/defaults.ts';
import {
  ageDays,
  figuresMissing,
  isMonday,
  judgeable,
  monthSoFar,
  resultsCount,
  seriesOf,
  targetOf,
  usdToMinor,
} from '../../../src/advertising/policies/series.ts';
import { attackCase } from './cases/cases.ts';
import { dayInput } from './cases/days.ts';

const rule = RULE_SET_1.rules.stop_waste.rule;
const on = (from: string, to: string, spendMinor: number, leads = 0) => ({
  from,
  to,
  spendMinor,
  leads,
});
const account = (...figures: ReturnType<typeof on>[]) =>
  dayInput({ readFrom: '2026-01-01', account: { figures } });
const campaignOf = (input: ReturnType<typeof dayInput>) => {
  const [campaign] = input.campaigns;
  if (!campaign) throw new Error('no campaign');
  return campaign;
};

describe('targetOf and resultsCount', () => {
  // settledThrough is 2026-06-01; its 90 days begin on 2026-03-04.
  it.each([
    ['10 leads in 90 days', [on('2026-03-04', '2026-03-13', 3000, 1)], 3000],
    ['9 leads in 90 days', [on('2026-03-03', '2026-03-12', 3000, 1)], 10_000],
    ['a cost that is not whole, rounded up', [on('2026-05-01', '2026-05-11', 1000, 1)], 1000],
    ['parts of leads', [on('2026-05-01', '2026-05-10', 1000, 1.1)], 910],
    ['leads without spending', [on('2026-05-01', '2026-05-10', 0, 1)], 10_000],
  ])('%s', (_, figures, target) => {
    const input = account(...figures);
    expect(targetOf(input, campaignOf(input), rule)).toBe(target);
  });

  it('takes the plan target of the campaign first', () => {
    const input = account(on('2026-05-01', '2026-05-10', 3000, 1));
    expect(targetOf(input, { ...campaignOf(input), targetMinor: 77 }, rule)).toBe(77);
  });

  it('leaves a broken row of the account out of the target', () => {
    const input = account(
      on('2026-05-01', '2026-05-10', 3000, 1),
      on('2026-05-20', '2026-05-20', -1),
    );
    expect(targetOf(input, campaignOf(input), rule)).toBe(3000);
  });

  it('counts results by a lead in the window or by a way to measure one', () => {
    const input = dayInput({
      account: { resultsMeasured: false, figures: [on('2026-05-05', '2026-05-05', 1, 1)] },
    });
    expect(resultsCount(input, 28)).toBe(true);
    expect(resultsCount(input, 27)).toBe(false);
    expect(
      resultsCount({ ...input, account: { ...input.account, resultsMeasured: true } }, 1),
    ).toBe(true);
  });
});

describe('seriesOf', () => {
  const short = (days: readonly DayPoint[]) => days.map((d) => [d.day, d.spendMinor]);

  it.each([
    ['a leap day', '2028-03-02', ['2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01']],
    [
      'the turn of the year',
      '2027-01-02',
      ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'],
    ],
  ])('counts %s', (_, day, days) => {
    const input = dayInput({ day });
    const series = seriesOf(input.accountId, [], input, days[0]);
    expect(series.days.map((d) => d.day)).toEqual(days);
  });

  it('fills a read day with zeros, leaves out an unread one and what follows the settled day', () => {
    const input = dayInput({ unread: ['2026-05-30'] });
    const row = (day: string): DayPoint => ({
      day,
      spendMinor: 5,
      impressions: 1,
      clicks: 1,
      leads: 0.5,
      customers: 3,
      valueMinor: 9,
    });
    const series = seriesOf(
      'x',
      [row('2026-05-31'), row('2026-05-30'), row('2026-06-02')],
      input,
      '2026-05-29',
    );
    expect(short(series.days)).toEqual([
      ['2026-05-29', 0],
      ['2026-05-31', 5],
      ['2026-06-01', 0],
    ]);
    expect(series.days[1]).toMatchObject({ leads: 0.5, customers: 0, valueMinor: 0 });
  });

  it('has nothing before the object began', () => {
    const input = dayInput({ campaigns: [{ id: 'c1', since: '2026-05-31' }] });
    const campaign = campaignOf(input);
    for (const object of [campaign, ...campaign.groups]) {
      const series = seriesOf(object.id, object.days, input, '2026-05-01');
      expect(series.days.map((d) => d.day)).toEqual(['2026-05-31', '2026-06-01']);
    }
  });

  it('gives equal bytes for rows in another order', () => {
    const input = account(on('2026-05-01', '2026-05-20', 100, 1));
    const reversed = [...input.account.days].reverse();
    const bytes = (days: readonly DayPoint[]) =>
      JSON.stringify(seriesOf(input.accountId, days, input));
    expect(bytes(reversed)).toBe(bytes(input.account.days));
  });
});

describe('judgeable', () => {
  const ids = (input: ReturnType<typeof dayInput>, level: 'campaign' | 'ad_group' | 'ad') =>
    judgeable(input, level, 7).map((unit) => unit.object.id);

  // The day is 2026-06-02: 6 days back is 2026-05-27.
  it.each([
    ['age 6', '2026-05-27', []],
    ['age 7', '2026-05-26', ['c1']],
  ])('%s', (_, since, expected) => {
    const input = dayInput({ campaigns: [{ id: 'c1', since }] });
    expect(ageDays(since, input.day)).toBe(expected.length ? 7 : 6);
    expect(ids(input, 'campaign')).toEqual(expected);
  });

  it('never takes less than 7 days, and more where the rule says so', () => {
    const young = dayInput({ campaigns: [{ id: 'c1', since: '2026-05-27' }] });
    expect(judgeable(young, 'campaign', 0)).toEqual([]);
    expect(judgeable(dayInput(), 'campaign', 121)).toEqual([]);
  });

  it('leaves out what is young itself below an old campaign', () => {
    const input = dayInput({
      campaigns: [{ id: 'c1', groups: [{ id: 'g1', since: '2026-05-27' }, { id: 'g2' }] }],
    });
    expect(ids(input, 'ad_group')).toEqual(['g2']);
  });

  it('judges no ad below a paused group', () => {
    const input = dayInput({
      campaigns: [{ id: 'c1', groups: [{ id: 'g1', active: false }, { id: 'g2' }] }],
    });
    expect(ids(input, 'ad')).toEqual(['g2-a1', 'g2-a2']);
  });

  it('judges nothing in a campaign whose end day is past, though its status is active', () => {
    const input = dayInput({ campaigns: [{ id: 'c1' }, { id: 'c2' }] });
    const items = input.pace.items.map((item) => ({ ...item, active: item.id === 'c2' }));
    const ended = { ...input, pace: { ...input.pace, items } };
    expect(ids(ended, 'campaign')).toEqual(['c2']);
    expect(ids(ended, 'ad_group')).toEqual(['c2-g1', 'c2-g2']);
    expect(ids(ended, 'ad')).toEqual(['c2-g1-a1', 'c2-g1-a2', 'c2-g2-a1', 'c2-g2-a2']);
  });

  it.each([
    ['the campaign', { openChange: true }, {}, []],
    ['the object', {}, { openChange: true }, ['g2']],
  ])('an open change on %s', (_, campaign, group, expected) => {
    const input = dayInput({
      campaigns: [{ id: 'c1', ...campaign, groups: [{ id: 'g1', ...group }, { id: 'g2' }] }],
    });
    expect(ids(input, 'ad_group')).toEqual(expected);
  });

  it(`${attackCase('A-19').title}`, () => {
    const input = dayInput({
      campaigns: [
        {
          id: 'c1',
          groups: [
            { id: 'person', ours: false },
            { id: 'flight', openChange: true },
          ],
        },
        { id: 'c2', since: '2026-05-27', groups: [{ id: 'young' }] },
        { id: 'c3', groups: [{ id: 'mine' }] },
      ],
    });
    expect(ids(input, 'ad_group')).toEqual(['mine']);
  });
});

describe('usdToMinor', () => {
  it.each([
    ['0.1', 2000, 200],
    ['0.1', 1, 1],
    ['1.5312', 2000, 3063],
    ['1.5312', 10_000, 15_312],
    ['149.7', 2000, 299_400],
    ['149.7', 1, 150],
    ['1', 2000, 2000],
  ])('%s units per cent, %i cents', (rate, cents, minor) => {
    expect(usdToMinor(cents, rate)).toBe(minor);
  });

  it.each(['0', '0.0', '-1', '', '1e3', ' 1', '1.', '.5', 'abc'])(
    'refuses the rate "%s"',
    (rate) => {
      expect(() => usdToMinor(1, rate)).toThrow(RangeError);
    },
  );

  it('refuses an amount that is none, and one that leaves the safe numbers', () => {
    expect(() => usdToMinor(-1, '1')).toThrow(RangeError);
    expect(() => usdToMinor(1.5, '1')).toThrow(RangeError);
    expect(() => usdToMinor(Number.MAX_SAFE_INTEGER, '2')).toThrow(RangeError);
  });
});

describe('monthSoFar, figuresMissing and isMonday', () => {
  it('adds the month up to the settled day', () => {
    const input = dayInput({
      day: '2028-02-11',
      account: { figures: [on('2028-01-31', '2028-02-10', 100)] },
    });
    expect(monthSoFar(input)).toEqual({ spentMinor: 1000, dayOfMonth: 10, daysInMonth: 29 });
  });

  it('starts at the day the account began', () => {
    const input = dayInput({
      day: '2026-05-11',
      account: { since: '2026-05-08', figures: [on('2026-05-08', '2026-05-10', 100)] },
    });
    expect(monthSoFar({ ...input, readDays: input.readDays.slice(-3) })?.spentMinor).toBe(300);
  });

  it.each([
    [`${attackCase('A-18').title}`, { day: '2026-05-21', unread: ['2026-05-09'] }],
    ['a broken figure', { account: { figures: [on('2026-06-01', '2026-06-01', -1)] } }],
    ['an account younger than the settled day', { account: { since: '2026-06-02' } }],
  ])('is null: %s', (_, patch) => {
    expect(monthSoFar(dayInput(patch))).toBeNull();
  });

  it.each([
    ['2026-05-30', true, false],
    ['2026-05-29', true, true],
    ['2026-06-01', false, true],
    [null, true, true],
  ])('read through %s, complete %s', (through, complete, missing) => {
    expect(figuresMissing(dayInput({ figures: { through, complete } }))).toBe(missing);
  });

  it('knows a Monday', () => {
    expect([isMonday('2026-06-01'), isMonday('2026-06-02')]).toEqual([true, false]);
  });
});
