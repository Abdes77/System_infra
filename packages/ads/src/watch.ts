// The watchdog (design 4.6 and 14.5; Q41.123): which accounts must be paused now, and when to look again.
//
// The guard counts on every platform keeping its month or week; the watchdog does not. It adds to what is
// known what a day can cost on every day that a look sees too late, or that begins before the next look, a pause
// on its way to the platform and the time until it works are over. `readingOf` has these figures of an account,
// `Cap` is one of the three limits with all that counts against it, and `verdictOf` answers. Budgets, broken data
// and the worst cases are those of `spend.ts` and `funds.ts`, `tooOld` is that of the guard; there is no second
// formula here.
import { addDays, dayStart, daysBetween, localDayAt } from './calendar.ts';
import { CAPABILITIES } from './capabilities.ts';
import { beginsOverADayAfter, fundsNeeded, inTotalCurrency, monthTotal } from './funds.ts';
import { type GuardAccount, type GuardInput, tooOld } from './guard.ts';
import {
  type AccountBook,
  type AccountCost,
  type AccountFigures,
  accountCost,
  amountOn,
  highestBudget,
  type ItemBook,
  readAccount,
  readOn,
  roundUp,
  WAY_MINUTES,
} from './spend.ts';

export interface WatchVerdict {
  accountId: string;
  verdict: 'ok' | 'near' | 'pause';
  cause: 'limit' | 'total' | 'funds' | 'blind' | null;
  knownMinor: number;
  couldComeMinor: number;
  nextCheckMinutes: 15 | 60 | 180;
}

type WatchInput = Omit<GuardInput, 'changes' | 'approved'>;
type Interval = WatchVerdict['nextCheckMinutes'];
/** For 15, 60 and 180 minutes; `on` picks one. */
type PerInterval<T> = readonly [T, T, T];

const MINUTE_MS = 60_000;
/** Known spending from these shares of a limit on, in per cent, shortens the interval to 15 or 60. */
const NEAR_PER_CENT = 80n;
const HALF_PER_CENT = 50n;

const perInterval = <T>(value: (minutes: Interval) => T): PerInterval<T> => [
  value(15),
  value(60),
  value(180),
];
const on = <T>([first, second, third]: PerInterval<T>, minutes: Interval): T =>
  minutes === 15 ? first : minutes === 60 ? second : third;

// ---------- what an account can spend unseen ----------

/** Days by their positions in the book, both ends included. */
interface Span {
  first: number;
  last: number;
}

/** The first day since `from` with a budget over 0; Infinity when there is none. */
function firstDayRun({ items }: AccountBook): number {
  let first = Number.POSITIVE_INFINITY;
  for (const { rows } of items) {
    const day = rows.days.find((_, n) => (rows.amounts[n] as number) > 0);
    if (day !== undefined && day < first) first = day;
  }
  return first;
}

/**
 * The local days on which something can be spent that the figures do not show and no pause stops, when the
 * next look is after each of the intervals (Q41.123). A day that begins in the very last instant counts. When the
 * figures were never read, nothing shows what was spent since the first day with a budget.
 */
function touchedDays(now: number, account: GuardAccount, book: AccountBook): PerInterval<Span> {
  const { platform, timeZone, figuresReadAt } = account;
  const { figureDelayMinutes, spend } = CAPABILITIES[platform];
  const start = book.days[0] as string;
  const readAt = figuresReadAt === null ? now : Math.min(Date.parse(figuresReadAt), now);
  const readTo = localDayAt(readAt - figureDelayMinutes * MINUTE_MS, timeZone);
  let first = daysBetween(start, readTo);
  if (figuresReadAt === null) first = Math.min(first, firstDayRun(book));
  return perInterval((minutes) => {
    // a pause is a change too, and may be as long on its way
    const until = now + (minutes + WAY_MINUTES + spend.effectMinutes) * MINUTE_MS;
    // `localDayAt` says the day the clock shows, which can be one that is over (TADKS08, docs/DECISIONS.md)
    let last = localDayAt(until, timeZone);
    while (dayStart(addDays(last, 1), timeZone) <= until) last = addDays(last, 1);
    return { first, last: daysBetween(start, last) };
  });
}

