// The spending guard (design 14.5; Q41.116 to Q41.121): for each change whether it may be sent.
//
// No person approves changes, so this is the brake. A `Ledger` holds what may be true of every account at
// this moment: what is in flight, and every change allowed so far both as applied and as not applied.
// `weigh` says what one more change does to that, `judge` goes through the rules, and `count` adds the
// change when it is allowed. `spend.ts` works out what an item costs, `item.ts` what it is after a change
// and `funds.ts` the sums; there is no second formula here.
import { addDays, dayStart, firstDay, isDay, localDayAt, monthOf, weekStart } from './calendar.ts';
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
  type AccountBook,
  type AccountCost,
  type AccountFigures,
  dearestNext,
  endDayStartsAnew,
  hasPeriod,
  type ItemBook,
  type ItemCost,
  isPlatform,
  isSoundChange,
  itemCost,
  lacking,
  MOST,
  MOST_DAYS_AHEAD,
  type NoFigures,
  readAccount,
  readItem,
  roundUp,
  type SpendRange,
  WAY_MINUTES,
} from './spend.ts';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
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

/** What a change does to spending; `spendEffect` says which. */
export type SpendEffect = 'lowers' | 'raises' | 'neither';

// ---------- what is counted while judging (Q41.119) ----------

/** `next` counts as the dearest month (Q41.119); `nextAsItIs` is what the real next month can cost. */
type JudgedRange = SpendRange | 'nextAsItIs';

/** The most an item can cost in each range; `missing` says why a range has none. */
interface ItemFigures {
  ranges: Readonly<Record<JudgedRange, ItemCost | null>>;
  /** The members of `AccountFigures`, of this item alone; null when a range has none. */
  whole: Readonly<Record<keyof AccountFigures, bigint>> | null;
  missing: readonly NoFigures[];
}

function itemFigures(ranges: ItemFigures['ranges'], missing: readonly NoFigures[]): ItemFigures {
  const { this: month, next, end } = ranges;
  if (!month || !next || !end) return { ranges, whole: null, missing };
  const whole = {
    minor: roundUp(month.settled) + roundUp(month.open),
    nextMinor: roundUp(next.settled) + roundUp(next.open),
    untilEndMinor: roundUp(end.open),
    spentMinor: roundUp(end.settled),
  };
  return { ranges, whole, missing };
}

const RANGES: readonly JudgedRange[] = ['this', 'next', 'nextAsItIs', 'end'];
const NO_RANGES: ItemFigures['ranges'] = { this: null, next: null, nextAsItIs: null, end: null };
const MALFORMED = itemFigures(NO_RANGES, ['malformed']);
/**
 * The most looks one item may have. A list with one change of each kind makes less than 20, and less than 50 when
 * each of them may work today or tomorrow; one that makes more than this is not worked out, and counts as data that
 * cannot be computed: nothing is raised on it.
 */
const MAX_VARIANTS = 256;
const NOTHING: ItemCost = { settled: 0n, open: 0n };
/** An item that is not there costs nothing. */
const NO_ITEM = itemFigures(
  { this: NOTHING, next: NOTHING, nextAsItIs: NOTHING, end: NOTHING },
  [],
);
/** The changes that say what an item may spend. */
const SPENDING: ReadonlySet<ChangeAction['kind']> = new Set([
  'set_status',
  'set_budget',
  'set_end_day',
]);

/** What an item may look like, and the text of it by which equal ones are known, once it was asked. */
interface Look {
  item: GuardItem;
  text: string | null;
  /** `itemAfter` wrote its rows, so equal ones have equal texts. */
  isWritten: boolean;
}

