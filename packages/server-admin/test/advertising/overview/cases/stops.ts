// Track TADO: how far a stop is, worked out by hand from Q41.1922 before `stopProgress` existed: the
// fifteen paths of KAD34 (12 is proven in `read-tenant.test.ts`), then each limit on both sides, the
// routes that close, tenants that are not active, and the sums. The line above each expected
// `Pausing` says why. No expected value is computed here.
//
// Times are seconds; the first stop is at 0 and every moment lies at or after every stop of its
// case, so each moment can be written as rows. `reallyActive` is the truth at the platform, which
// the answer cannot know: false beside "not read" is right, true beside `done` is the mistake.
import type { Pausing, StopCase, StopPair } from './types.ts';

type Check = NonNullable<StopPair['check']>;

/** A tenant with a live account at Google that nobody has read; `over` changes some. */
const pair = (over: Partial<StopPair> = {}): StopPair => ({
  tenant: 't1',
  active: true,
  switchedOff: false,
  platform: 'google',
  route: 'live',
  check: null,
  reallyActive: false,
  ...over,
});

/** What a reading at `readAt` stored: one open account, nothing of ours active or in flight. */
const seen = (readAt: number, structureAt: number | null, over: Partial<Check> = {}): Check => ({
  readAt,
  structureAt,
  openAccounts: 1,
  campaigns: 0,
  inFlight: 0,
  quietSince: null,
  keyOff: false,
  problem: null,
  ...over,
});

/** The same without an open account; quiet since `quietSince`. */
const shut = (readAt: number, structureAt: number | null, quietSince: number | null): Check =>
  seen(readAt, structureAt, { openAccounts: 0, quietSince });

/** A row that was claimed (`tried_at`) and never read: it shows no 0. */
const CLAIMED: Check = {
  readAt: null,
  structureAt: null,
  openAccounts: null,
  campaigns: null,
  inFlight: null,
  quietSince: null,
  keyOff: null,
  problem: null,
};

/** A number that is not named is 0; `done` is always said. */
const counts = (over: Partial<Pausing> & { done: boolean }): Pausing => ({
  toCheck: 0,
  confirmed: 0,
  running: 0,
  notRead: 0,
  campaigns: 0,
  keyOff: 0,
  closed: 0,
  ...over,
});

const GOOGLE = [{ platform: 'google', at: 0 }];
const ALL = [{ platform: 'all', at: 0 }];