/** The most an item can add on the touched days to what was read of them, in thousandths. */
function itemCouldCome(book: AccountBook, item: ItemBook, { first, last }: Span): bigint {
  const { dayPerMille } = CAPABILITIES[book.platform].spend;
  let byDay = 0n;
  const add = (i: number) => {
    const left = dayPerMille * highestBudget(book, item, i) - 1000 * amountOn(item.read, i);
    if (left > 0) byDay += BigInt(left);
  };
  // before today only a day with a row had a budget, and there can be years of days without one
  for (const i of item.rows.days) if (i >= first && i <= last && i < book.today) add(i);
  for (let i = Math.max(first, book.today); i <= last; i += 1) add(i);

  const { lifetimeLeftMinor, states } = item;
  if (lifetimeLeftMinor === null) return byDay;
  // without a daily budget what is left can come at once, on whichever day
  const left = 1000n * BigInt(lifetimeLeftMinor);
  const withoutDaily = states.filter(({ dailyMinor }) => dailyMinor === null);
  if (withoutDaily.length === states.length) return left;
  return withoutDaily.length > 0 && left > byDay ? left : byDay;
}

/** What an account can add on the touched days, in whole minor units, rounded up once. */
function couldCome(book: AccountBook, span: Span): bigint {
  return roundUp(book.items.reduce((sum, item) => sum + itemCouldCome(book, item, span), 0n));
}

/** What is known of one account, in minor units of its currency. */
interface Reading {
  /** Every figure of this month, settled or not. */
  month: number;
  /** Everything else it ever spent. */
  before: number;
  /** What could come on the touched days of this month. */
  inMonth: PerInterval<number>;
  /** What could come on every touched day, also in another month. */
  onAllDays: PerInterval<number>;
  /** What could come from the first touched day to the last day of this month. */
  toMonthEnd: PerInterval<() => number>;
  /** The last touched day, and the first day of the month after this one. */
  lastDay: PerInterval<string>;
  nextMonth: string;
  figures: AccountFigures | null;
  /** Its figures are too old, and an item may be active. */
  isBlind: boolean;
  /** An item of ours may be active, so that there is something to pause. */
  canPause: boolean;
}

/** Null for malformed data, a sum outside the safe integers among them (Q41.116). */
function readingOf(
  input: WatchInput,
  account: GuardAccount,
  book: AccountBook | null,
  cost: AccountCost,
): Reading | null {
  if (book === null || cost.missing.includes('malformed')) return null;
  const { this: thisMonth } = book.ranges;

  let month = 0n;
  let before = BigInt(account.spentBeforeMinor);
  for (const { read } of book.items) {
    const ofMonth = readOn(read, thisMonth.first, thisMonth.last);
    month += ofMonth;
    before += readOn(read, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY) - ofMonth;
  }
  const days = touchedDays(Date.parse(input.now), account, book);
  // most intervals touch the same days, far from midnight all of them
  const known: (Span & { coming: number })[] = [];
  const comingOn = (first: number, last: number): number => {
    const same = known.find((one) => one.first === first && one.last === last);
    if (same !== undefined) return same.coming;
    const coming = Number(couldCome(book, { first, last }));
    known.push({ first, last, coming });
    return coming;
  };
  const onAllDays = perInterval((i) => comingOn(on(days, i).first, on(days, i).last));
  const inMonth = perInterval((i) =>
    comingOn(
      Math.max(on(days, i).first, thisMonth.first),
      Math.min(on(days, i).last, thisMonth.last),
    ),
  );
  // the longest interval has the largest amounts, and no month has more than all days
  if (![Number(month), Number(before), on(onAllDays, 180)].every(Number.isSafeInteger)) return null;

  const running = book.items.filter(({ states }) => states.some(({ active }) => active));
  // what is not listed yet is a campaign of ours that is being made
  const others = new Set(account.items.filter(({ ours }) => !ours).map(({ id }) => id));
  return {
    month: Number(month),
    before: Number(before),
    inMonth,
    onAllDays,
    toMonthEnd: perInterval(
      (i) => () => comingOn(Math.max(on(days, i).first, thisMonth.first), thisMonth.last),
    ),
    lastDay: perInterval((i) => addDays(book.days[0] as string, on(days, i).last)),
    nextMonth: book.days[book.ranges.next.first] as string,
    figures: cost.figures,
    isBlind:
      running.length > 0 && tooOld(input, account, addDays(book.days[0] as string, book.today)),
    canPause: running.some(({ id }) => !others.has(id)),
  };
}

