// A passkey from acme's sign-in page: it works on the platform address and leads back into the
// workspace. The authenticator is Chromium's virtual one, the server the real one.
import { expect, type Page, test } from '@playwright/test';
import { call } from '../helpers';
import { signInOnPage } from '../ui';
import {
  ACME,
  APP,
  addPasskey,
  authenticator,
  forgetPasskeys,
  hoursLeft,
  newMember,
} from './people';

const WANTED = '/p/anything?view=1';
const SHARED = '0190f200-0000-7000-8000-00000000abcd';
const withPasskey = (page: Page) => page.getByRole('button', { name: 'Sign in with a passkey' });
const link = (page: Page) => page.getByRole('link', { name: 'Sign in with a passkey' });
const emailOf = async (page: Page) => (await call(page, ACME, 'me.get')).data.user.email;

test("from acme's page to the wanted page there; a closed dialog is no error", async ({ page }) => {
  const email = newMember('acme');
  const device = await authenticator(page);
  await addPasskey(page, email);
  await page.goto(`http://${ACME}${WANTED}`);
  await link(page).click();
  await expect(page).toHaveURL(new RegExp(`^http://${APP}/login\\?.*method=passkey`));
  await expect(withPasskey(page)).toHaveAttribute('data-size', 'lg');

  await device.recognises(false);
  await withPasskey(page).click();
  await expect(page.getByRole('status')).toContainText('No passkey was used.');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await device.recognises(true);
  await withPasskey(page).click();
  await expect(page).toHaveURL(`http://${ACME}${WANTED}`);
  expect(await emailOf(page)).toBe(email);
  expect(await hoursLeft(page)).toBeLessThanOrEqual(12);
});

test('a passkey the server does not know is refused, and the other methods work', async ({
  page,
}) => {
  const email = newMember('acme');
  await authenticator(page);
  await addPasskey(page, email);
  forgetPasskeys(email);
  await page.goto(`http://${ACME}/login`);
  await link(page).click();
  await withPasskey(page).click();
  await expect(page.getByRole('alert')).toContainText('That passkey was not accepted.');
  await expect(page.getByLabel('Email')).toBeVisible();
  expect((await call(page, ACME, 'me.get')).status).toBe(401);
});

test("what was shared and the choice to stay arrive, and not the first person's session", async ({
  page,
}) => {
  const second = newMember('acme');
  await authenticator(page);
  await addPasskey(page, second);
  await signInOnPage(page, APP, newMember('acme'));
  await expect(page).toHaveURL(`http://${APP}/`);

  await page.goto(`http://${ACME}/login?shared=${SHARED}`);
  await page.getByRole('checkbox', { name: 'Stay signed in' }).click();
  await link(page).click();
  await withPasskey(page).click();
  await expect(page).toHaveURL(`http://${ACME}/shared/${SHARED}`);
  expect(await emailOf(page)).toBe(second);
  expect(await hoursLeft(page)).toBeGreaterThan(29 * 24);
});
