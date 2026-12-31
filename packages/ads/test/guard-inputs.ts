// Generated inputs of the guard: one to three accounts of every platform, days around the edges of weeks,
// months and days, limits near what the campaigns cost, and lists of changes on the same few campaigns.
// The rows, `since` and figures of an item agree with each other, as `itemAfter` keeps them.
import * as fc from 'fast-check';
import { addDays, firstDay, localDayAt, monthOf } from '../src/calendar.ts';
import type { Change, ChangeAction, ChangeBasis } from '../src/change.ts';
import type { GuardAccount, GuardInput, GuardItem } from '../src/guard.ts';
import type { AdsPlatform } from '../src/model.ts';
import { dayBefore, iso, PLATFORMS } from './spend-items.ts';

const HOUR = 3_600_000;
const NOWS = [
  '2027-01-16T12:00:00Z',
  '2027-01-03T12:00:00Z',
  '2027-01-10T23:50:00Z',
  '2027-01-31T23:50:00Z',
  '2027-02-28T23:45:00Z',
  '2027-03-01T00:10:00Z',
  '2027-10-31T22:30:00Z',
];
const AUTOMATIC: GuardAccount['mode'][] = ['automatic'];
const MODES: GuardAccount['mode'][] = ['suggest', 'approve', ...Array(6).fill('automatic')];
const RUNNER: ChangeBasis = { kind: 'runner', day: '2027-01-16' };

export function changeOf(
  accountId: string,
  action: ChangeAction,
  { platform = 'google', basis = RUNNER, key = '' }: Partial<Change> = {},
): Change {
  return { key, accountId, platform, action, basis, reason: { code: 'test', figures: {} } };
}

export const createOf = (
  planKey: string,
  dailyMinor: number,
  endDay: string,
  platform: AdsPlatform = 'google',
): ChangeAction => ({
  kind: 'create_campaign',
  planKey,
  marker: 'abcdefghijkl',
  endDay,
  campaign: {
    key: planKey,
    accountId: 'acc',
    platform,
    kind: 'search',
    name: 'Spring',
    dailyMinor,
    startDay: '2027-01-16',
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
});

const budget = fc.constantFrom(6000, 6000, 5700, 6500, 7000, 9000, 12_000);
const rare = <T>(value: T, usual: fc.Arbitrary<T>, freq = 20): fc.Arbitrary<T> =>
  fc.oneof({ weight: freq, arbitrary: usual }, { weight: 1, arbitrary: fc.constant(value) });

/** Made once: every account asks for one or two of them. */
const itemParts = fc.record({
  ours: rare(false, fc.constant(true)),
  status: fc.constantFrom('active' as const, 'active' as const, 'paused' as const),
  daily: rare<number | null>(null, budget, 40),
  lifetime: rare<number | null>(40_000, fc.constant(null)),
  end: rare<number | null>(null, fc.integer({ min: 1, max: 34 }), 40),
  ran: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 40 })),
  // figures of twice the budget on early days are what makes a small cut dear
  share: fc.constantFrom(0, 0.5, 1, 2),
  changed: fc.option(fc.record({ ago: fc.integer({ min: 0, max: 12 }), before: budget })),
  moved: fc.boolean(),
  edits: fc.array(fc.integer({ min: 0, max: 30 }), { maxLength: 3 }),
});

type ItemParts = typeof itemParts extends fc.Arbitrary<infer T> ? T : never;

function itemOf(x: ItemParts, id: string, today: string, from: string, atMs: number) {
  const usual = x.daily ?? 6000;
  const days: GuardItem['days'] = [];
  const spend: GuardAccount['spend'] = [];
  for (let n = x.ran; n >= (x.status === 'active' ? 0 : 1); n -= 1) {
    const day = dayBefore(today, n);
    if (day < from) continue;
    const maxMinor = x.changed !== null && n > x.changed.ago ? x.changed.before : usual;
    days.push({ day, maxMinor });
    if (n > 0) spend.push({ itemId: id, day, minor: Math.floor(maxMinor * x.share) });
  }
  const isChanged = x.changed !== null && x.changed.ago < x.ran;
  const made: GuardItem = {
    id,
    ours: x.ours,
    status: x.status,
    dailyMinor: x.daily,
    lifetimeLeftMinor: x.lifetime,
    endDay: x.end === null ? null : addDays(today, x.end),
    days,
    since:
      isChanged && x.changed !== null
        ? {
            day: addDays(today, -x.changed.ago),
            previousMaxMinor: x.changed.before,
            ...(x.moved ? { endDayMoved: true as const } : {}),
          }
        : null,
    edits: x.edits.map((hours) => iso(atMs - hours * HOUR)),
  };
  return { item: made, spend };
}

