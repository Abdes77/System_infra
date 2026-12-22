// The spending guard (design 14.5; Q41.116 to Q41.121): for each change whether it may be sent.
//
// No person approves changes, so this is the brake. A `Ledger` holds what may be true of every account at
// this moment: what is in flight, and every change allowed so far both as applied and as not applied.
// `weigh` says what one more change does to that, `judge` goes through the rules, and `count` adds the
// change when it is allowed. `spend.ts` works out what an item costs, `item.ts` what it is after a change
// and `funds.ts` the sums; there is no second formula here.
import { addDays, dayStart, isDay } from './calendar.ts';
import { CAPABILITIES } from './capabilities.ts';
import type { Change, ChangeAction } from './change.ts';
import { convertUp } from './convert.ts';
import {
  type AccountCosts,
  fundsNeeded,
  hasRate,
  type MonthTurn,
  monthTurn,
  type Totals,
  totalsFor,
} from './funds.ts';
import { itemAfter } from './item.ts';
import type { AccountOrigin, AdsPlatform } from './model.ts';
import {
  type AccountCost,
  accountCost,
  endDayStartsAnew,
  type ItemCost,
  itemCost,
  type NoFigures,
  readAccount,
  roundUp,
  type SpendRange,
} from './spend.ts';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** The furthest end day a raise may have, in days after the account's today (Q41.118). */
const MOST_DAYS_AHEAD = 35;
/** In the order of rule 6. */
const MONEY_REASONS: readonly GuardReason[] = [
  'month_cap',
  'next_month_cap',
  'total_cap',
  'next_total_cap',
  'funds',
];

export interface GuardItem {
  id: string;
  ours: boolean;
  status: 'active' | 'paused' | 'removed';
  /** null on an active item: unknown. */
  dailyMinor: number | null;
  lifetimeLeftMinor: number | null;
  endDay: string | null;
  /** Highest budget in force on each local day since `from`, today included; missing = 0. */
  days: { day: string; maxMinor: number }[];
  /** Last budget or status change this month; null: none. */
  since: { day: string; previousMaxMinor: number; endDayMoved?: true } | null;
  /** Budget edits in the last 24 hours (UTC instants). */
  edits: string[];
}

export interface GuardAccount {
  id: string;
  platform: AdsPlatform;
  origin: AccountOrigin;
  currency: string;
  timeZone: string;
  mode: 'suggest' | 'approve' | 'automatic';
  stopped: boolean;
  limitMinor: number | null;
  figuresReadAt: string | null;
  /** The earlier of the first of this month and the first day not settled. Rows below start here. */
  from: string;
  spend: { itemId: string; day: string; minor: number }[];
  /** Everything the account spent before `from`, since it exists. */
  spentBeforeMinor: number;
  items: GuardItem[];
}

export interface GuardInput {
  now: string;
  /** Any stop: tenant, platform, everything, breaker. */
  stopped: boolean;
  /** The tenant's budget. Rates: account currency to `currency`, decimal text. */
  total: { limitMinor: number | null; currency: string; rates: Readonly<Record<string, string>> };
  /** Advertising money ever received, with what we absorbed, less refunds and disputes. null: none. */
  funds: { receivedMinor: number; currency: string } | null;
  /** All managed accounts the tenant ever had, closed ones too (their spending counts against the funds), and the connected ones in use. */
  accounts: GuardAccount[];
  /** Changes sent whose outcome is not known. */
  inFlight: Change[];
  changes: Change[];
  /** Keys lifted by a staff approval. */
  approved: readonly string[];
}

/**
 * `total_cap` also holds a raise back whose month cannot be answered for: other accounts of the tenant have
 * left it already and what they spent in it is not in the input (Q41.118). Then `worstCase` is null; it
 * ends at the account's own midnight, at the latest 26 hours after the first one of the tenant's accounts.
 */
export type GuardReason =
  | 'stopped'
  | 'no_limit'
  | 'no_rate'
  | 'not_ours'
  | 'unknown_budget'
  | 'below_minimum'
  | 'edit_rate'
  | 'no_end_day'
  | 'no_figures'
  | 'month_cap'
  | 'next_month_cap'
  | 'total_cap'
  | 'next_total_cap'
  | 'funds'
  | 'not_lowering'
  | 'suggest_only'
  | 'mode_approve';

export interface WorstCase {
  accountMinor: number;
  accountNextMinor: number;
  totalMinor: number;
  totalNextMinor: number;
  /** All managed accounts, ever: spent and still possible. null without managed accounts. */
  fundsNeededMinor: number | null;
}

