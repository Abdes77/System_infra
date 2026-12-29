// The largest daily budgets that fit and the last day the funds pay for (design 14.5; Q41.124, Q41.125): what
// the planner and the runner ask before they send something to the guard.
//
// Nothing here says what a campaign costs: `spend.ts`, `item.ts`, `funds.ts` and `guard.ts` do, and this file
// asks them for one budget or one day after another. So the guard agrees with every answer to the unit.
import { addDays, firstDay, isDay, monthOf } from './calendar.ts';
import type { Change, ChangeAction } from './change.ts';
import { type AccountCosts, fundsNeeded } from './funds.ts';
import {
  type GuardAccount,
  type GuardInput,
  type GuardItem,
  type GuardReason,
  type Ledger,
  looksAfter,
  openLedger,
  raisingReasons,
  sumsOf,
  weigh,
} from './guard.ts';
import { itemAfter } from './item.ts';
import type { AdsPlatform } from './model.ts';
import {
  type AccountBook,
  type AccountCost,
  type AccountFigures,
  accountCost,
  endDayStartsAnew,
  MOST_DAYS_AHEAD,
  readAccount,
} from './spend.ts';

type StateInput = Omit<GuardInput, 'changes' | 'approved'>;

const isWhole = (minor: number): boolean => Number.isSafeInteger(minor) && minor >= 0;

/**
 * The largest whole number from `low` to `high` that fits, by halving; null when `low` does not. What it gives
 * was asked and fits, always. That no higher one does needs that all up to some number fit and none after it.
 */
function largest(low: number, high: number, fits: (n: number) => boolean): number | null {
  if (low > high || !fits(low)) return null;
  let [most, end] = [low, high];
  while (most < end) {
    const middle = end - Math.floor((end - most) / 2);
    if (fits(middle)) most = middle;
    else end = middle - 1;
  }
  return most;
}

// ---------- a campaign that does not run yet ----------

const ID = 'new';
const noonOf = (day: string): string => `${day}T12:00:00Z`;

/** A campaign that runs with this budget as long as an end day allows, and never ran before `day`. */
function startedOn(day: string, dailyMinor: number): GuardItem {
  return {
    id: ID,
    ours: true,
    status: 'active',
    dailyMinor,
    lifetimeLeftMinor: null,
    endDay: addDays(day, MOST_DAYS_AHEAD),
    days: [{ day, maxMinor: dailyMinor }],
    since: null,
    edits: [],
  };
}

/** What an account with one campaign can cost at noon of `day`, all figures just read. */
function figuresAtNoon(
  day: string,
  account: Pick<GuardAccount, 'platform' | 'limitMinor' | 'from' | 'spend'>,
  item: GuardItem,
): AccountFigures | null {
  const now = noonOf(day);
  const whole: GuardAccount = {
    ...account,
    id: ID,
    origin: 'managed',
    currency: 'USD',
    timeZone: 'UTC',
    mode: 'automatic',
    stopped: false,
    figuresReadAt: now,
    spentBeforeMinor: 0,
    items: [item],
  };
  return accountCost({ now, accounts: [whole], inFlight: [] }, whole).figures;
}

/**
 * The largest whole daily budget whose worst case fits this and next month, starting on `startDay`; 0: none.
 *
 * It is for a new campaign with an end day. At Google the end day of a campaign with this budget cannot be
 * moved, because a move starts the month anew: to plan one that runs on, ask `largestMovableDaily`. It knows
 * no other account: a start in the hours in which the tenant's accounts are in two months is held by the guard
 * (`total_cap`), whatever its budget. Nor does it look at the total, the funds or the platform's smallest budget.
 */
export function largestDaily(input: {
  platform: AdsPlatform;
  limitMinor: number;
  spentThisMonthMinor: number;
  startDay: string;
}): number {
  const { platform, limitMinor, spentThisMonthMinor, startDay } = input;
  // `isDay` first: the years an instant can have, and room for the days around them
  if (!isDay(startDay) || startDay < '1970' || startDay >= '9999') return 0;
  if (!isWhole(limitMinor) || !isWhole(spentThisMonthMinor)) return 0;
  const account = {
    platform,
    limitMinor,
    // it had no budget before, so the week the month begins in is known from its first day on
    from: addDays(firstDay(monthOf(startDay)), -7),
    spend: [{ itemId: 'others', day: startDay, minor: spentThisMonthMinor }],
  };
  const fits = (dailyMinor: number): boolean => {
    const figures = figuresAtNoon(startDay, account, startedOn(startDay, dailyMinor));
    return figures !== null && figures.minor <= limitMinor && figures.nextMinor <= limitMinor;
  };
  // the cost grows with the budget, as nothing was changed, and a day can cost at least one budget
  return largest(0, limitMinor, fits) ?? 0;
}

