// The company's side of its portal, state by state (KU23.6): the settings, the links, the address and
// what the builder says of customers. Each state has no serious or critical finding of axe and no
// catalog key in place of a text, in English and in the right-to-left test language, and no sideways
// scroll at 390 px in either. Then an invitation and a new link by keyboard alone. With
// `PICTURES_DIR` set the walk also writes a picture of each state, on a desktop and on a phone.
//
// It runs beside the files that read the portal of `nordic`, so it changes nothing they read: its
// people and links are its own and end with it, its address is never in use, no value of the portal
// is saved, and the builder is looked at without a change.
import {
  type Browser,
  type BrowserContext,
  expect,
  type Locator,
  type Page,
  test,
} from '@playwright/test';
import { scan } from '../a11y/scan';
import { picture } from '../flow-picture';
import { call, signIn, tenantHost, unique } from '../helpers';
import { newCustomer, noRawKeys, tabTo } from './helpers';

const WORKSPACE = tenantHost('nordic');
const PHONE = { width: 390, height: 844 };
/** In the address, name or note of everything this file makes. */
const MARK = unique('looked');

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const button = (page: Page | Locator, name: string) =>
  page.getByRole('button', { name, exact: true });
const slot = (page: Page | Locator, name: string) => page.locator(`[data-slot="${name}"]`);
const drawerOf = (page: Page) => slot(page, 'sheet-content');
/** What the box for a record offers; the options of a select are none of it. */
const records = (page: Page) => page.locator('[role="option"]');
const questionOf = (page: Page) => slot(page, 'dialog-content');

/** What the admin's browser keeps after the one sign-in of this file. */
let kept: Awaited<ReturnType<BrowserContext['storageState']>>;

async function atOffice(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ storageState: kept });
  return context.newPage();
}
const open = (page: Page, path: string) => page.goto(`http://${WORKSPACE}${path}`);

// Each test looks at several states; the default of 30 s is for one.
test.describe.configure({ timeout: 90_000 });

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext();
  await signIn(context, 'admin@nordic.test', WORKSPACE);
  kept = await context.storageState();
  await context.close();
});

test.afterAll(async ({ browser }) => {
  const page = await atOffice(browser);
  await open(page, '/settings');
  const ask = async (procedure: string, input: unknown = {}) => {
    const { status, data } = await call(page, WORKSPACE, procedure, input);
    expect(status, `${procedure}: ${JSON.stringify(data)}`).toBe(200);
    return data;
  };
  for (const { id, note } of (await ask('portalLinks.list')).links) {
    if (note?.includes(MARK)) await ask('portalLinks.revoke', { id });
  }
  for (const { id } of (await ask('portalUsers.list', { search: MARK })).users) {
    await ask('portalUsers.remove', { id });
  }
  for (const { hostname } of (await ask('portalDomains.list')).domains) {
    if (hostname.includes(MARK)) await ask('portalDomains.remove', { hostname });
  }
  await page.context().close();
});

/**
 * Changes the language by the switch in the head of the app without going there: an open menu or a
 * drawer stays as it is, and so does the place of the focus.
 */
async function speak(page: Page, lang: 'en' | 'ar-XB'): Promise<void> {
  await page
    .locator('select')
    .filter({ hasText: 'ar-XB' })
    .evaluate((element, next) => {
      (element as HTMLSelectElement).value = next;
      element.dispatchEvent(new Event('change', { bubbles: true }));
    }, lang);
  await expect(page.locator('html')).toHaveAttribute('dir', lang === 'en' ? 'ltr' : 'rtl');
}

/** Looks at a state in both languages; `there` is what makes it this state in either. */
async function look(
  page: Page,
  name: string,
  there: Locator,
  scanned: boolean,
  only?: 'desktop' | 'phone',
): Promise<void> {
  for (const lang of ['en', 'ar-XB'] as const) {
    // Every state is come to in English.
    if (lang !== 'en') await speak(page, lang);
    await expect(there, `${name} (${lang})`).toBeVisible();
    await noRawKeys(page);
    // `there` has come and each test waited for what it opened, so no time is waited besides.
    if (scanned) await scan(page, `${name} (${lang})`, { leastMs: 0 });
    await picture(page, `company-${name}${lang === 'en' ? '' : '-ar'}`, {
      show: there,
      ...(only ? { only } : {}),
    });
  }
  await speak(page, 'en');
  await expect(there, `${name}, after its pictures`).toBeVisible();
}
const seen = (name: string) =>
  test.info().annotations.push({ type: 'state', description: `company-${name}` });

/** One state of a screen. */
async function state(page: Page, name: string, there: Locator): Promise<void> {
  await look(page, name, there, true);
  seen(name);
}

/**
 * A state that belongs to one row of a list: the row is a line of a table on a desktop and a card on
 * a phone, so it is opened once at each width. Escape closes it, and `opener` has the focus again.
 */
