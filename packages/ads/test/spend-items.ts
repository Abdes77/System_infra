// Generated accounts for the tests of what an item can cost: every platform, days around the edges of
// weeks and months and around changes of the clock, late figures, and changes in flight.
import * as fc from 'fast-check';
import { addDays, dayStart, firstDay, localDayAt, monthOf } from '../src/calendar.ts';
import { CAPABILITIES } from '../src/capabilities.ts';
import type { ChangeAction } from '../src/change.ts';
import type { GuardAccount, GuardItem } from '../src/guard.ts';
import type { AdsPlatform } from '../src/model.ts';
import { accountRange, readAccount, type SpendInput, type SpendRange } from '../src/spend.ts';

export const PLATFORMS = Object.keys(CAPABILITIES) as AdsPlatform[];
const MINUTE = 60_000;
const DAY = 86_400_000;
const texts = new Map<number, string>();
/** The text of an instant; the generators ask for the same few hundred again and again. */
export function iso(ms: number): string {
  const known = texts.get(ms);
  if (known !== undefined) return known;
  const text = new Date(ms).toISOString();
  if (texts.size >= 2000) texts.clear();
  texts.set(ms, text);
  return text;
}

// March and November hold the changes of the clock, February has 28 or 29 days, and St. John's and Lord
// Howe are zones with half hours.
const ZONES = [
  'UTC',
  'America/New_York',
  'Europe/Amsterdam',
  'Australia/Lord_Howe',
  'Asia/Kolkata',
];
const MONTHS = ['2027-01', '2027-02', '2027-03', '2027-10', '2027-11', '2028-02', '2027-12'];

const now = fc
  .record({
    zone: fc.constantFrom(...ZONES),
    month: fc.constantFrom(...MONTHS),
    day: fc.oneof(fc.integer({ min: 0, max: 27 }), fc.constantFrom(0, 1, 6, 27, 28, 29, 30)),
    // often in the last hour of the day, when a change works tomorrow
    minute: fc.oneof(fc.integer({ min: 0, max: 1379 }), fc.integer({ min: 1380, max: 1439 })),
  })
  .map(({ zone, month, day, minute }) => ({
    zone,
    at: dayStart(addDays(firstDay(month), day), zone) + minute * MINUTE,
  }));

/** Few different budgets, so that equal ones, 0 and odd ones are common. */
export const budget = fc.constantFrom(
  0,
  1,
  333,
  950,
  1000,
  1000,
  1000,
  1001,
  2000,
  100_000_000_000,
);

function change(accountId: string, platform: AdsPlatform, action: ChangeAction) {
  return {
    key: '',
    accountId,
    platform,
    action,
    basis: { kind: 'runner' as const, day: '2027-01-01' },
    reason: { code: 'test', figures: {} },
  };
}
export type InFlight = ReturnType<typeof change>;

const NAMES = ['c', 'd'];
const PLAN_KEY = 'k1';

/** A change in flight on one of the items, on a campaign that is made, or the making of it. */
export function changeInFlight(platform: AdsPlatform, today: string): fc.Arbitrary<InFlight> {
  const key = `${platform} ${today}`;
  const known = changesInFlight.get(key) ?? madeChangeInFlight(platform, today);
  changesInFlight.set(key, known);
  return known;
}
/** Made once for a platform and a day; each value is an object of its own. */
const changesInFlight = new Map<string, fc.Arbitrary<InFlight>>();

function madeChangeInFlight(platform: AdsPlatform, today: string): fc.Arbitrary<InFlight> {
  const objectId = fc.constantFrom(...NAMES, 'c', `acc/${PLAN_KEY}`);
  const toDay = fc.integer({ min: -3, max: 45 }).map((n) => addDays(today, n));
  const action = fc.oneof(
    fc.record({
      kind: fc.constant('set_budget' as const),
      objectId,
      fromMinor: fc.constant(1000),
      toMinor: budget,
    }),
    fc.record({
      kind: fc.constant('set_end_day' as const),
      objectId,
      fromDay: fc.constant(null),
      toDay,
    }),
    fc.record({
      kind: fc.constant('set_status' as const),
      objectId: fc.option(objectId),
      planKey: fc.constant(PLAN_KEY),
      status: fc.constantFrom('active' as const, 'active' as const, 'paused' as const),
    }),
    fc.record({ dailyMinor: budget, endDay: toDay }).map(
      ({ dailyMinor, endDay }): ChangeAction => ({
        kind: 'create_campaign',
        planKey: PLAN_KEY,
        marker: 'abcdefghijkl',
        endDay,
        campaign: {
          key: PLAN_KEY,
          accountId: 'acc',
          platform,
          kind: 'search',
          name: 'Spring',
          dailyMinor,
          startDay: today,
          endDay: null,
          bid: { strategy: 'max_clicks', targetMinor: null, maxClickMinor: null },
          targeting: {
            places: [],
            excludedPlaces: [],
            languages: [],
            ageMin: null,
            ageMax: null,
            gender: 'all',
            targets: [],
          },
          categories: [],
          localServices: false,
          negativeKeywords: [],
        },
      }),
    ),
  );
  return action.map((a) => change('acc', platform, a));
}

