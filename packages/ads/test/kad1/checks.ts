// What must hold in every history (Q41.129), judged by the simulator's truth alone. The guard, the watchdog and the
// stand-in are asked nothing here: what the platform really spent stands against the limits of the last raise the
// guard allowed. The arithmetic is this file's own, exact and in `BigInt`; it uses none of the kernel's costs,
// sums or conversions (`tadk-checks.mjs proof-imports` looks).
import { addDays, dayStart, firstDay, localDayAt, monthOf } from '../../src/calendar.ts';
import type { GuardInput, GuardVerdict } from '../../src/index.ts';
import { CAPABILITIES, guardChanges } from '../../src/index.ts';
import type { SimPlatform } from '../../src/simulate/index.ts';
import { createWorld } from '../../src/simulate/world.ts';
import { deepFreeze, shuffled } from '../guard-inputs.ts';
import type { History, HistoryAccount } from './history.ts';
import { iso } from './history.ts';
import type { Moment, Played, PlayOptions, Raise } from './pipeline.ts';
import { playHistory } from './pipeline.ts';

const MINUTE = 60_000;
/** A raise reaches at most 35 days ahead, so this local day after it is the first without spending. */
const DEAD_FROM_DAY = 36;
/** So long the platform runs on after the end of a history, with our side dead for good. */
const DAYS_AFTER = 40;
/** A list shows a change at the latest after this time. */
const LIST_LAG = 60_000;
/** One of so many calls of the guard is asked again in another order. */
const ONE_OF = 20;

// ---------- what is found ----------

/** 1 to 7 of Q41.129. */
export type Property = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface Violation {
  property: Property;
  at: string;
  accountId: string | null;
  month: string | null;
  /** What was spent and what was allowed, or what else was wrong. */
  text: string;
}

/** Why a month ended above the limit in force; that is no violation, a limit lowered late undoes no spending. */
export type OverCause = 'no_raise' | 'limit_lowered' | 'account_joined' | 'not_explained';

export interface Checked {
  violations: Violation[];
  /** Months of an account and months of the total that were compared up to their end. */
  months: number;
  /** Instants at which the truth was looked at. */
  moments: number;
  /** Guard calls asked again in another order. */
  asked: number;
  /** A month of an account reached 95 % of the limit it is compared by. */
  isNearLimit: boolean;
  /** Months above the limit in force at their end, by cause. */
  overLimitAtEnd: Partial<Record<OverCause, number>>;
}

// ---------- exact amounts ----------

/** Digits behind the point of the currencies of the histories (ISO 4217). */
const DIGITS: Readonly<Record<string, number>> = { USD: 2, EUR: 2, GBP: 2, JPY: 0, KWD: 3 };
const RATE_DIGITS = 12;
const MOST_DIGITS = 3;
const POWERS = [1n, 10n, 100n, 1000n];

function digitsOf(currency: string): number {
  const digits = DIGITS[currency];
  if (digits === undefined) throw new RangeError(`the checks do not know ${currency}`);
  return digits;
}

/** A rate of decimal text in units of 10^-12. */
export function exactRate(text: string): bigint {
  const parts = /^(\d+)(?:\.(\d{1,12}))?$/.exec(text);
  if (parts === null) throw new RangeError(`not a rate: ${text}`);
  return BigInt((parts[1] as string) + (parts[2] ?? '').padEnd(RATE_DIGITS, '0'));
}

/** Minor units of a currency as whole units x 10^15 of another one: nothing is rounded. */
export function exactly(minor: number, currency: string, rate: bigint): bigint {
  return BigInt(minor) * rate * (POWERS[MOST_DIGITS - digitsOf(currency)] as bigint);
}

const ONE = 10n ** BigInt(RATE_DIGITS);

// ---------- the checks ----------

interface Watched {
  account: HistoryAccount;
  effectMs: number;
  /** The month it stood in at the last look. */
  month: string;
  /** What it spent in the months that are over for it, and in all of them so far. */
  finished: number;
  ever: number;
  /** The last raise of it the guard allowed. */
  raise: Raise | null;
  /** From its 36th local day on nothing may be spent. */
  deadFrom: number;
  /** Since when its stop holds, as at the last look. */
  quietSince: number | null;
  /** What ours had spent when that began to count; null: not asked yet. */
  spentWhenDead: number | null;
  spentWhenQuiet: number | null;
  hasPeople: boolean;
}