async function stateOfRow(
  page: Page,
  name: string,
  there: Locator,
  opener: Locator,
  opened: () => Promise<void>,
): Promise<void> {
  const before = page.viewportSize();
  const leave = async () => {
    await page.keyboard.press('Escape');
    await expect(there).toHaveCount(0);
    await expect(opener).toBeFocused();
  };
  await opened();
  await look(page, name, there, true, 'desktop');
  await leave();
  await page.setViewportSize(PHONE);
  await opened();
  await look(page, name, there, false, 'phone');
  await leave();
  if (before) await page.setViewportSize(before);
  seen(name);
}

test('the settings of the portal: its values, and the question before it is switched off', async ({
  browser,
}) => {
  const page = await atOffice(browser);
  await open(page, '/settings/portal');
  await expect(heading(page, 'Customer portal')).toBeVisible();
  await expect(page.locator('[data-person="anna@alpha.test"]')).toContainText('Alpha Cooperative');
  await state(page, 'settings', page.locator('[data-person="anna@alpha.test"]'));

  const values = slot(page, 'portal-values');
  await values.locator('input[name="hours"]').fill('0');
  await button(values, 'Save').click();
  await expect(values.getByRole('alert')).toBeVisible();
  await state(page, 'settings-with-an-error', values.getByRole('alert'));
  await page.reload();

  // Asked, and answered with no: the portal stays as it is.
  const on = page.getByRole('switch', { name: 'Customers can use the portal' });
  await on.click();
  await button(values, 'Save').click();
  await expect(questionOf(page)).toContainText('Switch the customer portal off?');
  await state(page, 'switch-off-question', questionOf(page));
  await page.keyboard.press('Escape');
  await expect(questionOf(page)).toHaveCount(0);
  await expect(button(values, 'Save')).toBeFocused();
  await page.context().close();
});

test('the customers: inviting, changing, the menu of a row and the question before a removal', async ({
  browser,
}) => {
  const { email } = newCustomer('nordic', { email: `${MARK}@e2e.test` });
  const page = await atOffice(browser);
  await open(page, '/settings/portal');
  await button(page, 'Invite a customer').click();
  const drawer = drawerOf(page);
  await drawer.getByLabel('Email address').fill('not an address');
  await drawer.getByLabel('Type of record').selectOption({ label: 'Company' });
  await expect(drawer.getByRole('checkbox', { name: 'Customer', exact: true })).toBeVisible();
  await button(drawer, 'Send invitation').click();
  await expect(drawer.getByText('Choose the record, or choose “No record”')).toBeVisible();
  await state(page, 'invite-with-an-error', drawer.getByRole('alert'));
  await button(drawer, 'Cancel').click();
  await button(page, 'Leave without saving').click();
  await expect(drawer).toHaveCount(0);

  await page.getByLabel('Search by email address or name').fill(MARK);
  await expect(page.locator('[data-person]')).toHaveCount(1);
  const actions = page.locator(`[data-person="${email}"]`).getByRole('button');
  await stateOfRow(page, 'menu-of-a-customer', page.getByRole('menu'), actions, async () => {
    await actions.click();
    await expect(page.getByRole('menuitem', { name: 'Remove' })).toBeVisible();
  });

  await actions.click();
  await page.locator('[data-action="change"]').click();
  await drawer.getByLabel('Email address').fill(`new-${email}`);
  await expect(slot(drawer, 'consequence')).toContainText('is signed out');
  await expect(drawer.getByRole('checkbox', { name: 'Customer', exact: true })).toBeChecked();
  await state(page, 'change-a-customer', slot(drawer, 'consequence'));
  await page.keyboard.press('Escape');
  await button(page, 'Leave without saving').click();
  await expect(drawer).toHaveCount(0);

  await stateOfRow(page, 'remove-question', questionOf(page), actions, async () => {
    await actions.click();
    await page.locator('[data-action="remove"]').click();
    await expect(questionOf(page)).toContainText('Remove Test customer?');
  });
  await page.context().close();
});

