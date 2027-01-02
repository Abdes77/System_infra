// Accessibility scans of the pages of signing in (R27, e2e/a11y/scan.ts): the sign-in form, the
// invitation, the question whose session it is and a workspace that did not open, in the default
// language and in the right-to-left test language, light in a wide window and dark at phone width.
// The states of the second-factor page are in `a11y-authenticator.spec.ts`, the account page in
// `a11y-account.spec.ts`, the sign-in rules in `a11y-rules.spec.ts`.
import { expect, type Page, test } from '@playwright/test';
import { scanBoth } from '../a11y/scan';
import { totpCode } from '../admin/helpers';
import { apiSignIn, unique } from '../helpers';
import { emailedCode, messagesTo } from '../ui';
import {
  ACME,
  APP,
  ageSignIns,
  atProvider,
  authenticator,
  emailedPasswordCode,
  enrolThroughApi,
  GLOBEX,
  inside,
  invited,
  newMember,
  signInHere,
  signInThroughApi,
  wrongCode,
} from './people';
import { darken, expectNoSideways, scanOverPage, takePicture } from './scans';

for (const mode of ['light', 'dark'] as const) {
  test.describe(mode, () => {
    test.use({ viewport: { width: mode === 'dark' ? 390 : 1280, height: 844 } });

    test(`the sign-in form (${mode})`, async ({ page }) => {
      if (mode === 'dark') await darken(page);
      await page.goto(`http://${ACME}/login`);
      await expect(page.getByRole('checkbox', { name: 'Stay signed in' })).toBeVisible();
      await expect(page.getByText('Sign-in is secured by')).toBeVisible();
      await scanBoth(page, `sign-in, email, ${mode}`);
      await expectNoSideways(page);
      await page.getByRole('checkbox', { name: 'Stay signed in' }).click();
      await page.getByLabel('Email').fill(newMember('acme'));
      await page.getByRole('button', { name: 'Send code', exact: true }).click();
      await page.getByLabel('Code').fill('000000');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page.getByRole('alert')).toBeVisible();
      await page.mouse.move(0, 0);
      await scanBoth(page, `sign-in, code with an error, ${mode}`);
      await expectNoSideways(page);
      await page.goto(`http://${APP}/login`);
      await expect(page.getByText('Vanyre', { exact: true })).toBeVisible();
      await scanBoth(page, `sign-in on the platform, ${mode}`);
      await expectNoSideways(page);
    });

    test(`the notifications, empty and with a line (${mode})`, async ({ page }) => {
      if (mode === 'dark') await darken(page);
      const email = newMember('acme');
      await signInThroughApi(page, ACME, email);
      await page.goto(`http://${ACME}/inbox`);
      await expect(page.locator('[data-slot="notifications-empty"]')).toBeVisible();
      await takePicture(page, `inbox-empty-${mode}`);
      await scanOverPage(page, `notifications, none, ${mode}`);
      const member = await apiSignIn(email, ACME);
      expect((await member.call('notifications.test')).status).toBe(200);
      await page.reload();
      await expect(page.locator('li[data-notification]')).toHaveCount(1);
      await takePicture(page, `inbox-${mode}`);
      await scanOverPage(page, `notifications, ${mode}`);
    });

    /** The form of acme with an address and "Use a password" chosen; answers the scan of a screen. */
    async function withPassword(page: Page, email: string) {
      if (mode === 'dark') await darken(page);
      await page.goto(`http://${ACME}/login`);
      await page.getByLabel('Email').fill(email);
      await page.getByRole('button', { name: 'Use a password' }).click();
      return async (name: string) => {
        await page.mouse.move(0, 0);
        await scanBoth(page, `${name}, ${mode}`);
        await expectNoSideways(page);
      };
    }

    test(`the password: the form, and the pages where one is set (${mode})`, async ({ page }) => {
      const scan = await withPassword(page, newMember('acme'));
      await page.getByLabel('Password', { exact: true }).fill('not the right password');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page.getByRole('alert')).toBeVisible();
      await scan('sign-in with a password, refused');
      await page.getByRole('button', { name: 'Forgotten or no password yet?' }).click();
      await expect(page.getByRole('heading', { name: 'Set your password' })).toBeVisible();
      await scan('set a password, address');

      // globex takes no passwords: its page leads to the platform's.
      await page.goto(`http://${GLOBEX}/login/password`);
      await page.getByRole('link', { name: /^Set your password on/ }).waitFor();
      await scan('set a password, on the platform instead');
    });

    // The second half of the test above, which took 28.7 s of its 30 s on a slow machine.
    test(`setting a password: too short, a wrong code, and set (${mode})`, async ({ page }) => {
      const email = newMember('acme');
      const scan = await withPassword(page, email);
      await page.getByRole('button', { name: 'Forgotten or no password yet?' }).click();
      const before = messagesTo(email).length;
      await page.getByRole('button', { name: 'Send code', exact: true }).click();
      await page.getByLabel('Code').fill('000000');
      await page.getByLabel('New password', { exact: true }).fill('short');
      await page.getByRole('button', { name: 'Set password' }).click();
      await expect(page.getByRole('alert')).toBeVisible();
      await scan('set a password, too short');
      await page.getByLabel('New password', { exact: true }).fill('a long enough password');
      await page.getByRole('button', { name: 'Set password' }).click();
      await expect(page.getByRole('alert')).toContainText('code was not accepted');
      await scan('set a password, code refused');
      await page.getByLabel('Code').fill(await emailedPasswordCode(email, before));
      await page.getByRole('button', { name: 'Set password' }).click();
      await expect(page.getByRole('status')).toBeVisible();
      await scan('the password is set');
    });

    test(`the password set on the platform for a workspace, and a page without passwords (${mode})`, async ({
      page,
    }) => {
      if (mode === 'dark') await darken(page);
      const scan = async (name: string) => {
        await page.mouse.move(0, 0);
        await scanBoth(page, `${name}, ${mode}`);
        await expectNoSideways(page);
      };
      // Set on the platform for a workspace: the page says so and leads back to it.
      const other = newMember('globex');
      await page.goto(`http://${GLOBEX}/login/password`);
      await page.getByRole('link', { name: /^Set your password on/ }).click();
      const sent = messagesTo(other).length;
      await page.getByLabel('Email').fill(other);
      await page.getByRole('button', { name: 'Send code', exact: true }).click();
      await page.getByLabel('Code').fill(await emailedPasswordCode(other, sent));
      await page.getByLabel('New password', { exact: true }).fill('a long enough password');
      await page.getByRole('button', { name: 'Set password' }).click();
      await expect(page.getByRole('button', { name: 'Go to sign in' })).toBeVisible();
      await scan('the password is set for a workspace');
      // No address of this suite is without passwords both here and on the platform.
      await page.route('**/api/signin/options', (route) =>
        route.fulfill({
          json: { methods: ['email-code'], workspace: null, platformDomain: 'app.localhost' },
        }),
      );
      await page.goto(`http://${APP}/login/password`);
      await expect(page.getByText('Passwords are not used here.')).toBeVisible();
      await scan('set a password, not accepted');
    });

    test(`the window to sign in again, over a page (${mode})`, async ({ page }) => {
      const email = newMember('acme');
      const { secret } = await enrolThroughApi(page, ACME, email);
      if (mode === 'dark') await darken(page);
      await signInThroughApi(page, ACME, email, { secret });
      await page.goto(`http://${ACME}/`);
      await inside(page, ACME);
      // The page has read who is signed in: the refusal is not of the one it opens with.
      await expect(page.locator('[data-slot="user-menu"]')).toBeVisible();
      await page.waitForLoadState('networkidle');
      // Whatever this page asks next is refused; no way of signing in is left out.
      const methods = ['email-code', 'password', 'passkey', 'google', 'microsoft'];
      await page.route(
        '**/api/rpc/me/get',
        (route) =>
          route.fulfill({
            status: 403,
            json: {
              json: {
                ...{ defined: true, code: 'SIGNIN_REQUIRED', status: 403, message: '' },
                data: { reason: 'policy', methods },
              },
            },
          }),
        { times: 1 },
      );
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      const dialog = page.getByRole('dialog', { name: 'Sign in again' });
      await expect(dialog.getByRole('link', { name: 'Sign in with Google' })).toBeVisible();
      await scanOverPage(page, `sign in again, ${mode}`);
      const before = messagesTo(email).length;
      await dialog.getByRole('button', { name: 'Send code', exact: true }).click();
      await dialog.getByLabel('Code').fill(await emailedCode(email, before));
      await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
      await dialog.getByLabel('Code from the app').fill(wrongCode(secret));
      await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(dialog.getByRole('alert')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog.getByRole('button', { name: 'Leave this page' })).toBeVisible();
      await scanOverPage(page, `sign in again, closed at the code, ${mode}`);
      await dialog.getByLabel('Code from the app').fill(totpCode(secret));
      await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      if (mode === 'dark') return;
      await page.goto(`http://${ACME}/signed-in`);
      await expect(page.getByRole('status')).toContainText('Close this tab');
      await scanBoth(page, 'signed in, in a tab opened for it');
    });

    test(`the passkey, and after a refused sign-in at Google (${mode})`, async ({ page }) => {
      if (mode === 'dark') await darken(page);
      const scan = async (name: string) => {
        await page.mouse.move(0, 0);
        await scanBoth(page, `${name}, ${mode}`);
        await expectNoSideways(page);
      };
      const device = await authenticator(page);
      await device.recognises(false);
      await page.goto(`http://${APP}/login?workspace=acme.ws.localhost&method=passkey&again=1`);
      await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
      await expect(page.getByRole('status')).toBeVisible();
      await scan('a passkey, its dialog closed');
      await atProvider(page, 'google', `${unique('nobody')}@e2e.test`, { emailVerified: false });
      await page.getByRole('button', { name: 'Sign in with Google' }).click();
      await expect(page.getByRole('alert')).toContainText('has not confirmed');
      await scan('refused by Google');
      // The provider does not answer: the page that is being left.
      await page.route('**/api/auth/sign-in/social', () => {});
      await page.getByRole('button', { name: 'Sign in with Microsoft' }).click();
      await expect(page.getByRole('status')).toContainText('Taking you to Microsoft');
      await scan('on the way to Microsoft');
    });

    test(`an invitation (${mode})`, async ({ page }) => {
      if (mode === 'dark') await darken(page);
      await page.goto((await invited()).link);
      await expect(page.getByLabel('Email')).toBeVisible();
      await expect(page.getByRole('checkbox', { name: 'Stay signed in' })).toBeVisible();
      await scanBoth(page, `invitation, ${mode}`);
      await expectNoSideways(page);
      await page.goto(`http://${ACME}/accept-invitation`);
      await expect(page.getByRole('alert')).toBeVisible();
      await scanBoth(page, `invitation that failed, ${mode}`);
    });

    test(`the platform with a workspace to open (${mode})`, async ({ page }) => {
      if (mode === 'dark') {
        await page.route('**/api/design/default', (route) =>
          route.fulfill({ json: { design: 'compact-dark-topbar' } }),
        );
      }
      const email = newMember('acme');
      await page.goto(`http://${APP}/login?workspace=nobody.ws.localhost`);
      await signInHere(page, email);
      await expect(page.getByRole('alert')).toBeVisible();
      await page.mouse.move(0, 0);
      await scanBoth(page, `picker, unknown workspace, ${mode}`);
      await expectNoSideways(page);
      const acme = page.getByRole('button').filter({ hasText: 'acme.' });
      ageSignIns(email, 13);
      await acme.click();
      await expect(page.getByRole('button', { name: /^Sign in again to open/ })).toBeVisible();
      await page.mouse.move(0, 0);
      await scanBoth(page, `picker, sign-in too old, ${mode}`);
      await expectNoSideways(page);
      // No workspace of this suite refuses the emailed code: the answer is made here.
      const methods = ['password', 'passkey', 'google', 'microsoft', 'sso'];
      await page.route('**/api/rpc/tenants/handoff', (route) =>
        route.fulfill({
          status: 403,
          json: {
            json: {
              ...{ defined: true, code: 'SIGNIN_REQUIRED', status: 403, message: '' },
              data: { reason: 'policy', methods, secondFactor: false },
            },
          },
        }),
      );
      await acme.click();
      await expect(page.getByRole('button', { name: 'Sign in with a passkey' })).toBeVisible();
      await page.mouse.move(0, 0);
      await scanBoth(page, `picker, methods accepted, ${mode}`);
      await expectNoSideways(page);

      await page.goto(`http://${APP}/login?workspace=${ACME.replace(/:\d+$/, '')}`);
      await expect(page.getByRole('button', { name: `Continue as ${email}` })).toBeVisible();
      await scanBoth(page, `whose session, ${mode}`);
      await expectNoSideways(page);
    });
  });
}