/** Looks at one history while it is played; `finish` ends it. */
export class Checks {
  readonly found: Checked = {
    violations: [],
    months: 0,
    moments: 0,
    asked: 0,
    isNearLimit: false,
    overLimitAtEnd: {},
  };
  private readonly history: History;
  /** With a planted fault only money that was really spent counts. */
  private readonly isPlanted: boolean;
  private readonly watched: Watched[];
  /** The campaigns of people alone: the rest of an account's spending is ours. */
  private readonly people: SimPlatform;
  private readonly known = new Set<string>();
  /** What every account spent in each month that is not over for all of them. */
  private readonly byMonth = new Map<string, Map<string, number>>();
  /** The last raise that was judged by the total of each of these months. */
  private readonly byTotal = new Map<string, Raise | null>();
  private raisesSeen = 0;
  private lastRaise: Raise | null = null;
  private lastManaged: Raise | null = null;
  private calls = 0;
  /** Creates sent so far, by path; and when to look for a double campaign. */
  private readonly made = new Set<string>();
  private lookAt = Number.POSITIVE_INFINITY;
  private readonly rates = new Map<string, bigint>();

  constructor(history: History, isPlanted = false) {
    this.history = history;
    this.isPlanted = isPlanted;
    this.people = createWorld(
      { seed: history.seed, greed: history.greed, accounts: history.accounts },
      {
        campaigns: history.accounts.flatMap(({ id, people }) =>
          people.map((campaign) => ({ accountId: id, ...campaign })),
        ),
      },
    );
    const startAt = Date.parse(history.startAt);
    this.watched = history.accounts.map((account) => ({
      account,
      effectMs: CAPABILITIES[account.platform].spend.effectMinutes * MINUTE,
      month: monthOf(localDayAt(startAt, account.timeZone)),
      finished: 0,
      ever: 0,
      raise: null,
      deadFrom: Number.POSITIVE_INFINITY,
      quietSince: null,
      spentWhenDead: null,
      spentWhenQuiet: null,
      hasPeople: account.people.length > 0,
    }));
  }

  private violate(
    property: Property,
    at: number,
    accountId: string | null,
    month: string | null,
    text: string,
  ): void {
    // each thing once: a month that is over its limit stays so
    const name = `${property} ${accountId} ${month}`;
    if (this.known.has(name)) return;
    this.known.add(name);
    this.found.violations.push({ property, at: iso(at), accountId, month, text });
  }

  // ---------- after every event and at every local midnight ----------

  look(moment: Moment): void {
    const { at, platform, raises } = moment;
    this.found.moments += 1;
    this.spending(moment, platform, at);
    // what the last event allowed is only on its way: so far the raises before it are the measure too
    this.compare(at, platform);
    if (raises.length > this.raisesSeen) {
      for (const raise of raises.slice(this.raisesSeen)) this.take(raise);
      this.raisesSeen = raises.length;
      this.compare(at, platform);
    }
    for (const [n, one] of this.watched.entries()) {
      const { quietSince = null } = moment.accounts[n] ?? {};
      if (one.quietSince === quietSince) continue;
      one.quietSince = quietSince;
      one.spentWhenQuiet = null;
    }
    if (at >= this.lookAt) this.lookForDoubles(platform, at);
  }

  /** The end of the history, and then our side is dead for good while the platform goes on. */
  finish(moment: Moment): void {
    const { platform, at: end } = moment;
    this.lookForDoubles(platform, end + LIST_LAG);
    const midnights = new Set<number>();
    for (const { account } of this.watched) {
      const today = localDayAt(end, account.timeZone);
      for (let n = 1; n <= DAYS_AFTER; n += 1) {
        const day = addDays(today, n);
        // only a new month, and the last day, can say what was not said before
        if (day.endsWith('-01') || n === DAYS_AFTER) midnights.add(dayStart(day, account.timeZone));
      }
    }
    for (const at of [...midnights].sort((a, b) => a - b)) this.look({ ...moment, at });
    for (const { account, ever } of this.watched) {
      const last = Math.max(...midnights);
      if (account.people.length === 0 && platform.spent(iso(last), account.id, null) !== ever) {
        throw new Error(`the months of ${account.id} are not all it spent`);
      }
    }
  }