export interface GuardVerdict {
  key: string;
  verdict: 'allowed' | 'needs_approval' | 'refused' | 'suggested';
  reasons: GuardReason[];
  /** As if this change were applied; null when it cannot be computed. */
  worstCase: WorstCase | null;
}

// ---------- what is counted while judging (Q41.119) ----------

/** The most an item can cost in each range; `missing` says why a range has none. */
interface ItemFigures {
  ranges: Readonly<Record<SpendRange, ItemCost | null>>;
  missing: readonly NoFigures[];
}

const RANGES: readonly SpendRange[] = ['this', 'next', 'end'];
const MALFORMED: ItemFigures = {
  ranges: { this: null, next: null, end: null },
  missing: ['malformed'],
};
/**
 * The most looks one item may have. A list with one change of each kind makes less than 20; one that makes
 * more is not worked out, and counts as data that cannot be computed: nothing is raised on it.
 */
const MAX_VARIANTS = 256;
const NOTHING: ItemCost = { settled: 0n, open: 0n };
/** An item that is not there costs nothing. */
const NO_ITEM: ItemFigures = {
  ranges: { this: NOTHING, next: NOTHING, end: NOTHING },
  missing: [],
};
/** The changes that say what an item may spend. */
const SPENDING: ReadonlySet<ChangeAction['kind']> = new Set([
  'set_status',
  'set_budget',
  'set_end_day',
]);

/** One account that can be computed, with everything counted on it so far. */
interface Book {
  account: GuardAccount;
  /** The first day of the month the account is in. */
  monthStart: string;
  spend: ReadonlyMap<string, GuardAccount['spend']>;
  /**
   * What each listed item may look like: as it was, and after every selection of the changes counted as
   * applied. The higher cost counts per range.
   */
  variants: Map<string, readonly GuardItem[]>;
  /** The changes counted as in flight (Q41.113). */
  flying: Change[];
  figures: Map<string, ItemFigures>;
}

/** What the changes of a list are judged by. `count` adds an allowed one; nothing is ever taken out. */
export interface Ledger {
  input: GuardInput;
  /** The accounts of one id; more than one is malformed data (Q41.116). */
  accounts: ReadonlyMap<string, readonly GuardAccount[]>;
  /** Only the accounts that can be read. */
  books: ReadonlyMap<string, Book>;
  /** In flight or allowed, each with the id of its item in `objectId`. */
  counted: Change[];
  costs: AccountCosts;
  /** Null while all accounts are in one month; no change of the list has a part in it. */
  turn: MonthTurn | null;
}

/** The id under which the campaign of a create is counted (Q41.113); no `changeKey`. */
const createdId = (accountId: string, planKey: string): string => `${accountId}/${planKey}`;

/** The change with the id of its item in place of a plan key. */
function named(change: Change): Change {
  const { accountId, action } = change;
  if (action.kind !== 'set_status' || action.objectId !== null || action.planKey === null) {
    return change;
  }
  return { ...change, action: { ...action, objectId: createdId(accountId, action.planKey) } };
}

/** True when a change, `named`, says something of the item: its making, status, budget or end day. */
function isOn({ accountId, action }: Change, ofAccount: string, id: string): boolean {
  if (accountId !== ofAccount) return false;
  if (action.kind === 'create_campaign') return createdId(accountId, action.planKey) === id;
  return 'objectId' in action && action.objectId === id;
}

/** True for a change that starts the week or the month of the item anew. */
function startsAnew({ kind }: ChangeAction, platform: AdsPlatform): boolean {
  return kind === 'set_budget' || (kind === 'set_end_day' && endDayStartsAnew(platform));
}

const costOf = ({ settled, open }: ItemCost): bigint => settled + open;

/** The account with one item only, so that a change costs the work of one item and not of all. */
function onlyWith({ account, spend }: Book, id: string, items: GuardItem[]): GuardAccount {
  return { ...account, items, spend: spend.get(id) ?? [], spentBeforeMinor: 0 };
}

