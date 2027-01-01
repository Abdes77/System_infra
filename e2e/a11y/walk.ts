// What the two journeys of track TUI09 share (`timeline.spec.ts`, `crm-depth.spec.ts`): the two
// widths and the test language, a scan without a least time, two windows at once, and the API from
// Node with the session of a window. No step of another file is done here (e2e/README.md).
import { expect, type Page } from '@playwright/test';
import { api } from '../helpers';
import { findings, placesOf } from './scan';

export const DESKTOP = { width: 1280, height: 800 };
export const PHONE = { width: 390, height: 844 };
/** The right-to-left test language. */
export const LANG = 'ar-XB';

/** Chooses the language on the page, which stays as it is, and waits until it is turned. */
export async function useLanguage(page: Page, lang: 'en' | typeof LANG): Promise<void> {
  await page.locator('select[aria-label]').filter({ hasText: LANG }).selectOption(lang);
  await expect(page.locator('html')).toHaveAttribute('dir', lang === LANG ? 'rtl' : 'ltr');
}

/** The page as a whole never scrolls sideways. */
export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const off = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth - clientWidth;
  });
  expect(off, 'px the page can be scrolled sideways').toBe(0);
}

/** Waits until no animation that ends is running, as a drawer that slides in is. */
export async function settled(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const ending = document
      .getAnimations()
      .filter(
        (a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity,
      );
    await Promise.allSettled(ending.map((a) => a.finished));
  });
}

/**
 * Scans the surface as it is, right after an `expect` of its content: once no animation that ends is
 * running, without the least time and the quiet time of `scan`, which a journey of 15 s has no room
 * for. A finding fails the test at its end. `placed` also reads where the open window stands.
 */
export async function scanNow(page: Page, label: string, placed = false): Promise<void> {
  await settled(page);
  if (placed) {
    const { windows, misses } = await placesOf(page);
    expect.soft(windows, `${label}: open windows`).toBe(1);
    expect.soft(misses, `${label}: off their place`).toEqual([]);
  }
  const found = await findings(page);
  expect.soft(found, `${label}: accessibility findings\n${found.join('\n')}`).toEqual([]);
}

/** Both at once; the first fault is thrown when both have ended, so nothing runs on behind it. */
export async function sideBySide(...work: Promise<unknown>[]): Promise<void> {
  const ended = await Promise.allSettled(work);
  for (const one of ended) if (one.status === 'rejected') throw one.reason;
}

/**
 * Calls the API from Node with the session of `page` (one sign-in per person), also while the page
 * loads. A call must succeed; it answers its data.
 */
export async function askerOf(page: Page, host: string) {
  const cookies = await page.context().cookies(`http://${host}`);
  const headers = {
    'content-type': 'application/json',
    cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; '),
  };
  return async (procedure: string, input: unknown = {}) => {
    const path = `/api/rpc/${procedure.replace('.', '/')}`;
    const body = JSON.stringify({ json: input });
    const answer = await api(host, path, { method: 'POST', headers, body });
    expect(answer.status, procedure).toBe(200);
    return (await answer.json()).json;
  };
}
