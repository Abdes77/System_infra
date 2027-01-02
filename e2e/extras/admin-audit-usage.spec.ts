// The audit and usage tabs of a tenant in the admin app (step S094). A tenant made through the staff
// API has audit rows from its provisioning, which staff read in the workspace after a support sign-in
// (T12HS11): the tab says so and leads there. Usage rows are written as `erp_migrator` (no server
// route writes them for a test). `support` holds both permissions and sees both tabs.
import { expect, type Page, test } from '@playwright/test';
import postgres from 'postgres';
import { ADMIN, signInStaff, supportSignIn } from './../admin/helpers';
import { call, tenantHost, unique } from '../helpers';

const SENTENCE = 'the audit log is in the workspace under Settings, Audit log';

async function makeTenant(page: Page): Promise<{ id: string; email: string; host: string }> {
  const subdomain = unique('au');
  const email = `${unique('owner')}@example.test`;
  const made = await call(page, ADMIN, 'tenants.create', {
    name: `Company ${subdomain}`,
    subdomain,
    ownerEmail: email,
    planKey: 'standard',
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  return { id: made.data.id, email, host: tenantHost(subdomain) };
}

async function writeUsage(tenantId: string, rows: [string, string, number][]): Promise<void> {
  const url = process.env.MIGRATOR_PLATFORM_DATABASE_URL;
  if (!url) throw new Error('MIGRATOR_PLATFORM_DATABASE_URL is not set');
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    for (const [day, metric, value] of rows) {
      await sql`
        insert into platform.usage_daily (tenant_id, day, metric, value)
        values (${tenantId}::uuid, ${day}::date, ${metric}, ${value})
        on conflict (tenant_id, day, metric) do update set value = excluded.value`;
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}

const isoDay = (daysAgo: number): string =>
  new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);

test('the audit tab says where the log is; after a support sign-in the workspace answers its rows', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInStaff(page, 'owner');
  const tenant = await makeTenant(page);
  const on = { tenantId: tenant.id, key: 'audit.log', enabled: true };
  expect((await call(page, ADMIN, 'overrides.setFeature', on)).status).toBe(200);

  // On a phone and by keyboard: the sentence, and the button that leads to the Members tab.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`http://${ADMIN}/tenants/${tenant.id}?tab=audit`);
  const where = page.locator('[data-slot="in-workspace"]');
  await expect(where).toContainText(SENTENCE);
  const wide = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  expect(await wide()).toBeLessThanOrEqual(0);
  const go = where.getByRole('button', { name: 'Go to Members' });
  expect((await go.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await go.focus();
  await page.keyboard.press('Enter');
  const members = page.getByRole('tab', { name: 'Members', exact: true });
  await expect(members).toHaveAttribute('aria-selected', 'true');
  await expect(members).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 720 });

  const workspace = await supportSignIn(page, tenant.email, tenant.host);
  const listed = await call(workspace, tenant.host, 'audit.list', { action: 'member.add' });
  expect(listed.status, JSON.stringify(listed.data)).toBe(200);
  expect(listed.data.items.map((i: { action: string }) => i.action)).toEqual(['member.add']);
  // The staff API answers no rows any more.
  const refused = await call(page, ADMIN, 'audit.list', { tenantId: tenant.id });
  expect(refused).toMatchObject({ status: 409, data: { data: { reason: 'use_support_signin' } } });
});

test('the usage tab shows the API calls, seats and records per day', async ({ page }) => {
  test.setTimeout(120_000);
  await signInStaff(page, 'owner');
  const tenant = await makeTenant(page);
  await signInStaff(page, 'support');
  const [d1, d2] = [isoDay(2), isoDay(1)];
  await writeUsage(tenant.id, [
    [d1, 'api_calls', 1234],
    [d1, 'seats', 3],
    [d1, 'records', 56],
    [d2, 'api_calls', 78],
  ]);
  await page.goto(`http://${ADMIN}/tenants/${tenant.id}`);
  await page.getByRole('tab', { name: 'Usage', exact: true }).click();
  await expect(page.locator('[data-slot="usage-chart"]')).toBeVisible();
  const first = page.locator(`[data-slot="usage-table"] tr[data-day="${d1}"]`);
  await expect(first).toContainText('1,234');
  await expect(first).toContainText('56');
  await expect(page.locator(`[data-slot="usage-table"] tr[data-day="${d2}"]`)).toContainText('78');
  await page.getByRole('tab', { name: 'Audit', exact: true }).click();
  await expect(page.locator('[data-slot="in-workspace"]')).toContainText(SENTENCE);
});
