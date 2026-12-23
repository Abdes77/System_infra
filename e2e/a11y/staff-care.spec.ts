// The staff pages that look after customers (track TUI19), as ONE journey with one sign-in: the
// browser test and the accessibility scan of these pages at once, because every second counts in
// `pnpm test:e2e` and in `pnpm test:a11y`. Each page is a `test.step`; its states, refusals and
// roles are proven in `apps/admin/test`. The file stands alone: it seeds what it needs with
// `unique()` names or rows of its own, compares with those only, and takes them away again.
import { expect, test } from '@playwright/test';
import { ADMIN, signInStaff } from '../admin/helpers';
import { picture, scanned } from '../care-pages';
import { removeAlert, removeIsolationCheck, seedAlert, tenantIdOf } from '../db';

test.use({ viewport: { width: 1600, height: 1000 } });

test('staff look after customers', async ({ page }) => {
  test.setTimeout(120_000);
  /** What the journey wrote, taken away in the end whether it passed or not. */
  const undo: (() => Promise<void>)[] = [];
  try {
    const alert = await seedAlert(await tenantIdOf('acme'));
    undo.push(() => removeAlert(alert));
    await test.step('sign in', () => signInStaff(page, 'owner'));

    await test.step('alerts', async () => {
      // The link of the alert's mail opens the alert.
      await page.goto(`http://${ADMIN}/alerts?id=${alert}`);
      const row = page.locator(`[data-alert="${alert}"]`);
      await expect(row.getByRole('button', { name: 'A tenant is in bad health' })).toBeFocused();
      await expect(row.getByRole('link')).toHaveAttribute('href', /^\/tenants\/.+\?tab=health$/);
      await row.getByRole('button', { name: 'Acknowledge' }).click();
      await expect(row.getByText('Acknowledged by you')).toBeVisible();

      await page.getByRole('button', { name: 'Run the isolation check now' }).click();
      const [ran] = await Promise.all([
        page.waitForResponse((r) => r.url().endsWith('/api/rpc/isolation/run')),
        page.getByRole('dialog').getByRole('button', { name: 'Run the check' }).click(),
      ]);
      expect(ran.status()).toBe(200);
      const check = (await ran.json()).json as { id: string };
      undo.push(() => removeIsolationCheck(check.id));
      await expect(page.getByRole('dialog')).toBeHidden();
      await expect(page.locator(`[data-check="${check.id}"]`)).toContainText('No defect');

      await scanned(page, 'alerts');
      await picture(page, 'alerts');
    });
  } finally {
    for (const step of undo.reverse()) await step();
  }
});
