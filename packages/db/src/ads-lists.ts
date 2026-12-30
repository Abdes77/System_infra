// The closed lists of advertising that the platform database checks too (track TADS, platform
// migrations 4115, 4117, 4119 and 4177). A test of `packages/db/test` compares each with its check.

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

/**
 * The advertising platforms, the same names as `AdsPlatform` of `@erp/server`. The table
 * `platform.ads_platforms` has one row more, `all`, that counts for every platform.
 */
export const ADS_PLATFORM_KEYS = [
  'google',
  'meta',
  'microsoft',
  'tiktok',
  'linkedin',
  'amazon',
] as const;
export type AdsPlatformKey = (typeof ADS_PLATFORM_KEYS)[number];

/**
 * Why the breaker of a platform is open: `failures` for 60 minutes, `over_limit` (an account spent
 * more than its limit) until staff close it.
 */
export const ADS_BREAKER_REASONS = ['failures', 'over_limit'] as const;
export type AdsBreakerReason = (typeof ADS_BREAKER_REASONS)[number];

/**
 * What a tenant can hold a route for (`platform.ads_routes`, migration 4119). `hook` belongs to TADI,
 * `target` (a result target such as a Meta dataset) to TADC. Compared with its check by
 * `packages/db/test/ads-routes.test.ts`.
 */
export const ADS_ROUTE_KINDS = ['account', 'page', 'form', 'hook', 'target'] as const;
export type AdsRouteKind = (typeof ADS_ROUTE_KINDS)[number];

/**
 * What a person must hear of, counted per tenant, platform and day in `platform.ads_alarms` (migration
 * 4177, Q41.1183). Under `stripe` that table knows only the codes of prepaid money
 * (`AdsFundsAlarmCode`). Compared with its check by `packages/db/test/ads-alarm-codes.test.ts`.
 */
export const ADS_ALARM_CODES = [
  'wrong_account',
  'our_mistake',
  'created_twice',
  'gave_up',
  'pause_failed',
  'breaker',
  'over_limit',
  'changed_outside',
  'ceiling',
  'exposure',
  'billing',
  'policy',
  'lost_access',
  'feature_off_running',
  'cap_failed',
  'too_large',
  'place_unclear',
  // TADP and TADA.
  'rule_note',
  'rule_last_ad',
  'brief_incomplete',
  'plan_invalid',
  'plan_waiting',
  // Later steps of TADS.
  'budget_unreadable',
  'change_stuck',
  'account_malformed',
  'booking_late',
  'refund_left',
  'fees_unread',
  // TADI.
  'scope_lost',
  'leads_unbound',
  'leads_waiting',
  'leads_behind',
  'leads_no_access',
  'leads_maybe_lost',
  'lead_missing',
  'lead_unreadable',
  'lead_foreign',
] as const;
export type AdsAlarmCode = (typeof ADS_ALARM_CODES)[number];
