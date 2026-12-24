// Accessibility scans of the inbox and the meetings (TUI17, QU17.28), in one journey over acme's
// seeded leads: the list, a conversation, the coming meetings and the meeting hours. With
// TUI17_PICTURES=1 also the booking drawer, and the pictures. The list and the conversation are scanned on a desktop and on a phone in both languages;
// the others on a desktop in English and on a phone in the right-to-left test language. See
// e2e/a11y/scan.ts.
import type { Locator, Page } from '@playwright/test';
import { ACME, expect, pageUrl, test } from '../inbox-session';
import { chooseLanguage, PICTURES, picture } from '../pictures';
import { scan, scanBoth } from './scan';

const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };

test.use({ viewport: DESKTOP });

/** Scans the screen on a desktop and on a phone, in both languages. */
async function scanMain(page: Page, label: string): Promise<void> {
  await test.step(`scan ${label}`, async () => {
    await scanBoth(page, `${label}, desktop`);
    await page.setViewportSize(PHONE);
    await scanBoth(page, `${label}, phone`);
    await page.setViewportSize(DESKTOP);
  });
}

/** Scans the screen on a desktop in English and on a phone in the test language. */
async function scanTwo(page: Page, label: string): Promise<void> {
  await test.step(`scan ${label}`, async () => {
    await scan(page, `${label}, desktop (en)`);
    await page.setViewportSize(PHONE);
    await chooseLanguage(page, { lang: 'ar-XB', dir: 'rtl' });
    await scan(page, `${label}, phone (ar-XB)`);
    await chooseLanguage(page, { lang: 'en', dir: 'ltr' });
    await page.setViewportSize(DESKTOP);
  });
}

/** The booking drawer of the open conversation; its scan is not in the time of the suite. */
async function pictureOfBooking(page: Page, block: Locator): Promise<void> {
  await block.getByRole('button', { name: 'Book a meeting' }).click();
  const drawer = page.getByRole('dialog', { name: 'Book a meeting' });
  await drawer.getByRole('button', { name: 'Next free time' }).click();
  await expect(drawer.getByRole('radio', { checked: true })).toHaveCount(1);
  await scanTwo(page, 'booking drawer');
  // By its role alone: its name follows the language.
  const body = page.getByRole('dialog').locator('form > div').first();
  await picture(page, 'booking', () => body.evaluate((el) => el.scrollTo(0, 0)));
  await drawer.locator('form').getByRole('button', { name: 'Close' }).click();
  await expect(drawer).toHaveCount(0);
}

test('inbox, conversation, meetings and meeting hours', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto(await pageUrl(page, 'inbox'));
  const nora = page.getByRole('button', { name: 'Nora Whitfield', exact: true });
  await expect(nora).toBeVisible();
  await scanMain(page, 'inbox');
  await picture(page, 'inbox');

  await nora.click();
  const block = page.locator('[data-slot="inbox-conversation-block"]');
  await expect(block.getByRole('heading', { name: 'Nora Whitfield' })).toBeVisible();
  await expect(block.getByRole('textbox', { name: 'Your answer' })).toBeVisible();
  await scanMain(page, 'conversation');
  // As it stands when it is opened: at its end.
  await picture(page, 'conversation', () => block.evaluate((el) => el.scrollIntoView(false)));

  if (PICTURES) await pictureOfBooking(page, block);

  await page.getByRole('link', { name: 'Meetings', exact: true }).click();
  await expect(page.locator('[data-booking]').first()).toBeVisible();
  await expect(page.locator('[data-slot="calendar-block"]')).toBeVisible();
  await scanTwo(page, 'meetings');
  await picture(page, 'meetings');

  await page.getByRole('link', { name: 'Meeting hours' }).click();
  await expect(page).toHaveURL(`http://${ACME}/settings/scheduling`);
  await expect(page.getByRole('button', { name: 'Save' }).first()).toBeVisible();
  await scanTwo(page, 'meeting hours');
  await picture(page, 'scheduling');
});
