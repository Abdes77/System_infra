// The first page of a portal, and that the helpers of the suite see what they are there to see and
// do what they say.
import { type BrowserContext, expect, test } from '@playwright/test';
import { literal, psql } from '../../tools/db/lib.mjs';
import { NORDIC_COLORS } from '../../tools/seed/portal.mjs';
import { browserFetch } from '../helpers';
import {
  codesAsked,
  expiredLink,
  newCustomer,
  noRawKeys,
  PORTAL_PEOPLE,
  passTime,
  portalCall,
  portalHost,
  portalSeed,
  portalSession,
  portalSignIn,
  watch,
} from './helpers';

const NOBODY = portalHost('nobody');
const NORDIC = portalHost('nordic');
const ANNA = PORTAL_PEOPLE.anna.email;

test('the portal of a company shows its name and its colours', async ({ page }) => {
  await page.goto(`http://${NORDIC}/`);
  await expect(page.locator('[data-slot="portal-head"]')).toHaveText('Nordic');
  await expect(page).toHaveTitle('Nordic');
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.style.getPropertyValue('--primary').trim()),
    )
    .toBe(NORDIC_COLORS.primary);
  await noRawKeys(page);
  const answer = await browserFetch(page, NORDIC, '/api/portal/bootstrap');
  expect(answer).toMatchObject({
    status: 200,
    body: { name: 'Nordic', colors: NORDIC_COLORS },
  });
});

/** Anna's session as the two tests below find it, and the cookie of the first. */
let annaCookie: string | undefined;
async function anna(context: BrowserContext) {
  const page = await context.newPage();
  const me = await portalCall(page, 'nordic', 'portal.me');
  expect(me.status).toBe(200);
  expect(JSON.stringify(me.data)).toContain(ANNA);
  const [cookie] = (await context.cookies()).filter((c) => c.name === 'erp_portal');
  return { page, cookie: cookie?.value };
}

test('a session of Anna answers who she is', async ({ browser }) => {
  const context = await portalSession(browser, 'anna');
  annaCookie = (await anna(context)).cookie;
  expect(annaCookie).toBeTruthy();
  await context.close();
});

test('the next test uses the same session, and no second code', async ({ browser }) => {
  const before = codesAsked('nordic', ANNA);
  const context = await portalSession(browser, 'anna');
  const { page, cookie } = await anna(context);
  // The same cookie: nothing was signed in again (a worker that restarted reads it from `.tmp/`).
  if (annaCookie !== undefined) expect(cookie).toBe(annaCookie);
  expect(codesAsked('nordic', ANNA)).toBe(before);

  // The worker of the stack writes the calculated total of the quote, some seconds after its
  // start; Anna reads it.
  const { quote, alpha_quote, x_ticket, alpha_ticket, x_internal_note } = portalSeed.nordic;
  await expect
    .poll(
      async () => {
        const found = await portalCall(page, 'nordic', 'portal.records.get', {
          typeId: quote,
          id: alpha_quote,
        });
        return JSON.stringify(found.data);
      },
      { timeout: 30_000 },
    )
    .toContain('990000');
  const ticket = await portalCall(page, 'nordic', 'portal.records.get', {
    typeId: x_ticket,
    id: alpha_ticket,
  });
  expect(ticket.status).toBe(200);
  expect(JSON.stringify(ticket.data)).not.toContain(x_internal_note);
  await context.close();
});

test('a customer of a test is signed in twice and not a third time', async ({ page }) => {
  const customer = newCustomer('nordic');
  await page.goto(`http://${NORDIC}/signin`);
  await portalSignIn(page, customer.email);
  const me = await portalCall(page, 'nordic', 'portal.me');
  expect(JSON.stringify(me.data)).toContain(customer.email);
  await portalSignIn(page, customer.email);
  await expect(portalSignIn(page, customer.email)).rejects.toThrow('third code');
  expect(codesAsked('nordic', customer.email)).toBe(2);
});

