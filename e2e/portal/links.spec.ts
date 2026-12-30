// The page behind a public link (QU23.20 to QU23.23) with the real server: a member makes the link
// through the API, whoever holds it opens the one record and nothing else, and revoking it ends the page
// the next time it asks. The secret of the link stands in no address, referer, console line or storage
// of the run but its one key.
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { literal, psql } from '../../tools/db/lib.mjs';
import { type ApiSession, apiSignIn, tenantHost } from '../helpers';
import {
  expiredLink,
  noRawKeys,
  passTime,
  portalHost,
  portalSeed,
  portalSession,
  type Watched,
  watch,
} from './helpers';

const NORDIC = `http://${portalHost('nordic')}`;
const ids = portalSeed.nordic;
const KEY = 'erp.portal.link';

const title = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name });
const row = (page: Page, id: string) => page.locator(`[data-row-id="${id}"]`);

let office: ApiSession;
test.beforeAll(async () => {
  office = await apiSignIn('admin@nordic.test', tenantHost('nordic'));
});

/** A link to a quote of nordic, made as a member makes it. */
async function newLink(recordId: string): Promise<{ id: string; url: string; token: string }> {
  const made = await office.call('portalLinks.create', {
    typeId: ids.quote,
    recordId,
    roleId: ids.x_quote_link,
    pageId: ids.x_portal_quote,
    expiresAt: new Date(Date.now() + 3 * 24 * 3_600_000).toISOString(),
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  const { url, link } = made.data as { url: string; link: { id: string } };
  expect(url).toMatch(/^http:\/\/nordic\.portal\.localhost:3002\/l#[\w-]{43}$/);
  return { id: link.id, url, token: url.split('#')[1] as string };
}

/** The token is nowhere but under its one key of this tab, and with `kept: false` not there either. */
async function onlyInItsKey(
  page: Page,
  context: BrowserContext,
  seen: Watched,
  token: string,
  kept = true,
): Promise<void> {
  expect(seen.addresses.length).toBeGreaterThan(5);
  expect([...seen.addresses, ...seen.referers, ...seen.lines].join('\n')).not.toContain(token);
  const found = await page.evaluate(() => ({
    session: { ...sessionStorage },
    rest: [
      location.href,
      document.documentElement.outerHTML,
      JSON.stringify(history.state),
      JSON.stringify({ ...localStorage }),
    ].join('\n'),
  }));
  const holding = Object.keys(found.session).filter((key) => found.session[key].includes(token));
  expect(holding).toEqual(kept ? [KEY] : []);
  expect(found.rest).not.toContain(token);
  expect(JSON.stringify(await context.storageState({ indexedDB: true }))).not.toContain(token);
}

test('a link opens its quote with its lines and nothing else, until it is revoked', async ({
  page,
  context,
}) => {
  const seen = watch(page);
  const { id, url, token } = await newLink(ids.alpha_quote);
  await page.clock.install();
  await page.goto(url);
  await expect(title(page, 'Quote')).toBeVisible();
  await expect(row(page, ids.alpha_line_1)).toContainText('Heat pump');
  await expect(row(page, ids.alpha_line_2)).toContainText('Installation');
  await expect(page.locator('[data-row-id]')).toHaveCount(2);
  await expect(page.getByText(/^Can be opened until \w+ \d+, \d{4}, /)).toBeVisible();
  await expect(page).toHaveURL(`${NORDIC}/l`);
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page.getByText('Alpha heat pumps')).toHaveCount(0);
  await noRawKeys(page);

  // The API gives this link no other quote, past the page too.
  const other = await callByLink(page, 'portal.records.get', {
    typeId: ids.quote,
    id: ids.beta_quote,
  });
  expect(other.text).toContain('null');
  expect(other.text).not.toContain('values');

  // A reload opens it again, without the link in the address.
  await page.reload();
  await expect(row(page, ids.alpha_line_1)).toContainText('Heat pump');
  await onlyInItsKey(page, context, seen, token);

  const revoked = await office.call('portalLinks.revoke', { id });
  expect(revoked.status).toBe(200);
  // Nothing asks by itself.
  const before = seen.addresses.length;
  await passTime(page, 5 * 60_000);
  expect(seen.addresses.slice(before)).toEqual([]);
  await expect(row(page, ids.alpha_line_1)).toBeVisible();
  // The window comes back to the front.
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
  );
  await expect(title(page, 'This link does not open')).toBeVisible();
  await expect(page.getByText('Heat pump')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await noRawKeys(page);
  await onlyInItsKey(page, context, seen, token);
});

test('another link in the same tab takes the place of the first', async ({ page, context }) => {
  const seen = watch(page);
  const first = await newLink(ids.alpha_quote);
  const second = await newLink(ids.beta_quote);
  await page.goto(first.url);
  await expect(row(page, ids.alpha_line_1)).toBeVisible();
  // Only what stands behind the `#` changes, as when a link is pasted into the address bar.
  await page.evaluate((hash) => {
    location.hash = hash;
  }, second.token);
  await expect(row(page, ids.beta_line_1)).toContainText('Roof panels');
  await expect(page.locator('[data-row-id]')).toHaveCount(1);
  await expect(page).toHaveURL(`${NORDIC}/l`);
  await onlyInItsKey(page, context, seen, second.token);
  await onlyInItsKey(page, context, seen, first.token, false);
});

/** What the API answers a call of the page that holds the link, made past the screen. */
function callByLink(page: Page, procedure: string, json: unknown) {
  return page.evaluate(
    async ({ key, path, json }) => {
      const answer = await fetch(path, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-portal-link': JSON.parse(sessionStorage.getItem(key) ?? '{}').token,
        },
        body: JSON.stringify({ json }),
      });
      return { status: answer.status, text: await answer.text() };
    },
    { key: KEY, path: `/api/rpc/${procedure.replaceAll('.', '/')}`, json },
  );
}

