// What differs between the platforms (Q41.1203), and nowhere else: `ManagedPlatform` is derived from
// the keys. Each value names the page it rests on; all were fetched and read on 24 December 2026.
// "ours" marks what no page says.
import type { AdsPlatform } from '@erp/ads';

export interface PlatformRule {
  /** When the tenant's Page or account is needed, seen from the making of our account. */
  readonly identity: 'none' | 'before_creating' | 'after_creating';
  /** The platform's list is read for the new id before the row is made. */
  readonly readBack: boolean;
  /** Who attaches the way of paying to a new account. */
  readonly billingBy: 'staff' | 'staff_unless_billing_id' | 'deposit';
  /** Whether the manager's `billingId` goes into `createAccount`. */
  readonly passesBillingId: boolean;
  /** A further staff task before the account opens. */
  readonly extra: 'smart_plus' | null;
  /** The platform's own way at the end: by its interface, staff by hand, left, or later by us. */
  readonly closes: 'api' | 'staff' | 'leave' | 'later';
  /** A freed slot counts no more. Also `v_reusable` of migration 4121. */
  readonly reusable: boolean;
  /** Places by default: accounts at once, new ones in 7 days. Also `v_defaults` of migration 4121. */
  readonly slots: { readonly active: number; readonly perWeek: number };
}

function frozen<T extends Record<string, PlatformRule>>(rules: T): Readonly<T> {
  for (const rule of Object.values(rules)) {
    Object.freeze(rule.slots);
    Object.freeze(rule);
  }
  return Object.freeze(rules);
}

