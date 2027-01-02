// The words for a refused payment call (TUI08, QU08.9): every refusal of `billing.checkout`,
// `billing.preview` and `billing.change`, as a catalog key of the `billing` namespace and the
// numbers its text takes.
import type { BillingCancelRefusal } from '@erp/api-contract';
import { errorCode } from '../../api';

export interface BillingProblem {
  key: string;
  values?: Record<string, number>;
}

const REFUSALS: Readonly<Record<string, string>> = {
  has_subscription: 'problems.hasSubscription',
  payment_processing: 'problems.paymentProcessing',
  plan_not_available: 'problems.planNotAvailable',
  seats_out_of_range: 'problems.seatsOutOfRange',
  no_price: 'problems.noPrice',
  no_subscription: 'problems.noSubscription',
  invalid_proration_date: 'problems.previewExpired',
  amount_changed: 'problems.amountChanged',
  changed_meanwhile: 'problems.changedMeanwhile',
  preview_unavailable: 'problems.previewUnavailable',
  metered_interval: 'problems.meteredInterval',
};

/** `no_subscription` and `changed_meanwhile` mean something else here than for a change of plan. */
const CANCEL_REFUSALS: Readonly<Record<BillingCancelRefusal, string>> = {
  no_subscription: 'problems.nothingToEnd',
  changed_meanwhile: 'problems.endChanged',
  already_ended: 'problems.alreadyEnded',
};

interface ErrorData {
  issues?: { code?: string }[];
  used?: number;
}

export function billingProblem(error: unknown): BillingProblem {
  const code = errorCode(error);
  const data = (error as { data?: ErrorData } | null)?.data;
  if (code === 'VALIDATION') {
    const refusal = data?.issues?.[0]?.code ?? '';
    return { key: REFUSALS[refusal] ?? 'problems.other' };
  }
  if (code === 'SEAT_LIMIT' && typeof data?.used === 'number') {
    return { key: 'problems.seatLimit', values: { used: data.used } };
  }
  if (code === 'SERVICE_UNAVAILABLE') return { key: 'problems.unavailable' };
  if (code === 'FORBIDDEN') return { key: 'problems.notAllowed' };
  return { key: 'problems.other' };
}

/** The words for a refused `billing.cancel` or `billing.resume`. */
export function cancelProblem(error: unknown): BillingProblem {
  const data = (error as { data?: ErrorData } | null)?.data;
  const refusal = data?.issues?.[0]?.code as BillingCancelRefusal | undefined;
  if (errorCode(error) === 'VALIDATION' && refusal && Object.hasOwn(CANCEL_REFUSALS, refusal)) {
    return { key: CANCEL_REFUSALS[refusal] };
  }
  return billingProblem(error);
}

/** A refused next offer, by the code of `billing.takeOffer`; what is not here means the same as for a payment. */
const OFFER_REFUSALS: Readonly<Record<string, string | undefined>> = {
  not_open: 'problems.offerNotOpen',
  no_offer: 'problems.offerNone',
  offer_changed: 'problems.offerChanged',
  already_used: 'problems.offerUsed',
  not_ended: 'problems.offerNotEnded',
  has_debt: 'problems.offerDebt',
  deletion_started: 'problems.offerDeletion',
};

/** The words for a refused `billing.takeOffer`. */
export function offerProblem(error: unknown): BillingProblem {
  const code = errorCode(error);
  const data = (error as { data?: ErrorData & { limit?: number } } | null)?.data;
  const refusal = data?.issues?.[0]?.code;
  const key = code === 'VALIDATION' && refusal ? OFFER_REFUSALS[refusal] : undefined;
  if (key) return { key };
  if (code === 'NOT_FOUND') return { key: 'problems.offerNone' };
  if (code === 'SEAT_LIMIT' && data?.used !== undefined && data.limit !== undefined) {
    return { key: 'next.tooMany', values: { used: data.used, limit: data.limit } };
  }
  return billingProblem(error);
}
