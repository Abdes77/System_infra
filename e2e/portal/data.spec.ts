// What a signed-in customer does in the portal (QU23.13 to QU23.16): the company's pages, their own
// records and nobody else's, a ticket written and changed, and going from page to page. The people of
// the demonstration company are read only; the ticket written here is this file's own.
import { expect, type Page, test } from '@playwright/test';
import { call, signIn, tenantHost, unique } from '../helpers';
import {
  noRawKeys,
  PORTAL_PEOPLE,
  portalCall,
  portalHost,
  portalSeed,
  portalSession,
  watch,
} from './helpers';

const NORDIC = `http://${portalHost('nordic')}`;
const ids = portalSeed.nordic;
const AN_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const row = (page: Page, id: string) => page.locator(`[data-row-id="${id}"]`);
const field = (page: Page, block: 'detail' | 'form', id: string) =>
  page.locator(`[data-slot="${block}-block"] [data-field="${id}"]`);
const menu = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('link', { name, exact: true });

/** No id is on the page, in a text, a label or a field. */
async function noIds(page: Page): Promise<void> {
  const said = await page.evaluate(() => {
    const labels = ['aria-label', 'title', 'placeholder', 'alt'].flatMap((name) =>
      [...document.querySelectorAll(`[${name}]`)].map((e) => e.getAttribute(name)),
    );
    const typed = [...document.querySelectorAll('input, textarea')].map(
      (e) => (e as HTMLInputElement).value,
    );
    return [document.title, document.body.textContent, ...labels, ...typed].join('\n');
  });
  expect(said).not.toMatch(AN_ID);
}

test('Anna sees the quotes of her company and opens one with its lines', async ({ browser }) => {
  const context = await portalSession(browser, 'anna');
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto(`${NORDIC}/`);
  await expect(title(page, 'Home')).toBeVisible();
  await expect(page).toHaveURL(`${NORDIC}/p/${ids.x_portal_home}`);
  await expect(page.getByText('Here are the quotes we prepared for you.')).toBeVisible();
  await expect(row(page, ids.alpha_quote)).toBeVisible();
  await expect(row(page, ids.alpha_quote_2)).toBeVisible();
  await expect(page.locator('[data-row-id]')).toHaveCount(2);
  await noIds(page);
  await noRawKeys(page);

  await row(page, ids.alpha_quote).click();
  await expect(title(page, 'Quote')).toBeVisible();
  await expect(row(page, ids.alpha_line_1)).toContainText('Heat pump');
  await expect(row(page, ids.alpha_line_2)).toContainText('Installation');
  // The deal is the company's own business: the customer reads no deal, nor its id.
  await expect(page.getByText('A record you cannot see')).toBeVisible();
  await noIds(page);
  await noRawKeys(page);
  await expect(page.getByText('Alpha heat pumps')).toHaveCount(0);

  await page.goBack();
  await expect(title(page, 'Home')).toBeVisible();
  await expect(row(page, ids.alpha_quote)).toBeVisible();

  // Bo's, by its address: as if it did not exist.
  await page.goto(`${NORDIC}/p/${ids.x_portal_quote}?id=${ids.beta_quote}`);
  await expect(page.getByText('This record does not exist or you may not see it.')).toBeVisible();
  await expect(page.getByText('Beta')).toHaveCount(0);
  // Without the record it is a page of, the block says so itself.
  await page.goto(`${NORDIC}/p/${ids.x_portal_quote}`);
  await expect(page.getByText('No record is chosen.')).toBeVisible();
  expect(seen.lines.filter((line) => /error/i.test(line))).toEqual([]);
  await context.close();
});

test('Anna writes a ticket and changes it, and a member finds it', async ({ browser }) => {
  const context = await portalSession(browser, 'anna');
  const page = await context.newPage();
  const first = unique('Pump is loud');
  const second = `${first}, at night`;
  await page.goto(`${NORDIC}/`);
  await menu(page, 'Tickets').click();
  await expect(title(page, 'Tickets')).toBeVisible();
  await expect(row(page, ids.alpha_ticket)).toBeVisible();
  await expect(row(page, ids.beta_ticket)).toHaveCount(0);
  await page.getByRole('button', { name: 'New ticket' }).click();
  await expect(title(page, 'New ticket')).toBeVisible();

  await page.getByLabel('Title').fill(first);
  await page.getByLabel('What is it about?').fill('It hums.');
  await page.getByRole('combobox', { name: 'Company' }).click();
  await page.getByRole('option', { name: 'Alpha Cooperative' }).click();
  // Files are not taken in a form.
  await expect(field(page, 'form', ids.x_files)).toContainText('—');
  await expect(field(page, 'form', ids.x_files).locator('input, button')).toHaveCount(0);
  await noIds(page);
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(title(page, 'Ticket')).toBeVisible();
  await expect(field(page, 'detail', ids.x_title)).toContainText(first);
  await expect(field(page, 'detail', ids.x_company)).toContainText('Alpha Cooperative');
  await noIds(page);
  await noRawKeys(page);
  const id = new URL(page.url()).searchParams.get('id') as string;

  await field(page, 'form', ids.x_title).locator('input').fill(second);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(field(page, 'detail', ids.x_title)).toContainText(second);
  await menu(page, 'Tickets').click();
  await expect(row(page, id)).toContainText(second);

  const member = await browser.newContext();
  const office = await member.newPage();
  await signIn(office, 'admin@nordic.test', tenantHost('nordic'));
  const found = await call(office, tenantHost('nordic'), 'records.get', {
    typeId: ids.x_ticket,
    id,
  });
  expect(found.status).toBe(200);
  expect(found.data.values[ids.x_title]).toBe(second);
  expect(found.data.createdBy).toBe(ids.anna);
  await member.close();

  // Her own she may also remove: asked first, then gone.
  await row(page, id).click();
  await page.locator('[data-slot="detail-delete"]').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(second);
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(title(page, 'Tickets')).toBeVisible();
  await expect(row(page, ids.alpha_ticket)).toBeVisible();
  await expect(row(page, id)).toHaveCount(0);
  await context.close();
});