/** Any month of 31 days, the dearest to move an end day in. */
const LONG_MONTH = '2027-01';
/** Up to this day the end day can be moved in every month. */
const LAST_MOVE_BY = 28;

/** The figures of the days 1 to `days` of a campaign that spends all it may as early as it may. */
function greedySpend(
  platform: AdsPlatform,
  dailyMinor: number,
  days: number,
): GuardAccount['spend'] {
  const first = firstDay(LONG_MONTH);
  const account = { platform, limitMinor: null, from: first, spend: [] };
  // what one day and the whole month can cost, asked where nothing was spent yet
  const month = figuresAtNoon(first, account, startedOn(first, dailyMinor))?.minor ?? 0;
  const oneDay = { ...startedOn(first, dailyMinor), endDay: first };
  const day = figuresAtNoon(first, account, oneDay)?.minor ?? 0;
  return Array.from({ length: days }, (_, n) => ({
    itemId: ID,
    day: addDays(first, n),
    minor: Math.min(day, Math.max(0, month - n * day)),
  }));
}

/**
 * The daily budget to plan with for a new campaign whose end day will be moved on: the largest that is at most
 * `largestDaily` and leaves room in `limitMinor` to move the end day once a month, on any of the days 1 to
 * `moveBy` of every later month, whatever the campaign spent before in that month. 0 when `moveBy` is not a
 * whole number from 1 to 28. Where a moved end day starts nothing anew it is `largestDaily`.
 *
 * That holds for a campaign alone in its account whose budget is not changed in that month, and for a move early
 * enough on a day to work on the same day, 60 minutes on its way counted. The total and the funds are not looked
 * at. It knows no other account: a start or a move in the hours in which the tenant's accounts are in two months
 * is held by the guard.
 */
export function largestMovableDaily(input: {
  platform: AdsPlatform;
  limitMinor: number;
  spentThisMonthMinor: number;
  startDay: string;
  moveBy: number;
}): number {
  const { platform, limitMinor, moveBy } = input;
  if (!Number.isInteger(moveBy) || moveBy < 1 || moveBy > LAST_MOVE_BY) return 0;
  const most = largestDaily(input);
  if (!endDayStartsAnew(platform)) return most;

  const first = firstDay(LONG_MONTH);
  const fits = (dailyMinor: number): boolean => {
    const spend = greedySpend(platform, dailyMinor, moveBy - 1);
    for (let before = 0; before < moveBy; before += 1) {
      const day = addDays(first, before);
      const now = noonOf(day);
      const running = {
        ...startedOn(first, dailyMinor),
        days: Array.from({ length: before + 1 }, (_, n) => ({
          day: addDays(first, n),
          maxMinor: dailyMinor,
        })),
      };
      const moved = itemAfter(
        running,
        {
          kind: 'set_end_day',
          objectId: ID,
          fromDay: running.endDay,
          toDay: addDays(day, MOST_DAYS_AHEAD),
        },
        { sentAt: now, confirmedAt: now, platform, timeZone: 'UTC' },
      );
      const account = { platform, limitMinor, from: first, spend: spend.slice(0, before) };
      const figures = figuresAtNoon(day, account, moved);
      if (figures === null || figures.minor > limitMinor) return false;
    }
    return true;
  };
  return largest(0, most, fits) ?? 0;
}

// ---------- a campaign that is there ----------

/**
 * What stands against a budget here: the four caps and the funds, and whatever leaves nothing to compare them
 * with. The guard's other reasons say nothing of the amount.
 */
const AGAINST: ReadonlySet<GuardReason> = new Set<GuardReason>([
  'month_cap',
  'next_month_cap',
  'total_cap',
  'next_total_cap',
  'funds',
  'no_limit',
  'no_rate',
  'unknown_budget',
]);

/** The change raises nothing, or every amount is known and rule 6 finds no cap and not the funds. */
function fitsMoney(ledger: Ledger, change: Change): boolean {
  const weighed = weigh(ledger, change);
  if (!weighed.isRaising) return true;
  // an amount that is not known gives no cap reason
  if ([...weighed.costs.values()].some(({ figures }) => figures === null)) return false;
  const accounts = ledger.accounts.get(change.accountId) ?? [];
  const sums = sumsOf(ledger, weighed.costs, change.accountId);
  return !raisingReasons(ledger, accounts, weighed, sums).some((reason) => AGAINST.has(reason));
}

