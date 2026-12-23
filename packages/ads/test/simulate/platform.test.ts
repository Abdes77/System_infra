// @vitest-environment node
// How the simulated platform answers, when a change works, and what a reader sees (Q41.126).
import { describe, expect, it } from 'vitest';
import type { AdsPlatform, ChangeAction } from '../../src/index.ts';
import { CAPABILITIES } from '../../src/index.ts';
import * as simulate from '../../src/simulate/index.ts';
import { createSpender, daysOf } from '../../src/simulate/spender.ts';
import { createWorld, RULES } from '../../src/simulate/world.ts';
import { drive, iso, outcomes, SEEDS } from './driver.ts';

const NEW_YEAR = '2027-01-01T12:00:00Z';
const PLATFORMS = Object.keys(CAPABILITIES) as AdsPlatform[];
const HOUR = 3_600_000;

describe('when a change works', () => {
  it('a pause at the end of the effect time: over midnight the next day is spent too', () => {
    const sim = drive('google');
    const id = sim.start(NEW_YEAR, 1000);
    sim.setStatus('2027-01-05T23:45:00Z', id, 'paused');
    expect(sim.days('2027-01-06')).toBe(2000);
    expect(sim.days('2027-01-07', '2027-02-10')).toBe(0);
  });

  it('a pause whose effect time ends at midnight: nothing on the next day', () => {
    const sim = drive('google');
    const id = sim.start(NEW_YEAR, 1000);
    sim.setStatus('2027-01-05T23:30:00Z', id, 'paused');
    expect(sim.days('2027-01-06')).toBe(0);
  });

  it('a cut at the end of the effect time: 60 minutes at Microsoft', () => {
    const sim = drive('microsoft');
    const id = sim.start(NEW_YEAR, 1000);
    sim.setBudget('2027-01-05T23:01:00Z', id, 100);
    expect(sim.days('2027-01-06')).toBe(2000);
    expect(sim.days('2027-01-07')).toBe(200);
  });

  it('a start at once or at the end, by seed', () => {
    const spentAt = (at: string) =>
      outcomes((seed) => {
        const sim = drive('google', { seed });
        sim.start(NEW_YEAR, 1000);
        return sim.total(at);
      });
    expect(spentAt('2027-01-01T11:59:59Z')).toEqual([0]);
    expect(spentAt('2027-01-01T12:29:59Z')).toEqual([0, 2000]);
    expect(spentAt('2027-01-01T12:30:00Z')).toEqual([2000]);
  });

  it('a raise on the 5th at once or at the end: 10,000 + 2,000 x 27, or 2,000 more', () => {
    // while it is on its way the day already costs up to 2 x 2,000, before the month starts anew
    const month = outcomes((seed) => {
      const sim = drive('microsoft', { seed });
      const id = sim.start(NEW_YEAR, 1000);
      sim.setBudget('2027-01-05T12:00:00Z', id, 2000);
      return sim.days('2027-01-01', '2027-01-31');
    });
    expect(month).toEqual([64_000, 66_000]);
  });

  it('a higher budget counts for the day it was asked on, whenever it works', () => {
    const day = outcomes((seed) => {
      const sim = drive('google', { seed });
      const id = sim.start(NEW_YEAR, 1000);
      sim.setBudget('2027-01-05T23:45:00Z', id, 2000);
      return sim.days('2027-01-05');
    });
    expect(day).toEqual([4000]);
  });

  it('a cut taken back before it works leaves no gap', () => {
    for (const seed of SEEDS) {
      const sim = drive('amazon', { seed });
      const id = sim.start(NEW_YEAR, 1000);
      sim.setStatus('2027-01-05T23:30:00Z', id, 'paused');
      sim.setStatus('2027-01-05T23:40:00Z', id, 'active');
      expect(sim.days('2027-01-06')).toBe(2000);
    }
  });

  it('an end day ends the spending at local midnight', () => {
    const sim = drive('google', { zone: 'America/New_York' });
    sim.start(NEW_YEAR, 1000, '2027-01-05');
    // midnight in New York is 05:00 UTC
    expect(sim.total('2027-01-05T04:59:59Z')).toBe(8000);
    expect(sim.total('2027-01-05T05:00:00Z')).toBe(10_000);
    expect(sim.total('2027-02-05T05:00:00Z')).toBe(10_000);
  });

  it('an end day moved nearer works late too: a day of the old schedule is still spent', () => {
    const sim = drive('google');
    const id = sim.start(NEW_YEAR, 1000);
    sim.setEndDay('2027-01-05T23:45:00Z', id, '2027-01-05');
    expect(sim.days('2027-01-06')).toBe(2000);
    expect(sim.days('2027-01-07', '2027-01-31')).toBe(0);
  });

  it('a campaign that ended runs again when its end day is moved later', () => {
    const sim = drive('google');
    const id = sim.start(NEW_YEAR, 1000, '2027-01-03');
    sim.setEndDay('2027-01-08T12:00:00Z', id, '2027-01-09');
    expect(sim.days('2027-01-04', '2027-01-07')).toBe(0);
    expect(sim.days('2027-01-08', '2027-01-31')).toBe(4000);
  });
});

