// The Connectors page of the admin app (docs/design/part-08.md 4.2, "Staff"): the owner opens it
// from the navigation and sees the approved kinds of outside systems with their hosts.
import { expect, test } from '@playwright/test';
import { scanBoth } from '../a11y/scan';
import { ADMIN, signInStaff } from './helpers';

test.use({ viewport: { width: 1600, height: 1000 } });

test('the owner reads the connector types from the navigation', async ({ page }) => {
  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/tenants`);
  await page
    .locator('[data-slot="sidebar"]')
    .first()
    .getByRole('link', { name: 'Connectors' })
    .click();
  await expect(page).toHaveURL(`http://${ADMIN}/connectors`);
  await expect(page.getByRole('heading', { name: 'Connectors', level: 1 })).toBeVisible();
  const http = page.locator('[data-connector="http"]');
  const slack = page.locator('[data-connector="slack"]');
  await expect(http).toBeVisible();
  await expect(http).toContainText('From the base URL');
  await expect(slack).toBeVisible();
  await expect(slack).toContainText('hooks.slack.com');
  await scanBoth(page, 'connectors');
});