/** One account that can be computed, with everything counted on it so far. */
interface Book {
  account: GuardAccount;
  /** The account as it was read, with the changes in flight before the list. */
  read: AccountBook;
  /**
   * What a listed item may look like after every selection of the changes counted as applied, itself among
   * them; only of the items with such a change. The higher cost counts per range.
   */
  variants: Map<string, readonly Look[]>;
  /** The changes counted as in flight (Q41.113). */
  flying: Change[];
  figures: Map<string, ItemFigures>;
  /** The figures of listed items with nothing in flight and nothing counted, once they were asked. */
  alone: Map<string, ItemFigures>;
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
  /** What `ageOf` found of the accounts so far. */
  ages: Map<GuardAccount, Age>;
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

/** True for a change, `named`, of the status of a campaign without an id and a plan key. */
const namesNothing = ({ action }: Change): boolean =>
  action.kind === 'set_status' && action.objectId === null;

/** True when a change, `named`, says something of the item: its making, status, budget or end day. */
function isOn({ accountId, action }: Change, ofAccount: string, id: string): boolean {
  if (accountId !== ofAccount) return false;
  if (action.kind === 'create_campaign') return createdId(accountId, action.planKey) === id;
  return 'objectId' in action && action.objectId === id;
}

/** The last texts that were asked for an instant: a call asks for the same two or three again and again. */
const LAST_TEXTS = 4;
const lastTexts: string[] = Array(LAST_TEXTS).fill('');
const lastInstants: number[] = Array(LAST_TEXTS).fill(Number.NaN);
let nextText = 0;

/** `Date.parse`; the texts are kept, which changes the speed and no result. */
function msOf(text: string): number {
  for (let n = 0; n < LAST_TEXTS; n += 1) {
    if (lastTexts[n] === text) return lastInstants[n] as number;
  }
  const ms = Date.parse(text);
  // a text only: another value could change later
  if (typeof text !== 'string') return ms;
  lastTexts[nextText] = text;
  lastInstants[nextText] = ms;
  nextText = (nextText + 1) % LAST_TEXTS;
  return ms;
}

/** True for a change that starts the week or the month of the item anew. */
function startsAnew({ kind }: ChangeAction, platform: AdsPlatform): boolean {
  return kind === 'set_budget' || (kind === 'set_end_day' && endDayStartsAnew(platform));
}

const costOf = ({ settled, open }: ItemCost): bigint => settled + open;

/**
 * The higher of the costs of all looks of a listed item, each with the changes in flight on it; `known` is
 * what other looks of it cost with the same changes, and counts first.
 */
function figuresOf(
  { read }: Book,
  id: string,
  looks: readonly GuardItem[],
  inFlight: Change[],
  known: ItemFigures | null = null,
): ItemFigures {
  const { read: figures } = read.items.find((one) => one.id === id) as ItemBook;
  let most = known?.ranges ?? null;
  const missing = new Set<NoFigures>(known?.missing);
  for (const look of looks) {
    const item = readItem(read, look, figures, inFlight);
    if (item === null) return MALFORMED;
    for (const why of lacking(read, [item])) missing.add(why);
    const costs = rangesOf(read, item);
    most =
      most === null
        ? costs
        : {
            this: higher(most.this, costs.this),
            next: higher(most.next, costs.next),
            nextAsItIs: higher(most.nextAsItIs, costs.nextAsItIs),
            end: higher(most.end, costs.end),
          };
  }
  return itemFigures(most ?? NO_RANGES, [...missing]);
}

/** Null is higher than every cost; of two equal ones the first. */
function higher(a: ItemCost | null, b: ItemCost | null): ItemCost | null {
  if (a === null || b === null) return null;
  return costOf(b) > costOf(a) ? b : a;
}

/** Next month counts as the dearest one there can be for what runs on after it (Q41.119). */
function rangesOf(read: AccountBook, item: ItemBook): ItemFigures['ranges'] {
  const nextAsItIs = itemCost(read, item, 'next');
  return {
    this: itemCost(read, item, 'this'),
    next: dearestNext(read, item, nextAsItIs),
    nextAsItIs,
    end: itemCost(read, item, 'end'),
  };
}

/** The same for an item that is not listed: a campaign in flight, or what only has figures. */
function figuresOfUnlisted(
  now: string,
  { account }: Book,
  id: string,
  inFlight: Change[],
): ItemFigures {
  const spend = account.spend.filter(({ itemId }) => itemId === id);
  const alone = { ...account, items: [], spend, spentBeforeMinor: 0 };
  const read = readAccount({ now, accounts: [alone], inFlight }, alone);
  if (read === null) return MALFORMED;
  const item = read.items.find((one) => one.id === id);
  if (item === undefined) return itemFigures(NO_RANGES, []);
  return itemFigures(rangesOf(read, item), lacking(read, [item]));
}

/** The figures of an account from those of its items, as `accountCost` has them, with `step` counted. */
function costOfItems(
  account: GuardAccount,
  items: ReadonlyMap<string, ItemFigures>,
  step?: { id: string; figures: ItemFigures },
): AccountCost {
  const missing = new Set<NoFigures>();
  let [minor, nextMinor, untilEndMinor] = [0n, 0n, 0n];
  let spentMinor = BigInt(account.spentBeforeMinor);
  const add = ({ whole, missing: ofItem }: ItemFigures) => {
    for (const why of ofItem) missing.add(why);
    if (whole === null) return;
    minor += whole.minor;
    nextMinor += whole.nextMinor;
    untilEndMinor += whole.untilEndMinor;
    spentMinor += whole.spentMinor;
  };
  // broken figures can lack the id of their item: then `step?.id === id` holds without a step
  for (const [id, figures] of items) add(step && step.id === id ? step.figures : figures);
  if (step !== undefined && !items.has(step.id)) add(step.figures);
  if (missing.has('malformed')) return { figures: null, missing: ['malformed'] };
  if (missing.size > 0) return { figures: null, missing: [...missing] };
  const figures = {
    minor: Number(minor),
    nextMinor: Number(nextMinor),
    untilEndMinor: Number(untilEndMinor),
    spentMinor: Number(spentMinor),
  };
  if (!areSafe(figures)) {
    return { figures: null, missing: ['malformed'] };
  }
  return { figures, missing: [] };
}

const areSafe = ({ minor, nextMinor, untilEndMinor, spentMinor }: AccountFigures): boolean =>
  Number.isSafeInteger(minor) &&
  Number.isSafeInteger(nextMinor) &&
  Number.isSafeInteger(untilEndMinor) &&
  Number.isSafeInteger(spentMinor);

function groupBy<T>(list: readonly T[], keyOf: (one: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const one of list) {
    const key = keyOf(one);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [one]);
    else group.push(one);
  }
  return groups;
}

