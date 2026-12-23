// Track TADO: worked states of a tenant's advertising with the health and the reasons Q41.1911
// gives, worked out by hand from its table and from autobuild/steps/TADO-contract.md section 4,
// before `adsHealth` existed. The line above each state says why. No expected value and no date is
// computed here: every one is written out, so that a mistake in a routine cannot hide in both.
import type { AdsHealthFacts, HealthCase } from './types.ts';

type Platform = AdsHealthFacts['platforms'][number];

/** Google with three running campaigns, read a moment before `NOW`, nothing standing over it. */
const platform = (over: Partial<Platform> = {}): Platform => ({
  platform: 'google',
  stoppedAt: null,
  sealed: false,
  breakerOpen: false,
  campaigns: 3,
  inFlight: 0,
  readAt: '2026-06-17T09:59:58.000Z',
  ...over,
});

/** Nothing of ours runs at the platform. */
const QUIET = { campaigns: 0, inFlight: 0 } as const;

/**
 * A healthy tenant on Wednesday 17 June 2026, 10:00 UTC: campaigns run, figures reach yesterday,
 * 40 % of the budget is spent while 16 of 30 days are over. `over` changes some.
 */
const facts = (over: Partial<AdsHealthFacts> = {}): AdsHealthFacts => ({
  now: '2026-06-17T10:00:00.000Z',
  state: 'on',
  unreadable: false,
  alarms: [],
  platforms: [platform()],
  figuresDay: '2026-06-16',
  inDoubtSince: null,
  pausedOther: 0,
  budgetMinor: 100_000,
  shareMinor: 0,
  spentMinor: 40_000,
  unlistedMinor: 0,
  managedRunning: 0,
  fundsLeftMinor: null,
  proposed: 0,
  staffTasks: 0,
  mixedCurrency: false,
  ...over,
});

const TODAY = '2026-06-17';
const YESTERDAY = '2026-06-16';
const DAY_BEFORE = '2026-06-15';

/** Moments near the 80 % of a month; each with figures of the day before, so that only the budget speaks. */
const FEB_23_LAST_SECOND = {
  now: '2027-02-23T23:59:59.000Z',
  figuresDay: '2027-02-22',
  platforms: [platform({ readAt: '2027-02-23T23:59:57.000Z' })],
};
const FEB_24_START = {
  now: '2027-02-24T00:00:00.000Z',
  figuresDay: '2027-02-23',
  platforms: [platform({ readAt: '2027-02-23T23:59:58.000Z' })],
};
const JUL_25_LAST_SECOND = {
  now: '2026-07-25T23:59:59.000Z',
  figuresDay: '2026-07-24',
  platforms: [platform({ readAt: '2026-07-25T23:59:57.000Z' })],
};
const JUL_26_START = {
  now: '2026-07-26T00:00:00.000Z',
  figuresDay: '2026-07-25',
  platforms: [platform({ readAt: '2026-07-25T23:59:58.000Z' })],
};
const JUN_24_LAST_SECOND = {
  now: '2026-06-24T23:59:59.000Z',
  figuresDay: '2026-06-23',
  platforms: [platform({ readAt: '2026-06-24T23:59:57.000Z' })],
};
const JUN_25_START = {
  now: '2026-06-25T00:00:00.000Z',
  figuresDay: '2026-06-24',
  platforms: [platform({ readAt: '2026-06-24T23:59:58.000Z' })],
};

const HEALTHY_AND_NULL: HealthCase[] = [
  // No row of the table holds, and advertising is on: fine, not null.
  { name: 'on, campaigns run, nothing wrong', facts: facts(), health: 'ok', reasons: [] },
  // Only `off` and null can give null; a tenant that is starting is judged, with nothing to say.
  {
    name: 'starting, nothing runs yet',
    facts: facts({ state: 'starting', platforms: [platform(QUIET)], figuresDay: null }),
    health: 'ok',
    reasons: [],
  },
  // The same for `stopping`: it is neither off nor unread.
  {
    name: 'stopping, nothing runs any more',
    facts: facts({ state: 'stopping', platforms: [platform(QUIET)], figuresDay: null }),
    health: 'ok',
    reasons: [],
  },
  // No advertising and nothing running: no health at all.
  {
    name: 'off, no platform',
    facts: facts({
      state: 'off',
      platforms: [],
      figuresDay: null,
      budgetMinor: null,
      shareMinor: null,
      spentMinor: null,
      unlistedMinor: null,
    }),
    health: null,
    reasons: [],
  },
  // Never read, and platform tables name nothing that runs: as off.
  {
    name: 'never read, no platform',
    facts: facts({
      state: null,
      platforms: [],
      figuresDay: null,
      budgetMinor: null,
      shareMinor: null,
      spentMinor: null,
      unlistedMinor: null,
    }),
    health: null,
    reasons: [],
  },
  // Off and nothing runs is asked before any row of the table, so what is left over from the days
  // before (alarms, a seal, a breaker, a paused account, a proposal, a task, the money) says nothing.
  {
    name: 'off, nothing runs, with leftovers that would each give a reason',
    facts: facts({
      state: 'off',
      alarms: [
        { code: 'over_limit', day: TODAY },
        { code: 'policy', day: TODAY },
      ],
      platforms: [platform({ ...QUIET, sealed: true, breakerOpen: true })],
      figuresDay: null,
      pausedOther: 1,
      spentMinor: 95_000,
      unlistedMinor: 5_000,
      proposed: 1,
      staffTasks: 1,
      mixedCurrency: true,
    }),
    health: null,
    reasons: [],
  },
  // The same for a tenant that was never read.
  {
    name: 'never read, nothing runs, with an alarm of today and a sealed platform',
    facts: facts({
      state: null,
      alarms: [{ code: 'wrong_account', day: TODAY }],
      platforms: [platform({ ...QUIET, sealed: true, readAt: null })],
      figuresDay: null,
    }),
    health: null,
    reasons: [],
  },
  // Off, but campaigns run: it is judged. That something runs while off has its own alarm
  // (`feature_off_running`); without that alarm no row of the table holds.
  { name: 'off, campaigns still run', facts: facts({ state: 'off' }), health: 'ok', reasons: [] },
  // Off with one change in flight is something running too, so the leftover task counts.
  {
    name: 'off, no campaign but a change in flight, and a staff task',
    facts: facts({
      state: 'off',
      platforms: [platform({ campaigns: 0, inFlight: 1 })],
      figuresDay: null,
      staffTasks: 1,
    }),
    health: 'watch',
    reasons: ['waits_for_staff'],
  },
  // The first platform is quiet, the second is not: "nothing running" is asked over all of them.
  {
    name: 'off, only the second platform runs, with the alarm for it',
    facts: facts({
      state: 'off',
      alarms: [{ code: 'feature_off_running', day: TODAY }],
      platforms: [platform(QUIET), platform({ platform: 'meta', campaigns: 1 })],
    }),
    health: 'bad',
    reasons: ['feature_off_running'],
  },
  // A null state with campaigns is judged like any other.
  {
    name: 'state never read, campaigns run, an account is paused',
    facts: facts({ state: null, pausedOther: 1 }),
    health: 'watch',
    reasons: ['account_paused'],
  },
];

