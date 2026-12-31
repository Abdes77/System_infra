// Small states for `largestBudget` and `fundedUntil`: one or two accounts with budgets of a few minor units, so
// that every budget up to the limit can be tried. Everything is in euros, or such budgets would be under the
// smallest one of the platforms. Rows, `since` and figures agree with each other, as `itemAfter` keeps them.
import * as fc from 'fast-check';
import { addDays, firstDay, localDayAt, monthOf } from '../src/calendar.ts';
import { CAPABILITIES } from '../src/capabilities.ts';
import type { Change, ChangeAction } from '../src/change.ts';
import {
  decide,
  type GuardAccount,
  type GuardInput,
  type GuardItem,
  type GuardReason,
  type GuardVerdict,
  guardChanges,
  openLedger,
} from '../src/guard.ts';
import { itemAfter } from '../src/item.ts';
import { changeOf, createOf } from './guard-inputs.ts';
import { iso } from './iso.ts';
import { PLATFORMS } from './spend-items.ts';

export type StateInput = Omit<GuardInput, 'changes' | 'approved'>;

/** `from` as Q41.110 has it when the figures were read at `readAt`, in UTC and at noon or later. */
export function fromOf(platform: GuardAccount['platform'], today: string): string {
  const { settleHours } = CAPABILITIES[platform].spend;
  const first = firstDay(monthOf(today));
  const notSettled = addDays(today, -settleHours / 24 - 1);
  return [first, notSettled].sort()[0] as string;
}

// ---------- asking the guard ----------

export const MONEY: readonly GuardReason[] = [
  'month_cap',
  'next_month_cap',
  'total_cap',
  'next_total_cap',
  'funds',
];

export function answerTo(input: StateInput, change: Change): GuardVerdict {
  const [verdict] = guardChanges({ ...input, changes: [change], approved: [] });
  return verdict as GuardVerdict;
}

/** The caps and the funds that the guard finds for one change; more budget edits than allowed hide none. */
export function moneyAgainst(input: StateInput, change: Change): GuardReason[] {
  return capsIn(input, change, answerTo(input, change));
}

function capsIn(
  input: StateInput,
  change: Change,
  { reasons, worstCase }: GuardVerdict,
): GuardReason[] {
  if (reasons[0] !== 'edit_rate') return reasons.filter((reason) => MONEY.includes(reason));
  // only a raise has this reason; its figures are in the verdict
  if (worstCase === null) throw new Error('a raise that cannot be compared with the limits');
  const account = input.accounts.find(({ id }) => id === change.accountId) as GuardAccount;
  const [own, total] = [account.limitMinor ?? 0, input.total.limitMinor ?? 0];
  const over: [GuardReason, boolean][] = [
    ['month_cap', worstCase.accountMinor > own],
    ['next_month_cap', worstCase.accountNextMinor > own],
    ['total_cap', worstCase.totalMinor > total],
    ['next_total_cap', worstCase.totalNextMinor > total],
    [
      'funds',
      account.origin === 'managed' &&
        (worstCase.fundsNeededMinor ?? 0) > (input.funds?.receivedMinor ?? 0),
    ],
  ];
  return over.filter(([, holds]) => holds).map(([reason]) => reason);
}

const accountIn = (input: StateInput, id: string): GuardAccount =>
  input.accounts.find((account) => account.id === id) as GuardAccount;

export function budgetChange(input: StateInput, accountId: string, toMinor: number, id = 'c') {
  const action = { kind: 'set_budget', objectId: id, fromMinor: 1, toMinor } as const;
  return changeOf(accountId, action, { platform: accountIn(input, accountId).platform });
}

export function endDayChange(input: StateInput, accountId: string, toDay: string, id = 'c') {
  const action = { kind: 'set_end_day', objectId: id, fromDay: null, toDay } as const;
  return changeOf(accountId, action, { platform: accountIn(input, accountId).platform });
}

/** The state after one change of a listed item, sent now, at the platform `way` minutes later. */
export function afterChange(input: StateInput, { accountId, action }: Change, way = 0): StateInput {
  const confirmedAt = iso(Date.parse(input.now) + way * 60_000);
  const accounts = input.accounts.map((account) => {
    if (account.id !== accountId) return account;
    const { platform, timeZone } = account;
    const at = { sentAt: input.now, confirmedAt, platform, timeZone };
    const items = account.items.map((item) =>
      'objectId' in action && item.id === action.objectId ? itemAfter(item, action, at) : item,
    );
    return { ...account, items };
  });
  return { ...input, accounts };
}

