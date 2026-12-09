// The settings page "Data on devices" (T13AS09; docs/design/part-13.md 2.8, 4.1; Q13.15), on acme
// with `device.copy` switched on for this file: the admin opens it from the user menu with the
// keyboard, chooses "keep nothing" and the profile is empty at once, without a reload; after a
// reload nothing is written; then the admin chooses the copy again and the tenant is left as found.
// A member without `customize` sees no menu line and gets the not-found page.
import { expect, type Page, test } from '@playwright/test';
import { apiSignIn, call, signIn } from '../helpers';
import {
  ACME,
  configOf,
  readDevice,
  setDeviceCopy,
  visitWithCopy,
  waitForEmpty,
  waitForEntries,
  waitForProfile,
} from './helpers';

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await setDeviceCopy([ACME], true);
});

test.afterAll(async () => {
  test.setTimeout(120_000);
  await setDeviceCopy([ACME], false);
});

/** Opens the user menu and the line "Data on devices" with the keyboard only. */
async function openFromMenu(page: Page): Promise<void> {
  await page.locator('[data-slot="user-menu"]').focus();
  await page.keyboard.press('Enter');
  const item = page.getByRole('menuitem', { name: 'Data on devices' });
  await expect(item).toBeVisible();
  for (let i = 0; i < 10; i++) {
    if (await item.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press('ArrowDown');
  }
  await expect(item).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Data on devices', level: 1 })).toBeVisible();
}

test('the admin keeps nothing on devices, and then the copy again', async ({ page }) => {
  await signIn(page, 'admin@acme.test', ACME);
  const s = await configOf(page, ACME);
  await visitWithCopy(page, ACME, `/p/${s.pageId('company_list')}`, ['list']);
  expect((await readDevice(page)).entries.length).toBeGreaterThan(0);

  try {
    await openFromMenu(page);
    await expect(page).toHaveURL(`http://${ACME}/settings/device`);
    await expect(page.getByRole('radio', { name: 'Keep a copy for a fast start' })).toBeChecked();
    await page.getByRole('radio', { name: 'Keep nothing on devices' }).check();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status')).toContainText('keep nothing');
    // Without a reload the browser holds no profile and no entry.
    await waitForEmpty(page);

    // After a reload nothing is written, also when pages are visited.
    await page.reload();
    await expect(page.getByRole('radio', { name: 'Keep nothing on devices' })).toBeChecked();
    await page.goto(`http://${ACME}/p/${s.pageId('company_list')}`);
    await expect(page.getByRole('main').locator('[data-slot="list-block"]')).toBeVisible();
    await page.waitForTimeout(5000);
    const device = await readDevice(page);
    expect(device.profiles).toHaveLength(0);
    expect(device.entries).toHaveLength(0);

    // The copy again: this browser opens a profile and writes once more.
    await page.goto(`http://${ACME}/settings/device`);
    await page.getByRole('radio', { name: 'Keep a copy for a fast start' }).check();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status')).toContainText('keep a copy');
    await waitForProfile(page);
    await page.goto(`http://${ACME}/p/${s.pageId('company_list')}`);
    await waitForEntries(page, ['list']);
  } finally {
    // The tenant is left as found.
    const admin = await apiSignIn('admin@acme.test', ACME);
    const set = await admin.call('device.settingsSet', { mode: 'device' });
    expect(set.status).toBe(200);
    expect((await admin.call('device.settingsGet')).data.mode).toBe('device');
  }
});

test('a member without customize sees no menu line and no page', async ({ page }) => {
  await signIn(page, 'viewer@acme.test', ACME);
  await page.goto(`http://${ACME}/`);
  await page.locator('[data-slot="user-menu"]').click();
  await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Data on devices' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.goto(`http://${ACME}/settings/device`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  expect((await call(page, ACME, 'device.settingsGet')).status).toBe(403);
});