const ALARMS: HealthCase[] = [
  // Each alarm alone on the last day that counts, yesterday; the first five are bad.
  {
    name: 'over_limit yesterday',
    facts: facts({ alarms: [{ code: 'over_limit', day: YESTERDAY }] }),
    health: 'bad',
    reasons: ['over_limit'],
  },
  // Yesterday counts; bad by the table.
  {
    name: 'pause_failed yesterday',
    facts: facts({ alarms: [{ code: 'pause_failed', day: YESTERDAY }] }),
    health: 'bad',
    reasons: ['pause_failed'],
  },
  // Yesterday counts; bad by the table.
  {
    name: 'wrong_account yesterday',
    facts: facts({ alarms: [{ code: 'wrong_account', day: YESTERDAY }] }),
    health: 'bad',
    reasons: ['wrong_account'],
  },
  // Yesterday counts; bad by the table.
  {
    name: 'created_twice yesterday',
    facts: facts({ alarms: [{ code: 'created_twice', day: YESTERDAY }] }),
    health: 'bad',
    reasons: ['created_twice'],
  },
  // Yesterday counts; the alarm is judged as it stands, whatever `state` says now.
  {
    name: 'feature_off_running yesterday',
    facts: facts({ alarms: [{ code: 'feature_off_running', day: YESTERDAY }] }),
    health: 'bad',
    reasons: ['feature_off_running'],
  },
  // The seven alarms to watch, each alone, yesterday.
  {
    name: 'policy yesterday',
    facts: facts({ alarms: [{ code: 'policy', day: YESTERDAY }] }),
    health: 'watch',
    reasons: ['policy'],
  },
  // Yesterday counts; watch by the table.
  {
    name: 'lost_access yesterday',
    facts: facts({ alarms: [{ code: 'lost_access', day: YESTERDAY }] }),
    health: 'watch',
    reasons: ['lost_access'],
  },
  // Yesterday counts; watch by the table.
  {
    name: 'gave_up yesterday',
    facts: facts({ alarms: [{ code: 'gave_up', day: YESTERDAY }] }),
    health: 'watch',
    reasons: ['gave_up'],
  },
  // Yesterday counts; watch by the table.
  {
    name: 'billing yesterday',
    facts: facts({ alarms: [{ code: 'billing', day: YESTERDAY }] }),
    health: 'watch',
    reasons: ['billing'],
  },
  // Yesterday counts; watch by the table.
  {
    name: 'our_mistake yesterday',
    facts: facts({ alarms: [{ code: 'our_mistake', day: YESTERDAY }] }),
    health: 'watch',
    reasons: ['our_mistake'],
  },
  // Yesterday counts; watch by the table.
  {
    name: 'changed_outside yesterday',
    facts: facts({ alarms: [{ code: 'changed_outside', day: YESTERDAY }] }),
    health: 'watch',
    reasons: ['changed_outside'],
  },
  // Yesterday counts; watch by the table.
  {
    name: 'cap_failed yesterday',
    facts: facts({ alarms: [{ code: 'cap_failed', day: YESTERDAY }] }),
    health: 'watch',
    reasons: ['cap_failed'],
  },
  // An alarm of today, bad.
  {
    name: 'over_limit today',
    facts: facts({ alarms: [{ code: 'over_limit', day: TODAY }] }),
    health: 'bad',
    reasons: ['over_limit'],
  },
  // An alarm of today, watch.
  {
    name: 'cap_failed today',
    facts: facts({ alarms: [{ code: 'cap_failed', day: TODAY }] }),
    health: 'watch',
    reasons: ['cap_failed'],
  },
  // The day before yesterday is just past the limit, for every one of the twelve; none counts.
  {
    name: 'all twelve alarms, the day before yesterday',
    facts: facts({
      alarms: [
        { code: 'over_limit', day: DAY_BEFORE },
        { code: 'pause_failed', day: DAY_BEFORE },
        { code: 'wrong_account', day: DAY_BEFORE },
        { code: 'created_twice', day: DAY_BEFORE },
        { code: 'feature_off_running', day: DAY_BEFORE },
        { code: 'policy', day: DAY_BEFORE },
        { code: 'lost_access', day: DAY_BEFORE },
        { code: 'gave_up', day: DAY_BEFORE },
        { code: 'billing', day: DAY_BEFORE },
        { code: 'our_mistake', day: DAY_BEFORE },
        { code: 'changed_outside', day: DAY_BEFORE },
        { code: 'cap_failed', day: DAY_BEFORE },
      ],
    }),
    health: 'ok',
    reasons: [],
  },
  // The same alarm on three days is one reason; the old one neither adds nor takes away.
  {
    name: 'policy today, yesterday and the day before',
    facts: facts({
      alarms: [
        { code: 'policy', day: DAY_BEFORE },
        { code: 'policy', day: YESTERDAY },
        { code: 'policy', day: TODAY },
      ],
    }),
    health: 'watch',
    reasons: ['policy'],
  },
  // These alarms of TADS stand in no row of the table. `breaker` is there as the open breaker of a
  // platform, not as an alarm, and here no breaker is open.
  {
    name: 'alarms of today that are no reason: breaker, ceiling, exposure, too_large, place_unclear',
    facts: facts({
      alarms: [
        { code: 'breaker', day: TODAY },
        { code: 'ceiling', day: TODAY },
        { code: 'exposure', day: TODAY },
        { code: 'too_large', day: TODAY },
        { code: 'place_unclear', day: TODAY },
      ],
    }),
    health: 'ok',
    reasons: [],
  },
  // In the last second of 17 June, 16 June is still yesterday, though nearly 48 hours old.
  {
    name: 'billing yesterday, seen in the last second of the day',
    facts: facts({
      now: '2026-06-17T23:59:59.000Z',
      alarms: [{ code: 'billing', day: YESTERDAY }],
      platforms: [platform({ readAt: '2026-06-17T23:59:57.000Z' })],
    }),
    health: 'watch',
    reasons: ['billing'],
  },
  // One second later it is 18 June in UTC, and 16 June is the day before yesterday.
  {
    name: 'billing, one second later: the day before yesterday',
    facts: facts({
      now: '2026-06-18T00:00:00.000Z',
      alarms: [{ code: 'billing', day: '2026-06-16' }],
      platforms: [platform({ readAt: '2026-06-17T23:59:58.000Z' })],
      figuresDay: '2026-06-17',
    }),
    health: 'ok',
    reasons: [],
  },
  // On 1 January yesterday lies in the old year: 31 December counts, 30 December does not.
  {
    name: 'over the end of the year: billing on 31 December, policy on 30 December',
    facts: facts({
      now: '2027-01-01T08:00:00.000Z',
      alarms: [
        { code: 'policy', day: '2026-12-30' },
        { code: 'billing', day: '2026-12-31' },
      ],
      platforms: [platform({ readAt: '2027-01-01T07:59:58.000Z' })],
      figuresDay: '2026-12-31',
      spentMinor: 0,
    }),
    health: 'watch',
    reasons: ['billing'],
  },
];

