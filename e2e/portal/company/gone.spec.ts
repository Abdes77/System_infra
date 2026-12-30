// What is taken away while somebody looks at it (QU23.5, QU23.18, QU23.22): a role, the whole portal, and
// the page behind a link while the portal is off. In `globex`, whose portal is off before this file and
// after it. The page's clock is moved past its polls; the server keeps a company's state and the switch
// of its portal for up to 30 s, and those are waited for (`serverSays`).
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { literal, psql } from '../../../tools/db/lib.mjs';
import { type ApiSession, api, apiSignIn, tenantHost } from '../../helpers';
import {
  type Customer,
  newCustomer,
  noRawKeys,
  passTime,
  portalHost,
  portalSeed,
  portalSignIn,
} from '../helpers';

const HOST = portalHost('globex');
const GLOBEX = `http://${HOST}`;
const ids = portalSeed.globex;
const POLL = 31_000;

const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const row = (page: Page, id: string) => page.locator(`[data-row-id="${id}"]`);

let office: ApiSession;
/** What this file made, taken away at its end. */
const made: { people: string[]; links: string[] } = { people: [], links: [] };

function customerOfOurs(): Customer {
  const customer = newCustomer('globex');
  made.people.push(customer.id);
  return customer;
}

/** Switches the portal as a member does. */
async function portalIs(on: boolean): Promise<void> {
  const { data } = await office.call('portalSettings.get');
  if (data.settings.enabled === on) return;
  const set = await office.call('portalSettings.set', {
    ...data.settings,
    enabled: on,
    version: data.version,
  });
  expect(set.status, JSON.stringify(set.data)).toBe(200);
}