test('the public links: a new one, its address once, the list and the question before the end', async ({
  browser,
}) => {
  const page = await atOffice(browser);
  await open(page, '/settings/portal/links');
  await expect(heading(page, 'Public links')).toBeVisible();
  await button(page, 'New link').click();
  const drawer = drawerOf(page);
  await drawer.getByLabel('Type of record').selectOption({ label: 'Quote' });
  const record = drawer.getByRole('combobox', { name: 'Record', exact: true });
  await record.click();
  await records(page).first().click();
  await expect(slot(drawer, 'link-sees')).toContainText('Anybody with the address sees');
  const end = drawer.locator('input[name="end"]');
  const until = await end.inputValue();
  await end.fill('');
  await drawer.getByLabel('Note').fill(`${MARK} one`);
  await button(drawer, 'Make the link').click();
  await expect(drawer.getByText('Enter a day and a time.')).toBeVisible();
  await expect(end).toBeFocused();
  await state(page, 'new-link-with-an-error', drawer.getByRole('alert'));

  await end.fill(until);
  await button(drawer, 'Make the link').click();
  await expect(drawer).toContainText('This address is shown only now.');
  await state(page, 'address-shown-once', drawer.locator('input[readonly]'));
  await button(drawer, 'Close').last().click();
  await expect(questionOf(page)).toContainText('Close without copying the address?');
  await state(page, 'close-without-copying', questionOf(page));
  await button(page, 'Close without copying').click();
  await expect(drawer).toHaveCount(0);

  const row = page.locator('[data-link]').filter({ hasText: `${MARK} one` });
  await expect(row).toContainText('Open');
  await expect(row).not.toContainText('…');
  await state(page, 'links', row);
  const revoke = row.getByRole('button');
  await stateOfRow(page, 'revoke-question', questionOf(page), revoke, async () => {
    await revoke.click();
    await expect(questionOf(page)).toContainText('This cannot be undone.');
  });
  await page.context().close();
});

test('the address of the portal: its record, its removal and a check that fails', async ({
  browser,
}) => {
  const page = await atOffice(browser);
  const name = `${MARK}.example.test`;
  await open(page, '/settings/portal/domain');
  await page.getByLabel('Address', { exact: true }).fill(name);
  await button(page, 'Add address').click();
  await expect(page.getByText(`${name} was added.`)).toBeVisible();
  // The button is disabled while it works, so the focus goes on to what it says.
  await expect(slot(page, 'domain-said')).toBeFocused();
  const row = page.locator(`[data-domain="${name}"]`);
  const record = page.locator(`[data-record-for="${name}"] [data-slot="record-value"]`);
  await expect(record).not.toBeEmpty();
  await state(page, 'address-with-its-record', record);
  await button(row, 'Remove').click();
  await expect(questionOf(page)).toContainText(`Remove ${name}?`);
  await state(page, 'address-remove-question', questionOf(page));
  await page.keyboard.press('Escape');
  await expect(button(row, 'Remove')).toBeFocused();

  // In use and failing: the server's own answer with that part changed, because an address in use
  // would be the one of every link that is made meanwhile.
  const { data } = await call(page, WORKSPACE, 'portalDomains.list');
  const since = new Date(Date.now() - 5 * 3_600_000).toISOString();
  const domains = data.domains.map((domain: { hostname: string }) =>
    domain.hostname === name
      ? { ...domain, status: 'active', expiresAt: null, failingSince: since }
      : domain,
  );
  await page.route('**/api/rpc/portalDomains/list', (route) =>
    route.fulfill({ json: { json: { domains } } }),
  );
  await page.reload();
  const warning = page.locator(`[data-failing-for="${name}"]`);
  await expect(warning).toContainText('The DNS check fails');
  await state(page, 'address-that-fails', warning);
  await page.context().close();
});

test('the builder: a role, a page, a menu item and a field for customers', async ({ browser }) => {
  const page = await atOffice(browser);
  await open(page, '/builder');
  await expect(slot(page, 'draft-state')).toHaveText('No unpublished changes');
  const tab = (name: string) =>
    button(page.getByRole('navigation', { name: 'Sections' }), name).click();
  const note = (where: string) => slot(slot(page, where), 'portal-note');

  await tab('Roles');
  await button(page, 'New role').click();
  const form = slot(page, 'role-form');
  await form.getByRole('radio', { name: 'Customers in the portal' }).click();
  await state(page, 'builder-new-role', slot(form, 'role-audience'));
  await slot(page, 'role-list').locator('[data-role-key="x_customer"]').click();
  const work = slot(page, 'role-work');
  await expect(slot(work, 'role-held-by')).toContainText('Customers in the portal hold this role.');
  await expect(slot(page, 'role-portal-mark').first()).toBeVisible();
  await state(page, 'builder-role', slot(work, 'role-no-grants'));

  await tab('Pages');
  await slot(page, 'page-list').getByText('Home', { exact: true }).click();
  await slot(page.locator('[data-block-type="list"]'), 'block-select').click();
  await slot(page, 'page-settings').locator('summary').click();
  await expect(note('page-meta')).toHaveText(/^Members without one of these roles/);
  await state(page, 'builder-page', note('page-meta'));

  await tab('Navigation');
  await button(page, 'Change Companies').click();
  await expect(note('nav-item-settings')).toHaveText(/^Customers see this only when/);
  await state(page, 'builder-menu-item', note('nav-item-settings'));

  await tab('Data');
  await slot(page, 'type-list').locator('[data-type-key="quote"]').click();
  await button(page, 'Change field Status').click();
  await expect(note('field-form')).toContainText('Customers see this field unless');
  await state(page, 'builder-field', note('field-form'));

  // Looking changes nothing: no draft was begun.
  const { data } = await call(page, WORKSPACE, 'builder.draftGet');
  expect(data.draft.open).toBe(false);
  await page.context().close();
});

