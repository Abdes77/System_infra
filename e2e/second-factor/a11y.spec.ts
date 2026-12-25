// Accessibility scans of the second-factor page (R27, e2e/a11y/scan.ts): its states in the default
// language and in the right-to-left test language, light in a wide window and dark at phone width.
import { expect, type Page, test } from '@playwright/test';
import { scanBoth } from '../a11y/scan';
import { totpCode } from '../admin/helpers';
import { signInOnPage } from '../ui';
import {
  ACME,
  enrolThroughApi,
  enter,
  GLOBEX,
  keyOf,
  newMember,
  problem,
  view,
  wrongCode,
} from './people';

/** The workspace's fixed mode is dark: the answer the page asks for its colours, changed. */
async function darken(page: Page): Promise<void> {
  await page.route('**/api/branding/colors', (route) =>
    route.fulfill({ json: { colors: {}, mode: 'dark' } }),
  );
}

/** Nothing of the page is wider than the window. */
async function expectNoSideways(page: Page): Promise<void> {
  const { inner, scroll } = await page.evaluate(() => ({
    inner: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(inner);
}

for (const mode of ['light', 'dark'] as const) {
  test.describe(mode, () => {
    test.use({ viewport: { width: mode === 'dark' ? 390 : 1280, height: 844 } });

    test(`setting an authenticator up (${mode})`, async ({ page }) => {
      if (mode === 'dark') await darken(page);
      await signInOnPage(page, GLOBEX, newMember('globex'));
      await expect(view(page, 'intro')).toBeVisible();
      const root = expect(page.locator('html'));
      if (mode === 'dark') await root.toHaveClass(/(^| )dark( |$)/);
      else await root.not.toHaveClass(/(^| )dark( |$)/);
      await scanBoth(page, `intro, ${mode}`);
      await page.getByRole('button', { name: 'Set up' }).click();
      const secret = await keyOf(page);
      await scanBoth(page, `scan, ${mode}`);
      await expectNoSideways(page);
      await enter(page, totpCode(secret));
      await expect(view(page, 'codes')).toBeVisible();
      await scanBoth(page, `codes, ${mode}`);
      await expectNoSideways(page);
    });

    test(`signing in with an authenticator (${mode})`, async ({ page }) => {
      const email = newMember('acme');
      const { secret } = await enrolThroughApi(page, ACME, email);
      if (mode === 'dark') await darken(page);
      await signInOnPage(page, ACME, email);
      await expect(view(page, 'code')).toBeVisible();
      await enter(page, wrongCode(secret));
      await expect(problem(page)).toBeVisible();
      // The page at rest, as every scan: the pointer still stands on the button the page before had
      // there. (The shared button under the pointer, in the seeded teal of acme, is 4.48 to 1.)
      await page.mouse.move(0, 0);
      await scanBoth(page, `code with an error, ${mode}`);
      await page.getByRole('button', { name: 'Use a backup code' }).click();
      await expect(view(page, 'backup')).toBeVisible();
      await scanBoth(page, `backup, ${mode}`);
      await page.context().clearCookies();
      await page.getByRole('button', { name: 'Use the authenticator app' }).click();
      await enter(page, totpCode(secret));
      await expect(view(page, 'ended')).toBeVisible();
      await scanBoth(page, `ended, ${mode}`);
    });
  });
}