const RUNS_THOUGH_STOPPED: HealthCase[] = [
  // 07:00:00 to 10:00:00 is exactly 180 minutes, and "more than" is strict: the stop has its time.
  {
    name: 'read exactly 180 minutes after the stop, campaigns run',
    facts: facts({
      now: '2026-06-17T10:00:05.000Z',
      platforms: [
        platform({ stoppedAt: '2026-06-17T07:00:00.000Z', readAt: '2026-06-17T10:00:00.000Z' }),
      ],
    }),
    health: 'ok',
    reasons: [],
  },
  // One second more is more than 180 minutes, and campaigns were read as running.
  {
    name: 'read 180 minutes and one second after the stop, campaigns run',
    facts: facts({
      now: '2026-06-17T10:00:05.000Z',
      platforms: [
        platform({ stoppedAt: '2026-06-17T07:00:00.000Z', readAt: '2026-06-17T10:00:01.000Z' }),
      ],
    }),
    health: 'bad',
    reasons: ['runs_though_stopped'],
  },
  // No campaign, but a change in flight can still make one run: either of the two is enough.
  {
    name: 'read 180 minutes and one second after the stop, only a change in flight',
    facts: facts({
      now: '2026-06-17T10:00:05.000Z',
      platforms: [
        platform({
          stoppedAt: '2026-06-17T07:00:00.000Z',
          readAt: '2026-06-17T10:00:01.000Z',
          campaigns: 0,
          inFlight: 1,
        }),
      ],
      figuresDay: null,
    }),
    health: 'bad',
    reasons: ['runs_though_stopped'],
  },
  // Stopped for three days and everything is quiet: that is what a stop is for.
  {
    name: 'stopped for days, nothing runs',
    facts: facts({
      platforms: [platform({ ...QUIET, stoppedAt: '2026-06-14T10:00:00.000Z' })],
      figuresDay: null,
    }),
    health: 'ok',
    reasons: [],
  },
  // The stop is a day old, but the numbers were read 30 minutes after it. What counts is the time
  // of the reading, not `now`: nobody has seen a campaign run after the 180 minutes.
  {
    name: 'stopped a day ago, last read 30 minutes after the stop',
    facts: facts({
      platforms: [
        platform({ stoppedAt: '2026-06-16T10:00:00.000Z', readAt: '2026-06-16T10:30:00.000Z' }),
      ],
    }),
    health: 'ok',
    reasons: [],
  },
  // Google is stopped and quiet, Meta runs and is not stopped: each platform is judged by itself.
  {
    name: 'the stopped platform is quiet, another one runs',
    facts: facts({
      platforms: [
        platform({ ...QUIET, stoppedAt: '2026-06-16T10:00:00.000Z' }),
        platform({ platform: 'meta' }),
      ],
    }),
    health: 'ok',
    reasons: [],
  },
  // Google may run; Meta was stopped a day ago and was read running now. One such platform is enough.
  {
    name: 'the second platform is stopped and still runs',
    facts: facts({
      platforms: [
        platform(),
        platform({ platform: 'meta', stoppedAt: '2026-06-16T10:00:00.000Z', campaigns: 1 }),
      ],
    }),
    health: 'bad',
    reasons: ['runs_though_stopped'],
  },
  // Advertising was switched off and stopped yesterday, yet a campaign was read now: judged, bad.
  {
    name: 'off, and a campaign was read a day after the stop',
    facts: facts({
      state: 'off',
      platforms: [platform({ stoppedAt: '2026-06-16T10:00:00.000Z', campaigns: 1 })],
    }),
    health: 'bad',
    reasons: ['runs_though_stopped'],
  },
];

