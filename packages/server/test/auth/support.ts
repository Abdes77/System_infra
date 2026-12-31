// Helpers of the sign-in tests in this folder.

import { authDb } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { AUTH_BASE_PATH, authRouter } from '../../src/auth/index.ts';
import { forgetCount } from '../../src/auth/rate-limit.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { clientAddresses } from '../support/client-address.ts';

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

const freshAddress = clientAddresses('others');

/**
 * `signInAs` as it reaches a deployment, for the cases that take one's settings: the host's proxy
 * names the client, and the sign-ins of one person lie an hour apart. The limits themselves, which
 * a local run leaves out for a request without an address, are test/security/C-1 and F-03.
 */
export async function signInAtDeployment(email: string, host: string): Promise<TestSession> {
  await forgetCount(authDb(), 'auth', `otp-email:${email.toLowerCase()}`);
  const address = freshAddress();
  return signInAs(email, host, {
    ...testApp(),
    fetch: (sent) => {
      const headers = new Headers(sent.headers);
      headers.set('x-forwarded-for', address);
      return authRouter().fetch(new Request(sent, { headers }));
    },
  });
}
