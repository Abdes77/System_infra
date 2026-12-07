// Helpers of the sign-in tests in this folder.
import { withConn } from '@erp/db/testing';
import { AUTH_BASE_PATH } from '../../src/auth/index.ts';

export const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;

export const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** A POST to a sign-in route as a browser on that hostname sends it. */
export function post(host: string, path: string, body: unknown, cookie = ''): Request {
  return new Request(`https://${host}${AUTH_BASE_PATH}${path}`, {
    method: 'POST',
    headers: { origin: `https://${host}`, 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });
}

export function get(host: string, path: string, cookie = ''): Request {
  return new Request(`https://${host}${AUTH_BASE_PATH}${path}`, {
    headers: { origin: `https://${host}`, cookie },
  });
}

export const cookieOf = (res: Response): string =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');

/** A sendCode that keeps the last code per address. */
export function codeBox() {
  const codes = new Map<string, string>();
  return {
    codes,
    sendCode: async (m: { email: string; code: string }) => void codes.set(m.email, m.code),
  };
}
