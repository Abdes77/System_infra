// Helpers of the admin browser tests (docs in e2e/README.md): the seeded staff members, their
// authenticator codes and `signInStaff(page, role)`, which signs one in through the staff API so
// that a test starts on a page behind the sign-in. The sign-in screens themselves are driven by
// e2e/admin/signin.spec.ts.
import { createHmac } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { watch } from '../a11y/watch';
import { browserFetch, expectLanded } from '../helpers';
import { emailedCode, messagesTo } from '../ui';

export const ADMIN = 'admin.localhost:3001';
export const CLIENT = 'localhost:3000';

/** The staff members `pnpm seed` makes, with their known authenticator secrets. */
export const STAFF = {
  owner: { email: 'owner@staff.test', totpSecret: 'ERPOWNERSTAFFTESTAUTHENTICATORAA' },
  support: { email: 'support@staff.test', totpSecret: 'ERPSUPPORTSTAFFTESTAUTHENTICATOR' },
} as const;
export type StaffRole = keyof typeof STAFF;

/** The authenticator-app code of a Base32 secret now (RFC 6238: SHA-1, six digits, 30 s). */
export function totpCode(secret: string, at: number = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of secret.replace(/[\s=]/g, '').toUpperCase()) {
    bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  }
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const hmac = createHmac('sha1', key).update(counter).digest();
  const offset = (hmac[hmac.length - 1] as number) & 0x0f;
  const value = hmac.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, '0');
}

/**
 * Signs the seeded staff member of `role` in on the admin host: the email code from the fake
 * inbox, then the authenticator code. The session cookie stays in the browser context.
 */
export async function signInStaff(page: Page, role: StaffRole): Promise<void> {
  const { email, totpSecret } = STAFF[role];
  const before = messagesTo(email).length;
  await watch(page);
  const sent = await browserFetch(page, ADMIN, '/api/auth/email-otp/send-verification-otp', {
    email,
    type: 'sign-in',
  });
  if (sent.status !== 200) throw new Error(`signInStaff: sending a code answered ${sent.status}`);
  const otp = await emailedCode(email, before);
  const first = await browserFetch(page, ADMIN, '/api/auth/sign-in/email-otp', { email, otp });
  if (first.status !== 200) throw new Error(`signInStaff: the email code answered ${first.status}`);
  const second = await browserFetch(page, ADMIN, '/api/auth/two-factor/verify-totp', {
    code: totpCode(totpSecret),
  });
  if (second.status !== 200) {
    throw new Error(`signInStaff: the authenticator code answered ${second.status}`);
  }
}

/**
 * From the open Members tab of a tenant: signs the staff member in to its workspace `host` as the
 * member `email`, with a reason. Answers the page that opens, with the support banner.
 */
export async function supportSignIn(page: Page, email: string, host: string): Promise<Page> {
  const member = page.locator(`[data-member="${email}"]`);
  await member.getByRole('button', { name: 'Sign in as' }).click();
  await page.getByLabel('Reason').fill('E2E: asked by the customer');
  const [workspace] = await Promise.all([
    page.context().waitForEvent('page'),
    page.getByRole('button', { name: 'Open workspace' }).click(),
  ]);
  await expectLanded(workspace, host, 30_000);
  await expect(workspace.locator('[data-slot="support-banner"]')).toBeVisible();
  return workspace;
}

/** Fills in the email and the emailed code on the sign-in page; ends on the page after the code. */
export async function emailStep(page: Page, email: string): Promise<void> {
  await page.goto(`http://${ADMIN}/login`);
  const before = messagesTo(email).length;
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from your email').fill(await emailedCode(email, before));
  await page.getByRole('button', { name: 'Continue' }).click();
}

/**
 * The first sign-in of a staff user without an authenticator, through the sign-in screens: the
 * email code, the enrolment (the secret shown under the QR code) and the first authenticator code.
 * Ends on the tenants list; returns the secret, for later sign-ins.
 */
export async function firstSignInStaff(page: Page, email: string): Promise<string> {
  await emailStep(page, email);
  await expect(page.getByRole('img', { name: 'QR code for your authenticator app' })).toBeVisible();
  const secret = (await page.locator('[data-slot="enrol-key"]').textContent())?.trim() ?? '';
  expect(secret).toMatch(/^[A-Z2-7]{16,}$/);
  await page.getByLabel('Authenticator code').fill(totpCode(secret));
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page).toHaveURL(`http://${ADMIN}/tenants`);
  return secret;
}
