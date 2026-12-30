// What comes next when a customer leaves, what it waits for and when it can still be called off
// (autobuild/specs/TADM/SPEC.md Q41.1250 to Q41.1253; TADM contract section 6, point 23). Pure and one
// table for all platforms: the caller reads the facts, does the one thing and asks again.
//
// (1) pause, (2) the figures of every day up to the last pause, (3) TikTok: the money back, (4) every
// campaign removed and read back, then the platform's own way, (5) the last leads, then the row, the
// place and the Page. From `closeSentAt` on, steps 1 to 3 are not looked at again.
//
// A fact that is null is not known: it waits and never goes on. Every read names the account it was made
// for; one of another account (an older or a newer round) is not known either.
import { isTimeZone, localDay } from '@erp/money';
import { DAY_MS, HOUR_MS, millis, millisOrNaN } from './look-times.ts';
import { type ManagedPlatform, PLATFORM_RULES, type PlatformRule } from './rules.ts';
import type { ListedTaskCode } from './tasks.ts';

/** TikTok takes a closing only this long after the last delivery (Q41.1251). */
const AFTER_DELIVERY_MS = 3 * DAY_MS;
/** After this long, a closing that does not work and a campaign that cannot be removed go to staff. */
const BY_HAND_MS = 10 * DAY_MS;
/** A LinkedIn account is closed this long after ours, so that the month's invoice is there. */
const LATER_MS = 35 * DAY_MS;
const LEADS_MS = HOUR_MS;
/** A balance that is older proves nothing for closing the tenant (Q41.1253). */
const BALANCE_MS = DAY_MS;

export type LeaveStep =
  | 'pause'
  | 'await_figures'
  | 'money_back'
  | 'remove'
  | 'close'
  | 'last_leads'
  | 'end';

/** Null: not known. `at` null: it never happened. */
export type When = { at: string | null } | null;

export interface LeaveFacts {
  platform: ManagedPlatform | null;
  /** The account of the request, of this round. */
  accountId: string | null;
  /** The account's row. `closedAt`: since when it says `closed`. */
  row: { accountId: string; closed: boolean | null; closedAt: string | null } | null;
  /** `close_sent_at` of the request. Null: step (4) has not begun; the caller sets it before it removes. */
  closeSentAt: string | null;
  /** When a closing was first sent (`close_tried_since` of the request). Null: none was. */
  closeTriedSince: string | null;
  /** The request was `refused` before it left. */
  givenUp: boolean | null;
  /**
   * `confirmed`: every campaign of ours is confirmed paused. `at`: when the last pause was confirmed; where
   * nothing had to be paused, when that was first seen. Never the time of a later read that saw the same:
   * the figures would never catch up with it.
   */
  paused: { accountId: string; confirmed: boolean | null; at: string | null } | null;
  /** The account's zone. */
  zone: string | null;
  /** Every day through `through` is complete and booked. */
  figures: { accountId: string; through: string | null } | null;
  /** TikTok only: the last balance that was read, and the deposits of the account. */
  money: {
    accountId: string;
    balanceMinor: number | null;
    readAt: string | null;
    depositOpen: boolean | null;
    depositEnded: When;
  } | null;
  /** The `accountId` of each open task `deposit_stuck` of the tenant. */
  stuck: readonly (string | null)[] | null;
  /**
   * The last complete read of the structure: the campaigns that are not removed, whoever made them, and
   * how many of those were never sent a removal.
   */
  campaigns: {
    accountId: string;
    readAt: string | null;
    notRemoved: number | null;
    untried: number | null;
  } | null;
  /** The last change that was sent to a campaign of the account. A closing is none. */
  lastChange: When;
  /** `close_by_hand` was put for this account in this leaving, open or ended. */
  byHandTask: boolean | null;
  lastDelivery: When;
  /**
   * What `getAccount` last answered, or false once a closing was accepted; null from the moment a closing
   * is sent until one of the two is known. False alone does not say "closed": an account in review, held or
   * suspended is not usable either.
   */
  account: { accountId: string; usable: boolean | null } | null;
  /** `beforeClose` says that the last leads are read; true where there is no such thing. */
  leadsRead: boolean | null;
  /** When it was first asked. Null: never. */
  leadsAskedAt: string | null;
  /** The place is freed, the request is `left`, the Page is given back. */
  ended: boolean | null;
}

export type LeaveAnswer =
  | { do: LeaveStep; task: ListedTaskCode | null }
  | { waitFor: LeaveStep; until: string | null };

const act = (step: LeaveStep, task: ListedTaskCode | null = null): LeaveAnswer => ({
  do: step,
  task,
});
const wait = (step: LeaveStep, until: string | null = null): LeaveAnswer => ({
  waitFor: step,
  until,
});

/** A read counts only for the account it was made for. */
function own<T extends { accountId: string }>(facts: LeaveFacts, read: T | null): T | null {
  return read !== null && read.accountId === facts.accountId ? read : null;
}

