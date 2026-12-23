// What is true of a payment (autobuild/SPEC.md Q45.905): the facts of its row and one look at the
// provider become the new facts. Pure: types only are imported, and no clock is read. Looks may come
// late, twice and in any order. A fact that only grows stays once it is there; a dispute can go back
// and counts only from the latest look. So every order ends the same.
import type { PaymentAlarmCode } from './rows.ts';
import type {
  DisputeState,
  PaymentSnapshot,
  PaymentState,
  ProviderDispute,
  ProviderRefund,
} from './types.ts';

/** `requested`: asked for here, and not yet known whether money left. */
export type RefundState = 'requested' | ProviderRefund['state'];

/** One refund of a payment (`tenant.payment_refunds`, 4533). */
export interface RefundFacts {
  /** Null for one that is new and has no row yet. */
  readonly id: string | null;
  /** `own`: asked for here. `provider`: made at the provider, by hand or by who knows whom. */
  readonly source: 'own' | 'provider';
  readonly providerRefundId: string | null;
  readonly amountMinor: number;
  readonly state: RefundState;
  /** The handler of the purpose has been called for it. */
  readonly told: boolean;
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
  /** What was given back: the refunds that succeeded, at most what came in. */
  readonly refundedMinor: number;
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
   * refunds that succeeded and that the purpose has to hear of.
   */
  became: {
    paid: boolean;
    differs: boolean;
    waiting: boolean;
    expired: boolean;
    disputed: boolean;
    refunded: readonly RefundFacts[];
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

/** The way of a refund; the bank can still return one that succeeded. */
const REFUND_ORDER: readonly RefundState[] = ['requested', 'pending', 'succeeded', 'failed'];

const succeededMinor = (refunds: readonly RefundFacts[]): number =>
  refunds.reduce((sum, r) => sum + (r.state === 'succeeded' ? r.amountMinor : 0), 0);

interface MergedRefunds {
  refunds: readonly RefundFacts[];
  refundedMinor: number;
  refunded: readonly RefundFacts[];
  alarms: PaymentAlarmCode[];
}

/**
 * The refunds after the look. One at the provider is known by its id. Else it is the own one its
 * reference names, when that one still waits for its answer and has the same amount: anybody
 * with the account can write a reference. Else it is new here, and counts like any other. A refund
 * the look does not show stays as it is.
 */
function mergeRefunds(
  row: PaymentFacts,
  receivedMinor: number,
  seen: readonly ProviderRefund[],
): MergedRefunds {
  const refunds = [...row.refunds];
  const alarms = new Set<PaymentAlarmCode>();
  for (const { id, refundRef, amountMinor, state } of seen) {
    if (amountMinor < 1) continue;
    const named = refunds.findIndex(
      (r) => r.source === 'own' && r.id !== null && r.id === refundRef,
    );
    const own = refunds[named];
    const waits = own?.state === 'requested' && own.providerRefundId === null;
    let at = refunds.findIndex((r) => r.providerRefundId === id);
    if (at < 0 && waits && own.amountMinor === amountMinor) at = named;
    const known = refunds[at];
    if (known === undefined) {
      refunds.push({
        id: null,
        source: 'provider',
        providerRefundId: id,
        amountMinor,
        state,
        told: false,
      });
      // Ours has its refund already, or was refused: this is money beside it.
      if (own !== undefined && !waits && state !== 'failed') alarms.add('refund_double');
    } else if (REFUND_ORDER.indexOf(state) > REFUND_ORDER.indexOf(known.state)) {
      refunds[at] = { ...known, providerRefundId: id, state };
      if (known.state === 'succeeded') alarms.add('refund_returned');
    }
  }
  const refunded: RefundFacts[] = [];
  for (const [at, refund] of refunds.entries()) {
    if (refund.state !== 'succeeded' || refund.told) continue;
    const told = { ...refund, told: true };
    refunds[at] = told;
    refunded.push(told);
  }
  const sum = succeededMinor(refunds);
  if (sum > receivedMinor && sum > succeededMinor(row.refunds)) alarms.add('refund_excess');
  const same =
    refunds.length === row.refunds.length && refunds.every((r, i) => r === row.refunds[i]);
  return {
    refunds: same ? row.refunds : refunds,
    refundedMinor: Math.min(sum, receivedMinor),
    refunded,
    alarms: [...alarms],
  };
}

/**
 * Merges one look at the provider into the facts of the locked row. The look must be about this
 * payment: its reference names it, and its session is the row's; a row without one takes it over.
 * The owner of the account can make a session with any reference, so one is only taken over with
 * our amount, or when money came in through it. `latest`: the look began later than every one whose
 * facts were merged before. Refunds and disputes count once money came in.
 */
export function mergeFacts(row: PaymentFacts, look: PaymentSnapshot, latest: boolean): MergedFacts {
  const mismatch = (alarm: 'session_mismatch' | 'amount_mismatch'): MergedFacts => ({
    facts: row,
    outcome: 'mismatch',
    alarms: [alarm],
    became: {
      ...{ paid: false, differs: false, waiting: false, expired: false },
      ...{ disputed: false, refunded: [] },
    },
    answerBy: null,
  });
  if (look.paymentRef !== row.id) return mismatch('session_mismatch');
  if (row.sessionId !== null && row.sessionId !== look.sessionId) {
    return mismatch('session_mismatch');
  }
  const agreed = look.amountMinor === row.amountMinor && look.currency === row.currency;
  const pays = look.paid && look.amountMinor > 0;
  if (!agreed && !pays && row.sessionId === null) return mismatch('session_mismatch');
  const before = row.receivedMinor > 0;
  // One session is paid once: money that is there and another sum cannot both be true.
  const same = look.amountMinor === row.receivedMinor && look.currency === row.receivedCurrency;
  if (pays && before && !same) return mismatch('amount_mismatch');

  const cameIn = pays && !before;
  const received = cameIn
    ? { receivedMinor: look.amountMinor, receivedCurrency: look.currency }
    : { receivedMinor: row.receivedMinor, receivedCurrency: row.receivedCurrency };
  const { receivedMinor } = received;
  const money = receivedMinor > 0;
  const ended = look.session === 'expired' || (look.session === 'complete' && look.failed);
  const expired = row.expired || (ended && !money);
  const { refunds, refundedMinor, refunded, alarms } = mergeRefunds(
    row,
    receivedMinor,
    money ? look.refunds : [],
  );
  const facts: PaymentFacts = {
    ...row,
    ...received,
    sessionId: look.sessionId,
    intentId: row.intentId ?? look.intentId,
    paid: row.paid || (cameIn && agreed),
    // Money wins: never expired or waiting after it came in, and paid after expired is paid.
    waiting: row.waiting || (look.session === 'complete' && !money && !expired),
    expired,
    refunds,
    refundedMinor,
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
      refunded,
    },
    answerBy: answerByOf(look.disputes),
  };
}