const FIGURES_MISSING: HealthCase[] = [
  // 15 June is exactly 2 days back; "more than 2 days" is strict.
  {
    name: 'figures reach the day 2 days back',
    facts: facts({ figuresDay: '2026-06-15' }),
    health: 'ok',
    reasons: [],
  },
  // 14 June is 3 days back.
  {
    name: 'figures reach the day 3 days back',
    facts: facts({ figuresDay: '2026-06-14' }),
    health: 'bad',
    reasons: ['figures_missing'],
  },
  // Days are counted, not hours: in the last second of today, 15 June is still 2 days back.
  {
    name: 'figures reach 2 days back, in the last second of the day',
    facts: facts({
      now: '2026-06-17T23:59:59.000Z',
      figuresDay: '2026-06-15',
      platforms: [platform({ readAt: '2026-06-17T23:59:57.000Z' })],
    }),
    health: 'ok',
    reasons: [],
  },
  // No figure yet; the first campaign ran on 16 June, so the account counts with 15 June: 2 days back.
  {
    name: 'an account without any figure, its first campaign ran since yesterday',
    facts: facts({ figuresDay: '2026-06-15', spentMinor: 0 }),
    health: 'ok',
    reasons: [],
  },
  // No figure yet; the first campaign ran on 12 June (5 days ago), so it counts with 11 June: 6 back.
  {
    name: 'an account without any figure, its first campaign ran since 5 days',
    facts: facts({ figuresDay: '2026-06-11', spentMinor: 0 }),
    health: 'bad',
    reasons: ['figures_missing'],
  },
  // From 1 March 2027 two days back is 27 February (28 days): at the limit.
  {
    name: 'on 1 March, figures reach 27 February',
    facts: facts({
      now: '2027-03-01T10:00:00.000Z',
      figuresDay: '2027-02-27',
      platforms: [platform({ readAt: '2027-03-01T09:59:58.000Z' })],
      spentMinor: 0,
    }),
    health: 'ok',
    reasons: [],
  },
  // 26 February is three days back from 1 March 2027.
  {
    name: 'on 1 March, figures reach 26 February',
    facts: facts({
      now: '2027-03-01T10:00:00.000Z',
      figuresDay: '2027-02-26',
      platforms: [platform({ readAt: '2027-03-01T09:59:58.000Z' })],
      spentMinor: 0,
    }),
    health: 'bad',
    reasons: ['figures_missing'],
  },
  // 2028 is a leap year: from 1 March two days back is 28 February, so 27 February is three back.
  {
    name: 'on 1 March of a leap year, figures reach 27 February',
    facts: facts({
      now: '2028-03-01T10:00:00.000Z',
      figuresDay: '2028-02-27',
      platforms: [platform({ readAt: '2028-03-01T09:59:58.000Z' })],
      spentMinor: 0,
    }),
    health: 'bad',
    reasons: ['figures_missing'],
  },
];

const IN_DOUBT: HealthCase[] = [
  // 09:00:00 to 10:00:00 is exactly 60 minutes; "more than" is strict.
  {
    name: 'a change in doubt for exactly 60 minutes',
    facts: facts({
      platforms: [platform({ inFlight: 1 })],
      inDoubtSince: '2026-06-17T09:00:00.000Z',
    }),
    health: 'ok',
    reasons: [],
  },
  // One second more.
  {
    name: 'a change in doubt for 60 minutes and one second',
    facts: facts({
      platforms: [platform({ inFlight: 1 })],
      inDoubtSince: '2026-06-17T08:59:59.000Z',
    }),
    health: 'bad',
    reasons: ['in_doubt'],
  },
];

