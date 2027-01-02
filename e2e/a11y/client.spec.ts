// Accessibility scans of the client app (step S080, R27): every main screen, in the default
// language and in the test language. See e2e/a11y/scan.ts.
import { expect, type Page, test } from '@playwright/test';
import { movePastDueBack, subscriptionIdOf } from '../db';
import { ACME as DEVICE_HOST, setDeviceCopy } from '../device/helpers';
import { call, expectToday, signIn, tenantHost, unique } from '../helpers';
import { emailedCode, signInOnPage } from '../ui';
import { scan, scanBoth } from './scan';

const APP = 'app.localhost:3000';
const ACME = tenantHost('acme');

test.use({ viewport: { width: 1600, height: 1000 } });

type Config = {
  pages: { id: string; key: string }[];
  recordTypes: { id: string; key: string; fields: { id: string; key: string }[] }[];
};

async function configOf(page: Page): Promise<Config> {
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
  await page.getByRole('button', { name: 'Send code', exact: true }).click();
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
  const panelCode: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('module_panels/Component')) panelCode.push(request.url());
  });
  await page.goto(pageUrl(config, 'company_detail', `?item=${rows[0].id}`));
  await expect(page.locator('[data-slot="detail-block"]').first()).toBeVisible();
  await scanBoth(page, 'record detail page');
  // No module has a panel: the block on this page leaves no element and loads no code.
  await expect(page.locator('[data-slot="module-panels-block"]')).toHaveCount(0);
  expect(panelCode).toEqual([]);
});

/**
 * Panels for the place `customer`, added to the module that registers them (the browser suites run
 * on Vite's dev server, where it is one file). `window.__panelLoads` counts the loads of each.
 */
const SAMPLE_PANELS = `
;(() => {
  const loads = (window.__panelLoads = {});
  const sample = (key, order, label, { needs, failsOnce = false } = {}) => {
    let fail = failsOnce;
    loads[key] = 0;
    registerRecordPanel({ on: 'customer', key, order, needs, feature: 'core',
      labelKey: 'records:module_panels.settings.' + label,
      Component: async () => {
        loads[key] += 1;
        if (fail) { fail = false; throw new Error('sample'); }
        return { default: () => 'Sample ' + key };
      } });
  };
  sample('first', 10, 'on');
  sample('second', 20, 'order');
  sample('third', 30, 'hidden', { failsOnce: true });
  sample('absent', 40, 'typeId', { needs: { fields: ['no_such_field'] } });
})();
`;

// The company the next test makes, removed after it, also when it fails or runs out of time: other
// files of the suite expect the ten seeded companies of acme. Playwright reports a failure here
// beside the one of the test.
let panelsCompany: { typeId: string | undefined; id: string; expectedVersion: number } | undefined;
test.afterEach(async ({ page }) => {
  if (!panelsCompany) return;
  const company = panelsCompany;
  panelsCompany = undefined;
  const removed = await call(page, ACME, 'records.remove', company);
  expect(removed.status, JSON.stringify(removed.data)).toBe(200);
});