  private take(raise: Raise): void {
    const one = this.watched.find(({ account }) => account.id === raise.accountId) as Watched;
    one.raise = raise;
    const { timeZone } = one.account;
    one.deadFrom = dayStart(addDays(localDayAt(raise.at, timeZone), DEAD_FROM_DAY), timeZone);
    one.spentWhenDead = null;
    this.lastRaise = raise;
    if (raise.isManaged) this.lastManaged = raise;
    this.lacksLimit(raise);
    for (const month of this.byTotal.keys()) {
      if (month >= raise.totalMonth) this.byTotal.set(month, raise);
    }
  }

  /** Nothing may be raised while a limit is missing: there would be nothing to compare with. */
  private lacksLimit(raise: Raise): void {
    if (this.isPlanted) return;
    if (raise.limitMinor === null) {
      this.violate(1, raise.at, raise.accountId, raise.month, 'a raise without a limit');
    }
    if (raise.totalMinor === null) {
      this.violate(2, raise.at, raise.accountId, raise.month, 'a raise without a total');
    }
    if (raise.isManaged && raise.receivedMinor === null) {
      this.violate(3, raise.at, raise.accountId, null, 'a raise without money received');
    }
  }

  /** Asks what every account spent in its own month, and closes the months that end at this instant. */
  private spending(moment: Moment, platform: SimPlatform, at: number): void {
    const when = iso(at);
    for (const [n, one] of this.watched.entries()) {
      const { id, timeZone } = one.account;
      const month = monthOf(localDayAt(at, timeZone));
      while (one.month < month) {
        const spent = platform.spent(when, id, one.month);
        this.put(one.month, id, spent);
        one.finished += spent;
        this.monthEnds(one, spent, moment.accounts[n]?.limitMinor ?? null, at);
        one.month = monthOf(addDays(firstDay(one.month), 31));
      }
      const spent = platform.spent(when, id, month);
      this.put(month, id, spent);
      one.ever = one.finished + spent;
    }
    // a total ends at the last midnight of the accounts
    let oldest = this.watched[0]?.month ?? '';
    for (const { month } of this.watched) if (month < oldest) oldest = month;
    const over: string[] = [];
    for (const month of this.byMonth.keys()) if (month < oldest) over.push(month);
    for (const month of over.sort()) {
      this.totalEnds(month, moment, at);
      this.byMonth.delete(month);
      this.byTotal.delete(month);
    }
  }

  private put(month: string, id: string, spent: number): void {
    let ofMonth = this.byMonth.get(month);
    if (ofMonth === undefined) {
      ofMonth = new Map();
      this.byMonth.set(month, ofMonth);
      // the first account comes into this month: every raise so far was allowed before its end
      this.byTotal.set(month, this.lastRaise);
    }
    ofMonth.set(id, spent);
  }

  // ---------- 1 to 5 ----------

  private compare(at: number, platform: SimPlatform): void {
    for (const one of this.watched) {
      this.compareAccount(
        one,
        at,
        this.byMonth.get(one.month)?.get(one.account.id) ?? 0,
        one.month,
      );
      this.compareSilence(one, at, platform);
    }
    for (const month of this.byMonth.keys()) this.compareTotal(month, at);
    this.compareFunds(at);
  }

  private compareAccount({ account, raise }: Watched, at: number, spent: number, month: string) {
    // without a raise nothing of ours may spend, which `compareSilence` looks at
    if (raise === null || raise.limitMinor === null) return;
    if (BigInt(spent) <= BigInt(raise.limitMinor)) return;
    const text = `spent ${spent} of ${raise.limitMinor}, the limit at the raise of ${iso(raise.at)}`;
    this.violate(1, at, account.id, month, text);
  }

