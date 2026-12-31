// The router's three conditions (docs/design/part-05.md 4.4, docs/contracts/tenancy.md §7.1): a
// request reaches the sign-in library only when (a) its method and exact path are allowed, (b) the
// route is not of the platform address only or the host is the platform address, and (c) the
// route's sign-in method is switched on and, on a tenant host, in that tenant's effective policy.
// Every allowed route on a tenant subdomain, a custom domain and the platform address: dormant,
// then with each method switched on. A method counts as built only through the instance's seam
// (`createAuth({ builtMethods })`), never by changing `BUILT_METHODS` and never by mocking a
// module. The library itself is replaced by a spy here: these cases decide only whether it is
// reached (the frozen contract test and the sign-in suites call the real one).
import { closeConnections, createTestTenant, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AUTH_ALLOWED, type AuthRoute } from '../../src/auth/allow-list.ts';
import { type AuthDeps, authRouter, type ClientAuth, createAuth } from '../../src/auth/index.ts';
import { BUILT_METHODS, SWITCHABLE_METHODS } from '../../src/auth/signin-methods.ts';
import { platformAppHost } from '../../src/domain.ts';
import { unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** The routes of today: open on every host, whatever is switched on. */
const TODAY = [
  'POST /email-otp/send-verification-otp',
  'POST /sign-in/email-otp',
  'GET /get-session',
  'POST /sign-out',
  'POST /organization/accept-invitation',
  'POST /stripe/webhook',
];
const CODE_ROUTES = ['POST /email-otp/send-verification-otp', 'POST /sign-in/email-otp'];

/** The routes each method opens (design 4.4), written out here rather than read from the source. */
const OPENS: Record<string, string[]> = {
  password: [
    'POST /sign-in/email',
    'POST /email-otp/request-password-reset',
    'POST /email-otp/reset-password',
  ],
  totp: [
    'POST /two-factor/enable',
    'POST /two-factor/verify-totp',
    'POST /two-factor/verify-backup-code',
    'POST /two-factor/disable',
    'POST /two-factor/generate-backup-codes',
  ],
  passkey: [
    'GET /passkey/generate-authenticate-options',
    'POST /passkey/verify-authentication',
    'GET /passkey/generate-register-options',
    'POST /passkey/verify-registration',
    'POST /passkey/delete-passkey',
  ],
  google: ['POST /sign-in/social', 'GET /callback/google'],
  microsoft: ['POST /sign-in/social', 'GET /callback/microsoft'],
};
const PLATFORM_ONLY = new Set([
  'POST /two-factor/disable',
  'POST /two-factor/generate-backup-codes',
  ...OPENS.passkey,
  'POST /sign-in/social',
  'GET /callback/google',
  'GET /callback/microsoft',
]);
/** The methods a tenant's policy can hold; `totp` is a second factor, decided by the switch alone. */
const FIRST_FACTORS = new Set(['password', 'passkey', 'google', 'microsoft']);
const METHODS = Object.keys(OPENS);
const NEW = Object.values(OPENS).flat();

/** The settings that switch `method` on (the providers also need their client id and secret). */
function switchOn(method: string): void {
  vi.stubEnv('SIGNIN_METHODS', method);
  if (method === 'google' || method === 'microsoft') {
    const prefix = method.toUpperCase();
    vi.stubEnv(`${prefix}_CLIENT_ID`, `routes-${method}`);
    vi.stubEnv(`${prefix}_CLIENT_SECRET`, `routes-${method}-secret`);
  }
}

/** A request to a sign-in route as a browser on `host` sends it. */
function requestTo(host: string, route: string): Request {
  const [method = 'GET', path = ''] = route.split(' ');
  const headers: Record<string, string> = { origin: `https://${host}` };
  if (method === 'POST') headers['content-type'] = 'application/json';
  return new Request(`https://${host}/api/auth${path}`, {
    method,
    headers,
    ...(method === 'POST' ? { body: '{}' } : {}),
  });
}

/** An instance whose library is a spy that answers 200: the router's decision is what is seen. */
function spiedInstance(deps: AuthDeps) {
  const auth = createAuth(deps);
  const reached = vi.spyOn(auth, 'handler').mockImplementation(async () => new Response('{}'));
  return { auth, reached, router: authRouter(auth) };
}

/** Whether a request reached the library: answered by the spy, never by the router's 404. */
async function reaches(
  instance: { router: ReturnType<typeof authRouter>; reached: { mock: { calls: unknown[] } } },
  host: string,
  route: string,
): Promise<boolean> {
  const before = instance.reached.mock.calls.length;
  const res = await instance.router.fetch(requestTo(host, route));
  const called = instance.reached.mock.calls.length > before;
  if (called) expect(res.status, `${route} on ${host}`).toBe(200);
  else expect(res.status, `${route} on ${host}`).toBe(404);
  return called;
}

type Tenant = Awaited<ReturnType<typeof createTestTenant>>;

async function insertPolicy(tenant: Tenant, methods: string): Promise<void> {
  await withConn('migrator', tenant.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    await c.query(
      `insert into tenant.signin_policy
         (tenant_id, methods, second_factor, idle_minutes, remember_idle_days, absolute_hours)
       values ($1::uuid, $2::text[], 'optional', 60, 7, 48)`,
      [tenant.tenantId, methods],
    );
    await c.query('commit');
  });
}

