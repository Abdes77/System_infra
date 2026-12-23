// What is true of a payment (autobuild/SPEC.md Q45.905): the facts of its row and one look at the
// provider become the new facts. Pure: types only are imported, and no clock is read. Looks may come
// late, twice and in any order; a fact that is there stays, so every order ends the same.
import type { PaymentAlarmCode } from './rows.ts';
import type { PaymentSnapshot, PaymentState, ProviderDispute, ProviderRefund } from './types.ts';

type DisputeState = ProviderDispute['state'];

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
  /** `paid_at` is set. */
  readonly paid: boolean;
  /** `expired_at` is set. */
  readonly expired: boolean;
  /** What was given back: the refunds that succeeded, at most the amount. */
  readonly refundedMinor: number;
  readonly refunds: readonly RefundFacts[];
  readonly disputeCount: number;
  readonly disputeState: DisputeState | null;
}

export interface MergedFacts {
  facts: PaymentFacts;
  /** `mismatch`: the look is not about this payment as it was agreed, and `facts` are the old ones. */
  outcome: 'changed' | 'no_change' | 'mismatch';
  /** What a person has to look at; with a mismatch its cause alone. */
  alarms: readonly PaymentAlarmCode[];
  /**
   * What became true just now. `disputed`: a dispute more that holds the money, or the first.
   * `refunded`: the refunds that succeeded and that the purpose has to hear of.
   */
  became: {
    paid: boolean;
    expired: boolean;
    disputed: boolean;
    refunded: readonly RefundFacts[];
  };
}

/** The state that follows from the facts; the order is that of `payments_state_check` (4531). */
export function stateOf(
  f: Pick<PaymentFacts, 'amountMinor' | 'paid' | 'expired' | 'refundedMinor' | 'disputeState'>,
): PaymentState {
  if (f.disputeState === 'open' || f.disputeState === 'lost') return 'disputed';
  if (f.paid) {
    if (f.refundedMinor >= f.amountMinor) return 'refunded';
    return f.refundedMinor > 0 ? 'partly_refunded' : 'paid';
  }
  return f.expired ? 'expired' : 'started';
}

/** The way of a dispute; a lost one can still be won, a won one is over. */
const DISPUTE_ORDER: readonly DisputeState[] = ['open', 'lost', 'won'];

/** Several disputes count as the one that is least far: money is held until the last is won. */
function disputeStateOf(disputes: readonly ProviderDispute[]): DisputeState | null {
  return DISPUTE_ORDER.find((state) => disputes.some((d) => d.state === state)) ?? null;
}

/** The disputes after the look: a snapshot with fewer, or with an earlier state, is an older one. */
function mergeDisputes(
  row: PaymentFacts,
  disputes: readonly ProviderDispute[],
): Pick<PaymentFacts, 'disputeCount' | 'disputeState'> {
  const state = disputeStateOf(disputes);
  const later =
    disputes.length > row.disputeCount ||
    (disputes.length === row.disputeCount &&
      state !== null &&
      row.disputeState !== null &&
      DISPUTE_ORDER.indexOf(state) > DISPUTE_ORDER.indexOf(row.disputeState));
  return later
    ? { disputeCount: disputes.length, disputeState: state }
    : { disputeCount: row.disputeCount, disputeState: row.disputeState };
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
function mergeRefunds(row: PaymentFacts, seen: readonly ProviderRefund[]): MergedRefunds {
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
  if (sum > row.amountMinor && sum > succeededMinor(row.refunds)) alarms.add('refund_excess');
  const same =
    refunds.length === row.refunds.length && refunds.every((r, i) => r === row.refunds[i]);
  return {
    refunds: same ? row.refunds : refunds,
    refundedMinor: Math.min(sum, row.amountMinor),
    refunded,
    alarms: [...alarms],
  };
}

/**
 * Merges one look at the provider into the facts of the locked row. The look must be about this
 * payment: its reference names it, and its session is the row's; a row without one takes it over.
 * The owner of the account can make a session with any reference, so one is only taken over
 * with our amount, and money counts only as exactly that amount. Refunds count once it is paid.
 */
export function mergeFacts(row: PaymentFacts, look: PaymentSnapshot): MergedFacts {
  const mismatch = (alarm: 'session_mismatch' | 'amount_mismatch'): MergedFacts => ({
    facts: row,
    outcome: 'mismatch',
    alarms: [alarm],
    became: { paid: false, expired: false, disputed: false, refunded: [] },
  });
  if (look.paymentRef !== row.id) return mismatch('session_mismatch');
  if (row.sessionId !== null && row.sessionId !== look.sessionId) {
    return mismatch('session_mismatch');
  }
  const agreed = look.amountMinor === row.amountMinor && look.currency === row.currency;
  if (!agreed && look.paid) return mismatch('amount_mismatch');
  if (!agreed && row.sessionId === null) return mismatch('session_mismatch');

  const paid = row.paid || look.paid;
  const ended = look.session === 'expired' || (look.session === 'complete' && look.failed);
  const { refunds, refundedMinor, refunded, alarms } = mergeRefunds(row, paid ? look.refunds : []);
  const facts: PaymentFacts = {
    ...row,
    sessionId: look.sessionId,
    intentId: row.intentId ?? look.intentId,
    paid,
    // Money wins: never expired after paid, and paid after expired is paid.
    expired: row.expired || (ended && !paid),
    refunds,
    refundedMinor,
    ...mergeDisputes(row, look.disputes),
  };
  const same = (Object.keys(facts) as (keyof PaymentFacts)[]).every((k) => facts[k] === row[k]);
  return {
    facts,
    outcome: same ? 'no_change' : 'changed',
    alarms,
    became: {
      paid: paid && !row.paid,
      expired: facts.expired && !row.expired,
      disputed:
        stateOf(facts) === 'disputed' &&
        (stateOf(row) !== 'disputed' || facts.disputeCount > row.disputeCount),
      refunded,
    },
  };
}
