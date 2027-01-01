// The staff console (TUI01S18): passkeys of a staff member, "Remove authenticator" at a member of a
// workspace, and the console's header on a phone. The authenticator is Chromium's virtual one, the
// server the real one. Every test makes its own staff member, so the two that `pnpm seed` made stay
// as they were.
//
// The server binds staff passkeys to the admin host with the port of `APP_DOMAIN`, and the local
// stack serves the console on a port of its own. The browser of this file is told that the address
// the server expects is the console, so the pages have that origin.
import { expect, type Page, test } from '@playwright/test';
import { literal, psql } from '../../tools/db/lib.mjs';
import { PORTS } from '../../tools/dev/lib.mjs';
import { browserUse } from '../../tools/e2e/browser.mjs';
import { scan } from '../a11y/scan';
import { ADMIN, firstSignInStaff, totpCode } from '../admin/helpers';
import { call, unique } from '../helpers';
import {
  authenticator,
  enrolThroughApi,
  enrolToCodes,
  GLOBEX,
  newMember,
  signInThroughApi,
} from './people';
import { expectNoSideways, scanOverPage } from './scans';

const db = { db: 'erp_e2e' };
/** The console under the origin staff passkeys are bound to; the cookies are those of `ADMIN`. */
const CONSOLE = `admin.localhost:${PORTS.clientApp}`;
const at = (path: string) => `http://${CONSOLE}${path}`;

test.use({
  launchOptions: {
    ...browserUse().launchOptions,
    args: [`--host-resolver-rules=MAP ${CONSOLE} 127.0.0.1:${PORTS.adminApp}`],
  },
});
const withPasskey = (page: Page) => page.getByRole('button', { name: 'Sign in with a passkey' });
const dialog = (page: Page) => page.getByRole('dialog');
const row = (page: Page) => page.locator('[data-passkey="laptop"]');

/** A new staff member with the role `owner`, signed in for the first time, on the tenants list. */
async function newStaff(page: Page): Promise<string> {
  const email = `${unique('staff')}@staff.test`;
  psql(
    `insert into staff."user" (id, name, email, email_verified, two_factor_enabled, role_key)
     values (gen_random_uuid(), 'Passkey staff', ${literal(email)}, true, false, 'owner')`,
    db,
  );
  await firstSignInStaff(page, email);
  await page.goto(at('/tenants'));
  return email;
}

/** Makes the staff member's sign-ins too old to add or remove a passkey. */
function age(email: string): void {
  psql(
    `update staff.session set created_at = created_at - interval '16 minutes'
      where user_id = (select id from staff."user" where email = ${literal(email)})`,
    db,
  );
}

async function fromUserMenu(page: Page, item: string): Promise<void> {
  await page.locator('[data-slot="user-menu"]').click();
  await page.getByRole('menuitem', { name: item }).click();
}

/** Every control of the header is at least 44 by 44 px, and the page has one `<main>`. */
async function expectPhoneHeader(page: Page): Promise<void> {
  await expect(page.locator('main')).toHaveCount(1);
  const controls = page.locator('header').locator('button, a[href], select, input');
  // The menu button, the language switch and the user menu.
  await expect(controls).toHaveCount(3);
  for (const control of await controls.all()) {
    const box = await control.boundingBox();
    const what = await control.evaluate((el) => el.outerHTML.slice(0, 120));
    expect(box?.width, what).toBeGreaterThanOrEqual(43.9);
    expect(box?.height, what).toBeGreaterThanOrEqual(43.9);
  }
}

