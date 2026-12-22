// The `erp.sso_state` cookie (docs/design/part-12.md 2.18, step T12ES07b): the sign-in a browser
// began at an identity provider, kept until the provider sends the browser back. It binds the answer
// to this browser, this host, one connection at one version, and the `state`, `nonce` and PKCE
// verifier of the request.
//
// Signed as the step cookie is (`signCookieValue` of ../auth/signin-step.ts, under a label of its
// own), `HttpOnly`, host-only, `SameSite=Lax` (the provider's redirect is a top-level GET),
// `Path=/api/sso`, ten minutes. A missing, altered or expired cookie, or one of another host, reads
// as none.
import { normaliseHost } from '@erp/db';
import type { Context } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import { secureCookies } from '../auth/instance.ts';
import { cookieValues, openCookieValue, signCookieValue } from '../auth/signin-step.ts';
import type { SsoFlowState } from './protocol.ts';

export const SSO_STATE_COOKIE = 'erp.sso_state';
/** How long a person may take at the identity provider. */
export const SSO_STATE_SECONDS = 600;
/** The cookie is sent only to the single sign-on routes. */
export const SSO_PATH = '/api/sso';

/** The label the signing key is derived under. */
const LABEL = 'erp.sso_state/v1';

/** What the cookie carries. */
export interface SsoState extends SsoFlowState {
  connectionId: string;
  /** The connection's version when the sign-in began. */
  version: number;
  /** The host the sign-in began on, normalised. */
  host: string;
  /** Where the browser goes once signed in: a path the start route found safe. */
  next: string;
  /** When the cookie stops counting, in seconds. */
  exp: number;
}

export const encodeSsoState = (state: SsoState): string => signCookieValue(LABEL, { ...state });

const isOptionalText = (value: unknown): boolean =>
  value === undefined || typeof value === 'string';

function decode(value: string, host: string, now: Date): SsoState | null {
  const data = openCookieValue(LABEL, value) as Partial<SsoState> | null;
  if (!data) return null;
  const { connectionId, version, state, next, exp } = data;
  if (typeof connectionId !== 'string' || typeof version !== 'number') return null;
  if (typeof state !== 'string' || state === '' || typeof next !== 'string') return null;
  if (!isOptionalText(data.nonce) || !isOptionalText(data.codeVerifier)) return null;
  if (typeof exp !== 'number' || !(exp * 1000 > now.getTime())) return null;
  return data.host === normaliseHost(host) ? (data as SsoState) : null;
}

/** The state of a request's `Cookie` header: the first value that is sound and of `host`, or null. */
export function readSsoState(
  cookieHeader: string | null | undefined,
  host: string,
  now: Date = new Date(),
): SsoState | null {
  for (const value of cookieValues(cookieHeader, SSO_STATE_COOKIE)) {
    const state = decode(value, host, now);
    if (state) return state;
  }
  return null;
}

/** Sets the cookie on the answer. */
export function writeSsoState(
  c: Context,
  input: Omit<SsoState, 'exp'>,
  now: Date = new Date(),
): void {
  const state: SsoState = {
    ...input,
    host: normaliseHost(input.host),
    exp: Math.floor(now.getTime() / 1000) + SSO_STATE_SECONDS,
  };
  setCookie(c, SSO_STATE_COOKIE, encodeSsoState(state), {
    path: SSO_PATH,
    maxAge: SSO_STATE_SECONDS,
    httpOnly: true,
    sameSite: 'Lax',
    secure: secureCookies(),
  });
}

/** Expires the cookie on the answer: one answer of the provider is one try. */
export function clearSsoState(c: Context): void {
  deleteCookie(c, SSO_STATE_COOKIE, { path: SSO_PATH, secure: secureCookies() });
}
