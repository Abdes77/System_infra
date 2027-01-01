// Every state of the portal's screens (KU23.6): no serious or critical finding of axe in English and in
// the right-to-left test language, no sideways scroll at 390 px in either, no catalog key in place of a
// text, and no text asked for that the portal's cut catalog lacks (`apps/portal/catalog.ts`). Then the
// whole of a sign-in and a ticket by keyboard alone. With `PICTURES_DIR` set the walk also writes a
// picture of each state, on a desktop and on a phone.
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
import { type ApiSession, apiSignIn, tenantHost, unique } from '../helpers';
import {
  askingForCode,
  expiredLink,
  listenToTexts,
  newCustomer,
  noRawKeys,
  type Person,
  passTime,
  portalCall,
  portalHost,
  portalSeed,
  portalSession,
  refusal,
  speak,
  tabTo,
} from './helpers';

const NORDIC = `http://${portalHost('nordic')}`;
const ids = portalSeed.nordic;
const PHONE = { width: 390, height: 844 };

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const slot = (page: Page, name: string) => page.locator(`[data-slot="${name}"]`);

/** A page whose texts are listened to; what the app asked for and did not find is in `missing`. */
async function walk(context: BrowserContext) {
  const page = await context.newPage();
  const missing = await listenToTexts(page);
  return { page, missing };
}

/** The same as one of the people of nordic; the caller closes the context. */
async function walkAs(browser: Browser, person: Person) {
  const context = await portalSession(browser, person);
  return { context, ...(await walk(context)) };
}

/**
 * One state of a screen, in both languages: `there` is what makes it this state, whatever the
 * language, and is there before and after each look at it.
 */
async function state(page: Page, name: string, there: Locator): Promise<void> {
  await expect(there, name).toBeVisible();
  await noRawKeys(page);
  await scan(page, `${name} (en)`);
  await speak(page, 'ar-XB');
  await expect(there, `${name} (ar-XB)`).toBeVisible();
  // The state stands and another language asks for no data: no time is waited besides.
  await scan(page, `${name} (ar-XB)`, { leastMs: 0 });
  await picture(page, `portal-${name}-ar`);
  await speak(page, 'en');
  await picture(page, `portal-${name}`);
  await expect(there, `${name}, after its pictures`).toBeVisible();
  test.info().annotations.push({ type: 'state', description: name });
}

let office: ApiSession;
test.beforeAll(async () => {
  office = await apiSignIn('admin@nordic.test', tenantHost('nordic'));
});

