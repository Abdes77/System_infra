// `/account` on the platform address, against the real server: an authenticator set up and removed,
// new backup codes, a passkey added, used and removed, the way into a workspace that takes passkeys
// only, a sign-in that is too old, and another person in the same browser. The authenticator of the
// passkeys is Chromium's virtual one.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { totpCode } from '../admin/helpers';
import { browserFetch } from '../helpers';
import { emailedCode, messagesTo, signInOnPage } from '../ui';
import {
  ACME,
  APP,
  ageSignIns,
  authenticator,
  codesOf,
  type Enrolled,
  enrolThroughApi,
  enter,
  field,
  keyOf,
  newMember,
  PATH,
  problem,
  setPassword,
  signInHere,
  view,
} from './people';

const ACCOUNT = `http://${APP}/account`;
const PASSWORD = 'correct horse battery staple';

const section = (page: Page, name: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) });
const authApp = (page: Page) => section(page, 'Authenticator app');
const passkeys = (page: Page) => section(page, 'Passkeys');
const question = (page: Page) => page.getByRole('dialog');
const signInWindow = (page: Page) => page.getByRole('dialog', { name: 'Sign in again' });
const nameField = (page: Page) => page.getByLabel('Name of the passkey');

async function account(page: Page, email: string): Promise<void> {
  await page.goto(ACCOUNT);
  await expect(page.getByText(`Signed in as ${email}.`)).toBeVisible();
}

/** Signs in on the platform as a person with an authenticator, with a backup code of theirs. */
async function signInWithBackup(page: Page, email: string, code: string): Promise<void> {
  await page.context().clearCookies();
  await signInOnPage(page, APP, email);
  await expect(view(page, 'code')).toBeVisible();
  await page.getByRole('button', { name: 'Use a backup code' }).click();
  await enter(page, code);
}

async function addHere(page: Page, name: string): Promise<void> {
  await passkeys(page).getByRole('button', { name: 'Add a passkey' }).click();
  await nameField(page).fill(name);
  await page.getByRole('button', { name: 'Create passkey' }).click();
}

