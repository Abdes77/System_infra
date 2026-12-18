// Frozen contract test: docs/contracts/tenancy.md §7.1 and §7.2 (R34). Lists every route the
// client sign-in instance registers and fails on one that is neither allowed nor blocked. Pins the
// allowed routes, those of the platform address only and the sign-in method of each (design
// docs/design/part-05.md 4.4); while no method is switched on, no route beyond today's answers.
import { createTestTenant, withConn } from '@erp/db/testing';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AUTH_ALLOWED,
  AUTH_BLOCKED,
  AUTH_CALLBACK_PROVIDERS,
  AUTH_PLATFORM_ONLY,
  AUTH_ROUTE_METHOD,
  type AuthRoute,
  expandRoute,
} from '../../src/auth/allow-list.ts';
import { type AuthRouter, authRouter, type ClientAuth, createAuth } from '../../src/auth/index.ts';
import { platformAppHost } from '../../src/domain.ts';
import { authRequest, signIn, unique } from './support.ts';

// §7.1. Routes of the billing plugin are classified by the billing step and not pinned here.
// Today's five (and the webhook), then those of the sign-in methods.
const TODAY = [
  'GET /get-session',
  'POST /email-otp/send-verification-otp',
  'POST /organization/accept-invitation',
  'POST /sign-in/email-otp',
  'POST /sign-out',
];
const CORE = [
  ...TODAY,
  'GET /callback/google',
  'GET /callback/microsoft',
  'GET /passkey/generate-authenticate-options',
  'GET /passkey/generate-register-options',
  'POST /email-otp/request-password-reset',
  'POST /email-otp/reset-password',
  'POST /passkey/delete-passkey',
  'POST /passkey/verify-authentication',
  'POST /passkey/verify-registration',
  'POST /sign-in/email',
  'POST /sign-in/social',
  'POST /two-factor/disable',
  'POST /two-factor/enable',
  'POST /two-factor/generate-backup-codes',
  'POST /two-factor/verify-backup-code',
  'POST /two-factor/verify-totp',
].sort();
const PLATFORM_ONLY = [
  'GET /callback/google',
  'GET /callback/microsoft',
  'GET /passkey/generate-authenticate-options',
  'GET /passkey/generate-register-options',
  'POST /passkey/delete-passkey',
  'POST /passkey/verify-authentication',
  'POST /passkey/verify-registration',
  'POST /sign-in/social',
  'POST /two-factor/disable',
  'POST /two-factor/generate-backup-codes',
];
const ROUTE_METHOD = {
  'GET /callback/google': ['google'],
  'GET /callback/microsoft': ['microsoft'],
  'GET /passkey/generate-authenticate-options': ['passkey'],
  'GET /passkey/generate-register-options': ['passkey'],
  'POST /email-otp/request-password-reset': ['password'],
  'POST /email-otp/reset-password': ['password'],
  'POST /email-otp/send-verification-otp': ['email-code'],
  'POST /passkey/delete-passkey': ['passkey'],
  'POST /passkey/verify-authentication': ['passkey'],
  'POST /passkey/verify-registration': ['passkey'],
  'POST /sign-in/email': ['password'],
  'POST /sign-in/email-otp': ['email-code'],
  'POST /sign-in/social': ['google', 'microsoft'],
  'POST /two-factor/disable': ['totp'],
  'POST /two-factor/enable': ['totp'],
  'POST /two-factor/generate-backup-codes': ['totp'],
  'POST /two-factor/verify-backup-code': ['totp'],
  'POST /two-factor/verify-totp': ['totp'],
};
const NEW = CORE.filter((r) => !TODAY.includes(r));
const billing = (route: string) => / \/(stripe|subscription)\//.test(route);
const allowed: readonly string[] = AUTH_ALLOWED;
const blocked: readonly string[] = AUTH_BLOCKED;
/** Every switch and provider setting a method needs, all on (the methods count only when built). */
const ALL_ON = {
  SIGNIN_METHODS: 'password,passkey,google,microsoft,totp',
  GOOGLE_CLIENT_ID: 'contract-google',
  GOOGLE_CLIENT_SECRET: 'contract-google-secret',
  MICROSOFT_CLIENT_ID: 'contract-microsoft',
  MICROSOFT_CLIENT_SECRET: 'contract-microsoft-secret',
};
const ALL_METHODS = ['password', 'passkey', 'google', 'microsoft', 'totp'];