test('an invitation and a new link by keyboard alone', async ({ browser }) => {
  const page = await atOffice(browser);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: `http://${WORKSPACE}`,
  });
  const keys = page.keyboard;
  /** Goes on to a select and chooses `name` by typing it. */
  const choose = async (select: Locator, name: string) => {
    await tabTo(page, select);
    await keys.type(name);
    await expect(select.locator('option:checked')).toHaveText(name);
  };
  /** Chooses the first record that the box offers for `text`. */
  const chooseRecord = async (text: string) => {
    await tabTo(page, page.getByRole('combobox', { name: 'Record', exact: true }));
    await keys.type(text);
    const found = records(page).filter({ hasText: text }).first();
    await expect(found).toBeVisible();
    await keys.press('ArrowDown');
    await keys.press('Enter');
    await expect(records(page)).toHaveCount(0);
  };

  await open(page, '/settings/portal');
  const invite = button(page, 'Invite a customer');
  await expect(invite).toBeVisible();
  await tabTo(page, invite);
  await keys.press('Enter');
  const drawer = drawerOf(page);
  await expect(drawer.getByLabel('Email address')).toBeFocused();
  const email = `${MARK}-keys@e2e.test`;
  await keys.type(email);
  await tabTo(page, drawer.getByLabel('Name'));
  await keys.type('Kay Keys');
  await choose(drawer.getByLabel('Type of record'), 'Company');
  await chooseRecord('Alpha Cooperative');
  const role = drawer.getByRole('checkbox', { name: 'Customer', exact: true });
  await tabTo(page, role);
  await keys.press('Space');
  await expect(role).toBeChecked();
  await tabTo(page, button(drawer, 'Send invitation'));
  await keys.press('Enter');
  await expect(slot(page, 'portal-said')).toHaveText(`Invitation sent to ${email}.`);
  await expect(drawer).toHaveCount(0);
  await expect(invite).toBeFocused();

  // On to the links, by the link of the page.
  await page.reload();
  const toLinks = page.getByRole('main').getByRole('link', { name: 'Public links' });
  await expect(toLinks).toBeVisible();
  await tabTo(page, toLinks);
  await keys.press('Enter');
  await expect(heading(page, 'Public links')).toBeVisible();
  const make = button(page, 'New link');
  await tabTo(page, make);
  await keys.press('Enter');
  await expect(drawer.getByLabel('Type of record')).toBeFocused();
  await keys.type('Company');
  await expect(drawer.getByLabel('Type of record').locator('option:checked')).toHaveText('Company');
  await keys.press('Escape');
  await expect(button(questionOf(page), 'Keep editing')).toBeFocused();
  await keys.press('Enter');
  await expect(questionOf(page)).toHaveCount(0);
  await expect(drawer.getByLabel('Type of record')).toBeFocused();
  await keys.type('Quote');
  await expect(drawer.getByLabel('Type of record').locator('option:checked')).toHaveText('Quote');
  await tabTo(page, page.getByRole('combobox', { name: 'Record', exact: true }));
  await expect(records(page).first()).toBeVisible();
  await keys.press('ArrowDown');
  await keys.press('Enter');
  await expect(slot(drawer, 'link-sees')).toBeVisible();
  await tabTo(page, drawer.getByLabel('Note'));
  await keys.type(`${MARK} two`);
  await tabTo(page, button(drawer, 'Make the link'));
  await keys.press('Enter');
  const address = drawer.getByLabel('Address of the link');
  await expect(address).toBeFocused();
  await tabTo(page, button(drawer, 'Copy'));
  await keys.press('Enter');
  await expect(drawer).toContainText('Copied.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    await address.inputValue(),
  );
  await tabTo(page, button(drawer, 'Close').first());
  await keys.press('Enter');
  await expect(drawer).toHaveCount(0);
  await expect(make).toBeFocused();

  // And ended: the button of this link says which one it is.
  const row = page.locator('[data-link]').filter({ hasText: `${MARK} two` });
  await expect(row).toContainText('Open');
  await tabTo(page, row.getByRole('button'));
  await keys.press('Enter');
  await expect(questionOf(page)).toBeVisible();
  await tabTo(page, button(questionOf(page), 'Revoke'));
  await keys.press('Enter');
  await expect(row).toHaveCount(0);
  await expect(slot(page, 'portal-said')).toContainText('was revoked.');
  await expect(slot(page, 'portal-said')).toBeFocused();
  await page.context().close();
});