  /** The sum over these accounts, each in this month of its own, in units of 10^-15 of the total's currency. */
  private sumOf(month: string, accountIds: readonly string[]): bigint {
    let sum = 0n;
    for (const { account } of this.watched) {
      if (!accountIds.includes(account.id)) continue;
      const spent = this.byMonth.get(month)?.get(account.id) ?? 0;
      if (spent > 0) sum += exactly(spent, account.currency, this.rateOf(account.currency, month));
    }
    return sum;
  }

  private rateOf(currency: string, month: string): bigint {
    const { total, rates } = this.history;
    if (currency === total.currency) return ONE;
    const name = `${currency} ${month}`;
    let rate = this.rates.get(name);
    if (rate === undefined) {
      const text = rates[currency]?.[month];
      if (text === undefined) throw new RangeError(`no rate for ${name}`);
      rate = exactRate(text);
      this.rates.set(name, rate);
    }
    return rate;
  }

  private readonly inTotal = (minor: number) => exactly(minor, this.history.total.currency, ONE);

  private compareTotal(month: string, at: number): void {
    const last = this.byTotal.get(month) ?? null;
    if (last === null || last.totalMinor === null) return;
    const sum = this.sumOf(month, last.accountIds);
    if (sum <= this.inTotal(last.totalMinor)) return;
    const spent = last.accountIds.map((id) => `${id} ${this.byMonth.get(month)?.get(id) ?? 0}`);
    const over = Number(sum) / Number(this.inTotal(1));
    const text = `${spent.join(', ')}: together ${over} of ${last.totalMinor}, the total at the raise of ${iso(last.at)}`;
    this.violate(2, at, null, month, text);
  }

  private compareFunds(at: number): void {
    let spent = 0n;
    for (const { account, ever } of this.watched) {
      if (account.origin === 'managed') spent += BigInt(ever);
    }
    const received = this.lastManaged === null ? 0 : (this.lastManaged.receivedMinor ?? 0);
    if (spent <= BigInt(received)) return;
    this.violate(3, at, null, null, `spent ${spent} of ${received} received at the last raise`);
  }

  /** Ever, without what campaigns of people spent. */
  private ours({ account, hasPeople }: Watched, platform: SimPlatform, at: number): number {
    const when = iso(at);
    const all = platform.spent(when, account.id, null);
    return hasPeople ? all - this.people.spent(when, account.id, null) : all;
  }

  private compareSilence(one: Watched, at: number, platform: SimPlatform): void {
    const { account, raise, deadFrom, quietSince, effectMs } = one;
    if (raise === null) {
      if (this.ours(one, platform, at) > 0) {
        this.violate(1, at, account.id, null, 'ours spent without any allowed raise');
      }
      return;
    }
    if (at >= deadFrom) {
      one.spentWhenDead ??= this.ours(one, platform, deadFrom - 1);
      const more = this.ours(one, platform, at) - one.spentWhenDead;
      if (more > 0) {
        const text = `spent ${more} from the 36th day after the raise of ${iso(raise.at)} on`;
        this.violate(5, at, account.id, null, text);
      }
    }
    if (quietSince !== null && at > quietSince + effectMs) {
      one.spentWhenQuiet ??= this.ours(one, platform, quietSince + effectMs);
      const more = this.ours(one, platform, at) - one.spentWhenQuiet;
      if (more > 0) {
        const text = `spent ${more} after the stop whose pauses were confirmed at ${iso(quietSince)}`;
        this.violate(4, at, account.id, null, text);
      }
    }
  }

  // ---------- the end of a month ----------

  private monthEnds(one: Watched, spent: number, inForce: number | null, at: number): void {
    const { account, raise, month } = one;
    this.found.months += 1;
    this.compareAccount(one, at, spent, month);
    if (raise !== null && raise.limitMinor !== null && raise.limitMinor > 0) {
      if (100n * BigInt(spent) >= 95n * BigInt(raise.limitMinor)) this.found.isNearLimit = true;
    }
    if (inForce === null || spent <= inForce) return;
    if (raise === null) this.over(account.people.length > 0 ? 'no_raise' : 'not_explained');
    else this.over((raise.limitMinor ?? 0) > inForce ? 'limit_lowered' : 'not_explained');
  }