const changeOf = ({ id, platform }: GuardAccount, action: ChangeAction): Change => ({
  key: '',
  accountId: id,
  platform,
  action,
  basis: { kind: 'runner', day: '' },
  reason: { code: 'largest_budget', figures: {} },
});

/**
 * Where the budgets from 0 to `high` are cut into parts, the first number of each, the highest part first.
 *
 * In general an item costs more with a higher budget. The exception: after a change of the budget the platform
 * counts only the days left, but a budget equal to `since.previousMaxMinor` can stand for a change of the status,
 * so for it alone the whole week or month counts (Q41.111, 4d and 5d), and the next higher budget can cost less.
 * That is known of `itemAfter`: `previousMaxMinor` less the budget goes down, or is never below 0, as the budget
 * goes up; so the budgets for which it is over 0, 0, and below 0 are three parts, and inside each a higher budget
 * never costs less. A start in flight gives a second look of the item, and a change that may work only tomorrow
 * another one (Q41.119), and with each of them there are more cuts.
 *
 * The budget the item has is a part of its own: sent again it counts the whole week or month and a day more
 * (Q41.112), which can be dearer than the next higher one. `itemAfter` answers it by another rule, so the parts
 * below it and above it are looked for apart from it.
 */
function partsOf(
  { input: { now }, books }: Ledger,
  accountId: string,
  objectId: string,
  high: number,
): number[] {
  const starts = new Set([0]);
  const account = books.get(accountId)?.account;
  for (const item of account?.items ?? []) {
    if (account === undefined || item.id !== objectId) continue;
    const { platform, timeZone } = account;
    for (const status of [item.status, 'active'] as const) {
      const oversOf = (toMinor: number): number[] => {
        const action = { kind: 'set_budget', objectId, fromMinor: 0, toMinor } as const;
        const looks = looksAfter({ ...item, status, edits: [] }, action, {
          now,
          platform,
          timeZone,
        });
        return looks.map(({ since }) => (since?.previousMaxMinor ?? 0) - toMinor);
      };
      const present = item.dailyMinor ?? -1;
      for (const [low, end] of [
        [0, Math.min(present - 1, high)],
        [present + 1, high],
      ] as const) {
        for (const n of oversOf(0).keys()) {
          const over = (minor: number) => oversOf(minor)[n] as number;
          starts.add((largest(low, end, (minor) => over(minor) > 0) ?? low - 1) + 1);
          starts.add((largest(low, end, (minor) => over(minor) >= 0) ?? low - 1) + 1);
        }
      }
      starts.add(Math.max(present, 0));
      starts.add(present + 1);
    }
  }
  return [...starts].filter((start) => start <= high).sort((a, b) => b - a);
}

/**
 * The states there can be once the platform has confirmed the budget, one for each look of the item (Q41.119); of
 * a campaign that is only being made, the state with the budget sent.
 */
function withBudget(
  input: GuardInput,
  change: Change,
  toMinor: number,
  canRead: boolean,
): GuardInput[] {
  const { accountId, platform, action } = change;
  const { objectId } = action as Extract<ChangeAction, { kind: 'set_budget' }>;
  const account = input.accounts.find(({ id }) => id === accountId) as GuardAccount;
  if (!account.items.some(({ id }) => id === objectId)) {
    return [{ ...input, inFlight: [...input.inFlight, change] }];
  }
  const { timeZone } = account;
  // as in every account that can be read, one item has the id
  const item = account.items.find(({ id }) => id === objectId) as GuardItem;
  // `itemAfter` throws for a zone or an instant that is none
  const looks = canRead
    ? looksAfter(item, action, { now: input.now, platform, timeZone })
    : [{ ...item, dailyMinor: toMinor }];
  return looks.map((look) => {
    const items = account.items.map((one) => (one.id === objectId ? look : one));
    const accounts = input.accounts.map((one) => (one === account ? { ...account, items } : one));
    return { ...input, accounts };
  });
}

