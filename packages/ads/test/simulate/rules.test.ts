// @vitest-environment node
// What the greediest platform spends (Q41.126), worked out by hand from the vendors' pages, which
// `RULES` in src/simulate/world.ts quotes. The budget is 1,000 a day unless a case says otherwise. 1
// January 2027 is a Friday; the 3rd is a Sunday, the 4th a Monday, the 13th a Wednesday.
import { describe, expect, it } from 'vitest';
import type { AdsPlatform } from '../../src/index.ts';
import { CAPABILITIES } from '../../src/index.ts';
import { RULES } from '../../src/simulate/world.ts';
import { drive, outcomes } from './driver.ts';

const NEW_YEAR = '2027-01-01T12:00:00Z';

describe('the table of the vendors', () => {
  it('names for every platform the page, the day it was read and a sentence of it', () => {
    expect(Object.keys(RULES).sort()).toEqual(Object.keys(CAPABILITIES).sort());
    for (const { published } of Object.values(RULES)) {
      expect(published.length).toBeGreaterThan(0);
      for (const { page, read, sentence } of published) {
        expect(page).toMatch(/^https:\/\//);
        expect(read).toMatch(/^2026-12-2\d$/);
        expect(sentence.length).toBeGreaterThan(40);
      }
    }
  });
});

describe('a day', () => {
  it.each<[AdsPlatform, number]>([
    ['google', 2000],
    ['meta', 1750],
    ['microsoft', 2000],
    ['tiktok', 1250],
    ['linkedin', 2000],
    ['amazon', 2000],
  ])('%s spends %i, all of it in the first instant of the day', (platform, most) => {
    const sim = drive(platform);
    sim.start(NEW_YEAR, 1000);
    expect(sim.days('2027-01-01')).toBe(most);
    expect(sim.total('2027-01-01T23:59:59.999Z')).toBe(most);
    expect(sim.total('2027-01-02T00:00:00Z')).toBe(2 * most);
    expect(sim.days('2027-01-02')).toBe(most);
  });

  it('counts the highest budget of the day: 10, 50 and 5 dollars give 100 (example of Google)', () => {
    const sim = drive('google');
    const id = sim.start('2027-01-10T08:00:00Z', 1000);
    sim.setBudget('2027-01-10T10:00:00Z', id, 5000);
    sim.setBudget('2027-01-10T12:00:00Z', id, 500);
    expect(sim.days('2027-01-10')).toBe(10_000);
    expect(sim.days('2027-01-11')).toBe(1000);
  });

  it('rounds down to whole minor units: 1.75 x 333 is 582', () => {
    const sim = drive('meta');
    sim.start(NEW_YEAR, 333);
    expect(sim.days('2027-01-01')).toBe(582);
  });

  it('gives a day of 25 hours one allowance, and a day the zone skipped none', () => {
    const autumn = drive('amazon', {
      zone: 'America/New_York',
      person: [{ dailyMinor: 1000, startDay: '2027-11-07', endDay: '2027-11-07' }],
    });
    expect(autumn.total('2027-12-01T00:00:00Z')).toBe(2000);
    const samoa = drive('amazon', {
      zone: 'Pacific/Apia',
      person: [{ dailyMinor: 1000, startDay: '2011-12-29', endDay: '2011-12-31' }],
    });
    expect(samoa.total('2012-01-05T00:00:00Z')).toBe(4000);
    expect(samoa.world.figures('2012-01-05T00:00:00Z').map(({ day }) => day)).toEqual([
      '2011-12-29',
      '2011-12-31',
    ]);
  });
});

describe('a week', () => {
  const forever = (startDay: string) => ({
    person: [{ dailyMinor: 1000, startDay, endDay: null }],
  });

  it('Meta: 7 x from Sunday to Saturday without an end day', () => {
    const sim = drive('meta', forever('2027-01-03'));
    // four days of 1,750 are the whole week
    expect(sim.days('2027-01-03', '2027-01-06')).toBe(7000);
    expect(sim.days('2027-01-07', '2027-01-09')).toBe(0);
    expect(sim.total('2027-01-10T00:00:00Z')).toBe(8750);
  });

  it('Meta: 7.25 x in a full week with an end day', () => {
    const sim = drive('meta');
    sim.start('2027-01-03T12:00:00Z', 1000);
    expect(sim.days('2027-01-03', '2027-01-09')).toBe(7250);
    expect(sim.days('2027-01-10', '2027-01-16')).toBe(7250);
  });

  it('Meta: a cut on a Wednesday: 7,000 spent + 500 x 4.25 = 9,125', () => {
    const sim = drive('meta');
    const id = sim.start('2027-01-10T12:00:00Z', 1000);
    sim.setBudget('2027-01-13T12:00:00Z', id, 500);
    expect(sim.days('2027-01-10', '2027-01-16')).toBe(9125);
    expect(sim.days('2027-01-17', '2027-01-23')).toBe(3625);
  });

  it('Meta: a raise on a Wednesday: 7,000 spent + 2,000 x 4.25, and 250 more when it works late', () => {
    // until it works the old week has 250 left, and the day may already cost 3,500
    const week = outcomes((seed) => {
      const sim = drive('meta', { seed });
      const id = sim.start('2027-01-10T12:00:00Z', 1000);
      sim.setBudget('2027-01-13T12:00:00Z', id, 2000);
      return sim.days('2027-01-10', '2027-01-16');
    });
    expect(week).toEqual([15_500, 15_750]);
  });

  it('Meta: every change starts the rest of the week anew', () => {
    const sim = drive('meta');
    const id = sim.start('2027-01-10T12:00:00Z', 1000);
    sim.setBudget('2027-01-13T12:00:00Z', id, 500);
    // Thursday and Friday 875 each; of the 2,125 since Wednesday 375 are left for Saturday
    expect(sim.days('2027-01-14', '2027-01-15')).toBe(1750);
    sim.setBudget('2027-01-16T12:00:00Z', id, 400);
    // Saturday: 375, then 400 x 1.25 = 500 of which the day has room for 875 - 375
    expect(sim.days('2027-01-16')).toBe(875);
  });

  it('Meta: a moved end day starts nothing anew', () => {
    const sim = drive('meta');
    const id = sim.start('2027-01-10T12:00:00Z', 1000);
    sim.setEndDay('2027-01-15T12:00:00Z', id, '2027-02-20');
    expect(sim.days('2027-01-10', '2027-01-16')).toBe(7250);
  });

  it('TikTok: 7 x from Sunday to Saturday, with an end day too', () => {
    const open = drive('tiktok', forever('2027-01-03'));
    expect(open.days('2027-01-03', '2027-01-09')).toBe(7000);
    const ending = drive('tiktok');
    ending.start('2027-01-03T12:00:00Z', 1000);
    expect(ending.days('2027-01-03', '2027-01-07')).toBe(6250);
    expect(ending.days('2027-01-08')).toBe(750);
    expect(ending.days('2027-01-09')).toBe(0);
    expect(ending.days('2027-01-10')).toBe(1250);
  });

  it('TikTok: after a raise on a Sunday 1.25 x on all seven days, 17,500 and not 14,000', () => {
    const sim = drive('tiktok');
    const id = sim.start('2027-01-10T08:00:00Z', 1000);
    sim.setBudget('2027-01-10T12:00:00Z', id, 2000);
    for (let day = 10; day <= 16; day++) expect(sim.days(`2027-01-${day}`)).toBe(2500);
    expect(sim.days('2027-01-17', '2027-01-23')).toBe(14_000);
  });

  it('TikTok: after a cut on a Friday, when the week was used up, every day again', () => {
    const sim = drive('tiktok');
    const id = sim.start('2027-01-10T12:00:00Z', 1000);
    sim.setBudget('2027-01-15T12:00:00Z', id, 800);
    // Friday the day's 1,250 (750 of the old week, 500 after the cut), Saturday 1.25 x 800
    expect(sim.days('2027-01-15')).toBe(1250);
    expect(sim.days('2027-01-16')).toBe(1000);
    expect(sim.days('2027-01-10', '2027-01-16')).toBe(8500);
  });

  it('LinkedIn without an end day: 7 x from Monday to Sunday', () => {
    const sim = drive('linkedin', forever('2027-01-03'));
    expect(sim.days('2027-01-03')).toBe(2000);
    expect(sim.days('2027-01-04', '2027-01-10')).toBe(7000);
    expect(sim.days('2027-01-08', '2027-01-10')).toBe(0);
    expect(sim.days('2027-01-11')).toBe(2000);
  });

  it('LinkedIn without an end day: after a change only the day rule, until the week is over', () => {
    const sim = drive('linkedin', forever('2027-01-11'));
    const [campaign] = sim.world.live('2027-01-12T00:00:00Z');
    sim.setBudget('2027-01-13T12:00:00Z', campaign?.id ?? '', 500);
    // three days of 2,000 and four of 1,000
    expect(sim.days('2027-01-11', '2027-01-17')).toBe(10_000);
    expect(sim.days('2027-01-18', '2027-01-24')).toBe(3500);
  });

  it('LinkedIn with an end day: no week, only budget x days of the schedule', () => {
    const sim = drive('linkedin');
    sim.start('2027-01-04T12:00:00Z', 1000, '2027-01-31');
    expect(sim.days('2027-01-04', '2027-01-10')).toBe(14_000);
    // the schedule goes from the day it was made to the 31st: 28 days
    expect(sim.total('2027-03-01T00:00:00Z')).toBe(28_000);
  });

  it('LinkedIn with an end day moved nearer: the total of the longer schedule still holds', () => {
    const early = drive('linkedin');
    const id = early.start('2027-01-04T12:00:00Z', 1000, '2027-01-31');
    early.setEndDay('2027-01-13T12:00:00Z', id, '2027-01-16');
    // ten days of 2,000 are spent, more than 13 x 1,000; three more follow until the new end day
    expect(early.total('2027-01-13T12:00:00Z')).toBe(20_000);
    expect(early.total('2027-03-01T00:00:00Z')).toBe(26_000);
    const late = drive('linkedin');
    late.setEndDay(
      '2027-01-13T12:00:00Z',
      late.start('2027-01-04T12:00:00Z', 1000, '2027-01-31'),
      '2027-01-25',
    );
    // 28 x 1,000 and no more, though 22 days of 2,000 would be 44,000
    expect(late.total('2027-03-01T00:00:00Z')).toBe(28_000);
  });

  it('LinkedIn with an end day moved later: more days in the schedule; after a cut the day rule', () => {
    const moved = drive('linkedin');
    const id = moved.start('2027-01-04T12:00:00Z', 1000, '2027-01-31');
    moved.setEndDay('2027-01-25T12:00:00Z', id, '2027-02-07');
    expect(moved.total('2027-03-01T00:00:00Z')).toBe(35_000);
    const cut = drive('linkedin');
    cut.setBudget(
      '2027-01-13T12:00:00Z',
      cut.start('2027-01-04T12:00:00Z', 1000, '2027-01-31'),
      500,
    );
    // ten days of 2,000, then 18 of 1,000
    expect(cut.total('2027-03-01T00:00:00Z')).toBe(38_000);
  });
});

describe('a month', () => {
  it('Google: 30.4 x in every month, spent in the first 16 days', () => {
    const sim = drive('google');
    sim.start(NEW_YEAR, 1000);
    expect(sim.days('2027-01-01', '2027-01-15')).toBe(30_000);
    expect(sim.days('2027-01-16')).toBe(400);
    expect(sim.days('2027-01-17', '2027-01-31')).toBe(0);
    expect(sim.days('2027-02-01', '2027-02-28')).toBe(30_400);
  });

  it('Microsoft and Amazon: the days of the month', () => {
    for (const platform of ['microsoft', 'amazon'] as const) {
      const sim = drive(platform);
      sim.start(NEW_YEAR, 1000);
      expect(sim.days('2027-01-01', '2027-01-31')).toBe(31_000);
      expect(sim.days('2027-02-01', '2027-02-28')).toBe(28_000);
    }
  });

  it('is whole for a campaign that starts on the 10th', () => {
    for (const [platform, month] of [
      ['google', 30_400],
      ['microsoft', 31_000],
      ['amazon', 31_000],
    ] as const) {
      const sim = drive(platform);
      sim.start('2027-01-10T12:00:00Z', 1000);
      expect(sim.days('2027-01-10', '2027-01-31')).toBe(month);
    }
  });

  it('Google: a cut five days before the end of September: 30,400 + 500 x 5', () => {
    const sim = drive('google');
    const id = sim.start('2027-09-01T12:00:00Z', 1000);
    sim.setBudget('2027-09-26T12:00:00Z', id, 500);
    expect(sim.days('2027-09-01', '2027-09-30')).toBe(32_900);
  });

  it('Google: a raise on the same day: 30,400 + 5,000 x 5', () => {
    const month = outcomes((seed) => {
      const sim = drive('google', { seed });
      const id = sim.start('2027-09-01T12:00:00Z', 1000);
      sim.setBudget('2027-09-26T12:00:00Z', id, 5000);
      return sim.days('2027-09-01', '2027-09-30');
    });
    expect(month).toEqual([55_400]);
  });

  it('Microsoft: after a change the new budget x the days left, today included', () => {
    const after = (toMinor: number) => {
      const sim = drive('microsoft');
      const id = sim.start(NEW_YEAR, 1000);
      sim.setBudget('2027-01-20T12:00:00Z', id, toMinor);
      return sim.days('2027-01-01', '2027-01-31');
    };
    expect(after(500)).toBe(31_000 + 12 * 500);
    expect(after(2000)).toBe(31_000 + 12 * 2000);
  });

  it('Amazon: after a change nothing but the day rule until the month is over', () => {
    const sim = drive('amazon');
    const id = sim.start(NEW_YEAR, 1000);
    sim.setBudget('2027-01-20T12:00:00Z', id, 500);
    // the month was used up; the 20th still has its highest budget, then eleven days of 1,000
    expect(sim.days('2027-01-01', '2027-01-31')).toBe(31_000 + 2000 + 11_000);
    expect(sim.days('2027-02-01', '2027-02-28')).toBe(14_000);
  });

  it('Google: an end day moved nearer inside a month: 30,400 + 1,000 x 12', () => {
    const sim = drive('google');
    const id = sim.start(NEW_YEAR, 1000);
    sim.setEndDay('2027-01-20T12:00:00Z', id, '2027-02-10');
    expect(sim.days('2027-01-01', '2027-01-31')).toBe(42_400);
  });

  it('Google: an end day moved later inside a month: the same', () => {
    const month = outcomes((seed) => {
      const sim = drive('google', { seed });
      const id = sim.start(NEW_YEAR, 1000, '2027-02-10');
      sim.setEndDay('2027-01-20T12:00:00Z', id, '2027-03-10');
      return sim.days('2027-01-01', '2027-01-31');
    });
    expect(month).toEqual([42_400]);
  });

  it('Google: an end day moved on the 1st, nearer or later: 2,000 + 1,000 x 31', () => {
    for (const toDay of ['2027-02-10', '2027-05-10']) {
      const sim = drive('google');
      const id = sim.start('2026-12-20T12:00:00Z', 1000, '2027-03-31');
      sim.setEndDay('2027-01-01T12:00:00Z', id, toDay);
      expect(sim.days('2027-01-01', '2027-01-31')).toBe(33_000);
    }
  });

  it('Google: a budget change after a moved end day starts it anew once more: 42,400 + 500 x 7', () => {
    const sim = drive('google');
    const id = sim.start(NEW_YEAR, 1000);
    sim.setEndDay('2027-01-20T12:00:00Z', id, '2027-02-10');
    // six days of 2,000 from the 20th on use up the 12,000
    sim.setBudget('2027-01-25T12:00:00Z', id, 500);
    expect(sim.days('2027-01-01', '2027-01-31')).toBe(45_900);
  });

  it('Microsoft and Amazon: a moved end day changes nothing', () => {
    for (const platform of ['microsoft', 'amazon'] as const) {
      for (const toDay of ['2027-02-10', '2027-05-10']) {
        const sim = drive(platform);
        const id = sim.start(NEW_YEAR, 1000, '2027-03-31');
        sim.setEndDay('2027-01-20T12:00:00Z', id, toDay);
        expect(sim.days('2027-01-01', '2027-01-31')).toBe(31_000);
      }
    }
  });

  it('a budget or an end day that stays the same is no change', () => {
    const sim = drive('google');
    const id = sim.start(NEW_YEAR, 1000, '2027-03-31');
    sim.setBudget('2027-01-20T12:00:00Z', id, 1000);
    sim.setEndDay('2027-01-20T12:00:00Z', id, '2027-03-31');
    expect(sim.days('2027-01-01', '2027-01-31')).toBe(30_400);
  });

  it('a pause changes no allowance', () => {
    const sim = drive('google');
    const id = sim.start(NEW_YEAR, 1000);
    sim.setStatus('2027-01-10T12:00:00Z', id, 'paused');
    expect(sim.days('2027-01-01', '2027-01-10')).toBe(20_000);
    sim.setStatus('2027-01-20T12:00:00Z', id, 'active');
    expect(sim.days('2027-01-11', '2027-01-19')).toBe(0);
    expect(sim.days('2027-01-20', '2027-01-31')).toBe(10_400);
  });

  it('is the month of the account: 03:00 UTC on 1 February is 31 January in New York', () => {
    const story = (zone: string) => {
      const sim = drive('google', { zone });
      const id = sim.start(NEW_YEAR, 1000);
      sim.setBudget('2027-02-01T03:00:00Z', id, 500);
      const spent = (month: string) => sim.world.spent('2027-03-02T00:00:00Z', 'a1', month);
      return [spent('2027-01'), spent('2027-02')];
    };
    // one day of January left at 500; then 30.4 x 500
    expect(story('America/New_York')).toEqual([30_900, 15_200]);
    // 2,000 on the 1st, then 28 days of 500
    expect(story('UTC')).toEqual([30_400, 16_000]);
  });
});

describe('a platform that keeps only its day rule', () => {
  it.each<[AdsPlatform, number]>([
    ['google', 62_000],
    ['meta', 54_250],
    ['microsoft', 62_000],
    ['tiktok', 38_750],
    ['linkedin', 62_000],
    ['amazon', 62_000],
  ])('%s spends %i in January', (platform, month) => {
    const sim = drive(platform, { dayRuleOnly: true });
    sim.start(NEW_YEAR, 1000);
    expect(sim.days('2027-01-01', '2027-01-31')).toBe(month);
  });
});
