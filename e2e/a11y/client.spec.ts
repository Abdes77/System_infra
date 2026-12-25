// Accessibility scans of the client app (step S080, R27): every main screen, in the default
// language and in the test language. See e2e/a11y/scan.ts.
import { expect, test } from '@playwright/test';
import { movePastDueBack, subscriptionIdOf } from '../db';
import { ACME as DEVICE_HOST, setDeviceCopy } from '../device/helpers';
import { call, signIn, tenantHost, unique } from '../helpers';
import { emailedCode, signInOnPage } from '../ui';
import { scanBoth } from './scan';

const APP = 'app.localhost:3000';
const ACME = tenantHost('acme');

test.use({ viewport: { width: 1600, height: 1000 } });

type Config = { pages: { id: string; key: string }[]; recordTypes: { id: string; key: string }[] };

async function configOf(page: import('@playwright/test').Page): Promise<Config> {
  return (await call(page, ACME, 'config.resolved')).data.config as Config;
}
const pageUrl = (config: Config, key: string, query = ''): string =>
  `http://${ACME}/p/${config.pages.find((p) => p.key === key)?.id}${query}`;

test('login', async ({ page }) => {
  await page.goto(`http://${ACME}/login`);
  await expect(page.getByLabel('Email')).toBeVisible();
  await scanBoth(page, 'login');
});

test('tenant picker', async ({ page }) => {
  await signInOnPage(page, APP, 'multi@demo.test');
  await expect(page.getByText('Choose a workspace')).toBeVisible();
  await scanBoth(page, 'tenant picker');
});

test('signup, both steps', async ({ page }) => {
  await page.goto(`http://${APP}/signup`);
  await expect(page.getByLabel('Email')).toBeVisible();
  await scanBoth(page, 'signup, sign-in step');

  // The company step: signed in with an emailed code.
  const email = `${unique('a11y')}@signup.test`;
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByLabel('Code')).toBeVisible();
  await scanBoth(page, 'signup, code step');
  await page.getByLabel('Code').fill(await emailedCode(email, 0));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByLabel('Workspace name')).toBeVisible();
  await scanBoth(page, 'signup, company step');
});

test('CRM dashboard, companies list and the deals board', async ({ page }) => {
  await signIn(page, 'admin@acme.test', ACME);
  const config = await configOf(page);

  await page.goto(pageUrl(config, 'dashboard'));
  await expect(page.locator('[data-slot="figure-block"]').first()).toBeVisible();
  await scanBoth(page, 'CRM dashboard');

  await page.goto(pageUrl(config, 'company_list'));
  await expect(page.locator('[data-slot="list-block"] tbody tr').first()).toBeVisible();
  await scanBoth(page, 'companies list');

  await page.goto(pageUrl(config, 'deals_board'));
  await expect(page.locator('[data-slot="board-block"] [data-card-id]').first()).toBeVisible();
  await scanBoth(page, 'deals board');
});