test('panels of modules on a record page', async ({ page }) => {
  await signIn(page, 'admin@acme.test', ACME);
  const config = await configOf(page);
  // A company of its own with only a name: the website of a seeded one is as wide as a phone allows,
  // so the check at 360 px would measure the detail block.
  const companyType = config.recordTypes.find((t) => t.key === 'company');
  const nameField = companyType?.fields.find((f) => f.key === 'name')?.id as string;
  const made = await call(page, ACME, 'records.create', {
    typeId: companyType?.id,
    values: { [nameField]: unique('Panels') },
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  panelsCompany = {
    typeId: companyType?.id,
    id: made.data.id,
    expectedVersion: made.data.version,
  };
  await page.route('**/packages/blocks/src/panels.ts*', async (route) => {
    const url = new URL(route.request().url());
    url.hostname = '127.0.0.1'; // *.localhost does not resolve in Node
    const original = await route.fetch({ url: url.href });
    await route.fulfill({
      contentType: 'text/javascript',
      body: `${await original.text()}\n${SAMPLE_PANELS}`,
    });
  });
  await page.goto(pageUrl(config, 'company_detail', `?item=${made.data.id}`));

  const block = page.locator('[data-slot="module-panels-block"]');
  const tab = (name: string) => block.getByRole('tab', { name, exact: true });
  const panel = block.getByRole('tabpanel');
  const loads = () =>
    page.evaluate(() => (window as unknown as { __panelLoads: unknown }).__panelLoads);

  // The panel that needs a field nobody has is not there; only the open one was loaded.
  await expect(panel).toHaveText('Sample first');
  await expect(block.getByRole('tab')).toHaveText([
    'Place',
    'Order of the panels',
    'Hidden panels',
  ]);
  expect(await loads()).toEqual({ first: 1, second: 0, third: 0, absent: 0 });
  // The tabs stand clear of the buttons of the detail block above them.
  const above = await page.locator('[data-slot="detail-block"]').boundingBox();
  const below = await block.boundingBox();
  expect((below?.y ?? 0) - (above?.y ?? 0) - (above?.height ?? 0)).toBeGreaterThanOrEqual(16);

  // The arrow key opens the next panel; the Tab key reaches it, though nothing in it takes focus.
  await tab('Place').focus();
  await page.keyboard.press('ArrowRight');
  await expect(tab('Order of the panels')).toBeFocused();
  await expect(panel).toHaveText('Sample second');
  expect(await loads()).toEqual({ first: 1, second: 1, third: 0, absent: 0 });
  await page.keyboard.press('Tab');
  await expect(panel).toBeFocused();

  // A panel that fails says so in its own tab; "Try again" repairs it and keeps the focus there.
  await tab('Hidden panels').click();
  await expect(panel.getByRole('alert')).toHaveText('This part could not be shown.');
  await panel.getByRole('button', { name: 'Try again' }).click();
  await expect(panel).toHaveText('Sample third');
  await expect(panel).toBeFocused();
  expect(await loads()).toEqual({ first: 1, second: 1, third: 2, absent: 0 });
  await scanBoth(page, 'panels of modules on a record page');

  await page.setViewportSize({ width: 360, height: 800 });
  // The phone's header is drawn after the size changed, and the page is not too wide before it stands.
  const header = page.locator('header').filter({ has: page.locator('[data-slot="user-menu"]') });
  await expect(header.locator('[data-slot="top-brand"]')).toBeVisible();
  await expect(header.locator('[data-slot="ask-button"]')).toBeVisible();
  await expect(panel).toBeVisible();
  const wider = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth - clientWidth;
  });
  expect(wider).toBe(0);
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

/** The workspace of the next test, once it owes a payment. */
let owing: string | undefined;

/**
 * The payment of `owing` fails (again, as a provider tries it again: the clock keeps its first day).
 * With a payment event the server forgets what it knows of every workspace, which it keeps for 30 s
 * otherwise, so what was just written to the database shows with the next request.
 */
async function paymentFails(subdomain: string): Promise<void> {
  const failed = await fetch(
    `http://127.0.0.1:12111/mock/subscriptions/${await subscriptionIdOf(subdomain)}/invoice`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome: 'failed' }),
    },
  );
  expect(failed.status).toBe(200);
}

/**
 * The end of a subscription by its payer (TUI26), in the real shell: the dialog by the keyboard
 * alone, then `/billing` and the shell's banner of a cancelled one, at phone width too. Takes the
 * cancellation back at its end.
 */