describe('the fate of a change', () => {
  it('an answer names the object', () => {
    const sim = drive('google');
    const answer = sim.create(NEW_YEAR, 1000, '2027-02-01');
    const [campaign, ...others] = sim.world.live('2027-01-01T12:01:00Z');
    expect(others).toEqual([]);
    expect(campaign).toMatchObject({
      externalId: answer?.externalId,
      kind: 'campaign',
      ours: true,
      marker: 'abcdefghijkl',
      planId: 'p1',
      planKey: 'c1',
      status: 'paused',
      pausedBy: null,
      dailyMinor: 1000,
      endDay: '2027-02-01',
    });
  });

  it('lost: it is applied and nothing comes back', () => {
    const sim = drive('google');
    const id = sim.start(NEW_YEAR, 1000);
    const pause: ChangeAction = {
      kind: 'set_status',
      objectId: id,
      planKey: null,
      status: 'paused',
    };
    expect(sim.act('2027-01-05T12:00:00Z', pause, 'lost')).toBeNull();
    expect(sim.days('2027-01-06')).toBe(0);
    expect(sim.world.live('2027-01-06T00:00:00Z')[0]).toMatchObject({
      status: 'paused',
      pausedBy: 'plan',
    });
  });

  it('refused: nothing is applied and nothing comes back', () => {
    const sim = drive('google');
    const id = sim.start(NEW_YEAR, 1000);
    const pause: ChangeAction = {
      kind: 'set_status',
      objectId: id,
      planKey: null,
      status: 'paused',
    };
    expect(sim.act('2027-01-05T12:00:00Z', pause, 'refused')).toBeNull();
    expect(sim.days('2027-01-06')).toBe(2000);
    expect(sim.world.live('2027-01-06T00:00:00Z')[0]).toMatchObject({ status: 'active' });
  });

  it('a lost create sent again makes two objects of one marker, and both can spend', () => {
    const sim = drive('meta');
    expect(sim.create(NEW_YEAR, 1000, '2027-02-01', 'lost')).toBeNull();
    const second = sim.create('2027-01-01T12:05:00Z', 1000, '2027-02-01');
    const made = sim.world.live('2027-01-01T12:10:00Z');
    expect(made.map(({ marker }) => marker)).toEqual(['abcdefghijkl', 'abcdefghijkl']);
    expect(made[1]?.id).toBe(second?.externalId);
    for (const { id } of made) sim.setStatus('2027-01-01T13:00:00Z', id, 'active');
    expect(sim.days('2027-01-02')).toBe(3500);
  });

  it('a second ad group at LinkedIn spends as well, under the name of the campaign', () => {
    const sim = drive('linkedin');
    const id = sim.start(NEW_YEAR, 1000);
    sim.createGroup('2027-01-05T12:00:00Z', '2027-12-31');
    expect(sim.days('2027-01-06')).toBe(4000);
    const rows = sim.world
      .figures('2027-01-12T00:00:00Z')
      .filter(({ day }) => day === '2027-01-06');
    expect(rows).toEqual([{ accountId: 'a1', itemId: id, day: '2027-01-06', minor: 4000 }]);
  });

  it('a change of something that is not there or is removed is not taken', () => {
    const sim = drive('google');
    const id = sim.start(NEW_YEAR, 1000);
    expect(sim.setBudget('2027-01-02T12:00:00Z', 'sim-none', 5000)).toBeNull();
    sim.setStatus('2027-01-05T12:00:00Z', id, 'removed');
    expect(sim.setStatus('2027-01-06T12:00:00Z', id, 'active')).toBeNull();
    expect(sim.days('2027-01-06', '2027-01-31')).toBe(0);
  });

  it('refuses an unknown account and a change before the last one', () => {
    const sim = drive('google');
    sim.start(NEW_YEAR, 1000);
    expect(() => sim.start('2027-01-01T11:59:59Z', 1000)).toThrow(RangeError);
    expect(() => sim.world.spent(NEW_YEAR, 'other', null)).toThrow(RangeError);
    expect(() => sim.world.live('soon')).toThrow(RangeError);
  });
});

