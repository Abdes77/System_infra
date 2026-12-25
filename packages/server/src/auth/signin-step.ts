// The `erp.signin_step` cookie (docs/design/part-05.md 2.10): which first factor a sign-in passed,
// carried from the first request to the second. After a correct emailed code or password the
// two-factor challenge creates no session; the session the authenticator code (or a backup code)
// then creates records the first factor from this cookie, never from the request body.
//
// The cookie holds the method, the "Stay signed in" choice, the SHA-256 of the address and an
// expiry 600 seconds ahead, signed (HMAC-SHA-256) with a key derived from `authSecret()`. It is
// `HttpOnly`, host-only (no `Domain`), `SameSite=Lax` and limited to `Path=/api/auth`. A missing,
// altered, expired or foreign cookie (another person's address) reads as none: the second step
// then means "sign in again".
//
// The same cookie carries the stay-signed-in choice across the Google and Microsoft redirect
// (design 2.10 and 4.3): `POST /sign-in/social` writes a provider step (`writeProviderStep`), whose
// method is the provider and whose address is the digest of no address (the person is not known
// before the provider answers); the callback of that provider reads it (`stepIsForProvider`). A
// provider step is never a first factor a two-factor challenge may follow, so it opens nothing but
// the choice, which only selects a limit of the session.
import { createHash, createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { AUTH_BASE_PATH } from './allow-list.ts';
// A cycle (./instance.ts reaches this file through ./signin-hooks.ts): this file reads
// `authSecret` and `secureCookies` only inside functions, never while the modules load.
import { authSecret, secureCookies } from './instance.ts';

export const STEP_COOKIE = 'erp.signin_step';
/** How long the second step may follow the first (the library's own challenge lasts as long). */
export const STEP_SECONDS = 600;
/** The cookie is sent only to the sign-in routes. */
export const STEP_PATH = AUTH_BASE_PATH;

/** The version prefix of the value; another prefix reads as no cookie. */
const VERSION = 'v1';
/** The label the signing key is derived under (HKDF-SHA-256 of `authSecret()`). */
const KEY_INFO = 'erp.signin_step/v1';

/** What the cookie carries. */
export interface SigninStep {
  /** The first factor the person passed: `email-code`, `password` (or, from T05S13, a provider). */
  method: string;
  /** The "Stay signed in" choice of the first step. */
  remember: boolean;
  /** SHA-256 (hex) of the address, trimmed and in lower case. */
  address: string;
  /** When the cookie stops counting. */
  expiresAt: Date;
}

/** The SHA-256 (hex) of an address, trimmed and in lower case. */
export function addressDigest(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase(), 'utf8').digest('hex');
}

/** The signature under the key of `label`, derived from `authSecret()`: no other label's fits. */
function sign(label: string, payload: string): string {
  const key = Buffer.from(hkdfSync('sha256', authSecret(), Buffer.alloc(0), label, 32));
  return createHmac('sha256', key).update(`${VERSION}.${payload}`).digest('base64url');
}

/**
 * A signed cookie value: `v1.<payload>.<signature>`, both base64url. `label` names the cookie and is
 * its key's label, so a value of one cookie never reads as another's. Signed, not encrypted. Also the
 * scheme of `erp.sso_state` (../sso/state.ts).
 */
export function signCookieValue(label: string, data: Record<string, unknown>): string {
  const payload = Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
  return `${VERSION}.${payload}.${sign(label, payload)}`;
}

/** What `signCookieValue` signed under `label`, or null when the value is malformed or altered. */
export function openCookieValue(
  label: string,
  value: string | null | undefined,
): Record<string, unknown> | null {
  if (typeof value !== 'string') return null;
  const parts = value.split('.');
  if (parts.length !== 3 || parts[0] !== VERSION) return null;
  const [, payload, signature] = parts as [string, string, string];
  const expected = Buffer.from(sign(label, payload), 'base64url');
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) ?? {};
  } catch {
    return null;
  }
}

/** The cookie value of a step (`signCookieValue`). */
export function encodeStep(step: SigninStep): string {
  return signCookieValue(KEY_INFO, {
    m: step.method,
    r: step.remember,
    a: step.address,
    e: Math.floor(step.expiresAt.getTime() / 1000),
  });
}