function openBook(input: GuardInput, account: GuardAccount, flying: Change[]): Book | null {
  const read = readAccount(input, account);
  if (read === null) return null;
  const book: Book = {
    account,
    read,
    variants: new Map(),
    flying,
    figures: new Map(),
    alone: new Map(),
  };
  for (const item of read.items) {
    const figures = itemFigures(rangesOf(read, item), []);
    book.figures.set(
      item.id,
      figures.whole === null
        ? figuresIn(input.now, book, item.id, looksOf(book, item.id), flying)
        : figures,
    );
  }
  return book;
}

/**
 * The figures of an item with these looks, none when it is not listed, and with these changes in flight;
 * `known` as in `figuresOf`.
 */
function figuresIn(
  now: string,
  book: Book,
  id: string,
  looks: readonly GuardItem[],
  flying: readonly Change[],
  known: ItemFigures | null = null,
): ItemFigures {
  const inFlight = flying.filter((change) => isOn(change, book.account.id, id));
  // no look is new when the change leaves the item as it was
  if (looks.length === 0 && known !== null) return known;
  if (looks.length === 0) return figuresOfUnlisted(now, book, id, inFlight);
  return figuresOf(book, id, looks, inFlight, known);
}

/** What an item may look like; empty when it is not listed. */
function looksOf({ account, variants }: Book, id: string): readonly GuardItem[] {
  const looks = variants.get(id);
  if (looks !== undefined) return looks.map(({ item }) => item);
  return account.items.filter((item) => item.id === id);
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
    const cost = book && costOfItems(account, book.figures);
    costs.set(id, cost ?? { figures: null, missing: ['malformed'] });
  }
  const firstDays = new Map<string, string>();
  for (const [id, { read }] of books) {
    firstDays.set(id, read.days[read.ranges.this.first] as string);
  }
  const turn = monthTurn(input, firstDays);
  return { input, accounts, books, counted, ages: new Map(), costs, turn };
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
        /** Null when they stay as they were. */
        variants: readonly Look[] | null;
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
  const listed: GuardItem[] = [];
  for (const { items } of accounts.get(accountId) ?? []) {
    for (const item of items) if (item.id === objectId) listed.push(item);
  }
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

/**
 * Higher in a range that can be computed, or no longer to be computed there. The real next month is one of
 * them: the dearest month, which counted before the change, must not hide that it gets dearer (TADKS13C review).
 */
function costsMore(before: ItemFigures, after: ItemFigures): boolean {
  return RANGES.some((range) => {
    const [was, is] = [before.ranges[range], after.ranges[range]];
    return was !== null && (is === null || costOf(is) > costOf(was));
  });
}

function textOf(look: Look): string {
  const { status, dailyMinor, endDay, days, since } = look.item;
  look.text ??= JSON.stringify([status, dailyMinor, endDay, days, since]);
  return look.text;
}

const areOtherAmounts = (a: number, b: number): boolean =>
  a !== b && Number.isFinite(a) && Number.isFinite(b);