test('a passkey: added, signed in with, removed, and not by a sign-in too old', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await authenticator(page);
  const email = await newStaff(page);
  // Only a phone gets the taller language switch ("on a phone" below).
  expect((await page.locator('header select').boundingBox())?.height).toBeLessThan(44);
  await fromUserMenu(page, 'Your passkeys');
  await expect(page).toHaveURL(at('/passkeys'));
  await expect(page.getByText('No passkeys yet')).toBeVisible();

  await page.getByRole('button', { name: 'Add a passkey' }).click();
  await dialog(page).getByLabel('Name').fill('laptop');
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(row(page)).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('The passkey was added.');

  await fromUserMenu(page, 'Sign out');
  await expect(page).toHaveURL(at('/login'));
  await withPasskey(page).click();
  // Both steps at once: no code is asked for.
  await expect(page).toHaveURL(at('/tenants'));
  expect((await call(page, CONSOLE, 'staff.me')).status).toBe(200);

  await page.goto(at('/passkeys'));
  await expect(row(page)).toBeVisible();
  age(email);
  await page.getByRole('button', { name: 'Remove laptop' }).click();
  await dialog(page).getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Sign in again to do this.');
  await expect(row(page)).toBeVisible();
  await page.getByRole('button', { name: 'Sign in again' }).click();
  await expect(page).toHaveURL(at('/login?next=passkeys'));
  expect((await call(page, CONSOLE, 'staff.me')).status).toBe(401);
  await withPasskey(page).click();
  await expect(page).toHaveURL(at('/passkeys'));

  await page.getByRole('button', { name: 'Remove laptop' }).click();
  await dialog(page).getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('The passkey was removed.');
  await expect(page.getByText('No passkeys yet')).toBeVisible();

  // The browser still offers it; the server no longer takes it.
  await fromUserMenu(page, 'Sign out');
  await withPasskey(page).click();
  await expect(page.getByRole('alert')).toContainText('The sign-in with a passkey did not work.');
  expect((await call(page, CONSOLE, 'staff.me')).status).toBe(401);
});

test('"Remove authenticator" ends the member\'s open page, and they set one up anew', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const email = newMember('globex');
  const member = await (await browser.newContext()).newPage();
  const { secret } = await enrolThroughApi(member, GLOBEX, email);
  await signInThroughApi(member, GLOBEX, email, { secret });
  await member.goto(`http://${GLOBEX}/`);
  expect((await call(member, GLOBEX, 'me.get')).status).toBe(200);

  await newStaff(page);
  const tenantId = psql(
    `select tenant_id from platform.tenant_domains where hostname = 'globex.ws.localhost'`,
    db,
  ).trim();
  await page.goto(at(`/tenants/${tenantId}?tab=members`));
  const remove = page.getByRole('button', { name: `Remove authenticator of ${email}` });
  await remove.click();
  await expect(dialog(page)).toContainText(`(${email}) is a member of Globex`);
  await expect(dialog(page)).toContainText('Check first that it is really this person.');
  await scan(page, 'the question before an authenticator is removed');
  await dialog(page).getByRole('button', { name: 'Remove authenticator' }).click();
  await expect(page.getByRole('status')).toContainText('Removed.');

  await member.reload();
  await expect(member).toHaveURL(new RegExp(`^http://${GLOBEX}/login`));
  expect((await call(member, GLOBEX, 'me.get')).status).toBe(401);

  await remove.click();
  await dialog(page).getByRole('button', { name: 'Remove authenticator' }).click();
  await expect(page.getByRole('status')).toContainText('Had none.');

  await member.context().clearCookies();
  const fresh = await enrolToCodes(member, email);
  expect(fresh).not.toBe(secret);
  expect(totpCode(fresh)).toMatch(/^\d{6}$/);
  await member.context().close();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the header is 44 px in both directions, and the passkeys page scans clean', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await authenticator(page);
    await newStaff(page);
    await page.goto(at('/passkeys'));
    await expect(page.getByText('No passkeys yet')).toBeVisible();
    await expectPhoneHeader(page);
    const language = page.locator('header select');
    await language.selectOption('ar-XB');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectPhoneHeader(page);
    await expectNoSideways(page);
    await language.selectOption('en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

    await page.getByRole('button', { name: 'Add a passkey' }).click();
    await dialog(page).getByLabel('Name').fill('laptop');
    await scan(page, 'the form that adds a staff passkey');
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await expect(row(page)).toBeVisible();
    await scanOverPage(page, 'staff passkeys');
    await page.getByRole('button', { name: 'Remove laptop' }).click();
    await expect(dialog(page)).toContainText('Remove this passkey?');
    await scan(page, 'the question before a staff passkey is removed');
  });
});
