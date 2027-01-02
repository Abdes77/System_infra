// Whether a company's billing state brings what an offer takes away and limits: a running trial's offer,
// and an offer without an end, whose state is `active` (`platform_api.billing_state`, migration 5998).
// The one place that says so for the request path (`applyTrial` and the locks of the shell in
// `@erp/server`) and for the jobs (`jobFeatures` in `@erp/jobs`), so that none of them goes by a state.
import type { BillingState } from './contract.ts';

/** What `billing_state` says of an offer; a caller that reads the features alone names them alone. */
export type OfferValues = Pick<BillingState, 'trialFeaturesOff'> &
  Partial<Pick<BillingState, 'trialLimits'>>;

/** True when an offer is in force. Either value is enough: a limit without a feature is an offer too. */
export const offerInForce = ({ trialFeaturesOff, trialLimits }: OfferValues): boolean =>
  trialFeaturesOff !== null || (trialLimits ?? null) !== null;