/** The higher of the costs of all variants, each with the changes in flight on the item. */
function figuresOf(
  now: string,
  book: Book,
  id: string,
  variants: readonly GuardItem[],
  flying: readonly Change[],
): ItemFigures {
  const inFlight = flying.filter((change) => isOn(change, book.account.id, id));
  const most: Record<SpendRange, ItemCost | null> = { this: null, next: null, end: null };
  const missing = new Set<NoFigures>();
  const looks = variants.length > 0 ? variants.map((item) => [item]) : [[]];
  for (const [n, items] of looks.entries()) {
    const account = onlyWith(book, id, items);
    const input = { now, accounts: [account], inFlight };
    const read = readAccount(input, account);
    if (read === null) return MALFORMED;
    const item = read.items.find((one) => one.id === id);
    if (item === undefined) continue;
    const costs = RANGES.map((range) => itemCost(read, item, range));
    if (costs.includes(null))
      for (const why of accountCost(input, account).missing) missing.add(why);
    for (const [i, range] of RANGES.entries()) {
      const cost = costs[i] ?? null;
      const before = most[range];
      if (n === 0) most[range] = cost;
      else if (before === null || cost === null) most[range] = null;
      else if (costOf(cost) > costOf(before)) most[range] = cost;
    }
  }
  return { ranges: most, missing: [...missing] };
}

/** The figures of an account from those of its items, as `accountCost` has them. */
function costOfItems(account: GuardAccount, items: Iterable<ItemFigures>): AccountCost {
  const missing = new Set<NoFigures>();
  let [minor, nextMinor, untilEndMinor] = [0n, 0n, 0n];
  let spentMinor = BigInt(account.spentBeforeMinor);
  for (const { ranges, missing: ofItem } of items) {
    for (const why of ofItem) missing.add(why);
    if (!ranges.this || !ranges.next || !ranges.end) continue;
    minor += roundUp(ranges.this.settled) + roundUp(ranges.this.open);
    nextMinor += roundUp(ranges.next.settled) + roundUp(ranges.next.open);
    untilEndMinor += roundUp(ranges.end.open);
    spentMinor += roundUp(ranges.end.settled);
  }
  if (missing.has('malformed')) return { figures: null, missing: ['malformed'] };
  if (missing.size > 0) return { figures: null, missing: [...missing] };
  const figures = {
    minor: Number(minor),
    nextMinor: Number(nextMinor),
    untilEndMinor: Number(untilEndMinor),
    spentMinor: Number(spentMinor),
  };
  if (!Object.values(figures).every(Number.isSafeInteger)) {
    return { figures: null, missing: ['malformed'] };
  }
  return { figures, missing: [] };
}

function groupBy<T>(list: readonly T[], keyOf: (one: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const one of list) {
    const group = groups.get(keyOf(one));
    if (group === undefined) groups.set(keyOf(one), [one]);
    else group.push(one);
  }
  return groups;
}

function openBook(input: GuardInput, account: GuardAccount, flying: Change[]): Book | null {
  const read = readAccount(input, account);
  if (read === null) return null;
  const book: Book = {
    account,
    monthStart: read.days[read.ranges.this.first] as string,
    spend: groupBy(account.spend, ({ itemId }) => itemId),
    // rule 4 reads the edits from the input; without them two variants that cost the same are one
    variants: new Map(account.items.map((item) => [item.id, [{ ...item, edits: [] }]])),
    flying,
    figures: new Map(),
  };
  for (const item of read.items) {
    const [month, next, end] = RANGES.map((range) => itemCost(read, item, range));
    book.figures.set(
      item.id,
      month && next && end
        ? { ranges: { this: month, next, end }, missing: [] }
        : figuresOf(input.now, book, item.id, book.variants.get(item.id) ?? [], flying),
    );
  }
  return book;
}

/** The present state with everything in flight, before a change is judged. */
export function openLedger(input: GuardInput): Ledger {
  const accounts = groupBy(input.accounts, ({ id }) => id);
  const counted = input.inFlight.map(named);
  const books = new Map<string, Book>();
  const costs = new Map<string, AccountCost>();
  for (const id of [...accounts.keys()].sort()) {
    const [account] = accounts.get(id) as [GuardAccount];
    const flying = counted.filter(({ accountId }) => accountId === id);
    const book = openBook(input, account, flying);
    if (book !== null) books.set(id, book);
    const cost = book && costOfItems(account, book.figures.values());
    costs.set(id, cost ?? { figures: null, missing: ['malformed'] });
  }
  const turn = monthTurn(input, new Map([...books].map(([id, book]) => [id, book.monthStart])));
  return { input, accounts, books, counted, costs, turn };
}

// ---------- one change ----------