describe('what a reader sees', () => {
  it.each(PLATFORMS)('figures of %s come late by its delay', (platform) => {
    const { figureDelayMinutes, spend } = CAPABILITIES[platform];
    const sim = drive(platform);
    sim.start(NEW_YEAR, 1000);
    const midnight = Date.parse('2027-01-02T00:00:00Z');
    const visible = midnight + figureDelayMinutes * 60_000;
    const shown = (at: number) =>
      sim.world.figures(iso(at)).find(({ day }) => day === '2027-01-02')?.minor;
    expect(shown(visible - 1)).toBeUndefined();
    expect(shown(visible)).toBe(sim.days('2027-01-02'));
    expect(shown(midnight + (24 + spend.settleHours) * HOUR)).toBe(sim.days('2027-01-02'));
  });

  it('shows of a day only what was spent up to the delay, then all of it', () => {
    const sim = drive('amazon');
    const id = sim.start('2027-01-01T08:00:00Z', 1000);
    sim.setBudget('2027-01-01T20:00:00Z', id, 3000);
    // 2,000 since 9 o'clock at the latest, 4,000 more since 20:00
    const shown = (at: string) =>
      sim.world.figures(at).find(({ day }) => day === '2027-01-01')?.minor;
    expect(shown('2027-01-02T19:59:59Z')).toBe(2000);
    expect(shown('2027-01-02T20:00:00Z')).toBe(6000);
  });

  it('a settled day is complete, also where the delay is longer than the settling', () => {
    // no platform has such numbers today, so the spender is asked by itself
    const madeAt = Date.parse('2027-01-01T12:00:00Z');
    const spender = createSpender({
      rule: RULES.google,
      dayRuleOnly: false,
      dayPerMille: 2000,
      effectMs: 0,
      days: daysOf('UTC', RULES.google.period),
      day: '2027-01-01',
      madeAt,
      budget: 1000,
      end: Number.POSITIVE_INFINITY,
      greed: 'max',
      seed: 1,
    });
    spender.write({ kind: 'active', value: true, at: madeAt, atOnce: true });
    const shown = (hours: number) => spender.figures(madeAt + hours * HOUR, 72 * HOUR, 24 * HOUR);
    // the 1st ends 12 hours after noon and is settled 24 hours later
    expect(shown(35)).toEqual([]);
    expect(shown(36)).toEqual([{ day: '2027-01-01', minor: 2000 }]);
  });

  it('lists lag by 0 to 60 seconds and never go back', () => {
    const lags = SEEDS.map((seed) => {
      const sim = drive('google', { seed });
      sim.create(NEW_YEAR, 1000, '2027-02-01');
      const at = Date.parse(NEW_YEAR);
      expect(sim.world.live(iso(at - 1))).toEqual([]);
      let lag = 0;
      while (sim.world.live(iso(at + lag * 1000)).length === 0) lag++;
      for (let later = lag; later <= 61; later++) {
        expect(sim.world.live(iso(at + later * 1000))).toHaveLength(1);
      }
      return lag;
    });
    expect(Math.max(...lags)).toBeLessThanOrEqual(60);
    expect(new Set(lags).size).toBeGreaterThan(10);
  });

  it('a list shows a budget as soon as it is set, not when it works', () => {
    const sim = drive('linkedin');
    const id = sim.start(NEW_YEAR, 1000);
    sim.setBudget('2027-01-05T12:00:00Z', id, 500);
    const [campaign, group] = sim.world.live('2027-01-05T12:01:00Z');
    expect(campaign).toMatchObject({ id, kind: 'campaign', dailyMinor: null });
    expect(group).toMatchObject({ kind: 'ad_group', parentId: id, dailyMinor: 500 });
    // read late, the past stays as it was
    expect(sim.world.live('2027-01-05T11:59:59Z')[1]).toMatchObject({ dailyMinor: 1000 });
  });

  it('shows ads, keywords and forms where they were made', () => {
    const sim = drive('google');
    const id = sim.start(NEW_YEAR, 1000);
    const at = '2027-01-01T13:00:00Z';
    const keywords = [{ text: 'red shoes', match: 'exact' as const }];
    sim.act(at, { kind: 'create_keywords', parentKey: 'c1/g1', keywords });
    sim.act(at, { kind: 'create_keywords', parentKey: 'c9/g1', keywords });
    const [campaign, group, keyword, ...others] = sim.world.live('2027-01-01T13:01:00Z');
    expect(campaign?.id).toBe(id);
    expect(group).toMatchObject({ planKey: 'c1/g1', parentId: id, dailyMinor: null });
    expect(keyword).toMatchObject({ planKey: 'c1/g1/exact:red shoes', parentId: group?.id });
    expect(others).toEqual([]);
  });
});

