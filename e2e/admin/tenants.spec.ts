// The tenants of the admin app (step S071): the list, creating a tenant, opening its hostname, the
// "Sign in as" support session, and what the `support` role may not do.
import { expect, test } from '@playwright/test';
import { call, expectToday, tenantHost, unique } from '../helpers';
import { signInOnPage } from '../ui';
import { ADMIN, signInStaff } from './helpers';

const row = (page: import('@playwright/test').Page, subdomain: string) =>
  page.locator(`[data-tenant="${subdomain}"]`);

// A page of the list holds 20 tenants, newest first, and every file before this one may leave its
// own; so a seeded tenant is looked for by its hostname, which no name of another tenant matches.
const hostnameOf = (subdomain: string) => new URL(`http://${tenantHost(subdomain)}`).hostname;
const listOf = (subdomain: string) =>
  `http://${ADMIN}/tenants?search=${hostnameOf(subdomain)}&sort=name_asc`;

test('the list shows acme and globex, and the search narrows it', async ({ page }) => {
  await signInStaff(page, 'owner');
  await page.goto(listOf('globex'));
  await expect(row(page, 'globex')).toBeVisible();
  await page.goto(listOf('acme'));
  await expect(row(page, 'acme')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search tenants' }).fill(hostnameOf('globex'));
  await expect(row(page, 'globex')).toBeVisible();
  await expect(row(page, 'acme')).toHaveCount(0);
});

test('the owner creates a tenant and opens its hostname', async ({ page }) => {
  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/tenants`);
  const subdomain = unique('new');
  const name = `Company ${subdomain}`;
  const ownerEmail = `${unique('owner')}@example.test`;

  await page.getByRole('button', { name: 'Create tenant' }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Subdomain').fill(subdomain);
  await page.getByLabel('Owner email').fill(ownerEmail);
  // The form starts on the first plan by key, which is `basic` of the demo workspace here.
  await page.getByRole('dialog').getByLabel('Plan', { exact: true }).selectOption('standard');
  await page.getByRole('button', { name: 'Create', exact: true }).click();

  // The new tenant opens: its name, its hostname, and the owner as the only member.
  await expect(page.getByRole('heading', { name })).toBeVisible();
  const host = tenantHost(subdomain);
  await expect(page.getByRole('link', { name: `${subdomain}.ws.localhost` })).toHaveAttribute(
    'href',
    `http://${host}`,
  );
  await page.getByRole('tab', { name: 'Members' }).click();
  await expect(page.locator('[data-member]')).toHaveCount(1);
  await expect(page.locator(`[data-member="${ownerEmail}"]`)).toBeVisible();

  // The tenant is in the list, and its workspace opens: the owner signs in on its hostname.
  await page.goto(`http://${ADMIN}/tenants`);
  await expect(row(page, subdomain)).toBeVisible();
  await signInOnPage(page, host, ownerEmail);
  await expectToday(page, host, name);
});

test('a subdomain that is taken is refused in the form', async ({ page }) => {
  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/tenants`);
  await page.getByRole('button', { name: 'Create tenant' }).click();
  await page.getByLabel('Name').fill('Another acme');
  await page.getByLabel('Subdomain').fill('acme');
  await page.getByLabel('Owner email').fill(`${unique('o')}@example.test`);
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('already taken');
});

test('support sees no create button, the API refuses it, and "Sign in as" opens the workspace', async ({
  page,
  context,
}) => {
  await signInStaff(page, 'support');
  await page.goto(listOf('acme'));
  await expect(row(page, 'acme')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create tenant' })).toHaveCount(0);

  const subdomain = unique('refused');
  const refused = await call(page, ADMIN, 'tenants.create', {
    name: 'Refused',
    subdomain,
    ownerEmail: `${unique('o')}@example.test`,
    planKey: 'standard',
  });
  expect(refused.status).toBe(403);
  const listed = await call(page, ADMIN, 'tenants.list', { search: subdomain });
  expect(listed.data.total).toBe(0);

  await row(page, 'acme').getByRole('link').click();
  await page.getByRole('tab', { name: 'Members' }).click();
  const member = page.locator('[data-member="sales@acme.test"]');
  await expect(member).toBeVisible();
  await member.getByRole('button', { name: 'Sign in as' }).click();
  await page.getByLabel('Reason').fill('E2E: look at the setup');
  const [workspace] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('button', { name: 'Open workspace' }).click(),
  ]);
  await expectToday(workspace, tenantHost('acme'), 'Acme', 30_000);
  await expect(workspace.locator('[data-slot="support-banner"]')).toBeVisible();
});
