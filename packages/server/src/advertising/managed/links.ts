// Where at the platform a task is done: the one address for a code and a platform, or null. Each was
// read on a page of the platform's own, named beside it, on 25 December 2026; none is put together
// or guessed. None of them takes the id of an account by itself (Microsoft's wants our customer id
// beside it), so no id stands in one: the account is named beside the link.
import type { ManagedPlatform } from './rules.ts';
import type { ListedTaskCode } from './tasks.ts';

export interface PlatformLink {
  readonly url: string;
  /** The page of the platform that names the address. */
  readonly readOn: string;
}

/**
 * What is opened there: our accounts; our manager's own settings; the way of paying of an account;
 * the invoices; the pages we may use; our Business Center at TikTok, where money moves to accounts and
 * their owners are invited; and the place where a customer lets somebody use its page.
 */
type Screen = 'accounts' | 'manager' | 'billing' | 'invoices' | 'pages' | 'center' | 'give_access';

const link = (url: string, readOn: string): PlatformLink => Object.freeze({ url, readOn });

const GOOGLE = link(
  'https://ads.google.com',
  'https://support.google.com/google-ads/answer/7527351',
);
const META_SETTINGS = link(
  'https://business.facebook.com/latest/settings',
  'https://www.facebook.com/business/help/1717412048538897',
);
const MICROSOFT = link(
  'https://ads.microsoft.com/',
  'https://learn.microsoft.com/en-us/advertising/guides/get-started?view=bingads-13',
);
const TIKTOK = link(
  'https://business.tiktok.com/',
  'https://ads.tiktok.com/help/article/tiktok-business-center',
);
const LINKEDIN = link(
  'https://www.linkedin.com/campaignmanager/accounts',
  'https://learn.microsoft.com/en-us/linkedin/marketing/quick-start?view=li-lms-2026-11',
);

const SCREENS: Readonly<Record<ManagedPlatform, Readonly<Partial<Record<Screen, PlatformLink>>>>> =
  {
    google: {
      accounts: GOOGLE,
      manager: GOOGLE,
      billing: link(
        'https://ads.google.com/aw/billing/settings',
        'https://support.google.com/google-ads/answer/2375375',
      ),
      invoices: link(
        'https://ads.google.com/aw/billing/documents',
        'https://support.google.com/google-ads/answer/2375370',
      ),
    },
    meta: {
      accounts: link(
        'https://www.facebook.com/adsmanager/manage',
        'https://www.facebook.com/business/help/1492627900875762',
      ),
      manager: META_SETTINGS,
      billing: link(
        'https://business.facebook.com/latest/billing_hub',
        'https://www.facebook.com/business/help/132073386867900',
      ),
      invoices: link(
        'https://business.facebook.com/billing_hub/payment_activity',
        'https://www.facebook.com/business/help/716180208457684',
      ),
      pages: META_SETTINGS,
      give_access: META_SETTINGS,
    },
    microsoft: { accounts: MICROSOFT, manager: MICROSOFT, billing: MICROSOFT, invoices: MICROSOFT },
    tiktok: {
      accounts: TIKTOK,
      manager: TIKTOK,
      billing: TIKTOK,
      invoices: TIKTOK,
      pages: TIKTOK,
      center: TIKTOK,
    },
    // No page that was read names the address where a right on a company's page is given or given up.
    linkedin: { accounts: LINKEDIN, manager: LINKEDIN, billing: LINKEDIN, invoices: LINKEDIN },
  };

/** Null: it is not done at the platform. */
const SCREEN_OF: Readonly<Record<ListedTaskCode, Screen | null>> = {
  manager_access: 'manager',
  not_usable: 'accounts',
  account_unclear: 'accounts',
  account_twice: 'accounts',
  account_unknown: 'accounts',
  account_gone: 'accounts',
  close_by_hand: 'accounts',
  details_changed: 'accounts',
  open_by_hand: 'accounts',
  attach_billing: 'billing',
  compare_invoices: 'invoices',
  invoice_mismatch: 'invoices',
  link_tiktok: 'center',
  page_release: 'pages',
  deposit_unclear: 'center',
  deposit_loss: 'center',
  deposit_outside: 'center',
  deposit_stuck: 'center',
  money_left: 'center',
  portfolio: 'center',
  center_empty: 'center',
  page_access: 'give_access',

  // Here: the customer's data, a setting of ours or the error of the request.
  trade_check: null,
  trade_value: null,
  our_mistake: null,
  refused: null,
  our_address: null,
  nothing_to_open: null,
  fee_missing: null,
  // With the customer.
  page_check: null,
  deposit_small: null,
  // With TikTok's own people: https://business-api.tiktok.com/portal/docs?id=1853452461203458
  smart_plus: null,
  // At Stripe.
  paid_without_money: null,
  refund_failed: null,
  dispute: null,
  // The customer, here.
  advertiser_data: null,
  page_choose: null,
  not_possible: null,
  platform_not_possible: null,
  // The customer, by the invitation or the message that the platform sent it.
  tiktok_link: null,
  verification: null,
};

/** Null too for an alarm, for a code nobody knows and for a task of no single platform. */
export function platformLink(code: string, platform: ManagedPlatform | null): PlatformLink | null {
  if (platform === null || !Object.hasOwn(SCREEN_OF, code)) return null;
  const screen = SCREEN_OF[code as ListedTaskCode];
  return screen === null ? null : (SCREENS[platform][screen] ?? null);
}
