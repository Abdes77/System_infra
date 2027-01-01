// What the accessibility scans of signing in share: `a11y.spec.ts` (the pages of signing in),
// `a11y-authenticator.spec.ts`, `a11y-account.spec.ts` and `a11y-rules.spec.ts`, four files so that
// they run side by side.
import { expect, type Page } from '@playwright/test';
import { atRest, scan } from '../a11y/scan';

/** The workspace's fixed mode is dark: the answer the page asks for its colours, changed. */
export async function darken(page: Page): Promise<void> {
  await page.route('**/api/branding/colors', (route) =>
    route.fulfill({ json: { colors: {}, mode: 'dark' } }),
  );
}

/** Nothing of the page is wider than the window. */
export async function expectNoSideways(page: Page): Promise<void> {
  const { inner, scroll } = await page.evaluate(() => ({
    inner: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(inner);
}

/**
 * As `scanBoth`, over a page of a workspace: the language is chosen in its header, which has no room
 * for that at phone width. `rest` is for the first scan (`scan` of `e2e/a11y/scan.ts`).
 */
export async function scanOverPage(
  page: Page,
  label: string,
  rest: { leastMs?: number } = {},
): Promise<void> {
  const size = page.viewportSize() ?? { width: 1280, height: 844 };
  const choose = async (lang: string, dir: string) => {
    await page.setViewportSize({ ...size, width: 1280 });
    await page.locator('select[aria-label]').filter({ hasText: 'ar-XB' }).selectOption(lang);
    await expect(page.locator('html')).toHaveAttribute('dir', dir);
    await page.setViewportSize(size);
    await page.mouse.move(0, 0);
  };
  await page.mouse.move(0, 0);
  await scan(page, `${label} (en)`, rest);
  await expectNoSideways(page);
  await choose('ar-XB', 'rtl');
  await scan(page, `${label} (ar-XB)`);
  await expectNoSideways(page);
  await choose('en', 'ltr');
}

/** The picture of a screen at rest, taken before its scan, in `.tmp/pictures/tui01b/`. */
export async function takePicture(page: Page, name: string): Promise<void> {
  await page.mouse.move(0, 0);
  // Before the scan: a window slides for a moment when the direction of the text changes.
  await atRest(page);
  const open = (await page.getByRole('dialog').count()) > 0;
  const path = `.tmp/pictures/tui01b/${name}-${page.viewportSize()?.width}.png`;
  await page.screenshot({ path, fullPage: !open });
}
