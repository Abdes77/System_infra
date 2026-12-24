// The staff pages for plans, trials and billing, as one journey of the owner (autobuild/specs/TUI08,
// section 8): one sign-in, then one short path per page, opened by its address. Every page is
// scanned at both widths and in both languages with its drawer closed; the open drawer is scanned
// here once, for all of them, and so is the place of a dialog in the window right to left. States, menu entries and refusals are proven in the component tests
// (apps/admin/test). Each part prints its seconds, because the whole journey has a budget. What it
// makes has a `unique()` name; a billing policy cannot be deleted and stays, used by no plan.
import { expect, type Page, test } from '@playwright/test';
import { unique } from '../helpers';
import { expectInWindowRtl, meanQuickReading, scanEverywhere, scanOpen } from '../plan-pages';
import { ADMIN, signInStaff } from './helpers';

test.use({ viewport: { width: 1600, height: 1000 } });

/** One part of the journey as a step of the report; prints its seconds and its quick readings'. */
async function part(page: Page, name: string, run: () => Promise<void>): Promise<void> {
  const start = Date.now();
  await test.step(name, run);
  const seconds = ((Date.now() - start) / 1000).toFixed(1);
  const mean = meanQuickReading(page);
  const readings = mean === null ? '' : `, a quick reading ${mean.toFixed(2)} s on average`;
  console.log(`plans-billing: ${name}: ${seconds} s${readings}`);
}

test('the owner works the staff pages for plans, trials and billing', async ({ page }) => {
  test.setTimeout(120_000);

  await part(page, 'sign-in', () => signInStaff(page, 'owner'));

  await part(page, 'billing policies', async () => {
    const key = unique('policy');
    const name = `Patient ${key}`;
    await page.goto(`http://${ADMIN}/billing-policies`);
    await expect(page.locator('[data-policy="default"]')).toBeVisible();
    await scanEverywhere(page, 'billing policies');
    await page.getByRole('button', { name: 'New policy' }).click();
    const drawer = page.getByRole('dialog', { name: 'New policy' });
    await drawer.getByLabel('Name').fill(name);
    await drawer.getByLabel('Key').fill(key);
    await drawer.getByLabel('Reminders after a failed payment').fill('10, 2, 5');
    await scanOpen(page, 'billing policy drawer');
    await page.keyboard.press('Escape');
    const question = page.getByRole('dialog', { name: 'Throw away what you typed?' });
    await expect(question).toBeVisible();
    await expectInWindowRtl(page, '"throw away" question');
    await question.getByRole('button', { name: 'Keep editing' }).click();
    await expect(question).toBeHidden();
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(`The billing policy ${name} is saved.`)).toBeVisible();
    await expect(page.locator(`[data-policy="${key}"]`)).toContainText('2, 5, 10');
  });
});