const areOtherDays = (a: string, b: string): boolean =>
  a !== b && typeof a === 'string' && typeof b === 'string';

/** Their texts differ, seen at a row or at `since` without writing them; false when only the texts tell. */
function areOtherRows({ days, since }: GuardItem, { days: rows, since: other }: GuardItem) {
  if (days.length !== rows.length) return true;
  if (since !== null && other !== null) {
    if (areOtherDays(since.day, other.day)) return true;
    if (areOtherAmounts(since.previousMaxMinor, other.previousMaxMinor)) return true;
  }
  // a change shows in the last rows
  for (let n = days.length - 1; n >= 0; n -= 1) {
    const [a, b] = [days[n] as GuardItem['days'][number], rows[n] as GuardItem['days'][number]];
    if (areOtherDays(a.day, b.day) || areOtherAmounts(a.maxMinor, b.maxMinor)) return true;
  }
  return false;
}

/** Written by one hand and equal in every row and in `since`. */
function areSameRows(a: Look, b: Look): boolean {
  if (!a.isWritten || !b.isWritten) return false;
  const [{ days, since }, { days: rows, since: other }] = [a.item, b.item];
  return (
    days.length === rows.length &&
    days.every(({ day, maxMinor }, n) => rows[n]?.day === day && rows[n]?.maxMinor === maxMinor) &&
    (since === other || JSON.stringify(since) === JSON.stringify(other))
  );
}

function isSameLook(a: Look, b: Look): boolean {
  return (
    a.item.status === b.item.status &&
    a.item.dailyMinor === b.item.dailyMinor &&
    a.item.endDay === b.item.endDay &&
    !areOtherRows(a.item, b.item) &&
    (areSameRows(a, b) || textOf(a) === textOf(b))
  );
}

/**
 * What an item may look like after a change that is sent now (Q41.119): the platform has it at once, or only
 * after the longest time on the way. One look when both work on the same day, because then they cost the same.
 */
export function looksAfter(
  item: GuardItem,
  action: ChangeAction,
  {
    now,
    platform,
    timeZone,
  }: Pick<GuardInput, 'now'> & Pick<GuardAccount, 'platform' | 'timeZone'>,
): GuardItem[] {
  const after = (confirmedAt: string) =>
    itemAfter(item, action, { sentAt: now, confirmedAt, platform, timeZone });
  const atOnce = after(now);
  const sentAt = msOf(now);
  const arrives = sentAt + WAY_MINUTES * MINUTE_MS;
  const effect = CAPABILITIES[platform].spend.effectMinutes * MINUTE_MS;
  const isSameDay =
    localDayAt(sentAt + effect, timeZone) === localDayAt(arrives + effect, timeZone);
  return isSameDay ? [atOnce] : [atOnce, after(new Date(arrives).toISOString())];
}

/** What an item may look like now, and that after the change; equal looks once. */
function withApplied(
  { input: { now, inFlight } }: Ledger,
  { account: { id: accountId, platform, timeZone }, variants }: Book,
  item: GuardItem,
  action: ChangeAction,
): readonly Look[] {
  const at = { now, platform, timeZone };
  // a start in flight may have worked before the change: then the old budget is in force on its day
  const mayRun = inFlight.some((change) => {
    const { action: sent } = change;
    return (
      sent.kind === 'set_status' &&
      sent.status === 'active' &&
      isOn(named(change), accountId, item.id)
    );
  });
  let before = variants.get(item.id);
  if (before === undefined) {
    // in the order `itemAfter` keeps, or the number of looks would hang on the order of the input; rule 4
    // reads the edits from the input, and without them two looks that cost the same are one
    const inOrder = (a: { day: string }, b: { day: string }) => (a.day < b.day ? -1 : 1);
    const { days } = item;
    const isInOrder = days.every(
      ({ day }, n) => n === 0 || (days[n - 1] as { day: string }).day < day,
    );
    const own = { ...item, days: isInOrder ? days : [...days].sort(inOrder), edits: [] };
    before = [{ item: own, text: null, isWritten: false }];
  }
  const all = [...before];
  const add = (after: GuardItem) => {
    const look = { item: { ...after, edits: [] }, text: null, isWritten: true };
    if (!all.some((one) => isSameLook(one, look))) all.push(look);
  };
  for (const { item: look } of before) {
    looksAfter(look, action, at).forEach(add);
    if (mayRun) looksAfter({ ...look, status: 'active' }, action, at).forEach(add);
  }
  return all;
}

