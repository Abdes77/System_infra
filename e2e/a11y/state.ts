// The scan of an open state of a screen (track TUI05): the rules of `findings` (scan.ts) on the whole
// page, in English at 1280 px wide and in the right-to-left test language at 390 px, and at both the
// page itself does not scroll sideways. It has no fixed wait. A finding fails the test softly, with
// its label, as `scan` does.
import { setTimeout } from 'node:timers/promises';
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

/** How long something may move before that is a failure; the app's own transitions take under 1 s. */
const MOVES_MS = 10_000;

/** What moves two frames from now (`frames`: false: now), and whether it can be seen. */
const look = async (frames: boolean): Promise<{ name: string; shown: boolean }[]> => {
  const frame = () => new Promise((done) => requestAnimationFrame(done));
  // What has just changed starts to move with the next frame.
  if (frames) await frame().then(frame);
  return document
    .getAnimations()
    .filter(
      (a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime),
    )
    .map((a) => {
      const { target, pseudoElement } = a.effect as KeyframeEffect;
      const what =
        (a as CSSTransition).transitionProperty ?? (a as CSSAnimation).animationName ?? a.id;
      const tag = (target?.cloneNode() as Element | undefined)?.outerHTML.slice(0, 160);
      return {
        name: `${what || 'animation'} of ${tag}${pseudoElement ?? ''}`,
        shown: target?.checkVisibility({ visibilityProperty: true }) ?? false,
      };
    });
};

/**
 * Waits until nothing moves any more: a transition changes the colours while it runs. It looks again
 * frame by frame and does not await `finished`, which Chromium never settles when the element is no
 * longer drawn by the end (seen with `content-visibility: hidden`). What still moves after
 * `MOVES_MS` is a failure that names it, unless it cannot be seen.
 */
export async function still(page: Page): Promise<void> {
  // A clock of Node: the page's own may be stopped (`page.clock`), and then no frame comes either.
  const late = setTimeout(MOVES_MS, null, { ref: false });
  let moving: Awaited<ReturnType<typeof look>> | null = null;
  for (;;) {
    const seen = await Promise.race([page.evaluate(look, true), late]);
    if (seen?.length === 0) return;
    if (seen === null) break;
    moving = seen;
  }
  if (moving?.every((m) => !m.shown)) return;
  const drawn = moving !== null;
  moving ??= await Promise.race([page.evaluate(look, false), setTimeout(1_000, [])]);
  const names = moving.filter((m) => m.shown).map((m) => m.name);
  throw new Error(
    `${drawn ? 'still moving' : 'the page draws no frame'} after ${MOVES_MS} ms: ${names.join(', ') || 'nothing seen'}`,
  );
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
