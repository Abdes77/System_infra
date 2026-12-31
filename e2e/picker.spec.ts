import { expect, test } from '@playwright/test';
import { call, expectToday, tenantHost } from './helpers';
import { signInOnPage } from './ui';

const APP = 'app.localhost:3000';
const ACME = tenantHost('acme');
const GLOBEX = tenantHost('globex');

test('a user without a session at the shared address is sent to sign in', async ({ page }) => {
  await page.goto(`http://${APP}/`);
  await expect(page).toHaveURL(`http://${APP}/login`);
});

test('multi@demo.test picks globex and arrives signed in', async ({ page }) => {
  await signInOnPage(page, APP, 'multi@demo.test');
  await expect(page).toHaveURL(`http://${APP}/`);
  await expect(page.getByText('Choose a workspace')).toBeVisible();
  await expect(page.getByRole('button', { name: /acme/i })).toBeVisible();

  await page.getByRole('button', { name: /globex/i }).click();
  await expectToday(page, GLOBEX, 'Globex');
  await expect(page.locator('[data-slot="user-menu"]')).toContainText('multi@demo.test');
  const me = await call(page, GLOBEX, 'me.get');
  expect(me.status).toBe(200);
  expect(me.data.tenant.subdomain).toBe('globex');
  expect(me.data.user.email).toBe('multi@demo.test');

  // The hand-off opened globex only.
  await page.goto(`http://${ACME}/`);
  await expect(page).toHaveURL(`http://${ACME}/login`);
});

test('signing out at the shared address ends the session', async ({ page }) => {
  await signInOnPage(page, APP, 'multi@demo.test');
  await expect(page.getByText('Choose a workspace')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(`http://${APP}/login`);
  await page.goto(`http://${APP}/`);
  await expect(page).toHaveURL(`http://${APP}/login`);
});