/** The item a change names. */
interface Target {
  id: string;
  /** As the input lists it; none for a campaign that is only being made, two for malformed data. */
  items: readonly GuardItem[];
  /** The making of it, in flight or allowed earlier in the list. */
  creates: readonly Extract<ChangeAction, { kind: 'create_campaign' }>[];
  /** What is in flight or allowed on it. */
  counted: readonly Change[];
}

/** A change with what it does to the cost. */
export interface Weighed {
  change: Change;
  /** Null when it names no item, or one that is not found. */
  target: Target | null;
  isRaising: boolean;
  /** The figures of every account with the change counted, applied and not applied. */
  costs: AccountCosts;
  /** What `count` puts into the account's book; null when nothing changes there. */
  step:
    | (Pick<Book, 'flying'> & {
        id: string;
        variants: readonly GuardItem[];
        figures: ItemFigures;
      })
    | null;
}

/** Of campaigns only: an ad or a lead form that is being made may have the plan key of a campaign. */
function targetOf({ accounts, counted }: Ledger, { accountId, action }: Change): Target | null {
  if (!('objectId' in action)) return null;
  const isByKey = action.objectId === null;
  if (isByKey && (action.kind !== 'set_status' || action.planKey === null)) return null;
  const { objectId } = named({ accountId, action } as Change).action as { objectId: string };
  const on = counted.filter((change) => isOn(change, accountId, objectId));
  const creates = on.flatMap((change) =>
    change.action.kind === 'create_campaign' ? [change.action] : [],
  );
  const listed = (accounts.get(accountId) ?? []).flatMap(({ items }) =>
    items.filter(({ id }) => id === objectId),
  );
  if (creates.length === 0 && (isByKey || listed.length === 0)) return null;
  return { id: objectId, items: listed, creates, counted: on };
}

/** Every daily budget the item may have now: its own and each one in flight or allowed. */
function budgetsOf({ items, creates, counted }: Target): (number | null)[] {
  const own = items.length > 0 ? items.map((item) => item.dailyMinor) : [];
  const made = items.length > 0 ? [] : creates.map(({ campaign }) => campaign.dailyMinor);
  const sent = counted.flatMap(({ action }) =>
    action.kind === 'set_budget' ? [action.toMinor] : [],
  );
  return [...own, ...made, ...sent];
}

/** Every end day the item may have now. */
function endDaysOf({ items, creates, counted }: Target): (string | null)[] {
  const own = items.length > 0 ? items.map((item) => item.endDay) : creates.map((c) => c.endDay);
  const sent = counted.flatMap(({ action }) =>
    action.kind === 'set_end_day' ? [action.toDay] : [],
  );
  return [...own, ...sent];
}

/** The lowest daily budget the item may have now; null when its own is not known. */
function lowestBudget(target: Target): number | null {
  const budgets = budgetsOf(target);
  return budgets.includes(null) ? null : Math.min(...(budgets as number[]));
}

/** Both budgets are 0, whatever is in flight: an ad and the like (Q41.110). */
function isCostless(target: Target): boolean {
  const { items } = target;
  return (
    items.length > 0 &&
    items.every((item) => item.lifetimeLeftMinor === 0) &&
    budgetsOf(target).every((minor) => minor === 0)
  );
}

/** Higher in a range that can be computed, or no longer to be computed there. */
function costsMore(before: ItemFigures, after: ItemFigures): boolean {
  return RANGES.some((range) => {
    const [was, is] = [before.ranges[range], after.ranges[range]];
    return was !== null && (is === null || costOf(is) > costOf(was));
  });
}

/** The variants of an item, and those after the change; equal ones once. */
function withApplied(
  { input: { now, inFlight } }: Ledger,
  { account: { id: accountId, platform, timeZone } }: Book,
  id: string,
  variants: readonly GuardItem[],
  action: ChangeAction,
): GuardItem[] {
  const at = { sentAt: now, confirmedAt: now, platform, timeZone };
  // a start in flight may have worked before the change: then the old budget is in force on its day
  const mayRun = inFlight.map(named).some((change) => {
    const { action: sent } = change;
    return sent.kind === 'set_status' && sent.status === 'active' && isOn(change, accountId, id);
  });
  const all = new Map<string, GuardItem>();
  const add = (item: GuardItem) => {
    const { status, dailyMinor, endDay, days, since } = item;
    all.set(JSON.stringify([status, dailyMinor, endDay, days, since]), { ...item, edits: [] });
  };
  // in the order `itemAfter` keeps, or the number of looks would hang on the order of the input
  const inOrder = (a: { day: string }, b: { day: string }) => (a.day < b.day ? -1 : 1);
  for (const item of variants) add({ ...item, days: [...item.days].sort(inOrder) });
  for (const item of variants) {
    add(itemAfter(item, action, at));
    if (mayRun) add(itemAfter({ ...item, status: 'active' }, action, at));
  }
  return [...all.values()];
}