test('an authenticator set up of one’s own free will, from the page and back to it', async ({
  page,
}) => {
  const email = newMember('acme');
  await signInOnPage(page, APP, email);
  await expect(page).toHaveURL(`http://${APP}/`);
  await page.getByRole('link', { name: 'Account security' }).click();
  await expect(page).toHaveURL(ACCOUNT);
  await expect(authApp(page)).toContainText('No authenticator app is set up.');

  await authApp(page).getByRole('button', { name: 'Set up' }).click();
  await expect(page).toHaveURL(`http://${APP}${PATH}?setup=1&next=/account`);
  await expect(view(page, 'intro')).toContainText(email);
  await page.getByRole('button', { name: 'Set up' }).click();
  await enter(page, totpCode(await keyOf(page)));
  await expect(view(page, 'codes')).toBeVisible();
  expect(await codesOf(page)).toHaveLength(10);
  await page.getByRole('checkbox', { name: 'I have saved these codes' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(ACCOUNT);
  await expect(authApp(page)).toContainText('Signing in asks for a code');
});

for (const withPassword of [true, false]) {
  test(`new codes and removal, for a person ${withPassword ? 'with' : 'without'} a password`, async ({
    page,
  }) => {
    const email = newMember('acme');
    const { codes }: Enrolled = await enrolThroughApi(page, ACME, email);
    if (withPassword) await setPassword(page, email, PASSWORD);
    await signInWithBackup(page, email, codes[0] as string);
    await expect(page).toHaveURL(`http://${APP}/`);
    await account(page, email);

    await authApp(page).getByRole('button', { name: 'New backup codes' }).click();
    if (withPassword) {
      await question(page).getByLabel('Password').fill('not the password at all');
      await question(page).getByRole('button', { name: 'New backup codes' }).click();
      await expect(question(page).getByRole('alert')).toHaveText('That password was not accepted.');
      await question(page).getByLabel('Password').fill(PASSWORD);
    } else {
      await expect(question(page).getByLabel('Password')).toHaveCount(0);
    }
    await question(page).getByRole('button', { name: 'New backup codes' }).click();
    const list = page.getByRole('list', { name: 'Backup codes' });
    await expect(list.locator('li')).toHaveCount(10);
    const fresh = await list.locator('li').allTextContents();
    expect(fresh).not.toContain(codes[1]);
    await page.getByRole('checkbox', { name: 'I have saved these codes' }).click();
    await question(page).getByRole('button', { name: 'Close' }).click();
    await expect(question(page)).toHaveCount(0);

    // An old code no longer works; a new one does.
    await signInWithBackup(page, email, codes[1] as string);
    await expect(problem(page)).toContainText('That backup code was not accepted.');
    await enter(page, fresh[0] as string);
    await expect(page).toHaveURL(`http://${APP}/`);

    await account(page, email);
    await authApp(page).getByRole('button', { name: 'Remove' }).click();
    await expect(question(page)).toContainText('your next sign-in there asks you to set it up');
    if (withPassword) await question(page).getByLabel('Password').fill(PASSWORD);
    await question(page).getByRole('button', { name: 'Remove' }).click();
    await expect(question(page)).toHaveCount(0);
    await expect(authApp(page)).toContainText('No authenticator app is set up.');

    await page.context().clearCookies();
    await signInOnPage(page, APP, email);
    await expect(page).toHaveURL(`http://${APP}/`);
  });
}

test('a passkey is added, signs in, and is removed', async ({ page }) => {
  const email = newMember('acme');
  await authenticator(page);
  await signInOnPage(page, APP, email);
  await expect(page).toHaveURL(`http://${APP}/`);
  await account(page, email);
  await expect(passkeys(page)).toContainText('You have no passkey yet.');
  await addHere(page, 'My laptop');
  await expect(passkeys(page).getByRole('listitem')).toContainText('My laptop');
  await expect(passkeys(page).getByRole('listitem')).toContainText('on this device only');

  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await expect(page).toHaveURL(`http://${APP}/login`);
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
  await expect(page).toHaveURL(`http://${APP}/`);

  await account(page, email);
  await page.getByRole('button', { name: 'Remove the passkey My laptop' }).click();
  await question(page).getByRole('button', { name: 'Remove' }).click();
  await expect(passkeys(page)).toContainText('You have no passkey yet.');
  await page.context().clearCookies();
  await page.goto(`http://${APP}/login`);
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
  await expect(page.getByRole('alert')).toContainText('That passkey was not accepted.');
});

test('an invited person adds a passkey and enters a workspace that takes nothing else', async ({
  page,
}) => {
  const email = `invited-${randomUUID().slice(0, 8)}@e2e.test`;
  const name = `keys${randomUUID().slice(0, 8)}`;
  const made = execFileSync(
    'pnpm',
    ['exec', 'tsx', 'e2e/second-factor/passkeys-workspace.mjs', name, email],
    { encoding: 'utf8' },
  );
  const { host: hostname, invitation } = JSON.parse(made.trim().split('\n').at(-1) as string) as {
    host: string;
    invitation: string;
  };
  const host = `${hostname}:3000`;
  await authenticator(page);
  const next = `/accept-invitation?id=${invitation}`;
  await page.goto(`http://${APP}/login?workspace=${hostname}&next=${encodeURIComponent(next)}`);
  await signInHere(page, email);
  // Refused: the emailed code is not enough there.
  await expect(page.getByRole('alert')).toContainText('accepts:');
  await page.getByRole('button', { name: 'Add a passkey' }).click();
  await expect(page).toHaveURL(new RegExp(`^${ACCOUNT}\\?.*workspace=${hostname}`));
  await addHere(page, 'Phone');
  await page.getByRole('button', { name: /^Continue to / }).click();
  // Into the workspace with the same sign-in, where the invitation is accepted.
  await expect(page).toHaveURL(new RegExp(`^http://${host.replaceAll('.', '\\.')}/`));
  await expect
    .poll(async () => (await browserFetch(page, host, '/api/auth/get-session')).body, {
      timeout: 15_000,
    })
    .toMatchObject({ user: { email } });
  await expect
    .poll(async () => (await browserFetch(page, host, '/api/rpc/me/get', { json: {} })).status, {
      timeout: 15_000,
    })
    .toBe(200);
});

test('another person signs in on the platform in a second tab', async ({ context }) => {
  const first = newMember('acme');
  const second = newMember('globex');
  const tab1 = await context.newPage();
  await signInOnPage(tab1, APP, first);
  await expect(tab1).toHaveURL(`http://${APP}/`);
  await account(tab1, first);
  await passkeys(tab1).getByRole('button', { name: 'Add a passkey' }).click();
  await nameField(tab1).fill('typed by the first');

  const tab2 = await context.newPage();
  await tab2.goto(`http://${APP}/login?again=1`);
  await signInHere(tab2, second);
  await expect(tab1.getByText(`Signed in as ${second}.`)).toBeVisible();
  await expect(tab1.getByText(first)).toHaveCount(0);
  await expect(nameField(tab1)).toHaveCount(0);
});

/** What a page hears when the person looks at another window and comes back. */
const lookAway = (page: Page) =>
  page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    window.dispatchEvent(new Event('focus'));
  });

