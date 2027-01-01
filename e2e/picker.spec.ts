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

// SR-6: whoever opens an address of the product next at this browser is nobody.
for (const at of ['a workspace', 'the shared address'] as const) {
  test(`signing out at ${at} ends the shared address and every workspace opened from it`, async ({
    page,
    browser,
  }) => {
    test.setTimeout(90_000);
    await signInOnPage(page, APP, 'multi@demo.test');
    // Another address opened before the answer would give the sign-in up.
    await expect(page.getByText('Choose a workspace')).toBeVisible();
    const openFromPicker = async (name: RegExp, host: string, title: string) => {
      await page.goto(`http://${APP}/`);
      await page.getByRole('button', { name }).click();
      await expectToday(page, host, title);
    };
    await openFromPicker(/acme/i, ACME, 'Acme');
    await openFromPicker(/globex/i, GLOBEX, 'Globex');
    // The same person in another browser.
    const other = await browser.newContext();
    const elsewhere = await other.newPage();
    await signInOnPage(elsewhere, APP, 'multi@demo.test');
    await expect(elsewhere.getByText('Choose a workspace')).toBeVisible();

    if (at === 'a workspace') {
      await page.locator('[data-slot="user-menu"]').click();
      await page.getByRole('menuitem', { name: 'Sign out' }).click();
      await expect(page).toHaveURL(`http://${GLOBEX}/login`);
    } else {
      await page.goto(`http://${APP}/`);
      await page.getByRole('button', { name: 'Sign out' }).click();
      await expect(page).toHaveURL(`http://${APP}/login`);
    }
    for (const host of [APP, ACME, GLOBEX]) {
      await page.goto(`http://${host}/`);
      await expect(page).toHaveURL(`http://${host}/login`);
    }
    await elsewhere.goto(`http://${APP}/`);
    await expect(elsewhere.getByText('Choose a workspace')).toBeVisible();
    await other.close();
  });
}