describe('the client sign-in instance behind authRouter', () => {
  let auth: ClientAuth;
  let router: AuthRouter;
  let host = '';
  let customHost = '';
  let libraryCalls = () => 0;
  const codes = new Map<string, string>();
  beforeAll(async () => {
    auth = createAuth({ sendCode: async (m) => void codes.set(m.email, m.code) });
    const handler = vi.spyOn(auth, 'handler');
    libraryCalls = () => handler.mock.calls.length;
    router = authRouter(auth);
    const tenant = await createTestTenant();
    host = tenant.host;
    customHost = `${unique('custom')}.example.test`;
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
         values ($1, $2::uuid, 'custom', 'active', now())`,
        [customHost, tenant.tenantId],
      ),
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  const registeredOf = (instance: ClientAuth): string[] =>
    Object.values(instance.api)
      .filter((e) => e.path)
      .flatMap((e) => [e.options?.method ?? 'GET'].flat().map((m) => `${m} ${e.path}`));
  const registered = (): string[] => registeredOf(auth);
  /** The registered routes, the library's `GET /callback/:id` read as the routes it stands for. */
  const classified = (): string[] => registered().flatMap((r) => expandRoute(r as AuthRoute));
  const appHost = () => platformAppHost('localhost');

  it('every route the library registers is allowed or explicitly blocked (§7.1, R34)', () => {
    expect(registered().length).toBeGreaterThan(40);
    expect(classified().filter((r) => !allowed.includes(r) && !blocked.includes(r))).toEqual([]);
    expect(allowed.filter((r) => blocked.includes(r))).toEqual([]);
    // Exactly one list each, and no list names a route the library does not register.
    expect(classified().filter((r) => allowed.includes(r) && blocked.includes(r))).toEqual([]);
    expect([...allowed, ...blocked].filter((r) => !classified().includes(r))).toEqual([]);
  });

  it('GET /callback/:id stands for exactly Google and Microsoft; POST /callback/:id is blocked (§7.1)', () => {
    expect(AUTH_CALLBACK_PROVIDERS).toEqual({ 'GET /callback/:id': ['google', 'microsoft'] });
    expect(expandRoute('GET /callback/:id')).toEqual([
      'GET /callback/google',
      'GET /callback/microsoft',
    ]);
    expect(registered()).toContain('GET /callback/:id');
    expect(blocked).toContain('POST /callback/:id');
    expect(allowed).not.toContain('GET /callback/:id');
  });

  it('the allow-list is the routes of the contract, all of them registered (§7.1, R34)', () => {
    expect(allowed.filter((r) => !billing(r)).sort()).toEqual(CORE);
    expect(CORE.filter((r) => !classified().includes(r))).toEqual([]);
  });

  it('the platform-only routes and the method of each route are those of the contract (§7.1)', () => {
    expect([...AUTH_PLATFORM_ONLY].sort()).toEqual(PLATFORM_ONLY);
    expect(PLATFORM_ONLY.filter((r) => !allowed.includes(r))).toEqual([]);
    const methods = Object.fromEntries(
      Object.entries(AUTH_ROUTE_METHOD).sort(([a], [b]) => (a < b ? -1 : 1)),
    );
    expect(methods).toEqual(ROUTE_METHOD);
    expect(Object.keys(ROUTE_METHOD).filter((r) => !allowed.includes(r))).toEqual([]);
    // Every new route belongs to a method: none is open by the allow-list alone.
    expect(NEW.filter((r) => !Object.hasOwn(ROUTE_METHOD, r))).toEqual([]);
  });

  it('each new route answers 404 on every host while dormant, and with every switch on but nothing built (§7.1)', async () => {
    // "Nothing built" is passed through the seam (`builtMethods: []`), never read from the release's
    // list; dormant (`SIGNIN_METHODS` empty) runs on the shared instance and on one with every
    // method built. Each instance is built before the switches are set: no provider is configured.
    const allBuilt = createAuth({ builtMethods: ALL_METHODS });
    const noneBuilt = createAuth({ builtMethods: [] });
    const spies = [vi.spyOn(allBuilt, 'handler'), vi.spyOn(noneBuilt, 'handler')];
    const passes: [Record<string, string>, AuthRouter, string][] = [
      [{ SIGNIN_METHODS: '' }, router, 'shared'],
      [{ SIGNIN_METHODS: '' }, authRouter(allBuilt), 'every method built'],
      [ALL_ON, authRouter(noneBuilt), 'nothing built'],
    ];
    const open: string[] = [];
    for (const [env, via, name] of passes) {
      for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
      for (const at of [host, customHost, appHost()]) {
        for (const route of NEW) {
          const res = await via.fetch(
            authRequest(at, route, route.startsWith('POST') ? {} : undefined),
          );
          if (res.status !== 404) open.push(`${route} on ${at} (${name}) answered ${res.status}`);
        }
      }
      vi.unstubAllEnvs();
    }
    expect(open).toEqual([]);
    expect(libraryCalls()).toBe(0);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('each platform-only route answers 404 on a tenant host, even with its method on (§7.1)', async () => {
    // Built before the switches are set: no provider is configured, so no outside address is
    // fetched; the router reads the switches per request.
    const built = createAuth({
      builtMethods: ALL_METHODS,
      tenantFeatures: async () => ['signin.methods', 'signin.policy'],
    });
    const handler = vi.spyOn(built, 'handler');
    const allOn = authRouter(built);
    for (const [name, value] of Object.entries(ALL_ON)) vi.stubEnv(name, value);
    const open: string[] = [];
    for (const at of [host, customHost]) {
      for (const route of PLATFORM_ONLY) {
        const res = await allOn.fetch(
          authRequest(at, route, route.startsWith('POST') ? {} : undefined),
        );
        if (res.status !== 404) open.push(`${route} on ${at} answered ${res.status}`);
      }
    }
    expect(open).toEqual([]);
    expect(handler).not.toHaveBeenCalled();
    // Control: on the platform address the same routes reach the library.
    for (const route of PLATFORM_ONLY) {
      await allOn.fetch(authRequest(appHost(), route, route.startsWith('POST') ? {} : undefined));
    }
    expect(handler).toHaveBeenCalledTimes(PLATFORM_ONLY.length);
  });

  it('only an allowed route reaches the library; every other answers 404 (§7.1, R34)', async () => {
    const others = classified().filter((r) => !allowed.includes(r));
    others.push('GET /sign-out', 'POST /sign-out/', 'POST /no-such-route', 'GET /');
    others.push('GET /callback/x', 'GET /callback/Google', 'GET /callback/%67oogle');
    const open: string[] = [];
    for (const route of others) {
      const res = await router.fetch(
        authRequest(host, route, route.startsWith('POST') ? {} : undefined),
      );
      if (res.status !== 404) open.push(`${route} answered ${res.status}`);
    }
    expect(open).toEqual([]);
    expect(libraryCalls()).toBe(0);
    expect((await router.fetch(authRequest(host, 'GET /get-session'))).status).toBe(200);
    expect(libraryCalls()).toBe(1);
  });

  it('a sign-in code is six digits and is stored hashed (§1.3, R34)', async () => {
    const email = `${unique('code')}@example.test`;
    const send = authRequest(host, 'POST /email-otp/send-verification-otp', {
      email,
      type: 'sign-in',
    });
    expect((await router.fetch(send)).status).toBe(200);
    expect(codes.get(email)).toMatch(/^\d{6}$/);
    const stored = `select value from auth.verification where identifier like '%' || $1`;
    const rows = await withConn('migrator', 'platform', (c) => c.query(stored, [email]));
    expect(rows).toHaveLength(1);
    expect(String(rows[0]?.value)).not.toContain(codes.get(email));
  });

  it('a signed-in user cannot create an organization (§7.2, R34)', async () => {
    const user = await signIn(router, host, `${unique('user')}@example.test`, codes);
    const body = { name: 'Mine', slug: unique('mine') };
    const create = authRequest(host, 'POST /organization/create', body, user.cookie);
    expect((await router.fetch(create)).status).toBe(404);
    // Not even past the router: the library itself refuses a user.
    const direct = auth.api.createOrganization?.({ headers: user.headers, body });
    await expect(direct).rejects.toBeDefined();
    const made = 'select id from auth.organization where slug = $1';
    expect(await withConn('migrator', 'platform', (c) => c.query(made, [body.slug]))).toEqual([]);
  });
});