const PATHS: StopCase[] = [
  {
    path: 1,
    name: 'path 1: the moment of the stop, and the way to done',
    stops: GOOGLE,
    moments: [
      {
        at: 0,
        pairs: [pair({ check: seen(-600, -3600, { campaigns: 3 }), reallyActive: true })],
        expect: [
          // The last pass read it before the stop, so nothing is known since; its 3 campaigns count.
          counts({ toCheck: 1, notRead: 1, campaigns: 3, done: false }),
        ],
      },
      {
        at: 200,
        pairs: [pair({ check: seen(150, -3600, { campaigns: 3 }), reallyActive: true })],
        expect: [
          // Read 150 s after the stop, an open account, 3 campaigns not paused yet: running. The
          // age of the structure plays no part in "running".
          counts({ toCheck: 1, running: 1, campaigns: 3, done: false }),
        ],
      },
      {
        at: 900,
        pairs: [pair({ check: seen(840, 800) })],
        expect: [
          // Reading and structure are later than 60 s after the stop and fresh, nothing is left.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
    ],
  },
  {
    path: 2,
    name: 'path 2: tenants nobody has read',
    stops: GOOGLE,
    moments: [
      {
        at: 300,
        pairs: [
          pair({ reallyActive: true }),
          pair({ tenant: 't2', check: CLAIMED, reallyActive: true }),
        ],
        expect: [
          // t1 has no row, t2 a row whose tick was killed after the claim: neither was read, and a
          // null is not a 0.
          counts({ toCheck: 2, notRead: 2, done: false }),
        ],
      },
      {
        at: 700,
        pairs: [
          pair({ check: seen(600, 550) }),
          pair({ tenant: 't2', check: CLAIMED, reallyActive: true }),
        ],
        expect: [
          // t1 is confirmed by now; t2 alone keeps the stop open.
          counts({ toCheck: 2, confirmed: 1, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: 3,
    name: 'path 3: a first campaign newer than the last pass',
    stops: GOOGLE,
    moments: [
      {
        at: 120,
        pairs: [
          pair({ check: seen(-1200, -1500), reallyActive: true }),
          pair({ tenant: 't2', reallyActive: true }),
        ],
        expect: [
          // t1's last reading saw no campaign, but it is 20 minutes older than the stop; t2 came
          // after it and has only its route. The routes of today count, not the old summary.
          counts({ toCheck: 2, notRead: 2, done: false }),
        ],
      },
      {
        at: 300,
        pairs: [
          pair({ check: seen(240, -1500, { campaigns: 1 }), reallyActive: true }),
          pair({ tenant: 't2', check: seen(250, 100, { campaigns: 1 }), reallyActive: true }),
        ],
        expect: [
          // Both read after the stop with one campaign each and an open account.
          counts({ toCheck: 2, running: 2, campaigns: 2, done: false }),
        ],
      },
    ],
  },
  {
    path: 4,
    name: 'path 4: an unreadable and a slow tenant',
    stops: GOOGLE,
    moments: [
      {
        at: 400,
        pairs: [
          pair({
            check: seen(-600, -900, { campaigns: 2, problem: 'unreadable' }),
            reallyActive: true,
          }),
          pair({ tenant: 't2', check: seen(300, 250) }),
          pair({
            tenant: 't3',
            check: { ...CLAIMED, problem: 'unreadable' },
            reallyActive: true,
          }),
        ],
        expect: [
          // t2 is confirmed. t1 could not be read and keeps its 2 campaigns of before the stop; t3
          // was never read at all.
          counts({ toCheck: 3, confirmed: 1, notRead: 2, campaigns: 2, done: false }),
        ],
      },
      {
        at: 2000,
        pairs: [
          pair({ check: seen(1900, 1800) }),
          pair({
            tenant: 't2',
            check: seen(300, 250, { problem: 'slow' }),
            reallyActive: true,
          }),
          pair({ tenant: 't3', check: seen(1900, 1800) }),
        ],
        expect: [
          // t1 and t3 are read and confirmed. t2's stored numbers would still confirm it, but the
          // last try was too slow: a problem takes the confirmation back.
          counts({ toCheck: 3, confirmed: 2, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: 5,
    name: 'path 5: a raise that is sending, one unknown, one half made',
    stops: GOOGLE,
    moments: [
      {
        at: 200,
        pairs: [
          pair({ check: seen(150, 140, { inFlight: 1 }), reallyActive: true }),
          pair({ tenant: 't2', check: seen(150, 140, { inFlight: 1 }), reallyActive: true }),
          pair({ tenant: 't3', check: seen(150, 140, { inFlight: 1 }), reallyActive: true }),
        ],
        expect: [
          // t1 `sending`, t2 `unknown`, t3 `waiting` and `partial`: no campaign is active in our
          // mirror, but each change may have switched one on. In flight alone is running.
          counts({ toCheck: 3, running: 3, done: false }),
        ],
      },
      {
        at: 900,
        pairs: [
          pair({ check: seen(800, 700) }),
          pair({ tenant: 't2', check: seen(800, 700, { inFlight: 1 }), reallyActive: true }),
          pair({ tenant: 't3', check: seen(800, 700) }),
        ],
        expect: [
          // Two are settled; the unknown one is still in doubt.
          counts({ toCheck: 3, confirmed: 2, running: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: 6,
    name: 'path 6: one tenant switched off, and the whole pass off',
    stops: GOOGLE,
    moments: [
      {
        at: 400,
        pairs: [
          pair({
            switchedOff: true,
            check: seen(-86_400, -90_000, { campaigns: 2 }),
            reallyActive: true,
          }),
          pair({ tenant: 't2', check: seen(300, 250) }),
        ],
        expect: [
          // The walk of a stop runs while the pass is off, so t2 is read and confirmed; t1 is
          // switched off by itself, nobody reads it, and its old 2 campaigns count.
          counts({ toCheck: 2, confirmed: 1, notRead: 1, campaigns: 2, done: false }),
        ],
      },
      {
        at: 4000,
        pairs: [
          pair({
            switchedOff: true,
            check: seen(-86_400, -90_000, { campaigns: 2 }),
            reallyActive: true,
          }),
          pair({ tenant: 't2', check: seen(3900, 3800) }),
        ],
        expect: [
          // An hour later nothing has changed: waiting does not make a switched-off tenant done.
          counts({ toCheck: 2, confirmed: 1, notRead: 1, campaigns: 2, done: false }),
        ],
      },
      {
        at: 4300,
        pairs: [
          pair({ check: seen(4200, -90_000, { campaigns: 2 }), reallyActive: true }),
          pair({ tenant: 't2', check: seen(3900, 3800) }),
        ],
        expect: [
          // t1 is switched on again and read: now its 2 campaigns are seen to run.
          counts({ toCheck: 2, confirmed: 1, running: 1, campaigns: 2, done: false }),
        ],
      },
    ],
  },
  {
    path: 7,
    name: 'path 7: normal watches fall due all the time and the stop stands still',
    stops: GOOGLE,
    moments: [
      {
        at: 3700,
        pairs: [
          pair({ check: seen(3600, 3000) }),
          pair({ tenant: 't2', check: seen(3600, -900, { campaigns: 2 }), reallyActive: true }),
        ],
        expect: [
          // After an hour t1 is confirmed; t2's pauses are not out, because its watch waits behind
          // others.
          counts({ toCheck: 2, confirmed: 1, running: 1, campaigns: 2, done: false }),
        ],
      },
      {
        at: 7200,
        pairs: [
          pair({ check: seen(7100, 6600) }),
          pair({ tenant: 't2', check: seen(7100, -900, { campaigns: 2 }), reallyActive: true }),
        ],
        expect: [
          // `confirmed` has not grown for almost an hour; the numbers say so and nothing rounds up.
          counts({ toCheck: 2, confirmed: 1, running: 1, campaigns: 2, done: false }),
        ],
      },
      {
        at: 10_900,
        pairs: [
          pair({ check: seen(10_800, 10_200) }),
          pair({ tenant: 't2', check: seen(10_800, -900, { campaigns: 2 }), reallyActive: true }),
        ],
        expect: [
          // More than 180 minutes: still the same, never done by the length of time.
          counts({ toCheck: 2, confirmed: 1, running: 1, campaigns: 2, done: false }),
        ],
      },
    ],
  },
  {
    path: 8,
    name: 'path 8: tenants without the key',
    stops: GOOGLE,
    moments: [
      {
        at: 300,
        pairs: [
          pair({ check: seen(200, -900, { campaigns: 2, keyOff: true }), reallyActive: true }),
          pair({ tenant: 't2', check: seen(200, -900, { keyOff: true }), reallyActive: true }),
        ],
        expect: [
          // No job runs for either. t1's 2 campaigns run on. t2's mirror says paused, but nobody
          // asks the platform any more, so it is not read. Nobody will pause them: keyOff 2.
          counts({ toCheck: 2, running: 1, notRead: 1, campaigns: 2, keyOff: 2, done: false }),
        ],
      },
      {
        at: 14_400,
        pairs: [
          pair({ check: seen(14_300, -900, { campaigns: 2, keyOff: true }), reallyActive: true }),
          pair({ tenant: 't2', check: seen(14_300, -900, { keyOff: true }), reallyActive: true }),
        ],
        expect: [
          // Four hours later our own database is read again and again, the platform never.
          counts({ toCheck: 2, running: 1, notRead: 1, campaigns: 2, keyOff: 2, done: false }),
        ],
      },
    ],
  },
  {
    path: 9,
    name: 'path 9: a campaign switched on at the platform after confirmed',
    stops: GOOGLE,
    moments: [
      {
        at: 400,
        pairs: [pair({ check: seen(300, 240) })],
        expect: [
          // Paused, and the platform said so at 240.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
      {
        at: 900,
        pairs: [pair({ check: seen(300, 240), reallyActive: true })],
        expect: [
          // At 600 a person switched it on at the platform. We cannot know before the next reading
          // of structure: the one path on which `done` stays true.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
      {
        at: 9180,
        pairs: [pair({ check: seen(5400, 240), reallyActive: true })],
        expect: [
          // 149 minutes after the structure that saw it paused (240 + 8,940), our mirror read 63
          // minutes ago: the last minute in which this may be so.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
      {
        at: 9240,
        pairs: [pair({ check: seen(5400, 240), reallyActive: true })],
        expect: [
          // 150 minutes (240 + 9,000): "less than 150" no longer holds, the confirmation is over.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
      {
        at: 9400,
        pairs: [pair({ check: seen(9350, 9300, { campaigns: 1 }), reallyActive: true })],
        expect: [
          // The structure was read again and shows the campaign.
          counts({ toCheck: 1, running: 1, campaigns: 1, done: false }),
        ],
      },
      {
        at: 9800,
        pairs: [pair({ check: seen(9700, 9650) })],
        expect: [
          // Paused once more, and the platform asked after that.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
    ],
  },
  {
    path: 10,
    name: 'path 10: active at the platform, paused in our mirror',
    stops: GOOGLE,
    moments: [
      {
        at: 200,
        pairs: [pair({ check: seen(150, -1200), reallyActive: true })],
        expect: [
          // Our database was read after the stop and shows nothing, but the platform was last asked
          // 20 minutes before it: the mirror alone confirms nobody.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
      {
        at: 400,
        pairs: [pair({ check: seen(350, 300, { campaigns: 1 }), reallyActive: true })],
        expect: [
          // The structure read after the stop finds the campaign.
          counts({ toCheck: 1, running: 1, campaigns: 1, done: false }),
        ],
      },
      {
        at: 700,
        pairs: [pair({ check: seen(650, 640) })],
        expect: [
          // Paused and read back.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
    ],
  },
  {
    path: 11,
    name: 'path 11: a claim that saw no stop commits after the reading',
    stops: GOOGLE,
    moments: [
      {
        at: 70,
        pairs: [pair({ check: seen(20, 15), reallyActive: true })],
        expect: [
          // Read at 20 with nothing in flight; the claim committed at 25 and its raise went out. A
          // reading within 60 s of the stop proves nothing.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
      {
        at: 200,
        pairs: [pair({ check: seen(120, 15, { inFlight: 1 }), reallyActive: true })],
        expect: [
          // The next reading sees the raise.
          counts({ toCheck: 1, running: 1, done: false }),
        ],
      },
      {
        at: 600,
        pairs: [pair({ check: seen(550, 500) })],
        expect: [
          // Answered by a pause, and the platform asked.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
    ],
  },
  {
    path: 13,
    name: 'path 13: all, one platform confirmed, a route of another released with campaigns running',
    stops: ALL,
    moments: [
      {
        at: 400,
        pairs: [
          pair({ check: seen(300, 250) }),
          pair({
            platform: 'meta',
            route: { releasedAt: 100 },
            check: seen(300, 90, { openAccounts: 0, campaigns: 2 }),
            reallyActive: true,
          }),
        ],
        expect: [
          // Google is confirmed. Meta's route was released after the stop, so it stays in the set;
          // no account is open, so nobody can pause the 2: not read, and that decides the tenant.
          counts({ toCheck: 1, notRead: 1, campaigns: 2, done: false }),
        ],
      },
      {
        at: 18_000,
        pairs: [
          pair({ check: seen(17_900, 17_800) }),
          pair({
            platform: 'meta',
            route: { releasedAt: 100 },
            check: seen(17_900, 90, { openAccounts: 0, campaigns: 2 }),
            reallyActive: true,
          }),
        ],
        expect: [
          // Five hours later: the same. Staff look at the platform by hand.
          counts({ toCheck: 1, notRead: 1, campaigns: 2, done: false }),
        ],
      },
    ],
  },
  {
    path: 14,
    name: 'path 14: a closed tenant with something running',
    stops: GOOGLE,
    moments: [
      {
        at: 300,
        pairs: [
          pair({
            active: false,
            check: seen(200, -3000, { campaigns: 1 }),
            reallyActive: true,
          }),
          pair({ tenant: 't2', check: seen(200, 150) }),
        ],
        expect: [
          // Every active tenant is confirmed, but a closed one still has a campaign: it stands under
          // `closed` alone, its campaign counts, and the stop is not done.
          counts({ toCheck: 1, confirmed: 1, campaigns: 1, closed: 1, done: false }),
        ],
      },
      {
        at: 4100,
        pairs: [
          pair({ active: false, check: seen(4000, -3000) }),
          pair({ tenant: 't2', check: seen(4000, 3900) }),
        ],
        expect: [
          // Nothing of the closed tenant runs any more. No job of it runs, so its old structure is
          // not held against it: confirmed, hence not under `closed`.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
    ],
  },
  {
    path: 15,
    name: 'path 15: confirmed, then the pass and that tenant switched off for 2 hours',
    stops: GOOGLE,
    moments: [
      {
        at: 400,
        pairs: [pair({ check: seen(300, 240) })],
        expect: [
          // Read, paused, the platform asked.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
      {
        at: 600,
        pairs: [pair({ switchedOff: true, check: seen(300, 240) })],
        expect: [
          // Switched off at 500. The row is 5 minutes old and would still confirm, but nobody will
          // read this tenant again: not read from the first second.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
      {
        at: 7700,
        pairs: [pair({ switchedOff: true, check: seen(300, 240), reallyActive: true })],
        expect: [
          // Two hours later; a person switched a campaign on in between. Never done.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
      {
        at: 7800,
        pairs: [pair({ check: seen(300, 240), reallyActive: true })],
        expect: [
          // On again and not read yet: the reading of 300 is 125 minutes old, more than 90.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
      {
        at: 8000,
        pairs: [pair({ check: seen(7950, 7900, { campaigns: 1 }), reallyActive: true })],
        expect: [
          // Read again, with its structure: the campaign shows.
          counts({ toCheck: 1, running: 1, campaigns: 1, done: false }),
        ],
      },
    ],
  },
];

const LIMITS: StopCase[] = [
  {
    path: null,
    name: 'read 60 seconds after the stop, nothing left',
    stops: GOOGLE,
    moments: [
      {
        at: 120,
        pairs: [pair({ check: seen(60, 61) })],
        expect: [
          // `read_at` must be later than 60 s after the stop; exactly 60 is not. The structure,
          // read a second later within the same reading, is good and does not help.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'read 61 seconds after the stop, nothing left',
    stops: GOOGLE,
    moments: [
      {
        at: 120,
        pairs: [pair({ check: seen(61, 61) })],
        expect: [
          // One second later both are past the 60 s.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'read 60 seconds after the stop, a campaign active',
    stops: GOOGLE,
    moments: [
      {
        at: 120,
        pairs: [pair({ check: seen(60, -900, { campaigns: 1 }), reallyActive: true })],
        expect: [
          // Running needs the same first point as confirmed: at 60 it is not read.
          counts({ toCheck: 1, notRead: 1, campaigns: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'read 61 seconds after the stop, a campaign active',
    stops: GOOGLE,
    moments: [
      {
        at: 120,
        pairs: [pair({ check: seen(61, -900, { campaigns: 1 }), reallyActive: true })],
        expect: [
          // At 61 it is read, and it runs.
          counts({ toCheck: 1, running: 1, campaigns: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'structure read 60 seconds after the stop',
    stops: GOOGLE,
    moments: [
      {
        at: 120,
        pairs: [pair({ check: seen(90, 60) })],
        expect: [
          // `structure_at` must be later than 60 s after the stop; exactly 60 is not.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'structure read 61 seconds after the stop',
    stops: GOOGLE,
    moments: [
      {
        at: 120,
        pairs: [pair({ check: seen(90, 61) })],
        expect: [
          // One second later it is.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'campaigns active in a fresh reading, but the last try failed or the tenant is switched off',
    stops: GOOGLE,
    moments: [
      {
        at: 300,
        pairs: [
          pair({
            check: seen(200, 150, { campaigns: 2, problem: 'unreadable' }),
            reallyActive: true,
          }),
          pair({
            tenant: 't2',
            switchedOff: true,
            check: seen(200, 150, { campaigns: 1 }),
            reallyActive: true,
          }),
        ],
        expect: [
          // Running needs points 1 and 4 as confirmed does. t1 has a problem (point 1), t2 is switched
          // off by itself (point 4): both not read, although their rows are 100 s old.
          counts({ toCheck: 2, notRead: 2, campaigns: 3, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'an open account whose structure was never read',
    stops: GOOGLE,
    moments: [
      {
        at: 300,
        pairs: [pair({ check: seen(200, null) })],
        expect: [
          // No structure is not an old one nor a good one: the platform was not asked.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'a reading 89 minutes old, nothing left',
    stops: GOOGLE,
    moments: [
      {
        at: 7200,
        pairs: [pair({ check: seen(1860, 1700) })],
        expect: [
          // 7,200 - 1,860 = 5,340 s, less than 90 minutes; the structure is 91 minutes old, for
          // which 150 are allowed.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'a reading exactly 90 minutes old',
    stops: GOOGLE,
    moments: [
      {
        at: 7200,
        pairs: [pair({ check: seen(1800, 1700) })],
        expect: [
          // 5,400 s is not less than 90 minutes.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'a reading 91 minutes old, nothing left',
    stops: GOOGLE,
    moments: [
      {
        at: 7200,
        pairs: [pair({ check: seen(1740, 1700) })],
        expect: [
          // 5,460 s: too old.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'a reading 89 minutes old, campaigns active',
    stops: GOOGLE,
    moments: [
      {
        at: 7200,
        pairs: [pair({ check: seen(1860, 1700, { campaigns: 2 }), reallyActive: true })],
        expect: [
          // Fresh enough to say that they run.
          counts({ toCheck: 1, running: 1, campaigns: 2, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'a reading 91 minutes old, campaigns active',
    stops: GOOGLE,
    moments: [
      {
        at: 7200,
        pairs: [pair({ check: seen(1740, 1700, { campaigns: 2 }), reallyActive: true })],
        expect: [
          // "Running" ages too; the 2 of the last reading still count as campaigns.
          counts({ toCheck: 1, notRead: 1, campaigns: 2, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'structure 149 minutes old',
    stops: GOOGLE,
    moments: [
      {
        at: 10_800,
        pairs: [pair({ check: seen(10_700, 1860) })],
        expect: [
          // 10,800 - 1,860 = 8,940 s, less than 150 minutes.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'structure exactly 150 minutes old',
    stops: GOOGLE,
    moments: [
      {
        at: 10_800,
        pairs: [pair({ check: seen(10_700, 1800) })],
        expect: [
          // 9,000 s is not less than 150 minutes.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'structure 151 minutes old',
    stops: GOOGLE,
    moments: [
      {
        at: 10_800,
        pairs: [pair({ check: seen(10_700, 1740) })],
        expect: [
          // 9,060 s: the answer of the platform has aged, however fresh our own reading is.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'the key switched off after the confirmation',
    stops: GOOGLE,
    moments: [
      {
        at: 400,
        pairs: [pair({ check: seen(300, 240) })],
        expect: [
          // Confirmed while the tenant had its key.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
      {
        at: 9180,
        pairs: [pair({ check: seen(9000, 240, { keyOff: true }) })],
        expect: [
          // The structure is 149 minutes old and still counts. `keyOff` counts only tenants that run
          // or are not read, so it is 0.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
      {
        at: 9300,
        pairs: [pair({ check: seen(9000, 240, { keyOff: true }) })],
        expect: [
          // 151 minutes: no job reads the structure without the key, so it stays not read, and
          // nobody will change that: keyOff 1.
          counts({ toCheck: 1, notRead: 1, keyOff: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'a platform sealed after the confirmation',
    stops: GOOGLE,
    moments: [
      {
        at: 600,
        pairs: [
          pair({ check: seen(550, 240) }),
          pair({ tenant: 't2', check: seen(550, -300), reallyActive: true }),
        ],
        expect: [
          // Sealed at 500. t1 was asked before that and is confirmed; t2 was not, and cannot be
          // asked any more, whatever our mirror says.
          counts({ toCheck: 2, confirmed: 1, notRead: 1, done: false }),
        ],
      },
      {
        at: 9400,
        pairs: [
          pair({ check: seen(9300, 240) }),
          pair({ tenant: 't2', check: seen(9300, -300), reallyActive: true }),
        ],
        expect: [
          // t1's structure is 152 minutes old by now and cannot be read again: under a seal every
          // confirmation runs out.
          counts({ toCheck: 2, notRead: 2, done: false }),
        ],
      },
    ],
  },
];

const ROUTES: StopCase[] = [
  {
    path: null,
    name: 'closed by force before the stop, campaigns left running',
    stops: GOOGLE,
    moments: [
      {
        at: 120,
        pairs: [pair({ route: 'kept_closed', reallyActive: true })],
        expect: [
          // `kept_closed` stays in the set: the forced close sent no pause. No reading yet.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
      {
        at: 400,
        pairs: [
          pair({
            route: 'kept_closed',
            check: seen(350, -500, { openAccounts: 0, campaigns: 2 }),
            reallyActive: true,
          }),
        ],
        expect: [
          // Read, 2 campaigns, no open account: nobody can pause them, so never "running".
          counts({ toCheck: 1, notRead: 1, campaigns: 2, done: false }),
        ],
      },
      {
        at: 6000,
        pairs: [pair({ route: 'kept_closed', check: shut(5950, -500, 5000) })],
        expect: [
          // Quiet since 5,000, which is after the stop, so it does not leave the set; its last
          // structure is older than the stop, so it is not read for as long as this stop stands.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'the same account at the next stop: quiet since before it',
    stops: GOOGLE,
    moments: [
      {
        at: 0,
        pairs: [pair({ route: 'kept_closed', check: shut(-60, -9000, -3600) })],
        expect: [
          // Quiet an hour before this stop: out of the set from its first second.
          counts({ done: true }),
        ],
      },
      {
        at: 300,
        pairs: [pair({ route: 'kept_closed', check: shut(200, -9000, -3600) })],
        expect: [
          // And it stays out; no new structure is asked for.
          counts({ done: true }),
        ],
      },
      {
        at: 900,
        pairs: [
          pair({
            route: 'kept_closed',
            check: { ...shut(200, -9000, -3600), problem: 'unreadable' },
          }),
        ],
        expect: [
          // A later reading failed; `quiet_since` keeps its value, and what was quiet before the
          // stop with every account closed cannot start again.
          counts({ done: true }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'closed, quiet at the very time of the stop',
    stops: GOOGLE,
    moments: [
      {
        at: 200,
        pairs: [pair({ route: 'kept_closed', check: shut(150, -600, 0) })],
        expect: [
          // `quiet_since` "not later than" the stop: equal is enough to leave the set.
          counts({ done: true }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'closed, quiet one second after the stop',
    stops: GOOGLE,
    moments: [
      {
        at: 200,
        pairs: [pair({ route: 'kept_closed', check: shut(150, -600, 1) })],
        expect: [
          // One second later is not: in the set, no open account, structure from before the stop.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'closed after the last reading and before the stop',
    stops: [
      { platform: 'google', at: 0 },
      { platform: 'all', at: 3600 },
    ],
    moments: [
      {
        at: 4000,
        pairs: [pair({ route: 'kept_closed', check: shut(3900, -600, 90) })],
        expect: [
          // For the first stop: the closing at -120 was first seen at 90, after it, and the last
          // structure is older than it. Not read until that stop ends: a limit said openly.
          counts({ toCheck: 1, notRead: 1, done: false }),
          // For the second: quiet since 90, long before 3,600. An ordinary closing holds up no
          // later stop.
          counts({ done: true }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'closed by force after the stop, the platform asked in between',
    stops: GOOGLE,
    moments: [
      {
        at: 1100,
        pairs: [pair({ route: 'kept_closed', check: shut(1000, 800, 1000) })],
        expect: [
          // Paused, asked at 800, closed at 900: no open account, structure later than the stop,
          // nothing left.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'released before the stop, not read since',
    stops: GOOGLE,
    moments: [
      {
        at: 90,
        pairs: [pair({ route: { releasedAt: -120 } })],
        expect: [
          // Released, but no reading later than that: we do not know what was left behind.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
      {
        at: 200,
        pairs: [pair({ route: { releasedAt: -120 }, check: shut(150, -600, 150) })],
        expect: [
          // A reading later than the release shows nothing: out of the set, although the structure
          // is old and `quiet_since` is later than the stop; those two are for `kept_closed`.
          counts({ done: true }),
        ],
      },
      {
        at: 900,
        pairs: [
          pair({
            route: { releasedAt: -120 },
            check: { ...shut(150, -600, 150), problem: 'slow' },
          }),
        ],
        expect: [
          // The next try was too slow. The rule wants a later reading without a problem, so the pair
          // is back and not read until one succeeds.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'released and read before the stop',
    stops: GOOGLE,
    moments: [
      {
        at: 0,
        pairs: [pair({ route: { releasedAt: -600 }, check: shut(-300, -900, -300) })],
        expect: [
          // An ordinary disconnect that a pass has seen: no part of a stop five minutes later.
          counts({ done: true }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'released before the stop, read at the same second',
    stops: GOOGLE,
    moments: [
      {
        at: 100,
        pairs: [pair({ route: { releasedAt: -600 }, check: shut(-600, -900, -600) })],
        expect: [
          // The reading must be later than the release; the same instant may not have seen it.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'released before the stop, the later reading shows a campaign',
    stops: GOOGLE,
    moments: [
      {
        at: 200,
        pairs: [
          pair({
            route: { releasedAt: -600 },
            check: seen(150, -900, { openAccounts: 0, campaigns: 1 }),
            reallyActive: true,
          }),
        ],
        expect: [
          // The row shows a campaign, which alone keeps a pair in the set; no open account.
          counts({ toCheck: 1, notRead: 1, campaigns: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'disconnected after the stop, structure read after it',
    stops: GOOGLE,
    moments: [
      {
        at: 600,
        pairs: [pair({ route: { releasedAt: 400 }, check: shut(500, 350, 500) })],
        expect: [
          // The platform was asked at 350, after the stop, then the account was closed: confirmed.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
      {
        at: 18_000,
        pairs: [pair({ route: { releasedAt: 400 }, check: shut(17_900, 350, 500) })],
        expect: [
          // Five hours later still: without an open account the 150 minutes do not count, because
          // our part there is over.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
      {
        at: 23_360,
        pairs: [pair({ route: { releasedAt: 400 }, check: shut(17_900, 350, 500) })],
        expect: [
          // Our own reading is 91 minutes old. The fourth point holds for these pairs too.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'disconnected after the stop, structure read 60 seconds after it',
    stops: GOOGLE,
    moments: [
      {
        at: 600,
        pairs: [pair({ route: { releasedAt: 400 }, check: shut(500, 60, 500) })],
        expect: [
          // The 60 s of the third point hold without an open account too: a claim that saw no stop may
          // have committed after this structure. Exactly 60 is not later.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'disconnected after the stop, structure read 61 seconds after it',
    stops: GOOGLE,
    moments: [
      {
        at: 600,
        pairs: [pair({ route: { releasedAt: 400 }, check: shut(500, 61, 500) })],
        expect: [
          // One second later the platform was asked in time.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'released at the very time of the stop',
    stops: GOOGLE,
    moments: [
      {
        at: 200,
        pairs: [pair({ route: { releasedAt: 0 }, check: shut(150, -600, 150) })],
        expect: [
          // It counts as released after the stop, so the later reading does not take it out of the
          // set; the platform was last asked before the stop.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'disconnected after the stop, structure read before it',
    stops: [
      { platform: 'google', at: 0 },
      { platform: 'all', at: 3600 },
    ],
    moments: [
      {
        at: 4000,
        pairs: [pair({ route: { releasedAt: 100 }, check: shut(3900, -900, 300) })],
        expect: [
          // The platform was never asked after this stop and cannot be asked now: not read.
          counts({ toCheck: 1, notRead: 1, done: false }),
          // For the later stop the release lies before it and a reading came after: not in its set.
          counts({ done: true }),
        ],
      },
      {
        at: 18_000,
        pairs: [pair({ route: { releasedAt: 100 }, check: shut(17_900, -900, 300) })],
        expect: [
          // Hours do not change that; only the end of this stop does.
          counts({ toCheck: 1, notRead: 1, done: false }),
          // Still not in the set of the later stop.
          counts({ done: true }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'disconnected after the stop with a change in flight',
    stops: GOOGLE,
    moments: [
      {
        at: 600,
        pairs: [
          pair({
            route: { releasedAt: 400 },
            check: seen(500, 350, { openAccounts: 0, inFlight: 1 }),
            reallyActive: true,
          }),
        ],
        expect: [
          // Something is in flight, so not confirmed; no open account, so not running either.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'connected anew: a live route beside an old quiet row',
    stops: GOOGLE,
    moments: [
      {
        at: 100,
        pairs: [pair({ check: shut(-600, -9000, -5000), reallyActive: true })],
        expect: [
          // Quiet long before the stop, but that lets only closed accounts go. A new account came at
          // -300 and its route is live: the row is older than the stop.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'disconnected after the stop, confirmed, and connected anew hours later',
    stops: GOOGLE,
    moments: [
      {
        at: 17_940,
        pairs: [pair({ route: { releasedAt: 400 }, check: shut(17_900, 350, 500) })],
        expect: [
          // Closed after the platform was asked: confirmed, however old the structure is.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
      {
        at: 18_000,
        pairs: [pair({ check: shut(17_900, 350, 500), reallyActive: true })],
        expect: [
          // Connected again at 17,950, with a campaign of ours that a person switched on in between.
          // The row still says "no open account", but the live route of today is one: the 150 minutes
          // count again, and the platform was asked almost 5 hours ago.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
      {
        at: 18_400,
        pairs: [pair({ check: seen(18_300, 18_250, { campaigns: 1 }), reallyActive: true })],
        expect: [
          // Read with its structure: an open account and the campaign.
          counts({ toCheck: 1, running: 1, campaigns: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'a live route whose access is lost, a campaign active',
    stops: GOOGLE,
    moments: [
      {
        at: 300,
        pairs: [
          pair({
            check: seen(200, 100, { openAccounts: 0, campaigns: 1 }),
            reallyActive: true,
          }),
        ],
        expect: [
          // What counts is the open account, not the route: nobody can pause it, never "running".
          counts({ toCheck: 1, notRead: 1, campaigns: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'no route, but the row shows something',
    stops: GOOGLE,
    moments: [
      {
        at: 300,
        pairs: [
          pair({
            route: 'none',
            check: seen(200, 100, { openAccounts: 0, campaigns: 1 }),
            reallyActive: true,
          }),
          pair({
            tenant: 't2',
            route: 'none',
            check: seen(200, 100, { openAccounts: 0, inFlight: 1 }),
            reallyActive: true,
          }),
          pair({ tenant: 't3', route: 'none', check: shut(200, null, -5000) }),
          pair({ tenant: 't4', route: 'none', check: CLAIMED }),
          pair({ tenant: 't5', route: 'none' }),
        ],
        expect: [
          // A campaign (t1) or a change in flight (t2) in the row is enough for the set; without an
          // open account not read. Zeros (t3), nulls (t4) and no row (t5) put nobody in it.
          counts({ toCheck: 2, notRead: 2, campaigns: 1, done: false }),
        ],
      },
    ],
  },
];

const CLOSED_TENANTS: StopCase[] = [
  {
    path: null,
    name: 'a closed tenant that was not read since the stop',
    stops: GOOGLE,
    moments: [
      {
        at: 300,
        pairs: [pair({ active: false, check: seen(-600, -900, { keyOff: true }) })],
        expect: [
          // No active tenant is left to check, yet not done. It has no key either, but `keyOff`
          // counts only among running and not read, and those are active tenants.
          counts({ closed: 1, done: false }),
        ],
      },
      {
        at: 600,
        pairs: [pair({ active: false, check: seen(500, -900, { keyOff: true }) })],
        expect: [
          // Read, nothing left; its structure is not asked for.
          counts({ done: true }),
        ],
      },
      {
        at: 5960,
        pairs: [pair({ active: false, check: seen(500, -900, { keyOff: true }) })],
        expect: [
          // The reading is 91 minutes old: this holds for closed tenants too.
          counts({ closed: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'a closed tenant read 60 seconds after the stop',
    stops: GOOGLE,
    moments: [
      {
        at: 120,
        pairs: [pair({ active: false, check: seen(60, -900) })],
        expect: [
          // The first point is asked of everybody.
          counts({ closed: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'a closed tenant switched off by itself',
    stops: GOOGLE,
    moments: [
      {
        at: 300,
        pairs: [pair({ active: false, switchedOff: true, check: seen(200, -900) })],
        expect: [
          // Nobody will read it again, so it is not confirmed.
          counts({ closed: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'a closed tenant with two platforms, neither confirmed, and one that has left the set',
    stops: ALL,
    moments: [
      {
        at: 300,
        pairs: [
          pair({
            active: false,
            check: seen(200, -900, { campaigns: 1 }),
            reallyActive: true,
          }),
          pair({ active: false, platform: 'meta', reallyActive: true }),
          pair({
            tenant: 't2',
            active: false,
            route: { releasedAt: -5000 },
            check: shut(-3000, -6000, -3000),
          }),
        ],
        expect: [
          // `closed` counts tenants, not pairs: t1 once. t2 disconnected before the stop and was
          // read since.
          counts({ campaigns: 1, closed: 1, done: false }),
        ],
      },
    ],
  },
];

const SUMS: StopCase[] = [
  {
    path: null,
    name: 'one confirmed and one running pair, one running and one not read',
    stops: ALL,
    moments: [
      {
        at: 300,
        pairs: [
          pair({ check: seen(200, 150) }),
          pair({
            platform: 'meta',
            check: seen(200, 150, { campaigns: 2 }),
            reallyActive: true,
          }),
          pair({ tenant: 't2', check: seen(200, 150, { campaigns: 3 }), reallyActive: true }),
          pair({ tenant: 't2', platform: 'meta', reallyActive: true }),
        ],
        expect: [
          // t1 counts once, as running: not every pair is confirmed, none is not read. t2 counts
          // once, as not read, which goes before running. Campaigns are summed over pairs: 2 + 3.
          counts({ toCheck: 2, running: 1, notRead: 1, campaigns: 5, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'one tenant on three platforms, all confirmed',
    stops: ALL,
    moments: [
      {
        at: 300,
        pairs: [
          pair({ check: seen(200, 150) }),
          pair({ platform: 'meta', check: seen(200, 170) }),
          pair({ platform: 'tiktok', check: seen(200, 100) }),
        ],
        expect: [
          // Tenants are counted, not pairs.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'every kind of tenant at once',
    stops: ALL,
    moments: [
      {
        at: 300,
        pairs: [
          pair({ check: seen(200, 150) }),
          pair({ tenant: 't2', check: seen(200, 150, { campaigns: 4 }), reallyActive: true }),
          pair({
            tenant: 't3',
            check: seen(200, -900, { campaigns: 2, keyOff: true }),
            reallyActive: true,
          }),
          pair({
            tenant: 't3',
            platform: 'linkedin',
            check: seen(200, -900, { campaigns: 1, keyOff: true }),
            reallyActive: true,
          }),
          pair({ tenant: 't4', platform: 'meta', check: seen(-600, -900, { keyOff: true }) }),
          pair({ tenant: 't5', platform: 'meta', switchedOff: true, check: seen(200, 150) }),
          pair({
            tenant: 't6',
            platform: 'microsoft',
            active: false,
            check: seen(200, -900, { campaigns: 1 }),
            reallyActive: true,
          }),
          pair({ tenant: 't7', route: 'kept_closed', check: shut(200, -9000, -3600) }),
        ],
        expect: [
          // Confirmed: t1. Running: t2 and t3. Not read: t4 (old reading) and t5 (switched off).
          // Closed: t6. t7 left the set. Campaigns 4 + 2 + 1 + 1. Without a key: t3, once for its
          // two pairs, and t4.
          counts({
            toCheck: 5,
            confirmed: 1,
            running: 2,
            notRead: 2,
            campaigns: 8,
            keyOff: 2,
            closed: 1,
            done: false,
          }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'one platform stopped, then all',
    stops: [
      { platform: 'google', at: 0 },
      { platform: 'all', at: 3600 },
    ],
    moments: [
      {
        at: 3700,
        pairs: [
          pair({ check: seen(3650, 3000) }),
          pair({
            platform: 'meta',
            check: seen(3650, 3640, { campaigns: 2 }),
            reallyActive: true,
          }),
        ],
        expect: [
          // Google's stop sees Google's pair only: confirmed since long.
          counts({ toCheck: 1, confirmed: 1, done: true }),
          // The stop of all began at 3,600: both were read 50 s after it, which is too early.
          counts({ toCheck: 1, notRead: 1, campaigns: 2, done: false }),
        ],
      },
      {
        at: 3900,
        pairs: [
          pair({ check: seen(3800, 3000) }),
          pair({
            platform: 'meta',
            check: seen(3800, 3640, { campaigns: 2 }),
            reallyActive: true,
          }),
        ],
        expect: [
          // The structure of 3,000 is later than Google's own stop.
          counts({ toCheck: 1, confirmed: 1, done: true }),
          // For all, Google's structure is older than the stop: not read, and that goes before
          // Meta's running.
          counts({ toCheck: 1, notRead: 1, campaigns: 2, done: false }),
        ],
      },
      {
        at: 4500,
        pairs: [
          pair({ check: seen(4400, 4300) }),
          pair({ platform: 'meta', check: seen(4400, 4300) }),
        ],
        expect: [
          // Read and asked again.
          counts({ toCheck: 1, confirmed: 1, done: true }),
          // Both platforms were asked more than 60 s after 3,600.
          counts({ toCheck: 1, confirmed: 1, done: true }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'all stopped, then one platform',
    stops: [
      { platform: 'all', at: 0 },
      { platform: 'google', at: 3600 },
    ],
    moments: [
      {
        at: 3700,
        pairs: [
          pair({ check: seen(3500, 3400) }),
          pair({ platform: 'meta', check: seen(3500, 3300) }),
          pair({ tenant: 't2', platform: 'meta', check: seen(3500, 3300) }),
        ],
        expect: [
          // Every pair was read and asked long after the first stop.
          counts({ toCheck: 2, confirmed: 2, done: true }),
          // Only t1 is at Google, and it was last read before this stop: each entry goes by its own
          // time.
          counts({ toCheck: 1, notRead: 1, done: false }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'nobody at all',
    stops: ALL,
    moments: [
      {
        at: 0,
        pairs: [],
        expect: [
          // Nothing to check: 0 of 0, done from the first second.
          counts({ done: true }),
        ],
      },
    ],
  },
  {
    path: null,
    name: 'campaigns on another platform only',
    stops: GOOGLE,
    moments: [
      {
        at: 300,
        pairs: [
          pair({
            platform: 'meta',
            check: seen(200, 150, { campaigns: 2 }),
            reallyActive: true,
          }),
        ],
        expect: [
          // Google is stopped, Meta is not: its campaigns run rightly and are no part of this stop.
          counts({ done: true }),
        ],
      },
    ],
  },
];

export const STOP_CASES: readonly StopCase[] = [
  ...PATHS,
  ...LIMITS,
  ...ROUTES,
  ...CLOSED_TENANTS,
  ...SUMS,
];
