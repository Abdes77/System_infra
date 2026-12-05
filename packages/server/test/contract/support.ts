// Shared by the frozen tests of this folder. Frozen with them.
import { withConn } from '@erp/db/testing';
import { AUTH_BASE_PATH, type AuthRouter } from '../../src/auth/index.ts';

export const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;

/** The `cookie` request header for the cookies a response sets. */
export const cookieOf = (res: Response): string =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');

/** A request to the sign-in routes as a browser on that hostname sends it. */
export function authRequest(host: string, route: string, body?: unknown, cookie = ''): Request {
  const [method, path = ''] = route.split(' ');
  const headers: Record<string, string> = { origin: `https://${host}`, cookie };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const url = `https://${host}${AUTH_BASE_PATH}${path.replace(/:\w+/g, 'x')}`;
  const sent = body === undefined ? undefined : JSON.stringify(body);
  return new Request(url, { method, headers, body: sent });
}

/** Signs in by email code through the router; `codes` holds what `sendCode` delivered. */
export async function signIn(
  router: AuthRouter,
  host: string,
  email: string,
  codes: Map<string, string>,
): Promise<{ cookie: string; userId: string; headers: Headers }> {
  const code = { email, type: 'sign-in' };
  await router.fetch(authRequest(host, 'POST /email-otp/send-verification-otp', code));
  const otp = codes.get(email);
  const res = await router.fetch(authRequest(host, 'POST /sign-in/email-otp', { email, otp }));
  if (res.status !== 200) throw new Error(`signing in as ${email} answered ${res.status}`);
  const { user } = (await res.json()) as { user: { id: string } };
  const cookie = cookieOf(res);
  return { cookie, userId: user.id, headers: new Headers({ cookie }) };
}

/** The tenants of a user's session rows ('' for none), sorted. */
export async function sessionTenants(userId: string): Promise<string[]> {
  const sessions = `select coalesce(tenant_id::text, '') as tenant from auth.session
    where user_id::text = $1 order by 1`;
  const rows = await withConn('migrator', 'platform', (c) => c.query(sessions, [userId]));
  return rows.map((r) => String(r.tenant));
}
