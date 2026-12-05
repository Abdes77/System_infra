// Frozen contract test: docs/contracts/tenancy.md §7.1 and §7.2 (R34). Lists every route the
// client sign-in instance registers and fails on one that is neither allowed nor blocked.
import { createTestTenant, withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { AUTH_ALLOWED, AUTH_BLOCKED } from '../../src/auth/allow-list.ts';
import { type AuthRouter, authRouter, type ClientAuth, createAuth } from '../../src/auth/index.ts';
import { authRequest, signIn, unique } from './support.ts';

// §7.1. Routes of the billing plugin are classified by the billing step and not pinned here.
const CORE = [
  'GET /get-session',
  'POST /email-otp/send-verification-otp',
  'POST /organization/accept-invitation',
  'POST /sign-in/email-otp',
  'POST /sign-out',
];
const billing = (route: string) => / \/(stripe|subscription)\//.test(route);
const allowed: readonly string[] = AUTH_ALLOWED;
const blocked: readonly string[] = AUTH_BLOCKED;

describe('the client sign-in instance behind authRouter', () => {
  let auth: ClientAuth;
  let router: AuthRouter;
  let host = '';
  let libraryCalls = () => 0;
  const codes = new Map<string, string>();
  beforeAll(async () => {
    auth = createAuth({ sendCode: async (m) => void codes.set(m.email, m.code) });
    const handler = vi.spyOn(auth, 'handler');
    libraryCalls = () => handler.mock.calls.length;
    router = authRouter(auth);
    host = (await createTestTenant()).host;
  });
  const registered = (): string[] =>
    Object.values(auth.api)
      .filter((e) => e.path)
      .flatMap((e) => [e.options?.method ?? 'GET'].flat().map((m) => `${m} ${e.path}`));

  it('every route the library registers is allowed or explicitly blocked (§7.1, R34)', () => {
    expect(registered().length).toBeGreaterThan(40);
    expect(registered().filter((r) => !allowed.includes(r) && !blocked.includes(r))).toEqual([]);
    expect(allowed.filter((r) => blocked.includes(r))).toEqual([]);
  });

  it('the allow-list is the five routes of the contract, all of them registered (§7.1, R34)', () => {
    expect(allowed.filter((r) => !billing(r)).sort()).toEqual(CORE);
    expect(CORE.filter((r) => !registered().includes(r))).toEqual([]);
  });

  it('only an allowed route reaches the library; every other answers 404 (§7.1, R34)', async () => {
    const others = registered().filter((r) => !allowed.includes(r));
    others.push('GET /sign-out', 'POST /sign-out/', 'POST /no-such-route', 'GET /');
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
