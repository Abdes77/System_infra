// The tenants list of the admin app (step T11BS02): search, filters, sort and keyset paging with the
// state in the address, and the usage tab with a column for every metric. 25 closed tenants that
// share one token in their names are inserted as `erp_migrator` (older than every seeded tenant, so
// the first page of the other specs is unchanged) and removed in `afterAll`.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import postgres from 'postgres';
import { call, unique } from '../helpers';
import { ADMIN, signInStaff } from './helpers';

const COUNT = 25;
const token = unique('lst');
const planKey = `${token}-plan`;
const letter = (i: number): string => String.fromCharCode(97 + i);
const nameOf = (i: number): string => `${token} ${letter(i)}`;

function platformSql() {
  const url = process.env.MIGRATOR_PLATFORM_DATABASE_URL;
  if (!url) throw new Error('MIGRATOR_PLATFORM_DATABASE_URL is not set');
  return postgres(url, { max: 1, onnotice: () => {} });
}

test.beforeAll(async () => {
  const sql = platformSql();
  try {
    const [home] = await sql<{ region: string; database_id: string }[]>`
      select region, database_id from platform.tenants where subdomain = 'acme'`;
    if (!home) throw new Error('the seeded tenant acme is missing');
    await sql`insert into platform.plans (key, name) values (${planKey}, ${'Plan of the list test'})`;
    for (let i = 0; i < COUNT; i++) {
      // Older than every other tenant; `a` is the oldest, so the newest first order starts at `y`.
      await sql`
        insert into platform.tenants
          (id, name, subdomain, status, region, database_id, plan_key, created_at, closed_at)
        values (${randomUUID()}::uuid, ${nameOf(i)}, ${`${token}-${letter(i)}`}, 'closed',
                ${home.region}, ${home.database_id}, 'standard',
                ${new Date(Date.UTC(2000, 0, 1, 0, i)).toISOString()}::timestamptz,
                ${new Date(Date.UTC(2000, 0, 2)).toISOString()}::timestamptz)`;
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
});

test.afterAll(async () => {
  const sql = platformSql();
  try {
    const mine = sql`select id from platform.tenants where subdomain like ${`${token}-%`}`;
    await sql`delete from platform.usage_daily where tenant_id in (${mine})`;
    await sql`delete from platform.tenants where subdomain like ${`${token}-%`}`;
    await sql`delete from platform.plans where key = ${planKey}`;
  } finally {
    await sql.end({ timeout: 5 });
  }
});

const rows = (page: Page) => page.locator('tbody tr[data-tenant]');

test('search, filters, paging and sort keep their state in the address', async ({ page }) => {
  test.setTimeout(120_000);
  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/tenants`);
  await page.getByRole('searchbox', { name: 'Search tenants' }).fill(token);
  await page.getByLabel('Status', { exact: true }).selectOption('closed');
  await expect(rows(page)).toHaveCount(20);
  await expect(page.getByText(`${COUNT} tenants`)).toBeVisible();
  await expect(page).not.toHaveURL(/cursor=/);
  await expect(page.getByRole('button', { name: 'First page' })).toBeDisabled();

  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page).toHaveURL(/cursor=/);
  await expect(rows(page)).toHaveCount(5);
  await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled();

  await page.reload();
  await expect(rows(page)).toHaveCount(5);
  await expect(page.getByRole('searchbox', { name: 'Search tenants' })).toHaveValue(token);
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('closed');

  await page.goBack();
  await expect(rows(page)).toHaveCount(20);
  await expect(page).not.toHaveURL(/cursor=/);

  await page.getByLabel('Sort', { exact: true }).selectOption({ label: 'Name A to Z' });
  await expect(rows(page).first()).toContainText(nameOf(0));
  await expect(rows(page)).toHaveCount(20);
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(rows(page)).toHaveCount(5);
  await expect(rows(page).last()).toContainText(nameOf(COUNT - 1));
  await page.getByRole('button', { name: 'First page' }).click();
  await expect(rows(page).first()).toContainText(nameOf(0));

  await page.getByLabel('Plan', { exact: true }).selectOption(planKey);
  await expect(rows(page)).toHaveCount(0);
  await expect(page.getByText('No tenants found.')).toBeVisible();

  // A hand-written address with a search that looks like a number keeps it as text.
  await page.goto(`http://${ADMIN}/tenants?search=20000101`);
  await expect(page.getByRole('searchbox', { name: 'Search tenants' })).toHaveValue('20000101');
  await expect(rows(page)).toHaveCount(0);
});

test('the usage tab has a column for every metric of the range', async ({ page }) => {
  test.setTimeout(120_000);
  await signInStaff(page, 'owner');
  const subdomain = unique('lu');
  const made = await call(page, ADMIN, 'tenants.create', {
    name: `Company ${subdomain}`,
    subdomain,
    ownerEmail: `${unique('owner')}@example.test`,
    planKey: 'standard',
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  const id = made.data.id as string;
  try {
    const closed = await call(page, ADMIN, 'tenants.close', { tenantId: id });
    expect(closed.status, JSON.stringify(closed.data)).toBe(200);
    const day = (ago: number): string =>
      new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
    const sql = platformSql();
    try {
      for (const [d, metric, value] of [
        [day(3), 'api_calls', 10],
        [day(3), 'api_errors', 7],
        [day(2), 'emails_sent', 1234],
      ] as const) {
        await sql`insert into platform.usage_daily (tenant_id, day, metric, value)
                  values (${id}::uuid, ${d}::date, ${metric}, ${value})`;
      }
    } finally {
      await sql.end({ timeout: 5 });
    }
    await page.goto(`http://${ADMIN}/tenants/${id}`);
    await page.getByRole('tab', { name: 'Usage', exact: true }).click();
    const table = page.locator('[data-slot="usage-table"]');
    await expect(table.getByRole('columnheader', { name: 'API errors' })).toBeVisible();
    await expect(table.getByRole('columnheader', { name: 'Emails sent' })).toBeVisible();
    await expect(table.getByRole('columnheader', { name: 'API calls' })).toBeVisible();
    await expect(table.getByRole('columnheader')).toHaveText([
      'Day',
      'API calls',
      'API errors',
      'Emails sent',
    ]);
    await expect(table.locator(`tr[data-day="${day(3)}"] td`)).toHaveText([day(3), '10', '7', '0']);
    await expect(table.locator(`tr[data-day="${day(2)}"] td`)).toHaveText([
      day(2),
      '0',
      '0',
      '1,234',
    ]);
  } finally {
    await call(page, ADMIN, 'tenants.delete', { tenantId: id, confirmSubdomain: subdomain });
  }
});