/** A ticket of Anna's own; her session is the one of `page`. */
async function newTicket(page: Page, name: string): Promise<string> {
  const made = await portalCall(page, 'nordic', 'portal.records.create', {
    typeId: ids.x_ticket,
    values: { [ids.x_title]: name, [ids.x_company]: ids.alpha },
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  return made.data.id;
}

test('signing in: the address, the code, and what is refused', async ({ context }) => {
  const { page, missing } = await walk(context);
  // No code is asked for: the answers are the test's own.
  await page.route('**/api/portal/signin/start', (route) =>
    route.fulfill({ json: { challengeId: crypto.randomUUID() } }),
  );
  await page.route('**/api/portal/signin/verify', (route) =>
    route.fulfill(refusal(400, 'CODE_INVALID')),
  );
  await page.goto(`${NORDIC}/signin`);
  await state(page, 'signin-email', page.locator('input[type=email]'));
  await button(page, 'Send code').click();
  await expect(page.getByText('Enter your email address.')).toBeVisible();
  await state(page, 'signin-email-refused', page.getByRole('alert'));
  await page.getByLabel('Email').fill('anna@alpha.test');
  await button(page, 'Send code').click();
  await state(page, 'signin-code', page.locator('input[autocomplete=one-time-code]'));
  await page.getByLabel('Code', { exact: true }).fill('123456');
  await button(page, 'Sign in').click();
  await expect(page.getByText('The code is wrong or could not be checked')).toBeVisible();
  await state(page, 'signin-code-refused', page.getByRole('alert'));
  await page.goto(`${NORDIC}/signin?left=1`);
  await expect(page.getByText('This device may still be signed in')).toBeVisible();
  await state(page, 'signin-may-still-be-signed-in', page.getByRole('alert'));
  expect(missing).toEqual([]);
});

test('no portal, one that is shut, and one that cannot be reached', async ({ context }) => {
  const { page, missing } = await walk(context);
  await page.goto(`http://${portalHost('nobody')}/`);
  await expect(heading(page, 'There is no portal at this address')).toBeVisible();
  await state(page, 'unavailable-none', page.getByRole('alert'));
  // The server's own answer, with the one word that is said while the company has not paid.
  const answer = await (
    await page.request.get(`http://127.0.0.1:3002/api/portal/bootstrap`, {
      headers: { host: portalHost('nordic') },
    })
  ).json();
  await page.route('**/api/portal/bootstrap', (route) =>
    route.fulfill({ json: { ...answer, locked: true } }),
  );
  await page.goto(`${NORDIC}/`);
  await expect(heading(page, 'The portal is not available at the moment')).toBeVisible();
  await expect(page.getByText('The portal of Nordic is closed for now.')).toBeVisible();
  await state(page, 'unavailable-shut', page.getByRole('alert'));
  await page.route('**/api/portal/bootstrap', (route) =>
    route.fulfill(refusal(503, 'SERVICE_UNAVAILABLE')),
  );
  await page.goto(`${NORDIC}/`);
  await expect(heading(page, 'The portal could not be loaded')).toBeVisible();
  await state(page, 'unavailable-unreachable', page.getByRole('alert').getByRole('button'));
  expect(missing).toEqual([]);
});

test('without pages: the greeting, the profile, an address that is not there', async ({
  browser,
}) => {
  const { context, page, missing } = await walkAs(browser, 'nils');
  await page.goto(`${NORDIC}/`);
  await expect(page.getByText('Nothing has been shared with you yet.')).toBeVisible();
  await state(page, 'home-without-pages', slot(page, 'no-page'));
  await slot(page, 'user-menu').click();
  await state(page, 'person-menu', page.getByRole('menu'));
  await page.getByRole('menuitem', { name: 'Your profile' }).click();
  await expect(heading(page, 'Your profile')).toBeVisible();
  await state(page, 'profile', page.locator('input[autocomplete=name]'));
  await page.goto(`${NORDIC}/no/such/page`);
  await expect(heading(page, 'Page not found')).toBeVisible();
  await state(page, 'not-found', page.getByRole('alert'));
  expect(missing).toEqual([]);
  await context.close();
});

test('a list, a read that waits, and a new build', async ({ browser }) => {
  const { context, page, missing } = await walkAs(browser, 'anna');
  await page.clock.install();
  await page.goto(`${NORDIC}/`);
  const quote = page.locator(`[data-row-id="${ids.alpha_quote}"]`);
  await expect(heading(page, 'Home')).toBeVisible();
  await state(page, 'list', quote);

  // The next read of the list is refused for a while; what was read before stays.
  await page.route('**/api/rpc/portal/records/list', (route) =>
    route.fulfill(refusal(429, 'RATE_LIMITED', { scope: 'user', retryAfterSeconds: 60 })),
  );
  const waits = page.getByText('This takes a moment, trying again');
  await expect(async () => {
    await passTime(page, 10_000);
    await expect(waits).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(quote).toBeVisible();
  await state(page, 'read-that-waits', slot(page, 'slow-line').locator('p'));
  await page.unroute('**/api/rpc/portal/records/list');
  await expect(async () => {
    await passTime(page, 30_000);
    await expect(waits).toHaveCount(0, { timeout: 500 });
  }).toPass();
  await expect(quote).toBeVisible();

  await page.route('**/api/rpc/portal/me', (route) =>
    route.fulfill(refusal(409, 'REFRESH_REQUIRED', { minBuild: 'x' })),
  );
  // A read of `me` may be on its way from the tick before: the refusal is for the next one.
  await expect(async () => {
    await passTime(page, 31_000);
    await expect(page.getByText('A new version is there.')).toBeVisible({ timeout: 500 });
  }).toPass();
  await state(page, 'new-build', slot(page, 'refresh-line'));
  expect(missing).toEqual([]);
  await context.close();
});

test('a record with files, a form with an error, a conflict, the question before a removal', async ({
  browser,
}) => {
  const { context, page, missing } = await walkAs(browser, 'anna');
  await page.goto(`${NORDIC}/p/${ids.x_portal_ticket}?id=${ids.alpha_ticket}`);
  await expect(page.getByText('delivery-plan.txt')).toBeVisible();
  await state(page, 'record-with-files', slot(page, 'record-file').first());

  await page.goto(`${NORDIC}/p/${ids.x_portal_ticket_new}`);
  await button(page, 'Save').click();
  await expect(page.getByText('This field is required.')).toBeVisible();
  await state(page, 'form-with-an-error', slot(page, 'field-required'));

  const id = await newTicket(page, unique('Scanned'));
  await page.goto(`${NORDIC}/p/${ids.x_portal_ticket}?id=${id}`);
  const title = page.locator(`[data-slot="form-block"] [data-field="${ids.x_title}"] input`);
  await title.fill('Mine');
  const other = await portalCall(page, 'nordic', 'portal.records.update', {
    typeId: ids.x_ticket,
    id,
    expectedVersion: 1,
    values: { [ids.x_title]: 'Theirs' },
  });
  expect(other.status, JSON.stringify(other.data)).toBe(200);
  await button(page, 'Save').click();
  await state(page, 'conflict', slot(page, 'form-conflict'));
  await expect(title).toHaveValue('Mine');

  await slot(page, 'detail-delete').click();
  await state(page, 'delete-question', slot(page, 'detail-delete-dialog'));
  await slot(page, 'detail-delete-confirm').click();
  await expect(heading(page, 'Tickets')).toBeVisible();
  expect(missing).toEqual([]);
  await context.close();
});

test('the menu open on a phone', async ({ browser }) => {
  const { context, page, missing } = await walkAs(browser, 'anna');
  await page.setViewportSize(PHONE);
  await page.goto(`${NORDIC}/`);
  await expect(heading(page, 'Home')).toBeVisible();
  await slot(page, 'sidebar-trigger').click();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Tickets' })).toBeVisible();
  await state(page, 'menu-on-a-phone', page.getByRole('dialog'));
  expect(missing).toEqual([]);
  await context.close();
});

test('the page behind a link, and the three ways it shows nothing', async ({ context }) => {
  const { page, missing } = await walk(context);
  const made = await office.call('portalLinks.create', {
    typeId: ids.quote,
    recordId: ids.alpha_quote,
    roleId: ids.x_quote_link,
    pageId: ids.x_portal_quote,
    expiresAt: new Date(Date.now() + 24 * 3_600_000).toISOString(),
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  await page.goto(made.data.url);
  await expect(page.locator(`[data-row-id="${ids.alpha_line_1}"]`)).toContainText('Heat pump');
  await state(page, 'link', slot(page, 'link-until'));

  const { token } = expiredLink({ company: 'nordic', id: ids.alpha_quote });
  await page.goto(`${NORDIC}/l#${token}`);
  await expect(heading(page, 'This link does not open')).toBeVisible();
  await state(page, 'link-that-does-not-open', page.getByRole('alert'));
  // The tab knew its end, as after a page that was open until then.
  await page.evaluate(([key, kept]) => sessionStorage.setItem(key, kept), [
    'erp.portal.link',
    JSON.stringify({ token, expiresAt: new Date(Date.now() - 3_600_000).toISOString() }),
  ] as const);
  await page.reload();
  await expect(heading(page, 'This link ended on')).toBeVisible();
  await state(page, 'link-that-ended', page.getByRole('alert'));
  await page.reload();
  await expect(heading(page, 'Open the link you were sent again')).toBeVisible();
  await state(page, 'link-without-token', page.getByRole('alert'));
  expect(missing).toEqual([]);
});

test('a sign-in and a ticket by keyboard alone', async ({ context }) => {
  const { page, missing } = await walk(context);
  // A text nobody has is said to be missing, so the empty lists of the other tests mean something.
  await page.goto(`${NORDIC}/signin`);
  await expect(heading(page, 'Sign in')).toBeVisible();
  await page.evaluate(() =>
    (window as unknown as { portalTexts: { t(key: string): string } }).portalTexts.t(
      'portal:no.such.text',
    ),
  );
  await expect.poll(() => missing).toEqual(['portal:no.such.text']);

  const keys = page.keyboard;
  const { email } = newCustomer('nordic');
  await tabTo(page, page.getByLabel('Email'));
  await keys.type(email);
  const arrived = askingForCode('nordic', email);
  await keys.press('Enter');
  await expect(page.getByLabel('Code', { exact: true })).toBeFocused();
  await keys.type(await arrived());
  await tabTo(page, page.getByLabel('Stay signed in'));
  await keys.press('Space');
  await expect(page.getByLabel('Stay signed in')).toBeChecked();
  await tabTo(page, button(page, 'Sign in'));
  await keys.press('Enter');

  await expect(heading(page, 'Home')).toBeVisible();
  const tickets = page.getByRole('navigation').getByRole('link', { name: 'Tickets' });
  await tabTo(page, tickets);
  await keys.press('Enter');
  await expect(heading(page, 'Tickets')).toBeVisible();
  await tabTo(page, button(page, 'New ticket'));
  await keys.press('Enter');
  await expect(heading(page, 'New ticket')).toBeVisible();
  const name = unique('By keyboard');
  await tabTo(page, page.getByLabel('Title'));
  await keys.type(name);
  await tabTo(page, page.getByRole('combobox', { name: 'Company' }));
  const alpha = page.getByRole('option', { name: 'Alpha Cooperative' });
  await expect(alpha).toBeVisible();
  await keys.press('ArrowDown');
  await keys.press('Enter');
  await expect(alpha).toHaveCount(0);
  await tabTo(page, button(page, 'Save'));
  await keys.press('Enter');
  await expect(heading(page, 'Ticket')).toBeVisible();
  const shown = page.locator(`[data-slot="detail-block"] [data-field="${ids.x_title}"]`);
  await expect(shown).toContainText(name);

  // Changed, then removed: the question takes the keyboard and gives it back.
  await tabTo(page, page.getByLabel('Title'));
  await keys.press('End');
  await keys.type(', changed');
  await tabTo(page, button(page, 'Save'));
  await keys.press('Enter');
  await expect(shown).toContainText(`${name}, changed`);
  await tabTo(page, slot(page, 'detail-delete'));
  await keys.press('Enter');
  await expect(slot(page, 'detail-delete-dialog')).toBeVisible();
  await keys.press('Escape');
  await expect(slot(page, 'detail-delete')).toBeFocused();
  await keys.press('Enter');
  await tabTo(page, slot(page, 'detail-delete-confirm'));
  await keys.press('Enter');
  await expect(heading(page, 'Tickets')).toBeVisible();
  // And out: the person's menu and its last entry.
  await tabTo(page, slot(page, 'user-menu'));
  await keys.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await keys.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeFocused();
  await keys.press('Enter');
  await expect(page.getByLabel('Email')).toBeVisible();
  expect(missing).toEqual(['portal:no.such.text']);
});
