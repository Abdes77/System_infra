// What the stand-in keeps (Q41.127): the rows a database would hold, plain data all of it, and the guard's input
// made from them as Q41.110 asks. Budgets, days, `since` and edits change through `itemAfter` alone.
import {
  addDays,
  dayStart,
  daysBetween,
  firstDay,
  localDayAt,
  monthOf,
  weekStart,
} from '../../src/calendar.ts';
import type {
  AdPlan,
  AdsPlatform,
  Change,
  ChangeAction,
  GuardAccount,
  GuardInput,
  GuardItem,
  LiveObject,
} from '../../src/index.ts';
import { CAPABILITIES, itemAfter } from '../../src/index.ts';
import { addRow, copyOf } from '../day-rows.ts';
import type { History, HistoryAccount } from './history.ts';
import { firstOf, iso } from './history.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** Q41.110, decision 30: later than this after its verdict a change is not sent any more. */
export const LONGEST_WAY = 60 * MINUTE;

// ---------- the rows ----------

export interface Item {
  /** `days` with every row since the account's `from`. */
  guard: GuardItem;
  accountId: string;
  planKey: string | null;
  /** The days up to this one have their rows. */
  filledTo: string;
  /** Who paused it last, and why. */
  pausedBy: LiveObject['pausedBy'];
  cause: string | null;
  /** Its budget was lowered while it was paused: not started up to this day (decision 30). */
  notBefore: string | null;
  /** The plan's own last day. */
  planEnd: string | null;
  /** The guard refused a nearer end day: it is paused on this day. */
  pauseOn: string | null;
  /** The last instant at which a change of it was confirmed: a list up to 60 seconds later may not show it. */
  changedAt: number;
}

export interface Attempt {
  /** Which one of the row, from 1 on: two of them can have one instant. */
  n: number;
  sentAt: number;
  /** The sender saw it end. Null: it is under way, or its sender died. */
  endedAt: number | null;
}

/** What follows once a change is confirmed. */
export interface Next {
  action: Extract<ChangeAction, { kind: 'set_status' | 'set_end_day' }>;
}

/** A row of the journal (design 4.4). Closed ones are not kept: nothing asks for them. */
export interface Row {
  id: number;
  change: Change;
  /** The id of the item it is about, or the plan key of what it makes. */
  about: string;
  isPause: boolean;
  isStart: boolean;
  state: 'waiting' | 'ready' | 'sending' | 'unknown';
  /** Of a waiting one. */
  waitsFor: 'approval' | 'figures' | 'change' | null;
  notBefore: number;
  /** Sent only when no move of an end day to an earlier one is open any more. */
  isAfterNearer: boolean;
  attempts: Attempt[];
  /** Verdicts that let it go, and refusals. */
  sent: number;
  refused: number;
  /** Unknown, looked for and not there: it is claimed again while the first attempt still counts. */
  isAgain: boolean;
  /** A create: when it was missing for the first time. */
  missingAt: number | null;
  /** A pause and a start of one campaign were under way together: nobody knows which came first. */
  isOverlapped: boolean;
  next: Next | null;
}

export interface Account extends Omit<HistoryAccount, 'people' | 'limitMinor' | 'joinsAt'> {
  limitMinor: number | null;
  joinsAt: number;
  isStopped: boolean;
  readAt: number | null;
  figures: GuardAccount['spend'];
  /** `figures` can fail, a budget of a person cannot be read, no rate, up to this instant. */
  noFiguresUntil: number;
  noBudgetUntil: number;
  noRateUntil: number;
  /** Since when a stop holds with every pause confirmed; null: no stop, or something may still run. */
  quietSince: number | null;
}

export interface Plan {
  planId: string;
  /** Every version that was saved. */
  versions: AdPlan[];
  /** When the runner may start a campaign, by its key. */
  startAt: Record<string, number>;
  /** The last version was not compared with what runs yet. */
  isNew: boolean;
}

export interface Db {
  nextId: number;
  accounts: Account[];
  items: Item[];
  /** What the automation made, as last confirmed. */
  objects: LiveObject[];
  plans: Plan[];
  journal: Row[];
  approved: string[];
  isStopped: boolean;
  totalMinor: number | null;
  receivedMinor: number | null;
  /** Money was taken back, and the end days were not looked at since. */
  isShrunk: boolean;
  /** When budgets and statuses were read. */
  listedAt: number;
}

export function emptyDb(history: History): Db {
  return {
    nextId: 1,
    accounts: history.accounts.map(({ people: _, ...account }) => ({
      ...account,
      joinsAt: Date.parse(account.joinsAt),
      isStopped: false,
      readAt: null,
      figures: [],
      noFiguresUntil: 0,
      noBudgetUntil: 0,
      noRateUntil: 0,
      quietSince: null,
    })),
    items: [],
    objects: [],
    plans: [],
    journal: [],
    approved: [],
    isStopped: false,
    totalMinor: history.total.limitMinor,
    receivedMinor: history.funds?.receivedMinor ?? null,
    isShrunk: false,
    listedAt: 0,
  };
}

