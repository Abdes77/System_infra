// What the accessibility scans of the sign-in pages share (`a11y.spec.ts` and
// `a11y-authenticator.spec.ts`, two files so that they run side by side).
import { expect, type Page } from '@playwright/test';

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
