// The audit and usage tabs of a tenant in the admin app (step S094). A tenant made through the staff
// API has audit rows from its provisioning; usage rows are written as `erp_migrator` (no server
// route writes them for a test). `support` holds both permissions and sees both tabs.
import { expect, type Page, test } from '@playwright/test';
import postgres from 'postgres';
import { ADMIN, signInStaff } from './../admin/helpers';
import { call, unique } from '../helpers';

async function makeTenant(page: Page): Promise<{ id: string }> {
  const subdomain = unique('au');
  const made = await call(page, ADMIN, 'tenants.create', {
    name: `Company ${subdomain}`,
    subdomain,
    ownerEmail: `${unique('owner')}@example.test`,
    planKey: 'standard',
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  return { id: made.data.id };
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

test('the audit tab lists the tenant audit log and opens the detail of an entry', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInStaff(page, 'owner');
  const tenant = await makeTenant(page);
  await page.goto(`http://${ADMIN}/tenants/${tenant.id}`);
  await page.getByRole('tab', { name: 'Audit', exact: true }).click();
  const rows = page.locator('[data-slot="audit-table"] tbody tr');
  await expect(rows.first()).toBeVisible();
  const added = page.locator('[data-audit-action="member.add"]');
  await expect(added).toHaveCount(1);

  await page.getByLabel('Action', { exact: true }).fill('member.add');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(rows).toHaveCount(1);
  await expect(page.locator('[data-audit-action="config.provision"]')).toHaveCount(0);

  await added.getByRole('button', { name: 'member.add' }).click();
  const detail = page.locator('[data-slot="audit-detail"]');
  await expect(detail).toContainText('"action": "member.add"');
  await expect(detail).toContainText('userId');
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
  await expect(page.locator('[data-slot="audit-table"]')).toBeVisible();
});