export function item(id: string, today: string, from: string, atMs: number) {
  return itemParts.map((x) => itemOf(x, id, today, from, atMs));
}
/** The parts of the one or two items of an account; made once as well. */
const oneOrTwo = fc.oneof(fc.tuple(itemParts), fc.tuple(itemParts, itemParts));

/** `isPlain`: no stop, no missing rate, no old figures, so that most raises are a matter of money. */
const accountParts = (isPlain: boolean) =>
  fc.record({
    platform: fc.constantFrom(...PLATFORMS),
    origin: fc.constantFrom('managed' as const, 'connected' as const),
    currency: fc.constantFrom('USD', 'USD', 'EUR'),
    timeZone: fc.constantFrom('UTC', 'America/New_York', 'Europe/Amsterdam', 'Asia/Kolkata'),
    mode: fc.constantFrom<GuardAccount['mode'][]>(...(isPlain ? AUTOMATIC : MODES)),
    stopped: isPlain ? fc.constant(false) : rare(true, fc.constant(false)),
    limitMinor: rare<number | null>(null, fc.integer({ min: 150_000, max: 1_500_000 }), 40),
    readAgo: isPlain
      ? fc.constantFrom(0, 3, 20)
      : fc.constantFrom<(number | null)[]>(0, 3, 20, 30, null),
    back: fc.constantFrom(0, 0, 4),
    before: fc.constantFrom(0, 50_000),
  });
const ACCOUNT_PARTS = { plain: accountParts(true), usual: accountParts(false) };

function accountOf(id: string, now: string, isPlain: boolean): fc.Arbitrary<GuardAccount> {
  return ACCOUNT_PARTS[isPlain ? 'plain' : 'usual'].chain(({ readAgo, back, before, ...made }) => {
    // funds in dollars say nothing of what a managed account in euros needs
    const rest = isPlain && made.origin === 'managed' ? { ...made, currency: 'USD' } : made;
    const at = Date.parse(now);
    const today = localDayAt(at, rest.timeZone);
    const from = addDays(firstDay(monthOf(today)), -back);
    return oneOrTwo.map((parts) => {
      const both = parts.map((x, n) => itemOf(x, n === 0 ? 'c' : 'd', today, from, at));
      return {
        ...rest,
        id,
        from,
        figuresReadAt: readAgo === null ? null : iso(at - readAgo * HOUR),
        spend: both.flatMap((m) => m.spend),
        spentBeforeMinor: before,
        items: both.map((m) => m.item),
      };
    });
  });
}

const bases = fc.constantFrom<ChangeBasis[]>(
  RUNNER,
  { kind: 'staff', requestId: 'r' },
  { kind: 'plan', planId: 'p', version: 1 },
  { kind: 'policy', policyKey: 'k', policyVersion: 1, day: '2027-01-16' },
  { kind: 'safety', cause: 'limit', at: '2027-01-16T12:00:00Z' },
);

/** Made once for all that they hang on; each value is an object of its own. */
const changesIn = new Map<string, fc.Arbitrary<Change>>();