/** On the account page with a sign-in of an hour ago, a passkey named and asked for. */
async function tooOld(page: Page): Promise<{ email: string; enrolled: Enrolled }> {
  const email = newMember('acme');
  const enrolled = await enrolThroughApi(page, ACME, email);
  await signInWithBackup(page, email, enrolled.codes[0] as string);
  await expect(page).toHaveURL(`http://${APP}/`);
  ageSignIns(email, 1);
  await account(page, email);
  await addHere(page, 'Work phone');
  await expect(signInWindow(page)).toBeVisible();
  return { email, enrolled };
}

test('a sign-in that is too old: signed in again in the window, the typed name stays', async ({
  page,
}) => {
  await authenticator(page);
  const { email, enrolled } = await tooOld(page);
  const dialog = signInWindow(page);
  await expect(dialog.getByLabel('Email')).toHaveValue(email);
  const before = messagesTo(email).length;
  await dialog.getByRole('button', { name: 'Send code' }).click();
  await dialog.getByLabel('Code').fill(await emailedCode(email, before));
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dialog.getByLabel('Code from the app')).toBeVisible();
  // No session between the two factors: looking away and back must change nothing.
  await lookAway(page);
  await page.waitForTimeout(500);
  await expect(dialog.getByLabel('Code from the app')).toBeVisible();
  await expect(page).toHaveURL(ACCOUNT);
  await dialog.getByLabel('Code from the app').fill(totpCode(enrolled.secret));
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(nameField(page)).toHaveValue('Work phone');
  await expect(page.getByText('You are signed in. Press again.')).toBeVisible();
  await page.getByRole('button', { name: 'Create passkey' }).click();
  await expect(passkeys(page).getByRole('listitem')).toContainText('Work phone');
});

test('the same window, and another person signs in there: nothing of the first one stays', async ({
  context,
}) => {
  const tab1 = await context.newPage();
  await authenticator(tab1);
  const { email } = await tooOld(tab1);
  const second = newMember('globex');
  const tab2 = await context.newPage();
  await tab2.goto(`http://${APP}/login?again=1`);
  await signInHere(tab2, second);
  await expect(tab1.getByText(`Signed in as ${second}.`)).toBeVisible();
  await expect(signInWindow(tab1)).toHaveCount(0);
  await expect(nameField(tab1)).toHaveCount(0);
  await expect(tab1.getByText(email)).toHaveCount(0);
  await expect(field(tab1)).toHaveCount(0);
});