/** What the change does to the figures of its item, applied and not applied (Q41.119). */
function stepOf(ledger: Ledger, change: Change, target: Target | null): Weighed['step'] {
  const book = ledger.books.get(change.accountId);
  const { accountId, action } = change;
  if (book === undefined) return null;
  const isCreate = action.kind === 'create_campaign';
  if (!isCreate && (target === null || !SPENDING.has(action.kind))) return null;
  const id = isCreate ? createdId(accountId, action.planKey) : (target as Target).id;
  const sent = named(change);
  // a change that could not be worked out was counted, so what follows on it cannot be either; nor can one
  // with amounts and days that are none
  if (book.figures.get(id) === MALFORMED || !isSoundChange(sent)) {
    return { id, variants: null, flying: [...book.flying, sent], figures: MALFORMED };
  }

  const { platform } = book.account;
  const item = book.account.items.find((one) => one.id === id);
  // a second change that starts the week or the month anew counts as in flight too (Q41.119)
  const isSecond =
    startsAnew(action, platform) &&
    (target?.counted ?? []).some((earlier) => startsAnew(earlier.action, platform));
  const flying = isCreate || item === undefined || isSecond ? [...book.flying, sent] : book.flying;
  const variants = isCreate || item === undefined ? null : withApplied(ledger, book, item, action);
  if (variants !== null && variants.length > MAX_VARIANTS) {
    return { id, variants: null, flying, figures: MALFORMED };
  }
  let looks = variants === null ? looksOf(book, id) : variants.map((look) => look.item);
  let known: ItemFigures | null = null;
  // with nothing more in flight the looks from before, which come first, cost what they did; but a start
  // that names nothing is in flight on nothing here, and `readAccount` takes the plan key null for a word
  if (variants !== null && flying === book.flying && !flying.some(namesNothing)) {
    looks = looks.slice(book.variants.get(id)?.length ?? 1);
    known = book.figures.get(id) ?? null;
  }
  return {
    id,
    variants,
    flying,
    figures: figuresIn(ledger.input.now, book, id, looks, flying, known),
  };
}

/** True when the platform may allow another amount for the rest of the item's week or month after the change. */
function changesAllowance(action: ChangeAction, item: GuardItem, platform: AdsPlatform): boolean {
  if (startsAnew(action, platform)) return true;
  // a first end day: Meta allows a week more with one, LinkedIn has no limit of a week with one
  const isPacedByWeek = CAPABILITIES[platform].spend.period.kind === 'week';
  return action.kind === 'set_end_day' && item.endDay === null && isPacedByWeek;
}

/**
 * True when what an item that may run can cost may be counted higher now than when its last raise was judged,
 * though nobody raised it since. Then "not dearer than before" does not show that a change is harmless: a small
 * cut can start a week or a month anew that was spent already, and the caps have to judge it (Q41.120, stricter,
 * TADKS18). The count grows without a raise when
 *
 * - a change that starts the item's week or month anew is still on its way, nobody knows since when;
 * - one was confirmed late, and can have worked before the day in `since`. `itemAfter` leaves that there: an
 *   amount over the row of that day, or as high as the budget, or under it though the day before has the higher
 *   row already; or a day that begins a week or a month, before which it can have worked in the last one;
 * - the rows begin after the running week does (`from`), so that its limit is not known any more.
 */
function isInDoubt(
  { inFlight }: GuardInput,
  { account: { id, platform, from }, read }: Book,
  item: GuardItem,
): boolean {
  const sent = inFlight.map(named).filter((change) => isOn(change, id, item.id));
  const mayStart = sent.some(
    ({ action }) => action.kind === 'set_status' && action.status === 'active',
  );
  if (item.status !== 'active' && !mayStart) return false;
  // nothing starts anew where only the rule of a day holds
  if (!hasPeriod(platform, item.endDay)) return false;
  if (sent.some(({ action }) => changesAllowance(action, item, platform))) return true;
  const { period } = CAPABILITIES[platform].spend;
  const beginOf = (day: string) =>
    period.kind === 'week' ? weekStart(day, period.startsOn) : firstDay(monthOf(day));
  const begin = beginOf(addDays(read.days[0] as string, read.today));
  if (begin < from) return true;
  const { since } = item;
  if (since === null || since.day < begin) return false;
  if (since.day === beginOf(since.day)) return true;
  const rowOn = (on: string) => item.days.find(({ day }) => day === on)?.maxMinor ?? 0;
  const [row, rowBefore] = [rowOn(since.day), rowOn(addDays(since.day, -1))];
  const { previousMaxMinor } = since;
  return (
    previousMaxMinor > row ||
    // the largest amount can stand for a higher one (`readable` in `item.ts`)
    previousMaxMinor >= MOST ||
    previousMaxMinor === item.dailyMinor ||
    (previousMaxMinor < row && rowBefore >= row)
  );
}

