// The Email page of a workspace (design part 9, T09C): the administrator verifies a domain the
// fake provider counts as verified, adds a sender, sends a test, and finds the message in the
// log and in the fake inbox from that sender. The feature `email.domains` is on for the test
// only (withPlan); without it the page does not exist.
import { expect, test } from '@playwright/test';
import { removeEmailDomain, VERIFIED_DOMAIN, withEmailFeature } from './email';
import { call, signIn, tenantHost } from './helpers';
import { messagesTo } from './ui';

/** The sender's row, its address matched literally (the dots are no wildcards). */
const SENDER_ROW = new RegExp(`invoices@${VERIFIED_DOMAIN}`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

const ACME = tenantHost('acme');
const ADMIN = 'admin@acme.test';

test.use({ viewport: { width: 1600, height: 1000 } });

test('the administrator verifies a domain, adds a sender and sends a test from it', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page, ADMIN, ACME);
  await withEmailFeature(page, ACME, async () => {
    await removeEmailDomain(page, ACME, VERIFIED_DOMAIN);
    try {
      await page.goto(`http://${ACME}/`);
      await page.locator('[data-slot="user-menu"]').click();
      await page.getByRole('menuitem', { name: 'Email', exact: true }).click();
      await expect(page).toHaveURL(`http://${ACME}/settings/email`);
      await expect(page.getByRole('heading', { name: 'Email', level: 1 })).toBeVisible();

      // Add the domain: its records show, each with a copy button.
      await page.getByLabel('Domain', { exact: true }).fill(VERIFIED_DOMAIN);
      await page.getByRole('button', { name: 'Add domain' }).click();
      const domain = page.getByRole('region', { name: VERIFIED_DOMAIN });
      await expect(domain).toBeVisible();
      await expect(domain.locator('[data-slot="email-record"]')).toHaveCount(3);
      await expect(
        domain.getByRole('button', { name: /^Copy the value of the (TXT|MX) record / }),
      ).toHaveCount(3);

      // "Check now" shows it verified.
      await domain.getByRole('button', { name: 'Check now' }).click();
      await expect(domain.locator('[data-slot="domain-status"]')).toHaveText('Verified');
      await expect(page.getByText(`${VERIFIED_DOMAIN} is verified.`)).toBeVisible();

      // A default sender on that domain.
      await page.getByRole('tab', { name: 'Senders' }).click();
      await page.getByLabel('Address before the @').fill('invoices');
      await page.getByRole('combobox', { name: 'Domain' }).click();
      await page.getByRole('option', { name: VERIFIED_DOMAIN }).click();
      await page.getByLabel('Display name', { exact: true }).fill('Acme Invoices');
      await page.getByRole('checkbox', { name: 'Use as the default sender' }).click();
      await page.getByRole('button', { name: 'Add sender' }).click();
      const sender = page.getByRole('row', { name: SENDER_ROW });
      await expect(sender).toBeVisible();
      await expect(sender.getByRole('cell', { name: 'Yes', exact: true })).toBeVisible();

      // A test message goes to the administrator's own address.
      const before = messagesTo(ADMIN).length;
      await page.getByRole('tab', { name: 'Settings' }).click();
      await page.getByRole('button', { name: 'Send test' }).click();
      await expect(page.getByText('The test message was sent.')).toBeVisible();

      // The log shows it sent, from the sender, through the tenant's own domain.
      await page.getByRole('tab', { name: 'Log' }).click();
      const logged = page
        .getByRole('table', { name: 'Message log' })
        .getByRole('row', { name: SENDER_ROW });
      await expect(logged).toBeVisible();
      await expect(logged.getByRole('cell', { name: 'Sent', exact: true })).toBeVisible();
      await expect(logged.getByRole('cell', { name: 'Your domain', exact: true })).toBeVisible();

      // The fake inbox holds the message, from that sender.
      await expect
        .poll(() =>
          (messagesTo(ADMIN).slice(before) as { from?: string }[]).map((m) => m.from ?? ''),
        )
        .toContainEqual(expect.stringContaining(`invoices@${VERIFIED_DOMAIN}`));

      // Remove the sender and the domain, so a rerun starts clean.
      await page.getByRole('tab', { name: 'Senders' }).click();
      await sender.getByRole('button', { name: 'Remove' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
      await expect(page.getByText('The sender was removed.')).toBeVisible();
      await expect(sender).toHaveCount(0);
      await page.getByRole('tab', { name: 'Domains' }).click();
      await domain.getByRole('button', { name: 'Remove' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
      await expect(page.getByText(`${VERIFIED_DOMAIN} was removed`)).toBeVisible();
      await expect(domain).toHaveCount(0);
    } finally {
      await removeEmailDomain(page, ACME, VERIFIED_DOMAIN);
    }
  });
});

test('a workspace without the feature has no Email page and no menu entry', async ({ page }) => {
  await signIn(page, ADMIN, ACME);
  await page.goto(`http://${ACME}/settings/email`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await page.locator('[data-slot="user-menu"]').click();
  await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Email', exact: true })).toHaveCount(0);
  expect((await call(page, ACME, 'emailDomains.list')).status).toBe(404);
});