const daysBefore = new Map<string, Map<number, string>>();
/** `n` days before a day; kept, because every row of every item asks for one around the same few todays. */
export function dayBefore(day: string, n: number): string {
  let known = daysBefore.get(day);
  if (known === undefined) {
    known = new Map();
    daysBefore.set(day, known);
  }
  const before = known.get(n) ?? addDays(day, -n);
  known.set(n, before);
  return before;
}

/** What an item and its figures are, day by day; made once for all accounts. */
const itemParts = (() => {
  const row = fc.option(
    budget.filter((b) => b < 3000),
    { freq: 4 },
  );
  const figure = fc.option(fc.integer({ min: 0, max: 2500 }), { freq: 4 });
  const length = 45;
  return fc.record({
    status: fc.constantFrom('active' as const, 'active' as const, 'paused' as const),
    dailyMinor: fc.option(budget, { freq: 12 }),
    lifetimeLeftMinor: fc.option(fc.integer({ min: 0, max: 60_000 }), { freq: 1, nil: null }),
    hasLifetime: fc.boolean(),
    end: fc.option(fc.integer({ min: -4, max: 45 }), { freq: 4 }),
    // most rows hold one budget, as they do in life
    usual: fc.option(
      budget.filter((b) => b < 3000),
      { freq: 2 },
    ),
    rows: fc.array(row, { minLength: length, maxLength: length }),
    figures: fc.array(figure, { minLength: length, maxLength: length }),
    since: fc.option(
      fc.record({
        ago: fc.oneof(fc.integer({ min: -1, max: 8 }), fc.integer({ min: 9, max: 40 })),
        previousMaxMinor: budget.filter((b) => b < 3000),
        moved: fc.boolean(),
      }),
      { freq: 2 },
    ),
  });
})();

type ItemParts = typeof itemParts extends fc.Arbitrary<infer T> ? T : never;

/** Row and figure `n` are of `n` days before tomorrow. */
function itemOf(x: ItemParts, id: string, today: string, from: string) {
  const dayOf = (n: number) => dayBefore(today, n - 1);
  const days: GuardItem['days'] = [];
  for (const [n, minor] of x.rows.entries()) {
    const maxMinor = x.usual ?? minor;
    if (maxMinor !== null && (n > 0 || minor !== null)) days.push({ day: dayOf(n), maxMinor });
  }
  const made: GuardItem = {
    id,
    ours: true,
    status: x.status,
    dailyMinor: x.dailyMinor,
    lifetimeLeftMinor: x.hasLifetime && x.dailyMinor !== 1000 ? x.lifetimeLeftMinor : null,
    endDay: x.end === null ? null : addDays(today, x.end),
    days,
    since: x.since && {
      day: addDays(today, -x.since.ago),
      previousMaxMinor: x.since.previousMaxMinor,
      ...(x.since.moved ? { endDayMoved: true as const } : {}),
    },
    edits: [],
  };
  const spend: GuardAccount['spend'] = [];
  for (const [n, minor] of x.figures.entries()) {
    if (minor === null || n === 0 || dayOf(n) < from) continue;
    spend.push({ itemId: id, day: dayOf(n), minor });
  }
  return { item: made, spend };
}

export interface Made {
  input: SpendInput;
  account: GuardAccount;
  today: string;
}

const readParts = fc.record({
  back: fc.constantFrom(0, 0, 3, 7, 40),
  readAgo: fc.option(
    fc.oneof(fc.integer({ min: -2 * 1440, max: 6 * 1440 }), fc.constantFrom(0, 1440, 20 * 1440)),
    { freq: 9 },
  ),
});

const oneOrTwo = fc.oneof(
  { weight: 3, arbitrary: fc.tuple(itemParts) },
  { weight: 1, arbitrary: fc.tuple(itemParts, itemParts) },
);
const madeParts = (platform: AdsPlatform, today: string, most: number) =>
  fc.record({
    made: oneOrTwo,
    inFlight: fc.array(changeInFlight(platform, today), { maxLength: most }),
  });
