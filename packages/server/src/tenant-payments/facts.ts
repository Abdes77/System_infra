// What is true of a payment (autobuild/SPEC.md Q45.905): the facts of its row and one look at the
// provider become the new facts. Pure: types only are imported, and no clock is read. Looks may come
// late, twice and in any order; a fact that is there stays, so every order ends the same.
import type { PaymentSnapshot, PaymentState, ProviderDispute } from './types.ts';

type DisputeState = ProviderDispute['state'];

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
  readonly refundedMinor: number;
  readonly disputeCount: number;
  readonly disputeState: DisputeState | null;
}

export interface MergedFacts {
  facts: PaymentFacts;
  /** `mismatch`: the look is not about this payment as it was agreed, and `facts` are the old ones. */
  outcome: 'changed' | 'no_change' | 'mismatch';
  alarm: 'session_mismatch' | 'amount_mismatch' | null;
  /** What became true just now. `disputed`: a dispute more that holds the money, or the first. */
  became: { paid: boolean; expired: boolean; disputed: boolean };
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

/**
 * Merges one look at the provider into the facts of the locked row. The look must be about this
 * payment: its reference names it, and its session is the row's; a row without one takes it over.
 * The owner of the account can make a session with any reference, so one is only taken over
 * with our amount, and money counts only as exactly that amount. Refunds are not read here.
 */
export function mergeFacts(row: PaymentFacts, look: PaymentSnapshot): MergedFacts {
  const mismatch = (alarm: 'session_mismatch' | 'amount_mismatch'): MergedFacts => ({
    facts: row,
    outcome: 'mismatch',
    alarm,
    became: { paid: false, expired: false, disputed: false },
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
  const facts: PaymentFacts = {
    ...row,
    sessionId: look.sessionId,
    intentId: row.intentId ?? look.intentId,
    paid,
    // Money wins: never expired after paid, and paid after expired is paid.
    expired: row.expired || (ended && !paid),
    ...mergeDisputes(row, look.disputes),
  };
  const same = (Object.keys(facts) as (keyof PaymentFacts)[]).every((k) => facts[k] === row[k]);
  return {
    facts,
    outcome: same ? 'no_change' : 'changed',
    alarm: null,
    became: {
      paid: paid && !row.paid,
      expired: facts.expired && !row.expired,
      disputed:
        stateOf(facts) === 'disputed' &&
        (stateOf(row) !== 'disputed' || facts.disputeCount > row.disputeCount),
    },
  };
}