const PLATFORM_AND_ACCOUNT: HealthCase[] = [
  // A platform of the tenant is sealed; nothing else.
  {
    name: 'its platform is sealed',
    facts: facts({ platforms: [platform({ sealed: true })] }),
    health: 'watch',
    reasons: ['sealed'],
  },
  // A platform of the tenant has an open breaker; nothing else.
  {
    name: 'the breaker of its platform is open',
    facts: facts({ platforms: [platform({ breakerOpen: true })] }),
    health: 'watch',
    reasons: ['breaker'],
  },
  // One platform is enough, also the second, also when nothing runs there; two seals are one reason.
  {
    name: 'two of three platforms are sealed, one of them has an open breaker',
    facts: facts({
      platforms: [
        platform(),
        platform({ ...QUIET, platform: 'meta', sealed: true }),
        platform({ ...QUIET, platform: 'tiktok', sealed: true, breakerOpen: true }),
      ],
    }),
    health: 'watch',
    reasons: ['sealed', 'breaker'],
  },
  // One account paused for a cause that is no stop.
  {
    name: 'an account is paused for another cause',
    facts: facts({ pausedOther: 1 }),
    health: 'watch',
    reasons: ['account_paused'],
  },
];

const NEAR_BUDGET: HealthCase[] = [
  // 90,000 of 100,000 is exactly 90 %, and "at least" takes the limit in; 16 of 30 days are over.
  {
    name: 'spent exactly 90 % of the budget',
    facts: facts({ spentMinor: 90_000 }),
    health: 'watch',
    reasons: ['near_budget'],
  },
  // One minor unit less is under 90 %.
  {
    name: 'spent one minor unit less than 90 % of the budget',
    facts: facts({ spentMinor: 89_999 }),
    health: 'ok',
    reasons: [],
  },
  // 90 % of 33,333 is 29,999.7: 29,999 is under it. The limit itself is not rounded down.
  {
    name: 'spent 29,999 of 33,333: under 90 % by a part of a minor unit',
    facts: facts({ budgetMinor: 33_333, spentMinor: 29_999 }),
    health: 'ok',
    reasons: [],
  },
  // 90 % of 33,337 is 30,003.3: 30,003 is under it. Nor is the limit rounded to the nearest unit.
  {
    name: 'spent 30,003 of 33,337: under 90 % by a smaller part of a minor unit',
    facts: facts({ budgetMinor: 33_337, spentMinor: 30_003 }),
    health: 'ok',
    reasons: [],
  },
  // More than the whole budget is at least 90 % of it too.
  {
    name: 'spent more than the budget',
    facts: facts({ spentMinor: 100_001 }),
    health: 'watch',
    reasons: ['near_budget'],
  },
  // Lead finding took 20,000: advertising may spend 80,000, and 90 % of that is 72,000.
  {
    name: 'spent exactly 90 % of the budget less the share',
    facts: facts({ shareMinor: 20_000, spentMinor: 72_000 }),
    health: 'watch',
    reasons: ['near_budget'],
  },
  // 71,999 is just under 90 % of 80,000.
  {
    name: 'spent one minor unit less than 90 % of the budget less the share',
    facts: facts({ shareMinor: 20_000, spentMinor: 71_999 }),
    health: 'ok',
    reasons: [],
  },
  // The share took all: 90 % of nothing is 0, and 1 was spent.
  {
    name: 'the share is the whole budget and one minor unit is spent',
    facts: facts({ shareMinor: 100_000, spentMinor: 1 }),
    health: 'watch',
    reasons: ['near_budget'],
  },
  // The same with nothing spent: 0 is at least 90 % of 0, but the reason needs `spentMinor > 0`.
  {
    name: 'the share is the whole budget and nothing is spent',
    facts: facts({ shareMinor: 100_000, spentMinor: 0 }),
    health: 'ok',
    reasons: [],
  },
  // On 23 February 22 of 28 days have ended, 78.6 %, until the last second of the day.
  {
    name: 'a month of 28 days, 22 days over, 90 % spent',
    facts: facts({ ...FEB_23_LAST_SECOND, spentMinor: 90_000 }),
    health: 'watch',
    reasons: ['near_budget'],
  },
  // On 24 February 23 of 28 days have ended, 82.1 %: that late in the month 90 % is as planned.
  {
    name: 'a month of 28 days, 23 days over, 90 % spent',
    facts: facts({ ...FEB_24_START, spentMinor: 90_000 }),
    health: 'ok',
    reasons: [],
  },
  // 2028 is a leap year: on 24 February 23 of 29 days have ended, 79.3 %, still less than 80 %.
  {
    name: 'a February of 29 days, 23 days over, 90 % spent',
    facts: facts({
      now: '2028-02-24T10:00:00.000Z',
      figuresDay: '2028-02-23',
      platforms: [platform({ readAt: '2028-02-24T09:59:58.000Z' })],
      spentMinor: 90_000,
    }),
    health: 'watch',
    reasons: ['near_budget'],
  },
  // On 25 July 24 of 31 days have ended, 77.4 %.
  {
    name: 'a month of 31 days, 24 days over, 90 % spent',
    facts: facts({ ...JUL_25_LAST_SECOND, spentMinor: 90_000 }),
    health: 'watch',
    reasons: ['near_budget'],
  },
  // On 26 July 25 of 31 days have ended, 80.6 %.
  {
    name: 'a month of 31 days, 25 days over, 90 % spent',
    facts: facts({ ...JUL_26_START, spentMinor: 90_000 }),
    health: 'ok',
    reasons: [],
  },
  // On 24 June 23 of 30 days have ended, 76.7 %.
  {
    name: 'a month of 30 days, 23 days over, 90 % spent',
    facts: facts({ ...JUN_24_LAST_SECOND, spentMinor: 90_000 }),
    health: 'watch',
    reasons: ['near_budget'],
  },
  // On 25 June 24 of 30 days have ended: exactly 80 %, which only a month of 30 days reaches, and
  // "less than 80 %" is strict.
  {
    name: 'a month of 30 days, 24 days over: exactly 80 %, 90 % spent',
    facts: facts({ ...JUN_25_START, spentMinor: 90_000 }),
    health: 'ok',
    reasons: [],
  },
];