export const PLATFORM_RULES = frozen({
  google: {
    // https://developers.google.com/google-ads/api/docs/account-management/create-account (name,
    // currency, zone; no Page)
    identity: 'none',
    // https://developers.google.com/google-ads/api/docs/account-management/create-account (the call
    // answers the new id)
    readBack: false,
    // https://developers.google.com/google-ads/api/docs/billing/overview (billing by interface only
    // with monthly invoicing), https://support.google.com/google-ads/answer/9357347
    billingBy: 'staff_unless_billing_id',
    // https://developers.google.com/google-ads/api/docs/billing/overview (the manager's payments
    // account; the wire has no field for it and drops it)
    passesBillingId: true,
    // https://developers.google.com/google-ads/api/docs/account-management/create-account (names no
    // further approval)
    extra: null,
    // https://support.google.com/google-ads/answer/7527351 (an admin of the manager cancels a
    // client account in the screens),
    // https://developers.google.com/google-ads/api/fields/v26/customer (`status` is output only)
    closes: 'staff',
    // https://support.google.com/google-ads/answer/7526520 (cancelled accounts do not count towards
    // the active limit)
    reusable: true,
    // https://support.google.com/google-ads/answer/7526520 (50 active at first),
    // https://support.google.com/google-ads/answer/6372658 (15 billing setups a week)
    slots: { active: 50, perWeek: 15 },
  },
  meta: {
    // https://developers.facebook.com/docs/graph-api/reference/business/adaccount/ (the Page is
    // `end_advertiser`, required and never changed once set),
    // https://www.facebook.com/business/help/975570072950669 (every advertiser needs a Page)
    identity: 'before_creating',
    // https://developers.facebook.com/docs/graph-api/reference/business/adaccount/ (the call
    // answers the new id)
    readBack: false,
    // https://developers.facebook.com/docs/business-management-apis/business-asset-management/guides/ad-accounts
    // (the call attaches only a credit line of ours); that staff attach anything else is ours
    billingBy: 'staff_unless_billing_id',
    // https://developers.facebook.com/docs/graph-api/reference/business/adaccount/ (invoice and
    // invoice group)
    passesBillingId: true,
    // https://developers.facebook.com/docs/graph-api/reference/business/adaccount/ (names no
    // further approval)
    extra: null,
    // https://developers.facebook.com/docs/business-management-apis/business-asset-management/guides/ad-accounts
    // (an account we own cannot be removed),
    // https://developers.facebook.com/docs/graph-api/reference/business/adaccount/ (no deleting);
    // that staff close it by hand is ours
    closes: 'staff',
    // ours: no page says whether a closed account still counts, and we cannot remove it
    reusable: false,
    // https://developers.facebook.com/docs/business-management-apis/business-asset-management/guides/ad-accounts
    // (5 by the interface in all); 5 a week is ours
    slots: { active: 5, perWeek: 5 },
  },
  microsoft: {
    // https://learn.microsoft.com/en-us/advertising/customer-management-service/signupcustomer?view=bingads-13
    // (no Page)
    identity: 'none',
    // https://learn.microsoft.com/en-us/advertising/customer-management-service/searchaccounts?view=bingads-13
    // (a list to read); that it is read first is ours
    readBack: true,
    // https://learn.microsoft.com/en-us/advertising/customer-management-service/signupcustomer?view=bingads-13
    // (the call itself attaches the aggregator's invoice); that staff look after it is ours
    billingBy: 'staff',
    // https://learn.microsoft.com/en-us/advertising/customer-management-service/signupcustomer?view=bingads-13
    // (the payment method must be null)
    passesBillingId: false,
    // https://learn.microsoft.com/en-us/advertising/customer-management-service/signupcustomer?view=bingads-13
    // (names no further approval)
    extra: null,
    // https://learn.microsoft.com/en-us/advertising/msa-help/hlp_ba_conc_aboutagencyclientprocess
    // (never unlinked); that we leave it is ours: Microsoft has a call our wire has not,
    // https://learn.microsoft.com/en-us/advertising/customer-management-service/deleteaccount?view=bingads-13
    closes: 'leave',
    // ours: no page says whether a closed account still counts
    reusable: false,
    // https://learn.microsoft.com/en-us/advertising/msa-help/hlp_ba_proc_agencyenable (one card
    // pays for at most 20); 20 a week is ours
    slots: { active: 20, perWeek: 20 },
  },
  tiktok: {
    // https://business-api.tiktok.com/portal/docs?id=1740218420781057 (the identities of an
    // account, so the account is there first)
    identity: 'after_creating',
    // https://business-api.tiktok.com/portal/docs?id=1739939020318721 (the call answers the new id)
    readBack: false,
    // https://business-api.tiktok.com/portal/docs?id=1739939095321601 (money is moved to the
    // account's balance)
    billingBy: 'deposit',
    // https://business-api.tiktok.com/portal/docs?id=1739939106470913 (with a payment portfolio an
    // account has no balance of its own)
    passesBillingId: false,
    // https://business-api.tiktok.com/portal/docs?id=1853452461203458 (a TikTok sales representative
    // puts each ad account on the list for managing Upgraded Smart+)
    extra: 'smart_plus',
    // https://business-api.tiktok.com/portal/docs?id=1752349244331009 (disable, final)
    closes: 'api',
    // ours, stricter than TikTok: https://business-api.tiktok.com/portal/docs?id=1739939020318721
    // says that disabling an account frees its place
    reusable: false,
    // https://business-api.tiktok.com/portal/docs?id=1739939020318721 (10,000 accounts per user);
    // both numbers are ours, well below it
    slots: { active: 1000, perWeek: 100 },
  },
  linkedin: {
    // https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11
    // (the Page is `reference`, an optional field); that we want it first is ours
    identity: 'before_creating',
    // https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11
    // (the answer's header has the new id)
    readBack: false,
    // https://learn.microsoft.com/en-us/linkedin/marketing/getting-started?view=li-lms-2026-11 (who
    // makes the account is billed; no page read names a call that adds a way of paying)
    billingBy: 'staff',
    // https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11
    // (`billingReference` is only for accounts that LinkedIn makes; the wire drops ours)
    passesBillingId: true,
    // https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access?view=li-lms-2026-11
    // (the level is the app's, not the account's)
    extra: null,
    // Not Q41.1203's `leave` (contract section 6, point 23): we close it later (PENDING_DELETION),
    // https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11
    closes: 'later',
    // ours: no page says whether a closed account still counts
    reusable: false,
    // https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access?view=li-lms-2026-11
    // (no limit at the Standard level); both numbers are ours
    slots: { active: 1000, perWeek: 25 },
  },
  // The kernel's platforms, and no other: we open no account at Amazon.
} as const satisfies Record<Exclude<AdsPlatform, 'amazon'>, PlatformRule>);

export type ManagedPlatform = keyof typeof PLATFORM_RULES;
/** The five, in the order of the rules. */
export const MANAGED_PLATFORMS: readonly ManagedPlatform[] = Object.freeze(
  Object.keys(PLATFORM_RULES) as ManagedPlatform[],
);