test('a link that ended does not open, and only its end keeps it closed', async ({ page }) => {
  const { quote, alpha_quote, beta_quote } = portalSeed.nordic;
  const { id, token } = expiredLink({ company: 'nordic', id: alpha_quote });
  await page.goto(`http://${NORDIC}/api/health`);
  const ask = (procedure: string, input: unknown) =>
    page.evaluate(
      async ({ path, token, input }) => {
        const answer = await fetch(path, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-portal-link': token },
          body: JSON.stringify({ json: input }),
        });
        return { status: answer.status, text: await answer.text() };
      },
      { path: `/api/rpc/${procedure.split('.').join('/')}`, token, input },
    );
  expect((await ask('portal.linkOpen', {})).status).toBe(404);
  // The same row with an end to come opens, so the refusal above is not one of a link of nobody;
  // its role reads the one quote.
  psql(
    `update tenant.portal_links set expires_at = now() + interval '1 hour' where id = ${literal(id)}`,
    { db: 'erp_e2e' },
  );
  expect((await ask('portal.linkOpen', {})).status).toBe(200);
  const read = await ask('portal.records.get', { typeId: quote, id: alpha_quote });
  expect(read.status).toBe(200);
  expect(read.text).toContain(alpha_quote);
  const other = await ask('portal.records.get', { typeId: quote, id: beta_quote });
  expect(other.text).not.toContain('values');
});

test('time passes on the clock of the page', async ({ page }) => {
  await page.clock.install();
  await page.goto(`http://${NOBODY}/`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(() => {
    const polled = { count: 0 };
    Object.assign(window, { polled });
    setInterval(() => polled.count++, 30_000);
  });
  await passTime(page, 61_000);
  expect(
    await page.evaluate(() => (window as unknown as { polled: { count: number } }).polled.count),
  ).toBe(2);
});

test('the address of no company says that there is no portal', async ({ page }) => {
  const seen = watch(page);
  await page.goto(`http://${NOBODY}/`);
  await expect(page.getByRole('alert')).toContainText(
    'Check the address, or ask the company that gave it to you.',
  );
  await expect(
    page.getByRole('heading', { level: 1, name: 'There is no portal at this address' }),
  ).toBeVisible();
  await expect(page).toHaveTitle('There is no portal at this address');
  await noRawKeys(page);

  const answer = await browserFetch(page, NOBODY, '/api/portal/bootstrap');
  expect(answer).toMatchObject({ status: 404, body: { json: { code: 'NOT_FOUND' } } });

  // The page asked for the same thing itself, and said where it asked from.
  expect(seen.addresses).toContain(`http://${NOBODY}/`);
  expect(seen.addresses).toContain(`http://${NOBODY}/api/portal/bootstrap`);
  expect(seen.referers).toContain(`http://${NOBODY}/`);
});

test('the helpers find a key in place of a text, a second tab and what the console says', async ({
  page,
  context,
}) => {
  const seen = watch(page);
  await page.goto(`http://${NOBODY}/`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await noRawKeys(page);

  for (const key of ['unavailable.none.title', 'portal:unavailable.none.title', 'slow']) {
    for (const attribute of [null, 'aria-label']) {
      const added = await page.evaluateHandle(
        ([key, attribute]) => {
          const span = document.createElement('span');
          if (attribute) span.setAttribute(attribute, key);
          else span.textContent = key;
          document.body.append(span);
          return span;
        },
        [key, attribute] as const,
      );
      await expect(noRawKeys(page), `${key} as ${attribute ?? 'a text'}`).rejects.toThrow(key);
      await added.evaluate((span) => span.remove());
    }
  }
  await noRawKeys(page);

  const tab = await context.newPage();
  await tab.goto(`http://${NOBODY}/signin`);
  await expect.poll(() => seen.addresses).toContain(`http://${NOBODY}/signin`);
  await tab.evaluate(() => {
    console.info('said by the second tab');
    setTimeout(() => {
      throw new Error('thrown by the second tab');
    });
    void Promise.reject('refused without an error');
  });
  await expect.poll(() => seen.lines.join('\n')).toContain('said by the second tab');
  await expect.poll(() => seen.lines.join('\n')).toContain('thrown by the second tab');
  await expect.poll(() => seen.lines.join('\n')).toContain('refused without an error');
});
