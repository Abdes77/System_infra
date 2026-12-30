// `me.get`'s `signIn` (docs/design/part-05.md 4.6; step T05S11): the methods and the time of the
// session's sign-in, and the address of the person's account page on the platform address,
// `https://app.<APP_DOMAIN>/account`, null while the deployment is dormant.
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { platformOrigin } from '../../src/auth/instance.ts';
import { platformAppHost } from '../../src/domain.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { features } from '../auth/passkey-support.ts';
import { sql, unique } from '../auth/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

interface SignIn {
  methods: string[];
  authenticatedAt: string;
  accountUrl: string | null;
}

const app = testApp();
let host = '';
let session: TestSession;

const signInOf = async (who: TestSession = session): Promise<SignIn> => {
  const answer = await app.as(who, host).call('me.get');
  expect(answer.status, JSON.stringify(answer.data)).toBe(200);
  return (answer.data as { signIn: SignIn }).signIn;
};

/** The session token a cookie carries. */
function tokenOf(who: TestSession): string {
  const part = who.cookie.split('; ').find((c) => c.includes('session_token=')) ?? '';
  return decodeURIComponent(part.slice(part.indexOf('=') + 1)).split('.')[0] ?? '';
}

/** The sign-in values of the session row behind a cookie. */
async function rowOf(who: TestSession): Promise<{ methods: string[]; authenticated_at: Date }> {
  const token = tokenOf(who);
  const [row] = await sql('select methods, authenticated_at from auth.session where token = $1', [
    token,
  ]);
  return row as { methods: string[]; authenticated_at: Date };
}

beforeAll(async () => {
  const owner = `${unique('me-signin')}@example.test`;
  const tenant = await seedTenant({
    subdomain: unique('mesignin'),
    plan: 'standard',
    users: [owner],
  });
  host = tenant.host;
  // A password session exists only where the tenant accepts the deployed methods: since T05S14b
  // (finding T05S14a F1) the request path treats any other as absent, so the case that stores
  // `password` below needs `signin.methods` on this tenant.
  await features(tenant.tenantId, ['signin.methods']);
  session = await signInAs(owner, host);
}, 60_000);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('me.get signIn', () => {
  it('dormant: the session’s methods and sign-in time, no account address', async () => {
    vi.stubEnv('SIGNIN_METHODS', '');
    const row = await rowOf(session);
    expect(await signInOf()).toEqual({
      methods: row.methods,
      authenticatedAt: new Date(row.authenticated_at).toISOString(),
      accountUrl: null,
    });
    expect(row.methods).toEqual(['email-code']);
  });

  it('with a method deployed: the account page on the platform address', async () => {
    vi.stubEnv('SIGNIN_METHODS', 'password');
    const signIn = await signInOf();
    expect(signIn.accountUrl).toBe(`${platformOrigin()}/account`);
    expect(new URL(signIn.accountUrl ?? '').host).toBe(platformAppHost('localhost'));
    expect(new URL(signIn.accountUrl ?? '').pathname).toBe('/account');
    expect(signIn.methods).toEqual(['email-code']);
  });

  it('follows the session: other methods and an older sign-in show as stored', async () => {
    vi.stubEnv('SIGNIN_METHODS', 'password,totp');
    await sql(
      `update auth.session set methods = array['password', 'totp'],
              authenticated_at = '2026-12-01T08:00:00Z'
        where token = $1`,
      [tokenOf(session)],
    );
    const signIn = await signInOf();
    expect(signIn).toEqual({
      methods: ['password', 'totp'],
      authenticatedAt: '2026-12-01T08:00:00.000Z',
      accountUrl: `${platformOrigin()}/account`,
    });
  });
});