/**
 * The largest daily budget the item can be given now for which the guard finds none of the four caps and not
 * `funds`: one that raises nothing, or one for which all of them hold. 0 when there is none, and for an item
 * that is not found. It is never over the account's limit, unless the item has more already or is made with more.
 *
 * Without `endDay` the end day of a campaign at Google with this budget cannot be moved in the same month. With
 * it, both changes fit when they are made on one day: first the budget, and once that is confirmed the end day.
 * The answer with `endDay` can be lower than the largest, never higher, where the move raises nothing with a higher
 * budget only: seldom, for an item with a lifetime budget too, or at Google in the last 90 minutes of a day.
 *
 * While the tenant's accounts are in two months, the total of an account that is still in the older one is not
 * known, and the answer is the largest budget that raises nothing: often lower than the present one, and 0 at
 * Google after an uneven month. The caller changes and pauses nothing because of that answer, but asks again
 * when all accounts are in one month.
 *
 * Where no amount can be compared (a limit, a rate or a budget is missing, data are broken) it is also the
 * largest that raises nothing. The guard's other reasons are not looked at: a stop, the platform's smallest
 * budget, how often a budget may be changed, old figures, an end day too far ahead. A campaign that does not
 * run costs nothing, so its budget says nothing of whether it can be started.
 */
export function largestBudget(
  input: StateInput,
  accountId: string,
  objectId: string,
  endDay?: string,
): number {
  const whole: GuardInput = { ...input, changes: [], approved: [] };
  const ledger = openLedger(whole);
  const [account] = ledger.accounts.get(accountId) ?? [];
  if (account === undefined) return 0;
  const amount = (minor: number | null | undefined): number =>
    typeof minor === 'number' && isWhole(minor) ? minor : 0;
  const listed = account.items.find(({ id }) => id === objectId);
  const fromMinor = amount(listed?.dailyMinor);

  const budgetOf = (toMinor: number) =>
    changeOf(account, { kind: 'set_budget', objectId, fromMinor, toMinor });
  const { target } = weigh(ledger, budgetOf(0));
  if (target === null) return 0;
  // of a campaign that is only being made, the budget it is made with
  const made = listed ? [] : target.creates.map(({ campaign }) => amount(campaign.dailyMinor));
  const high = Math.max(fromMinor, amount(account.limitMinor), ...made);
  const canRead = ledger.books.has(accountId);
  const fits = (toMinor: number): boolean => {
    const change = budgetOf(toMinor);
    if (!fitsMoney(ledger, change)) return false;
    if (endDay === undefined) return true;
    const move = { kind: 'set_end_day', objectId, fromDay: null, toDay: endDay } as const;
    return withBudget(whole, change, toMinor, canRead).every((after) =>
      fitsMoney(openLedger(after), changeOf(account, move)),
    );
  };
  // The end day it has, sent again, brings an amount rounded up to a whole one, and that counts twice in the cost
  // (`previousMaxMinor`, Q41.112): of two budgets next to each other the higher one can cost a unit less. Among
  // the even ones alone, and among the odd ones, a higher budget never does, so each are looked for by themselves.
  const isSameEnd = endDay !== undefined && endDay === listed?.endDay;
  const step = isSameEnd && endDayStartsAnew(account.platform) ? 2 : 1;
  let last = high;
  for (const start of partsOf(ledger, accountId, objectId, high)) {
    let found = -1;
    for (let first = start; first < start + step; first += 1) {
      const n = largest(0, Math.floor((last - first) / step), (k) => fits(first + step * k));
      if (n !== null) found = Math.max(found, first + step * n);
    }
    if (found >= 0) return found;
    last = start - 1;
  }
  return 0;
}

// ---------- the days the funds pay for ----------

/** A managed account that can be read. */
interface Payer {
  account: GuardAccount;
  /** Ids of the items that are or may be active and whose end day is not past, campaigns in flight too. */
  running: ReadonlySet<string>;
}

function payerOf(account: GuardAccount, { items, today }: AccountBook): Payer {
  const isRunning = items.filter(({ states }) =>
    states.some(({ active, endDay }) => active && (endDay === null || endDay >= today)),
  );
  return { account, running: new Set(isRunning.map(({ id }) => id)) };
}

/** What the item may look like when it ends on `day`; the higher cost counts. */
function endingOn(now: string, { account, running }: Payer, item: GuardItem, day: string) {
  if (!running.has(item.id) || item.endDay === day) return [item];
  const { platform, timeZone } = account;
  // its end day has to be moved for that, and there this starts the month anew
  if (!endDayStartsAnew(platform)) return [{ ...item, endDay: day }];
  const move = {
    kind: 'set_end_day',
    objectId: item.id,
    fromDay: item.endDay,
    toDay: day,
  } as const;
  // a start in flight may have worked before the move, or not, and the move may work only tomorrow, as the guard
  // counts it
  const looks: GuardItem[] =
    item.status === 'active' ? [item] : [item, { ...item, status: 'active' }];
  return looks.flatMap((look) => looksAfter(look, move, { now, platform, timeZone }));
}

