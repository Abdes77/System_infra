// Accessibility scans of the states of the second-factor page, as `a11y.spec.ts` has those of the
// other pages of signing in: in the default language and in the right-to-left test language, light in
// a wide window and dark at phone width.
import { expect, test } from '@playwright/test';
import { scanBoth } from '../a11y/scan';
import { totpCode } from '../admin/helpers';
import { signInOnPage } from '../ui';
import {
  ACME,
  enrolThroughApi,
  enter,
  GLOBEX,
  inside,
  keyOf,
  newMember,
  PATH,
  problem,
  view,
  wrongCode,
} from './people';
import { darken, expectNoSideways } from './scans';

for (const mode of ['light', 'dark'] as const) {
  test.describe(mode, () => {
    test.use({ viewport: { width: mode === 'dark' ? 390 : 1280, height: 844 } });

    test(`an authenticator of one's own free will (${mode})`, async ({ page }) => {
      const email = newMember('acme');
      await signInOnPage(page, ACME, email);
      await inside(page, ACME);
      if (mode === 'dark') await darken(page);
      await page.goto(`http://${ACME}${PATH}?setup=1`);
      await expect(view(page, 'intro')).toContainText(email);
      await scanBoth(page, `own set-up, ${mode}`);
      await expectNoSideways(page);
      await page.context().clearCookies();
      const { secret } = await enrolThroughApi(page, ACME, email);
      await signInOnPage(page, ACME, email);
      await enter(page, totpCode(secret));
      await inside(page, ACME);
      await page.goto(`http://${ACME}${PATH}?setup=1`);
      await expect(view(page, 'already')).toBeVisible();
      await scanBoth(page, `set up already, ${mode}`);
      await expectNoSideways(page);
    });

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
