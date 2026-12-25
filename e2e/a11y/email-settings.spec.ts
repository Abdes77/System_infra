// Accessibility scans of the Email page (design part 9, T09C): each of its five tabs with a
// domain and a sender present, in the default language and in the test language.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { removeEmailDomain, VERIFIED_DOMAIN } from '../email';
import { call, signIn, tenantHost } from '../helpers';
import { scanBoth } from './scan';

/** Has `email.domains` by the seed. */
const GALLERY = tenantHost('gallery');

test.use({ viewport: { width: 1600, height: 1000 } });

test('the five tabs of the Email page', async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, 'admin@gallery.test', GALLERY);
  await removeEmailDomain(page, GALLERY, VERIFIED_DOMAIN);
  try {
    expect(
      (await call(page, GALLERY, 'emailDomains.add', { domain: VERIFIED_DOMAIN })).status,
    ).toBe(200);
    expect(
      (await call(page, GALLERY, 'emailDomains.check', { domain: VERIFIED_DOMAIN })).data.status,
    ).toBe('verified');
    expect(
      (
        await call(page, GALLERY, 'emailSenders.create', {
          id: randomUUID(),
          localPart: 'billing',
          domain: VERIFIED_DOMAIN,
          displayName: 'Acme Billing',
          isDefault: true,
        })
      ).status,
    ).toBe(200);

    await page.goto(`http://${GALLERY}/settings/email`);
    await expect(page.getByRole('region', { name: VERIFIED_DOMAIN })).toBeVisible();
    await scanBoth(page, 'email, domains');

    await page.getByRole('tab', { name: 'Senders' }).click();
    await expect(page.getByRole('row', { name: /billing@/ })).toBeVisible();
    await scanBoth(page, 'email, senders');

    await page.getByRole('tab', { name: 'Settings' }).click();
    await expect(page.locator('[data-slot="today-count"]')).toBeVisible();
    await scanBoth(page, 'email, settings');

    await page.getByRole('tab', { name: 'Log' }).click();
    await expect(page.getByRole('button', { name: 'Apply filters' })).toBeVisible();
    await expect(
      page.locator('[data-slot="email-log"]').or(page.getByText('No messages match.')).first(),
    ).toBeVisible();
    await scanBoth(page, 'email, log');

    await page.getByRole('tab', { name: 'Suppressions' }).click();
    await expect(page.getByRole('button', { name: 'Check address' })).toBeVisible();
    await scanBoth(page, 'email, suppressions');
  } finally {
    await removeEmailDomain(page, GALLERY, VERIFIED_DOMAIN);
  }
});
