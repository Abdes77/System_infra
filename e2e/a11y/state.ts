// The scan of an open state of a screen (track TUI05): the rules of `findings` (scan.ts) on the whole
// page, in English at 1280 px wide and in the right-to-left test language at 390 px, and at both the
// page itself does not scroll sideways. It has no fixed wait. A finding fails the test softly, with
// its label, as `scan` does.
import { expect, type Page } from '@playwright/test';
import { findings } from './scan';

export const DESKTOP = { width: 1280, height: 720 };
export const PHONE = { width: 390, height: 844 };

export type Language = 'en' | 'ar-XB';

/** Chooses the language in the header; the choice is only there at the width of a desktop. */
export async function setLanguage(page: Page, language: Language): Promise<void> {
  await page.locator('select[aria-label]').filter({ hasText: 'ar-XB' }).selectOption(language);
  await expect(page.locator('html')).toHaveAttribute('dir', language === 'en' ? 'ltr' : 'rtl');
}

/** Waits until nothing moves any more: a transition changes the colours while it runs. */
export async function still(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    for (;;) {
      // What has just changed starts to move with the next frame.
      await frame();
      await frame();
      const moving = document
        .getAnimations()
        .filter(
          (a) =>
            a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime),
        );
      if (moving.length === 0) return;
      await Promise.allSettled(moving.map((a) => a.finished));
    }
  });
}

/** Checks the page as it is: no serious or critical finding, and no sideways scrolling. */
export async function checkState(page: Page, label: string): Promise<void> {
  await still(page);
  const found = await findings(page);
  expect.soft(found, `${label}: accessibility findings\n${found.join('\n')}`).toEqual([]);
  const { wide, seen } = await page.evaluate(() => ({
    wide: document.documentElement.scrollWidth,
    seen: document.documentElement.clientWidth,
  }));
  expect.soft(wide, `${label}: the page scrolls sideways`).toBeLessThanOrEqual(seen);
}

/**
 * Checks the open state in English at 1280 px and in `ar-XB` at 390 px, and leaves the page in
 * English at 1280 px. `reopen` opens again what choosing a language closes (a list of suggestions);
 * it runs before the second check only, so afterwards that part is closed.
 */
export async function scanState(
  page: Page,
  label: string,
  reopen?: () => Promise<void>,
): Promise<void> {
  await page.setViewportSize(DESKTOP);
  await checkState(page, `${label} (en, ${DESKTOP.width} px)`);
  await setLanguage(page, 'ar-XB');
  await page.setViewportSize(PHONE);
  await reopen?.();
  await checkState(page, `${label} (ar-XB, ${PHONE.width} px)`);
  await page.setViewportSize(DESKTOP);
  await setLanguage(page, 'en');
}
