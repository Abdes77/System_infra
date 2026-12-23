// Drives the simulated platform for its tests: one account, campaigns of a whole budget, and what was
// spent on a day or in a range of days, read from the truth.
import { addDays, dayStart } from '../../src/calendar.ts';
import type { AdsPlatform, Change, ChangeAction, PlanCampaign } from '../../src/index.ts';
import { CAPABILITIES } from '../../src/index.ts';
import type { WorldExtra } from '../../src/simulate/world.ts';
import { createWorld } from '../../src/simulate/world.ts';

export const SEEDS = Array.from({ length: 24 }, (_, seed) => seed);

export const iso = (ms: number) => new Date(ms).toISOString();

const campaignOf = (platform: AdsPlatform, dailyMinor: number): Omit<PlanCampaign, 'adGroups'> => ({
  key: 'c1',
  accountId: 'a1',
  platform,
  kind: CAPABILITIES[platform].kinds[0] ?? 'search',
  name: 'Winter',
  dailyMinor,
  startDay: '2027-01-01',
  endDay: null,
  bid: { strategy: 'max_clicks', targetMinor: null, maxClickMinor: null },
  targeting: {
    places: [],
    excludedPlaces: [],
    languages: ['en'],
    ageMin: null,
    ageMax: null,
    gender: 'all',
    targets: [],
  },
  categories: [],
  localServices: false,
  negativeKeywords: [],
});

export interface DriverOptions {
  seed?: number;
  greed?: 'max' | 'random';
  zone?: string;
  /** Campaigns of a person in the account `a1`. */
  person?: { dailyMinor: number; startDay: string; endDay: string | null }[];
  dayRuleOnly?: boolean;
}

export function drive(platform: AdsPlatform, options: DriverOptions = {}) {
  const { seed = 1, greed = 'max', zone = 'UTC', person = [], dayRuleOnly = false } = options;
  const extra: WorldExtra = {
    campaigns: person.map((campaign) => ({ accountId: 'a1', ...campaign })),
    dayRuleOnly,
  };
  const account = {
    id: 'a1',
    platform,
    origin: 'managed',
    currency: 'USD',
    timeZone: zone,
  } as const;
  const world = createWorld({ seed, greed, accounts: [account] }, extra);

  const act = (
    at: string,
    action: ChangeAction,
    fate: 'answer' | 'lost' | 'refused' = 'answer',
    basis: Change['basis'] = { kind: 'plan', planId: 'p1', version: 1 },
  ) => {
    const reason = { code: 'test', figures: {} };
    return world.act(at, { key: 'k', accountId: 'a1', platform, action, basis, reason }, fate);
  };
  const create = (at: string, dailyMinor: number, endDay: string, fate?: 'answer' | 'lost') =>
    act(
      at,
      {
        kind: 'create_campaign',
        planKey: 'c1',
        marker: 'abcdefghijkl',
        endDay,
        campaign: campaignOf(platform, dailyMinor),
      },
      fate,
    );
  const createGroup = (at: string, endDay: string) =>
    act(at, {
      kind: 'create_ad_group',
      planKey: 'c1/g1',
      marker: 'abcdefghijkm',
      parentKey: 'c1',
      endDay,
      group: { key: 'g1', name: 'Group' },
    });
  const setStatus = (at: string, objectId: string, status: 'active' | 'paused' | 'removed') =>
    act(at, { kind: 'set_status', objectId, planKey: null, status });

  /** A campaign that runs from this instant, or from the end of the effect time. */
  function start(at: string, dailyMinor: number, endDay = '2027-12-31'): string {
    const id = create(at, dailyMinor, endDay)?.externalId ?? '';
    createGroup(at, endDay);
    setStatus(at, id, 'active');
    return id;
  }

  /** All that was spent from the first to the last instant of these local days. */
  const days = (from: string, to = from) => {
    const spentBefore = (day: string) => world.spent(iso(dayStart(day, zone) - 1), 'a1', null);
    return spentBefore(addDays(to, 1)) - spentBefore(from);
  };

  return {
    world,
    act,
    create,
    createGroup,
    setStatus,
    start,
    setBudget: (at: string, objectId: string, toMinor: number) =>
      act(at, { kind: 'set_budget', objectId, fromMinor: 0, toMinor }),
    setEndDay: (at: string, objectId: string, toDay: string) =>
      act(at, { kind: 'set_end_day', objectId, fromDay: null, toDay }),
    days,
    total: (at: string) => world.spent(at, 'a1', null),
  };
}

/** The different results of one story over all seeds, the smallest first. */
export const outcomes = (story: (seed: number) => number): number[] =>
  [...new Set(SEEDS.map(story))].sort((a, b) => a - b);
