// What is true of a payment (autobuild/SPEC.md Q45.905): the facts of its row and one look at the
// provider become the new facts. Pure: types only are imported, and no clock is read. Looks may come
// late, twice and in any order. A fact that only grows stays once it is there; what can go back, a
// dispute and what was given back, counts only from the latest look. So every order ends the same.
//
// What was given back is the provider's own total, whoever gave it. Our refunds have rows beside it,
// which say what became of a command and hold its amount until the total has it.
import type { PaymentAlarmCode } from './rows.ts';
import type {
  DisputeState,
  PaymentSnapshot,
  PaymentState,
  ProviderDispute,
  ProviderRefund,
} from './types.ts';

/**
 * `asked`: not known yet whether money left. `done`: it is in the provider's total, also while a
 * bank still works on it. `failed`: no money left, or it came back.
 */
export type RefundState = 'asked' | 'done' | 'failed';

/** One of our refunds of a payment (`tenant.payment_refunds`, 4533). */
export interface RefundFacts {
  readonly id: string;
  readonly providerRefundId: string | null;
  readonly amountMinor: number;
  readonly state: RefundState;
}

/** What a payment row holds of the agreement and of the provider. */
export interface PaymentFacts {
  readonly id: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly sessionId: string | null;
  readonly intentId: string | null;
  /** What came in, in `receivedCurrency`; 0 and null: nothing yet. Set once. */
  readonly receivedMinor: number;
  readonly receivedCurrency: string | null;
  /** `paid_at` is set: it counts as paid. */
  readonly paid: boolean;
  /** `waiting_at` is set. */
  readonly waiting: boolean;
  /** `expired_at` is set. */
  readonly expired: boolean;
  /** The provider's total of what was given back, by whomever, at most what came in. */
  readonly refundedMinor: number;
  /** A refund of the provider is still under way. */
  readonly refundPending: boolean;
  /** Ours, whatever became of them. */
  readonly refunds: readonly RefundFacts[];
  readonly dispute: DisputeState | null;
}

export interface MergedFacts {
  facts: PaymentFacts;
  /** `mismatch`: the look is not about this payment as it was agreed, and `facts` are the old ones. */
  outcome: 'changed' | 'no_change' | 'mismatch';
  /** What a person has to look at; with a mismatch its cause alone. */
  alarms: readonly PaymentAlarmCode[];
  /**
   * What became true just now. `disputed`: `dispute` is another one than before. `refunded`: the
   * difference of what was given back, below 0 when a refund failed.
   */
  became: {
    paid: boolean;
    differs: boolean;
    waiting: boolean;
    expired: boolean;
    disputed: boolean;
    refunded: number;
  };
  /** The first moment at which an open dispute of the look can no longer be answered. */
  answerBy: Date | null;
}

/** The state that follows from the facts; the order is that of `payments_state_check` (4531). */
export function stateOf(
  f: Pick<PaymentFacts, 'receivedMinor' | 'refundedMinor' | 'paid' | 'waiting' | 'expired'>,
): PaymentState {
  if (f.receivedMinor > 0) {
    if (f.refundedMinor >= f.receivedMinor) return 'refunded';
    if (!f.paid) return 'differs';
    return f.refundedMinor > 0 ? 'partly_refunded' : 'paid';
  }
  if (f.expired) return 'expired';
  return f.waiting ? 'waiting' : 'started';
}

/** Several disputes count as one: money is held while one is open, and gone when one was lost. */
const DISPUTE_ORDER: readonly DisputeState[] = ['open', 'lost', 'won'];

/** The dispute a look shows; null: none, which is no news, as the provider forgets none. */
function disputeOf(disputes: readonly ProviderDispute[]): DisputeState | null {
  return DISPUTE_ORDER.find((state) => disputes.some((d) => d.state === state)) ?? null;
}

/** The earliest end of the time to answer among the disputes that are open. */
function answerByOf(disputes: readonly ProviderDispute[]): Date | null {
  const times = disputes.flatMap((d) => (d.state === 'open' && d.dueBy ? [d.dueBy.getTime()] : []));
  return times.length === 0 ? null : new Date(Math.min(...times));
}

// ---- refunds ----

/** A refund that is not over without money; one a bank still works on counts, as at the provider. */
const isLive = (refund: ProviderRefund): boolean => refund.state !== 'failed';

const sumOf = (refunds: readonly ProviderRefund[]): number =>
  refunds.reduce((sum, r) => sum + r.amountMinor, 0);

/**
 * Whether a refund at the provider is this one of ours: it names it, and the amount is its own.
 * Anybody with the account can write a name there later, and nobody can change an amount.
 */
export const isRefundOf = (
  own: Pick<RefundFacts, 'id' | 'amountMinor'>,
  seen: ProviderRefund,
): boolean => seen.refundRef === own.id && seen.amountMinor === own.amountMinor;

/**
 * Whether a look read the list of refunds before one that is stored already did. Two looks that
 * overlap may do so in the other order than they began. The provider forgets no refund, and one
 * that failed stays failed: a list that says otherwise is the older one, and it would make a sum
 * smaller that was given back.
 */
function isBehind(row: PaymentFacts, seen: readonly ProviderRefund[]): boolean {
  if (sumOf(seen) < row.refundedMinor) return true;
  return row.refunds.some(({ providerRefundId, state }) => {
    if (providerRefundId === null) return false;
    const there = seen.find((r) => r.id === providerRefundId);
    return there === undefined || (state === 'failed' && isLive(there));
  });
}

