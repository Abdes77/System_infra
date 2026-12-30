// What a signed-in customer does in the portal (QU23.13 to QU23.16): the company's pages, their own
// records and nobody else's, by address and past the screen, a ticket written and changed, files, what
// two windows and a refused request do, and going from page to page. The people of the demonstration
// company are read only; the tickets written here are this file's own.
import { expect, type Page, test } from '@playwright/test';
import { call, signIn, tenantHost, unique } from '../helpers';
import {
  noRawKeys,
  PORTAL_PEOPLE,
  portalCall,
  portalHost,
  portalSeed,
  portalSession,
  refusal,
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

/** A ticket of Anna's own, written through the API with the session of `page`. */
async function annasTicket(page: Page, name: string): Promise<string> {
  const made = await portalCall(page, 'nordic', 'portal.records.create', {
    typeId: ids.x_ticket,
    values: { [ids.x_title]: name, [ids.x_company]: ids.alpha },
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  return made.data.id;
}

test("another company's record and its files are not there, by address and by call", async ({
  browser,
}) => {
  const context = await portalSession(browser, 'bo');
  const page = await context.newPage();
  const answers: Promise<string>[] = [];
  page.on('response', (response) => {
    if (response.url().includes('/api/rpc/')) answers.push(response.text().catch(() => ''));
  });
  const ticket = { typeId: ids.x_ticket, id: ids.alpha_ticket };
  await page.goto(`${NORDIC}/p/${ids.x_portal_ticket}?id=${ids.alpha_ticket}`);
  await expect(
    page.getByText('This record does not exist or you may not see it.').first(),
  ).toBeVisible();
  await expect(page.locator('[data-slot="record-file"]')).toHaveCount(0);
  await expect(page.getByText('delivery-plan.txt')).toHaveCount(0);

  const got = await portalCall(page, 'nordic', 'portal.records.get', ticket);
  expect(got).toEqual({ status: 200, data: null });
  const list = await portalCall(page, 'nordic', 'portal.records.list', {
    typeId: ids.x_ticket,
    limit: 100,
  });
  expect(list.status, JSON.stringify(list.data)).toBe(200);
  const listed = list.data.rows.map((r: { id: string }) => r.id);
  expect(listed).toContain(ids.beta_ticket);
  expect(listed).not.toContain(ids.alpha_ticket);
  const title = { [ids.x_title]: 'Taken' };
  const change = { ...ticket, expectedVersion: 1 };
  for (const [procedure, input] of [
    ['portal.records.update', { ...change, values: title }],
    ['portal.records.remove', change],
    ['portal.files.info', { typeId: ids.x_ticket, recordId: ticket.id, fieldId: ids.x_files }],
    [
      'portal.files.download',
      {
        typeId: ids.x_ticket,
        recordId: ticket.id,
        fieldId: ids.x_files,
        fileId: ids.file_clean,
      },
    ],
    // Her file asked of his own ticket.
    [
      'portal.files.download',
      {
        typeId: ids.x_ticket,
        recordId: ids.beta_ticket,
        fieldId: ids.x_files,
        fileId: ids.file_clean,
      },
    ],
  ] as const) {
    const refused = await portalCall(page, 'nordic', procedure, input);
    expect({ procedure, status: refused.status, code: refused.data?.code }).toEqual({
      procedure,
      status: 404,
      code: 'NOT_FOUND',
    });
  }
  // A ticket for another company is not written either.
  const planted = await portalCall(page, 'nordic', 'portal.records.create', {
    typeId: ids.x_ticket,
    values: { ...title, [ids.x_company]: ids.alpha },
  });
  expect({ status: planted.status, code: planted.data?.code }).toEqual({
    status: 403,
    code: 'FORBIDDEN',
  });
  expect((await Promise.all(answers)).join('\n')).not.toMatch(/delivery-plan|delivery date/);
  await context.close();
});

test('the internal note is nowhere: on no page and in no answer', async ({ browser }) => {
  const context = await portalSession(browser, 'anna');
  const page = await context.newPage();
  const answers: Promise<string>[] = [];
  page.on('response', (response) => {
    if (response.url().includes('/api/')) answers.push(response.text().catch(() => ''));
  });
  await page.goto(`${NORDIC}/p/${ids.x_portal_tickets}`);
  await expect(row(page, ids.alpha_ticket)).toBeVisible();
  await row(page, ids.alpha_ticket).click();
  await expect(field(page, 'detail', ids.x_text)).toContainText('When does the heat pump arrive?');
  await expect(page.getByText(/internal note|pays late/i)).toHaveCount(0);
  // The form of a new one, and the reads of a program that asks for the field by its id.
  await page.goto(`${NORDIC}/p/${ids.x_portal_ticket_new}`);
  await expect(page.getByLabel('Title')).toBeVisible();
  await expect(page.getByText(/internal note/i)).toHaveCount(0);
  const pages = (await Promise.all(answers)).join('\n');
  expect(pages).toContain('When does the heat pump arrive?');
  expect(pages).not.toMatch(/internal note|pays late/i);

  const note = { field: ids.x_internal_note };
  for (const query of [
    { sort: [{ ...note, dir: 'asc' }] },
    { filter: { v: 1, root: { op: 'contains', left: note, right: { value: 'late' } } } },
  ]) {
    const asked = await portalCall(page, 'nordic', 'portal.records.list', {
      typeId: ids.x_ticket,
      limit: 10,
      ...query,
    });
    // As a field that does not exist, whatever is asked of it.
    expect(asked.status, JSON.stringify(asked.data)).toBe(422);
    expect(asked.data.data.issues).toMatchObject([{ code: 'unknown_field' }]);
    expect(JSON.stringify(asked.data)).not.toMatch(/internal note|pays late/i);
  }
  await context.close();
});

test('the three states of a file, and a download that tells the other side nothing', async ({
  browser,
}) => {
  const context = await portalSession(browser, 'anna');
  const page = await context.newPage();
  await page.goto(`${NORDIC}/p/${ids.x_portal_ticket}?id=${ids.alpha_ticket}`);
  const file = (name: string) =>
    page.locator('[data-slot="record-file"]').filter({ hasText: name });
  const download = file('delivery-plan.txt').getByRole('button', { name: 'Download' });
  await expect(download).toBeVisible();
  await expect(file('photo-of-the-site.txt')).toContainText('This file is being checked.');
  await expect(file('invoice-scan.txt')).toContainText(
    'This file was blocked because it is harmful.',
  );
  await expect(page.getByRole('button', { name: 'Download' })).toHaveCount(1);
  for (const [fileId, reason] of [
    [ids.file_waiting, 'file_not_ready'],
    [ids.file_blocked, 'file_blocked'],
  ]) {
    const refused = await portalCall(page, 'nordic', 'portal.files.download', {
      typeId: ids.x_ticket,
      recordId: ids.alpha_ticket,
      fieldId: ids.x_files,
      fileId,
    });
    expect(refused.status).toBe(409);
    expect(JSON.stringify(refused.data)).toContain(reason);
  }

  // The address the server gives is one of the member app's local store: the test answers it.
  const asked: { url: string; referer: string | undefined }[] = [];
  await context.route('**/api/files/local/download/*', async (route) => {
    const request = route.request();
    asked.push({ url: request.url(), referer: (await request.allHeaders()).referer });
    await route.fulfill({ contentType: 'text/plain', body: 'We come on Tuesday.' });
  });
  const opened = context.waitForEvent('page');
  await download.click();
  const tab = await opened;
  await expect(tab.getByText('We come on Tuesday.')).toBeVisible();
  expect(asked).toHaveLength(1);
  expect(asked[0]?.referer).toBeUndefined();
  expect(await tab.evaluate(() => window.opener)).toBeNull();
  await tab.close();
  await expect(download).toBeVisible();
  // The address is asked for at each press and kept nowhere.
  const address = new URL(asked[0]?.url ?? '').pathname;
  expect(await page.content()).not.toContain(address);
  await context.close();
});

test('two windows change one ticket: the second is told, and what it typed stays', async ({
  browser,
}) => {
  const context = await portalSession(browser, 'anna');
  const [one, two] = [await context.newPage(), await context.newPage()];
  await one.goto(`${NORDIC}/`);
  const id = await annasTicket(one, unique('Two windows'));
  const titleOf = (page: Page) => field(page, 'form', ids.x_title).locator('input');
  for (const page of [one, two]) {
    await page.goto(`${NORDIC}/p/${ids.x_portal_ticket}?id=${id}`);
    await expect(titleOf(page)).toHaveValue(/^Two windows/);
  }
  await titleOf(two).fill('From the second window');
  await titleOf(one).fill('From the first window');
  await one.getByRole('button', { name: 'Save' }).click();
  await expect(field(one, 'detail', ids.x_title)).toContainText('From the first window');
  await two.getByRole('button', { name: 'Save' }).click();
  await expect(two.getByRole('alert')).toContainText(
    'Someone else changed this record. Your input is kept; reload to see the saved version.',
  );
  await expect(titleOf(two)).toHaveValue('From the second window');
  await two.getByRole('button', { name: 'Reload' }).click();
  await expect(titleOf(two)).toHaveValue('From the first window');
  await titleOf(two).fill('From the second window');
  await two.getByRole('button', { name: 'Save' }).click();
  await expect(field(two, 'detail', ids.x_title)).toContainText('From the second window');
  await context.close();
});

test('too many requests: a read is tried again, a write says so once and keeps what was typed', async ({
  browser,
}) => {
  const context = await portalSession(browser, 'anna');
  const page = await context.newPage();
  const tooMany = refusal(429, 'RATE_LIMITED', { scope: 'user', retryAfterSeconds: 1 });
  const toasts = page.locator('[data-sonner-toast]');
  await page.goto(`${NORDIC}/`);
  const id = await annasTicket(page, unique('Too many'));

  let refused = 0;
  await page.route('**/api/rpc/portal/records/*', async (route) => {
    // The first two answers of the page: each read is tried twice more.
    if (refused >= 2) return route.continue();
    refused += 1;
    await route.fulfill(tooMany);
  });
  await page.goto(`${NORDIC}/p/${ids.x_portal_ticket}?id=${id}`);
  await expect(field(page, 'detail', ids.x_title)).toContainText('Too many');
  expect(refused).toBe(2);
  await expect(toasts).toHaveCount(0);

  let writes = 0;
  await page.route('**/api/rpc/portal/records/update', async (route) => {
    writes += 1;
    await route.fulfill(tooMany);
  });
  const input = field(page, 'form', ids.x_title).locator('input');
  await input.fill('Kept while refused');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(toasts).toHaveCount(1);
  await expect(toasts).toContainText('Too many requests: try again in a few seconds.');
  await expect(input).toHaveValue('Kept while refused');
  // A second press is a second try and still one sentence; nothing was tried by itself.
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => writes).toBe(2);
  await expect(toasts).toHaveCount(1);
  await page.unroute('**/api/rpc/portal/records/update');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(field(page, 'detail', ids.x_title)).toContainText('Kept while refused');
  expect(writes).toBe(2);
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
