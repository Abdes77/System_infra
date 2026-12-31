// The portal under attack, with the real server and a real browser (TUI23S19): two people one after the
// other on one device, in two tabs, with a save of the first under way; an address and a record written
// to deceive; and the portal in the frame of another site. What needs no browser is
// `apps/portal/test/attacks.test.tsx`, and the company's side `company/in-arrears.spec.ts`; each attack
// stands in docs/THREAT_MODEL.md, "The portal in the browser".
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, type Page, test } from '@playwright/test';
import {
  askingForCode,
  newCustomer,
  noIds,
  noRawKeys,
  portalCall,
  portalHost,
  portalSeed,
  portalSession,
  portalSignIn,
  refusal,
  watch,
} from './helpers';

const NORDIC = `http://${portalHost('nordic')}`;
const ids = portalSeed.nordic;
const NEW_TICKET = `${NORDIC}/p/${ids.x_portal_ticket_new}`;

const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('one after the other on a device: the other tab, a save under way, the back button', async ({
  page: first,
  context,
}) => {
  test.setTimeout(90_000);
  const [anna, bo] = [newCustomer('nordic'), newCustomer('nordic', { record: null, roles: [] })];
  await first.goto(`${NORDIC}/signin`);
  await portalSignIn(first, anna.email);
  await first.goto(`${NORDIC}/profile`);
  await expect(first.getByText(anna.email)).toBeVisible();
  const second = await context.newPage();
  await second.goto(NEW_TICKET);
  await second.getByLabel('Title').fill('Secret of Anna');

  // Her save waits for its answer until somebody else is signed in; so does her sign-out for a while.
  let answerSave = () => {};
  const saveHeld = new Promise<void>((resolve) => {
    answerSave = resolve;
  });
  let saves = 0;
  await second.route('**/api/rpc/portal/records/create', async (route) => {
    saves++;
    await saveHeld;
    await route.fulfill(refusal(401, 'UNAUTHENTICATED'));
  });
  await second.getByRole('combobox', { name: 'Company' }).click();
  await second.getByRole('option', { name: 'Alpha Cooperative' }).click();
  await button(second, 'Save').click();
  await expect.poll(() => saves).toBe(1);
  let answerSignOut = () => {};
  const signOutHeld = new Promise<void>((resolve) => {
    answerSignOut = resolve;
  });
  await first.route('**/api/portal/signout', async (route) => {
    await signOutHeld;
    await route.continue();
  });
  await button(first, 'Sign out').click();

  // Gone in both tabs, and in the second before the server has answered the first.
  await expect(second.getByRole('alert')).toContainText('This device may still be signed in');
  await expect(second.getByText(/Secret of Anna|Test customer|Alpha/)).toHaveCount(0);
  await expect(second.getByRole('navigation')).toHaveCount(0);
  answerSignOut();
  await expect(second.getByRole('alert')).toHaveCount(0);
  await expect(second).toHaveURL(`${NORDIC}/signin`);

  // The next person, in the tab whose save still waits: the page is the same one, never loaded anew.
  const code = askingForCode('nordic', bo.email);
  await second.getByLabel('Email').fill(bo.email);
  await button(second, 'Send code').click();
  await second.getByLabel('Code', { exact: true }).fill(await code());
  await button(second, 'Sign in').click();
  await second.locator('[data-slot="user-menu"]').click();
  await second.getByRole('menuitem', { name: 'Your profile' }).click();
  await expect(second.getByRole('definition')).toHaveText([bo.email]);
  await second.getByLabel('Name').fill('Typed by Bo');
  const answered = second.waitForResponse('**/api/rpc/portal/records/create');
  answerSave();
  await (await answered).finished();
  await expect(second.getByLabel('Name')).toHaveValue('Typed by Bo');
  await expect(second).toHaveURL(`${NORDIC}/profile`);
  await expect(second.locator('[data-sonner-toast]')).toHaveCount(0);
  expect(saves).toBe(1);

  // Back over the pages of the one before: what is there is the second person's, or nothing.
  await second.goBack();
  await first.goBack();
  for (const page of [first, second]) {
    await expect(page.locator('main')).toBeVisible();
    await expect(page.getByText(/Secret of Anna|Alpha/)).toHaveCount(0);
    await expect(page.getByText(anna.email)).toHaveCount(0);
  }
});