export const isFlying = ({ state }: Row): boolean => state === 'sending' || state === 'unknown';
export const onGroup = (platform: AdsPlatform): boolean =>
  CAPABILITIES[platform].budgetOn === 'ad_group';

// ---------- an item ----------

/** Writes the rows of the days that began since the last time, as the budget in force stood. */
export function fillDays(item: Item, today: string): void {
  if (item.filledTo >= today) return;
  const { guard } = item;
  const { status, dailyMinor, endDay } = guard;
  if (status === 'active' && dailyMinor !== null) {
    const days = copyOf(guard.days);
    const last = endDay !== null && endDay < today ? endDay : today;
    for (let day = addDays(item.filledTo, 1); day <= last; day = addDays(day, 1)) {
      addRow(days, day, dailyMinor);
    }
    item.guard = { ...guard, days };
  }
  item.filledTo = today;
}

/**
 * A change was confirmed. However late its answer is found, the platform took it at most 60 minutes after its
 * verdict (decision 30). A later instant would make the item dearer than it is, and the guard would let a lowering
 * pass that makes it dearer in truth. For the same reason all attempts that may have worked are one change (one row,
 * one key): taken at the first of them at the earliest and at the end of the last one at the latest. Written down
 * one after the other, the second would be a value sent again on purpose, which `itemAfter` counts by far more than
 * the guard judged it by while the first was in flight.
 */
export function applyRow(item: Item, account: Account, row: Row, at: number): void {
  const { platform, timeZone } = account;
  const today = localDayAt(at, timeZone);
  fillDays(item, today);
  const sent = row.attempts.map(({ sentAt }) => sentAt);
  const taken = Math.min(at, Math.max(...sent) + LONGEST_WAY);
  const when = { sentAt: iso(Math.min(...sent)), confirmedAt: iso(taken), platform, timeZone };
  item.guard = itemAfter(item.guard, row.change.action, when);
  // and from that day on it is in force
  item.filledTo = firstOf(item.filledTo, localDayAt(taken, timeZone));
  fillDays(item, today);
  item.changedAt = at;
}

// ---------- the guard's input ----------

/** The first day the input tells of (Q41.110); the wider one reaches back to the week the month begins in. */
export function fromOf(account: Account, items: readonly Item[], now: number, wider: number) {
  const { platform, timeZone, readAt } = account;
  const { period, settleHours } = CAPABILITIES[platform].spend;
  const today = localDayAt(now, timeZone);
  const month = firstDay(monthOf(today));
  let open = today;
  if (readAt !== null) open = localDayAt(readAt - settleHours * HOUR, timeZone);
  else if (account.origin === 'managed') {
    for (const { guard } of items) {
      const first = guard.days[0]?.day;
      if (first !== undefined && first < open) open = first;
    }
  }
  const contract = firstOf(open, month);
  if (wider === 0) return contract;
  const earlier = addDays(contract, -wider);
  if (period.kind !== 'week') return earlier;
  const week = weekStart(month, period.startsOn);
  return firstOf(week, earlier);
}

/** What is asked of the store again and again between two changes, kept in memory. */
export class Inputs {
  private readonly known = new Map<
    string,
    { today: string; readAt: number | null; account: GuardAccount }
  >();
  /** The rates by the months the accounts stand in and the currencies that are missing. */
  private readonly ratesKnown = new Map<string, Readonly<Record<string, string>>>();
  private readonly db: Db;
  private readonly history: History;

  constructor(db: Db, history: History) {
    this.db = db;
    this.history = history;
  }

  /** Something of the account is not what it was. */
  forget(accountId: string): void {
    this.known.delete(accountId);
  }

  forgetAll(): void {
    this.known.clear();
  }

  private settled(account: Account, now: number): GuardAccount {
    const today = localDayAt(now, account.timeZone);
    const known = this.known.get(account.id);
    if (known !== undefined && known.today === today) return known.account;
    const { db, history } = this;
    let items = db.items.filter(({ accountId }) => accountId === account.id);
    for (const item of items) fillDays(item, today);
    const from = fromOf(account, items, now, history.widerDays);
    // an item stays until its last day is settled, also a removed one
    const isOver = ({ guard }: Item) =>
      guard.status === 'removed' &&
      (guard.days.at(-1)?.day ?? '') < from &&
      !db.journal.some(({ about }) => about === guard.id);
    if (items.some(isOver)) {
      const over = new Set(items.filter(isOver));
      db.items = db.items.filter((item) => !over.has(item));
      items = items.filter((item) => !over.has(item));
    }
    let spentBeforeMinor = 0;
    const spend: GuardAccount['spend'] = [];
    for (const row of account.figures) {
      if (row.day < from) spentBeforeMinor += row.minor;
      else spend.push(row);
    }
    const isUnread = account.noBudgetUntil > now;
    const made: GuardAccount = {
      id: account.id,
      platform: account.platform,
      origin: account.origin,
      currency: account.currency,
      timeZone: account.timeZone,
      mode: account.mode,
      stopped: account.isStopped,
      limitMinor: account.limitMinor,
      figuresReadAt: account.readAt === null ? null : iso(account.readAt),
      from,
      spend,
      spentBeforeMinor,
      items: items.map((item) => {
        // once figures were read `from` never goes back, so what is before it is never asked again
        if (account.readAt !== null && (item.guard.days[0]?.day ?? from) < from) {
          item.guard = { ...item.guard, days: item.guard.days.filter(({ day }) => day >= from) };
        }
        return isUnread && !item.guard.ours ? { ...item.guard, dailyMinor: null } : item.guard;
      }),
    };
    this.known.set(account.id, { today, readAt: account.readAt, account: made });
    return made;
  }

