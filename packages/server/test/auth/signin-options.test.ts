// `GET /api/signin/options` (docs/design/part-05.md 4.5; step T05S06): what a sign-in page may
// offer, asked without a session. On a tenant host (its subdomain or a custom domain) the answer
// is that tenant's and the `workspace` parameter is ignored; on the platform address it is the
// platform's, and `workspace` names a workspace whose accepted methods are listed beside it (an
// unknown or closed one: null). Dormant and not, and the session state of the browser.
import { resolveTenant } from '@erp/db';
import { closeConnections, createTestTenant, type TestTenant, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAuth } from '../../src/auth/index.ts';
import { platformOrigin } from '../../src/auth/instance.ts';
import { platformAppHost } from '../../src/domain.ts';
import { SIGNIN_OPTIONS_PATH } from '../../src/routes/signin.ts';
import { signInAs, type TestApp, testApp } from '../../src/testing.ts';
import { sql, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const BUILT = ['password', 'passkey', 'totp'];
const KEYS = ['signin.methods', 'signin.policy'];

interface Options {
  methods: string[];
  workspaceMethods: string[] | null;
  secondFactor: 'optional' | 'required';
  remember: boolean;
  authenticator: boolean;
  platformUrl: string;
  platformDomain: string;
  workspace: { tenantId: string; host: string; name: string } | null;
  session: 'none' | 'pending' | 'full';
  sso: { id: string; name: string; protocol: string }[];
}

/** A has both keys and no row; B has neither (legacy); `closed` is closed. */
let a: TestTenant;
let b: TestTenant;
let closed: TestTenant;
let customOfA = '';
let nameOfA = '';
let nameOfB = '';
let app: TestApp;
let platform = '';

const options = async (host: string, query = '', cookie = ''): Promise<Options> => {
  const res = await app.fetch(
    new Request(`https://${host}${SIGNIN_OPTIONS_PATH}${query}`, {
      headers: { origin: `https://${host}`, ...(cookie ? { cookie } : {}) },
    }),
  );
  expect(res.status, `${host}${query}`).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-store');
  return (await res.json()) as Options;
};
const asked = (host: string) => `?workspace=${encodeURIComponent(host)}`;
const dormant = () => vi.stubEnv('SIGNIN_METHODS', '');
const awake = () => vi.stubEnv('SIGNIN_METHODS', BUILT.join(','));

beforeAll(async () => {
  [a, b, closed] = [
    await createTestTenant(),
    await createTestTenant(),
    await createTestTenant({ status: 'closed' }),
  ];
  customOfA = `${unique('signin-options')}.example.test`;
  await withConn('migrator', 'platform', (conn) =>
    conn.query(
      `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
       values ($1, $2::uuid, 'custom', 'active', now())`,
      [customOfA, a.tenantId],
    ),
  );
  nameOfA = (await resolveTenant(a.host))?.name ?? '';
  nameOfB = (await resolveTenant(b.host))?.name ?? '';
  expect(nameOfA).not.toBe('');
  const auth = createAuth({
    builtMethods: BUILT,
    tenantFeatures: async (id) => (id === a.tenantId ? KEYS : []),
  });
  app = testApp({ auth });
  platform = platformAppHost('localhost');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const common = () => ({
  platformUrl: platformOrigin(),
  platformDomain: platformAppHost('localhost'),
});

describe('on a tenant host', () => {
  it('dormant: the emailed code; the policy of the tenant; workspace is the tenant; the parameter ignored', async () => {
    dormant();
    const own = await options(a.host);
    expect(own).toEqual({
      methods: ['email-code'],
      workspaceMethods: null,
      secondFactor: 'optional',
      remember: true,
      authenticator: false,
      ...common(),
      workspace: { tenantId: a.tenantId, host: a.host, name: nameOfA },
      session: 'none',
      sso: [],
    });
    expect(await options(a.host, asked(b.host))).toEqual(own);
    // B has neither key: the legacy policy offers no "Stay signed in".
    expect(await options(b.host)).toMatchObject({
      methods: ['email-code'],
      remember: false,
      workspace: { tenantId: b.tenantId, host: b.host, name: nameOfB },
    });
  });

  it('not dormant: the deployed methods the tenant accepts, and the authenticator', async () => {
    awake();
    expect(await options(a.host, asked(b.host))).toMatchObject({
      methods: ['email-code', 'password', 'passkey'],
      workspaceMethods: null,
      authenticator: true,
      workspace: { tenantId: a.tenantId },
    });
    // Without `signin.methods` a tenant keeps the emailed code.
    expect(await options(b.host)).toMatchObject({
      methods: ['email-code'],
      authenticator: true,
      workspace: { tenantId: b.tenantId },
    });
  });

  it("a custom domain answers for its tenant, under the domain's own name", async () => {
    awake();
    expect(await options(customOfA, asked(b.host))).toMatchObject({
      methods: ['email-code', 'password', 'passkey'],
      workspaceMethods: null,
      workspace: { tenantId: a.tenantId, host: customOfA, name: nameOfA },
    });
  });
});

describe('on the platform address', () => {
  it('dormant: the emailed code; without workspace none, with workspace its methods', async () => {
    dormant();
    expect(await options(platform)).toEqual({
      methods: ['email-code'],
      workspaceMethods: null,
      secondFactor: 'optional',
      remember: false,
      authenticator: false,
      ...common(),
      workspace: null,
      session: 'none',
      sso: [],
    });
    expect(await options(platform, asked(a.host))).toMatchObject({
      methods: ['email-code'],
      workspaceMethods: ['email-code'],
      workspace: { tenantId: a.tenantId, host: a.host, name: nameOfA },
    });
  });

  it('not dormant: the deployed first factors; workspace lists what that workspace accepts', async () => {
    awake();
    const none = await options(platform);
    expect(none).toMatchObject({
      methods: ['email-code', 'password', 'passkey'],
      workspaceMethods: null,
      remember: true,
      authenticator: true,
      workspace: null,
    });
    expect(await options(platform, asked(a.host.toUpperCase()))).toMatchObject({
      methods: ['email-code', 'password', 'passkey'],
      workspaceMethods: ['email-code', 'password', 'passkey'],
      workspace: { tenantId: a.tenantId, host: a.host },
    });
    expect(await options(platform, asked(b.host))).toMatchObject({
      methods: ['email-code', 'password', 'passkey'],
      workspaceMethods: ['email-code'],
      workspace: { tenantId: b.tenantId, host: b.host, name: nameOfB },
    });
    expect(await options(platform, asked(customOfA))).toMatchObject({
      workspaceMethods: ['email-code', 'password', 'passkey'],
      workspace: { tenantId: a.tenantId, host: customOfA },
    });
  });

  it('an unknown, closed, empty or overlong workspace gives workspace null', async () => {
    awake();
    const none = await options(platform);
    for (const host of [
      `${unique('nobody')}.example.test`,
      closed.host,
      '',
      `${'a'.repeat(250)}.example.test`,
      'not a host/../x',
    ]) {
      expect(await options(platform, asked(host)), host).toEqual(none);
    }
  });
});

describe('the session of the browser', () => {
  it('none, full, pending; a session of another host counts as none', async () => {
    dormant();
    const email = `${unique('options')}@example.test`;
    const onA = await signInAs(email, a.host);
    expect((await options(a.host, '', onA.cookie)).session).toBe('full');
    expect((await options(b.host, '', onA.cookie)).session).toBe('none');
    expect((await options(platform, '', onA.cookie)).session).toBe('none');
    const onPlatform = await signInAs(email, platform);
    expect((await options(platform, '', onPlatform.cookie)).session).toBe('full');
    const token = decodeURIComponent(
      (onA.cookie.split('; ').find((c) => c.includes('session_token=')) ?? '').split('=')[1] ?? '',
    ).split('.')[0];
    await sql(`update auth.session set pending = 'second-factor' where token = $1`, [token]);
    expect((await options(a.host, '', onA.cookie)).session).toBe('pending');
  });

  it('answers exactly the keys of design 4.5, and `sso` of design part 12, 4.3', async () => {
    expect(Object.keys(await options(a.host)).sort()).toEqual(
      [
        'authenticator',
        'methods',
        'platformDomain',
        'platformUrl',
        'remember',
        'secondFactor',
        'session',
        'sso',
        'workspace',
        'workspaceMethods',
      ].sort(),
    );
  });
});