export function changeIn(accounts: readonly GuardAccount[], now: string): fc.Arbitrary<Change> {
  const at = Date.parse(now);
  const ofAccounts = accounts.map(({ id, platform, timeZone, items }) => {
    const today = localDayAt(at, timeZone);
    const ids = items.map((one) => one.id);
    const key = [id, platform, today, ...ids].join(' ');
    const known = changesIn.get(key);
    if (known !== undefined) return known;
    const objectId = fc.constantFrom(...ids);
    const endDay = fc.integer({ min: 1, max: 34 }).map((n) => addDays(today, n));
    const from = { fromMinor: fc.constant(6000), fromDay: fc.constant('2027-02-01') };
    const start = fc.record({
      kind: fc.constant('set_status' as const),
      objectId,
      planKey: fc.constant(null),
      status: fc.constant('active' as const),
    });
    const action = fc.oneof<fc.Arbitrary<ChangeAction>[]>(
      start,
      start,
      fc.record({
        kind: fc.constant('set_budget'),
        objectId,
        fromMinor: from.fromMinor,
        toMinor: budget,
      }),
      fc.record({
        kind: fc.constant('set_budget'),
        objectId,
        fromMinor: from.fromMinor,
        toMinor: budget,
      }),
      fc.record({
        kind: fc.constant('set_end_day'),
        objectId,
        fromDay: from.fromDay,
        toDay: endDay,
      }),
      fc.record({
        kind: fc.constant('set_status' as const),
        objectId,
        planKey: fc.constant(null),
        status: fc.constantFrom('paused' as const, 'removed' as const),
      }),
      fc.tuple(budget, endDay).map(([minor, day]) => createOf('c1', minor, day, platform)),
      // an object of its own each time: `broken` breaks one that stands in two places in both
      fc.constant(null).map(
        (): ChangeAction => ({
          kind: 'set_status',
          objectId: null,
          planKey: 'c1',
          status: 'active',
        }),
      ),
    );
    const change = fc
      .tuple(
        action,
        fc.oneof({ weight: 4, arbitrary: fc.constant(RUNNER) }, { weight: 1, arbitrary: bases }),
      )
      .map(([one, basis]) => changeOf(id, one, { platform, basis }));
    changesIn.set(key, change);
    return change;
  });
  return fc.constantFrom(...ofAccounts).chain((change) => change);
}

/** What an input has beside its accounts and changes; made once too. */
const restParts = (isPlain: boolean) => ({
  stopped: isPlain ? fc.constant(false) : rare(true, fc.constant(false)),
  total: fc.record({
    limitMinor: rare<number | null>(null, fc.integer({ min: 300_000, max: 3_000_000 }), 40),
    currency: fc.constant('USD'),
    rates: isPlain
      ? fc.constant({ EUR: '1.1234' })
      : rare<Record<string, string>>({}, fc.constant({ EUR: '1.1234' })),
  }),
  funds: rare<GuardInput['funds']>(
    isPlain ? { receivedMinor: 1_000_000, currency: 'USD' } : null,
    fc.record({
      receivedMinor: fc.integer({ min: 400_000, max: 4_000_000 }),
      currency: fc.constant('USD'),
    }),
  ),
  approved: fc.constantFrom<string[][]>([], ['k0'], ['k0', 'k2', 'k1']),
});
const REST_PARTS = { plain: restParts(true), usual: restParts(false) };

/** One to three accounts at an instant, which comes with them. */
const accountsAt = (now: string, isPlain: boolean) => {
  const [a, b, z] = ['a', 'b', 'z'].map((id) => accountOf(id, now, isPlain)) as [
    fc.Arbitrary<GuardAccount>,
    fc.Arbitrary<GuardAccount>,
    fc.Arbitrary<GuardAccount>,
  ];
  const upTo: fc.Arbitrary<GuardAccount[]>[] = [fc.tuple(a), fc.tuple(a, b), fc.tuple(a, b, z)];
  return fc.tuple(
    fc.constant(now),
    fc.integer({ min: 1, max: 3 }).chain((n) => upTo[n - 1] as fc.Arbitrary<GuardAccount[]>),
  );
};
const allAccountsAt = (isPlain: boolean) =>
  new Map(NOWS.map((now) => [now, accountsAt(now, isPlain)]));
/** Made once for each instant. */
const ACCOUNTS_AT = { plain: allAccountsAt(true), usual: allAccountsAt(false) };

/** `isPlain`: nothing in flight, and at most one budget change per item. */
export function guardInput(isPlain = false): fc.Arbitrary<GuardInput> {
  const { stopped, total, funds, approved } = REST_PARTS[isPlain ? 'plain' : 'usual'];
  const accountsOf = ACCOUNTS_AT[isPlain ? 'plain' : 'usual'];
  return fc
    .constantFrom(...NOWS)
    .chain((now) => accountsOf.get(now) as ReturnType<typeof accountsAt>)
    .chain(([now, accounts]) => {
      const change = changeIn(accounts, now);
      return fc.record({
        now: fc.constant(now),
        stopped,
        total,
        funds,
        accounts: fc.constant(accounts),
        inFlight: fc.array(change, { maxLength: isPlain ? 0 : 3 }),
        changes: fc.array(change, { minLength: 1, maxLength: 7 }),
        approved,
      });
    })
    .map((input) => {
      const seen = new Set<string>();
      const kept = input.changes.filter(({ accountId, action }) => {
        if (!isPlain || action.kind !== 'set_budget') return true;
        const id = `${accountId} ${action.objectId}`;
        return !seen.has(id) && Boolean(seen.add(id));
      });
      return {
        ...input,
        inFlight: input.inFlight.map((change, n) => ({ ...change, key: `f${n}` })),
        changes: kept.map((change, n) => ({ ...change, key: `k${n}` })),
      };
    });
}

