// Portal sessions (docs/design/part-20.md 2.7, 4.2): a session is a row of
// `tenant.portal_sessions` whose `token_hash` is the lower-case hex SHA-256 of a token of 32 random
// bytes (base64url, 43 characters) that only the cookie `erp_portal` holds. The cookie is host-only
// (no `Domain`), `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` unless the request is plain `http:`
// on `localhost` or a `*.localhost` name, and carries `Max-Age` only when the person asked to stay
// signed in and the tenant offers it. A request with the cookie runs one read (the session joined
// to its portal user) and never writes: no sliding renewal; the row's `expires_at` decides. A
// session is read only on the host it was made on (`s.host`, T20E: a new portal name needs its
// own sign-in).
import { createHash, randomBytes } from 'node:crypto';
import type { TenantDb } from '@erp/db';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { hostCookie } from '../middleware/host-cookie.ts';
import type { PortalUserInfo } from './context.ts';

/** The name of the portal's session cookie. */
export const PORTAL_COOKIE = 'erp_portal';

/** Random bytes in a session token. */
export const PORTAL_TOKEN_BYTES = 32;

/** The longest `user_agent` a session row keeps. */
export const PORTAL_USER_AGENT_MAX = 300;

/** A token as the cookie holds it: 43 base64url characters (32 bytes, no padding). */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** A new session token: 32 random bytes, base64url. */
export function newPortalToken(): string {
  return randomBytes(PORTAL_TOKEN_BYTES).toString('base64url');
}

/** The stored form of a token: lower-case hex SHA-256. */
export function portalTokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Whether a value has the shape of a session token (else it is never looked up). */
export function isPortalToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN.test(value);
}

/** The hostname a session row keeps: lower case, no port, no trailing dot. */
export function sessionHostOf(url: string): string {
  return new URL(url).hostname.toLowerCase().replace(/\.+$/, '');
}

/** A `User-Agent` header as a session row keeps it: at most 300 characters, null when absent. */
export function sessionUserAgentOf(header: string | undefined | null): string | null {
  if (header === undefined || header === null || header === '') return null;
  return header.slice(0, PORTAL_USER_AGENT_MAX);
}

/** Whether a cookie set for this request URL goes without `Secure` (plain `http` on localhost). */
export function isLocalPlainHttp(url: string): boolean {
  const { protocol, hostname } = new URL(url);
  const host = hostname.toLowerCase().replace(/\.+$/, '');
  return protocol === 'http:' && (host === 'localhost' || host.endsWith('.localhost'));
}

/** The session cookie's name for a request: with `__Host-` but on a plain-http local stack. */
export const portalCookieName = (url: string): string =>
  hostCookie(PORTAL_COOKIE, !isLocalPlainHttp(url));

/** The cookie flags of a request: host-only, `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure`. */
function cookieFlags(url: string) {
  return {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax' as const,
    secure: !isLocalPlainHttp(url),
  };
}

/**
 * Sets the session cookie on the answer. `maxAgeS` null: a browser-session cookie (no `Max-Age`);
 * a number only with "stay signed in" and the tenant's `remember_days`.
 */
export function setPortalCookie(c: Context, token: string, maxAgeS: number | null): void {
  setCookie(c, portalCookieName(c.req.url), token, {
    ...cookieFlags(c.req.url),
    ...(maxAgeS === null ? {} : { maxAge: maxAgeS }),
  });
}

/** Clears the session cookie (same flags, `Max-Age=0`). */
export function expirePortalCookie(c: Context): void {
  deleteCookie(c, portalCookieName(c.req.url), cookieFlags(c.req.url));
}

/** The session cookie's value of a request, or undefined. */
export function portalCookieOf(c: Context): string | undefined {
  return getCookie(c, portalCookieName(c.req.url));
}

/** How long a session that was read counts as proven: some of the page's own polls (30 s) long. */
const PROVEN_MS = 5 * 60_000;
const PROVEN_MAX = 10_000;
/** `<host> <token hash>` of the sessions this process has just read, with the time, oldest first. */
const proven = new Map<string, number>();

/**
 * Whether this process has just read a valid session for the token on this host (`sessionHostOf`).
 * Nothing is asked of the database, so a made-up token, or one of another company's portal, costs
 * nothing. It answers true once for each such read: a token passes the count of the sign-outs no
 * oftener than its holder has the session read anyway.
 */
export function takePortalProof(token: string | undefined, host: string): boolean {
  if (!isPortalToken(token)) return false;
  const key = `${host} ${portalTokenHash(token)}`;
  const at = proven.get(key);
  proven.delete(key);
  return at !== undefined && Math.abs(Date.now() - at) < PROVEN_MS;
}

type SessionRow = {
  id: string;
  portal_user_id: string;
  expires_at: Date;
  name: string;
  email: string;
  status: PortalUserInfo['status'];
  record_type_id: string | null;
  record_id: string | null;
  role_ids: string[];
  version: number;
};

/** The one read of a request with the cookie (design 4.2). */
const READ_SESSION = `select s.id, s.portal_user_id, s.expires_at, u.name, u.email, u.status,
    u.record_type_id, u.record_id, u.role_ids, u.version
  from tenant.portal_sessions s
  join tenant.portal_users u on u.tenant_id = s.tenant_id and u.id = s.portal_user_id
  where s.tenant_id = $1::uuid and s.token_hash = $2 and s.expires_at > now()
    and u.status = 'active'`;

/** The one read bound to a host (tenancy §6.7): the session must have been made on that host. */
const READ_SESSION_ON_HOST = `${READ_SESSION} and s.host = $3`;

/**
 * The portal user of a session token in the tenant of `db`, or null: a malformed token (no query),
 * no such session, an expired one, or a user who is not `active`. Given `host` (the request's host
 * as `sessionHostOf` gives it, the form the session row was written with), a session made on
 * another host is not found either (tenancy §6.7): every caller on a request passes it. One
 * read-only statement; never writes.
 */
export async function readPortalSession(
  db: TenantDb,
  token: string | undefined | null,
  host?: string,
): Promise<PortalUserInfo | null> {
  if (!isPortalToken(token)) return null;
  const hash = portalTokenHash(token);
  const [row] = await db.read((tx) =>
    host === undefined
      ? tx.query<SessionRow>(READ_SESSION, [tx.tenantId, hash])
      : tx.query<SessionRow>(READ_SESSION_ON_HOST, [tx.tenantId, hash, host]),
  );
  if (!row) return null;
  if (host !== undefined) {
    const key = `${host} ${hash}`;
    proven.delete(key);
    proven.set(key, Date.now());
    if (proven.size > PROVEN_MAX) proven.delete(proven.keys().next().value as string);
  }
  return {
    id: row.portal_user_id,
    name: row.name,
    email: row.email,
    status: row.status,
    recordTypeId: row.record_type_id,
    recordId: row.record_id,
    roleIds: row.role_ids,
    version: row.version,
    sessionId: row.id,
    expiresAt: new Date(row.expires_at),
  };
}