/** What the change does to the figures of its item, applied and not applied (Q41.119). */
function stepOf(ledger: Ledger, change: Change, target: Target | null): Weighed['step'] {
  const book = ledger.books.get(change.accountId);
  const { accountId, action } = change;
  if (book === undefined) return null;
  const isCreate = action.kind === 'create_campaign';
  if (!isCreate && (target === null || !SPENDING.has(action.kind))) return null;
  const id = isCreate ? createdId(accountId, action.planKey) : (target as Target).id;
  const variants = book.variants.get(id) ?? [];
  const sent = named(change);
  // a change that could not be worked out was counted, so what follows on it cannot be either
  if (book.figures.get(id) === MALFORMED) {
    return { id, variants, flying: [...book.flying, sent], figures: MALFORMED };
  }

  // amounts and days that are none
  const bare = onlyWith(book, '', []);
  const { now } = ledger.input;
  if (readAccount({ now, accounts: [bare], inFlight: [sent] }, bare) === null) {
    return { id, variants, flying: [...book.flying, sent], figures: MALFORMED };
  }

  const { platform } = book.account;
  // a second change that starts the week or the month anew counts as in flight too (Q41.119)
  const isSecond =
    startsAnew(action, platform) &&
    (target?.counted ?? []).some((earlier) => startsAnew(earlier.action, platform));
  const flying =
    isCreate || variants.length === 0 || isSecond ? [...book.flying, sent] : book.flying;
  const after =
    isCreate || variants.length === 0 ? variants : withApplied(ledger, book, id, variants, action);
  if (after.length > MAX_VARIANTS) return { id, variants, flying, figures: MALFORMED };
  return { id, variants: after, flying, figures: figuresOf(now, book, id, after, flying) };
}

/**
 * Which change is raising (Q41.120): a start of an item that is not costless; a budget over the lowest,
 * or an end day later than the earliest, that the item may have now; and either of the two when the item
 * costs more after it in some range, taken alone or with everything in flight and allowed. A create only
 * when it makes a campaign dearer that may be running already.
 */
function raises(
  { input: { now }, books }: Ledger,
  { accountId, action }: Change,
  target: Target | null,
  step: Weighed['step'],
): boolean {
  const book = books.get(accountId);
  const isDearer = step !== null && costsMore(book?.figures.get(step.id) ?? NO_ITEM, step.figures);
  if (action.kind === 'create_campaign') return isDearer && step.figures !== MALFORMED;
  if (action.kind === 'set_status') {
    const isLower = action.status === 'paused' || action.status === 'removed';
    return !isLower && (target === null || !isCostless(target));
  }
  if (action.kind !== 'set_budget' && action.kind !== 'set_end_day') return false;
  // not found, or an amount or a day that is none: nothing shows that it lowers
  if (target === null || step?.figures === MALFORMED) return true;
  if (action.kind === 'set_budget') {
    const lowest = lowestBudget(target);
    if (lowest === null || !(action.toMinor >= 0 && action.toMinor <= lowest)) return true;
  } else {
    const days = endDaysOf(target).filter((day) => day !== null);
    if (!isDay(action.toDay) || days.some((day) => action.toDay > day)) return true;
  }
  if (isDearer) return true;
  const [item] = target.items;
  if (book === undefined || step === null || item === undefined) return false;
  const { platform, timeZone } = book.account;
  const after = itemAfter(item, action, { sentAt: now, confirmedAt: now, platform, timeZone });
  const alone = (one: GuardItem) => figuresOf(now, book, step.id, [one], []);
  return costsMore(alone(item), alone(after));
}

/** What a change does with everything in flight and every change counted so far. */
export function weigh(ledger: Ledger, change: Change): Weighed {
  const target = targetOf(ledger, change);
  const step = stepOf(ledger, change, target);
  const isRaising = raises(ledger, change, target, step);
  const book = ledger.books.get(change.accountId);
  if (step === null || book === undefined) {
    return { change, target, isRaising, costs: ledger.costs, step };
  }
  const items = new Map(book.figures).set(step.id, step.figures);
  const cost = costOfItems(book.account, items.values());
  const costs = new Map(ledger.costs).set(change.accountId, cost);
  return { change, target, isRaising, costs, step };
}

