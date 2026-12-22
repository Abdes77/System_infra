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

export function item(id: string, today: string, from: string, atMs: number) {
  return itemParts.map((x) => {
    const usual = x.daily ?? 6000;
    const days: GuardItem['days'] = [];
    for (let n = x.ran; n >= (x.status === 'active' ? 0 : 1); n -= 1) {
      const day = dayBefore(today, n);
      const maxMinor = x.changed !== null && n > x.changed.ago ? x.changed.before : usual;
      if (day >= from) days.push({ day, maxMinor });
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
    const spend = days
      .filter(({ day }) => day < today)
      .map(({ day, maxMinor }) => ({ itemId: id, day, minor: Math.floor(maxMinor * x.share) }));
    return { item: made, spend };
  });
}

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
    return fc
      .oneof(
        fc.tuple(item('c', today, from, at)),
        fc.tuple(item('c', today, from, at), item('d', today, from, at)),
      )
      .map((both) => ({
        ...rest,
        id,
        from,
        figuresReadAt: readAgo === null ? null : iso(at - readAgo * HOUR),
        spend: both.flatMap((m) => m.spend),
        spentBeforeMinor: before,
        items: both.map((m) => m.item),
      }));
  });
}

const bases = fc.constantFrom<ChangeBasis[]>(
  RUNNER,
  { kind: 'staff', requestId: 'r' },
  { kind: 'plan', planId: 'p', version: 1 },
  { kind: 'policy', policyKey: 'k', policyVersion: 1, day: '2027-01-16' },
  { kind: 'safety', cause: 'limit', at: '2027-01-16T12:00:00Z' },
);

export function changeIn(accounts: readonly GuardAccount[], now: string): fc.Arbitrary<Change> {
  const at = Date.parse(now);
  /** Made once per account: a list has up to ten changes. */
  const made = new Map<GuardAccount, fc.Arbitrary<Change>>();
  return fc.constantFrom(...accounts).chain((account) => {
    const known = made.get(account);
    if (known !== undefined) return known;
    const { id, platform, timeZone, items } = account;
    const objectId = fc.constantFrom(...items.map((one) => one.id));
    const endDay = fc.integer({ min: 1, max: 34 }).map((n) => addDays(localDayAt(at, timeZone), n));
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
    made.set(account, change);
    return change;
  });
}

/** `isPlain`: nothing in flight, and at most one budget change per item. */
export function guardInput(isPlain = false): fc.Arbitrary<GuardInput> {
  return fc
    .constantFrom(...NOWS)
    .chain((now) =>
      fc.tuple(
        fc.constant(now),
        fc
          .integer({ min: 1, max: 3 })
          .chain((n) =>
            fc.tuple(...['a', 'b', 'z'].slice(0, n).map((id) => accountOf(id, now, isPlain))),
          ),
      ),
    )
    .chain(([now, accounts]) => {
      const change = changeIn(accounts, now);
      return fc.record({
        now: fc.constant(now),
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
        accounts: fc.constant(accounts),
        inFlight: fc.array(change, { maxLength: isPlain ? 0 : 3 }),
        changes: fc.array(change, { minLength: 1, maxLength: 7 }),
        approved: fc.constantFrom<string[][]>([], ['k0'], ['k0', 'k2', 'k1']),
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
    for (const member of Object.values(value)) deepFreeze(member);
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

/** Adds the places of the numbers and texts under a value to `found`, all but the choices of words. */
function findLeaves(value: unknown, path: readonly string[], found: (readonly string[])[]): void {
  if (typeof value === 'number' || typeof value === 'string') {
    if (!WORDS.has(String(path.at(-1)))) found.push(path);
  } else if (typeof value === 'object' && value !== null) {
    const members = value as Record<string, unknown>;
    for (const key of Object.keys(members)) findLeaves(members[key], [...path, key], found);
  }
}

/**
 * A copy of plain data in which one object that stands in several places is one object again, as in that of
 * `structuredClone`, which takes longer.
 */
function copyOf<T>(value: T, made = new Map<unknown, unknown>()): T {
  if (typeof value !== 'object' || value === null) return value;
  const known = made.get(value);
  if (known !== undefined) return known as T;
  const copy: unknown[] | Record<string, unknown> = Array.isArray(value) ? [] : {};
  made.set(value, copy);
  for (const key of Object.keys(value)) {
    (copy as Record<string, unknown>)[key] = copyOf((value as Record<string, unknown>)[key], made);
  }
  return copy as T;
}

/** The input with the value at one place replaced by a broken one of its type. */
export function broken(input: GuardInput, pick: number, which: number): GuardInput {
  const copy = copyOf(input);
  const places: (readonly string[])[] = [];
  findLeaves(copy, [], places);
  const path = places[pick % places.length] as readonly string[];
  const last = path.at(-1) as string;
  let at = copy as unknown as Record<string, unknown>;
  for (const key of path.slice(0, -1)) at = at[key] as Record<string, unknown>;
  const list: unknown[] = typeof at[last] === 'number' ? NUMBERS : TEXTS;
  at[last] = list[which % list.length];
  return copy;
}