const FUNDS_AND_UNLISTED: HealthCase[] = [
  // 10,000 of 100,000 is exactly 10 %; "under" is strict.
  {
    name: 'managed campaigns run, the funds are exactly 10 % of the budget',
    facts: facts({ managedRunning: 2, fundsLeftMinor: 10_000 }),
    health: 'ok',
    reasons: [],
  },
  // One minor unit less is under 10 %.
  {
    name: 'managed campaigns run, the funds are one minor unit under 10 % of the budget',
    facts: facts({ managedRunning: 2, fundsLeftMinor: 9_999 }),
    health: 'watch',
    reasons: ['funds_low'],
  },
  // 10 % of 33,333 is 3,333.3: 3,333 is under it. The limit is not rounded to a whole minor unit.
  {
    name: 'managed campaigns run, the funds are 3,333 of a budget of 33,333',
    facts: facts({
      budgetMinor: 33_333,
      spentMinor: 10_000,
      managedRunning: 2,
      fundsLeftMinor: 3_333,
    }),
    health: 'watch',
    reasons: ['funds_low'],
  },
  // 0 is a known amount, not "not known".
  {
    name: 'managed campaigns run, no funds are left',
    facts: facts({ managedRunning: 1, fundsLeftMinor: 0 }),
    health: 'watch',
    reasons: ['funds_low'],
  },
  // The funds pay for managed campaigns only, and none runs.
  {
    name: 'no managed campaign runs, no funds are left',
    facts: facts({ managedRunning: 0, fundsLeftMinor: 0 }),
    health: 'ok',
    reasons: [],
  },
  // 10 % is of the whole budget, 10,000, and not of the 50,000 the share leaves: 9,000 is under it.
  {
    name: 'the funds are measured by the whole budget, not by the budget less the share',
    facts: facts({ shareMinor: 50_000, spentMinor: 0, managedRunning: 1, fundsLeftMinor: 9_000 }),
    health: 'watch',
    reasons: ['funds_low'],
  },
  // 400 of 40,000 is exactly 1 %; "over" is strict.
  {
    name: 'exactly 1 % of what was spent is in no list',
    facts: facts({ unlistedMinor: 400 }),
    health: 'ok',
    reasons: [],
  },
  // One minor unit more is over 1 %.
  {
    name: 'one minor unit over 1 % of what was spent is in no list',
    facts: facts({ unlistedMinor: 401 }),
    health: 'watch',
    reasons: ['spend_unlisted'],
  },
  // 1 % of 40,050 is 400.5: 401 is over it. This limit is not rounded either.
  {
    name: '401 of 40,050 spent is in no list',
    facts: facts({ spentMinor: 40_050, unlistedMinor: 401 }),
    health: 'watch',
    reasons: ['spend_unlisted'],
  },
  // 1 % of 0 is 0, and 1 is over it. Only `near_budget` asks for something spent.
  {
    name: 'nothing spent in the report, one minor unit in no list',
    facts: facts({ spentMinor: 0, unlistedMinor: 1 }),
    health: 'watch',
    reasons: ['spend_unlisted'],
  },
];

const WAITS_AND_CURRENCY: HealthCase[] = [
  // A proposal waits for staff.
  {
    name: 'a proposal waits',
    facts: facts({ proposed: 1 }),
    health: 'watch',
    reasons: ['waits_for_staff'],
  },
  // So does a task that people must end.
  {
    name: 'a staff task waits',
    facts: facts({ staffTasks: 1 }),
    health: 'watch',
    reasons: ['waits_for_staff'],
  },
  // Two causes of the same reason give it once.
  {
    name: 'proposals and staff tasks wait',
    facts: facts({ proposed: 2, staffTasks: 3 }),
    health: 'watch',
    reasons: ['waits_for_staff'],
  },
  // Spending in another currency was left out of `spentMinor` (Q41.1906).
  {
    name: 'figures in another currency',
    facts: facts({ mixedCurrency: true }),
    health: 'watch',
    reasons: ['mixed_currency'],
  },
];