// ---------- the three limits ----------

/** A limit with all that counts against it. What is null is not known, and over every limit. */
interface Cap {
  cause: 'limit' | 'total' | 'funds';
  limit: bigint | null;
  /** Spent before this month; of the funds only. */
  before: bigint | null;
  /** Spent this month. */
  month: bigint | null;
  couldCome: PerInterval<bigint | null>;
  /** The worst case is known and within the limit. */
  fits: boolean;
}

/** No limit counts as 0; one that is no whole number from 0 up is not known. */
function limitOf(minor: number | null): bigint | null {
  if (minor === null) return 0n;
  return Number.isSafeInteger(minor) && minor >= 0 ? BigInt(minor) : null;
}

/** Null when one of the amounts is not known. */
function sumOf(amounts: readonly (number | null)[]): bigint | null {
  let sum = 0n;
  for (const minor of amounts) {
    if (minor === null) return null;
    sum += BigInt(minor);
  }
  return sum;
}

const isWithin = (minor: number | null | undefined, limit: bigint | null): boolean =>
  typeof minor === 'number' && limit !== null && BigInt(minor) <= limit;

function accountCap({ limitMinor }: GuardAccount, reading: Reading): Cap {
  const limit = limitOf(limitMinor);
  return {
    cause: 'limit',
    limit,
    before: 0n,
    month: BigInt(reading.month),
    couldCome: perInterval((i) => BigInt(on(reading.inMonth, i))),
    fits: isWithin(reading.figures?.minor, limit),
  };
}

type Readings = readonly { account: GuardAccount; reading: Reading | null }[];

/**
 * Another account can be in a later month before the next look and the pause after it, and has a clock more
 * than 24 hours ahead (Q41.123). Then no look counts the last day of this account beside what the other
 * one spent in the month: the last look before the other's midnight is too early for that day, and at
 * the next one the other counts with its new month. Never true for the account that has left the month.
 */
function isLeftBehind(
  { account, reading: own }: Readings[number],
  readings: Readings,
  minutes: Interval,
): boolean {
  if (own === null) return false;
  const { nextMonth } = own;
  return readings.some(
    ({ account: { timeZone }, reading }) =>
      reading !== null &&
      on(reading.lastDay, minutes) >= nextMonth &&
      beginsOverADayAfter(nextMonth, account.timeZone, timeZone),
  );
}

/**
 * Known and what could come are each converted and rounded up by themselves, account by account. Each
 * account counts with its own present month, also while they stand in two (Q41.123); one that is left
 * behind counts with every day up to the end of its month.
 */
function totalCap(input: WatchInput, readings: Readings, worst: number | null): Cap {
  const limit = limitOf(input.total.limitMinor);
  const converted = (amount: (reading: Reading, one: Readings[number]) => number) =>
    sumOf(
      readings.map((one) => {
        const minor = one.reading && amount(one.reading, one);
        // the days up to the end of a month are not among those `readingOf` has made sure of
        return Number.isSafeInteger(minor)
          ? inTotalCurrency(input, one.account, minor as number)
          : null;
      }),
    );
  return {
    cause: 'total',
    limit,
    before: 0n,
    month: converted(({ month }) => month),
    couldCome: perInterval((i) =>
      converted(({ inMonth, toMonthEnd }, one) =>
        isLeftBehind(one, readings, i) ? on(toMonthEnd, i)() : on(inMonth, i),
      ),
    ),
    fits: isWithin(worst, limit),
  };
}