/** Counts a change for all that are judged after it. */
export function count(ledger: Ledger, { change, costs, step }: Weighed): void {
  ledger.counted.push(named(change));
  ledger.costs = costs;
  const book = ledger.books.get(change.accountId);
  if (step === null || book === undefined) return;
  book.flying = step.flying;
  book.figures.set(step.id, step.figures);
  if (step.variants.length > 0) book.variants.set(step.id, step.variants);
}

// ---------- rule 4 ----------

/** One more budget edit would pass what the platform takes (Q41.117, 4). */
function isOverEditRate({ now }: GuardInput, platform: AdsPlatform, target: Target): boolean {
  const { maxBudgetEdits, perMinutes, gapSeconds } = CAPABILITIES[platform].edits;
  const at = Date.parse(now);
  const sent = target.counted.filter(({ action }) => action.kind === 'set_budget');
  const ages = [
    ...target.items.flatMap(({ edits }) => edits.map((edit) => at - Date.parse(edit))),
    ...sent.map(() => 0),
  ].filter((age) => age <= perMinutes * MINUTE_MS);
  return ages.length >= maxBudgetEdits || ages.some((age) => age < gapSeconds * 1000);
}

// ---------- rule 6 ----------

/** The account's `today`; null when `now`, the zone or another field of its own cannot be read. */
function todayOf(now: string, account: GuardAccount): string | null {
  const bare = { ...account, items: [], spend: [] };
  const book = readAccount({ now, accounts: [bare], inFlight: [] }, bare);
  return book && addDays(book.days[0] as string, book.today);
}

/**
 * The figures are more than 24 hours old, and something ran before today (Q41.118, `no_figures`). Never
 * read, they count from the end of the first day with a budget. True as well when that cannot be told
 * because the account's own fields are malformed: nothing shows that its figures are new.
 */
export function tooOld({ now }: Pick<GuardInput, 'now'>, account: GuardAccount): boolean {
  const today = todayOf(now, account);
  if (today === null) return true;
  let first: string | null = null;
  for (const { days } of account.items) {
    for (const { day, maxMinor } of days) {
      if (maxMinor > 0 && day < (first ?? today) && isDay(day)) first = day;
    }
  }
  if (first === null) return false;
  const { figuresReadAt, timeZone } = account;
  const readAt =
    figuresReadAt === null ? dayStart(addDays(first, 1), timeZone) : Date.parse(figuresReadAt);
  return Date.parse(now) - readAt > DAY_MS;
}

/** The smallest daily budget of a kind that is not known counts as the smallest of the platform. */
function smallestCents(platform: AdsPlatform, { creates }: Target): number {
  const { minDailyUsdCents } = CAPABILITIES[platform];
  const ofKinds = creates.flatMap(({ campaign }) => minDailyUsdCents[campaign.kind] ?? []);
  return ofKinds.length > 0 ? Math.max(...ofKinds) : Math.min(...Object.values(minDailyUsdCents));
}

/** The budget after the change is none, or under the platform's smallest where that can be told. */
function isBelowMinimum(
  { total }: GuardInput,
  { platform, currency }: GuardAccount,
  { action }: Change,
  target: Target,
): boolean {
  if (action.kind !== 'set_budget' && action.kind !== 'set_status') return false;
  const minor = action.kind === 'set_budget' ? action.toMinor : lowestBudget(target);
  if (minor === null) return false;
  if (minor <= 0) return true;
  const cents = smallestCents(platform, target);
  if (currency === 'USD') return minor < cents;
  if (total.currency !== 'USD') return false;
  // `convertUp` rounds towards the higher number, so of the negative amount it gives the exact one
  // rounded down; a whole number is over that exactly when it is over the exact amount
  const lowered = convertUp(-minor, currency, 'USD', total.rates[currency]);
  return lowered !== null && -lowered < cents;
}

/** No end day after the change, or one more than 35 days after the account's today. */
function lacksEndDay({ now }: GuardInput, account: GuardAccount, change: Change, target: Target) {
  const { action } = change;
  // a new end day takes the place of the item's own, not of one that is in flight
  const days =
    action.kind === 'set_end_day'
      ? [action.toDay, ...endDaysOf({ ...target, items: [], creates: [] })]
      : endDaysOf(target);
  if (days.includes(null)) return true;
  const today = todayOf(now, account);
  if (today === null) return false;
  const last = addDays(today, MOST_DAYS_AHEAD);
  return days.some((day) => day !== null && isDay(day) && day > last);
}