/** The changes in flight, with the campaigns among them that may run ending on `day`. */
function flyingUntil(inFlight: readonly Change[], { account, running }: Payer, day: string) {
  const listed = new Set(account.items.map(({ id }) => id));
  return inFlight.flatMap((change): Change[] => {
    const { accountId, action } = change;
    if (accountId !== account.id) return [];
    if (action.kind !== 'create_campaign' || action.endDay === day) return [change];
    const objectId = `${account.id}/${action.planKey}`;
    if (listed.has(objectId) || !running.has(objectId)) return [change];
    const made: Change = { ...change, action: { ...action, endDay: day } };
    if (!endDayStartsAnew(account.platform)) return [made];
    const move = { kind: 'set_end_day', objectId, fromDay: action.endDay, toDay: day } as const;
    return [made, { ...change, action: move }];
  });
}

/** What the account costs when everything that runs in it ends on `day`. */
function costUntil({ now, inFlight }: StateInput, payer: Payer, day: string): AccountCost {
  const flying = flyingUntil(inFlight, payer, day);
  const looks = payer.account.items.map((item) => endingOn(now, payer, item, day));
  const costWith = (items: GuardItem[]): AccountCost => {
    const account = { ...payer.account, items };
    return accountCost({ now, accounts: [account], inFlight: flying }, account);
  };
  const usual = looks.map(([look]) => look as GuardItem);
  const cost = costWith(usual);
  if (cost.figures === null) return cost;
  let { untilEndMinor } = cost.figures;
  for (const [n, [, ...others]] of looks.entries()) {
    let more = 0;
    for (const other of others) {
      const { figures } = costWith(usual.with(n, other));
      if (figures === null) return { figures, missing: ['malformed'] };
      more = Math.max(more, figures.untilEndMinor - cost.figures.untilEndMinor);
    }
    untilEndMinor += more;
  }
  return { figures: { ...cost.figures, untilEndMinor }, missing: [] };
}

/**
 * The last day, at most 35 days after today, whose worst case the funds pay for all managed items together; null: not even today.
 *
 * Today is the earliest of the managed accounts. Null as well without managed accounts, without funds, and when
 * the need is not known for another cause than a missing end day. A caller that wants the day for campaigns that
 * do not exist yet adds them as active items.
 *
 * Counted are all campaigns that run or may run, each ending on that day; at Google with what moving its end day
 * there now costs. The guard also counts that a move may fail: it refuses one while the campaigns can cost more
 * than the funds as they are. It judges one move after another, so it can refuse one campaign a later end day while
 * another still ends after the day given: first the moves to an earlier day, then, once they are confirmed, the
 * others. A campaign that ends on the day given already needs no move, and at Google a move to the same day can
 * cost more than was counted. On the other platforms it is not counted that a move to today may work only tomorrow:
 * nobody is given a later day by that, and the guard judges the move. Funds have no month, so it is no matter that
 * accounts may be in two of them.
 */
export function fundedUntil(input: Omit<GuardInput, 'changes' | 'approved'>): string | null {
  const { accounts, funds } = input;
  const managed = accounts.filter(({ origin }) => origin === 'managed');
  if (managed.length === 0 || funds === null || !isWhole(funds.receivedMinor)) return null;
  const payers: Payer[] = [];
  let today: string | null = null;
  for (const account of managed) {
    const book = readAccount(input, account);
    if (book === null) return null;
    payers.push(payerOf(account, book));
    const here = addDays(book.days[0] as string, book.today);
    if (today === null || here < today) today = here;
  }
  if (today === null) return null;
  // The need can fall from one day to the next: at Google the day that is the end day already costs no move.
  for (let ahead = MOST_DAYS_AHEAD; ahead >= 0; ahead -= 1) {
    const day = addDays(today, ahead);
    const costs: AccountCosts = new Map(
      payers.map((payer) => [payer.account.id, costUntil(input, payer, day)]),
    );
    const need = fundsNeeded({ accounts: managed, funds }, costs);
    if (typeof need === 'number' && need <= funds.receivedMinor) return day;
  }
  return null;
}
