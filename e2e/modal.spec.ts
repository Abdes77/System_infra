// The modal window (step T04S20), on the gallery pages `Modal` and `Window`
// (e2e/fixtures/gallery/modal.json, window.json): a button opens a page in a window and the address
// holds `modal=`; focus is inside it and cannot leave it by Tab; Escape closes it and gives the focus
// back to the button; the browser's back button closes it; a reload keeps it; with a drawer open
// under it, Escape closes the window first.
import { expect, type Page, test } from '@playwright/test';
import { call, signIn, tenantHost } from './helpers';

const GALLERY = tenantHost('gallery');

async function open(page: Page): Promise<void> {
  await signIn(page, 'admin@gallery.test', GALLERY);
  const { data } = await call(page, GALLERY, 'config.resolved');
  const pages = data.config.pages as { key: string; id: string }[];
  const id = pages.find((p) => p.key === 'x_modal')?.id as string;
  await page.goto(`http://${GALLERY}/p/${id}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Modal' })).toBeVisible();
}

const windowDialog = (page: Page) => page.getByRole('dialog', { name: 'Window' });
const drawerDialog = (page: Page) => page.getByRole('dialog', { name: 'Modal' });
const opener = (page: Page) => page.getByRole('main').getByRole('button', { name: 'Open window' });
const focusInside = (page: Page, name: string) =>
  page.getByRole('dialog', { name }).evaluate((d) => d.contains(document.activeElement));

test('a button opens a page in a window; Escape closes it and focus goes back', async ({
  page,
}) => {
  await open(page);
  await opener(page).click();
  await expect(page).toHaveURL(/[?&]modal=[0-9a-f-]{36}(&|$)/);
  await expect(windowDialog(page)).toBeVisible();
  await expect(windowDialog(page)).toContainText('Content of the window.');
  expect(await focusInside(page, 'Window')).toBe(true);

  // Tab and Shift+Tab cannot leave the window.
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await focusInside(page, 'Window')).toBe(true);
  }
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await focusInside(page, 'Window')).toBe(true);
  }

  await page.keyboard.press('Escape');
  await expect(windowDialog(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/modal=/);
  await expect(opener(page)).toBeFocused();
});

test('the back button closes the window; a reload with the address keeps it open', async ({
  page,
}) => {
  await open(page);
  await opener(page).click();
  await expect(windowDialog(page)).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/modal=/);
  await expect(windowDialog(page)).toBeVisible();
  await expect(windowDialog(page)).toContainText('Content of the window.');
  await page.goBack();
  await expect(page).not.toHaveURL(/modal=/);
  await expect(windowDialog(page)).toHaveCount(0);
});

test('with a drawer open under it, Escape closes the window first', async ({ page }) => {
  await open(page);
  await page.getByRole('main').getByRole('button', { name: 'Open drawer' }).click();
  await expect(page).toHaveURL(/[?&]drawer=/);
  await expect(drawerDialog(page)).toBeVisible();
  const inDrawer = drawerDialog(page).getByRole('button', { name: 'Open window' });
  await inDrawer.click();
  await expect(page).toHaveURL(/[?&]modal=/);
  await expect(windowDialog(page)).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(windowDialog(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/modal=/);
  await expect(page).toHaveURL(/[?&]drawer=/);
  await expect(drawerDialog(page)).toBeVisible();
  // The opener was inside the drawer: the focus is back there.
  await expect(inDrawer).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(drawerDialog(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/drawer=/);
});

test('a window opened from the window replaces it', async ({ page }) => {
  await open(page);
  await opener(page).click();
  await windowDialog(page).getByRole('button', { name: 'Open another window' }).click();
  await expect(windowDialog(page)).toHaveCount(1);
  expect(new URL(page.url()).searchParams.getAll('modal')).toHaveLength(1);
});