/**
 * Which change is raising (Q41.120): a start of an item that is not costless; a budget over the lowest,
 * or an end day later than the earliest, that the item may have now; and either of the two when the item
 * costs more after it in some range, taken alone or with everything in flight and allowed. A create only
 * when it makes a campaign dearer that may be running already. Stricter: a change that starts the week or
 * month of an item anew, while nobody knows how much of the running one is left (`isInDoubt`).
 */
function raises(
  { input, books }: Ledger,
  { accountId, action }: Change,
  target: Target | null,
  step: Weighed['step'],
): boolean {
  const { now } = input;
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
  if (changesAllowance(action, item, book.account.platform) && isInDoubt(input, book, item))
    return true;
  const { platform, timeZone } = book.account;
  const after = looksAfter(item, action, { now, platform, timeZone });
  const before = book.alone.get(step.id) ?? figuresOf(book, step.id, [item], []);
  book.alone.set(step.id, before);
  return costsMore(before, figuresOf(book, step.id, after, []));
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
  const cost = costOfItems(book.account, book.figures, step);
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
  if (step.variants !== null) book.variants.set(step.id, step.variants);
}

// ---------- rule 4 ----------

/** One more budget edit would pass what the platform takes (Q41.117, 4). */
function isOverEditRate({ now }: GuardInput, platform: AdsPlatform, target: Target): boolean {
  if (!isPlatform(platform)) return false;
  const { maxBudgetEdits, perMinutes, gapSeconds } = CAPABILITIES[platform].edits;
  const at = msOf(now);
  let edited = 0;
  let isTooSoon = false;
  const add = (age: number) => {
    // also false for an edit that cannot be read
    if (!(age <= perMinutes * MINUTE_MS)) return;
    edited += 1;
    if (age < gapSeconds * 1000) isTooSoon = true;
  };
  for (const { edits } of target.items) for (const edit of edits) add(at - Date.parse(edit));
  for (const { action } of target.counted) if (action.kind === 'set_budget') add(0);
  return edited >= maxBudgetEdits || isTooSoon;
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
export function tooOld(
  { now }: Pick<GuardInput, 'now'>,
  account: GuardAccount,
  today = todayOf(now, account),
): boolean {
  if (today === null) return true;
  let first: string | null = null;
  let before = today;
  for (const { days } of account.items) {
    for (let n = 0; n < days.length; n += 1) {
      const { day, maxMinor } = days[n] as GuardItem['days'][number];
      if (day < before && maxMinor > 0 && isDay(day)) {
        first = day;
        before = day;
      }
    }
  }
  if (first === null) return false;
  const { figuresReadAt, timeZone } = account;
  const readAt =
    figuresReadAt === null ? dayStart(addDays(first, 1), timeZone) : msOf(figuresReadAt);
  return msOf(now) - readAt > DAY_MS;
}

/**
 * A campaign runs with a daily budget, and no row says since when: the days since the figures were read count
 * as days without a budget. More than 24 hours of them are too many (stricter than Q41.118, TADKS13C). Only
 * for the guard: `tooOld` also makes the watchdog pause.
 */
function ranUnseen({ now }: GuardInput, { figuresReadAt, from, items }: GuardAccount): boolean {
  const age = figuresReadAt === null ? Number.POSITIVE_INFINITY : msOf(now) - msOf(figuresReadAt);
  // an instant that cannot be read has a reason of its own
  if (!(age > DAY_MS)) return false;
  return items.some(
    ({ status, dailyMinor, endDay, days }) =>
      status === 'active' &&
      (dailyMinor ?? 0) > 0 &&
      // platforms leave a campaign active that is over
      (endDay === null || endDay >= from) &&
      !days.some(({ maxMinor }) => maxMinor > 0),
  );
}

/** What a connected account spent before it was first read is not known (Q41.118). */
const isNeverRead = ({ origin, figuresReadAt }: GuardAccount): boolean =>
  origin === 'connected' && figuresReadAt === null;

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
  if (!isPlatform(platform)) return false;
  const minor = action.kind === 'set_budget' ? action.toMinor : lowestBudget(target);
  if (minor === null) return false;
  if (minor <= 0) return true;
  if (currency !== 'USD' && total.currency !== 'USD') return false;
  const cents = smallestCents(platform, target);
  if (currency === 'USD') return minor < cents;
  // `convertUp` rounds towards the higher number, so of the negative amount it gives the exact one
  // rounded down; a whole number is over that exactly when it is over the exact amount
  const lowered = convertUp(-minor, currency, 'USD', total.rates[currency]);
  return lowered !== null && -lowered < cents;
}