async function endedByKeyboard(page: Page, host: string): Promise<void> {
  const fits = (at: string) =>
    expect
      .poll(
        () =>
          page.evaluate(() => {
            const { scrollWidth, clientWidth } = document.documentElement;
            return [clientWidth, scrollWidth - clientWidth];
          }),
        { message: `${at}: scrolls sideways` },
      )
      .toEqual([360, 0]);
  await page.goto(`http://${host}/billing`);
  const end = page.getByRole('button', { name: 'End subscription' });
  const dialog = page.getByRole('dialog');
  // The same key twice: the second press is on "Cancel", never on what ends the subscription.
  await end.focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(end).toBeFocused();
  // The focus stays inside, Escape closes and gives it back.
  await page.keyboard.press('Enter');
  const confirm = dialog.getByRole('button', { name: /^End the subscription on/ });
  for (const key of ['Tab', 'Tab', 'Shift+Tab']) await page.keyboard.press(key);
  await expect(confirm).toBeFocused();
  await scanBoth(page, 'the dialog that ends a subscription');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(end).toBeFocused();
  // Confirmed on purpose.
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(confirm).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-slot="billing-cancelled"]')).toBeVisible();

  const wide = page.viewportSize();
  await page.setViewportSize({ width: 360, height: 800 });
  await scanBoth(page, 'billing, cancelled, phone');
  await fits('billing, cancelled');
  await page.goto(`http://${host}/`);
  const banner = page.locator('[data-slot="ending-banner"]');
  const keep = banner.getByRole('button', { name: 'Keep the subscription' });
  await expect(keep).toBeVisible();
  await scanBoth(page, 'the shell with the banner of a cancelled subscription, phone');
  await fits('the banner');
  if (wide) await page.setViewportSize(wide);
  await scan(page, 'the shell with the banner of a cancelled subscription');
  // Taken back: the button is gone, and the focus is on what says so.
  await keep.focus();
  await page.keyboard.press('Enter');
  await expect(banner).toContainText('The cancellation is taken back.');
  await expect(banner).toBeFocused();
}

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
  await page.getByRole('button', { name: 'Send code', exact: true }).click();
  await page.getByLabel('Code').fill(await emailedCode(email, 0));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Workspace name').fill(company);
  await page.getByLabel('Subdomain').fill(subdomain);
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await page.getByRole('button', { name: 'Pay' }).click();
  await expectToday(page, host, company, 45_000);
  await endedByKeyboard(page, host);
  await paymentFails(subdomain);
  owing = subdomain;
  const stageIs = (stage: string) =>
    expect
      .poll(async () => (await call(page, host, 'me.get')).data.stage, {
        timeout: 40_000,
        intervals: [1_000, 2_000],
      })
      .toBe(stage);

  // Past day 14: the banner on a list screen.
  await movePastDueBack(subdomain, 15);
  await paymentFails(subdomain);
  await stageIs('restricted');
  const config = (await call(page, host, 'config.resolved')).data.config as Config;
  const list = config.pages.find((p) => p.key === 'company_list')?.id;
  await page.goto(`http://${host}/p/${list}`);
  await expect(page.locator('[data-slot="read-only-banner"]')).toBeVisible();
  await expect(page.locator('[data-slot="list-block"]')).toBeVisible();
  await scanBoth(page, 'read-only workspace, list with the banner');

  // Past day 30: only the payment page.
  await movePastDueBack(subdomain, 16);
  await paymentFails(subdomain);
  await stageIs('shut');
  await page.goto(`http://${host}/`);
  await expect(page).toHaveURL(`http://${host}/billing`);
  await expect(page.locator('[data-slot="billing-state"]')).toContainText('locked');
  await scanBoth(page, 'payment page of a shut workspace');
});

/** Switches the device copy of acme, and lets the server forget what it knew of acme (`paymentFails`). */
async function switchDeviceCopy(on: boolean): Promise<void> {
  // It writes the switch before anything else, then asks until the server shows it.
  const shown = setDeviceCopy([DEVICE_HOST], on);
  await Promise.all([shown, owing && paymentFails(owing)]);
}

// Run alone, without the test above, it waits the server's 30 s. The next file finds it switched off.
let deviceCopyOn = false;
test.afterAll(async () => {
  if (!deviceCopyOn) return;
  test.setTimeout(120_000);
  await switchDeviceCopy(false);
});

test('the settings page "Data on devices"', async ({ page }) => {
  test.setTimeout(180_000);
  deviceCopyOn = true;
  await switchDeviceCopy(true);
  await signIn(page, 'admin@acme.test', ACME);
  await page.goto(`http://${ACME}/settings/device`);
  await expect(page.getByRole('heading', { name: 'Data on devices', level: 1 })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Keep nothing on devices' })).toBeVisible();
  await scanBoth(page, 'data on devices');
});
