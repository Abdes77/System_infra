// Plan, feature and non-payment overrides, and the configuration of one tenant, in the admin app
// (step S074). The tests create their own tenants (`unique()` subdomains) and change them only
// through the screens, which call `overrides.*`. The client server keeps a tenant's state for 30 s,
// so what it shows follows within that time (the wait is the one of `e2e/builder-gates.spec.ts`).
//   1. One feature switched off from the plan tab removes "Customize" and makes the builder 404 for
//      the tenant; "Use the plan" puts them back.
//   2. A grace extension from the billing tab lifts the read-only stage of a tenant whose payment is
//      overdue; `shutDays` moves the shut date.
//   3. The configuration tab opens the builder on the tenant's draft; its preview shows no record.
//   4. `support` may extend a grace period and may not change a plan or a feature.
import { expect, type Page, test } from '@playwright/test';
import postgres from 'postgres';
import { picture } from '../flow-picture';
import { apiSignIn, call, signIn, tenantHost, unique } from '../helpers';
import { ADMIN, signInStaff } from './helpers';

const DAY = 86_400_000;

type Made = { id: string; name: string; subdomain: string; email: string; host: string };

/** Makes a tenant on the standard plan and the newest CRM version, through the staff API. */
async function makeTenant(page: Page, label: string): Promise<Made> {
  const subdomain = unique(label);
  const name = `Company ${subdomain}`;
  const email = `${unique('owner')}@example.test`;
  const made = await call(page, ADMIN, 'tenants.create', {
    name,
    subdomain,
    ownerEmail: email,
    planKey: 'standard',
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  return { id: made.data.id, name, subdomain, email, host: tenantHost(subdomain) };
}

/**
 * Starts the overdue payment `days` days ago. The server has no route that changes the clock, so the
 * test writes the stored start itself, connected as `erp_migrator` (as `e2e/db.ts` does).
 */
async function overdueFor(tenantId: string, days: number): Promise<void> {
  const url = process.env.MIGRATOR_PLATFORM_DATABASE_URL;
  if (!url) throw new Error('MIGRATOR_PLATFORM_DATABASE_URL is not set');
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`
      insert into platform.tenant_billing (tenant_id, past_due_since)
      values (${tenantId}::uuid, ${new Date(Date.now() - days * DAY)})
      on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** Opens the drawer with the customer's rules on the billing tab. */
const openRules = async (page: Page) => {
  await page.getByRole('button', { name: 'Change the rules' }).click();
};

/** Types a reason, without which nothing is sent, and saves the drawer. */
const saveWithReason = async (page: Page) => {
  await page.getByLabel('Reason').fill('Agreed with the customer');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
};

const openTab = async (page: Page, tenantId: string, tab: string) => {
  await page.goto(`http://${ADMIN}/tenants/${tenantId}`);
  await page.getByRole('tab', { name: tab, exact: true }).click();
};

/** Opens the user menu of a workspace and says whether it has "Customize". */
async function hasCustomize(page: Page, host: string): Promise<boolean> {
  await page.goto(`http://${host}/`);
  await page.locator('[data-slot="user-menu"]').click();
  await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
  const count = await page.getByRole('menuitem', { name: 'Customize', exact: true }).count();
  await page.keyboard.press('Escape');
  return count > 0;
}

test('switching builder off from the plan tab removes Customize; the plan puts it back', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  await signInStaff(page, 'owner');
  const tenant = await makeTenant(page, 'feat');
  const owner = await apiSignIn(tenant.email, tenant.host);
  const featuresOf = async (): Promise<string[]> =>
    (await owner.call('me.get')).data.features as string[];
  expect(await featuresOf()).toContain('builder');
  expect((await owner.call('builder.draftGet')).status).toBe(200);

  const userContext = await browser.newContext();
  try {
    const user = await userContext.newPage();
    await signIn(user, tenant.email, tenant.host);
    expect(await hasCustomize(user, tenant.host)).toBe(true);

    // --- Off: the row says "Override off", and the workspace follows within the cache time.
    await openTab(page, tenant.id, 'Plan');
    const row = page.locator('[data-feature="builder"]');
    await expect(row.locator('[data-slot="feature-source"]')).toHaveText('Plan');
    await expect(row.locator('[data-slot="feature-state"]')).toHaveText('On');
    await row.getByRole('button', { name: 'Switch off' }).click();
    await expect(row.locator('[data-slot="feature-source"]')).toHaveText('Override off');
    await expect(row.locator('[data-slot="feature-state"]')).toHaveText('Off');
    expect(
      (
        (await call(page, ADMIN, 'overrides.get', { tenantId: tenant.id })).data.features as {
          key: string;
          source: string;
        }[]
      ).find((f) => f.key === 'builder')?.source,
    ).toBe('override_off');

    await expect
      .poll(async () => (await featuresOf()).includes('builder'), {
        timeout: 45_000,
        intervals: [1000],
      })
      .toBe(false);
    expect((await owner.call('builder.draftGet')).status).toBe(404);
    expect(await hasCustomize(user, tenant.host)).toBe(false);

    // --- Back to the plan.
    await row.getByRole('button', { name: 'Use the plan' }).click();
    await expect(row.locator('[data-slot="feature-source"]')).toHaveText('Plan');
    await expect
      .poll(async () => (await featuresOf()).includes('builder'), {
        timeout: 45_000,
        intervals: [1000],
      })
      .toBe(true);
    expect((await owner.call('builder.draftGet')).status).toBe(200);
    expect(await hasCustomize(user, tenant.host)).toBe(true);

    // --- Roles per user: 200 without a value, raised to 250, and 200 again without the override.
    const roles = page.locator('tr[data-limit="roles.perUser"]');
    await expect(roles.getByRole('rowheader')).toContainText('Roles per user');
    await expect(roles.locator('[data-slot="limit-effective"]')).toHaveText('Default: 200');
    await page.getByLabel('Limit name').fill('roles.perUser');
    await page.getByLabel('Value', { exact: true }).fill('250');
    await page.getByRole('button', { name: 'Set limit' }).click();
    await expect(roles.locator('[data-slot="limit-override"]')).toHaveText('250');
    await expect(roles.locator('[data-slot="limit-effective"]')).toHaveText('250');
    // At each size of the picture the row is brought into sight: the tab is long on a phone.
    await roles.evaluate((row) =>
      window.addEventListener('resize', () => row.scrollIntoView({ block: 'center' })),
    );
    await picture(page, 'plan-roles-per-user');
    await roles.getByRole('button', { name: 'Remove override' }).click();
    await expect(roles.locator('[data-slot="limit-override"]')).toHaveText('–');
    await expect(roles.locator('[data-slot="limit-effective"]')).toHaveText('Default: 200');
  } finally {
    await userContext.close();
  }
});

test('extending the grace period from the billing tab lifts the lock', async ({ page }) => {
  test.setTimeout(180_000);
  await signInStaff(page, 'owner');
  const tenant = await makeTenant(page, 'grace');
  const owner = await apiSignIn(tenant.email, tenant.host);

  // A payment 20 days overdue with the default 14 days of grace: the workspace is read-only.
  await overdueFor(tenant.id, 20);
  await expect
    .poll(async () => (await owner.call('me.get')).data?.stage, {
      timeout: 45_000,
      intervals: [1000],
    })
    .toBe('restricted');

  await openTab(page, tenant.id, 'Billing');
  await expect(page.locator('[data-slot="billing-state"]')).toHaveText('Read-only');
  await expect(page.locator('[data-slot="billing-stage"]')).toHaveText('Read-only');
  await expect(page.locator('[data-slot="billing-days-left"]')).toHaveText('0');
  const lockBefore = await page.locator('[data-slot="billing-restricted-at"]').textContent();

  // Seven more days: the lock date moves, there is a day left, and the workspace opens again.
  await openRules(page);
  await page.getByLabel('Days to add').fill('7');
  await saveWithReason(page);
  await expect(page.locator('[data-slot="billing-state"]')).toHaveText(
    'Overdue, in the grace period',
  );
  await expect(page.locator('[data-slot="billing-days-left"]')).toHaveText('1');
  expect(await page.locator('[data-slot="billing-restricted-at"]').textContent()).not.toBe(
    lockBefore,
  );
  const billing = (await call(page, ADMIN, 'overrides.get', { tenantId: tenant.id })).data.billing;
  expect(billing.daysLeft).toBe(1);
  expect(new Date(billing.lockAt).getTime() - new Date(billing.pastDueSince).getTime()).toBe(
    21 * DAY,
  );
  await expect
    .poll(async () => (await owner.call('me.get')).data?.stage, {
      timeout: 45_000,
      intervals: [1000],
    })
    .toBe('past_due');
});

test('staff set shutDays from the billing tab and see the new shut date', async ({ page }) => {
  test.setTimeout(120_000);
  await signInStaff(page, 'owner');
  const tenant = await makeTenant(page, 'shut');
  await overdueFor(tenant.id, 20);

  await openTab(page, tenant.id, 'Billing');
  await expect(page.locator('[data-slot="billing-stage"]')).toHaveText('Read-only');
  await expect(page.locator('[data-slot="billing-shut-days"]')).toHaveText('30');
  const shutBefore = await page.locator('[data-slot="billing-shut-at"]').textContent();

  await openRules(page);
  await page.getByLabel('Shut after (days)', { exact: true }).fill('45');
  await saveWithReason(page);
  await expect(page.locator('[data-slot="billing-shut-days"]')).toHaveText('45');
  await expect
    .poll(async () => page.locator('[data-slot="billing-shut-at"]').textContent())
    .not.toBe(shutBefore);
  const billing = (await call(page, ADMIN, 'overrides.get', { tenantId: tenant.id })).data.billing;
  expect(billing.shutDays).toBe(45);
  expect(billing.stage).toBe('restricted');
  expect(new Date(billing.shutAt).getTime() - new Date(billing.pastDueSince).getTime()).toBe(
    45 * DAY,
  );

  // A shorter period than the days already overdue shuts the workspace.
  await openRules(page);
  await page.getByLabel('Shut after (days)', { exact: true }).fill('18');
  await saveWithReason(page);
  await page.getByRole('button', { name: 'Make the change' }).click();
  await expect(page.locator('[data-slot="billing-stage"]')).toHaveText('Shut');
});

test('the configuration tab opens the builder on the tenant; its preview shows no record', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signInStaff(page, 'owner');
  const tenant = await makeTenant(page, 'conf');
  const sentinel = unique('sentinel');
  const owner = await apiSignIn(tenant.email, tenant.host);
  const company = '0190f200-0000-7000-8000-000000000101';
  const nameField = '0190f200-0000-7000-8000-000000011101';
  const created = await owner.call('records.create', {
    typeId: company,
    values: { [nameField]: `Acme ${sentinel}` },
  });
  expect(created.status, JSON.stringify(created.data)).toBe(200);
  const listed = await owner.call('records.list', { typeId: company });
  expect(JSON.stringify(listed.data)).toContain(sentinel);

  await openTab(page, tenant.id, 'Configuration');
  await expect(page.locator('[data-slot="builder"]')).toBeVisible();
  await page.locator('[data-slot="page-list"] [data-page-key="company_list"]').click();
  await page.getByRole('button', { name: 'Preview' }).click();
  await expect(page.locator('[data-slot="preview-banner"]')).toBeVisible();
  const preview = page.locator('[data-slot="preview-page"]');
  await expect(preview.locator(`th[data-column="${nameField}"]`)).toBeVisible();
  await expect(preview.getByText(sentinel)).toHaveCount(0);
  await expect(preview).not.toContainText(sentinel);
  await page.getByRole('button', { name: 'Back to the editor' }).click();

  // The editor works on this tenant's own draft: the staff API shows it, and nothing is open yet.
  await expect(page.locator('[data-slot="draft-state"]')).toHaveText('No unpublished changes');
  const staffDraft = (await call(page, ADMIN, 'tenantConfig.draftGet', { tenantId: tenant.id }))
    .data;
  expect(staffDraft.draft.open).toBe(false);
  expect(staffDraft.layers.length).toBeGreaterThan(0);
});

test('support may extend a grace period and may not change a plan or a feature', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInStaff(page, 'owner');
  const tenant = await makeTenant(page, 'sup');
  await overdueFor(tenant.id, 3);
  await page.context().clearCookies();
  await signInStaff(page, 'support');

  await openTab(page, tenant.id, 'Plan');
  await expect(page.locator('[data-feature="builder"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Switch off' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Change plan' })).toHaveCount(0);
  const refused = await call(page, ADMIN, 'overrides.setFeature', {
    tenantId: tenant.id,
    key: 'builder',
    enabled: false,
  });
  expect(refused.status).toBe(403);

  await openTab(page, tenant.id, 'Billing');
  await expect(page.locator('[data-slot="billing-days-left"]')).toHaveText('11');
  await openRules(page);
  await page.getByLabel('Days to add').fill('4');
  await saveWithReason(page);
  await expect(page.locator('[data-slot="billing-days-left"]')).toHaveText('15');

  await openTab(page, tenant.id, 'Configuration');
  await expect(page.getByRole('alert')).toContainText('may not edit the configuration');
  await expect(page.locator('[data-slot="builder"]')).toHaveCount(0);
});