/** `todayOf` and `tooOld` of an account of the ledger, worked out once. */
interface Age {
  today: string | null;
  isOld: boolean;
}

function ageOf({ input, books, ages }: Ledger, account: GuardAccount): Age {
  const known = ages.get(account);
  if (known !== undefined) return known;
  const read = books.get(account.id)?.read;
  const today = read ? addDays(read.days[0] as string, read.today) : todayOf(input.now, account);
  const age = { today, isOld: tooOld(input, account, today) };
  ages.set(account, age);
  return age;
}

/** No end day after the change, or one more than 35 days after the account's `today`. */
function lacksEndDay(today: string | null, change: Change, target: Target): boolean {
  const { action } = change;
  // a new end day takes the place of the item's own, not of one that is in flight
  const days =
    action.kind === 'set_end_day'
      ? [action.toDay, ...endDaysOf({ ...target, items: [], creates: [] })]
      : endDaysOf(target);
  if (days.includes(null)) return true;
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

/**
 * With the change counted, its item can still cost something this month, or nobody knows what. Also when only the
 * platform's own limit of the month keeps it from that: the watchdog, which does not count on this limit, cannot
 * see the total of a month that others have left (stricter, TADKS18).
 */
function canCostNow(ledger: Ledger, accounts: readonly GuardAccount[], { step }: Weighed): boolean {
  const cost = step?.figures.ranges.this;
  if (cost === null || (cost !== undefined && cost.open > 0n)) return true;
  const runs = ({ status, lifetimeLeftMinor, endDay }: GuardItem, today: string) =>
    status === 'active' && lifetimeLeftMinor !== 0 && (endDay === null || endDay >= today);
  return accounts.some((account) => {
    const { today } = ageOf(ledger, account);
    return today !== null && (step?.variants ?? []).some(({ item }) => runs(item, today));
  });
}

/** Every reason of rule 6 that stands against a raising change, in the order of Q41.117. */
export function raisingReasons(
  ledger: Ledger,
  accounts: readonly GuardAccount[],
  weighed: Weighed,
  sums: Sums,
): GuardReason[] {
  const { input } = ledger;
  const { change, target, costs } = weighed;
  let lacksBudget = false;
  let lacksEnd = false;
  for (const { missing } of costs.values()) {
    for (const why of missing) {
      if (why === 'no_end_day') lacksEnd = true;
      else lacksBudget = true;
    }
  }
  const isAny = (holds: (account: GuardAccount) => boolean) => accounts.some(holds);
  const money = accounts.flatMap((account) => moneyReasons(input, account, costs, sums));
  // a month that others have left has no total to compare with (Q41.114), so nothing more is spent in it
  if (sums.isLeft && input.total.limitMinor !== null && canCostNow(ledger, accounts, weighed)) {
    money.push('total_cap');
  }

  const isUnknownBudget =
    change.action.kind === 'set_budget' && target?.items.some((item) => item.dailyMinor === null);
  const isFound = (holds: (account: GuardAccount, found: Target) => boolean) =>
    target !== null && isAny((account) => holds(account, target));
  const reasons: [GuardReason, boolean | undefined][] = [
    ['no_limit', input.total.limitMinor === null || isAny((a) => a.limitMinor === null)],
    ['no_rate', isAny((a) => !hasRate(input, a.currency)) || sums.lacksRate],
    ['below_minimum', isFound((a, found) => isBelowMinimum(input, a, change, found))],
    ['unknown_budget', lacksBudget || sums.isTooLarge || isUnreadable(input) || isUnknownBudget],
    [
      'no_end_day',
      lacksEnd || isFound((a, found) => lacksEndDay(ageOf(ledger, a).today, change, found)),
    ],
    [
      'no_figures',
      isAny((a) => {
        const { today, isOld } = ageOf(ledger, a);
        return today !== null && isOld;
      }) || input.accounts.some((a) => isNeverRead(a) || ranUnseen(input, a)),
    ],
  ];
  const given = reasons.filter(([, holds]) => holds).map(([reason]) => reason);
  return [...given, ...MONEY_REASONS.filter((reason) => money.includes(reason))];
}

// ---------- the rules ----------

type Answer = Pick<GuardVerdict, 'verdict' | 'reasons'>;

const ALLOWED: Answer = { verdict: 'allowed', reasons: [] };
const refused = (...reasons: GuardReason[]): Answer => ({ verdict: 'refused', reasons });

/** The one definition of what lowers and what raises: `judge` and `spendEffect` both ask it. */
function effectOf({ change: { action }, isRaising }: Weighed): SpendEffect {
  if (isRaising) return 'raises';
  const isPause =
    action.kind === 'set_status' && (action.status === 'paused' || action.status === 'removed');
  return isPause || action.kind === 'set_budget' || action.kind === 'set_end_day'
    ? 'lowers'
    : 'neither';
}

/** The rules of Q41.117, in order; the first that answers ends it. */
function judge(ledger: Ledger, weighed: Weighed, sums: Sums): Answer {
  const { input } = ledger;
  const { change, target, isRaising } = weighed;
  const { accountId, action, basis, key } = change;
  const accounts = ledger.accounts.get(accountId) ?? [];
  const isLowering = effectOf(weighed) === 'lowers';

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
    const reasons = raisingReasons(ledger, accounts, weighed, sums);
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
 *
 * A lower budget can be a raise: it can start a month or a week anew that is spent already, and while nobody knows
 * when the last change worked, the caps judge every new one (`isInDoubt`). At Google that is so for the rest of a
 * month in which an end day was moved. Over a limit, as after it was lowered, such a cut is refused and
 * `largestBudget` is 0: the pause is what is left.
 */
export function guardChanges(input: GuardInput): GuardVerdict[] {
  const ledger = openLedger(input);
  return input.changes.map((change) => {
    const { weighed, verdict } = decide(ledger, change);
    if (verdict.verdict === 'allowed') count(ledger, weighed);
    return verdict;
  });
}

/**
 * What one change does to spending: the answer the guard itself acts on (Q41.120, Q41.1151). The change is
 * judged beside `inFlight` alone, not beside other changes of a list; `changes` and `approved` are not read.
 *
 * - `set_status` `paused` or `removed`: `lowers`, also of an object nobody finds.
 * - `set_status` `active`: `raises`, also when it is not found; `neither` for an item without cost (an ad,
 *   a keyword).
 * - `set_budget`, `set_end_day`: `raises` when the budget is over the lowest, or the end day later than the
 *   earliest, that the item may have now (its own and each one in flight), when the item costs more after
 *   it (also a cut that starts a week or a month anew), or when it is not found; else `lowers`.
 * - `create_campaign`: `neither`; `raises` only when one that may be running already gets dearer by it.
 * - `set_account_cap`, `set_bid`, `add_negative_keywords`, `create_ad_group`, `create_ad`,
 *   `create_keywords`, `create_lead_form`: `neither`.
 *
 * `neither` is not raising: a bid, a keyword, a create or the start of an item without cost is not dearer in
 * itself. It is not lowering either: a stop holds it, so it is not safe to send under one. Whether a cap
 * raises the kernel cannot tell, because the input holds no cap in force: the caller says that.
 *
 * Never throws, like the guard, and on broken data gives the guard's own answer. For a budget and an end day,
 * an amount or a day that is none, and an item or account that is not found, give `raises`; a pause is
 * `lowers` whatever the data are. In an account that cannot be read (an unknown time zone, an item listed
 * twice) a budget not above, or an end day not later than, the item's is still `lowers`, any other `raises`.
 * So `lowers` never means that the data are sound.
 */
export function spendEffect(input: GuardInput, change: Change): SpendEffect {
  return effectOf(weigh(openLedger(input), change));
}

/** The verdict on one change after those that are counted; it counts nothing. Internal. */
export function decide(
  ledger: Ledger,
  change: Change,
): { weighed: Weighed; verdict: GuardVerdict } {
  const weighed = weigh(ledger, change);
  const sums = sumsOf(ledger, weighed.costs, change.accountId);
  const { verdict, reasons } = judge(ledger, weighed, sums);
  const worst = worstCaseOf(weighed.costs, change.accountId, sums);
  return {
    weighed,
    verdict: { key: change.key, verdict, reasons: [...reasons], worstCase: worst },
  };
}