  /** The account at this instant: the days of an item with changes under way are those after them (Q41.110). */
  private account(account: Account, now: number, flying: readonly Row[]): GuardAccount {
    const settled = this.settled(account, now);
    const own = flying.filter(({ change }) => change.accountId === account.id);
    if (own.length === 0) return settled;
    const { platform, timeZone } = account;
    let isSame = true;
    const items = settled.items.map((item) => {
      let { days } = item;
      for (const { change, about, attempts } of own) {
        const [first] = attempts;
        if (about !== item.id || first === undefined) continue;
        const at = { sentAt: iso(first.sentAt), confirmedAt: iso(now), platform, timeZone };
        days = itemAfter({ ...item, days }, change.action, at).days;
        isSame = false;
      }
      return days === item.days ? item : { ...item, days };
    });
    return isSame ? settled : { ...settled, items };
  }

  /** The state at this instant, without changes to judge. */
  at(now: number): Omit<GuardInput, 'changes' | 'approved'> {
    const { db, history } = this;
    const flying = db.journal.filter(isFlying);
    const joined = db.accounts.filter(({ joinsAt }) => joinsAt <= now);
    return {
      now: iso(now),
      stopped: db.isStopped,
      total: {
        limitMinor: db.totalMinor,
        currency: history.total.currency,
        rates: this.rates(joined, now),
      },
      funds:
        history.funds === null || db.receivedMinor === null
          ? null
          : { currency: history.funds.currency, receivedMinor: db.receivedMinor },
      accounts: joined.map((account) => this.account(account, now, flying)),
      inFlight: flying.map(({ change }) => change),
    };
  }

  /**
   * Per currency the highest rate of the months an account stands in at this instant, with the margin
   * (Q41.129, 2). No rate of a month to come is read: no server knows it.
   */
  private rates(joined: readonly Account[], now: number): Readonly<Record<string, string>> {
    const months = [...new Set(joined.map((account) => monthAt(account, now)))].sort();
    const missing = joined.filter(({ noRateUntil }) => noRateUntil > now);
    const key = [...months, ...missing.map(({ currency }) => currency)].join(' ');
    let rates = this.ratesKnown.get(key);
    if (rates === undefined) {
      rates = Object.freeze(this.ratesOf(months, missing));
      this.ratesKnown.set(key, rates);
    }
    return rates;
  }

  private ratesOf(months: readonly string[], missing: readonly Account[]): Record<string, string> {
    const rates: Record<string, string> = {};
    for (const [currency, byMonth] of Object.entries(this.history.rates)) {
      if (missing.some((one) => one.currency === currency)) continue;
      const known = months.flatMap((month) => byMonth[month] ?? []);
      if (known.length > 0) rates[currency] = withMargin(known);
    }
    return rates;
  }
}

/** The digits behind the point a rate may have. */
const RATE_DIGITS = 12;

/** The highest of these rates and 10 % more, for the months to come; exact, and rounded up to 12 digits. */
export function withMargin(rates: readonly string[]): string {
  let highest = 0n;
  for (const rate of rates) {
    const parts = /^(\d+)(?:\.(\d{1,12}))?$/.exec(rate);
    if (parts === null) throw new RangeError(`not a rate: ${rate}`);
    const exact = BigInt((parts[1] as string) + (parts[2] ?? '').padEnd(RATE_DIGITS, '0'));
    if (exact > highest) highest = exact;
  }
  const digits = ((highest * 11n + 9n) / 10n).toString().padStart(RATE_DIGITS + 1, '0');
  const fraction = digits.slice(-RATE_DIGITS).replace(/0+$/, '');
  return `${digits.slice(0, -RATE_DIGITS)}${fraction === '' ? '' : `.${fraction}`}`;
}

// ---------- the months of the accounts ----------

export const monthAt = (account: { timeZone: string }, now: number): string =>
  monthOf(localDayAt(now, account.timeZone));

export const nextMonth = (month: string): string => monthOf(addDays(firstDay(month), 31));

/** The last midnight that ends the older of two months; null while all accounts stand in one. */
export function turnEnds(accounts: readonly Account[], now: number): number | null {
  const months = accounts.map((account) => monthAt(account, now)).sort();
  const [older] = months;
  if (older === undefined || older === months.at(-1)) return null;
  const next = firstDay(nextMonth(older));
  return Math.max(...accounts.map(({ timeZone }) => dayStart(next, timeZone)));
}

export const daysLeft = (item: Item, today: string): number =>
  item.guard.endDay === null ? 0 : daysBetween(today, item.guard.endDay);
