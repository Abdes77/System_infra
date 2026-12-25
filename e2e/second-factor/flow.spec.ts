// The second-factor page against the real server: setting an authenticator up where the workspace
// requires one (globex), signing in with one where it is the person's own choice (acme), and what
// the server answers in between. Texts are the English ones of `auth.secondFactor`.
import { expect, test } from '@playwright/test';
import { totpCode } from '../admin/helpers';
import { call } from '../helpers';
import { signInOnPage } from '../ui';
import {
  ACME,
  APP,
  codesOf,
  enrolThroughApi,
  enrolToCodes,
  enter,
  field,
  GLOBEX,
  keyOf,
  leaveHalfEnrolled,
  newMember,
  PATH,
  problem,
  setPassword,
  view,
  wrongCode,
} from './people';

const NEXT = '/p/anything?view=1';
const next = encodeURIComponent(NEXT);

test('globex requires an authenticator: set up, codes kept, on to the wanted page', async ({
  page,
}) => {
  const email = newMember('globex');
  await page.goto(`http://${GLOBEX}${NEXT}`);
  await expect(page).toHaveURL(`http://${GLOBEX}/login`);
  await signInOnPage(page, GLOBEX, email);
  await expect(view(page, 'intro')).toBeVisible();
  // Not signed in yet: any page leads back here, and keeps its address.
  expect((await call(page, GLOBEX, 'me.get')).status).toBe(403);
  await page.goto(`http://${GLOBEX}${NEXT}`);
  await expect(page).toHaveURL(`http://${GLOBEX}${PATH}?next=${next}`);

  await page.getByRole('button', { name: 'Set up' }).click();
  await expect(page.getByRole('img', { name: 'QR code for your authenticator app' })).toBeVisible();
  const first = await keyOf(page);
  expect(first).toMatch(/^[A-Z2-7]{16,}$/);
  // A reload starts over with another key.
  await page.reload();
  await page.getByRole('button', { name: 'Set up' }).click();
  const secret = await keyOf(page);
  expect(secret).toMatch(/^[A-Z2-7]{16,}$/);
  expect(secret).not.toBe(first);

  await enter(page, wrongCode(secret));
  await expect(problem(page)).toContainText('That code was not accepted');
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue('');
  await enter(page, totpCode(secret));
  await expect(view(page, 'codes')).toBeVisible();
  const codes = await codesOf(page);
  expect(new Set(codes).size).toBe(10);
  for (const code of codes) expect(code).toMatch(/^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/);

  // The entry before is another document: the browser asks, and staying keeps the codes.
  const asked: string[] = [];
  page.on('dialog', async (dialog) => {
    asked.push(dialog.type());
    await dialog.dismiss();
  });
  await page.evaluate(() => history.back());
  await expect.poll(() => asked).toEqual(['beforeunload']);
  expect(await codesOf(page)).toEqual(codes);

  const go = page.getByRole('button', { name: 'Continue' });
  await expect(go).toBeDisabled();
  await page.getByLabel('I have saved these codes').click();
  await go.click();
  await expect(page).toHaveURL(`http://${GLOBEX}${NEXT}`);
  expect(asked).toEqual(['beforeunload']);
  expect((await call(page, GLOBEX, 'me.get')).status).toBe(200);

  // The authenticator counts from now on, also after signing in again.
  await page.context().clearCookies();
  await signInOnPage(page, GLOBEX, email);
  await expect(view(page, 'code')).toBeVisible();
  await enter(page, totpCode(secret));
  await expect(page).toHaveURL(`http://${GLOBEX}/`);
});

test('Back inside the app is refused until the codes are saved', async ({ page }) => {
  await enrolToCodes(page, newMember('globex'));
  const url = page.url();
  await page.evaluate(() => history.back());
  await expect(page.getByRole('alert')).toContainText('Save your backup codes first');
  await expect(page.getByLabel('I have saved these codes')).toBeFocused();
  expect(page.url()).toBe(url);
  expect(await codesOf(page)).toHaveLength(10);
  await page.getByLabel('I have saved these codes').click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(`http://${GLOBEX}/`);
});