/** The managed accounts only: nothing that a connected one spends is paid from the funds. */
function fundsCap(
  { funds }: WatchInput,
  readings: Readings,
  need: ReturnType<typeof fundsNeeded>,
): Cap {
  const limit = limitOf(funds?.receivedMinor ?? null);
  const managed = readings.filter(({ account }) => account.origin === 'managed');
  // amounts of two currencies cannot be compared; against no funds at all every amount is too much
  const isOneCurrency =
    funds === null || managed.every(({ account }) => account.currency === funds.currency);
  const added = (amount: (reading: Reading) => number) =>
    isOneCurrency ? sumOf(managed.map(({ reading }) => reading && amount(reading))) : null;
  return {
    cause: 'funds',
    limit,
    before: added(({ before }) => before),
    month: added(({ month }) => month),
    couldCome: perInterval((i) => added(({ onAllDays }) => on(onAllDays, i))),
    fits: typeof need === 'number' && isWithin(need, limit),
  };
}

/** Known and what could come in the interval are over the limit. */
function isOver({ limit, before, month, couldCome: coming }: Cap, minutes: Interval): boolean {
  const more = on(coming, minutes);
  if (limit === null || before === null || month === null || more === null) return true;
  return before + month + more > limit;
}

/** What is known of this month is at least so much of what the limit leaves for it. */
function isShare({ limit, before, month }: Cap, perCent: bigint): boolean {
  if (limit === null || before === null || month === null) return true;
  return 100n * month >= perCent * (limit - before);
}

// ---------- the answer ----------

/** The interval by the share that is known and by the worst case. */
function baseOf(caps: readonly Cap[]): Interval {
  if (caps.some((cap) => !cap.fits || isShare(cap, NEAR_PER_CENT))) return 15;
  return caps.some((cap) => isShare(cap, HALF_PER_CENT)) ? 60 : 180;
}

function verdictOf(
  accountId: string,
  { month, inMonth, isBlind, canPause }: Reading,
  caps: readonly Cap[],
): WatchVerdict {
  const answer = (
    verdict: WatchVerdict['verdict'],
    cause: WatchVerdict['cause'],
    minutes: Interval,
  ): WatchVerdict => ({
    accountId,
    verdict,
    cause,
    knownMinor: month,
    couldComeMinor: on(inMonth, minutes),
    nextCheckMinutes: minutes,
  });

  const cause = isBlind ? 'blind' : caps.find((cap) => isOver(cap, 15))?.cause;
  if (cause !== undefined) return canPause ? answer('pause', cause, 15) : answer('near', null, 15);
  const base = baseOf(caps);
  // With the longest interval, not with `base`: what is known grows, `base` shrinks at 50 %, and `near`
  // would turn into `ok` because more was spent. Stricter than the text of Q41.123 (docs/DECISIONS.md).
  if (base === 15 || caps.some((cap) => isOver(cap, 180))) return answer('near', null, 15);
  return answer('ok', null, base);
}

/**
 * For each account, in order of id, whether its campaigns must be paused now and in how many minutes to
 * look again, so that known spending and what could come until a pause works stay within the account's
 * limit, the total and the funds, also at a platform that keeps only the rule of a single day. Never
 * throws; what cannot be known counts as over.
 *
 * The guard counts on the platform's month or week, so at a platform that does not keep it a raise it allows can
 * come too near to a limit for a pause to stop it in time. A caller asks here once more before it sends one, with the
 * raise in `inFlight`, and does not send it when an account gets `pause`.
 */
export function watchSpend(input: Omit<GuardInput, 'changes' | 'approved'>): WatchVerdict[] {
  const costs = new Map<string, AccountCost>();
  const readings = [...input.accounts]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((account) => {
      const book = readAccount(input, account);
      const cost = accountCost(input, account, book);
      costs.set(account.id, cost);
      return { account, reading: readingOf(input, account, book, cost) };
    });
  // every account counts here, before the first verdict: `total` and `funds` give it to others
  const total = totalCap(input, readings, monthTotal(input, costs, 'minor').minor);
  const funds = fundsCap(input, readings, fundsNeeded(input, costs));

  return readings.map(({ account, reading }) => {
    const { id } = account;
    if (reading === null) {
      return {
        accountId: id,
        verdict: 'pause',
        cause: 'blind',
        knownMinor: 0,
        couldComeMinor: 0,
        nextCheckMinutes: 15,
      };
    }
    const caps = [accountCap(account, reading), total];
    return verdictOf(id, reading, account.origin === 'managed' ? [...caps, funds] : caps);
  });
}
