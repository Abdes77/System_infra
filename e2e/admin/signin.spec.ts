// The staff sign-in screens of the admin app (step S071): the email code, then the authenticator
// code of the seeded `owner@staff.test`; a first sign-in shows the enrolment QR code.
import { expect, type Page, test } from '@playwright/test';
import { literal, psql } from '../../tools/db/lib.mjs';
import { call, unique } from '../helpers';
import { emailedCode, messagesTo } from '../ui';
import { ADMIN, STAFF, totpCode } from './helpers';

/** Fills in the email and the emailed code; ends on the page after the code. */
async function emailStep(page: Page, email: string): Promise<void> {
  await page.goto(`http://${ADMIN}/login`);
  const before = messagesTo(email).length;
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from your email').fill(await emailedCode(email, before));
  await page.getByRole('button', { name: 'Continue' }).click();
}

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