/** False for an instant that is not there or cannot be read. */
const isAfter = (at: string | null, than: string | null) =>
  at !== null && than !== null && millisOrNaN(at) > millisOrNaN(than);
const isOver = (since: string | null, ms: number, now: number) =>
  since !== null && now - millisOrNaN(since) >= ms;
const later = (since: string, ms: number) => new Date(millis(since) + ms).toISOString();
const isCount = (n: number | null): n is number => n !== null && Number.isSafeInteger(n) && n >= 0;

/**
 * The one next thing to do, or the one thing it waits for. `end` closes the row, frees the place, gives the
 * Page back and writes `left`; each may be repeated (contract section 6, point 28). After it only LinkedIn
 * has something left: `{ waitFor: 'end', until: null }` means that nothing is.
 */
export function nextLeaveStep(facts: LeaveFacts, now: string): LeaveAnswer {
  const at = millis(now);
  const row = own(facts, facts.row);
  if (facts.platform === null || row === null || row.closed === null) {
    return wait(facts.closeSentAt === null ? 'pause' : 'remove');
  }
  const { closes, billingBy } = PLATFORM_RULES[facts.platform];
  if (row.closed) return afterClosing(facts, row.closedAt, closes === 'later', at);
  if (facts.closeSentAt === null) {
    return beforeRemoval(facts, billingBy === 'deposit') ?? act('remove');
  }
  return (
    removal(facts, facts.closeSentAt, at) ??
    ownWay(facts, closes, at) ??
    lastLeads(facts, at) ??
    act('end')
  );
}

/** Steps (1) to (3); null: all are true. */
function beforeRemoval(facts: LeaveFacts, hasBalance: boolean): LeaveAnswer | null {
  const paused = own(facts, facts.paused);
  if (paused === null || paused.confirmed === null) return wait('pause');
  if (!paused.confirmed) return act('pause');

  const through = own(facts, facts.figures)?.through ?? null;
  const pausedAt = millisOrNaN(paused.at ?? '');
  if (
    through === null ||
    facts.zone === null ||
    !isTimeZone(facts.zone) ||
    Number.isNaN(pausedAt)
  ) {
    return wait('await_figures');
  }
  if (!(through >= localDay(new Date(pausedAt), facts.zone))) return wait('await_figures');

  return hasBalance ? moneyBack(facts, paused.at) : null;
}

/** Until the balance is 0, or this account's `deposit_stuck` is open. */
function moneyBack(facts: LeaveFacts, pausedAt: string | null): LeaveAnswer | null {
  if (facts.accountId !== null && facts.stuck?.includes(facts.accountId)) return null;
  const money = own(facts, facts.money);
  // A transfer under way can still change what is there.
  if (money === null || money.depositOpen !== false) return wait('money_back');
  const { balanceMinor, readAt, depositEnded } = money;
  // A balance of 0 that was not read after the last pause and the last deposit proves nothing.
  const read =
    balanceMinor !== null &&
    Number.isSafeInteger(balanceMinor) &&
    depositEnded !== null &&
    isAfter(readAt, pausedAt) &&
    (depositEnded.at === null || isAfter(readAt, depositEnded.at));
  if (!read) return wait('money_back');
  return balanceMinor > 0 ? act('money_back') : null;
}

/** Step (4), first half: every campaign removed and read back. Null: done, or left to staff. */
function removal(facts: LeaveFacts, sentAt: string, now: number): LeaveAnswer | null {
  const read = own(facts, facts.campaigns);
  const change = facts.lastChange;
  const over = isOver(sentAt, BY_HAND_MS, now);
  const task = over && facts.byHandTask === false ? 'close_by_hand' : null;
  const known =
    read !== null &&
    change !== null &&
    isAfter(read.readAt, sentAt) &&
    (change.at === null || isAfter(read.readAt, change.at)) &&
    isCount(read.notRemoved);
  // Staff hear of it after 10 days also when nothing can be read; the leaving waits all the same.
  if (!known) return task === null ? wait('remove') : act('remove', task);
  if (read.notRemoved === 0) return null;
  if (!over) return act('remove');
  // One that appeared late has not been tried yet: it is not one that "cannot be removed".
  if (!isCount(read.untried) || facts.byHandTask === null) return wait('remove');
  return read.untried > 0 || task !== null ? act('remove', task) : null;
}

/**
 * Not usable counts as closed only after a closing was sent (Q41.1251; contract section 6, point 24): an
 * account that is suspended, held or in review can come back.
 */
const isClosedThere = (facts: LeaveFacts) =>
  facts.closeTriedSince !== null && own(facts, facts.account)?.usable === false;