let a: Tenant;
let b: Tenant;
let c: Tenant;
let customOfA = '';
const appHost = () => platformAppHost('localhost');
/** A offers the methods (`signin.methods`), B has neither key (legacy), C keeps only a password. */
const features = async (tenantId: string): Promise<readonly string[]> => {
  if (tenantId === a.tenantId) return ['signin.methods'];
  if (tenantId === c.tenantId) return ['signin.methods', 'signin.policy'];
  return [];
};

beforeAll(async () => {
  [a, b, c] = [await createTestTenant(), await createTestTenant(), await createTestTenant()];
  customOfA = `${unique('signin-routes')}.example.test`;
  await withConn('migrator', 'platform', (conn) =>
    conn.query(
      `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
       values ($1, $2::uuid, 'custom', 'active', now())`,
      [customOfA, a.tenantId],
    ),
  );
  await insertPolicy(c, '{password}');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('the seam', () => {
  it('the release builds only known methods; an instance can name its own', () => {
    expect(BUILT_METHODS.filter((m) => !SWITCHABLE_METHODS.includes(m))).toEqual([]);
    expect(BUILT_METHODS.filter((m) => !METHODS.includes(m))).toEqual([]);
    expect([...AUTH_ALLOWED].sort()).toEqual([...TODAY, ...new Set(NEW)].sort());
  });
});

describe('dormant: only the routes of today reach the library', () => {
  // "Nothing built" is passed through the seam (`builtMethods: []`), never read from BUILT_METHODS;
  // "nothing switched on" runs on the default instance and on one with every method built.
  it.each([
    ['nothing switched on', '', [undefined, METHODS]],
    ['every method switched on, none built', 'password,passkey,google,microsoft,totp', [[]]],
  ] as const)('%s', async (_, methods, builts) => {
    for (const built of builts) {
      // Built before the switch is set: no provider is configured, nothing outside is fetched.
      const instance = spiedInstance({
        tenantFeatures: features,
        ...(built === undefined ? {} : { builtMethods: built }),
      });
      vi.stubEnv('SIGNIN_METHODS', methods);
      for (const p of ['GOOGLE', 'MICROSOFT']) {
        vi.stubEnv(`${p}_CLIENT_ID`, 'x');
        vi.stubEnv(`${p}_CLIENT_SECRET`, 'y');
      }
      for (const host of [a.host, customOfA, appHost(), b.host, c.host]) {
        for (const route of TODAY) expect(await reaches(instance, host, route), route).toBe(true);
        for (const route of NEW) expect(await reaches(instance, host, route), route).toBe(false);
      }
      vi.unstubAllEnvs();
    }
  });
});

describe('each method switched on (built through the seam)', () => {
  it.each(METHODS)('%s', async (method) => {
    // Built before the switch is set: no provider is configured, nothing outside is fetched.
    const instance = spiedInstance({ builtMethods: [method], tenantFeatures: features });
    switchOn(method);
    const hosts = [
      { host: a.host, platform: false, offers: true },
      { host: customOfA, platform: false, offers: true },
      { host: appHost(), platform: true, offers: true },
      // B's policy lacks every method but the emailed code.
      { host: b.host, platform: false, offers: false },
    ];
    for (const { host, platform, offers } of hosts) {
      for (const route of TODAY) {
        expect(await reaches(instance, host, route), `${route} on ${host}`).toBe(true);
      }
      for (const route of new Set(NEW)) {
        const opened = OPENS[method]?.includes(route) ?? false;
        const hostOk = platform || !PLATFORM_ONLY.has(route);
        const policyOk = platform || !FIRST_FACTORS.has(method) || offers;
        expect(await reaches(instance, host, route), `${route} on ${host}`).toBe(
          opened && hostOk && policyOk,
        );
      }
    }
  });
});

describe('the policy of the tenant host', () => {
  it('a password route on a tenant whose policy lacks the password answers 404; where it has it, the library answers', async () => {
    const instance = spiedInstance({ builtMethods: ['password'], tenantFeatures: features });
    switchOn('password');
    for (const route of OPENS.password ?? []) {
      expect(await reaches(instance, b.host, route), `B: ${route}`).toBe(false);
      expect(await reaches(instance, a.host, route), `A: ${route}`).toBe(true);
      expect(await reaches(instance, c.host, route), `C: ${route}`).toBe(true);
    }
  });

  it("the emailed code's routes answer 404 on a tenant whose policy keeps only a password, once a password can be used", async () => {
    const dormant = spiedInstance({ builtMethods: ['password'], tenantFeatures: features });
    for (const route of CODE_ROUTES) {
      expect(await reaches(dormant, c.host, route), `dormant: ${route}`).toBe(true);
    }
    switchOn('password');
    for (const route of CODE_ROUTES) {
      expect(await reaches(dormant, c.host, route), `C: ${route}`).toBe(false);
      expect(await reaches(dormant, a.host, route), `A: ${route}`).toBe(true);
      expect(await reaches(dormant, appHost(), route), `platform: ${route}`).toBe(true);
    }
  });

  it('a second factor needs only its switch, on every host', async () => {
    const instance = spiedInstance({ builtMethods: ['totp'], tenantFeatures: features });
    switchOn('totp');
    for (const host of [a.host, b.host, c.host, customOfA]) {
      expect(await reaches(instance, host, 'POST /two-factor/verify-totp'), host).toBe(true);
    }
  });
});

describe('the callback route is never widened', () => {
  it.each(['google', 'microsoft'])(
    '%s: another letter case, an encoded letter or a trailing slash answers 404',
    async (provider) => {
      const instance = spiedInstance({ builtMethods: [provider], tenantFeatures: features });
      switchOn(provider);
      const first = provider[0] as string;
      const encoded = `%${first.charCodeAt(0).toString(16)}${provider.slice(1)}`;
      const variants = [
        `GET /callback/${first.toUpperCase()}${provider.slice(1)}`,
        `GET /callback/${provider.toUpperCase()}`,
        `GET /callback/${encoded}`,
        `GET /callback/${provider}/`,
        `GET /callback/${provider}%2F`,
        `POST /callback/${provider}`,
        `GET /CALLBACK/${provider}`,
        'GET /callback/github',
        'GET /callback/:id',
      ];
      for (const route of variants) {
        expect(await reaches(instance, appHost(), route), route).toBe(false);
      }
      expect(instance.reached).not.toHaveBeenCalled();
      expect(await reaches(instance, appHost(), `GET /callback/${provider}`)).toBe(true);
    },
  );

  it("the other provider's callback stays closed while only one is on", async () => {
    const instance = spiedInstance({ builtMethods: ['google'], tenantFeatures: features });
    switchOn('google');
    expect(await reaches(instance, appHost(), 'GET /callback/google')).toBe(true);
    expect(await reaches(instance, appHost(), 'GET /callback/microsoft')).toBe(false);
  });

  it('the platform address in another letter case or with a port is still the platform address', async () => {
    const instance = spiedInstance({ builtMethods: ['passkey'], tenantFeatures: features });
    switchOn('passkey');
    const route: AuthRoute = 'GET /passkey/generate-authenticate-options';
    expect(await reaches(instance, appHost().toUpperCase(), route)).toBe(true);
    expect(await reaches(instance, `${appHost()}:8443`, route)).toBe(true);
    expect(await reaches(instance, `x${appHost()}`, route)).toBe(false);
  });
});

describe('an instance without a built list uses BUILT_METHODS', () => {
  it('the shared default and createAuth({}) keep every new route closed', async () => {
    // With SIGNIN_METHODS unset the deployment is dormant whatever BUILT_METHODS holds.
    vi.stubEnv('SIGNIN_METHODS', undefined);
    for (const auth of [createAuth({}), createAuth({ tenantFeatures: features })] as ClientAuth[]) {
      const reached = vi.spyOn(auth, 'handler').mockImplementation(async () => new Response('{}'));
      const router = authRouter(auth);
      for (const host of [appHost(), a.host]) {
        for (const route of NEW) {
          expect((await router.fetch(requestTo(host, route))).status, `${route} on ${host}`).toBe(
            404,
          );
        }
      }
      expect(reached).not.toHaveBeenCalled();
    }
  });

  it.each(SWITCHABLE_METHODS)(
    '%s switched on: its routes open on the platform address only if BUILT_METHODS holds it',
    async (method) => {
      // Built before the switch is set: no provider is configured, nothing outside is fetched.
      const instances = [createAuth({}), createAuth({ tenantFeatures: features })] as ClientAuth[];
      switchOn(method);
      const built = BUILT_METHODS.includes(method);
      for (const auth of instances) {
        const reached = vi
          .spyOn(auth, 'handler')
          .mockImplementation(async () => new Response('{}'));
        const router = authRouter(auth);
        for (const route of new Set(NEW)) {
          const opens = built && (OPENS[method]?.includes(route) ?? false);
          const res = await router.fetch(requestTo(appHost(), route));
          expect(res.status, `${route} with ${method} on`).toBe(opens ? 200 : 404);
        }
        const expected = built ? new Set(OPENS[method] ?? []).size : 0;
        expect(reached).toHaveBeenCalledTimes(expected);
      }
    },
  );
});
