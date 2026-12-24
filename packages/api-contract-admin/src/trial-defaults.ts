// What a trial offer holds back where staff set nothing (docs/design/part-06.md 2.15): the one place
// of these values outside the database. They equal the defaults of the columns `features_off` and
// `limits` of `platform.trial_offers` (0640_billing_plans.sql; packages/server-admin/test/trials
// compares them), so a change here needs a migration. Its only import is a type: the staff app
// loads this file without the contract.
import type { TrialOffer } from './contract.ts';

export const TRIAL_DEFAULTS: Pick<TrialOffer, 'featuresOff' | 'limits'> = {
  featuresOff: ['domains.custom'],
  // The guards against abuse of a free trial. A key an offer lacks would be the plan's own value.
  limits: {
    'email.external': 0,
    'ai.tokens_month': 200_000,
    'storage.bytes': 1_073_741_824,
    'rate.key': 60,
  },
};

/** The limits an offer is stored with: the given ones, and the default of each absent guard. */
export const withTrialGuards = (limits: TrialOffer['limits']): TrialOffer['limits'] => ({
  ...TRIAL_DEFAULTS.limits,
  ...limits,
});
