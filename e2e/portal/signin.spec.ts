// Signing in to the portal on its page, the end of a session, and the profile (QU23.7 to QU23.12).
// Every test has a customer of its own, with whom nothing is shared: their first page is the greeting.
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import {
  askingForCode,
  type Customer,
  newCustomer as customerWith,
  type NewCustomer,
  noRawKeys,
  portalCall,
  portalHost,
} from './helpers';

const NORDIC = `http://${portalHost('nordic')}`;
/** The name `newCustomer` gives. */
const NAME = 'Test customer';
const HELLO = `Hello, ${NAME}`;

const newCustomer = (company: 'nordic', options: NewCustomer = {}): Customer =>
  customerWith(company, { roles: [], ...options });
/** To the profile, by the person's menu. */
const openProfile = async (page: Page) => {
  await page.locator('[data-slot="user-menu"]').click();
  await page.getByRole('menuitem', { name: 'Your profile' }).click();
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const code = (page: Page) => page.getByLabel('Code', { exact: true });
const atSignIn = (page: Page, search = '') => expect(page).toHaveURL(`${NORDIC}/signin${search}`);

/** Asks for a code on the page, whose address field is filled or empty; answers the code. */
async function askForCode(page: Page, email: string): Promise<string> {
  const arrived = askingForCode('nordic', email);
  await page.getByLabel('Email').fill(email);
  await button(page, 'Send code').click();
  await expect(code(page)).toBeFocused();
  return arrived();
}

async function signIn(page: Page, email: string): Promise<void> {
  await code(page).fill(await askForCode(page, email));
  await button(page, 'Sign in').click();
}

const sessionCookie = async (context: BrowserContext) =>
  (await context.cookies()).find((cookie) => cookie.name === 'erp_portal');

test('an invitation on a phone: its link, a code, the first page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { email } = newCustomer('nordic');
  await page.goto(`${NORDIC}/signin#email=${encodeURIComponent(email)}`);
  await expect(title(page, 'Sign in')).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveValue(email);
  await atSignIn(page);
  await noRawKeys(page);

  const arrived = askingForCode('nordic', email);
  await button(page, 'Send code').click();
  await expect(code(page)).toBeFocused();
  await expect(code(page)).toHaveAttribute('autocomplete', 'one-time-code');
  await expect(page.getByText(`If ${email} may sign in here, a code is on its way.`)).toBeVisible();
  await noRawKeys(page);

  // As wide as the field, and as high as a finger.
  const field = await code(page).boundingBox();
  for (const name of ['Sign in', 'Send a new code', 'Use another email']) {
    const box = await button(page, name).boundingBox();
    expect(box?.width, name).toBe(field?.width);
    expect(box?.height, name).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await code(page).fill(await arrived());
  await page.keyboard.press('Enter');
  await expect(title(page, HELLO)).toBeVisible();
  await expect(page).toHaveURL(`${NORDIC}/`);
  await noRawKeys(page);
});

test('a wrong code, then the right one; the session ends with the browser', async ({
  page,
  context,
}) => {
  const { email } = newCustomer('nordic');
  await page.goto(`${NORDIC}/signin`);
  const right = await askForCode(page, email);
  const wrong = right === '000000' ? '000001' : '000000';
  await code(page).fill(wrong);
  await button(page, 'Sign in').click();
  await expect(page.getByRole('alert')).toHaveText(
    'The code is wrong or could not be checked just now. Try it again, or ask for a new one.',
  );
  await expect(code(page)).toBeFocused();
  await expect(code(page)).toHaveValue(wrong);
  await code(page).fill(`${right.slice(0, 3)} ${right.slice(3)}`);
  await button(page, 'Sign in').click();
  await expect(title(page, HELLO)).toBeVisible();
  expect((await sessionCookie(context))?.expires).toBe(-1);
});

test('too many requests, at the address and at the code', async ({ page }) => {
  const { email } = newCustomer('nordic');
  const tooMany = {
    status: 429,
    contentType: 'application/json',
    body: JSON.stringify({ json: { defined: true, code: 'RATE_LIMITED', status: 429 }, meta: [] }),
  };
  await page.route('**/api/portal/signin/*', (route) => route.fulfill(tooMany));
  await page.goto(`${NORDIC}/signin`);
  await page.getByLabel('Email').fill(email);
  await button(page, 'Send code').click();
  const sentence = page.getByRole('alert');
  await expect(sentence).toHaveText('Too many tries. Wait a moment, then try again.');
  await expect(page.getByLabel('Email')).toBeFocused();

  // No code is asked for: the answer of the start is the test's own.
  await page.route('**/api/portal/signin/start', (route) =>
    route.fulfill({ json: { challengeId: crypto.randomUUID() } }),
  );
  await button(page, 'Send code').click();
  await expect(code(page)).toBeFocused();
  await expect(sentence).toHaveCount(0);
  await code(page).fill('123456');
  await button(page, 'Sign in').click();
  await expect(sentence).toHaveText('Too many tries. Wait a moment, then try again.');
  await expect(code(page)).toHaveValue('123456');
});

test('the profile is asked for before the sign-in; "Stay signed in", and a new name that stays', async ({
  page,
  context,
}) => {
  const { email } = newCustomer('nordic');
  await page.goto(`${NORDIC}/profile`);
  await atSignIn(page, '?next=%2Fprofile');
  const right = await askForCode(page, email);
  await page.getByLabel('Stay signed in').check();
  await code(page).fill(right);
  await button(page, 'Sign in').click();
  await expect(page).toHaveURL(`${NORDIC}/profile`);
  await expect(title(page, 'Your profile')).toBeVisible();
  expect((await sessionCookie(context))?.expires).toBeGreaterThan(Date.now() / 1000 + 24 * 3600);

  await expect(page.getByRole('definition').first()).toHaveText(email);
  await page.getByLabel('Name').fill('Nora New');
  await button(page, 'Save').click();
  await expect(page.getByText('Your name is saved.')).toBeVisible();
  await noRawKeys(page);
  await page.reload();
  await expect(page.getByLabel('Name')).toHaveValue('Nora New');
});

test('a sign-out, and the back button shows no name', async ({ page }) => {
  const { email } = newCustomer('nordic');
  await page.goto(`${NORDIC}/signin`);
  await signIn(page, email);
  await expect(title(page, HELLO)).toBeVisible();
  await openProfile(page);
  await expect(page.getByLabel('Name')).toHaveValue(NAME);
  await button(page, 'Sign out').click();
  await expect(page.getByLabel('Email')).toBeVisible();
  await atSignIn(page);
  expect((await portalCall(page, 'nordic', 'portal.me')).status).toBe(401);

  await page.goBack();
  await atSignIn(page);
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByText(NAME)).toHaveCount(0);
  await expect(page.getByText(email)).toHaveCount(0);
});

test('a sign-out that is cut off: no way into the pages of the first, and the next gets their own', async ({
  page,
}) => {
  const first = newCustomer('nordic');
  const second = newCustomer('nordic', { record: null });
  await page.goto(`${NORDIC}/signin`);
  await signIn(page, first.email);
  await openProfile(page);
  await expect(page.getByLabel('Name')).toHaveValue(NAME);

  await page.route('**/api/portal/signout', (route) => route.abort());
  let asked = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/api/rpc/portal/me')) asked++;
  });
  await button(page, 'Sign out').click();
  const nobody = async () => {
    await expect(page.getByRole('alert')).toContainText('This device may still be signed in');
    await atSignIn(page, '?left=1');
    await expect(page.getByText(NAME)).toHaveCount(0);
    await expect(page.getByText(first.email)).toHaveCount(0);
  };
  await nobody();
  await noRawKeys(page);
  await page.goBack();
  await nobody();
  await page.reload();
  await nobody();
  expect(asked).toBe(0);

  await signIn(page, second.email);
  await expect(title(page, HELLO)).toBeVisible();
  await openProfile(page);
  await expect(page.getByRole('definition')).toHaveText([second.email]);
  await expect(page.getByText(first.email)).toHaveCount(0);
});
