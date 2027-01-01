// Google and Microsoft from acme's sign-in page and back into it, against the stand-in for both
// (tools/idp-mock): who arrives and where, how each refusal comes back in the address and what the
// page says, and that nobody enters with the session of the person before.
import { expect, type Page, test } from '@playwright/test';
import { call, unique } from '../helpers';
import { signInOnPage } from '../ui';
import {
  ACME,
  APP,
  atProvider,
  enrolThroughApi,
  hoursLeft,
  IDP,
  newMember,
  type Provider,
  signInHere,
  unconfirm,
} from './people';

const WANTED = '/p/anything?view=1';
const SHARED = '0190f200-0000-7000-8000-00000000abcd';
const NAMES: Record<Provider, string> = { google: 'Google', microsoft: 'Microsoft' };
/** The platform's sign-in page after a refusal, or after somebody went back. */
const PAGE = `http://${APP}/login?next=${encodeURIComponent(WANTED)}&workspace=acme.ws.localhost&again=1`;

const emailOf = async (page: Page) => (await call(page, ACME, 'me.get')).data.user.email;
const alert = (page: Page) => page.getByRole('alert');

/** Asks acme for a page and leaves for the provider from its sign-in page. */
async function leaveFrom(page: Page, provider: Provider): Promise<void> {
  await page.goto(`http://${ACME}${WANTED}`);
  await page.getByRole('link', { name: `Sign in with ${NAMES[provider]}` }).click();
}

/**
 * As `leaveFrom`, until the provider has led back to the platform. The way has three whole pages on
 * it (the platform's sign-in page twice, then the page that was wanted), so its first half is waited
 * for by itself, and what a test then expects is the second half alone.
 */
async function goThrough(page: Page, provider: Provider, leave = leaveFrom): Promise<void> {
  const back = page.waitForResponse((res) =>
    new URL(res.url()).pathname.startsWith('/api/auth/callback/'),
  );
  await leave(page, provider);
  await back;
}

/** Somebody signs in on the platform address and leaves that session there. */
async function leaveSession(page: Page): Promise<string> {
  const email = newMember('acme');
  await signInOnPage(page, APP, email);
  await expect(page.locator('[data-slot="picker-owner"]')).toHaveText(email);
  return email;
}

for (const provider of ['google', 'microsoft'] as const) {
  test(`${NAMES[provider]}: from acme and back to the wanted page`, async ({ page }) => {
    const email = newMember('acme');
    await atProvider(page, provider, email);
    await goThrough(page, provider);
    await expect(page).toHaveURL(`http://${ACME}${WANTED}`);
    expect(await emailOf(page)).toBe(email);
  });
}

test('a person new to the app has an account now, and acme is explained in the picker', async ({
  page,
}) => {
  await atProvider(page, 'google', `${unique('new')}@e2e.test`);
  await goThrough(page, 'google');
  await expect(page).toHaveURL(`http://${APP}/`);
  await expect(alert(page)).toContainText('has no access for this account');
});

/** Provider, address, what the provider says of it; the code of the refusal and its sentence. */
type Refused = [Provider, string, Parameters<typeof atProvider>[3], string, string];

/** Each is refused with its code and sentence; then another method leads to the page acme was asked for. */
async function refusedThenIn(page: Page, cases: Refused[]): Promise<void> {
  /** The code as the server puts it into the address, which the page takes out again. */
  let code: string | null = null;
  page.on('response', (response) => {
    if (!response.url().includes('/api/auth/callback/')) return;
    const to = new URL(response.headers().location ?? '', response.url());
    expect(`${to.origin}${to.pathname}`).toBe(`http://${APP}/login`);
    code = to.searchParams.get('error');
  });
  for (const [provider, email, more, name, sentence] of cases) {
    code = null;
    await atProvider(page, provider, email, more);
    await goThrough(page, provider);
    await expect(alert(page)).toContainText(sentence);
    await expect(page).toHaveURL(PAGE);
    expect(code).toBe(name);
  }
  const email = newMember('acme');
  await signInHere(page, email);
  await expect(page).toHaveURL(`http://${ACME}${WANTED}`);
  expect(await emailOf(page)).toBe(email);
}