describe('a campaign a person made', () => {
  const person = [{ dailyMinor: 1000, startDay: '2027-01-01', endDay: null }];

  it('is not ours and spends like ours', () => {
    const sim = drive('google', { person });
    const [campaign] = sim.world.live('2027-01-05T00:00:00Z');
    expect(campaign).toMatchObject({
      ours: false,
      status: 'active',
      dailyMinor: 1000,
      endDay: null,
    });
    expect(campaign).toMatchObject({ marker: null, planId: null, planKey: null });
    expect(sim.world.live('2026-12-31T23:59:59Z')).toEqual([]);
    expect(sim.days('2027-01-01', '2027-01-31')).toBe(30_400);
    expect(sim.world.figures('2027-01-01T03:00:00Z')).toEqual([
      { accountId: 'a1', itemId: campaign?.id, day: '2027-01-01', minor: 2000 },
    ]);
  });

  it('counts in the account beside ours, and at LinkedIn by its ad group', () => {
    const sim = drive('linkedin', { person });
    const ours = sim.start(NEW_YEAR, 1000);
    const group = sim.world.live(NEW_YEAR).find(({ kind, ours }) => kind === 'ad_group' && !ours);
    expect(group).toMatchObject({ dailyMinor: 1000 });
    expect(sim.days('2027-01-02')).toBe(4000);
    const items = sim.world.figures('2027-01-20T00:00:00Z').map(({ itemId }) => itemId);
    expect([...new Set(items)]).toEqual([group?.id, ours]);
  });
});

/** Two months at every platform with changes of every kind; `look` is called on the way. */
function story(seed: number, look: (sim: ReturnType<typeof drive>, at: string) => void = () => {}) {
  return PLATFORMS.map((platform) => {
    const sim = drive(platform, { seed, greed: 'random', zone: 'Europe/Amsterdam' });
    const id = sim.start(NEW_YEAR, 1000, '2027-02-20');
    const at = (day: number, clock = '12:00') => {
      const time = iso(Date.parse(`2027-01-01T${clock}:00Z`) + (day - 1) * 24 * HOUR);
      look(sim, time);
      return time;
    };
    sim.setBudget(at(6), id, 700);
    sim.setBudget(at(13), id, 1500);
    sim.setStatus(at(20, '22:50'), id, 'paused');
    sim.setStatus(at(22), id, 'active');
    sim.setEndDay(at(30, '22:59'), id, '2027-02-25');
    return sim;
  });
}

const END = '2027-03-10T00:00:00Z';
const bytesOf = (sims: ReturnType<typeof story>) =>
  JSON.stringify(
    sims.map(({ world }) => [world.live(END), world.figures(END), world.spent(END, 'a1', null)]),
  );

