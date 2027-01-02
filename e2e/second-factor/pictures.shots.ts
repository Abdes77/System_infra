// The pictures of signing in and of one's own account (TUI01, part B): every page, window and
// question, in the default language and the right-to-left test language, at 1280 and 390 px, written
// to `.tmp/pictures/tui01b/`, beside the mock-up. Each is scanned as well (R27), so every screen is
// scanned at both widths in both languages; the suite's own scans take one width per colour mode.
//   TUI01B_PICTURES=1 pnpm test:second-factor
// It is no part of the suite. A state that no person of the suite can be in is made by answering
// the call in the browser.
import { rmSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { literal, psql } from '../../tools/db/lib.mjs';
import { PORTS } from '../../tools/dev/lib.mjs';
import { browserUse } from '../../tools/e2e/browser.mjs';
import { atRest, findings } from '../a11y/scan';
import { firstSignInStaff, totpCode } from '../admin/helpers';
import { apiSignIn, call, unique } from '../helpers';
import { drawMockups } from '../pictures/pictures';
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
  invited,
  keyOf,
  makeAdmin,
  newMember,
  PATH,
  setPassword,
  signInHere,
  signInThroughApi,
  view,
  wrongCode,
} from './people';
import { darken, expectNoSideways } from './scans';

const FOLDER = '.tmp/pictures/tui01b';
const PASSWORD = 'correct horse battery staple';
const ACCOUNT = `http://${APP}/account`;
const CONSOLE = `admin.localhost:${PORTS.clientApp}`;
const HEIGHT = 844;

// The staff console under the address its passkeys are bound to (staff.spec.ts says why).
test.use({
  viewport: { width: 1280, height: HEIGHT },
  launchOptions: {
    ...browserUse().launchOptions,
    args: [`--host-resolver-rules=MAP ${CONSOLE} 127.0.0.1:${PORTS.adminApp}`],
  },
});
test.describe.configure({ timeout: 240_000 });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const dialog = (page: Page) => page.getByRole('dialog');

/** The screen as it is now in both languages at both widths: a picture and a scan of each. */
async function shoot(page: Page, name: string, langs = ['en', 'ar-XB']): Promise<void> {
  for (const lang of langs) {
    // The header of a workspace has no room for the choice of the language at phone width.
    await page.setViewportSize({ width: 1280, height: HEIGHT });
    const choice = page.locator('select').filter({ hasText: 'ar-XB' }).last();
    await choice.selectOption(lang);
    await expect(page.locator('html')).toHaveAttribute('dir', lang === 'en' ? 'ltr' : 'rtl');
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: HEIGHT });
      await page.mouse.move(0, 0);
      await atRest(page, { leastMs: 150 });
      const path = `${FOLDER}/${name}-${lang === 'en' ? 'en' : 'rtl'}-${width}.png`;
      const open = (await dialog(page).count()) > 0;
      await page.screenshot({ path, fullPage: !open });
      expect.soft(await findings(page), `${name}, ${lang}, ${width}`).toEqual([]);
      await expectNoSideways(page);
    }
  }
  await page.setViewportSize({ width: 1280, height: HEIGHT });
  if (langs.length > 1) {
    await page.locator('select').filter({ hasText: 'ar-XB' }).last().selectOption('en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  }
}

test('the mock-up', async ({ browser }) => {
  rmSync(FOLDER, { recursive: true, force: true });
  await drawMockups(browser, FOLDER, { SignIn: 'desktop' });
});

test('signing in', async ({ page }) => {
  const email = newMember('acme');
  await page.goto(`http://${ACME}/login`);
  await expect(page.getByText('Sign-in is secured by')).toBeVisible();
  await shoot(page, '01-login-workspace');
  await page.getByLabel('Email').fill(email);
  await button(page, 'Send code').click();
  await page.getByLabel('Code').fill('000000');
  await button(page, 'Sign in').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await shoot(page, '02-login-code-refused');
  await button(page, 'Use another email').click();
  await button(page, 'Use a password').click();
  await page.getByLabel('Password', { exact: true }).fill('not the right one');
  await button(page, 'Sign in').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await shoot(page, '03-login-password-refused');
  await page.goto(`http://${GLOBEX}/login`);
  await expect(page.getByLabel('Email')).toBeVisible();
  await shoot(page, '04-login-code-only');
  await page.goto(`http://${APP}/login`);
  await expect(page.getByText('Sign-in is secured by')).toBeVisible();
  await shoot(page, '05-login-platform');
  await page.goto(`http://${APP}/login?workspace=acme.ws.localhost&method=passkey&again=1`);
  await expect(button(page, 'Sign in with a passkey')).toBeVisible();
  await shoot(page, '06-login-platform-passkey');
  await atProvider(page, 'google', `${unique('nobody')}@e2e.test`, { emailVerified: false });
  await button(page, 'Sign in with Google').click();
  await expect(page.getByRole('alert')).toContainText('has not confirmed');
  await shoot(page, '07-login-refused-by-google');
  await page.route('**/api/auth/sign-in/social', () => {});
  await button(page, 'Sign in with Microsoft').click();
  await expect(page.getByRole('status')).toContainText('Taking you to Microsoft');
  await shoot(page, '08-login-on-the-way', ['en']);
});

test('the installed app', async ({ page }) => {
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (query) =>
      query.includes('standalone')
        ? ({ ...real(query), matches: true, addEventListener() {} } as MediaQueryList)
        : real(query);
  });
  await page.goto(`http://${ACME}/login`);
  await expect(page.getByText('leave the app')).toBeVisible();
  await shoot(page, '09-login-installed-app');
});

