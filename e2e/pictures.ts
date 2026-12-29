// Pictures of a screen for the owner's page (TUI17S17b), made only with TUI17_PICTURES=1:
// `autobuild/reports/pictures/tui17-<screen>-<width>-<language>.png`, on a desktop and on a phone,
// in English and in the right-to-left test language. Only seeded, made-up data may be on screen.
import { mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';

const FOLDER = join(import.meta.dirname, '..', 'autobuild', 'reports', 'pictures');
const SIZES = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
];
const LANGUAGES = [
  { lang: 'en', dir: 'ltr' },
  { lang: 'ar-XB', dir: 'rtl' },
];
const MAX_BYTES = 400_000;

/** Whether this run makes the pictures. */
export const PICTURES = process.env.TUI17_PICTURES === '1';

/** Chooses the language with the development switch, also behind an open dialog. */
export async function chooseLanguage(page: Page, { lang, dir }: { lang: string; dir: string }) {
  await page.locator('select[aria-label]').filter({ hasText: 'ar-XB' }).selectOption(lang);
  await expect(page.locator('html')).toHaveAttribute('dir', dir);
}

/**
 * Takes the four pictures of the open screen `name`; size and language are then as before.
 * `place` puts the screen where the picture should show it, again for each picture.
 */
export async function picture(
  page: Page,
  name: string,
  place?: () => Promise<void>,
): Promise<void> {
  if (!PICTURES) return;
  const before = page.viewportSize();
  const lang = await page.locator('html').getAttribute('lang');
  mkdirSync(FOLDER, { recursive: true });
  // Nothing looks as if the pointer stood on it.
  await page.mouse.move(0, 0);
  for (const size of SIZES) {
    await page.setViewportSize(size);
    for (const language of LANGUAGES) {
      await chooseLanguage(page, language);
      await place?.();
      // What slides or fades has come to rest, and a picture that was loading is there.
      await page.waitForLoadState('networkidle');
      await page.evaluate(() =>
        Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
      );
      const path = join(FOLDER, `tui17-${name}-${size.width}-${language.lang}.png`);
      await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
      expect(statSync(path).size, `${path} is too large`).toBeLessThanOrEqual(MAX_BYTES);
    }
  }
  if (before) await page.setViewportSize(before);
  const back = LANGUAGES.find((l) => l.lang === lang) ?? LANGUAGES[0];
  if (back) await chooseLanguage(page, back);
}