test('nothing can be written with a link, from the console either', async ({ browser }) => {
  // Anna is signed in in the same browser: her right to write is not the link's.
  const context = await portalSession(browser, 'anna');
  const page = await context.newPage();
  const { url } = await newLink(ids.alpha_quote);
  await page.goto(url);
  await expect(row(page, ids.alpha_line_1)).toBeVisible();
  await expect(page.locator('input, textarea, [data-slot="form-block"]')).toHaveCount(0);
  const read = await callByLink(page, 'portal.records.get', {
    typeId: ids.quote,
    id: ids.alpha_quote,
  });
  expect(read.status).toBe(200);
  const quote = JSON.parse(read.text).json as { version: number };
  const own = { typeId: ids.x_ticket, id: ids.alpha_ticket, expectedVersion: 1 };
  for (const [procedure, input] of [
    [
      'portal.records.update',
      { typeId: ids.quote, id: ids.alpha_quote, expectedVersion: quote.version, values: {} },
    ],
    [
      'portal.records.remove',
      { typeId: ids.quote, id: ids.alpha_quote, expectedVersion: quote.version },
    ],
    [
      'portal.records.create',
      {
        typeId: ids.x_ticket,
        values: { [ids.x_title]: 'By a link', [ids.x_company]: ids.alpha },
      },
    ],
    ['portal.records.update', { ...own, values: { [ids.x_title]: 'By a link' } }],
    ['portal.records.remove', own],
    ['portal.profileSet', { name: 'By a link' }],
  ] as const) {
    const answer = await callByLink(page, procedure, input);
    expect({ procedure, status: answer.status }).toEqual({ procedure, status: 401 });
    expect(answer.text).toContain('UNAUTHENTICATED');
  }
  await page.reload();
  await expect(row(page, ids.alpha_line_1)).toContainText('Heat pump');
  await context.close();
});

test('a link that ends while its page is open takes the page with it', async ({
  page,
  context,
}) => {
  const seen = watch(page);
  const { id, url, token } = await newLink(ids.alpha_quote);
  await page.clock.install();
  await page.goto(url);
  await expect(row(page, ids.alpha_line_1)).toBeVisible();
  // Its end comes on the server and, three days on, on the clock of the page.
  psql(
    `update tenant.portal_links set expires_at = now() - interval '1 second'
      where id = ${literal(id)}`,
    { db: 'erp_e2e' },
  );
  await page.clock.fastForward(73 * 3_600_000);
  await expect(title(page, /^This link ended on \w+ \d+, \d{4}, /)).toBeVisible();
  await expect(page.getByText('Ask whoever sent it for a new one.')).toBeVisible();
  await expect(page.getByText('Heat pump')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await noRawKeys(page);
  await onlyInItsKey(page, context, seen, token, false);
});

test('a link that was cut short is no link, and leaves the address all the same', async ({
  page,
  context,
}) => {
  const seen = watch(page);
  const { url, token } = await newLink(ids.alpha_quote);
  const asked: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/rpc/')) asked.push(request.url());
  });
  const short = token.slice(0, 20);
  await page.goto(`${NORDIC}/l#${short}`);
  await expect(title(page, 'Open the link you were sent again')).toBeVisible();
  await expect(page).toHaveURL(`${NORDIC}/l`);
  await noRawKeys(page);
  expect(asked).toEqual([]);
  await onlyInItsKey(page, context, seen, short, false);
  // The whole of it, in the same tab.
  await page.evaluate((hash) => {
    location.hash = hash;
  }, token);
  await expect(row(page, ids.alpha_line_1)).toBeVisible();
  // A broken one after it takes nothing away.
  await page.evaluate((hash) => {
    location.hash = hash;
  }, `${short}%20`);
  await expect(page).toHaveURL(`${NORDIC}/l`);
  await expect(row(page, ids.alpha_line_1)).toBeVisible();
  await page.goto(url);
  await expect(row(page, ids.alpha_line_1)).toBeVisible();
  await onlyInItsKey(page, context, seen, token);
});

test('a signed-in customer sees the page of a link and stays signed in', async ({ browser }) => {
  const context = await portalSession(browser, 'anna');
  const page = await context.newPage();
  const seen = watch(page);
  const { url, token } = await newLink(ids.beta_quote);
  await page.goto(url);
  await expect(row(page, ids.beta_line_1)).toContainText('Roof panels');
  await expect(page.locator('[data-slot="user-menu"]')).toHaveCount(0);
  await onlyInItsKey(page, context, seen, token);
  // Her own pages in the same tab, where the link is still held.
  const asked: (string | undefined)[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/')) asked.push(request.headers()['x-portal-link']);
  });
  await page.goto(`${NORDIC}/`);
  await expect(title(page, 'Home')).toBeVisible();
  await expect(row(page, ids.alpha_quote)).toBeVisible();
  await expect(row(page, ids.beta_quote)).toHaveCount(0);
  expect(asked.length).toBeGreaterThan(2);
  expect(asked.filter((header) => header !== undefined)).toEqual([]);
  await context.close();
});

test('a link that ended does not open, and the page without a link says what to do', async ({
  page,
}) => {
  const { token } = expiredLink({ company: 'nordic', id: ids.alpha_quote });
  await page.goto(`${NORDIC}/l#${token}`);
  await expect(title(page, 'This link does not open')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText(
    'It may have ended, or the company has closed it for now. Ask whoever sent it for a new one, or try again later.',
  );
  await expect(page).toHaveURL(`${NORDIC}/l`);
  await noRawKeys(page);
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await expect(title(page, 'Open the link you were sent again')).toBeVisible();
  await noRawKeys(page);
});