/** Step (4), second half, by `PLATFORM_RULES.closes`. Null: done, or left to staff or to later. */
function ownWay(
  facts: LeaveFacts,
  closes: PlatformRule['closes'],
  now: number,
): LeaveAnswer | null {
  if (closes === 'leave' || closes === 'later') return null;
  if (closes === 'staff') {
    if (facts.byHandTask === null) return wait('close');
    return facts.byHandTask ? null : act('close', 'close_by_hand');
  }
  if (isClosedThere(facts)) return null;
  const usable = own(facts, facts.account)?.usable ?? null;
  if (isOver(facts.closeTriedSince, BY_HAND_MS, now)) {
    if (facts.byHandTask === false) return act('close', 'close_by_hand');
    return facts.byHandTask && usable ? null : wait('close');
  }
  const delivery = facts.lastDelivery;
  if (delivery === null) return wait('close');
  if (delivery.at !== null && !isOver(delivery.at, AFTER_DELIVERY_MS, now)) {
    const known = !Number.isNaN(millisOrNaN(delivery.at));
    return wait('close', known ? later(delivery.at, AFTER_DELIVERY_MS) : null);
  }
  // Never a second closing while nobody knows what the first one did.
  return usable === null ? wait('close') : act('close');
}

/** Null: the last leads are read, or an hour has passed. */
function lastLeads(facts: LeaveFacts, now: number): LeaveAnswer | null {
  if (facts.leadsRead === true) return null;
  if (!isOver(facts.leadsAskedAt, LEADS_MS, now)) return act('last_leads');
  return facts.leadsRead === false ? null : wait('last_leads');
}

/** The row says `closed`. */
function afterClosing(
  facts: LeaveFacts,
  closedAt: string | null,
  closesLater: boolean,
  now: number,
): LeaveAnswer {
  if (facts.ended === null) return wait('end');
  if (!facts.ended) return act('end');
  if (!closesLater || isClosedThere(facts)) return wait('end');
  if (closedAt === null || Number.isNaN(millisOrNaN(closedAt))) return wait('close');
  if (!isOver(closedAt, LATER_MS, now)) return wait('close', later(closedAt, LATER_MS));
  const usable = own(facts, facts.account)?.usable ?? null;
  return usable === null ? wait('close') : act('close');
}

/**
 * Whether a running leaving may still be called off (Q41.1252): only while step (4) has not begun and the
 * row is not closed (`force` closes it without step (4)), and never for a request that was given up with an
 * account that was not usable: there the wish waits for `left`. Who may call it off (`barred_at`) is the
 * caller's.
 */
export function mayCancel(facts: LeaveFacts): boolean {
  if (facts.closeSentAt !== null || own(facts, facts.row)?.closed !== false) return false;
  return facts.givenUp === false || own(facts, facts.account)?.usable === true;
}

export type IdleCode = 'opening' | 'money_out' | 'keys_missing' | 'campaigns_left' | 'account_open';

export interface IdleAccount {
  platform: ManagedPlatform | null;
  closed: boolean | null;
  /** Its `deposit_stuck` is open. */
  stuck: boolean | null;
  depositOpen: boolean | null;
  /** Null: none was read. */
  balanceMinor: number | null;
  balanceReadAt: string | null;
  putInMinor: number | null;
  settledMinor: number | null;
  /** Every key that leaving needs is on. */
  keysOn: boolean | null;
  /** Every campaign is confirmed removed. */
  removed: boolean | null;
}

export interface IdleFacts {
  now: string;
  /** The state of each request. */
  requests: readonly (string | null)[] | null;
  /** Every managed account of the tenant. */
  accounts: readonly IdleAccount[] | null;
}

function moneyOut(account: IdleAccount, now: number): boolean {
  const { platform, balanceMinor, balanceReadAt, putInMinor, settledMinor } = account;
  if (account.stuck === true) return false;
  // Money goes into an account only where it is paid by deposit.
  if (platform !== null && PLATFORM_RULES[platform].billingBy !== 'deposit') return false;
  if (account.depositOpen !== false) return true;
  if (balanceMinor !== null && !(balanceMinor <= 0)) return true;
  if (putInMinor === null || settledMinor === null) return true;
  if (putInMinor <= settledMinor) return false;
  const fresh = balanceReadAt !== null && now - millisOrNaN(balanceReadAt) <= BALANCE_MS;
  return balanceMinor === null || !fresh;
}

/**
 * What still keeps the tenant from being closed or deleted (Q41.1253), the first of the order; null:
 * nothing. What is not known counts against closing. A closed account counts for nothing: what a tenant
 * closed by billing or `force` skips is said by the facts.
 */
export function idleCode(facts: IdleFacts): IdleCode | null {
  const now = millis(facts.now);
  const { requests, accounts } = facts;
  if (requests === null || requests.some((s) => s === null || s === 'sending' || s === 'unknown')) {
    return 'opening';
  }
  if (accounts === null) return 'money_out';
  const open = accounts.filter((account) => account.closed !== true);
  if (open.some((account) => moneyOut(account, now))) return 'money_out';
  if (open.some((account) => account.keysOn !== true)) return 'keys_missing';
  if (open.some((account) => account.removed !== true)) return 'campaigns_left';
  return open.length > 0 ? 'account_open' : null;
}