/** An amount that limits money: a whole number from 0 up. */
const isLimit = (minor: number): boolean => Number.isSafeInteger(minor) && minor >= 0;

/** The figures of all accounts together that one account is judged by, and why they are not known. */
export interface Sums extends Totals {
  need: ReturnType<typeof fundsNeeded>;
}

export function sumsOf({ input, turn }: Ledger, costs: AccountCosts, accountId: string): Sums {
  return { ...totalsFor(input, costs, turn, accountId), need: fundsNeeded(input, costs) };
}

/**
 * The four caps and the funds, in this order, for the state of `costs`: what stands against more spending
 * in `account`. An amount that is not known gives no cap reason; an unknown need is over the funds.
 */
export function moneyReasons(
  { total, funds }: GuardInput,
  account: GuardAccount,
  costs: AccountCosts,
  { month, next, need }: Sums,
): GuardReason[] {
  const figures = costs.get(account.id)?.figures;
  const isOver = (minor: number | null | undefined, limit: number | null) =>
    typeof minor === 'number' && limit !== null && isLimit(limit) && minor > limit;
  const reasons: GuardReason[] = [];
  if (isOver(figures?.minor, account.limitMinor)) reasons.push('month_cap');
  if (isOver(figures?.nextMinor, account.limitMinor)) reasons.push('next_month_cap');
  if (isOver(month, total.limitMinor)) reasons.push('total_cap');
  if (isOver(next, total.limitMinor)) reasons.push('next_total_cap');
  if (account.origin === 'managed') {
    const isPaid =
      funds !== null &&
      isLimit(funds.receivedMinor) &&
      typeof need === 'number' &&
      need <= funds.receivedMinor;
    if (!isPaid) reasons.push('funds');
  }
  return reasons;
}

function canReadApproved({ approved }: GuardInput): boolean {
  return Array.isArray(approved) && approved.every((key) => typeof key === 'string');
}

/** A limit, the money received or the approvals cannot be read; nothing may be raised on them. */
function isUnreadable(input: GuardInput): boolean {
  const { total, funds } = input;
  return (
    (total.limitMinor !== null && !isLimit(total.limitMinor)) ||
    (funds !== null && !isLimit(funds.receivedMinor)) ||
    !canReadApproved(input)
  );
}

/** With the change counted, its item can still cost something this month, or nobody knows what. */
function canCostNow({ step }: Weighed): boolean {
  const cost = step?.figures.ranges.this;
  return cost === null || (cost !== undefined && cost.open > 0n);
}

/** Every reason of rule 6 that stands against a raising change, in the order of Q41.117. */
export function raisingReasons(
  input: GuardInput,
  accounts: readonly GuardAccount[],
  weighed: Weighed,
  sums: Sums,
): GuardReason[] {
  const { change, target, costs } = weighed;
  const isMissing = (...whys: NoFigures[]) =>
    [...costs.values()].some(({ missing }) => missing.some((why) => whys.includes(why)));
  const isAny = (holds: (account: GuardAccount) => boolean) => accounts.some(holds);
  const money = new Set(accounts.flatMap((account) => moneyReasons(input, account, costs, sums)));
  // a month that others have left has no total to compare with (Q41.114), so nothing more is spent in it
  if (sums.isLeft && input.total.limitMinor !== null && canCostNow(weighed)) money.add('total_cap');

  const isUnknownBudget =
    change.action.kind === 'set_budget' && target?.items.some((item) => item.dailyMinor === null);
  const isFound = (holds: (account: GuardAccount, found: Target) => boolean) =>
    target !== null && isAny((account) => holds(account, target));
  const reasons: [GuardReason, boolean | undefined][] = [
    ['no_limit', input.total.limitMinor === null || isAny((a) => a.limitMinor === null)],
    ['no_rate', isAny((a) => !hasRate(input, a.currency)) || sums.lacksRate],
    ['below_minimum', isFound((a, found) => isBelowMinimum(input, a, change, found))],
    [
      'unknown_budget',
      isMissing('malformed', 'unknown_budget') ||
        sums.isTooLarge ||
        isUnreadable(input) ||
        isUnknownBudget,
    ],
    [
      'no_end_day',
      isMissing('no_end_day') || isFound((a, found) => lacksEndDay(input, a, change, found)),
    ],
    ['no_figures', isAny((a) => todayOf(input.now, a) !== null && tooOld(input, a))],
  ];
  const given = reasons.filter(([, holds]) => holds).map(([reason]) => reason);
  return [...given, ...MONEY_REASONS.filter((reason) => money.has(reason))];
}