/** Whether each budget fits without a word on the end day, by the text of the state: two tests ask of the same states. */
const alone = new Map<string, readonly boolean[]>();

/**
 * The state is opened once for all budgets (`decide` counts nothing in it); one in the middle, asked after the lower
 * ones, and the highest are asked of `guardChanges` too, which opens it anew.
 */
function everyAlone(input: StateInput, accountId: string): readonly boolean[] {
  const text = `${accountId} ${JSON.stringify(input)}`;
  const known = alone.get(text);
  if (known !== undefined) return known;
  const { limitMinor, items } = accountIn(input, accountId);
  const present = items.find(({ id }) => id === 'c')?.dailyMinor ?? 0;
  const highest = Math.max(limitMinor ?? 0, present);
  const ledger = openLedger({ ...input, changes: [], approved: [] });
  const fits = Array.from({ length: highest + 1 }, (_, minor) => {
    const change = budgetChange(input, accountId, minor);
    const { verdict } = decide(ledger, change);
    if (minor === highest || minor === highest >> 1) {
      const [asked, anew] = [verdict, answerTo(input, change)].map((one) => JSON.stringify(one));
      if (asked !== anew) throw new Error(`${asked} beside other budgets, alone ${anew}`);
    }
    return capsIn(input, change, verdict).length === 0;
  });
  alone.set(text, fits);
  return fits;
}

/** For each budget from 0 up to the limit, or to the present one if that is higher, whether it fits. */
export function everyBudget(input: StateInput, accountId: string, endDay?: string): boolean[] {
  return everyAlone(input, accountId).map((isAlone, minor) => {
    if (!isAlone || endDay === undefined) return isAlone;
    // both looks of Q41.119; most of the time they are one
    const change = budgetChange(input, accountId, minor);
    const looks = [0, 60].map((way) => afterChange(input, change, way));
    const texts = looks.map(({ accounts }) => JSON.stringify(accounts));
    const others = texts[0] === texts[1] ? looks.slice(1) : looks;
    return others.every(
      (after) => moneyAgainst(after, endDayChange(after, accountId, endDay)).length === 0,
    );
  });
}

// ---------- generated states ----------

const small = fc.integer({ min: 1, max: 9 });

const itemParts = fc.record({
  status: fc.constantFrom(
    'active' as const,
    'active' as const,
    'active' as const,
    'paused' as const,
  ),
  daily: small,
  lifetime: fc.oneof(
    { weight: 12, arbitrary: fc.constant(null) },
    { weight: 1, arbitrary: fc.integer({ min: 0, max: 200 }) },
  ),
  end: fc.integer({ min: 0, max: 34 }),
  ran: fc.integer({ min: 0, max: 33 }),
  // twice the budget on early days is E4, after which a small cut costs more
  share: fc.constantFrom(0, 0.5, 1, 2, 2),
  spentFor: fc.constantFrom(5, 15, 40),
  changed: fc.option(fc.record({ ago: fc.constantFrom(0, 0, 0, 1, 3, 9), before: small }), {
    freq: 2,
  }),
  // `since` of a budget that was the same, or none, stands for a change of the status
  previous: fc.constantFrom('before', 'before', 'same', 'none'),
  moved: fc.boolean(),
});
type ItemParts = typeof itemParts extends fc.Arbitrary<infer T> ? T : never;

function itemOf(x: ItemParts, id: string, today: string, from: string, isManaged: boolean) {
  const days: GuardItem['days'] = [];
  const spend: GuardAccount['spend'] = [];
  for (let n = x.ran; n >= (x.status === 'active' ? 0 : 1); n -= 1) {
    const day = addDays(today, -n);
    if (day < from) continue;
    let maxMinor = x.daily;
    if (x.changed !== null && n > x.changed.ago) maxMinor = x.changed.before;
    if (x.changed !== null && n === x.changed.ago) {
      maxMinor = Math.max(x.changed.before, x.daily);
    }
    days.push({ day, maxMinor });
    if (n > 0 && x.ran - n < x.spentFor) {
      spend.push({ itemId: id, day, minor: Math.floor(maxMinor * x.share) });
    }
  }
  const previous = { before: x.changed?.before ?? 0, same: x.daily, none: 0 }[x.previous];
  const item: GuardItem = {
    id,
    ours: true,
    status: x.status,
    dailyMinor: x.daily,
    lifetimeLeftMinor: x.lifetime,
    endDay: isManaged || x.end > 3 ? addDays(today, x.end) : null,
    days,
    since:
      x.changed !== null && x.changed.ago <= x.ran
        ? {
            day: addDays(today, -x.changed.ago),
            previousMaxMinor: previous,
            ...(x.moved ? { endDayMoved: true as const } : {}),
          }
        : null,
    edits: [],
  };
  return { item, spend };
}

