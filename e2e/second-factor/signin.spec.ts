// The sign-in form on a workspace that accepts more than the emailed code (acme): "Stay signed in",
// the refusals the real server gives, the invitation, and that a stranger learns nothing.
import { expect, type Page, type Request, test } from '@playwright/test';
import { totpCode } from '../admin/helpers';
import { browserFetch, call, unique } from '../helpers';
import { emailedCode, messagesTo, signInOnPage } from '../ui';
import {
  ACME,
  APP,
  enrolThroughApi,
  enter,
  GALLERY,
  GLOBEX,
  inside,
  invited,
  newMember,
  view,
} from './people';

const HOUR = 3_600_000;
const stay = (page: Page) => page.getByRole('checkbox', { name: 'Stay signed in' });

/** Signs in on the open page with the emailed code. */
async function signInHere(page: Page, email: string): Promise<void> {
  const before = messagesTo(email).length;
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code').fill(await emailedCode(email, before));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

/** How many hours the session of acme lasts when nothing is done. */
async function hoursLeft(page: Page): Promise<number> {
  const { body } = await browserFetch(page, ACME, '/api/auth/get-session');
  const { expiresAt } = (body as { session: { expiresAt: string } }).session;
  return (Date.parse(expiresAt) - Date.now()) / HOUR;
}

test('"Stay signed in" gives a session that lasts longer, and stays ticked on the device', async ({
  page,
}) => {
  const email = newMember('acme');
  await page.goto(`http://${ACME}/login`);
  await expect(stay(page)).not.toBeChecked();
  await signInHere(page, email);
  await inside(page, ACME);
  const short = await hoursLeft(page);
  expect(short).toBeGreaterThan(11);
  expect(short).toBeLessThanOrEqual(12);

  await page.context().clearCookies();
  await page.goto(`http://${ACME}/login`);
  await stay(page).click();
  await signInHere(page, email);
  await inside(page, ACME);
  expect(await hoursLeft(page)).toBeGreaterThan(29 * 24);

  await page.context().clearCookies();
  await page.goto(`http://${ACME}/login`);
  await expect(stay(page)).toBeChecked();
  const kept = await page.evaluate(() => localStorage.getItem('erp.signin'));
  expect(JSON.parse(kept ?? '')).toEqual({ remember: true, method: 'email-code' });
});

test('"Stay signed in" holds through the authenticator', async ({ page }) => {
  const email = newMember('acme');
  const { secret } = await enrolThroughApi(page, ACME, email);
  await page.goto(`http://${ACME}/login`);
  await stay(page).click();
  await signInHere(page, email);
  await expect(view(page, 'code')).toBeVisible();
  await enter(page, totpCode(secret));
  await inside(page, ACME);
  expect(await hoursLeft(page)).toBeGreaterThan(29 * 24);
});

test('each address offers what its own rules allow', async ({ page }) => {
  const secured = page.getByText('Sign-in is secured by app.localhost.');
  await page.goto(`http://${ACME}/login`);
  await expect(secured).toBeVisible();
  await expect(stay(page)).toBeVisible();
  // globex takes the emailed code alone and does not offer to stay.
  const answered = page.waitForResponse('**/api/signin/options');
  await page.goto(`http://${GLOBEX}/login`);
  expect(await (await answered).json()).toMatchObject({ methods: ['email-code'], remember: false });
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(secured).toHaveCount(0);
  await expect(stay(page)).toHaveCount(0);
  await page.goto(`http://${APP}/login`);
  await expect(secured).toBeVisible();
});

test("the workspace's network rule refuses, and the page says that it was the network", async ({
  page,
}) => {
  const email = 'member@gallery.test';
  await signInOnPage(page, GALLERY, email);
  await expect(page.getByRole('alert')).toContainText(
    'does not allow signing in from your network',
  );
  await expect(page).toHaveURL(`http://${GALLERY}/login`);
  // Back at the first step, the address still there.
  await expect(page.getByLabel('Email')).toHaveValue(email);
  expect((await call(page, GALLERY, 'me.get')).status).toBe(401);
});

test('an invitation is accepted through the form', async ({ page }) => {
  const { email, link } = await invited();
  expect(new URL(link).host).toBe(ACME);
  await page.goto(link);
  await expect(
    page.getByText('Sign in with the address the invitation was sent to.'),
  ).toBeVisible();
  await stay(page).click();
  await signInHere(page, email);
  await inside(page, ACME);
  const me = await call(page, ACME, 'me.get');
  expect(me.data.roles.map((role: { key: string }) => role.key)).toEqual(['viewer']);
  expect(await hoursLeft(page)).toBeGreaterThan(29 * 24);
});

test('a known and an unknown address get one text and one request each', async ({ page }) => {
  const seen: unknown[] = [];
  for (const email of [newMember('acme'), `${unique('nobody')}@e2e.test`]) {
    await page.goto(`http://${ACME}/login`);
    await expect(stay(page)).toBeVisible();
    const requests: string[] = [];
    const note = (request: Request) => {
      const { pathname } = new URL(request.url());
      if (pathname.startsWith('/api/auth/')) requests.push(`${request.method()} ${pathname}`);
    };
    page.on('request', note);
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', { name: 'Send code' }).click();
    await page.getByLabel('Code').fill('000000');
    const sentTo = (await page.locator('form').textContent())?.replace(email, '<address>');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    const refusal = await page.getByRole('alert').textContent();
    page.off('request', note);
    expect(requests).toEqual([
      'POST /api/auth/email-otp/send-verification-otp',
      'POST /api/auth/sign-in/email-otp',
    ]);
    seen.push({ sentTo, refusal });
  }
  expect(seen[0]).toMatchObject({ refusal: expect.stringContaining('not accepted') });
  expect(seen[1]).toEqual(seen[0]);
});
