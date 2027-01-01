// The pictures of a track (`pnpm test:pictures`): the sizes, where the files go, and the wait for a
// screen that stands still. A track adds one `<track>.shots.ts` beside this file.
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { type Browser, expect, type Page } from '@playwright/test';

const root = join(import.meta.dirname, '../..');
const MOCKUPS = join(root, 'autobuild/designs/vanyre/mockups');

/** The two widths every picture is taken at. */
export const SIZES = {
  desktop: { width: 1440, height: 900 },
  phone: { width: 390, height: 844 },
} as const;
export type Size = keyof typeof SIZES;

/**
 * The folder of a track's pictures, empty when the run begins; `.tmp/` is never committed. After a
 * failed test Playwright goes on in a new worker: that one keeps what the first has drawn.
 */
export function pictureFolder(track: string): string {
  const folder = join(root, '.tmp/pictures', track);
  if (process.env.TEST_WORKER_INDEX === '0') rmSync(folder, { recursive: true, force: true });
  mkdirSync(join(folder, 'mockups'), { recursive: true });
  return folder;
}

/** Waits until nothing moves: the fonts are there and every transition has ended. */
export async function still(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const ending = document
      .getAnimations()
      // A spinner or a skeleton never ends.
      .filter((a) => a.effect?.getComputedTiming().iterations !== Number.POSITIVE_INFINITY)
      .map((a) => a.finished.catch(() => undefined));
    await Promise.all(ending);
  });
}

/** Writes `<name>-<size>.png` of what the window shows; the window keeps the size. */
export async function picture(page: Page, folder: string, name: string, size: Size) {
  // Without the pointer on something, which would be drawn as touched.
  await page.mouse.move(0, 0);
  await still(page);
  expect(page.viewportSize()).toEqual(SIZES[size]);
  await page.screenshot({ path: join(folder, `${name}-${size}.png`), animations: 'allow' });
}

/**
 * Draws the mock-ups from their files into `mockups/`, at the size they were made for. They are
 * plain HTML with the sizes in it; the script and the font they name are not needed and not asked.
 */
export async function drawMockups(
  browser: Browser,
  folder: string,
  mockups: Record<string, Size>,
): Promise<void> {
  const context = await browser.newContext({ deviceScaleFactor: 2 });
  try {
    await context.route(/^https?:/, (route) => route.abort());
    const page = await context.newPage();
    for (const [name, size] of Object.entries(mockups)) {
      await page.setViewportSize(SIZES[size]);
      await page.goto(pathToFileURL(join(MOCKUPS, `${name}.dc.html`)).href);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeAttached();
      await page.screenshot({ path: join(folder, 'mockups', `${name}.png`) });
    }
  } finally {
    await context.close();
  }
}