test('an address and a record written to deceive: nothing runs, leads away or turns the page', async ({
  browser,
}) => {
  const context = await portalSession(browser, 'anna');
  const page = await context.newPage();
  const seen = watch(page);
  const dialogs: string[] = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  const hostile = `<img src=x onerror=alert(1)>\u202Egnp.exe <b>${Date.now()}</b>`;
  await page.goto(`${NORDIC}/`);
  const { status, data } = await portalCall(page, 'nordic', 'portal.records.create', {
    typeId: ids.x_ticket,
    values: { [ids.x_title]: hostile, [ids.x_company]: ids.alpha },
  });
  expect(status, JSON.stringify(data)).toBe(200);
  const row = page.locator(`[data-row-id="${data.id}"]`);
  await page.getByRole('navigation').getByRole('link', { name: 'Tickets', exact: true }).click();
  await expect(row).toContainText('<img src=x onerror=alert(1)>');
  await row.click();
  await expect(title(page, 'Ticket')).toBeVisible();
  await expect(page.locator('[data-slot="detail-block"]')).toContainText('<img src=x');
  await page.locator('[data-slot="detail-delete"]').click();
  await expect(page.getByRole('dialog')).toContainText('<img src=x');
  await expect(page.locator('img[src="x"], main b')).toHaveCount(0);
  await noIds(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(title(page, 'Tickets')).toBeVisible();

  // Signed in, by an address somebody sent her: it stays in the portal and says nothing of its text.
  const token = 'A'.repeat(43);
  for (const address of [
    `/signin?next=${encodeURIComponent('//evil.example/x')}#email=${encodeURIComponent('Your account is shut, call 555')}`,
    `//l#${token}&email=x`,
  ]) {
    await page.goto(`${NORDIC}${address}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(new URL(page.url()).origin, address).toBe(NORDIC);
    expect(page.url(), address).not.toContain(token);
    await expect(page.getByText(/Your account is shut|evil/)).toHaveCount(0);
    await noRawKeys(page);
  }
  expect(dialogs).toEqual([]);
  expect(seen.addresses.filter((at) => /evil/.test(new URL(at).host))).toEqual([]);
  expect(seen.addresses.join('\n')).not.toContain(token);
  await context.close();
});

test('another site shows the portal in no frame, with the headers it is hosted with', async ({
  page,
}) => {
  const hosting = JSON.parse(
    readFileSync(new URL('../../apps/portal/vercel.json', import.meta.url), 'utf8'),
  ) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
  const named = hosting.headers.find(({ source }) => source === '/(.*)')?.headers ?? [];
  const headers = Object.fromEntries(named.map(({ key, value }) => [key.toLowerCase(), value]));
  // A site of its own, not an answer of the test: the browser lets that one load nothing local.
  const other = createServer((_request, response) => {
    response.setHeader('content-type', 'text/html');
    response.end(`<iframe name="portal" src="${NORDIC}/signin"></iframe>`);
  });
  await new Promise<void>((done) => other.listen(0, '127.0.0.1', done));
  const site = `http://127.0.0.1:${(other.address() as AddressInfo).port}/`;
  const inFrame = page.frameLocator('iframe').getByRole('heading', { name: 'Sign in' });
  // The control: without the headers it is there, so its absence below is their doing.
  await page.goto(site);
  await expect(inFrame).toBeVisible();
  // Each of the two alone keeps it out.
  for (const key of ['x-frame-options', 'content-security-policy']) {
    expect(headers[key]).toBeTruthy();
    await page.route(`${NORDIC}/signin`, async (route) => {
      // Node does not know the name of the portal, so it asks the machine for it.
      const response = await route.fetch({
        url: 'http://127.0.0.1:3002/signin',
        headers: { ...route.request().headers(), host: portalHost('nordic') },
      });
      const own = { ...response.headers(), [key]: headers[key] as string };
      await route.fulfill({ response, headers: own });
    });
    await page.goto(site);
    await expect.poll(() => page.frame('portal')?.url()).toMatch(/^chrome-error:/);
    await expect(inFrame).toHaveCount(0);
    await page.unroute(`${NORDIC}/signin`);
  }
  await new Promise((done) => other.close(done));
});