export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      const member = (value as Record<string, unknown>)[key];
      if (typeof member === 'object') deepFreeze(member);
    }
  }
  return value;
}

/** Another order of every list whose order says nothing; the changes keep theirs. */
export function shuffled(input: GuardInput, seed: number): GuardInput {
  let state = seed;
  const mix = <T>(list: readonly T[]): T[] => {
    const all = [...list];
    for (let i = all.length - 1; i > 0; i -= 1) {
      state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
      const j = (state >>> 8) % (i + 1);
      [all[i], all[j]] = [all[j] as T, all[i] as T];
    }
    return all;
  };
  return {
    ...input,
    accounts: mix(input.accounts).map((account) => ({
      ...account,
      spend: mix(account.spend),
      items: mix(account.items).map((item) => ({
        ...item,
        days: mix(item.days),
        edits: mix(item.edits),
      })),
    })),
    inFlight: mix(input.inFlight),
    approved: mix(input.approved),
  };
}

// ---------- broken values ----------

/** Members whose type is a choice of words: another text is none of the declared type. */
const WORDS = new Set([
  'platform',
  'origin',
  'mode',
  'status',
  'kind',
  'cause',
  'strategy',
  'gender',
]);

const NUMBERS = [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, -0, 1e300, 2 ** 53, 1e11, 0];
const TEXTS = [
  '',
  'x',
  '2027-02-30',
  '0000-01-01',
  '2099-12-31',
  '__proto__',
  'c',
  'a',
  '2027-01-16',
];

type Members = Record<string, unknown>;

/** A number or a text, but not one of the choices of words; `key` is the name of its member. */
const isLeaf = (value: unknown, key: string): boolean =>
  (typeof value === 'number' || typeof value === 'string') && !WORDS.has(key);

function countLeaves(value: unknown, key = ''): number {
  if (typeof value !== 'object' || value === null) return isLeaf(value, key) ? 1 : 0;
  let count = 0;
  for (const name of Object.keys(value)) count += countLeaves((value as Members)[name], name);
  return count;
}

/** The object with the leaf number `left.n`, counted from 0 in the order of the members, and its key there. */
function placeOf(value: object, left: { n: number }): { holder: object; key: string } | null {
  for (const key of Object.keys(value)) {
    const member = (value as Members)[key];
    if (typeof member === 'object' && member !== null) {
      const place = placeOf(member, left);
      if (place !== null) return place;
    } else if (isLeaf(member, key)) {
      if (left.n === 0) return { holder: value, key };
      left.n -= 1;
    }
  }
  return null;
}

/**
 * Plain data with one object changed wherever it stands: `bad` as its member `key`. What does not have it in it
 * is not copied, but for the objects without a prototype that fast-check makes: they come out as usual ones.
 */
function withBad<T>(value: T, holder: object, key: string, bad: unknown): T {
  let changed: Members | null = null;
  const copyOf = (one: object): Members =>
    (Array.isArray(one) ? [...one] : { ...one }) as unknown as Members;
  const visit = (one: unknown): unknown => {
    if (typeof one !== 'object' || one === null) return one;
    if (one === holder && changed !== null) return changed;
    let copy = one === holder || Object.getPrototypeOf(one) === null ? copyOf(one) : null;
    if (one === holder) changed = copy;
    for (const name of Object.keys(one)) {
      const member = (one as Members)[name];
      const other = one === holder && name === key ? bad : visit(member);
      if (Object.is(other, member)) continue;
      copy ??= copyOf(one);
      copy[name] = other;
    }
    return copy ?? one;
  };
  return visit(value) as T;
}

/**
 * The input with the value at one place replaced by a broken one of its type. One object that stands in
 * several places is broken in all of them. The input is left as it is.
 */
export function broken(input: GuardInput, pick: number, which: number): GuardInput {
  const place = placeOf(input, { n: pick % countLeaves(input) });
  if (place === null) throw new Error('an input without a number or a text');
  const { holder, key } = place;
  const list: unknown[] = typeof (holder as Members)[key] === 'number' ? NUMBERS : TEXTS;
  return withBad(input, holder, key, list[which % list.length]);
}
