// The page "Tests of texts" of the admin app (TAB6S09a) with the real API: the owner opens it from
// the navigation, sees the real words of each mail and is told why a link may not be sent. Nothing
// is saved: the kind `text` is registered by a later step.
import { expect, test } from '@playwright/test';
import { scanBoth } from '../a11y/scan';
import { ADMIN, signInStaff } from './helpers';

test.use({ viewport: { width: 1600, height: 1000 } });

test('the owner sees the words of each mail and why a link is refused', async ({ page }) => {
  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/tenants`);
  await page
    .locator('[data-slot="sidebar"]')
    .first()
    .getByRole('link', { name: 'Tests of texts' })
    .click();
  await expect(page).toHaveURL(`http://${ADMIN}/text-tests`);
  await expect(page.getByRole('heading', { name: 'Tests of texts', level: 1 })).toBeVisible();
  await scanBoth(page, 'text tests');

  await page.getByRole('button', { name: 'New test' }).click();
  const mail = page.getByLabel('Mail', { exact: true });
  await mail.selectOption({ label: 'Payment failed' });
  await expect(page.getByText('Your payment failed', { exact: true })).toBeVisible();
  await mail.selectOption({ label: 'Trial ends soon' });
  await expect(page.getByText('Your trial ends soon', { exact: true })).toBeVisible();

  const heading = page.getByLabel('New words: Heading');
  await heading.fill('Read more at www.example.com');
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByText('Links and web addresses are not allowed.')).toBeVisible();
  await expect(heading).toBeFocused();
  await scanBoth(page, 'text tests, new');
});