test('refused for the address or the second step: code, sentence, and the way on is kept', async ({
  page,
}) => {
  const locked = newMember('acme');
  await enrolThroughApi(page, ACME, locked);
  await refusedThenIn(page, [
    [
      'google',
      `${unique('unverified')}@e2e.test`,
      { emailVerified: false },
      'provider_email_not_verified',
      'Google has not confirmed your email address.',
    ],
    ['microsoft', locked, {}, 'second_factor_required', 'your account asks for a second step'],
  ]);
});

// The second half of the test above, which took 28.4 s of its 30 s on a slow machine.
test('refused for the account or a false answer: code, sentence, and the way on is kept', async ({
  page,
}) => {
  const unsure = newMember('acme');
  unconfirm(unsure);
  await refusedThenIn(page, [
    [
      'google',
      unsure,
      {},
      'account_not_linked',
      'This Google account cannot be used here. Sign in another way.',
    ],
    [
      'google',
      newMember('acme'),
      { fault: 'signature' },
      'unable_to_get_user_info',
      'Signing in with Google did not work.',
    ],
  ]);
});

test('a refusal is read although somebody is signed in on the platform', async ({ page }) => {
  await leaveSession(page);
  await atProvider(page, 'google', `${unique('unverified')}@e2e.test`, { emailVerified: false });
  await goThrough(page, 'google');
  await expect(page).toHaveURL(PAGE);
  await expect(alert(page)).toContainText('Google has not confirmed your email address.');
  // It stays: nothing leads on to the picker or into the workspace.
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveURL(PAGE);
  await expect(alert(page)).toContainText('Google has not confirmed your email address.');
  expect((await call(page, ACME, 'me.get')).status).toBe(401);
});

test('what was shared and the choice to stay arrive', async ({ page }) => {
  const email = newMember('acme');
  await atProvider(page, 'google', email);
  await page.goto(`http://${ACME}/login?shared=${SHARED}`);
  await page.getByRole('checkbox', { name: 'Stay signed in' }).click();
  await goThrough(page, 'google', () =>
    page.getByRole('link', { name: 'Sign in with Google' }).click(),
  );
  await expect(page).toHaveURL(`http://${ACME}/shared/${SHARED}`);
  expect(await emailOf(page)).toBe(email);
  expect(await hoursLeft(page)).toBeGreaterThan(29 * 24);
});

test("the first person's session is left on the platform: the second one enters", async ({
  page,
}) => {
  await leaveSession(page);
  const second = newMember('acme');
  await atProvider(page, 'google', second);
  await goThrough(page, 'google');
  await expect(page).toHaveURL(`http://${ACME}${WANTED}`);
  expect(await emailOf(page)).toBe(second);
});

test('who gives up at Google and goes back is asked, and does not enter', async ({ page }) => {
  const first = await leaveSession(page);
  // The provider's page stays open.
  await page.route(`${IDP}/google/authorize**`, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Choose an account</h1>' }),
  );
  await page.goto(PAGE);
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await expect(page.getByRole('heading', { name: 'Choose an account' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('button', { name: `Continue as ${first}` })).toBeVisible();
  await expect(page).toHaveURL(PAGE);
  expect((await call(page, ACME, 'me.get')).status).toBe(401);

  // The same from acme's page, where Google starts by itself.
  await leaveFrom(page, 'google');
  await expect(page.getByRole('heading', { name: 'Choose an account' })).toBeVisible();
  await page.goto(PAGE.replace('&again=1', ''));
  await expect(page.getByRole('button', { name: `Continue as ${first}` })).toBeVisible();
  expect((await call(page, ACME, 'me.get')).status).toBe(401);
});