test('a ticket shows how many files it has and names no member', async ({ browser }) => {
  const context = await portalSession(browser, 'anna');
  const page = await context.newPage();
  await page.goto(`${NORDIC}/p/${ids.x_portal_ticket}?id=${ids.alpha_ticket}`);
  await expect(field(page, 'detail', ids.x_files)).toContainText('delivery-plan.txt');
  await expect(field(page, 'form', ids.x_files)).toContainText('3 files');
  await expect(field(page, 'detail', ids.x_agent)).toContainText('—');
  await expect(field(page, 'detail', ids.x_internal_note)).toHaveCount(0);
  await noIds(page);
  await context.close();
});

test('Nils is told that nothing was shared with him', async ({ browser }) => {
  const context = await portalSession(browser, 'nils');
  const page = await context.newPage();
  await page.goto(`${NORDIC}/`);
  await expect(title(page, `Hello, ${PORTAL_PEOPLE.nils.name}`)).toBeVisible();
  await expect(page.getByText('Nothing has been shared with you yet.')).toBeVisible();
  await expect(page).toHaveURL(`${NORDIC}/`);
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page.locator('[data-slot="user-menu"]')).toBeVisible();
  await noRawKeys(page);
  // A page others have is not there for him.
  await page.goto(`${NORDIC}/p/${ids.x_portal_home}`);
  await expect(title(page, 'Page not found')).toBeVisible();
  await context.close();
});

test('a page for members is not found by its address', async ({ browser }) => {
  const context = await portalSession(browser, 'anna');
  const page = await context.newPage();
  await page.goto(`${NORDIC}/p/${ids.x_portal_staff}`);
  await expect(title(page, 'Page not found')).toBeVisible();
  await expect(page.getByText(/margin/i)).toHaveCount(0);
  const config = await portalCall(page, 'nordic', 'portal.config');
  expect(JSON.stringify(config.data)).not.toMatch(/margin/i);
  await context.close();
});

test('20 changes of page never leave the content empty', async ({ browser }) => {
  const context = await portalSession(browser, 'anna');
  const page = await context.newPage();
  // Slow enough that a page drawn before its data would be seen.
  await page.route('**/api/rpc/portal/records/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 60));
    await route.continue();
  });
  await page.goto(`${NORDIC}/p/${ids.x_portal_home}`);
  await expect(row(page, ids.alpha_quote)).toBeVisible();
  await page.evaluate(() => {
    const frames = { count: 0, blank: [] as string[] };
    Object.assign(window, { frames });
    const look = () => {
      const main = document.querySelector('main');
      const heading = main?.querySelector('h1')?.textContent;
      const rows = main?.querySelectorAll('[data-row-id]').length ?? 0;
      frames.count += 1;
      if (!heading || rows === 0) frames.blank.push(main?.textContent ?? 'no main');
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  for (let change = 1; change <= 20; change++) {
    const next = change % 2 ? 'Tickets' : 'Home';
    await menu(page, next).click();
    await expect(title(page, next)).toBeVisible();
  }
  const frames = await page.evaluate(
    () => (window as unknown as { frames: { count: number; blank: string[] } }).frames,
  );
  expect(frames.count).toBeGreaterThan(20);
  expect(frames.blank).toEqual([]);
  await context.close();
});

test('on a phone the page is no wider than the window, and the menu is a sheet', async ({
  browser,
}) => {
  const context = await portalSession(browser, 'anna');
  const page = await context.newPage();
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of [
    '/profile',
    `/p/${ids.x_portal_home}`,
    `/p/${ids.x_portal_ticket}?id=${ids.alpha_ticket}`,
  ]) {
    await page.goto(NORDIC + path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('[data-slot="sidebar-trigger"]')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('[data-slot="user-menu"]')).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
  }
  await page.locator('[data-slot="sidebar-trigger"]').click();
  await page.getByRole('dialog').getByRole('link', { name: 'Tickets', exact: true }).click();
  await expect(title(page, 'Tickets')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await context.close();
});
