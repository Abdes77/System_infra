// What the running campaigns of one account can cost up to and including the 7th day, and what an account can
// cost in all (Q41.1240, `need` and `cost(b)`). Pure: every cost is the guard's own `worstCase` of the guard's
// input, there is no second formula here. Whatever cannot be known answers null, and then nothing is sent.
import {
  CAPABILITIES,
  type ChangeAction,
  type GuardAccount,
  type GuardInput,
  worstCase,
} from '@erp/ads';
import { addDays, fromLocal } from '@erp/formula/dates';
import { isTimeZone, localDay } from '@erp/money';
import { big, max } from './deposit-amount.ts';
import { HOUR_MS } from './look-times.ts';

type CostInput = Omit<GuardInput, 'changes' | 'approved'>;

/** Every instant the guard reads is before it: a text of a day up to 9998 with any offset. */
const AFTER_EVERY_NOW = Date.UTC(9999, 0, 2);

/** The last of the 7 days, today counted; null when the instant or the zone is none. */
function lastOfWeek(now: string, timeZone: string): string | null {
  const at = Date.parse(now);
  // the guard reads no instant before 1970 or after 9998 either, and a later one has no day in a zone
  if (!(at >= 0 && at < AFTER_EVERY_NOW) || !isTimeZone(timeZone)) return null;
  const day = addDays(localDay(new Date(at), timeZone), 6);
  return typeof day === 'string' ? day : null;
}

/** A text that is no day stays as it is: the guard must still find it. */
const cutDay = (day: string, last: string): string =>
  day > last && addDays(day, 0) === day ? last : day;

function cutAction(action: ChangeAction, last: string): ChangeAction {
  switch (action.kind) {
    case 'create_campaign':
      return { ...action, endDay: cutDay(action.endDay, last) };
    case 'set_end_day':
      return { ...action, toDay: cutDay(action.toDay, last) };
    default:
      return action;
  }
}

/** A copy in which no campaign of the account, nor one that a change in flight makes, runs after `last`. */
function cutTo(input: CostInput, accountId: string, last: string): CostInput {
  return {
    ...input,
    accounts: input.accounts.map((account) =>
      account.id === accountId
        ? {
            ...account,
            items: account.items.map((item) => ({
              ...item,
              endDay: item.endDay === null ? last : cutDay(item.endDay, last),
            })),
          }
        : account,
    ),
    inFlight: input.inFlight.map((change) =>
      change.accountId === accountId
        ? { ...change, action: cutAction(change.action, last) }
        : change,
    ),
  };
}

/**
 * The first day whose figures can still change, as the guard has it: a day is settled when it was over
 * `settleHours` before the figures were read. For an account that the guard could compute.
 */
function firstOpenDay(now: string, account: GuardAccount): string {
  const { platform, timeZone, figuresReadAt, from } = account;
  if (figuresReadAt === null) return from;
  const readAt = Math.min(Date.parse(figuresReadAt), Date.parse(now));
  const settledTo = readAt - CAPABILITIES[platform].spend.settleHours * HOUR_MS;
  const day = localDay(new Date(settledTo), timeZone);
  // a clock put back over midnight shows a day again that was over
  const next = addDays(day, 1);
  const nextStart = typeof next === 'string' ? fromLocal(next, 0, 0, timeZone) : next;
  const isOver = typeof nextStart === 'string' && Date.parse(nextStart) <= settledTo;
  return isOver && typeof next === 'string' ? next : day;
}

/** The guard's figure for all days that are not settled, and what was read since `from`; null: unknown. */
function costsOf(input: CostInput, account: GuardAccount) {
  const figures = worstCase(input)[account.id];
  if (!figures) return null;
  const open = firstOpenDay(input.now, account);
  let settled = 0n;
  let readOnOpen = 0n;
  for (const { day, minor } of account.spend) {
    // earlier days are in `spentBeforeMinor`
    if (day < account.from) continue;
    if (day < open) settled += big(minor);
    else readOnOpen += big(minor);
  }
  return { settled, readOnOpen, untilEnd: big(figures.untilEndMinor) };
}

const accountIn = ({ accounts }: CostInput, accountId: string) =>
  accounts.find(({ id }) => id === accountId);

/** Null beyond the safe integers, which the guard calls unknown too. */
function known(amount: bigint): number | null {
  const result = Number(amount);
  return Number.isSafeInteger(result) ? result : null;
}

/**
 * The most the campaigns of the account can still cost up to and including the 7th day in its zone, today
 * counted and everything in flight counted. What was read on days that are not settled is spent already. A
 * campaign without an end day counts for the 7 days. Null: unknown.
 */
export function needOf(input: CostInput, accountId: string): number | null {
  const account = accountIn(input, accountId);
  const last = account && lastOfWeek(input.now, account.timeZone);
  if (!account || !last) return null;
  const costs = costsOf(cutTo(input, accountId, last), account);
  return costs && known(max(0n, costs.untilEnd - costs.readOnOpen));
}

/**
 * What the account has spent since it exists and can still cost up to its end days, never below what was
 * booked. Null: unknown. A `bookedMinor` that is no whole safe amount throws.
 */
export function costOf(input: CostInput, accountId: string, bookedMinor: number): number | null {
  const booked = big(bookedMinor);
  const account = accountIn(input, accountId);
  const costs = account && costsOf(input, account);
  if (!costs) return null;
  return known(max(booked, big(account.spentBeforeMinor) + costs.settled + costs.untilEnd));
}
