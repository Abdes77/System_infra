// The second factor (docs/design/part-05.md 2.10, 4.2, 4.3; step T05S08a). A person protects the
// account with an authenticator and ten backup codes, enrolled in a session no older than 15
// minutes; the first correct code ends their other sessions without a second factor and emails
// "authenticator added". After a correct emailed code or password such a person gets no session
// until the authenticator or a backup code is right; the first factor is carried between the two
// requests in the signed `erp.signin_step` cookie, and the new session's methods are that factor
// plus `totp` or `backup-code`. Removing the authenticator keeps the session's sign-in time and
// emails "authenticator removed". `totp` and `password` count as built through the instance's seam
// (`createAuth({ builtMethods })`) and are switched on with `SIGNIN_METHODS`.

import { base32 } from '@better-auth/utils/base32';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { instanceOf } from '../../src/auth/instance.ts';
import {
  guardSecondFactor,
  type SessionLookupContext,
  sessionCreateHooks,
} from '../../src/auth/signin-hooks.ts';
import {
  BUILT_METHODS,
  deployedMethods,
  SWITCHABLE_METHODS,
} from '../../src/auth/signin-methods.ts';
import { methodsOfRoute } from '../../src/auth/signin-session.ts';
import {
  addressDigest,
  decodeStep,
  encodeStep,
  readStep,
  STEP_SECONDS,
  stepCookie,
  stepIsFor,
} from '../../src/auth/signin-step.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import {
  appHost,
  Jar,
  secondFactorSetup,
  sessionRows,
  totpCodes,
  userIdOf,
} from './second-factor-support.ts';
import { post, sql, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const PASSWORD = 'correct horse battery staple';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** The `Set-Cookie` line of the step cookie in an answer, or undefined. */
const stepLine = (res: Response): string | undefined =>
  res.headers.getSetCookie().find((line) => line.startsWith(`${stepCookie()}=`));

describe('the build', () => {
  it("BUILT_METHODS holds 'totp': switched on, its routes open", () => {
    expect(BUILT_METHODS).toContain('totp');
    expect(SWITCHABLE_METHODS).toContain('totp');
    expect(deployedMethods({ SIGNIN_METHODS: 'totp' })).toEqual(['totp']);
    // Still dormant while the variable is unset.
    expect(deployedMethods({})).toEqual([]);
  });

  it('the challenge never follows a passkey: the widened matcher only adds the emailed code', () => {
    const setup = secondFactorSetup();
    const plugins = instanceOf(setup.auth).options.plugins as {
      id: string;
      hooks?: { after?: { matcher(context: { path?: string }): boolean }[] };
    }[];
    const twoFactor = plugins.find((p) => p.id === 'two-factor');
    const after = twoFactor?.hooks?.after ?? [];
    expect(after.length).toBeGreaterThan(0);
    for (const hook of after) {
      expect(hook.matcher({ path: '/passkey/verify-authentication' })).toBe(false);
      expect(hook.matcher({ path: '/callback/:id' })).toBe(false);
      expect(hook.matcher({ path: '/sign-in/email-otp' })).toBe(true);
      expect(hook.matcher({ path: '/sign-in/email' })).toBe(true);
    }
    // The step plugin is listed after the two-factor plugin, so it sees the challenge.
    const ids = plugins.map((p) => p.id);
    expect(ids.indexOf('erp-second-factor')).toBeGreaterThan(ids.indexOf('two-factor'));
  });
});

describe('the step cookie (signin-step.ts)', () => {
  const step = (over: Partial<Parameters<typeof encodeStep>[0]> = {}) => ({
    method: 'email-code',
    remember: true,
    address: addressDigest('Someone@Example.test '),
    expiresAt: new Date(Date.now() + STEP_SECONDS * 1000),
    ...over,
  });

  it('round-trips the method, the choice, the address digest and the expiry (whole seconds)', () => {
    const value = encodeStep(step());
    const read = decodeStep(value);
    expect(read).toMatchObject({ method: 'email-code', remember: true });
    expect(read?.address).toBe(addressDigest('someone@example.test'));
    expect(stepIsFor(read as NonNullable<typeof read>, ' SOMEONE@example.test')).toBe(true);
    expect(stepIsFor(read as NonNullable<typeof read>, 'other@example.test')).toBe(false);
    expect(stepIsFor(read as NonNullable<typeof read>, '')).toBe(false);
    // The address itself is never in the value.
    expect(Buffer.from(value.split('.')[1] as string, 'base64url').toString()).not.toMatch(
      /someone/i,
    );
  });

  it('an altered, expired, foreign-keyed or malformed value reads as none', () => {
    const value = encodeStep(step());
    const [v, payload, signature] = value.split('.') as [string, string, string];
    const other = Buffer.from(
      JSON.stringify({ m: 'password', r: true, a: addressDigest('x@example.test'), e: 4e9 }),
    ).toString('base64url');
    expect(decodeStep(`${v}.${other}.${signature}`)).toBeNull();
    // The first character: each of its bits counts, and it becomes another one whatever it was.
    const altered = `${signature.startsWith('A') ? 'B' : 'A'}${signature.slice(1)}`;
    expect(decodeStep(`${v}.${payload}.${altered}`)).toBeNull();
    expect(decodeStep(`v2.${payload}.${signature}`)).toBeNull();
    expect(decodeStep(`${payload}.${signature}`)).toBeNull();
    expect(decodeStep('')).toBeNull();
    expect(decodeStep(undefined)).toBeNull();
    expect(decodeStep(encodeStep(step({ expiresAt: new Date(Date.now() - 1000) })))).toBeNull();
    expect(decodeStep(value, new Date(Date.now() + (STEP_SECONDS + 1) * 1000))).toBeNull();
    // Signed with another AUTH_SECRET: none.
    vi.stubEnv('AUTH_SECRET', 'another-secret-for-the-step-cookie-0123456789');
    expect(decodeStep(value)).toBeNull();
    vi.unstubAllEnvs();
    expect(decodeStep(value)).not.toBeNull();
  });

  it('readStep takes the first sound value of the Cookie header', () => {
    const good = encodeStep(step());
    expect(readStep(`a=1; ${stepCookie()}=garbage; ${stepCookie()}=${good}`)?.method).toBe(
      'email-code',
    );
    expect(readStep(`a=1; other_${stepCookie()}=${good}`)).toBeNull();
    expect(readStep(null)).toBeNull();
  });
});

describe('methods of both steps (methodsOfRoute)', () => {
  it('after a challenge: the first factor of the step plus totp or backup-code', () => {
    expect(
      methodsOfRoute('/two-factor/verify-totp', undefined, null, { method: 'email-code' }),
    ).toEqual(['email-code', 'totp']);
    expect(
      methodsOfRoute('/two-factor/verify-backup-code', undefined, null, { method: 'password' }),
    ).toEqual(['password', 'backup-code']);
    // A step of a method the challenge never follows, or none: no methods (refused).
    for (const method of ['google', 'microsoft', 'passkey', 'support', 'totp']) {
      expect(methodsOfRoute('/two-factor/verify-totp', undefined, null, { method })).toBeNull();
    }
    expect(methodsOfRoute('/two-factor/verify-totp', undefined, null, null)).toBeNull();
    // The first step's own routes ignore a step.
    expect(methodsOfRoute('/sign-in/email-otp', undefined, null, { method: 'password' })).toEqual([
      'email-code',
    ]);
  });

  it('inside a session: enrolment adds totp, disable removes the authenticator, enable keeps', () => {
    const old = {
      createdAt: new Date(),
      expiresAt: new Date(),
      methods: ['password', 'totp', 'backup-code'],
    };
    expect(methodsOfRoute('/two-factor/disable', undefined, old)).toEqual(['password']);
    expect(
      methodsOfRoute('/two-factor/disable', undefined, { ...old, methods: ['passkey', 'totp'] }),
    ).toEqual(['passkey']);
    expect(methodsOfRoute('/two-factor/enable', undefined, old)).toEqual(old.methods);
    expect(methodsOfRoute('/two-factor/verify-backup-code', undefined, old)).toBeNull();
    expect(methodsOfRoute('/two-factor/disable', undefined, null)).toBeNull();
    // A step never counts inside a session.
    expect(
      methodsOfRoute(
        '/two-factor/verify-totp',
        undefined,
        { ...old, methods: ['email-code'] },
        {
          method: 'password',
        },
      ),
    ).toEqual(['email-code', 'totp']);
  });
});

describe('enrolment and backup codes', () => {
  it('in a fresh session: ten backup codes once; the first code adds totp, keeps the sign-in time, ends weak sessions and emails the person', async () => {
    const s = secondFactorSetup();
    const email = `${unique('sf-enrol')}@example.test`;
    const a = new Jar();
    const b = new Jar();
    expect((await s.signInByCode(a, email)).status).toBe(200);
    expect((await s.signInByCode(b, email)).status).toBe(200);
    const userId = await userIdOf(email);
    const [first] = await sessionRows(userId);
    expect(await sessionRows(userId)).toHaveLength(2);

    const enabled = await s.send(a, '/two-factor/enable', {});
    expect(enabled.status).toBe(200);
    const body = (await enabled.json()) as { totpURI: string; backupCodes: string[] };
    expect(body.backupCodes).toHaveLength(10);
    expect(new Set(body.backupCodes).size).toBe(10);
    expect(body.totpURI).toMatch(/^otpauth:\/\/totp\//);
    // Not on until the first code: nothing ended, nothing sent.
    const [before] = await sql('select two_factor_enabled from auth."user" where id = $1::uuid', [
      userId,
    ]);
    expect(before?.two_factor_enabled).toBe(false);
    expect(await sessionRows(userId)).toHaveLength(2);
    expect(s.notices).toEqual([]);
    // The codes are stored encrypted, never as given.
    const [row] = await sql(
      'select backup_codes, verified from auth.two_factor where user_id = $1::uuid',
      [userId],
    );
    expect(row?.verified).toBe(false);
    for (const code of body.backupCodes) expect(String(row?.backup_codes)).not.toContain(code);

    const secret = base32.decode(new URL(body.totpURI).searchParams.get('secret') as string);
    const { right, wrong } = await totpCodes(secret as Uint8Array);
    expect((await s.send(a, '/two-factor/verify-totp', { code: wrong })).status).toBe(401);
    const confirmed = await s.send(a, '/two-factor/verify-totp', { code: right });
    expect(confirmed.status).toBe(200);

    // One session left: the enrolling one, replaced, its sign-in time kept; the other ended.
    const rows = await sessionRows(userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.methods).toEqual(['email-code', 'totp']);
    expect(rows[0]?.authenticated_at?.getTime()).toBe(first?.authenticated_at?.getTime());
    expect(rows[0]?.pending).toBeNull();
    expect(rows[0]?.handoff_id).toBeNull();
    expect(rows[0]?.support_staff_id).toBeNull();
    expect((await s.sessionOf(a))?.methods).toEqual(['email-code', 'totp']);
    expect(await s.sessionOf(b)).toBeNull();
    expect(s.notices).toEqual([{ email, notice: 'authenticator-added', tenantId: null }]);

    // New backup codes replace the old ones, in a fresh session; enabling again is refused.
    const again = await s.send(a, '/two-factor/generate-backup-codes', {});
    expect(again.status).toBe(200);
    const renewed = ((await again.json()) as { backupCodes: string[] }).backupCodes;
    expect(renewed).toHaveLength(10);
    expect(renewed.some((c) => body.backupCodes.includes(c))).toBe(false);
    expect((await s.send(a, '/two-factor/enable', {})).status).toBe(400);
    // A second correct code in the session is no new enrolment: nothing more is sent.
    expect((await s.send(a, '/two-factor/verify-totp', { code: right })).status).toBe(200);
    expect(s.notices).toHaveLength(1);
  });

  it('enable, disable and new backup codes need a sign-in no older than 15 minutes', async () => {
    const s = secondFactorSetup();
    const email = `${unique('sf-fresh')}@example.test`;
    const jar = new Jar();
    expect((await s.signInByCode(jar, email)).status).toBe(200);
    const userId = await userIdOf(email);
    const age = () =>
      sql(
        `update auth.session set authenticated_at = now() - interval '16 minutes'
          where user_id = $1::uuid`,
        [userId],
      );
    await age();
    const stale = await s.send(jar, '/two-factor/enable', {});
    expect(stale.status).toBe(403);
    expect(await stale.json()).toMatchObject({ code: 'SIGNIN_REQUIRED' });
    expect(await sql('select id from auth.two_factor where user_id = $1::uuid', [userId])).toEqual(
      [],
    );

    // Fresh again (a new sign-in), enrolled; then stale: neither removal nor new codes.
    const fresh = new Jar();
    expect((await s.signInByCode(fresh, email)).status).toBe(200);
    await s.enrol(fresh);
    await age();
    for (const path of ['/two-factor/disable', '/two-factor/generate-backup-codes']) {
      const res = await s.send(fresh, path, {});
      expect(res.status, path).toBe(403);
      expect(await res.json()).toMatchObject({ code: 'SIGNIN_REQUIRED' });
    }
    const [user] = await sql('select two_factor_enabled from auth."user" where id = $1::uuid', [
      userId,
    ]);
    expect(user?.two_factor_enabled).toBe(true);
    expect(s.notices.map((n) => n.notice)).toEqual(['authenticator-added']);
  });
});

describe('the challenge', () => {
  it('after the emailed code: no session until the code; the step cookie carries the first factor; {email-code, totp}', async () => {
    const s = secondFactorSetup();
    const { email, userId, secret } = await s.enrolledPerson('sf-code');
    const jar = new Jar();
    const challenged = await s.signInByCode(jar, email, { 'x-erp-remember': '1' });
    expect(challenged.status).toBe(200);
    expect(await challenged.clone().json()).toMatchObject({
      twoFactorRedirect: true,
      twoFactorMethods: ['totp'],
    });
    expect(await sessionRows(userId)).toEqual([]);
    expect(jar.find('session_token')).toBeUndefined();

    // The step cookie: HttpOnly, host-only, SameSite=Lax, Path=/api/auth, 600 seconds.
    const line = stepLine(challenged) as string;
    expect(line).toBeDefined();
    const attrs = line.split(';').map((a) => a.trim().toLowerCase());
    expect(attrs).toContain('httponly');
    expect(attrs).toContain('samesite=lax');
    expect(attrs).toContain('path=/');
    expect(attrs).toContain(`max-age=${STEP_SECONDS}`);
    expect(attrs.some((a) => a.startsWith('domain='))).toBe(false);
    const step = readStep(`${stepCookie()}=${jar.cookies.get(stepCookie())}`);
    expect(step).toMatchObject({ method: 'email-code', remember: true });
    expect(stepIsFor(step as NonNullable<typeof step>, email)).toBe(true);

    const verified = await s.send(jar, '/two-factor/verify-totp', {
      code: (await totpCodes(secret)).right,
    });
    expect(verified.status).toBe(200);
    const rows = await sessionRows(userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.methods).toEqual(['email-code', 'totp']);
    expect(rows[0]?.remember).toBe(true);
    // The step cookie is cleared with the session.
    expect(stepLine(verified)).toMatch(/max-age=0/i);
    expect(jar.cookies.has(stepCookie())).toBe(false);
    const session = await s.sessionOf(jar);
    expect(session?.methods).toEqual(['email-code', 'totp']);
    expect(session?.remember).toBe(true);
  });

  it('after a password: the step says password; a backup code gives {password, backup-code}', async () => {
    const s = secondFactorSetup();
    const { email, userId, backupCodes } = await s.enrolledPerson('sf-password');
    const none = new Jar();
    expect((await s.send(none, '/email-otp/request-password-reset', { email })).status).toBe(200);
    await afterAnswerDone();
    const set = await s.send(none, '/email-otp/reset-password', {
      email,
      otp: s.lastCode(email, 'password'),
      password: PASSWORD,
    });
    expect(set.status).toBe(200);

    const jar = new Jar();
    const challenged = await s.send(jar, '/sign-in/email', { email, password: PASSWORD });
    expect(challenged.status).toBe(200);
    expect(await challenged.clone().json()).toMatchObject({ twoFactorRedirect: true });
    expect(await sessionRows(userId)).toEqual([]);
    const step = readStep(`${stepCookie()}=${jar.cookies.get(stepCookie())}`);
    expect(step).toMatchObject({ method: 'password', remember: false });

    const verified = await s.send(jar, '/two-factor/verify-backup-code', {
      code: backupCodes[0],
    });
    expect(verified.status).toBe(200);
    const rows = await sessionRows(userId);
    expect(rows.map((r) => r.methods)).toEqual([['password', 'backup-code']]);
    expect(rows[0]?.remember).toBe(false);
    expect((await s.sessionOf(jar))?.methods).toEqual(['password', 'backup-code']);
    expect(jar.cookies.has(stepCookie())).toBe(false);
  });

  it('a person without an authenticator gets no challenge and no step cookie', async () => {
    const s = secondFactorSetup();
    const email = `${unique('sf-plain')}@example.test`;
    const jar = new Jar();
    const res = await s.signInByCode(jar, email);
    expect(res.status).toBe(200);
    expect(stepLine(res)).toBeUndefined();
    expect((await s.sessionOf(jar))?.methods).toEqual(['email-code']);
  });
});

describe('removing the authenticator', () => {
  it('disable: the session keeps its sign-in time without totp; the person is told', async () => {
    const s = secondFactorSetup();
    const email = `${unique('sf-disable')}@example.test`;
    const jar = new Jar();
    expect((await s.signInByCode(jar, email)).status).toBe(200);
    const userId = await userIdOf(email);
    const [first] = await sessionRows(userId);
    await s.enrol(jar);
    expect((await sessionRows(userId))[0]?.methods).toEqual(['email-code', 'totp']);

    const disabled = await s.send(jar, '/two-factor/disable', {});
    expect(disabled.status).toBe(200);
    const [user] = await sql('select two_factor_enabled from auth."user" where id = $1::uuid', [
      userId,
    ]);
    expect(user?.two_factor_enabled).toBe(false);
    expect(await sql('select id from auth.two_factor where user_id = $1::uuid', [userId])).toEqual(
      [],
    );
    const rows = await sessionRows(userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.methods).toEqual(['email-code']);
    expect(rows[0]?.authenticated_at?.getTime()).toBe(first?.authenticated_at?.getTime());
    expect((await s.sessionOf(jar))?.methods).toEqual(['email-code']);
    expect(s.notices.map((n) => n.notice)).toEqual([
      'authenticator-added',
      'authenticator-removed',
    ]);
    expect(s.notices[1]).toEqual({ email, notice: 'authenticator-removed', tenantId: null });

    // Without an authenticator the emailed code alone signs in again.
    const later = new Jar();
    expect((await s.signInByCode(later, email)).status).toBe(200);
    expect((await s.sessionOf(later))?.methods).toEqual(['email-code']);
  });
});

describe('the session hook where the library replaces a session', () => {
  async function hooksFor(email: string) {
    const s = secondFactorSetup();
    const userId = await findOrCreateUser(email, s.auth);
    const context = await instanceOf(s.auth).$context;
    const hooks = sessionCreateHooks({ builtMethods: ['password', 'totp'] }, async () => ({
      findUserById: (id: string) => context.internalAdapter.findUserById(id),
      deleteSession: (token: string) => context.internalAdapter.deleteSession(token),
    }));
    return { hooks, userId };
  }

  it("drops the hand-off and support marks, keeps the old row's tenant, host, time and limits", async () => {
    const { hooks, userId } = await hooksFor(`${unique('sf-replace')}@example.test`);
    const signedIn = new Date(Date.now() - 60_000);
    const old = {
      token: newId(),
      createdAt: signedIn,
      expiresAt: new Date(Date.now() + 3600_000),
      methods: ['email-code', 'totp'],
      authenticatedAt: signedIn,
      remember: false,
      idleSeconds: 3600,
      absoluteExpiresAt: new Date(Date.now() + 7200_000),
      pending: null,
      tenantId: null,
      host: appHost(),
      handoffId: newId(),
      supportStaffId: null,
    };
    // What the library hands over: the old row copied, a new token.
    const data = { ...old, userId, token: newId() };
    const ctx = {
      path: '/two-factor/disable',
      headers: new Headers({ host: 'elsewhere.example.test' }),
      context: { session: { session: old } },
    };
    const made = await hooks.before(data, ctx);
    expect(made.data).toMatchObject({
      methods: ['email-code'],
      authenticatedAt: signedIn,
      remember: false,
      idleSeconds: 3600,
      handoffId: null,
      supportStaffId: null,
      tenantId: null,
      host: appHost(),
    });
    expect((made.data.expiresAt as Date).getTime()).toBe(old.expiresAt.getTime());

    // A support session's row never becomes the person's own.
    await expect(
      hooks.before(
        { ...data, supportStaffId: newId() },
        { ...ctx, context: { session: { session: { ...old, supportStaffId: newId() } } } },
      ),
    ).rejects.toMatchObject({ body: { code: 'support_not_allowed' } });
  });

  it('enrolment in a hand-off session on a workspace address: the full session keeps the tenant and host, not the hand-off', async () => {
    const s = secondFactorSetup();
    const email = `${unique('sf-handoff')}@example.test`;
    const t = await seedTenant({ subdomain: unique('sfh'), plan: 'standard', users: [email] });
    const userId = t.users[email] as string;
    const ticket = await platformApi('client').signin_handoff_create(userId, t.tenantId, {
      methods: ['email-code'],
      authenticatedAt: new Date(),
      remember: false,
    });
    const jar = new Jar();
    jar.take(
      await testApp({ auth: s.auth })
        .as(null, t.host)
        .get(`/api/handoff/redeem?token=${ticket.token}`),
    );
    const [opened] = await sessionRows(userId);
    expect(opened?.handoff_id).not.toBeNull();
    expect(opened?.tenant_id).toBe(t.tenantId);

    const at = async (path: string, body: unknown) =>
      jar.take(await s.router.fetch(post(t.host, path, body, jar.header())));
    const enabled = await at('/two-factor/enable', {});
    expect(enabled.status).toBe(200);
    const { totpURI } = (await enabled.json()) as { totpURI: string };
    const secret = base32.decode(
      new URL(totpURI).searchParams.get('secret') as string,
    ) as Uint8Array;
    const confirmed = await at('/two-factor/verify-totp', {
      code: (await totpCodes(secret)).right,
    });
    expect(confirmed.status).toBe(200);
    const rows = await sessionRows(userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      methods: ['email-code', 'totp'],
      handoff_id: null,
      support_staff_id: null,
      tenant_id: t.tenantId,
      host: opened?.host,
    });
    expect(rows[0]?.authenticated_at?.getTime()).toBe(opened?.authenticated_at?.getTime());
    expect(s.notices).toEqual([{ email, notice: 'authenticator-added', tenantId: t.tenantId }]);
  });

  it('after a challenge without a step of this person: sign in again', async () => {
    const email = `${unique('sf-nostep')}@example.test`;
    const { hooks, userId } = await hooksFor(email);
    const data = { userId, token: newId(), expiresAt: new Date(), createdAt: new Date() };
    const host = appHost();
    const at = (cookie: string) => ({
      path: '/two-factor/verify-totp',
      headers: new Headers({ host, cookie }),
    });
    const value = (address: string, method = 'email-code') =>
      encodeStep({
        method,
        remember: false,
        address: addressDigest(address),
        expiresAt: new Date(Date.now() + 60_000),
      });
    // None, another person's, an altered one, and a first factor no challenge follows (a
    // provider): each means "sign in again".
    for (const cookie of [
      '',
      `${stepCookie()}=${value('someone-else@example.test')}`,
      `${stepCookie()}=${value(email)}x`,
      `${stepCookie()}=${value(email, 'google')}`,
    ]) {
      await expect(hooks.before(data, at(cookie)), cookie).rejects.toMatchObject({
        body: { code: 'sign_in_again' },
      });
    }
    const made = await hooks.before(data, at(`${stepCookie()}=${value(email.toUpperCase())}`));
    expect(made.data.methods).toEqual(['email-code', 'totp']);
  });
});

describe('guardSecondFactor (before the library)', () => {
  const lookup = (path: string, session: Record<string, unknown> | null): SessionLookupContext => ({
    path,
    headers: new Headers({ host: appHost() }),
    getSignedCookie: async () => (session ? 'token' : null),
    context: {
      secret: 'secret',
      authCookies: { sessionToken: { name: 'erp.session_token' } },
      internalAdapter: {
        findSession: async () =>
          session ? ({ session: { id: newId(), ...session } } as never) : null,
      },
    },
  });
  const row = (over: Record<string, unknown> = {}) => ({
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 3600_000),
    authenticatedAt: new Date(),
    methods: ['email-code'],
    tenantId: null,
    supportStaffId: null,
    ...over,
  });

  it('refuses a support session, a session of another address and a stale sign-in', async () => {
    await expect(
      guardSecondFactor(lookup('/two-factor/enable', row({ supportStaffId: newId() }))),
    ).rejects.toMatchObject({ body: { code: 'support_not_allowed' } });
    await expect(
      guardSecondFactor(lookup('/two-factor/verify-totp', row({ supportStaffId: newId() }))),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      guardSecondFactor(lookup('/two-factor/enable', row({ tenantId: newId() }))),
    ).rejects.toMatchObject({ statusCode: 401 });
    const stale = row({ authenticatedAt: new Date(Date.now() - 16 * 60_000) });
    for (const path of [
      '/two-factor/enable',
      '/two-factor/disable',
      '/two-factor/generate-backup-codes',
    ]) {
      await expect(guardSecondFactor(lookup(path, stale)), path).rejects.toMatchObject({
        statusCode: 403,
        body: { code: 'SIGNIN_REQUIRED', reason: 'fresh' },
      });
    }
    // The enrolment code itself and every other route: no freshness asked.
    await expect(
      guardSecondFactor(lookup('/two-factor/verify-totp', stale)),
    ).resolves.toBeUndefined();
    await expect(guardSecondFactor(lookup('/sign-in/email-otp', stale))).resolves.toBeUndefined();
    // Fresh, own address, or no session at all (the library answers): through.
    await expect(guardSecondFactor(lookup('/two-factor/enable', row()))).resolves.toBeUndefined();
    await expect(guardSecondFactor(lookup('/two-factor/enable', null))).resolves.toBeUndefined();
  });
});
