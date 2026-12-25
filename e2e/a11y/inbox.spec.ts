// Accessibility scans of the inbox and the meetings (TUI17, QU17.28), in one journey over acme's
// seeded leads: the list, a conversation, the coming meetings and the meeting hours. The list and
// the conversation are scanned on a desktop and on a phone in both languages; the others on a
// desktop in English and on a phone in the right-to-left test language. With TUI17_PICTURES=1 also
// the booking drawer, and the pictures. See e2e/a11y/scan.ts.
import type { Locator, Page } from '@playwright/test';
import { ACME, expect, pageUrl, test } from '../inbox-session';
import { chooseLanguage, PICTURES, picture } from '../pictures';
import { scan, scanBoth } from './scan';

const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };
/** The lead of the seed with the long conversation. */
const NORA = 'Nora Whitfield';
/** Who works on it: the name of sales@acme.test in the seed. */
const SALES = 'Marcus Feld';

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
  const nora = page.getByRole('button', { name: NORA, exact: true });
  await expect(nora).toBeVisible();
  await scanMain(page, 'inbox');
  await picture(page, 'inbox');

  await nora.click();
  const block = page.locator('[data-slot="inbox-conversation-block"]');
  await expect(block.getByRole('heading', { name: NORA })).toBeVisible();
  await expect(block.getByRole('textbox', { name: 'Your answer' })).toBeVisible();
  // On a desktop who it is, the newest message and the reply are on the screen together, and all of
  // it fits: the state of the AI, which is read last, moves nothing out.
  await expect(block.locator('[data-slot="inbox-ai"]')).toBeInViewport({ ratio: 1 });
  await expect(block.getByRole('heading', { name: NORA })).toBeInViewport({ ratio: 1 });
  await expect(block.getByRole('button', { name: `Lead assigned to ${SALES}` })).toBeVisible();
  await expect(block.locator('[data-message-id]').last()).toBeInViewport({ ratio: 1 });
  await expect(block.getByRole('button', { name: 'Send', exact: true })).toBeInViewport({
    ratio: 1,
  });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await scanMain(page, 'conversation');
  // Opened anew for each, from the list: a screen that only changed its size shows its beginning.
  await picture(page, 'conversation', async () => {
    await page.goBack();
    await nora.click();
    await expect(block.locator('[data-slot="inbox-ai"]')).toHaveCount(1);
  });

  if (PICTURES) await pictureOfBooking(page, block);

  await page.getByRole('link', { name: 'Meetings', exact: true }).click();
  await expect(page.locator('[data-booking]').first()).toBeVisible();
  const calendar = page.locator('[data-slot="calendar-block"]');
  await expect(calendar).toBeVisible();
  // The last meeting does not touch what stands below it.
  const [above, below] = [
    await page.locator('[data-slot="meetings-block"]').boundingBox(),
    await calendar.boundingBox(),
  ];
  if (!above || !below) throw new Error('the page Meetings has moved');
  expect(below.y - (above.y + above.height)).toBeGreaterThanOrEqual(16);
  await scanTwo(page, 'meetings');
  await picture(page, 'meetings');

  await page.getByRole('link', { name: 'Meeting hours' }).click();
  await expect(page).toHaveURL(`http://${ACME}/settings/scheduling`);
  await expect(page.getByRole('button', { name: 'Save' }).first()).toBeVisible();
  await scanTwo(page, 'meeting hours');
  await picture(page, 'scheduling');
});
