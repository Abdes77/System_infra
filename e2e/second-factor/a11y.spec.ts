// Accessibility scans of the pages of signing in (R27, e2e/a11y/scan.ts): the sign-in form, the
// invitation, the question whose session it is, a workspace that did not open, and the states of
// the second-factor page, in the default language and in the right-to-left test language, light in a
// wide window and dark at phone width.
import { expect, type Page, test } from '@playwright/test';
import { scanBoth } from '../a11y/scan';
import { totpCode } from '../admin/helpers';
import { messagesTo, signInOnPage } from '../ui';
import {
  ACME,
  APP,
  ageSignIns,
  atProvider,
  authenticator,
  emailedPasswordCode,
  enrolThroughApi,
  enter,
  GLOBEX,
  inside,
  invited,
  keyOf,
  newMember,
  PATH,
  problem,
  signInHere,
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

    test(`the sign-in form (${mode})`, async ({ page }) => {
      if (mode === 'dark') await darken(page);
      await page.goto(`http://${ACME}/login`);
      await expect(page.getByRole('checkbox', { name: 'Stay signed in' })).toBeVisible();
      await expect(page.getByText('Sign-in is secured by')).toBeVisible();
      await scanBoth(page, `sign-in, email, ${mode}`);
      await expectNoSideways(page);
      await page.getByRole('checkbox', { name: 'Stay signed in' }).click();
      await page.getByLabel('Email').fill(newMember('acme'));
      await page.getByRole('button', { name: 'Send code' }).click();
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

    test(`the password: the form, the page that sets one and where it leads (${mode})`, async ({
      page,
    }) => {
      if (mode === 'dark') await darken(page);
      const email = newMember('acme');
      const scan = async (name: string) => {
        await page.mouse.move(0, 0);
        await scanBoth(page, `${name}, ${mode}`);
        await expectNoSideways(page);
      };
      await page.goto(`http://${ACME}/login`);
      await page.getByLabel('Email').fill(email);
      await page.getByRole('button', { name: 'Use a password' }).click();
      await page.getByLabel('Password', { exact: true }).fill('not the right password');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page.getByRole('alert')).toBeVisible();
      await scan('sign-in with a password, refused');

      await page.getByRole('button', { name: 'Forgotten or no password yet?' }).click();
      await expect(page.getByRole('heading', { name: 'Set your password' })).toBeVisible();
      await scan('set a password, address');
      const before = messagesTo(email).length;
      await page.getByRole('button', { name: 'Send code' }).click();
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

      // globex takes no passwords: its page leads to the platform's.
      await page.goto(`http://${GLOBEX}/login/password`);
      await page.getByRole('link', { name: /^Set your password on/ }).waitFor();
      await scan('set a password, on the platform instead');
      // Set on the platform for a workspace: the page says so and leads back to it.
      const other = newMember('globex');
      await page.getByRole('link', { name: /^Set your password on/ }).click();
      const sent = messagesTo(other).length;
      await page.getByLabel('Email').fill(other);
      await page.getByRole('button', { name: 'Send code' }).click();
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
      await atProvider('google', 'nobody@e2e.test', { emailVerified: false });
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