/** The company has not paid for so long that everything is shut, or it has. */
function shut(on: boolean): void {
  const since = on ? `now() - interval '90 days'` : 'null::timestamptz';
  psql(
    `insert into platform.tenant_billing (tenant_id, past_due_since)
     select distinct tenant_id, ${since} from platform.tenant_domains
      where hostname like ${literal('globex.%')}
     on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
    { db: 'erp_e2e' },
  );
}

/** Waits until the portal's API answers its bootstrap like this; it hears of a change within 30 s. */
async function serverSays(answer: 'open' | 'locked' | 'none'): Promise<void> {
  await expect
    .poll(
      async () => {
        const got = await api(HOST, '/api/portal/bootstrap');
        if (got.status !== 200) return got.status === 404 ? 'none' : got.status;
        return ((await got.json()) as { locked: boolean }).locked ? 'locked' : 'open';
      },
      { timeout: 45_000, intervals: [250] },
    )
    .toBe(answer);
}

test.describe.configure({ timeout: 120_000 });

test.beforeAll(async () => {
  office = await apiSignIn('admin@globex.test', tenantHost('globex'));
});
test.beforeEach(async () => {
  await portalIs(true);
  await serverSays('open');
});
test.afterAll(async () => {
  test.setTimeout(60_000);
  shut(false);
  for (const id of made.links) await office.call('portalLinks.revoke', { id });
  for (const id of made.people) {
    expect((await office.call('portalUsers.remove', { id })).status).toBe(200);
  }
  await portalIs(false);
  await serverSays('none');
});

/** A page signed in as `customer`, on the first page of the company. */
async function openFor(context: BrowserContext, customer: Customer): Promise<Page> {
  const page = await context.newPage();
  await page.clock.install();
  await page.goto(`${GLOBEX}/signin`);
  await portalSignIn(page, customer.email);
  await page.goto(`${GLOBEX}/`);
  await expect(title(page, 'Home')).toBeVisible();
  await expect(row(page, ids.gamma_quote)).toBeVisible();
  return page;
}

/** Nothing of the company or the person is left on the page. */
async function nothingIsLeft(page: Page, customer: Customer): Promise<void> {
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page.locator('[data-slot="user-menu"], [data-row-id]')).toHaveCount(0);
  await expect(page.getByText(/Gamma|Test customer/)).toHaveCount(0);
  await expect(page.getByText(customer.email)).toHaveCount(0);
  await noRawKeys(page);
}

test('a role that is taken away is gone from the screen within a poll', async ({ context }) => {
  const customer = customerOfOurs();
  const page = await openFor(context, customer);
  await page.getByRole('navigation').getByRole('link', { name: 'Tickets', exact: true }).click();
  await row(page, ids.gamma_ticket).click();
  await expect(page.locator(`[data-slot="detail-block"]`)).toContainText('Gamma asks for a manual');

  const { data } = await office.call('portalUsers.list', { search: customer.email });
  const { id, version } = data.users[0];
  const taken = await office.call('portalUsers.update', { id, version, roleIds: [] });
  expect(taken.status, JSON.stringify(taken.data)).toBe(200);
  await passTime(page, POLL);
  await expect(page.getByText('Nothing has been shared with you yet.')).toBeVisible();
  await expect(page).toHaveURL(`${GLOBEX}/`);
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page.getByText(/Gamma/)).toHaveCount(0);
  await noRawKeys(page);

  // Given back, it is there again within a poll, and they land on the page of the role.
  const back = await office.call('portalUsers.update', {
    id,
    version: taken.data.version,
    roleIds: [ids.x_customer],
  });
  expect(back.status, JSON.stringify(back.data)).toBe(200);
  await passTime(page, POLL);
  await expect(title(page, 'Home')).toBeVisible();
  await expect(row(page, ids.gamma_quote)).toBeVisible();
});

test('a link while the portal is off, and on again in the same tab', async ({ page }) => {
  const { status, data } = await office.call('portalLinks.create', {
    typeId: ids.quote,
    recordId: ids.gamma_quote,
    roleId: ids.x_quote_link,
    pageId: ids.x_portal_quote,
    expiresAt: new Date(Date.now() + 24 * 3_600_000).toISOString(),
  });
  expect(status, JSON.stringify(data)).toBe(200);
  made.links.push(data.link.id);
  await page.clock.install();
  await page.goto(data.url);
  await expect(row(page, ids.gamma_line_1)).toContainText('Studio light');

  await portalIs(false);
  await passTime(page, 61_000);
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
  );
  await expect(title(page, 'This link does not open')).toBeVisible();
  await expect(
    page.getByText(
      'It may have ended, or the company has closed it for now. Ask whoever sent it for a new one, or try again later.',
    ),
  ).toBeVisible();
  await expect(page.getByText('Studio light')).toHaveCount(0);
  await noRawKeys(page);
  const again = page.getByRole('button', { name: 'Try again' });
  await again.click();
  await expect(again).toBeVisible();
  await expect(title(page, 'This link does not open')).toBeVisible();

  await portalIs(true);
  await serverSays('open');
  await again.click();
  await expect(row(page, ids.gamma_line_1)).toContainText('Studio light');
  await expect(page).toHaveURL(`${GLOBEX}/l`);
});

test('the portal is shut, then switched off, while pages of it are open', async ({ browser }) => {
  const [first, second] = [customerOfOurs(), customerOfOurs()];
  const contexts = [await browser.newContext(), await browser.newContext()] as const;
  const shutPage = await openFor(contexts[0], first);
  const offPage = await openFor(contexts[1], second);
  // Their clocks stand still, so that each asks when the test says so.
  for (const page of [shutPage, offPage]) {
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));
  }
  /** One poll passes on the page; then its clock goes on, for what the answer sets off. */
  const poll = async (page: Page) => {
    await passTime(page, POLL);
    await page.clock.resume();
  };

  shut(true);
  await serverSays('locked');
  await poll(shutPage);
  await expect(title(shutPage, 'The portal is not available at the moment')).toBeVisible();
  await expect(
    shutPage.getByText('The portal of Globex is closed for now. Try again later'),
  ).toBeVisible();
  await nothingIsLeft(shutPage, first);

  // Paid, and switched off at once: one wait for both. The page asks once the API knows of the switch;
  // one that asks before finds its session ended, and stands at the sign-in page.
  shut(false);
  await portalIs(false);
  await serverSays('none');
  await poll(offPage);
  await expect(title(offPage, 'There is no portal at this address')).toBeVisible();
  await expect(offPage).toHaveTitle('There is no portal at this address');
  await nothingIsLeft(offPage, second);
  for (const context of contexts) await context.close();
});