/** The step a cookie value holds, or null when it is malformed, altered or expired at `now`. */
export function decodeStep(
  value: string | null | undefined,
  now: Date = new Date(),
): SigninStep | null {
  const data = openCookieValue(KEY_INFO, value);
  if (!data) return null;
  const { m, r, a, e } = data;
  if (typeof m !== 'string' || typeof r !== 'boolean' || typeof a !== 'string') return null;
  if (typeof e !== 'number' || !Number.isFinite(e)) return null;
  const expiresAt = new Date(e * 1000);
  if (!(expiresAt.getTime() > now.getTime())) return null;
  return { method: m, remember: r, address: a, expiresAt };
}

/** The values of the cookie `name` in a `Cookie` request header, in order. */
export function cookieValues(header: string | null | undefined, name: string): string[] {
  if (!header) return [];
  const out: string[] = [];
  for (const part of header.split(';')) {
    const at = part.indexOf('=');
    if (at < 0) continue;
    if (part.slice(0, at).trim() !== name) continue;
    out.push(part.slice(at + 1).trim());
  }
  return out;
}

/** True when the request header carries a step cookie at all (valid or not). */
export function hasStepCookie(cookieHeader: string | null | undefined): boolean {
  return cookieValues(cookieHeader, STEP_COOKIE).length > 0;
}

/** The step of a request's `Cookie` header: the first value that is sound and unexpired, or null. */
export function readStep(
  cookieHeader: string | null | undefined,
  now: Date = new Date(),
): SigninStep | null {
  for (const value of cookieValues(cookieHeader, STEP_COOKIE)) {
    const step = decodeStep(value, now);
    if (step) return step;
  }
  return null;
}

/** True when the step was written for this address (a foreign step is another person's). */
export function stepIsFor(step: SigninStep, email: string | null | undefined): boolean {
  if (typeof email !== 'string' || email.trim() === '') return false;
  const expected = Buffer.from(addressDigest(email), 'utf8');
  const given = Buffer.from(step.address, 'utf8');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The address digest of a provider step: the digest of no address (no person is known yet). */
export const PROVIDER_STEP_ADDRESS = addressDigest('');

/** True when the step was written by `writeProviderStep` for this provider. */
export function stepIsForProvider(step: SigninStep, provider: string | null | undefined): boolean {
  if (typeof provider !== 'string' || provider === '' || step.method !== provider) return false;
  const expected = Buffer.from(PROVIDER_STEP_ADDRESS, 'utf8');
  const given = Buffer.from(step.address, 'utf8');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** What the writers need of the library's endpoint context. */
export interface CookieWriter {
  setCookie(
    name: string,
    value: string,
    options: {
      maxAge: number;
      path: string;
      httpOnly: boolean;
      secure: boolean;
      sameSite: 'lax';
    },
  ): unknown;
}

const attributes = (maxAge: number) => ({
  maxAge,
  path: STEP_PATH,
  httpOnly: true,
  secure: secureCookies(),
  sameSite: 'lax' as const,
});

/** Sets the step cookie on the answer; returns what it holds. */
export function writeStep(
  ctx: CookieWriter,
  input: { method: string; remember: boolean; email: string },
  now: Date = new Date(),
): SigninStep {
  const step: SigninStep = {
    method: input.method,
    remember: input.remember,
    address: addressDigest(input.email),
    expiresAt: new Date(now.getTime() + STEP_SECONDS * 1000),
  };
  ctx.setCookie(STEP_COOKIE, encodeStep(step), attributes(STEP_SECONDS));
  return step;
}

/** Sets the step cookie of a Google or Microsoft sign-in's start on the answer. */
export function writeProviderStep(
  ctx: CookieWriter,
  input: { provider: string; remember: boolean },
  now: Date = new Date(),
): SigninStep {
  return writeStep(ctx, { method: input.provider, remember: input.remember, email: '' }, now);
}

/** Expires the step cookie on the answer. */
export function clearStep(ctx: CookieWriter): void {
  ctx.setCookie(STEP_COOKIE, '', attributes(0));
}
