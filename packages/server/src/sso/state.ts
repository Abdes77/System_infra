// The state cookies (docs/design/part-12.md 2.18, steps T12ES07b and T12ES08): the sign-in a browser
// began at an identity provider, kept until the provider sends the browser back. It binds the answer
// to this browser, this host, one connection at one version, and what the request carried: the
// `state`, `nonce` and PKCE verifier (OpenID Connect), or the relay state and the request id (SAML).
//
// Signed as the step cookie is (`signCookieValue` of ../auth/signin-step.ts, each under a label of its
// own), `HttpOnly`, host-only, ten minutes. A missing, altered or expired cookie, or one of another
// host, reads as none.
//
// - `erp.sso_state` (OpenID Connect): `SameSite=Lax`, for the provider's redirect is a top-level GET;
//   `Path=/api/sso`, or `/` with the prefix `__Host-` of an https site.
// - `erp.sso_saml`: `SameSite=None`, for the provider's page posts to us and a `Lax` cookie stays
//   behind; `Path=/api/sso/saml`. Browsers take `None` only with `Secure`, so a plain-http local stack
//   names no `SameSite` at all.
import { normaliseHost } from '@erp/db';
import type { Context } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import { secureCookies } from '../auth/instance.ts';
import { openCookieValue, signCookieValue } from '../auth/signin-step.ts';
import { cookieValues, hostCookie } from '../middleware/host-cookie.ts';
import type { SsoProtocolName } from './connections.ts';
import type { SsoFlowState } from './protocol.ts';

export const SSO_STATE_COOKIE = 'erp.sso_state';
export const SSO_SAML_COOKIE = 'erp.sso_saml';
/** How long a person may take at the identity provider. */
export const SSO_STATE_SECONDS = 600;
/** The single sign-on routes. */
export const SSO_PATH = '/api/sso';

/** The cookie of each protocol: its name, the label its signing key is derived under, its path. */
const COOKIES: Record<SsoProtocolName, { name: string; label: string; path: string }> = {
  oidc: { name: SSO_STATE_COOKIE, label: 'erp.sso_state/v1', path: SSO_PATH },
  saml: { name: SSO_SAML_COOKIE, label: 'erp.sso_saml/v1', path: `${SSO_PATH}/saml` },
};

/** Its name here, and its path, which is `/` where the name has the prefix (../middleware/host-cookie.ts). */
export const ssoCookie = (protocol: SsoProtocolName): { name: string; path: string } => {
  const { name, path } = COOKIES[protocol];
  const secure = secureCookies();
  return { name: hostCookie(name, secure), path: secure ? '/' : path };
};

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

export const encodeSsoState = (state: SsoState, protocol: SsoProtocolName = 'oidc'): string =>
  signCookieValue(COOKIES[protocol].label, { ...state });

const isOptionalText = (value: unknown): boolean =>
  value === undefined || typeof value === 'string';

function decode(label: string, value: string, host: string): SsoState | null {
  const data = openCookieValue(label, value) as Partial<SsoState> | null;
  if (!data) return null;
  const { connectionId, version, state, next, exp } = data;
  if (typeof connectionId !== 'string' || typeof version !== 'number') return null;
  if (typeof state !== 'string' || state === '' || typeof next !== 'string') return null;
  if (!isOptionalText(data.nonce) || !isOptionalText(data.codeVerifier)) return null;
  if (!isOptionalText(data.requestId)) return null;
  if (typeof exp !== 'number' || !(exp * 1000 > Date.now())) return null;
  return data.host === normaliseHost(host) ? (data as SsoState) : null;
}

/** The state of a request's `Cookie` header: the first value that is sound and of `host`, or null. */
export function readSsoState(
  cookieHeader: string | null | undefined,
  host: string,
  protocol: SsoProtocolName = 'oidc',
): SsoState | null {
  const { label } = COOKIES[protocol];
  const { name } = ssoCookie(protocol);
  for (const value of cookieValues(cookieHeader, name)) {
    const state = decode(label, value, host);
    if (state) return state;
  }
  return null;
}

/** Sets the cookie on the answer. */
export function writeSsoState(
  c: Context,
  protocol: SsoProtocolName,
  input: Omit<SsoState, 'exp'>,
): void {
  const state: SsoState = {
    ...input,
    host: normaliseHost(input.host),
    exp: Math.floor(Date.now() / 1000) + SSO_STATE_SECONDS,
  };
  const { name, path } = ssoCookie(protocol);
  const secure = secureCookies();
  const crossSite = secure ? ({ sameSite: 'None' } as const) : {};
  setCookie(c, name, encodeSsoState(state, protocol), {
    path,
    maxAge: SSO_STATE_SECONDS,
    httpOnly: true,
    secure,
    ...(protocol === 'saml' ? crossSite : { sameSite: 'Lax' }),
  });
}

/** Expires the cookie on the answer: one answer of the provider is one try. */
export function clearSsoState(c: Context, protocol: SsoProtocolName): void {
  const { name, path } = ssoCookie(protocol);
  deleteCookie(c, name, { path, secure: secureCookies() });
}