// ---------- the rules ----------

type Answer = Pick<GuardVerdict, 'verdict' | 'reasons'>;

const ALLOWED: Answer = { verdict: 'allowed', reasons: [] };
const refused = (...reasons: GuardReason[]): Answer => ({ verdict: 'refused', reasons });

/** The rules of Q41.117, in order; the first that answers ends it. */
function judge(ledger: Ledger, weighed: Weighed, sums: Sums): Answer {
  const { input } = ledger;
  const { change, target, isRaising } = weighed;
  const { accountId, action, basis, key } = change;
  const accounts = ledger.accounts.get(accountId) ?? [];
  const isPause =
    action.kind === 'set_status' && (action.status === 'paused' || action.status === 'removed');
  const isLowering =
    isPause || ((action.kind === 'set_budget' || action.kind === 'set_end_day') && !isRaising);

  // 1
  if (basis.kind === 'safety') return isLowering ? ALLOWED : refused('not_lowering');
  // 2
  const isStopped = input.stopped || accounts.some((account) => account.stopped);
  if (isStopped && !isLowering) return refused('stopped');
  // 3
  const isMissing = 'objectId' in action && target === null;
  const isOthers = target !== null && target.items.length > 0 && !target.items.some((i) => i.ours);
  const isTheirCap =
    action.kind === 'set_account_cap' && accounts.some(({ origin }) => origin === 'connected');
  if (accounts.length === 0 || isMissing || isOthers || isTheirCap) return refused('not_ours');
  // 4
  if (action.kind === 'set_budget' && target !== null) {
    const lowest = lowestBudget(target);
    const isUp = lowest !== null && action.toMinor > lowest;
    if (isUp && accounts.some(({ platform }) => isOverEditRate(input, platform, target))) {
      return refused('edit_rate');
    }
  }
  // 5 and 6
  if (isRaising) {
    const reasons = raisingReasons(input, accounts, weighed, sums);
    if (reasons.length > 0) return refused(...reasons);
  }
  // 7
  if (basis.kind === 'staff' || basis.kind === 'runner') return ALLOWED;
  const modes = accounts.map(({ mode }) => mode);
  if (modes.includes('suggest')) return { verdict: 'suggested', reasons: ['suggest_only'] };
  if (modes.includes('approve') && !(canReadApproved(input) && input.approved.includes(key))) {
    return { verdict: 'needs_approval', reasons: ['mode_approve'] };
  }
  return ALLOWED;
}

/** The figures of a verdict; null when one of them is not known. */
function worstCaseOf(costs: AccountCosts, accountId: string, sums: Sums): WorstCase | null {
  const figures = costs.get(accountId)?.figures;
  const { month, next, need } = sums;
  if (!figures || month === null || next === null || need === 'unknown') return null;
  return {
    accountMinor: figures.minor,
    accountNextMinor: figures.nextMinor,
    totalMinor: month,
    totalNextMinor: next,
    fundsNeededMinor: need === 'none' ? null : need,
  };
}

/**
 * For each change, in the order given, whether it may be sent (design 4.3; Q41.116 to Q41.121). A change
 * that could pass the account's limit, the total or the funds is refused, and nobody can lift that. Never
 * throws; bad data refuse every raise and hold no pause back.
 *
 * At a month end, from the first midnight of the tenant's accounts to the last, a raise in an account that is
 * still in the older month is held back when it can cost anything in it: `refused` with `total_cap` and
 * `worstCase` null, because what the other accounts spent in that month is not known any more. It can be
 * asked again once the account has passed its own midnight. A pause and everything that raises nothing
 * pass, also with `worstCase` null.
 */
export function guardChanges(input: GuardInput): GuardVerdict[] {
  const ledger = openLedger(input);
  return input.changes.map((change) => {
    const weighed = weigh(ledger, change);
    const sums = sumsOf(ledger, weighed.costs, change.accountId);
    const { verdict, reasons } = judge(ledger, weighed, sums);
    if (verdict === 'allowed') count(ledger, weighed);
    const worst = worstCaseOf(weighed.costs, change.accountId, sums);
    return { key: change.key, verdict, reasons: [...reasons], worstCase: worst };
  });
}
