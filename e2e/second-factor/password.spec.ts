// The password on the real server: a first one set and used, a wrong one, a new one while an
// authenticator is set up, the forgotten one in the middle of a set-up on a workspace that takes no
// passwords itself (globex), and that a new password signs out every other device.
import { expect, type Page, test } from '@playwright/test';
import { totpCode } from '../admin/helpers';
import { call } from '../helpers';
import { messagesTo, signInOnPage } from '../ui';
import {
  ACME,
  APP,
  codesOf,
  emailedPasswordCode,
  enrolThroughApi,
  enter,
  field,
  GLOBEX,
  inside,
  keyOf,
  newMember,
  setPassword,
  signInHere,
  view,
} from './people';

const PASSWORD = 'correct horse battery staple';
const NEXT_PASSWORD = 'another long passphrase';

/** On the open page that sets a password: the address, the code, the password. */
async function setHere(page: Page, email: string, password: string): Promise<void> {
  const before = messagesTo(email).length;
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code', exact: true }).click();
  await expect(page.getByText('Setting a password signs you out on every device.')).toBeVisible();
  await page.getByLabel('Code').fill(await emailedPasswordCode(email, before));
  await page.getByLabel('New password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Set password' }).click();
}

const passwordField = (page: Page) => page.getByLabel('Password', { exact: true });

async function signInWith(page: Page, password: string): Promise<void> {
  await passwordField(page).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test('a first password is set from the sign-in page and signs in; a wrong one does not', async ({
  page,
}) => {
  const email = newMember('acme');
  await page.goto(`http://${ACME}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Use a password' }).click();
  await page.getByRole('button', { name: 'Forgotten or no password yet?' }).click();
  await expect(page).toHaveURL(`http://${ACME}/login/password`);
  await expect(page.getByLabel('Email')).toHaveValue(email);
  await setHere(page, email, PASSWORD);

  await expect(page).toHaveURL(`http://${ACME}/login`);
  await expect(page.getByRole('status')).toHaveText('Your password is set. Sign in with it.');
  await expect(page.getByLabel('Email')).toHaveValue(email);
  await signInWith(page, 'not the right password');
  await expect(page.getByRole('alert')).toHaveText('That address and password were not accepted.');
  await signInWith(page, PASSWORD);
  await inside(page, ACME);
  expect((await call(page, ACME, 'me.get')).data.user.email).toBe(email);
  // The view used last is kept, and nothing of the password with it.
  const kept = await page.evaluate(() => JSON.stringify(localStorage));
  expect(kept).toContain('\\"method\\":\\"password\\"');
  expect(kept).not.toContain(PASSWORD);
});

test('a new password while an authenticator is set up: the code of the app is asked for after it, and another device is signed out', async ({
  page,
  browser,
}) => {
  const email = newMember('acme');
  const { secret } = await enrolThroughApi(page, ACME, email);
  const other = await browser.newContext();
  const elsewhere = await other.newPage();
  await signInOnPage(elsewhere, ACME, email);
  await enter(elsewhere, totpCode(secret));
  await inside(elsewhere, ACME);
  expect((await call(elsewhere, ACME, 'me.get')).status).toBe(200);

  await page.goto(`http://${ACME}/login/password`);
  await setHere(page, email, PASSWORD);
  await expect(page.getByRole('status')).toBeVisible();
  expect((await call(elsewhere, ACME, 'me.get')).status).toBe(401);
  await other.close();

  // The sign-in page that followed: the address is filled in, the password is asked for.
  await expect(page.getByLabel('Email')).toHaveValue(email);
  await signInWith(page, PASSWORD);
  await expect(view(page, 'code')).toBeVisible();
  await enter(page, totpCode(secret));
  await inside(page, ACME);
});

test('a password forgotten during the set-up on globex is set over the platform, and the set-up goes to its end', async ({
  page,
}) => {
  const email = newMember('globex');
  await setPassword(page, email, PASSWORD);
  await signInOnPage(page, GLOBEX, email);
  await page.getByRole('button', { name: 'Set up' }).click();
  await expect(view(page, 'password')).toBeVisible();
  await page.getByRole('button', { name: 'Forgotten password?' }).click();
  await expect(page).toHaveURL(new RegExp(`^http://${GLOBEX}/login/password`));

  await page.getByRole('link', { name: 'Set your password on app.localhost' }).click();
  await expect(page).toHaveURL(new RegExp(`^http://${APP}/login/password\\?.*workspace=globex`));
  await setHere(page, email, NEXT_PASSWORD);
  await expect(page.getByRole('status')).toContainText('Your password is set.');
  await page.getByRole('button', { name: 'Go to sign in' }).click();
  await expect(page).toHaveURL(new RegExp(`^http://${GLOBEX}/login`));
  // The unfinished set-up's session ended with the reset: it starts again at the sign-in.
  await signInHere(page, email);
  await page.getByRole('button', { name: 'Set up' }).click();
  await enter(page, NEXT_PASSWORD);
  const secret = await keyOf(page);
  await enter(page, totpCode(secret));
  await expect(view(page, 'codes')).toBeVisible();
  expect((await codesOf(page)).length).toBeGreaterThan(0);
  await page.getByRole('checkbox', { name: 'I have saved these codes' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await inside(page, GLOBEX);
  await expect(field(page)).toHaveCount(0);
});
