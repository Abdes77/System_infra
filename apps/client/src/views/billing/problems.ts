// The words for a refused payment call (TUI08, QU08.9): every refusal of `billing.checkout`,
// `billing.preview` and `billing.change`, as a catalog key of the `billing` namespace and the
// numbers its text takes.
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