const UNKNOWN_AMOUNTS: HealthCase[] = [
  // Without a budget there is no 90 % and no 10 %; without any funds left that is still not judged.
  {
    name: 'the budget is not known: neither near_budget nor funds_low',
    facts: facts({ budgetMinor: null, spentMinor: 90_000, managedRunning: 1, fundsLeftMinor: 0 }),
    health: 'ok',
    reasons: [],
  },
  // What is not listed is measured by what was spent, so an unknown budget does not hide it.
  {
    name: 'the budget is not known, 5 % of what was spent is in no list',
    facts: facts({ budgetMinor: null, unlistedMinor: 2_000 }),
    health: 'watch',
    reasons: ['spend_unlisted'],
  },
  // An unknown share counts as 0: 90,000 is 90 % of the whole budget.
  {
    name: 'the share is not known, 90 % of the whole budget is spent',
    facts: facts({ shareMinor: null, spentMinor: 90_000 }),
    health: 'watch',
    reasons: ['near_budget'],
  },
  // With 0 as the share the limit is 90,000, and 89,999 is under it.
  {
    name: 'the share is not known, one minor unit less than 90 % is spent',
    facts: facts({ shareMinor: null, spentMinor: 89_999 }),
    health: 'ok',
    reasons: [],
  },
  // What was spent is not known: not 0, so the 5,000 in no list are not "over 1 % of nothing".
  {
    name: 'what was spent is not known: neither near_budget nor spend_unlisted',
    facts: facts({ shareMinor: 100_000, spentMinor: null, unlistedMinor: 5_000 }),
    health: 'ok',
    reasons: [],
  },
  // The part in no list is not known: no reason from it.
  {
    name: 'the part in no list is not known',
    facts: facts({ unlistedMinor: null }),
    health: 'ok',
    reasons: [],
  },
  // The funds are not known: not 0, so they are not low.
  {
    name: 'managed campaigns run, the funds are not known',
    facts: facts({ managedRunning: 2, fundsLeftMinor: null }),
    health: 'ok',
    reasons: [],
  },
  // Nothing is known of the money; all else is fine.
  {
    name: 'no amount is known',
    facts: facts({
      budgetMinor: null,
      shareMinor: null,
      spentMinor: null,
      unlistedMinor: null,
      managedRunning: 1,
      fundsLeftMinor: null,
    }),
    health: 'ok',
    reasons: [],
  },
];

const SEVERAL: HealthCase[] = [
  // Two alarms, handed in against the order of the table; the reasons follow the table, not them.
  {
    name: 'cap_failed today and wrong_account yesterday',
    facts: facts({
      alarms: [
        { code: 'cap_failed', day: TODAY },
        { code: 'wrong_account', day: YESTERDAY },
      ],
    }),
    health: 'bad',
    reasons: ['wrong_account', 'cap_failed'],
  },
  // Four to watch and one bad: the one bad decides, however many there are to watch.
  {
    name: 'four reasons to watch and a change in doubt',
    facts: facts({
      platforms: [platform({ breakerOpen: true, inFlight: 1 })],
      inDoubtSince: '2026-06-17T08:00:00.000Z',
      pausedOther: 2,
      proposed: 1,
      mixedCurrency: true,
    }),
    health: 'bad',
    reasons: ['in_doubt', 'breaker', 'account_paused', 'waits_for_staff', 'mixed_currency'],
  },
  // The three about money together: 95,000 of 100,000, funds 500 under 10,000, 1,000 over 950.
  {
    name: 'near the budget, low funds and unlisted spending',
    facts: facts({
      spentMinor: 95_000,
      unlistedMinor: 1_000,
      managedRunning: 3,
      fundsLeftMinor: 500,
    }),
    health: 'watch',
    reasons: ['near_budget', 'funds_low', 'spend_unlisted'],
  },
  // Every reason to watch of a tenant that was read, none bad: many of them never make it bad.
  // All seven alarms are of today, handed in against the order of the table.
  {
    name: 'every reason to watch at once',
    facts: facts({
      alarms: [
        { code: 'cap_failed', day: TODAY },
        { code: 'changed_outside', day: TODAY },
        { code: 'our_mistake', day: TODAY },
        { code: 'billing', day: TODAY },
        { code: 'gave_up', day: TODAY },
        { code: 'lost_access', day: TODAY },
        { code: 'policy', day: TODAY },
      ],
      platforms: [platform({ sealed: true, breakerOpen: true })],
      pausedOther: 1,
      spentMinor: 95_000,
      unlistedMinor: 1_000,
      managedRunning: 1,
      fundsLeftMinor: 0,
      proposed: 1,
      staffTasks: 1,
      mixedCurrency: true,
    }),
    health: 'watch',
    reasons: [
      'sealed',
      'breaker',
      'account_paused',
      'near_budget',
      'funds_low',
      'spend_unlisted',
      'policy',
      'lost_access',
      'gave_up',
      'billing',
      'our_mistake',
      'changed_outside',
      'cap_failed',
      'waits_for_staff',
      'mixed_currency',
    ],
  },
  // The whole table but `unreadable`, which excludes what rests on the tenant's own data.
  // Stopped a day ago and read now with campaigns; figures 3 days back; in doubt for 2 hours.
  {
    name: 'every reason of a tenant that was read at once',
    facts: facts({
      alarms: [
        { code: 'cap_failed', day: YESTERDAY },
        { code: 'changed_outside', day: YESTERDAY },
        { code: 'our_mistake', day: YESTERDAY },
        { code: 'billing', day: YESTERDAY },
        { code: 'gave_up', day: YESTERDAY },
        { code: 'lost_access', day: YESTERDAY },
        { code: 'policy', day: YESTERDAY },
        { code: 'feature_off_running', day: TODAY },
        { code: 'created_twice', day: TODAY },
        { code: 'wrong_account', day: TODAY },
        { code: 'pause_failed', day: TODAY },
        { code: 'over_limit', day: TODAY },
      ],
      platforms: [
        platform({
          stoppedAt: '2026-06-16T10:00:00.000Z',
          sealed: true,
          breakerOpen: true,
          inFlight: 1,
        }),
      ],
      figuresDay: '2026-06-14',
      inDoubtSince: '2026-06-17T08:00:00.000Z',
      pausedOther: 1,
      spentMinor: 95_000,
      unlistedMinor: 1_000,
      managedRunning: 1,
      fundsLeftMinor: 0,
      proposed: 1,
      staffTasks: 1,
      mixedCurrency: true,
    }),
    health: 'bad',
    reasons: [
      'over_limit',
      'pause_failed',
      'wrong_account',
      'created_twice',
      'feature_off_running',
      'runs_though_stopped',
      'figures_missing',
      'in_doubt',
      'sealed',
      'breaker',
      'account_paused',
      'near_budget',
      'funds_low',
      'spend_unlisted',
      'policy',
      'lost_access',
      'gave_up',
      'billing',
      'our_mistake',
      'changed_outside',
      'cap_failed',
      'waits_for_staff',
      'mixed_currency',
    ],
  },
];