const NOWS = [
  '2027-01-02T12:00:00Z',
  '2027-01-16T12:00:00Z',
  '2027-01-27T12:00:00Z',
  '2027-01-29T12:00:00Z',
  '2027-01-10T23:45:00Z',
  '2027-02-24T12:00:00Z',
  '2027-02-28T23:40:00Z',
  '2027-03-29T12:00:00Z',
];
/** Some account has left the month, and Amsterdam or New York is still in it. */
export const TURNS = ['2027-01-31T23:30:00Z', '2027-02-01T03:00:00Z', '2027-04-30T22:30:00Z'];

const accountParts = fc.record({
  platform: fc.constantFrom('google' as const, 'google' as const, 'meta' as const, ...PLATFORMS),
  origin: fc.constantFrom('managed' as const, 'connected' as const),
  limitMinor: fc.integer({ min: 20, max: 300 }),
  items: fc.oneof(
    { weight: 3, arbitrary: fc.tuple(itemParts) },
    { weight: 1, arbitrary: fc.tuple(itemParts, itemParts) },
  ),
  isNew: fc.boolean(),
});

const flight = fc.oneof(
  fc.record({ kind: fc.constant('start' as const) }),
  fc.record({ kind: fc.constant('end' as const), ahead: fc.integer({ min: 0, max: 34 }) }),
  fc.record({ kind: fc.constant('create' as const), minor: small }),
);
const budgetInFlight = fc.record({ kind: fc.constant('budget' as const), minor: small });
/** None with a budget where a month can lack its total: `edit_rate` would hide what that does. */
const flightsOf = (isTurn: boolean) =>
  fc.array(isTurn ? flight : fc.oneof({ weight: 3, arbitrary: flight }, budgetInFlight), {
    minLength: 1,
    maxLength: 2,
  });

/** The first account is `a`, and the item that is asked about `c` in it. */
export function smallState(isTurn = false): fc.Arbitrary<StateInput> {
  return fc
    .record({
      now: fc.constantFrom(...(isTurn ? TURNS : NOWS)),
      accounts: isTurn
        ? fc.tuple(accountParts, accountParts)
        : fc.oneof(
            { weight: 3, arbitrary: fc.tuple(accountParts) },
            { weight: 1, arbitrary: fc.tuple(accountParts, accountParts) },
          ),
      isLater: fc.boolean(),
      total: fc.integer({ min: 40, max: 500 }),
      funds: fc.integer({ min: 40, max: 900 }),
      isCalm: fc.boolean(),
      flights: flightsOf(isTurn),
    })
    .map(({ now, accounts: made, isLater, total, funds, isCalm, flights: some }) => {
      const at = Date.parse(now);
      const flights = isCalm ? [] : some;
      const zones = isTurn
        ? ['America/New_York', 'Europe/Amsterdam']
        : ['UTC', 'Atlantic/Reykjavik'];
      if (isTurn && isLater) zones.reverse();
      const accounts = made.map((x, n): GuardAccount => {
        const timeZone = zones[n] as string;
        const today = localDayAt(at, timeZone);
        const from = fromOf(x.platform, today);
        const parts = x.items.map((one, k) =>
          itemOf(one, k === 0 ? 'c' : 'd', today, from, x.origin === 'managed'),
        );
        const first = firstDay(monthOf(today));
        const isNew = isTurn && n === 1 && x.isNew;
        return {
          id: n === 0 ? 'a' : 'b',
          platform: x.platform,
          origin: x.origin,
          currency: 'EUR',
          timeZone,
          mode: 'automatic',
          stopped: false,
          limitMinor: x.limitMinor,
          figuresReadAt: now,
          from,
          spend: isNew ? [] : parts.flatMap((part) => part.spend),
          spentBeforeMinor: 0,
          items: parts.map(({ item }) =>
            isNew ? { ...item, days: item.days.filter(({ day }) => day >= first) } : item,
          ),
        };
      });
      const { platform, timeZone } = accounts[0] as GuardAccount;
      const day = (n: number) => addDays(localDayAt(at, timeZone), n);
      const actionOf = (one: (typeof flights)[number]): ChangeAction => {
        if (one.kind === 'start') {
          return { kind: 'set_status', objectId: 'c', planKey: null, status: 'active' };
        }
        if (one.kind === 'create') return createOf('c1', one.minor, day(9), platform);
        if (one.kind === 'end') {
          return { kind: 'set_end_day', objectId: 'c', fromDay: null, toDay: day(one.ahead) };
        }
        return { kind: 'set_budget', objectId: 'c', fromMinor: 1, toMinor: one.minor };
      };
      return {
        now,
        stopped: false,
        total: { limitMinor: total, currency: 'EUR', rates: {} },
        funds: { receivedMinor: funds, currency: 'EUR' },
        accounts,
        inFlight: flights.map((one, n) => changeOf('a', actionOf(one), { platform, key: `f${n}` })),
      };
    });
}

