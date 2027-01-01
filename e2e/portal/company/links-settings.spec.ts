// Public links in the app (QU23.31, QU23.32): made in the drawer, its address copied and opened by
// somebody without a sign-in, nowhere in the app once the drawer is closed, revoked, and ended where it
// was open. A member who may not manage members sees their own links only, and `create` refuses who may
// not share. In `globex`; every link made here is revoked at the end.
import { type Browser, expect, type Page, test } from '@playwright/test';
import { type ApiSession, apiSignIn, call, openSettings, signIn, tenantHost } from '../../helpers';
import {
  noIds,
  noRawKeys,
  passTime,
  portalHost,
  portalSeed,
  serverSays,
  switchPortal,
} from '../helpers';

const WORKSPACE = tenantHost('globex');
const GLOBEX = `http://${portalHost('globex')}`;
const ids = portalSeed.globex;

const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const inDrawer = (page: Page) => page.locator('[data-slot="sheet-content"]');
const linkRows = (page: Page) => page.locator('[data-link]');

let office: ApiSession;
/** What the quote of Gamma Studio is called. */
let quote = '';

test.beforeAll(async () => {
  office = await apiSignIn('admin@globex.test', WORKSPACE);
  await switchPortal(office, true);
  const config = (await office.call('config.resolved')).data.config;
  const type = config.recordTypes.find((t: { id: string }) => t.id === ids.quote);
  const { data } = await office.call('records.get', { typeId: ids.quote, id: ids.gamma_quote });
  quote = data.values[type.labelFieldId];
  expect(quote).toBeTruthy();
});
test.afterAll(async () => {
  const { data } = await office.call('portalLinks.list');
  for (const { id } of data.links) await office.call('portalLinks.revoke', { id });
  await switchPortal(office, false);
});

/** Opens the drawer of a new link and chooses the quote of Gamma Studio in it. */
async function chooseQuote(page: Page): Promise<void> {
  await button(page, 'New link').click();
  const drawer = inDrawer(page);
  await drawer.getByLabel('Type of record').selectOption({ label: 'Quote' });
  await drawer.getByRole('combobox', { name: 'Record', exact: true }).fill(quote);
  await drawer.getByRole('option', { name: quote, exact: true }).click();
}

/** Makes a link to the quote with `note` in the drawer; it stands there with its address. */
async function makeLink(page: Page, note: string): Promise<void> {
  await chooseQuote(page);
  const drawer = inDrawer(page);
  await expect(drawer.getByLabel('Role', { exact: true })).toHaveValue(ids.x_quote_link);
  await expect(drawer.getByLabel('Page', { exact: true })).toHaveValue(ids.x_portal_quote);
  await expect(drawer.locator('[data-slot="link-sees"]')).toContainText(
    `Anybody with the address sees: ${quote} (Quote)`,
  );
  await drawer.getByLabel('Note').fill(note);
  await noIds(page);
  await noRawKeys(page);
  await drawer.getByRole('button', { name: 'Make the link' }).click();
  await expect(drawer).toContainText('The link is ready');
}

/** Everything the page holds that a script or a person can read. */
const allOf = (page: Page) =>
  page.evaluate(() =>
    [
      document.documentElement.outerHTML,
      ...[...document.querySelectorAll('input, textarea')].map(
        (element) => (element as HTMLInputElement).value,
      ),
      JSON.stringify({ ...localStorage }),
      JSON.stringify({ ...sessionStorage }),
      window.location.href,
      JSON.stringify(window.history.state),
      document.cookie,
    ].join('\n'),
  );

/** Somebody without a sign-in, who was sent the address. */
async function openedBy(browser: Browser, address: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.clock.install();
  await page.goto(address);
  return page;
}

