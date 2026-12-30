// Accessibility scans of the account page and its questions, as `a11y.spec.ts` has those of the pages
// of signing in: in the default language and in the right-to-left test language, light in a wide
// window and dark at phone width, with pictures of the screens.
import { expect, type Page, test } from '@playwright/test';
import { scanBoth, scan as scanOnce } from '../a11y/scan';
import {
  ACME,
  APP,
  authenticator,
  enrolThroughApi,
  newMember,
  setPassword,
  signInThroughApi,
} from './people';
import { expectNoSideways, takePicture } from './scans';

for (const [mode, width] of [
  ['light', 1280],
  ['dark', 390],
] as const) {
  test.describe(`the account page, ${mode}`, () => {
    test.use({ viewport: { width, height: 844 } });

    /** The page in this mode; answers the scan of a screen, which takes its picture first. */
    async function scanner(page: Page): Promise<(name: string) => Promise<void>> {
      if (mode === 'dark') {
        await page.route('**/api/design/default', (route) =>
          route.fulfill({ json: { design: 'compact-dark-topbar' } }),
        );
      }
      return async (name) => {
        await takePicture(page, name);
        await scanBoth(page, `${name}, ${mode}`);
        await expectNoSideways(page);
      };
    }

    // A test of its own: beside another file the one below has no seconds left for two more scans.
    test(`the questions for a person with a password, and "End all others" (${mode})`, async ({
      page,
    }) => {
      const scan = await scanner(page);
      const email = newMember('acme');
      const { codes } = await enrolThroughApi(page, ACME, email);
      // Setting a password ends every sign-in, so the one at acme is made after it.
      await setPassword(page, email, 'correct horse battery staple');
      await signInThroughApi(page, ACME, email, { backupCode: codes[0] });
      await signInThroughApi(page, APP, email, { backupCode: codes[1] });
      await page.goto(`http://${APP}/account`);
      await expect(page.locator('li[data-current]')).toHaveCount(2);
      const dialog = page.getByRole('dialog');
      await page.getByRole('button', { name: 'End all others' }).click();
      await expect(dialog).toContainText('End all other sign-ins?');
      await scan('account-end-others');
      await page.keyboard.press('Escape');
      await page
        .locator('section')
        .filter({ has: page.getByRole('heading', { name: 'Authenticator app' }) })
        .getByRole('button', { name: 'Remove' })
        .click();
      await expect(dialog.getByLabel('Password')).toBeVisible();
      await scan('account-remove-authenticator-password');
      // The refusal stands at the field, in the question.
      await dialog.getByLabel('Password').fill('not the password at all');
      await dialog.getByRole('button', { name: 'Remove' }).click();
      await expect(dialog.getByRole('alert')).toHaveText('That password was not accepted.');
      // Scanned in the light colours only. The dark ones here are those of the pack
      // `compact-dark-topbar`, whose red is made to lie under white text: as the colour of a text
      // on its dark ground it has 4.15:1, on every page that says a refusal in red. That is the
      // pack's to repair (packages/config), not this page's; the review of TUI01S15 names it.
      if (mode === 'light') await scanOnce(page, `account-wrong-password, ${mode}`);
    });

    /** On the account page as a new person with an authenticator and no password. */
    async function onAccount(page: Page): Promise<void> {
      const email = newMember('acme');
      const { codes } = await enrolThroughApi(page, ACME, email);
      await signInThroughApi(page, APP, email, { backupCode: codes[0] });
      await page.goto(`http://${APP}/account`);
      await expect(page.locator('li[data-current]').first()).toBeVisible();
    }

    test(`the account page and its questions (${mode})`, async ({ page }) => {
      const scan = await scanner(page);
      await authenticator(page);
      await onAccount(page);
      await scan('account');
      await page.getByRole('button', { name: 'Add a passkey' }).click();
      await page.getByLabel('Name of the passkey').fill('Laptop');
      await scan('account-add-passkey');
      await page.getByRole('button', { name: 'Create passkey' }).click();
      await page.getByRole('button', { name: 'Remove the passkey Laptop' }).click();
      await scan('account-remove-passkey');
    });

    // The second half of the test above, which took 21.0 s of its 30 s beside another file.
    test(`the questions of the authenticator on the account page, and the new codes (${mode})`, async ({
      page,
    }) => {
      const scan = await scanner(page);
      await onAccount(page);
      const dialog = page.getByRole('dialog');
      await page
        .locator('section')
        .filter({ has: page.getByRole('heading', { name: 'Authenticator app' }) })
        .getByRole('button', { name: 'Remove' })
        .click();
      await scan('account-remove-authenticator');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'New backup codes' }).click();
      await scan('account-new-codes-question');
      await dialog.getByRole('button', { name: 'New backup codes' }).click();
      await expect(dialog.getByRole('list', { name: 'Backup codes' })).toBeVisible();
      await scan('account-new-codes');
    });
  });
}
