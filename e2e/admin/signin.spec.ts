// The staff sign-in screens of the admin app (step S071): the email code, then the authenticator
// code of the seeded `owner@staff.test`; a first sign-in shows the enrolment QR code.
import { expect, test } from '@playwright/test';
import { literal, psql } from '../../tools/db/lib.mjs';
import { call, unique } from '../helpers';
import { messagesTo } from '../ui';
import { ADMIN, emailStep, firstSignInStaff, STAFF, signInStaff, totpCode } from './helpers';

test('a visitor without a session is sent to the sign-in page', async ({ page }) => {
  await page.goto(`http://${ADMIN}/tenants`);
  await expect(page).toHaveURL(`http://${ADMIN}/login`);
  await page.goto(`http://${ADMIN}/`);
  await expect(page).toHaveURL(`http://${ADMIN}/login`);
});

test('the owner signs in with the email code and the authenticator code', async ({ page }) => {
  await emailStep(page, STAFF.owner.email);
  await page.getByLabel('Authenticator code').fill(totpCode(STAFF.owner.totpSecret));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(`http://${ADMIN}/tenants`);
  const nav = page.locator('[data-slot="sidebar"]').first();
  await expect(nav.getByRole('link', { name: 'Tenants' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Templates' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Upgrades' })).toBeVisible();
  expect((await call(page, ADMIN, 'staff.me')).data).toMatchObject({ roleKey: 'owner' });

  // Signing out ends the session.
  await page.locator('[data-slot="user-menu"]').click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(`http://${ADMIN}/login`);
  expect((await call(page, ADMIN, 'staff.me')).status).toBe(401);
});

test('a sign-out without an answer says so, and the button asks again', async ({ page }) => {
  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/tenants`);
  await page.route('**/api/auth/sign-out', (route) => route.abort());
  await page.locator('[data-slot="user-menu"]').click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'You may still be signed in' })).toBeVisible();
  await expect(page.locator('[data-slot="sidebar"]')).toHaveCount(0);
  expect((await call(page, ADMIN, 'staff.me')).status).toBe(200);
  await page.unroute('**/api/auth/sign-out');
  await page.getByRole('button', { name: 'Sign out again' }).click();
  await expect(page).toHaveURL(`http://${ADMIN}/login`);
  expect((await call(page, ADMIN, 'staff.me')).status).toBe(401);
});

test('a wrong authenticator code is refused and leaves no session', async ({ page }) => {
  await emailStep(page, STAFF.support.email);
  const right = totpCode(STAFF.support.totpSecret);
  const wrong = right === '000000' ? '000001' : '000000';
  await page.getByLabel('Authenticator code').fill(wrong);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('not accepted');
  await expect(page).toHaveURL(`http://${ADMIN}/login`);
  expect((await call(page, ADMIN, 'staff.me')).status).toBe(401);
});

test('a first sign-in shows the QR code, and the first code finishes the enrolment', async ({
  page,
}) => {
  const email = `${unique('new')}@staff.test`;
  psql(
    `insert into staff."user" (id, name, email, email_verified, two_factor_enabled, role_key)
     values (gen_random_uuid(), 'New staff', ${literal(email)}, true, false, 'support')`,
    { db: 'erp_e2e' },
  );
  await emailStep(page, email);
  const qr = page.getByRole('img', { name: 'QR code for your authenticator app' });
  await expect(qr).toBeVisible();
  const secret = (await page.locator('[data-slot="enrol-key"]').textContent())?.trim() ?? '';
  expect(secret).toMatch(/^[A-Z2-7]{16,}$/);
  await page.getByLabel('Authenticator code').fill(totpCode(secret));
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page).toHaveURL(`http://${ADMIN}/tenants`);
  expect((await call(page, ADMIN, 'staff.me')).data).toMatchObject({ roleKey: 'support' });
});

test('when the time to set up an authenticator is over, a colleague opens it again', async ({
  page,
  browser,
}) => {
  const name = unique('late');
  const email = `${name}@staff.test`;
  psql(
    `insert into staff."user" (id, name, email, email_verified, two_factor_enabled, role_key, enrol_until)
     values (gen_random_uuid(), ${literal(name)}, ${literal(email)}, true, false, 'support',
             now() - interval '1 day')`,
    { db: 'erp_e2e' },
  );
  await emailStep(page, email);
  await expect(page.getByRole('alert')).toContainText(
    'The time to set up your authenticator is over.',
  );
  await expect(page).toHaveURL(`http://${ADMIN}/login`);
  expect((await call(page, ADMIN, 'staff.me')).status).toBe(401);

  const context = await browser.newContext();
  try {
    const owner = await context.newPage();
    await signInStaff(owner, 'owner');
    await owner.goto(`http://${ADMIN}/staff/users`);
    const row = owner.locator(`[data-user="${email}"]`);
    await expect(row).toContainText('Not set up in time');
    await row.getByRole('button', { name: `Open setup again ${name}` }).click();
    await expect(row).toContainText('Not yet');
    await expect(row.getByRole('button', { name: /^Open setup again/ })).toHaveCount(0);
  } finally {
    await context.close();
  }

  await firstSignInStaff(page, email);
  expect((await call(page, ADMIN, 'staff.me')).data).toMatchObject({ roleKey: 'support' });
});
