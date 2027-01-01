// What the pages ask the server about a password. Plain `fetch`, never a query or mutation of the
// app's client, which would keep the inputs: the password lives in its field alone. An answer is
// read by its status and `code`, never by its text. Part of the sign-in pages' chunks.
import { ask, type SigninRefusal, signedIn, signinRefusal } from './api';

/** As the server's `PASSWORD_LENGTH` (packages/server/src/auth/signin-hooks.ts). */
export const PASSWORD_LENGTH = { min: 12, max: 128 };

/** Signs in with address and password; answers like `signInWithCode`. No `callbackURL`. */
export async function signInWithPassword(email: string, password: string, remember = false) {
  const headers = remember ? { 'x-erp-remember': '1' } : undefined;
  return signedIn(await ask('/api/auth/sign-in/email', { email, password }, headers));
}

/** Why a new password is not taken, in the server's own words for it. */
export type PasswordRule = 'PASSWORD_TOO_SHORT' | 'PASSWORD_TOO_LONG' | 'password_equals_address';

/**
 * The server's rules of a new password, checked in the page first: 12 to 128 characters, and not
 * the address nor its local part, letter case and surrounding spaces ignored.
 */
export function brokenRule(password: string, email: string): PasswordRule | null {
  if (password.length < PASSWORD_LENGTH.min) return 'PASSWORD_TOO_SHORT';
  if (password.length > PASSWORD_LENGTH.max) return 'PASSWORD_TOO_LONG';
  const address = email.trim().toLowerCase();
  const at = address.lastIndexOf('@');
  const given = password.trim().toLowerCase();
  const same = given === address || (at > 0 && given === address.slice(0, at));
  return same ? 'password_equals_address' : null;
}

/**
 * Asks for the code that sets a password. `sent` also for an address without an account, and for
 * any other answer but these: before the code is proven nothing may differ between two addresses.
 */
export async function requestPasswordCode(
  email: string,
): Promise<'sent' | 'wait' | 'lost' | 'method'> {
  const res = await ask('/api/auth/email-otp/request-password-reset', { email });
  if (!res) return 'lost';
  if (res.ok) return 'sent';
  const why = await signinRefusal(res);
  return why === 'wait' || why === 'lost' || why === 'method' ? why : 'sent';
}

/**
 * Sets the password with the emailed code; every session of the person ends with it. `refused`: the
 * code was not accepted, whatever the reason.
 */
export async function setPassword(
  email: string,
  otp: string,
  password: string,
): Promise<'ok' | PasswordRule | SigninRefusal> {
  const res = await ask('/api/auth/email-otp/reset-password', { email, otp, password });
  if (!res) return 'lost';
  if (res.ok) return 'ok';
  if (res.status === 400) {
    const said = await res
      .clone()
      .json()
      .catch(() => null);
    switch (said?.code) {
      case 'PASSWORD_TOO_SHORT':
      case 'PASSWORD_TOO_LONG':
      case 'password_equals_address':
        return said.code;
    }
  }
  return signinRefusal(res);
}