/**
 * One campaign at a platform that counts a changed budget for the days left, over 0 to 5 budgets a day before it,
 * with the limit at what a budget a little over `previousMaxMinor` costs: for a budget equal to that the whole
 * week or month counts, so it does not fit while a higher one does (TADKS10). Without `since` it is E3 and E4.
 */
export function jumpState(): fc.Arbitrary<StateInput> {
  return fc
    .record({
      platform: fc.constantFrom('google' as const, 'google' as const, 'microsoft' as const),
      origin: fc.constantFrom('managed' as const, 'connected' as const),
      date: fc.integer({ min: 8, max: 24 }),
      previous: fc.integer({ min: 2, max: 5 }),
      cut: fc.integer({ min: 0, max: 3 }),
      share: fc.constantFrom(1, 2, 2),
      above: fc.integer({ min: 1, max: 2 }),
      isTotal: fc.boolean(),
      isStarting: fc.boolean(),
    })
    .map((x) => {
      const today = addDays('2027-01-01', x.date - 1);
      const from = fromOf(x.platform, today);
      const days: GuardItem['days'] = [];
      const spend: GuardAccount['spend'] = [];
      // up to 30 budgets, as much as a month can bring
      let left = 30 * x.previous;
      for (let day = '2027-01-01'; day <= today; day = addDays(day, 1)) {
        days.push({ day, maxMinor: x.previous });
        const minor = Math.min(left, x.share * x.previous);
        left -= minor;
        if (day !== today) spend.push({ itemId: 'c', day, minor });
      }
      const now = `${today}T12:00:00Z`;
      const isCut = x.cut > 0 && x.cut < x.previous;
      const item: GuardItem = {
        id: 'c',
        ours: true,
        status: 'active',
        dailyMinor: isCut ? x.previous - x.cut : x.previous,
        lifetimeLeftMinor: null,
        endDay: addDays(today, 30),
        days,
        since: isCut ? { day: today, previousMaxMinor: x.previous } : null,
        edits: [],
      };
      const account: GuardAccount = {
        id: 'a',
        platform: x.platform,
        origin: x.origin,
        currency: 'EUR',
        timeZone: 'UTC',
        mode: 'automatic',
        stopped: false,
        limitMinor: 100_000,
        figuresReadAt: now,
        from,
        spend,
        spentBeforeMinor: 0,
        items: [item],
      };
      const start = { kind: 'set_status', objectId: 'c', planKey: null, status: 'active' } as const;
      const open: StateInput = {
        now,
        stopped: false,
        total: { limitMinor: 100_000, currency: 'EUR', rates: {} },
        funds: { receivedMinor: 100_000, currency: 'EUR' },
        accounts: [account],
        inFlight: x.isStarting ? [changeOf('a', start, { platform: x.platform })] : [],
      };
      const higher = answerTo(open, budgetChange(open, 'a', x.previous + x.above)).worstCase;
      const limit = Math.max(higher?.accountMinor ?? 0, higher?.accountNextMinor ?? 0);
      // the higher one of the two limits is still low enough to try every budget
      const [own, total] = x.isTotal ? [limit + 40, limit] : [limit, limit + 40];
      return {
        ...open,
        total: { ...open.total, limitMinor: total },
        accounts: [{ ...account, limitMinor: own }],
      };
    });
}
