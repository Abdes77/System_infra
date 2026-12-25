// What a trial offer holds back where staff set nothing (docs/design/part-06.md 2.15): the one place
// of these values outside the database, for the staff API and page and for the request path. They
// equal the defaults of the columns `features_off` and `limits` of `platform.trial_offers`
// (0640_billing_plans.sql; packages/server-admin/test/trials compares them), so a change here needs
// a migration. Pure and browser-safe.

export const TRIAL_DEFAULTS: { featuresOff: string[]; limits: Record<string, number> } = {
  featuresOff: ['domains.custom'],
  // The guards against abuse of a free trial. A key an offer lacks would be the plan's own value.
  limits: {
    'email.external': 0,
    'ai.tokens_month': 200_000,
    'storage.bytes': 1_073_741_824,
    'rate.key': 60,
  },
};

/** The given limits of a trial, and the default of each guard that is absent from them. */
export const withTrialGuards = (
  limits: Readonly<Record<string, number>>,
): Record<string, number> => ({ ...TRIAL_DEFAULTS.limits, ...limits });