test('the password', async ({ page }) => {
  const email = newMember('globex');
  await page.goto(`http://${GLOBEX}/login/password`);
  await expect(page.getByRole('link', { name: /^Set your password on/ })).toBeVisible();
  await shoot(page, '10-password-elsewhere');
  await page.getByRole('link', { name: /^Set your password on/ }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
  await shoot(page, '11-password-address');
  const before = messagesTo(email).length;
  await page.getByLabel('Email').fill(email);
  await button(page, 'Send code').click();
  await page.getByLabel('Code').fill(await emailedPasswordCode(email, before));
  await page.getByLabel('New password', { exact: true }).fill('short');
  await button(page, 'Set password').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await shoot(page, '12-password-too-short');
  await page.getByLabel('New password', { exact: true }).fill(PASSWORD);
  await button(page, 'Set password').click();
  await expect(button(page, 'Go to sign in')).toBeVisible();
  await shoot(page, '13-password-set');
});

test('the second factor', async ({ page }) => {
  const own = newMember('acme');
  await signInThroughApi(page, ACME, own);
  await page.goto(`http://${ACME}${PATH}?setup=1`);
  await expect(view(page, 'intro')).toBeVisible();
  await shoot(page, '14-factor-own-will');

  const email = newMember('globex');
  await setPassword(page, email, PASSWORD);
  await page.context().clearCookies();
  await signInOnPage(page, GLOBEX, email);
  await expect(view(page, 'intro')).toBeVisible();
  await button(page, 'Set up').click();
  await expect(view(page, 'password')).toBeVisible();
  await shoot(page, '15-factor-password');
  await enter(page, PASSWORD);
  const secret = await keyOf(page);
  await shoot(page, '16-factor-scan');
  await enter(page, totpCode(secret));
  await expect(view(page, 'codes')).toBeVisible();
  await shoot(page, '17-factor-codes');
  await page.getByLabel('I have saved these codes').click();
  await page.context().clearCookies();
  await signInOnPage(page, GLOBEX, email);
  await enter(page, wrongCode(secret));
  await expect(page.getByRole('alert')).toBeVisible();
  await shoot(page, '18-factor-code-refused');
  await button(page, 'Use a backup code').click();
  await expect(view(page, 'backup')).toBeVisible();
  await shoot(page, '19-factor-backup');
});

test('the way into a workspace', async ({ page }) => {
  const email = newMember('acme');
  await page.goto(`http://${APP}/login?workspace=nobody.ws.localhost`);
  await signInHere(page, email);
  await expect(page.getByRole('alert')).toBeVisible();
  await shoot(page, '20-picker-unknown-workspace');
  await page.goto(`http://${APP}/login?workspace=acme.ws.localhost`);
  await expect(button(page, `Continue as ${email}`)).toBeVisible();
  await shoot(page, '21-continue-as');
  await page.goto(`http://${APP}/`);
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
  await page.getByRole('button').filter({ hasText: 'acme.' }).click();
  await expect(button(page, 'Sign in with a passkey')).toBeVisible();
  await shoot(page, '22-picker-methods');
  const { link } = await invited();
  await page.goto(link);
  await expect(page.getByLabel('Email')).toBeVisible();
  await shoot(page, '23-invitation');
  await page.route('**/api/rpc/signup/status', (route) =>
    route.fulfill({
      status: 422,
      json: {
        json: {
          ...{ defined: true, code: 'VALIDATION', status: 422, message: '' },
          data: { issues: [{ path: 'signup', code: 'self_signup_off' }] },
        },
      },
    }),
  );
  await page.goto(`http://${APP}/signup`);
  await expect(page.getByRole('alert')).toBeVisible();
  await shoot(page, '24-signup-off');
});

test('the window to sign in again', async ({ page }) => {
  const email = newMember('acme');
  makeAdmin(email);
  const { secret } = await enrolThroughApi(page, ACME, email);
  await signInThroughApi(page, ACME, email, { secret });
  await page.goto(`http://${ACME}/settings/members`);
  await page.getByLabel('Email address').fill('colleague@e2e.test');
  await page.getByRole('group', { name: 'Roles' }).getByRole('checkbox').first().click();
  await page.route(
    '**/api/rpc/members/invite',
    (route) =>
      route.fulfill({
        status: 403,
        json: {
          json: {
            ...{ defined: true, code: 'SIGNIN_REQUIRED', status: 403, message: '' },
            data: { reason: 'fresh' },
          },
        },
      }),
    { times: 1 },
  );
  await button(page, 'Send invitation').click();
  const again = page.getByRole('dialog', { name: 'Sign in again' });
  await expect(again.getByRole('link', { name: 'Sign in with Google' })).toBeVisible();
  await shoot(page, '25-again');
  const before = messagesTo(email).length;
  await again.getByRole('button', { name: 'Send code', exact: true }).click();
  await again.getByLabel('Code').fill(await emailedCode(email, before));
  await again.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(again.getByLabel('Code from the app')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(again.getByRole('button', { name: 'Leave this page' })).toBeVisible();
  await shoot(page, '26-again-code-closing');
  await again.getByLabel('Code from the app').fill(totpCode(secret));
  await again.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(again).toHaveCount(0);
  await page.goto(`http://${ACME}/signed-in`);
  await expect(page.getByRole('status')).toContainText('Close this tab');
  await shoot(page, '27-signed-in');
});

test('the account page', async ({ page }) => {
  const email = newMember('acme');
  await authenticator(page);
  const { codes } = await enrolThroughApi(page, ACME, email);
  await setPassword(page, email, PASSWORD);
  await signInThroughApi(page, ACME, email, { backupCode: codes[0] });
  await signInThroughApi(page, APP, email, { backupCode: codes[1] });
  await page.goto(ACCOUNT);
  await button(page, 'Add a passkey').click();
  await page.getByLabel('Name of the passkey').fill('Laptop');
  await shoot(page, '28-account-add-passkey');
  await button(page, 'Create passkey').click();
  await expect(page.getByText('on this device only')).toBeVisible();
  await shoot(page, '29-account');
  await button(page, 'Remove the passkey Laptop').click();
  await shoot(page, '30-account-remove-passkey');
  await page.keyboard.press('Escape');
  await button(page, 'End all others').click();
  await shoot(page, '31-account-end-others');
  await page.keyboard.press('Escape');
  await button(page, 'Remove').first().click();
  await dialog(page).getByLabel('Password').fill('not the password at all');
  await dialog(page).getByRole('button', { name: 'Remove' }).click();
  await expect(dialog(page).getByRole('alert')).toBeVisible();
  await shoot(page, '32-account-remove-authenticator');
  await page.keyboard.press('Escape');
  await button(page, 'New backup codes').click();
  await dialog(page).getByLabel('Password').fill(PASSWORD);
  await page.route('**/generate-backup-codes', (route) => route.abort(), { times: 1 });
  await dialog(page).getByRole('button', { name: 'New backup codes' }).click();
  await expect(dialog(page).getByRole('alert')).toContainText('may no longer work');
  await shoot(page, '33-account-new-codes-lost');
  await dialog(page).getByRole('button', { name: 'New backup codes' }).click();
  await expect(page.getByRole('list', { name: 'Backup codes' })).toBeVisible();
  await shoot(page, '34-account-new-codes');
});

test('the sign-in rules, and a member signed out', async ({ page }) => {
  const email = newMember('acme');
  makeAdmin(email);
  await signInThroughApi(page, ACME, email);
  const rules = `http://${ACME}/settings/sign-in`;
  const answer = (procedure: string, status: number, json: unknown) =>
    page.route(`**/api/rpc/signin/${procedure}`, (r) => r.fulfill({ status, json: { json } }));
  await page.goto(rules);
  await expect(page.getByRole('switch', { name: 'Password' })).toBeChecked();
  await shoot(page, '35-rules');
  for (const name of ['Google', 'Microsoft']) await page.getByRole('switch', { name }).click();
  await page.getByRole('radio', { name: 'Required' }).click();
  await answer('policySet', 200, { version: 1, applied: false, sessionsEnded: 12 });
  await button(page, 'Save').click();
  await expect(dialog(page)).toContainText('This ends 12 sign-ins.');
  await shoot(page, '36-rules-question');
  await page.keyboard.press('Escape');
  const conflict = { defined: true, code: 'CONFLICT', status: 409, message: '' };
  await answer('policySet', 409, { ...conflict, data: { reason: 'version' } });
  await button(page, 'Save').click();
  await expect(page.getByRole('alert')).toContainText('Somebody else changed the rules');
  await shoot(page, '37-rules-conflict');
  page.on('dialog', (asked) => void asked.accept());
  await answer('policyGet', 200, {
    ...{ isDefault: false, version: 4, editable: false },
    policy: {
      ...{ methods: ['password', 'passkey'], secondFactor: 'required', ssoRequired: true },
      ...{ idleMinutes: 90, rememberIdleDays: null, absoluteHours: 721, breakGlassUserId: null },
    },
    available: { methods: ['email-code'], secondFactor: true, ssoRequired: true },
  });
  await page.goto(rules);
  await expect(page.getByText('These rules were set earlier')).toBeVisible();
  await shoot(page, '38-rules-kept');
  await button(page, 'Loosen: Sign-in through the company').click();
  await shoot(page, '39-rules-loosen');
  const member = newMember('acme');
  await page.goto(`http://${ACME}/settings/members`);
  await button(page, `More for ${member}`).click();
  await page.getByRole('menuitem', { name: 'Sign out of this workspace' }).click();
  await shoot(page, '40-member-sign-out');
});

test('the notifications, and the user menu', async ({ page }) => {
  const email = newMember('acme');
  await signInThroughApi(page, ACME, email);
  await page.goto(`http://${ACME}/inbox`);
  await expect(page.locator('[data-slot="notifications-empty"]')).toBeVisible();
  await shoot(page, '41-notifications-none');
  const member = await apiSignIn(email, ACME);
  expect((await member.call('notifications.test')).status).toBe(200);
  await page.reload();
  await expect(page.locator('li[data-notification]')).toHaveCount(1);
  await shoot(page, '42-notifications');
});

test('the page of a record', async ({ page }) => {
  const email = newMember('acme');
  makeAdmin(email);
  await signInThroughApi(page, ACME, email);
  type Keyed = { id: string; key: string };
  const { pages, recordTypes } = (await call(page, ACME, 'config.resolved')).data.config as {
    pages: Keyed[];
    recordTypes: Keyed[];
  };
  const typeId = recordTypes.find((t) => t.key === 'deal')?.id;
  const { rows } = (await call(page, ACME, 'records.list', { typeId, limit: 1 })).data;
  const detail = pages.find((p) => p.key === 'deal_detail')?.id;
  await page.goto(`http://${ACME}/p/${detail}?item=${rows[0].id}`);
  await expect(page.locator('[data-slot="page-badge"]')).toBeVisible();
  await shoot(page, '43-record');
});

test('the staff console', async ({ page }) => {
  await authenticator(page);
  const email = `${unique('staff')}@staff.test`;
  psql(
    `insert into staff."user" (id, name, email, email_verified, two_factor_enabled, role_key)
     values (gen_random_uuid(), 'Passkey staff', ${literal(email)}, true, false, 'owner')`,
    { db: 'erp_e2e' },
  );
  await firstSignInStaff(page, email);
  await page.goto(`http://${CONSOLE}/passkeys`);
  await button(page, 'Add a passkey').click();
  await dialog(page).getByLabel('Name').fill('laptop');
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('[data-passkey="laptop"]')).toBeVisible();
  await shoot(page, '44-staff-passkeys');
  await page.goto(`http://${CONSOLE}/login`);
  const member = newMember('globex');
  const tenantId = psql(
    `select tenant_id from platform.tenant_domains where hostname = 'globex.ws.localhost'`,
    { db: 'erp_e2e' },
  ).trim();
  await page.goto(`http://${CONSOLE}/tenants/${tenantId}?tab=members`);
  await button(page, `Remove authenticator of ${member}`).click();
  await shoot(page, '45-staff-remove-authenticator');
});

test('in the dark mode of a design', async ({ page }) => {
  await darken(page);
  await page.goto(`http://${ACME}/login`);
  await expect(page.getByText('Sign-in is secured by')).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/(^| )dark( |$)/);
  await shoot(page, '46-dark-login');
  const email = newMember('acme');
  makeAdmin(email);
  await signInThroughApi(page, ACME, email);
  ageSignIns(email, 1);
  await page.goto(`http://${ACME}/settings/sign-in`);
  await expect(page.getByRole('switch', { name: 'Password' })).toBeChecked();
  await page.getByRole('switch', { name: 'Google' }).click();
  await button(page, 'Save').click();
  await expect(page.getByRole('dialog', { name: 'Sign in again' })).toBeVisible();
  await shoot(page, '47-dark-again');
});