const UNREADABLE: HealthCase[] = [
  // Nothing else is known against it: the failed reading alone is to be watched.
  {
    name: 'unreadable, nothing else',
    facts: facts({ unreadable: true }),
    health: 'watch',
    reasons: ['unreadable'],
  },
  // A tenant that never could be read has no state and nothing running, yet its health is not null:
  // `unreadable` is asked before "off and nothing running".
  {
    name: 'unreadable and never read before',
    facts: facts({
      state: null,
      unreadable: true,
      platforms: [platform({ ...QUIET, readAt: null })],
      figuresDay: null,
      budgetMinor: null,
      shareMinor: null,
      spentMinor: null,
      unlistedMinor: null,
    }),
    health: 'watch',
    reasons: ['unreadable'],
  },
  // The same when the last reading said off and nothing ran: what is true now is not known.
  {
    name: 'unreadable, off at the last reading',
    facts: facts({
      state: 'off',
      unreadable: true,
      platforms: [platform(QUIET)],
      figuresDay: null,
    }),
    health: 'watch',
    reasons: ['unreadable'],
  },
  // Alarms stand in a platform table and are judged: the bad one decides.
  {
    name: 'unreadable, with a bad alarm of yesterday',
    facts: facts({ unreadable: true, alarms: [{ code: 'pause_failed', day: YESTERDAY }] }),
    health: 'bad',
    reasons: ['pause_failed', 'unreadable'],
  },
  // An alarm just past its limit does not come back because the tenant cannot be read.
  {
    name: 'unreadable, with a bad alarm of the day before yesterday',
    facts: facts({ unreadable: true, alarms: [{ code: 'pause_failed', day: DAY_BEFORE }] }),
    health: 'watch',
    reasons: ['unreadable'],
  },
  // The seal stands in a platform table and is judged.
  {
    name: 'unreadable, its platform is sealed',
    facts: facts({ unreadable: true, platforms: [platform({ sealed: true })] }),
    health: 'watch',
    reasons: ['sealed', 'unreadable'],
  },
  // So do the breaker, a watch alarm and the open staff tasks.
  {
    name: 'unreadable, with an open breaker, a policy alarm and a staff task',
    facts: facts({
      unreadable: true,
      alarms: [{ code: 'policy', day: TODAY }],
      platforms: [platform({ breakerOpen: true })],
      staffTasks: 1,
    }),
    health: 'watch',
    reasons: ['breaker', 'policy', 'waits_for_staff', 'unreadable'],
  },
  // Proposals stand in the tenant's own table; `waits_for_staff` rests on staff tasks alone here.
  {
    name: 'unreadable, with a proposal of the last reading',
    facts: facts({ unreadable: true, proposed: 2 }),
    health: 'watch',
    reasons: ['unreadable'],
  },
  // The amounts are those of the last reading: each would give its reason, none is judged.
  {
    name: 'unreadable, with amounts that would each give a reason',
    facts: facts({
      unreadable: true,
      spentMinor: 95_000,
      unlistedMinor: 1_000,
      managedRunning: 1,
      fundsLeftMinor: 0,
    }),
    health: 'watch',
    reasons: ['unreadable'],
  },
  // Nor is anything else that rests on the tenant's own data, the three bad reasons included.
  {
    name: 'unreadable, with old facts for every reason that rests on the tenant',
    facts: facts({
      unreadable: true,
      platforms: [platform({ stoppedAt: '2026-06-16T10:00:00.000Z', inFlight: 1 })],
      figuresDay: '2026-06-11',
      inDoubtSince: '2026-06-17T08:00:00.000Z',
      pausedOther: 1,
      mixedCurrency: true,
    }),
    health: 'watch',
    reasons: ['unreadable'],
  },
];

export const HEALTH_CASES: readonly HealthCase[] = [
  ...HEALTHY_AND_NULL,
  ...ALARMS,
  ...RUNS_THOUGH_STOPPED,
  ...FIGURES_MISSING,
  ...IN_DOUBT,
  ...PLATFORM_AND_ACCOUNT,
  ...NEAR_BUDGET,
  ...FUNDS_AND_UNLISTED,
  ...WAITS_AND_CURRENCY,
  ...UNKNOWN_AMOUNTS,
  ...SEVERAL,
  ...UNREADABLE,
];