type MergedRefunds = Pick<PaymentFacts, 'refunds' | 'refundedMinor' | 'refundPending'> & {
  alarms: PaymentAlarmCode[];
};

/** What was given back by the latest look, and what became of ours. */
function mergeRefunds(
  row: PaymentFacts,
  receivedMinor: number,
  seen: readonly ProviderRefund[],
): MergedRefunds {
  const alarms = new Set<PaymentAlarmCode>();
  const known = new Set(row.refunds.map((r) => r.providerRefundId));
  const refunds = row.refunds.map((own): RefundFacts => {
    // One that is another's already is not this one's, whatever name was written on it since.
    const named = seen.filter(
      (r) => r.id === own.providerRefundId || (!known.has(r.id) && isRefundOf(own, r)),
    );
    const its =
      named.find((r) => r.id === own.providerRefundId) ?? named.findLast(isLive) ?? named.at(-1);
    // Ours has its refund, or came back: this is money beside it.
    if (named.some((r) => r !== its && isLive(r))) alarms.add('refund_double');
    if (its === undefined) return own;
    const state = isLive(its) ? 'done' : 'failed';
    if (its.id === own.providerRefundId && state === own.state) return own;
    return { ...own, providerRefundId: its.id, state };
  });
  const live = seen.filter(isLive);
  const sum = sumOf(live);
  if (sum > receivedMinor) alarms.add('refund_excess');
  return {
    refunds: refunds.every((r, i) => r === row.refunds[i]) ? row.refunds : refunds,
    refundedMinor: Math.min(sum, receivedMinor),
    refundPending: live.some((r) => r.state === 'pending'),
    alarms: [...alarms],
  };
}

// ---- one look ----

/**
 * Why a look is not about this payment as it was agreed, or null. It must name the payment, and its
 * session must be the row's; a row without one takes it over. The owner of the account can make a
 * session with any reference, so one is only taken over with our amount, or when money came in
 * through it. One session is paid once: money that is there and another sum cannot both be true.
 */
export function mismatchOf(
  row: PaymentFacts,
  look: PaymentSnapshot,
): 'session_mismatch' | 'amount_mismatch' | null {
  if (look.paymentRef !== row.id) return 'session_mismatch';
  if (row.sessionId !== null && row.sessionId !== look.sessionId) return 'session_mismatch';
  const agreed = look.amountMinor === row.amountMinor && look.currency === row.currency;
  const pays = look.paid && look.amountMinor > 0;
  if (!agreed && !pays && row.sessionId === null) return 'session_mismatch';
  const same = look.amountMinor === row.receivedMinor && look.currency === row.receivedCurrency;
  return pays && row.receivedMinor > 0 && !same ? 'amount_mismatch' : null;
}

/**
 * Merges one look at the provider into the facts of the locked row. `latest`: the look began later
 * than every one whose facts were merged before. Refunds and disputes count once money came in.
 */
export function mergeFacts(row: PaymentFacts, look: PaymentSnapshot, latest: boolean): MergedFacts {
  const alarm = mismatchOf(row, look);
  if (alarm !== null) {
    return {
      facts: row,
      outcome: 'mismatch',
      alarms: [alarm],
      became: {
        ...{ paid: false, differs: false, waiting: false, expired: false },
        ...{ disputed: false, refunded: 0 },
      },
      answerBy: null,
    };
  }
  const agreed = look.amountMinor === row.amountMinor && look.currency === row.currency;
  const cameIn = look.paid && look.amountMinor > 0 && row.receivedMinor === 0;
  const received = cameIn
    ? { receivedMinor: look.amountMinor, receivedCurrency: look.currency }
    : { receivedMinor: row.receivedMinor, receivedCurrency: row.receivedCurrency };
  const { receivedMinor } = received;
  const money = receivedMinor > 0;
  const ended = look.session === 'expired' || (look.session === 'complete' && look.failed);
  const expired = row.expired || (ended && !money);
  const takesRefunds = latest && money && !isBehind(row, look.refunds);
  const { alarms, ...refunds } = takesRefunds
    ? mergeRefunds(row, receivedMinor, look.refunds)
    : { alarms: [] };
  const facts: PaymentFacts = {
    ...row,
    ...received,
    sessionId: look.sessionId,
    intentId: row.intentId ?? look.intentId,
    paid: row.paid || (cameIn && agreed),
    // Money wins: never expired or waiting after it came in, and paid after expired is paid.
    waiting: row.waiting || (look.session === 'complete' && !money && !expired),
    expired,
    ...refunds,
    dispute: (latest && money ? disputeOf(look.disputes) : null) ?? row.dispute,
  };
  const known = (Object.keys(facts) as (keyof PaymentFacts)[]).every((k) => facts[k] === row[k]);
  return {
    facts,
    outcome: known ? 'no_change' : 'changed',
    alarms,
    became: {
      paid: facts.paid && !row.paid,
      differs: cameIn && !agreed,
      waiting: facts.waiting && !row.waiting,
      expired: facts.expired && !row.expired,
      disputed: facts.dispute !== row.dispute,
      refunded: facts.refundedMinor - row.refundedMinor,
    },
    answerBy: answerByOf(look.disputes),
  };
}