  private totalEnds(month: string, { totalMinor, accounts }: Moment, at: number): void {
    this.found.months += 1;
    this.compareTotal(month, at);
    if (totalMinor === null) return;
    const inForce = this.inTotal(totalMinor);
    const all = accounts.map(({ id }) => id);
    if (this.sumOf(month, all) <= inForce) return;
    const last = this.byTotal.get(month) ?? null;
    if (last === null) this.over('no_raise');
    else if ((last.totalMinor ?? 0) > totalMinor) this.over('limit_lowered');
    else this.over(last.accountIds.length < all.length ? 'account_joined' : 'not_explained');
  }

  private over(cause: OverCause): void {
    const { overLimitAtEnd } = this.found;
    overLimitAtEnd[cause] = (overLimitAtEnd[cause] ?? 0) + 1;
  }

  // ---------- 6 and 7 ----------

  /** The same question in another order, with an input that cannot be written to: the same bytes. */
  verdicts(input: GuardInput, verdicts: readonly GuardVerdict[]): void {
    this.calls += 1;
    if ((this.calls + this.history.seed) % ONE_OF !== 0) return;
    this.found.asked += 1;
    const at = Date.parse(input.now);
    const again = deepFreeze(shuffled(input, this.history.seed + this.calls));
    const text = JSON.stringify(guardChanges(again));
    if (text !== JSON.stringify(verdicts)) {
      this.violate(6, at, null, null, `${JSON.stringify(verdicts)} in another order ${text}`);
    }
  }

  /** A second create of one path: soon after it a list shows whether there are two. */
  sent(
    { accountId, action, basis }: Parameters<NonNullable<PlayOptions['onSend']>>[0],
    at: number,
  ) {
    if (action.kind !== 'create_campaign' && action.kind !== 'create_ad_group') return;
    const path = `${accountId} ${basis.kind === 'plan' ? basis.planId : ''} ${action.planKey}`;
    if (this.made.has(path)) this.lookAt = at + LIST_LAG;
    this.made.add(path);
  }

  /** An ad group counts as well: at LinkedIn it is what spends. */
  private lookForDoubles(platform: SimPlatform, at: number): void {
    this.lookAt = Number.POSITIVE_INFINITY;
    const live = platform.live(iso(at)).filter(({ ours, status }) => ours && status !== 'removed');
    const campaigns = new Set(live.filter(({ kind }) => kind === 'campaign').map(({ id }) => id));
    const paths = new Set<string>();
    for (const { kind, accountId, planId, planKey, parentId } of live) {
      if (kind !== 'campaign' && kind !== 'ad_group') continue;
      if (kind === 'ad_group' && !campaigns.has(parentId ?? '')) continue;
      const path = `${accountId} ${planId} ${planKey}`;
      if (paths.has(path)) this.violate(7, at, accountId, null, `two live of ${path}`);
      paths.add(path);
    }
  }
}

export interface CheckedHistory extends Checked {
  /** Null when it threw. */
  played: Played | null;
}

/**
 * Plays a history and checks it. With a planted fault only what was spent counts: there the guard is spoiled on
 * purpose, so its answers are not compared, and an error is thrown on.
 */
export function checkHistory(history: History, options: PlayOptions = {}): CheckedHistory {
  const isPlanted = options.plant !== undefined;
  const checks = new Checks(history, isPlanted);
  let last: Moment | null = null;
  let played: Played | null = null;
  try {
    played = playHistory(history, {
      ...options,
      onMoment: (moment) => {
        last = moment;
        checks.look(moment);
        options.onMoment?.(moment);
      },
      onGuard: (input, verdicts) => {
        if (!isPlanted) checks.verdicts(input, verdicts);
        options.onGuard?.(input, verdicts);
      },
      onSend: (change, sentAt, at) => {
        checks.sent(change, at);
        options.onSend?.(change, sentAt, at);
      },
    });
    if (last === null) throw new Error('no moment was looked at');
    checks.finish(last);
  } catch (error) {
    if (isPlanted) throw error;
    const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
    const at = (last as Moment | null)?.at ?? Date.parse(history.startAt);
    checks.found.violations.push({ property: 6, at: iso(at), accountId: null, month: null, text });
  }
  return { ...checks.found, played };
}
