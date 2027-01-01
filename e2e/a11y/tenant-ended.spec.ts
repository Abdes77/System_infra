// What staff read of a customer whose subscription is over or set to end (track TUI26): the overview and the
// Billing tab, the form that gives a later end, the dialog that opens a closed one again and the question before
// deleting, in the running app at desktop and phone width, in English and right to left, and each dialog by the
// keyboard alone. One workspace goes through the states. No route makes them without days that pass, so they are
// written as `erp_migrator`, as `admin/plans-billing.spec.ts` does; which state follows from which rows is proven at
// the server (packages/server-admin/test/tenants/subscription-end.test.ts).
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import postgres from 'postgres';
import { ADMIN, signInStaff } from '../admin/helpers';
import { call, unique } from '../helpers';
import { expectInWindowRtl, scanTwice, sizePhone } from '../plan-pages';

test.use({ viewport: { width: 1600, height: 1000 } });

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

/** Opens the dialog by Enter: the focus stays in it in both directions, and Escape gives it back. */
async function byKeyboard(page: Page, opens: string): Promise<void> {
  const button = page.getByRole('button', { name: opens, exact: true });
  const dialog = page.getByRole('dialog');
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab']) {
    await page.keyboard.press(key);
    const inside = await dialog.evaluate((el) => el.contains(document.activeElement));
    expect(inside, `${opens}: ${key} leaves the dialog`).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();
}

test('a customer whose subscription is over or set to end', async ({ page }) => {
  test.setTimeout(120_000);
  await signInStaff(page, 'owner');
  const subdomain = unique('ended');
  const made = await call(page, ADMIN, 'tenants.create', {
    name: `Company ${subdomain}`,
    subdomain,
    ownerEmail: `${unique('owner')}@example.test`,
    planKey: 'standard',
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  const tenantId = made.data.id as string;
  const subscription = `sub_${randomUUID()}`;
  const url = process.env.MIGRATOR_PLATFORM_DATABASE_URL;
  if (!url) throw new Error('MIGRATOR_PLATFORM_DATABASE_URL is not set');
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  const state = page.locator('[data-slot="billing-state"]');
  const main = page.locator('main').first();
  const dialog = page.getByRole('dialog');
  const open = async (tab = '') => {
    await page.goto(`http://${ADMIN}/tenants/${tenantId}${tab}`);
    await expect(page.getByRole('tab', { name: 'Billing', exact: true })).toBeVisible();
  };
  try {
    // Cancelled by its customer, and paid for 20 more days.
    await sql`
      insert into auth.subscription
        (id, plan, reference_id, stripe_subscription_id, status, seats, period_start, period_end,
         cancel_at_period_end)
      values (${randomUUID()}::uuid, 'standard', ${tenantId}::uuid, ${subscription}, 'active', 1,
              now() - interval '10 days', ${inDays(20)}::timestamptz, true)`;
    await open('?tab=billing');
    await expect(state).toContainText('Cancelled, open until');
    await scanTwice(page, 'billing tab, cancelled');
    await byKeyboard(page, 'Change the rules');

    // Opened again after a closing whose end is not taken back yet.
    await sql`
      insert into platform.staff_audit (id, action, target, detail)
      values (${randomUUID()}::uuid, 'billing.closing_end', ${`tenant:${tenantId}`}, '{}'::jsonb)`;
    await open('?tab=billing');
    await expect(state).toContainText('taken back as soon as Stripe answers');
    await scanTwice(page, 'billing tab, the end of a closing');
    await open();
    await expect(main).toContainText('If the closing set that end');
    await scanTwice(page, 'overview, the end of a closing');

    // Ended by Stripe for a debt that was paid since: nobody cancelled it, and staff gave it ten more days.
    await sql`
      insert into platform.billing_end_checks (stripe_subscription_id)
      values (${subscription}) on conflict do nothing`;
    await sql`
      update auth.subscription
         set status = 'canceled', cancel_at_period_end = false, period_end = ${inDays(-10)}::timestamptz,
             ended_at = ${inDays(-10)}::timestamptz
       where stripe_subscription_id = ${subscription}`;
    await sql`
      insert into platform.tenant_overrides (tenant_id, shut_until)
      values (${tenantId}::uuid, ${inDays(10)}::timestamptz)
      on conflict (tenant_id) do update set shut_until = excluded.shut_until`;
    await open('?tab=billing');
    await expect(state).toContainText('Subscription over, open until');
    await expect(main).toContainText('Kept until');
    await scanTwice(page, 'billing tab, over and open');

    // Nothing left: shut.
    await sql`
      update platform.tenant_overrides set shut_until = null where tenant_id = ${tenantId}::uuid`;
    await open('?tab=billing');
    await expect(state).toContainText('Ended on');
    await scanTwice(page, 'billing tab, ended');

    // The question before closing it.
    await open();
    await byKeyboard(page, 'Close tenant');
    await page.getByRole('button', { name: 'Close tenant', exact: true }).click();
    await scanTwice(page, 'dialog that closes it');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // Closed: until when its data is kept, the dialog that opens it again, and the question before deleting.
    expect((await call(page, ADMIN, 'tenants.close', { tenantId })).status).toBe(200);
    await open();
    await expect(page.locator('[data-slot="reopen-data"]')).toContainText('is kept until');
    await scanTwice(page, 'overview, ended and closed');
    for (const [opens, says] of [
      ['Open tenant again', 'a new plan must be bought'],
      ['Delete', 'Kept until'],
    ] as const) {
      await byKeyboard(page, opens);
      await page.getByRole('button', { name: opens, exact: true }).click();
      await expect(dialog).toContainText(says);
      await scanTwice(page, `dialog "${opens}"`);
      await sizePhone(page, `dialog "${opens}"`);
      await expectInWindowRtl(page, `dialog "${opens}"`);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
});