/** Made once for all that they hang on, as `changesInFlight`. */
const partsOfMade = new Map<string, ReturnType<typeof madeParts>>();

/** One connected account of the platform with one or two items; `most` changes in flight at most. */
export function madeAccount(platform: AdsPlatform, most = 3): fc.Arbitrary<Made> {
  return now.chain(({ zone, at }) => {
    const today = localDayAt(at, zone);
    const monthStart = firstDay(monthOf(today));
    const key = `${platform} ${today} ${most}`;
    const parts = partsOfMade.get(key) ?? madeParts(platform, today, most);
    partsOfMade.set(key, parts);
    return readParts.chain(({ back, readAgo }) => {
      const from = addDays(monthStart, -back);
      return parts.map(({ made: drawn, inFlight }) => {
        const made = drawn.map((x, n) => itemOf(x, NAMES[n] as string, today, from));
        const account: GuardAccount = {
          id: 'acc',
          platform,
          origin: 'connected',
          currency: 'USD',
          timeZone: zone,
          mode: 'automatic',
          stopped: false,
          limitMinor: null,
          figuresReadAt: readAgo === null ? null : iso(at - readAgo * MINUTE),
          from,
          spend: made.flatMap((m) => m.spend),
          spentBeforeMinor: 0,
          items: made.map((m) => m.item),
        };
        // the same create twice stands for one campaign; the reference takes the first
        const creates = inFlight.filter((c) => c.action.kind === 'create_campaign');
        const kept = inFlight.filter(
          (c) => c.action.kind !== 'create_campaign' || c === creates[0],
        );
        const input: SpendInput = { now: iso(at), accounts: [account], inFlight: kept };
        return { input, account, today };
      });
    });
  });
}

/** The cost of the only account of an input; null counts as more than every amount. */
export function costOf(input: SpendInput, range: SpendRange): bigint | null {
  return costIn(readAccount(input, input.accounts[0] as GuardAccount), range);
}

function costIn(book: ReturnType<typeof readAccount>, range: SpendRange): bigint | null {
  const cost = book && accountRange(book, range);
  return cost && cost.settled + cost.open;
}

/** `costOf` this month and next, the account read once for both. */
export function costsOf(input: SpendInput): Record<'this' | 'next', bigint | null> {
  const book = readAccount(input, input.accounts[0] as GuardAccount);
  return { this: costIn(book, 'this'), next: costIn(book, 'next') };
}

export function isAtLeast(higher: bigint | null, lower: bigint | null): boolean {
  return higher === null || (lower !== null && higher >= lower);
}

/** The input with another item in place of its first. */
export function withItem(input: SpendInput, changed: Partial<GuardItem>): SpendInput {
  const account = input.accounts[0] as GuardAccount;
  const [first, ...rest] = account.items as [GuardItem, ...GuardItem[]];
  return { ...input, accounts: [{ ...account, items: [{ ...first, ...changed }, ...rest] }] };
}

/** An account with one item `c`, zone UTC: the plain form of the worked examples of Q41.115. */
export function plain(
  platform: AdsPlatform,
  at: string,
  itemOf: Partial<GuardItem>,
  read: { from: string; to: string; minor: number } | null = null,
  from = `${at.slice(0, 7)}-01`,
): SpendInput {
  const spend = [];
  for (let day = read?.from ?? '9'; read !== null && day <= read.to; day = addDays(day, 1)) {
    spend.push({ itemId: 'c', day, minor: read.minor });
  }
  const account: GuardAccount = {
    id: 'acc',
    platform,
    origin: 'connected',
    currency: 'USD',
    timeZone: 'UTC',
    mode: 'automatic',
    stopped: false,
    limitMinor: null,
    figuresReadAt: at,
    from,
    spend,
    spentBeforeMinor: 0,
    items: [
      {
        id: 'c',
        ours: true,
        status: 'active',
        dailyMinor: 1000,
        lifetimeLeftMinor: null,
        endDay: '2027-02-10',
        days: [],
        since: null,
        edits: [],
        ...itemOf,
      },
    ],
  };
  return { now: at, accounts: [account], inFlight: [] };
}

/** One row per day. */
export function rowsOf(from: string, to: string, maxMinor: number): GuardItem['days'] {
  const rows = [];
  for (let day = from; day <= to; day = addDays(day, 1)) rows.push({ day, maxMinor });
  return rows;
}

export const flying = (platform: AdsPlatform, action: ChangeAction): InFlight =>
  change('acc', platform, action);

export const later = (input: SpendInput, ms: number): string => iso(Date.parse(input.now) + ms);
export const DAY_MS = DAY;
