// The place at the platform where a task is done (TADMS26a): every code with every platform, the
// addresses written down here a second time, and nothing but the five platforms' own hosts.
import { describe, expect, it } from 'vitest';
import { platformLink } from '../../../src/advertising/managed/links.ts';
import { MANAGED_PLATFORMS, type ManagedPlatform } from '../../../src/advertising/managed/rules.ts';
import { TASKS } from '../../../src/advertising/managed/tasks.ts';

type Table = Partial<Record<ManagedPlatform, string>>;
const G = 'https://ads.google.com';
const M = 'https://business.facebook.com/latest/settings';
const others: Table = {
  microsoft: 'https://ads.microsoft.com/',
  tiktok: 'https://business.tiktok.com/',
  linkedin: 'https://www.linkedin.com/campaignmanager/accounts',
};
const ACCOUNTS: Table = {
  google: G,
  meta: 'https://www.facebook.com/adsmanager/manage',
  ...others,
};
const INVOICES: Table = {
  google: `${G}/aw/billing/documents`,
  meta: 'https://business.facebook.com/billing_hub/payment_activity',
  ...others,
};
const CENTER: Table = { tiktok: 'https://business.tiktok.com/' };

/** What is not here, a platform or a whole code, has no address: null. */
const EXPECTED: Record<string, Table> = {
  manager_access: { google: G, meta: M, ...others },
  not_usable: ACCOUNTS,
  account_unclear: ACCOUNTS,
  account_twice: ACCOUNTS,
  account_unknown: ACCOUNTS,
  account_gone: ACCOUNTS,
  close_by_hand: ACCOUNTS,
  details_changed: ACCOUNTS,
  open_by_hand: ACCOUNTS,
  attach_billing: {
    google: `${G}/aw/billing/settings`,
    meta: 'https://business.facebook.com/latest/billing_hub',
    ...others,
  },
  compare_invoices: INVOICES,
  invoice_mismatch: INVOICES,
  page_release: { meta: M, ...CENTER },
  page_access: { meta: M },
  link_tiktok: CENTER,
  deposit_unclear: CENTER,
  deposit_loss: CENTER,
  deposit_outside: CENTER,
  deposit_stuck: CENTER,
  money_left: CENTER,
  portfolio: CENTER,
  center_empty: CENTER,
};
const WITHOUT = `trade_check trade_value our_mistake refused our_address nothing_to_open fee_missing
  page_check deposit_small smart_plus paid_without_money refund_failed dispute advertiser_data
  page_choose not_possible platform_not_possible tiktok_link verification`.split(/\s+/);

/** Of the platform itself, and of the pages of its own on which the addresses were read. */
const HOSTS: Record<ManagedPlatform, { work: string[]; read: string[] }> = {
  google: { work: ['ads.google.com'], read: ['support.google.com'] },
  meta: { work: ['business.facebook.com', 'www.facebook.com'], read: ['www.facebook.com'] },
  microsoft: { work: ['ads.microsoft.com'], read: ['learn.microsoft.com'] },
  tiktok: { work: ['business.tiktok.com'], read: ['ads.tiktok.com'] },
  linkedin: { work: ['www.linkedin.com'], read: ['learn.microsoft.com'] },
};

describe('platformLink', () => {
  it('every code is written down, with an address or without', () => {
    expect([...Object.keys(EXPECTED), ...WITHOUT].sort()).toEqual(Object.keys(TASKS).sort());
  });

  it.each(Object.keys(TASKS).flatMap((code) => MANAGED_PLATFORMS.map((p) => [code, p] as const)))(
    '%s at %s',
    (code, platform) => {
      const link = platformLink(code, platform);
      expect(link?.url ?? null).toBe(EXPECTED[code]?.[platform] ?? null);
      if (link === null) return;
      const [url, readOn] = [new URL(link.url), new URL(link.readOn)];
      expect([url.protocol, readOn.protocol]).toEqual(['https:', 'https:']);
      expect(HOSTS[platform].work).toContain(url.hostname);
      expect(HOSTS[platform].read).toContain(readOn.hostname);
      // No id of anybody: nothing but a place.
      expect(link.url).not.toMatch(/\d|[?#=]/);
    },
  );

  it.each(['alarm_wrong_account', 'nothing_known', 'constructor', '__proto__', ''])(
    'null for %s',
    (code) => {
      for (const platform of MANAGED_PLATFORMS) expect(platformLink(code, platform)).toBeNull();
    },
  );
  it('null for a task of no single platform', () => {
    for (const code of Object.keys(TASKS)) expect(platformLink(code, null)).toBeNull();
  });
});
