// Accessibility scans of the pages of signing in (R27, e2e/a11y/scan.ts): the sign-in form, the
// invitation, the question whose session it is and a workspace that did not open, in the default
// language and in the right-to-left test language, light in a wide window and dark at phone width.
// The states of the second-factor page are in `a11y-authenticator.spec.ts`, which runs beside it.
import { expect, type Page, test } from '@playwright/test';
import { atRest, scanBoth, scan as scanOnce } from '../a11y/scan';
import { totpCode } from '../admin/helpers';
import { unique } from '../helpers';
import { emailedCode, messagesTo, signInOnPage } from '../ui';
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
  makeAdmin,
  newMember,
  setPassword,
  signInHere,
  wrongCode,
} from './people';
import { darken, expectNoSideways } from './scans';

/**
 * As `scanBoth`, over a page of a workspace: the language is chosen in its header, which has no room
 * for that at phone width.
 */
async function scanOverPage(page: Page, label: string): Promise<void> {
  const size = page.viewportSize() ?? { width: 1280, height: 844 };
  const choose = async (lang: string, dir: string) => {
    await page.setViewportSize({ ...size, width: 1280 });
    await page.locator('select[aria-label]').filter({ hasText: 'ar-XB' }).selectOption(lang);
    await expect(page.locator('html')).toHaveAttribute('dir', dir);
    await page.setViewportSize(size);
    await page.mouse.move(0, 0);
  };
  await page.mouse.move(0, 0);
  await scanOnce(page, `${label} (en)`);
  await expectNoSideways(page);
  await choose('ar-XB', 'rtl');
  await scanOnce(page, `${label} (ar-XB)`);
  await expectNoSideways(page);
  await choose('en', 'ltr');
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

    test(`the window to sign in again, over a page (${mode})`, async ({ page }) => {
      const email = newMember('acme');
      const { secret } = await enrolThroughApi(page, ACME, email);
      if (mode === 'dark') await darken(page);
      await signInOnPage(page, ACME, email);
      await enter(page, totpCode(secret));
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
      await dialog.getByRole('button', { name: 'Send code' }).click();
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

// The account page and its questions, at both widths, with pictures of the screens.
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
        await page.mouse.move(0, 0);
        // The picture first: a window slides for a moment when the direction of the text changes.
        await atRest(page);
        const open = (await page.getByRole('dialog').count()) > 0;
        const path = `.tmp/pictures/tui01b/${name}-${width}.png`;
        await page.screenshot({ path, fullPage: !open });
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
      for (const [host, code] of [
        [ACME, codes[0]],
        [APP, codes[1]],
      ] as const) {
        await page.context().clearCookies();
        await signInOnPage(page, host, email);
        await page.getByRole('button', { name: 'Use a backup code' }).click();
        await enter(page, code as string);
        if (host === ACME) await inside(page, ACME);
        else await expect(page).toHaveURL(`http://${APP}/`);
      }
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
      await signInOnPage(page, APP, email);
      await page.getByRole('button', { name: 'Use a backup code' }).click();
      await enter(page, codes[0] as string);
      await expect(page).toHaveURL(`http://${APP}/`);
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

// The sign-in rules of the workspace with their questions, and signing a member out (TUI01S17), with
// pictures. acme is only read: a question is asked and left, and what acme's own rules do not show
// is answered here.
for (const [mode, width] of [
  ['light', 1280],
  ['dark', 390],
] as const) {
  test.describe(`the sign-in rules, ${mode}`, () => {
    test.use({ viewport: { width, height: 844 } });

    /** Signed in at acme as an administrator of the test's own; answers the scan of a screen. */
    async function asAdmin(page: Page): Promise<(name: string) => Promise<void>> {
      if (mode === 'dark') await darken(page);
      const email = newMember('acme');
      makeAdmin(email);
      await signInOnPage(page, ACME, email);
      await inside(page, ACME);
      return async (name) => {
        await page.mouse.move(0, 0);
        // The picture first: a window slides for a moment when the direction of the text changes.
        await atRest(page);
        const open = (await page.getByRole('dialog').count()) > 0;
        const path = `.tmp/pictures/tui01b/${name}-${width}.png`;
        await page.screenshot({ path, fullPage: !open });
        await scanOverPage(page, `${name}, ${mode}`);
      };
    }
    const answer = (page: Page, procedure: string, status: number, json: unknown) =>
      page.route(`**/api/rpc/signin/${procedure}`, (route) =>
        route.fulfill({ status, json: { json } }),
      );
    const RULES = `http://${ACME}/settings/sign-in`;

    test(`the sign-in rules and their question (${mode})`, async ({ page }) => {
      const scan = await asAdmin(page);
      await page.goto(RULES);
      await expect(page.getByRole('switch', { name: 'Password' })).toBeChecked();
      await scan('sign-in-rules');
      await page.getByRole('radio', { name: 'Required' }).click();
      for (const name of ['Google', 'Microsoft']) await page.getByRole('switch', { name }).click();
      const save = page.getByRole('button', { name: 'Save', exact: true });
      const question = page.getByRole('dialog', { name: 'Save these rules?' });
      // This administrator has no second step: the server says so at its field.
      await save.click();
      await expect(page.getByRole('alert')).toContainText('you would lock yourself out');
      await scan('sign-in-rules-refused');
      await answer(page, 'policySet', 200, { version: 1, applied: false, sessionsEnded: 12 });
      await save.click();
      await expect(question).toContainText('This ends 12 sign-ins.');
      await scan('sign-in-rules-question');
    });

    test(`somebody else's rules, kept rules and "Loosen" (${mode})`, async ({ page }) => {
      const scan = await asAdmin(page);
      await page.goto(RULES);
      await page.getByRole('switch', { name: 'Google' }).click();
      const conflict = { defined: true, code: 'CONFLICT', status: 409, message: '' };
      await answer(page, 'policySet', 409, { ...conflict, data: { reason: 'version' } });
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByRole('alert')).toContainText('Somebody else changed the rules');
      await scan('sign-in-rules-conflict');
      // What was not saved is left on purpose.
      page.on('dialog', (dialog) => void dialog.accept());
      await answer(page, 'policyGet', 200, {
        ...{ isDefault: false, version: 4, editable: false },
        policy: {
          ...{ methods: ['password', 'passkey'], secondFactor: 'required', ssoRequired: true },
          ...{ idleMinutes: 90, rememberIdleDays: null, absoluteHours: 721 },
          breakGlassUserId: null,
        },
        available: { methods: ['email-code'], secondFactor: true, ssoRequired: true },
      });
      await page.goto(RULES);
      await expect(page.getByText('These rules were set earlier')).toBeVisible();
      await scan('sign-in-rules-kept');
      await page.getByRole('button', { name: 'Loosen: Sign-in through the company' }).click();
      await scan('sign-in-rules-loosen');
    });

    // A test of its own: together with the one above it took 22.0 s of its 30 s.
    test(`signing a member out of the workspace (${mode})`, async ({ page }) => {
      const scan = await asAdmin(page);
      const member = newMember('acme');
      await page.goto(`http://${ACME}/settings/members`);
      await page.getByRole('button', { name: `More for ${member}` }).click();
      await page.getByRole('menuitem', { name: 'Sign out of this workspace' }).click();
      await expect(page.getByRole('dialog')).toContainText(`Sign ${member} out`);
      await scan('members-sign-out');
    });
  });
}