test('a member sees their own links only, and who may not share a record cannot', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const theirs = await office.call('portalLinks.create', {
    typeId: ids.quote,
    recordId: ids.gamma_quote,
    roleId: ids.x_quote_link,
    pageId: ids.x_portal_quote,
    expiresAt: new Date(Date.now() + 24 * 3_600_000).toISOString(),
    note: 'Of the admin',
  });
  expect(theirs.status, JSON.stringify(theirs.data)).toBe(200);

  // --- One who may share, and not manage members.
  const sales = await (await browser.newContext()).newPage();
  await signIn(sales, 'sales@globex.test', WORKSPACE);
  await openSettings(sales, WORKSPACE, 'Public links');
  await expect(sales.getByText('There is no public link now.')).toBeVisible();
  await expect(sales.getByRole('link', { name: 'Customer portal' })).toHaveCount(0);
  await makeLink(sales, 'Of sales');
  // Closed without copying: asked first, since nobody can read the address again.
  const drawer = inDrawer(sales);
  await drawer.getByRole('button', { name: 'Close', exact: true }).last().click();
  await button(sales, 'Close without copying').click();
  await expect(drawer).toBeHidden();
  await expect(linkRows(sales)).toHaveCount(1);
  await expect(linkRows(sales)).toContainText('Of sales');
  await expect(sales.getByRole('columnheader', { name: 'Made by' })).toHaveCount(0);
  await expect(sales.getByText('Of the admin')).toHaveCount(0);
  // Nor can they end the other one past the screen.
  const revoked = await call(sales, WORKSPACE, 'portalLinks.revoke', { id: theirs.data.link.id });
  expect(revoked.status).toBe(404);
  // The other two pages of the portal are not there by their addresses either, and ask for nothing.
  const asked: string[] = [];
  sales.on('request', (request) => {
    if (/\/rpc\/portal[A-Z]/.test(request.url())) asked.push(request.url());
  });
  for (const path of ['', '/domain']) {
    await sales.goto(`http://${WORKSPACE}/settings/portal${path}`);
    await expect(title(sales, 'Page not found')).toBeVisible();
  }
  expect(asked).toEqual([]);
  for (const procedure of ['portalUsers.list', 'portalSettings.get', 'portalDomains.list'])
    expect((await call(sales, WORKSPACE, procedure)).status, procedure).toBe(403);
  await sales.context().close();

  // --- One who may not see the total of a quote, which the link would show.
  const viewer = await (await browser.newContext()).newPage();
  await signIn(viewer, 'viewer@globex.test', WORKSPACE);
  await openSettings(viewer, WORKSPACE, 'Public links');
  await chooseQuote(viewer);
  await expect(inDrawer(viewer)).toContainText(
    'This record cannot be shared, because no role can be used for it.',
  );
  await expect(inDrawer(viewer).locator('[data-slot="unusable-roles"]')).toContainText(
    'Holder of a link to a quote: This role shows more than you may share yourself.',
  );
  const refused = await call(viewer, WORKSPACE, 'portalLinks.create', {
    typeId: ids.quote,
    recordId: ids.gamma_quote,
    roleId: ids.x_quote_link,
    pageId: ids.x_portal_quote,
    expiresAt: new Date(Date.now() + 24 * 3_600_000).toISOString(),
  });
  expect(refused.status).toBe(422);
  expect(refused.data.data.issues).toMatchObject([{ path: 'roleId', code: 'exceeds_own_rights' }]);
  await viewer.context().close();

  // --- Who manages members sees everybody's, with who made them.
  const all = (await office.call('portalLinks.list')).data.links as { note: string | null }[];
  expect(all.map(({ note }) => note).sort()).toEqual(['Of sales', 'Of the admin']);
});

test('a link is made, copied, opened without a sign-in, revoked and ended there', async ({
  browser,
  page,
}) => {
  test.setTimeout(120_000);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: `http://${WORKSPACE}`,
  });
  await signIn(page, 'admin@globex.test', WORKSPACE);
  await openSettings(page, WORKSPACE, 'Public links');
  await expect(title(page, 'Public links')).toBeVisible();
  await makeLink(page, 'For the visit');

  // --- The address: shown once, copied, and nowhere once the drawer is closed.
  const drawer = inDrawer(page);
  const shown = await drawer.getByLabel('Address of the link').inputValue();
  expect(shown).toMatch(new RegExp(`^${GLOBEX.replaceAll('.', '\\.')}/l#[\\w-]{43}$`));
  const token = shown.split('#')[1] as string;
  expect(await allOf(page)).toContain(token);
  await expect(drawer).toContainText('This address is shown only now.');
  await drawer.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(drawer).toContainText('Copied.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(shown);
  await drawer.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(drawer).toBeHidden();
  const link = linkRows(page).filter({ hasText: 'For the visit' });
  for (const said of [quote, 'Quote', 'Holder of a link to a quote', 'Open']) {
    await expect(link).toContainText(said);
  }
  expect(await allOf(page)).not.toContain(token);
  await noIds(page);
  await noRawKeys(page);

  // --- In another browser, where nobody is signed in.
  await serverSays('globex', 'open');
  const visitor = await openedBy(browser, shown);
  await expect(title(visitor, 'Quote')).toBeVisible();
  await expect(visitor.getByText('Studio light')).toBeVisible();
  await expect(visitor.getByRole('navigation')).toHaveCount(0);
  await expect(visitor).toHaveURL(`${GLOBEX}/l`);
  expect((await visitor.context().cookies()).map(({ name }) => name)).not.toContain('erp_portal');
  // The deal of the quote stays the company's own.
  await expect(visitor.getByText('A record you cannot see')).toBeVisible();
  await noIds(visitor);
  await noRawKeys(visitor);

  // --- Revoked: the list says so, and the open page ends.
  await link.getByRole('button', { name: `Revoke the link to ${quote}` }).click();
  const question = page.getByRole('dialog');
  await expect(question).toContainText('From now on nobody can open it. This cannot be undone.');
  await question.getByRole('button', { name: 'Revoke', exact: true }).click();
  await expect(page.getByText(`The link to ${quote} was revoked.`)).toBeVisible();
  await expect(link).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Show ended ones' }).click();
  await expect(link).toContainText('Revoked');
  await expect(link.getByRole('button')).toHaveCount(0);

  await passTime(visitor, 61_000);
  await visitor.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
  );
  await expect(title(visitor, 'This link does not open')).toBeVisible();
  await expect(visitor.getByText('Studio light')).toHaveCount(0);
  await visitor.context().close();
});
