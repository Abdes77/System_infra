// The closed lists of advertising that the platform database checks too (track TADS, platform
// migration 4115). `packages/db/test/ads-due.test.ts` compares each with its check.

/**
 * The kinds of runs a tenant can be due for (`platform.ads_due`). `accounts`, `deposits`, `decide`,
 * `plan` and `leads` belong to later tracks (TADM, TADP, TADA, TADI).
 */
export const ADS_DUE_KINDS = [
  'watch',
  'figures',
  'structure',
  'end_days',
  'accounts',
  'deposits',
  'decide',
  'plan',
  'leads',
] as const;
export type AdsDueKind = (typeof ADS_DUE_KINDS)[number];