describe('a platform that spends a seeded part', () => {
  it('never spends more than the greedy one may on a day, and a complete figure is the truth', () => {
    const highest = (day: string) => (day < '2027-01-13' ? 1000 : 1500);
    for (const seed of SEEDS) {
      for (const [n, sim] of story(seed).entries()) {
        const f = CAPABILITIES[PLATFORMS[n] as AdsPlatform].spend.dayPerMille;
        const rows = sim.world.figures(END);
        for (const { day, minor } of rows) {
          expect(minor).toBeLessThanOrEqual((f * highest(day)) / 1000);
        }
        const sum = rows.reduce((total, { minor }) => total + minor, 0);
        expect(sum).toBe(sim.total(END));
        expect(sum).toBeGreaterThan(0);
      }
    }
  });

  it('keeps the month of Google and the week of Meta', () => {
    for (const seed of SEEDS) {
      const google = drive('google', { seed, greed: 'random' });
      google.start(NEW_YEAR, 1000);
      expect(google.days('2027-01-01', '2027-01-31')).toBeLessThanOrEqual(30_400);
      const meta = drive('meta', { seed, greed: 'random' });
      meta.start('2027-01-03T12:00:00Z', 1000);
      expect(meta.days('2027-01-03', '2027-01-09')).toBeLessThanOrEqual(7250);
    }
  });

  it('has quiet stretches, and days with all that is allowed after them', () => {
    let caughtUp = 0;
    for (const seed of SEEDS) {
      const sim = drive('amazon', { seed, greed: 'random' });
      sim.start(NEW_YEAR, 1000);
      for (let day = 12; day < 28; day++) {
        const wasQuiet = sim.days(`2027-01-${day - 1}`) === 0;
        if (wasQuiet && sim.days(`2027-01-${day}`) === 2000) caughtUp++;
      }
    }
    expect(caughtUp).toBeGreaterThan(5);
  });

  it('shows figures that are never higher than the truth', () => {
    for (const seed of SEEDS.slice(0, 8)) {
      story(seed, (sim, at) => {
        const shown = sim.world.figures(at).reduce((total, { minor }) => total + minor, 0);
        expect(shown).toBeLessThanOrEqual(sim.total(at));
      });
    }
  });
});

describe('the same answer always', () => {
  it('same seed and same calls: same bytes; another seed: others', () => {
    for (const seed of [0, 7, 2 ** 40 + 7]) expect(bytesOf(story(seed))).toBe(bytesOf(story(seed)));
    expect(bytesOf(story(7))).not.toBe(bytesOf(story(8)));
    expect(bytesOf(story(7))).not.toBe(bytesOf(story(2 ** 40 + 7)));
  });

  it('asking changes nothing: not twice, not of the past, not ahead of the next change', () => {
    for (const seed of SEEDS.slice(0, 8)) {
      const asked = story(seed, (sim, at) => {
        const ask = () => [sim.world.live(at), sim.world.figures(at), sim.total(at)];
        const first = ask();
        sim.total('2027-02-15T00:00:00Z');
        sim.world.figures('2026-12-01T00:00:00Z');
        expect(ask()).toEqual(first);
      });
      expect(bytesOf(asked)).toBe(bytesOf(story(seed)));
      expect(bytesOf(asked)).toBe(bytesOf(asked));
    }
  });

  it('what it hands out can be changed without changing the platform', () => {
    const sim = drive('google');
    sim.start(NEW_YEAR, 1000);
    const at = '2027-01-20T00:00:00Z';
    const before = JSON.stringify([sim.world.live(at), sim.world.figures(at)]);
    for (const row of sim.world.figures(at)) row.minor = 0;
    for (const object of sim.world.live(at)) object.status = 'removed';
    expect(JSON.stringify([sim.world.live(at), sim.world.figures(at)])).toBe(before);
  });
});

describe('@erp/ads/simulate', () => {
  it('gives createSimPlatform alone, with the four members of the design', () => {
    expect(Object.keys(simulate)).toEqual(['createSimPlatform']);
    const account = {
      id: 'a1',
      platform: 'google',
      origin: 'managed',
      currency: 'USD',
      timeZone: 'UTC',
    } as const;
    const input = { seed: 3, greed: 'max', accounts: [account] } as const;
    const sim = simulate.createSimPlatform({ ...input, accounts: [...input.accounts] });
    expect(Object.keys(sim)).toEqual(['act', 'live', 'figures', 'spent']);
    expect(Object.keys(sim)).toEqual(Object.keys(createWorld({ ...input, accounts: [account] })));
    expect(sim.spent(END, 'a1', null)).toBe(0);
    expect(Object.keys(RULES)).toHaveLength(6);
  });
});