test('a record form in a drawer, and a record detail page', async ({ page }) => {
  await signIn(page, 'admin@acme.test', ACME);
  const config = await configOf(page);

  await page.goto(pageUrl(config, 'company_list'));
  await page.getByRole('button', { name: 'New record' }).click();
  await expect(page.getByRole('dialog').locator('[data-slot="form-block"]')).toBeVisible();
  // Focus order: the drawer takes the focus.
  await expect
    .poll(() => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')))
    .toBe(true);
  await scanBoth(page, 'record form in a drawer');

  const companyType = config.recordTypes.find((t) => t.key === 'company');
  const rows = (await call(page, ACME, 'records.list', { typeId: companyType?.id })).data.rows;
  await page.goto(pageUrl(config, 'company_detail', `?item=${rows[0].id}`));
  await expect(page.locator('[data-slot="detail-block"]').first()).toBeVisible();
  await scanBoth(page, 'record detail page');
});

test('billing and members', async ({ page }) => {
  await signIn(page, 'admin@acme.test', ACME);
  await page.goto(`http://${ACME}/billing`);
  await expect(page.getByRole('main').last()).toBeVisible();
  await expect(page.locator('[data-slot="billing-state"]')).toBeVisible();
  await expect(page.getByText('Loading')).toHaveCount(0);
  await scanBoth(page, 'billing');

  await page.goto(`http://${ACME}/settings/members`);
  await expect(page.getByRole('heading', { name: 'Members', level: 1 })).toBeVisible();
  await expect(page.locator('[data-member]').first()).toBeVisible();
  await scanBoth(page, 'members');

  await page.getByRole('link', { name: 'See when support signed in to this workspace' }).click();
  await expect(page).toHaveURL(`http://${ACME}/settings/staff-access`);
  await expect(page.getByRole('heading', { name: 'Staff sign-ins', level: 1 })).toBeVisible();
  await expect(
    page.locator('[data-staff-access], [data-slot="staff-access-empty"]').first(),
  ).toBeVisible();
  await expect(page.getByText('Loading')).toHaveCount(0);
  await scanBoth(page, 'staff access');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Members', level: 1 })).toBeVisible();

  await page.locator('[data-member]').first().getByRole('button', { name: 'Change roles' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')))
    .toBe(true);
  await scanBoth(page, 'members, change roles dialog');
});

test("the builder's page editor, roles editor and version history", async ({ page }) => {
  await signIn(page, 'admin@acme.test', ACME);
  const sections = page.getByRole('navigation', { name: 'Sections' });
  await page.goto(`http://${ACME}/builder`);
  await page.locator('[data-slot="page-list"]').getByRole('button', { name: 'Dashboard' }).click();
  await expect(
    page.locator('[data-slot="block-tree"] [data-slot="block-row"]').first(),
  ).toBeVisible();
  await scanBoth(page, 'page editor');

  await sections.getByRole('button', { name: 'Roles', exact: true }).click();
  await expect(page.locator('[data-slot="role-list"]').getByRole('button').first()).toBeVisible();
  await scanBoth(page, 'roles editor');
  await page.locator('[data-slot="role-list"]').getByRole('button').first().click();
  await expect(page.locator('[data-slot="role-work"]')).toBeVisible();
  await scanBoth(page, 'roles editor, one role open');

  await sections.getByRole('button', { name: 'Versions', exact: true }).click();
  await expect(
    page.locator('[data-slot="version-row"], [data-slot="versions-none"]').first(),
  ).toBeVisible();
  await scanBoth(page, 'version history');
});

test('the settings page "Data on devices"', async ({ page }) => {
  test.setTimeout(180_000);
  await setDeviceCopy([DEVICE_HOST], true);
  try {
    await signIn(page, 'admin@acme.test', ACME);
    await page.goto(`http://${ACME}/settings/device`);
    await expect(page.getByRole('heading', { name: 'Data on devices', level: 1 })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Keep nothing on devices' })).toBeVisible();
    await scanBoth(page, 'data on devices');
  } finally {
    await setDeviceCopy([DEVICE_HOST], false);
  }
});

test('a read-only workspace with its banner, and the payment page of a shut one', async ({
  page,
}) => {
  test.setTimeout(240_000);
  // A new workspace, paid in the stand-in, whose payment then fails.
  const email = `${unique('a11y')}@nonpayment.test`;
  const company = unique('Company');
  const subdomain = unique('np');
  const host = tenantHost(subdomain);
  await page.goto(`http://${APP}/signup`);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code').fill(await emailedCode(email, 0));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Workspace name').fill(company);
  await page.getByLabel('Subdomain').fill(subdomain);
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await page.getByRole('button', { name: 'Pay' }).click();
  await expect(page.getByRole('heading', { name: `Welcome to ${company}` })).toBeVisible({
    timeout: 45_000,
  });
  const failed = await fetch(
    `http://127.0.0.1:12111/mock/subscriptions/${await subscriptionIdOf(subdomain)}/invoice`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome: 'failed' }),
    },
  );
  expect(failed.status).toBe(200);
  const stageIs = (stage: string) =>
    expect
      .poll(async () => (await call(page, host, 'me.get')).data.stage, {
        timeout: 40_000,
        intervals: [1_000, 2_000],
      })
      .toBe(stage);

  // Past day 14: the banner on a list screen.
  await movePastDueBack(subdomain, 15);
  await stageIs('restricted');
  const config = (await call(page, host, 'config.resolved')).data.config as Config;
  const list = config.pages.find((p) => p.key === 'company_list')?.id;
  await page.goto(`http://${host}/p/${list}`);
  await expect(page.locator('[data-slot="read-only-banner"]')).toBeVisible();
  await expect(page.locator('[data-slot="list-block"]')).toBeVisible();
  await scanBoth(page, 'read-only workspace, list with the banner');

  // Past day 30: only the payment page.
  await movePastDueBack(subdomain, 16);
  await stageIs('shut');
  await page.goto(`http://${host}/`);
  await expect(page).toHaveURL(`http://${host}/billing`);
  await expect(page.locator('[data-slot="billing-state"]')).toContainText('locked');
  await scanBoth(page, 'payment page of a shut workspace');
});