test('the answer to the first code is lost: the codes are shown all the same', async ({ page }) => {
  const email = newMember('globex');
  await signInOnPage(page, GLOBEX, email);
  await page.getByRole('button', { name: 'Set up' }).click();
  const secret = await keyOf(page);
  // The server's answer reaches the browser's cookies, but not the page.
  await page.evaluate(() => {
    const real = window.fetch;
    window.fetch = async (input, init) => {
      const response = await real(input, init);
      if (!String(input).endsWith('/verify-totp')) return response;
      document.documentElement.dataset.lost = String(response.status);
      throw new TypeError('Failed to fetch');
    };
  });
  await enter(page, totpCode(secret));
  await expect(view(page, 'codes')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-lost', '200');
  const codes = await codesOf(page);
  expect(codes).toHaveLength(10);

  // They work: a new sign-in with one of them.
  await page.getByLabel('I have saved these codes').click();
  await page.context().clearCookies();
  await signInOnPage(page, GLOBEX, email);
  await page.getByRole('button', { name: 'Use a backup code' }).click();
  await enter(page, codes[3] as string);
  await expect(page).toHaveURL(`http://${GLOBEX}/`);
});

test('the workspace picker leads to the sign-in page of a workspace that requires it', async ({
  page,
}) => {
  const email = newMember('acme', 'globex');
  await signInOnPage(page, APP, email);
  await expect(page).toHaveURL(`http://${APP}/`);
  await page.getByRole('button', { name: /globex/i }).click();
  await expect(page).toHaveURL(`http://${GLOBEX}/login`);
  await signInOnPage(page, GLOBEX, email);
  await expect(view(page, 'intro')).toBeVisible();
});

test('a challenge on acme: wrong code, then a backup code that works once', async ({ page }) => {
  const email = newMember('acme');
  const { secret, codes } = await enrolThroughApi(page, ACME, email);
  const backup = codes[0] as string;

  await signInOnPage(page, ACME, email);
  await expect(page).toHaveURL(`http://${ACME}${PATH}`);
  await expect(field(page)).toBeFocused();
  // The marker of the challenge is in the history entry: a reload keeps the state.
  await page.reload();
  await expect(view(page, 'code')).toBeVisible();
  await enter(page, wrongCode(secret));
  await expect(problem(page)).toContainText('That code was not accepted');
  await page.getByRole('button', { name: 'Use a backup code' }).click();
  // Typed without its hyphen.
  await enter(page, backup.replace('-', ''));
  await expect(page).toHaveURL(`http://${ACME}/`);
  expect((await call(page, ACME, 'me.get')).status).toBe(200);

  await page.context().clearCookies();
  await signInOnPage(page, ACME, email);
  await page.getByRole('button', { name: 'Use a backup code' }).click();
  await enter(page, backup);
  await expect(problem(page)).toContainText('That backup code was not accepted');
  await page.getByRole('button', { name: 'Use the authenticator app' }).click();
  await enter(page, totpCode(secret));
  await expect(page).toHaveURL(`http://${ACME}/`);
});

test('five wrong codes, and the sixth ends the sign-in; a new one works', async ({ page }) => {
  const email = newMember('acme');
  const { secret } = await enrolThroughApi(page, ACME, email);
  await signInOnPage(page, ACME, email);
  for (let k = 0; k < 5; k++) {
    await enter(page, wrongCode(secret));
    await expect(problem(page)).toContainText('That code was not accepted');
    await expect(field(page)).toHaveValue('');
  }
  await enter(page, totpCode(secret));
  await expect(view(page, 'ended')).toContainText('too many wrong codes');
  await page.getByRole('button', { name: 'Sign in again' }).click();
  await expect(page).toHaveURL(`http://${ACME}/login`);

  await signInOnPage(page, ACME, email);
  await expect(view(page, 'code')).toBeVisible();
  // The step before is gone with its cookie.
  await page.context().clearCookies();
  await enter(page, totpCode(secret));
  await expect(view(page, 'ended')).toContainText('This sign-in has expired');
  await page.getByRole('button', { name: 'Sign in again' }).click();
  await signInOnPage(page, ACME, email);
  await enter(page, totpCode(secret));
  await expect(page).toHaveURL(`http://${ACME}/`);
});

test('a person with a password is asked for it before the QR code', async ({ page }) => {
  const email = newMember('globex');
  const password = 'correct horse battery staple';
  await setPassword(page, email, password);
  await signInOnPage(page, GLOBEX, email);
  await page.getByRole('button', { name: 'Set up' }).click();
  await expect(view(page, 'password')).toBeVisible();
  await expect(problem(page)).toHaveCount(0);
  await enter(page, 'not the password at all');
  await expect(problem(page)).toContainText('That password was not accepted');
  await enter(page, password);
  await expect(view(page, 'scan')).toBeVisible();
  await enter(page, totpCode(await keyOf(page)));
  await expect(view(page, 'codes')).toBeVisible();
});

test('an authenticator that was never confirmed: only a backup code lets in', async ({ page }) => {
  const email = newMember('acme');
  const { secret, codes } = await enrolThroughApi(page, ACME, email);
  leaveHalfEnrolled(email);
  await signInOnPage(page, ACME, email);
  await enter(page, totpCode(secret));
  await expect(view(page, 'backup')).toContainText('was not finished');
  await enter(page, codes[0] as string);
  await expect(page).toHaveURL(`http://${ACME}/`);
});
