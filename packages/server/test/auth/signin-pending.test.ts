// The enrolment-only session and `gateSession` (docs/design/part-05.md 2.10, rules R-A and R-B; 4.3;
// 4.6; step T05S08b). On a tenant that requires a second factor (both sign-in keys and a policy row
// with `required`), a person without an authenticator who signs in with the emailed code or a
// password gets a session with `pending = 'second-factor'`: every procedure answers
// `SIGNIN_REQUIRED` (`reason: 'second-factor'`), every route that works inside a session but
// enrolment is refused before the library, and the first correct enrolment code makes it full.
// Through the hand-off there is no enrolment-only session: `tenants.handoff` and the redeem route
// refuse a sign-in without the second factor the tenant requires, and a session that is not full.
// Removing `totp` from `SIGNIN_METHODS` logs a start-up warning and never lets a person who has
// an authenticator in without it.
import { base32 } from '@better-auth/utils/base32';
import { contract, contractToJson } from '@erp/api-contract';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { call, ORPCError } from '@orpc/server';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { instanceOf } from '../../src/auth/instance.ts';
import {
  gateSession,
  hasAuthenticator,
  PASSKEY_SESSION_ROUTES,
  SESSION_GATED_ROUTES,
  type SessionLookupContext,
  sessionCreateHooks,
} from '../../src/auth/signin-hooks.ts';
import { assertSigninConfig, TOTP_REMOVED_WARNING } from '../../src/auth/signin-providers.ts';
import { tenants } from '../../src/procedures/tenants.ts';
import { type SeededTenant, seedTenant, testApp } from '../../src/testing.ts';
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

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const BOTH_KEYS = ['signin.methods', 'signin.policy'];

/** Feature keys on for the tenant through its override. */
async function features(tenantId: string, keys: string[]): Promise<void> {
  const on = Object.fromEntries(keys.map((k) => [k, true]));
  await sql(
    `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update
       set features = platform.tenant_overrides.features || $2::jsonb`,
    [tenantId, JSON.stringify(on)],
  );
}

/** The tenant's policy row, written directly. */
async function policyRow(
  tenantId: string,
  methods: string[],
  secondFactor: 'optional' | 'required',
): Promise<void> {
  const [found] = await sql('select database_id from platform.tenants where id = $1::uuid', [
    tenantId,
  ]);
  const id = String(found?.database_id ?? 'main');
  const target = id === 'main' ? 'tenant' : (`tenant:${id}` as const);
  await withConn('migrator', target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `insert into tenant.signin_policy
         (tenant_id, methods, second_factor, idle_minutes, remember_idle_days, absolute_hours)
       values ($1::uuid, $2::text[], $3, 720, 30, 2160)`,
      [tenantId, methods, secondFactor],
    );
    await c.query('commit');
  });
}

/** A workspace whose policy requires a second factor (or, with `optional`, does not). */
async function workspace(
  users: string[],
  secondFactor: 'optional' | 'required' = 'required',
  methods = ['email-code', 'password'],
): Promise<SeededTenant> {
  const t = await seedTenant({ subdomain: unique('spd'), plan: 'standard', users });
  await features(t.tenantId, BOTH_KEYS);
  await policyRow(t.tenantId, methods, secondFactor);
  return t;
}

/** An open invitation of the tenant for `email`, written directly. */
async function invitation(tenantId: string, inviterId: string, email: string): Promise<string> {
  const id = newId();
  await sql(
    `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
     values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '2 days', $4::uuid)`,
    [id, tenantId, email, inviterId],
  );
  return id;
}

const invitationStatus = async (id: string): Promise<string> =>
  String((await sql('select status from auth.invitation where id = $1::uuid', [id]))[0]?.status);

const handoffCount = async (userId: string): Promise<number> =>
  Number(
    (
      await sql('select count(*)::int as n from platform.handoffs where user_id = $1::uuid', [
        userId,
      ])
    )[0]?.n ?? 0,
  );

/** Every procedure of the client contract with its scope. */
const procedures = contractToJson(contract).procedures.map((p) => ({
  path: p.path,
  scope: (p.meta as { scope?: string }).scope,
}));

/** The body of an error answer of the client API. */
type ErrorBody = { code?: string; data?: { reason?: string; secondFactor?: boolean } };

describe('rule R-B in the session hook', () => {
  /** The hooks of an instance where password, totp and passkey are built and switched on. */
  async function hooksFor() {
    const s = secondFactorSetup();
    vi.stubEnv('SIGNIN_METHODS', 'password,passkey,totp');
    const context = await instanceOf(s.auth).$context;
    return sessionCreateHooks(
      { builtMethods: ['password', 'passkey', 'totp'], tenantFeatures: async () => BOTH_KEYS },
      async () => ({
        findUserById: (id: string) => context.internalAdapter.findUserById(id),
        deleteSession: (token: string) => context.internalAdapter.deleteSession(token),
      }),
    );
  }
  const data = (userId: string, over: Record<string, unknown> = {}) => ({
    userId,
    token: newId(),
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 3600_000),
    ...over,
  });
  const at = (host: string, path?: string, old?: Record<string, unknown>) => ({
    ...(path === undefined ? {} : { path }),
    headers: new Headers({ host }),
    ...(old ? { context: { session: { session: old } } } : {}),
  });

  it('the emailed code or a password alone: enrolment-only; a passkey or a second factor: full', async () => {
    const hooks = await hooksFor();
    const email = `${unique('spd-hook')}@example.test`;
    const t = await workspace([email], 'required', ['email-code', 'password', 'passkey']);
    const userId = t.users[email] as string;
    for (const [route, methods] of [
      ['/sign-in/email-otp', ['email-code']],
      ['/sign-in/email', ['password']],
    ] as const) {
      const made = await hooks.before(data(userId), at(t.host, route));
      expect(made.data, route).toMatchObject({
        methods,
        pending: 'second-factor',
        tenantId: t.tenantId,
      });
    }
    const passkey = await hooks.before(data(userId), at(t.host, '/passkey/verify-authentication'));
    expect(passkey.data).toMatchObject({ methods: ['passkey'], pending: null });

    // A server call (the hand-off) with a second factor: full; without one, or without values: none.
    const given = await hooks.before(
      data(userId, { methods: ['email-code', 'totp'], tenantId: t.tenantId, host: t.host }),
      undefined,
    );
    expect(given.data).toMatchObject({ methods: ['email-code', 'totp'], pending: null });
    for (const over of [{ methods: ['email-code'] }, { methods: ['password'] }, {}] as Record<
      string,
      unknown
    >[]) {
      await expect(
        hooks.before(data(userId, { ...over, tenantId: t.tenantId, host: t.host }), undefined),
        JSON.stringify(over),
      ).rejects.toMatchObject({ body: { code: 'second_factor_required' } });
    }
  });

  it('a replaced session keeps pending through enable and loses it at the first enrolment code', async () => {
    const hooks = await hooksFor();
    const email = `${unique('spd-replace')}@example.test`;
    const t = await workspace([email]);
    const userId = t.users[email] as string;
    const old = {
      token: newId(),
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 3600_000),
      methods: ['email-code'],
      authenticatedAt: new Date(),
      remember: false,
      idleSeconds: 43_200,
      absoluteExpiresAt: new Date(Date.now() + 86_400_000),
      pending: 'second-factor',
      tenantId: t.tenantId,
      host: t.host,
      supportStaffId: null,
    };
    const enabled = await hooks.before(data(userId), at(t.host, '/two-factor/enable', old));
    expect(enabled.data).toMatchObject({ methods: ['email-code'], pending: 'second-factor' });
    const confirmed = await hooks.before(data(userId), at(t.host, '/two-factor/verify-totp', old));
    expect(confirmed.data).toMatchObject({ methods: ['email-code', 'totp'], pending: null });
  });

  it('a tenant whose policy does not require one, and the platform address: full', async () => {
    const hooks = await hooksFor();
    const email = `${unique('spd-optional')}@example.test`;
    const t = await workspace([email], 'optional');
    const userId = t.users[email] as string;
    const onTenant = await hooks.before(data(userId), at(t.host, '/sign-in/email-otp'));
    expect(onTenant.data).toMatchObject({ methods: ['email-code'], pending: null });
    const onApp = await hooks.before(data(userId), at(appHost(), '/sign-in/email-otp'));
    expect(onApp.data).toMatchObject({ methods: ['email-code'], pending: null, tenantId: null });
  });
});

describe('gateSession (before the library)', () => {
  const lookup = (
    path: string,
    session: Record<string, unknown> | null,
    user: Record<string, unknown> | null = { twoFactorEnabled: false },
    withUser = true,
  ): SessionLookupContext => ({
    path,
    headers: new Headers({ host: appHost() }),
    getSignedCookie: async () => (session ? 'token' : null),
    context: {
      secret: 'secret',
      authCookies: { sessionToken: { name: 'erp.session_token' } },
      internalAdapter: {
        findSession: async () =>
          session
            ? ({
                session: { id: newId(), userId: 'u', ...session },
                ...(withUser ? { user } : {}),
              } as never)
            : null,
        findUserById: async () => user,
      },
    },
  });
  const row = (over: Record<string, unknown> = {}) => ({
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 3600_000),
    authenticatedAt: new Date(),
    methods: ['email-code'],
    pending: null,
    tenantId: null,
    supportStaffId: null,
    ...over,
  });
  const ALLOWED_PENDING = ['/two-factor/enable', '/two-factor/verify-totp'];

  it('gates every allowed route that works inside a session', () => {
    expect([...SESSION_GATED_ROUTES].sort()).toEqual(
      [
        '/organization/accept-invitation',
        '/two-factor/enable',
        '/two-factor/disable',
        '/two-factor/generate-backup-codes',
        '/two-factor/verify-totp',
        '/two-factor/verify-backup-code',
        '/passkey/generate-register-options',
        '/passkey/verify-registration',
        '/passkey/delete-passkey',
      ].sort(),
    );
  });

  it('an insufficient session is refused on every gated route (401)', async () => {
    const insufficient = row();
    for (const path of SESSION_GATED_ROUTES) {
      await expect(
        gateSession(lookup(path, insufficient, { twoFactorEnabled: true })),
        path,
      ).rejects.toMatchObject({ statusCode: 401 });
      // The person read through the adapter when the session lookup does not give them.
      await expect(
        gateSession(lookup(path, insufficient, { twoFactorEnabled: true }, false)),
        path,
      ).rejects.toMatchObject({ statusCode: 401 });
    }
    // With a second factor in its methods the same person's session passes.
    for (const path of SESSION_GATED_ROUTES) {
      await expect(
        gateSession(
          lookup(path, row({ methods: ['email-code', 'totp'] }), { twoFactorEnabled: true }),
        ),
        path,
      ).resolves.toBeUndefined();
    }
    // A route outside the gate is left alone; so is a request without a session.
    await expect(
      gateSession(lookup('/sign-in/email-otp', insufficient, { twoFactorEnabled: true })),
    ).resolves.toBeUndefined();
    await expect(gateSession(lookup('/two-factor/enable', null))).resolves.toBeUndefined();
  });

  it('a pending session reaches only enable and the enrolment code (403 SIGNIN_REQUIRED elsewhere)', async () => {
    const pending = row({ pending: 'second-factor' });
    for (const path of SESSION_GATED_ROUTES) {
      const gate = gateSession(lookup(path, pending));
      if (ALLOWED_PENDING.includes(path)) await expect(gate, path).resolves.toBeUndefined();
      else {
        await expect(gate, path).rejects.toMatchObject({
          statusCode: 403,
          body: { code: 'SIGNIN_REQUIRED', reason: 'second-factor' },
        });
      }
    }
    // `/get-session` and `/sign-out` are not gated at all.
    for (const path of ['/get-session', '/sign-out']) {
      await expect(gateSession(lookup(path, pending)), path).resolves.toBeUndefined();
    }
  });

  it('a full session passes; the passkey routes ask a sign-in no older than 15 minutes', async () => {
    for (const path of SESSION_GATED_ROUTES) {
      await expect(gateSession(lookup(path, row())), path).resolves.toBeUndefined();
    }
    const stale = row({ authenticatedAt: new Date(Date.now() - 16 * 60_000) });
    for (const path of SESSION_GATED_ROUTES) {
      const gate = gateSession(lookup(path, stale));
      if (PASSKEY_SESSION_ROUTES.includes(path)) {
        await expect(gate, path).rejects.toMatchObject({
          statusCode: 403,
          body: { code: 'SIGNIN_REQUIRED', reason: 'fresh' },
        });
      } else await expect(gate, path).resolves.toBeUndefined();
    }
    // A support session is outside the rule (guardSecondFactor keeps it off the authenticator).
    await expect(
      gateSession(
        lookup('/organization/accept-invitation', row({ supportStaffId: newId() }), {
          twoFactorEnabled: true,
        }),
      ),
    ).resolves.toBeUndefined();
  });
});

describe('the enrolment-only session through the routes and the API', () => {
  /** An invited person signed in with the email code: the session waits for the second factor. */
  async function invitedAndPending() {
    const s = secondFactorSetup();
    const app = testApp({ auth: s.auth });
    const owner = `${unique('spd-owner')}@example.test`;
    const t = await workspace([owner]);
    const email = `${unique('spd-invited')}@example.test`;
    const invited = await invitation(t.tenantId, t.users[owner] as string, email);

    const jar = new Jar();
    const at = async (path: string, body: unknown) =>
      jar.take(await s.router.fetch(post(t.host, path, body, jar.header())));
    expect((await at('/email-otp/send-verification-otp', { email, type: 'sign-in' })).status).toBe(
      200,
    );
    const signedIn = await at('/sign-in/email-otp', { email, otp: s.lastCode(email) });
    expect(signedIn.status).toBe(200);
    const userId = await userIdOf(email);
    const [opened] = await sessionRows(userId);
    expect(opened).toMatchObject({
      methods: ['email-code'],
      pending: 'second-factor',
      tenant_id: t.tenantId,
    });
    return { s, app, t, invited, jar, at, userId, opened };
  }

  // Every tenant procedure, in slices of one case each: the contract grows with every track, and
  // one case over all of it came near the time limit. Together the slices are the whole list.
  const tenantProcedures = procedures.filter((p) => p.scope === 'tenant');
  const SLICE = 64;
  const slices = Array.from({ length: Math.ceil(tenantProcedures.length / SLICE) }, (_, n) => ({
    part: `${n + 1}`,
    paths: tenantProcedures.slice(n * SLICE, (n + 1) * SLICE).map((p) => p.path),
  }));

  it('the slices below are every tenant procedure, each once', () => {
    expect(tenantProcedures.length).toBeGreaterThan(20);
    expect(slices.flatMap((x) => x.paths)).toEqual(tenantProcedures.map((p) => p.path));
  });

  it.each(slices)(
    'an enrolment-only session gets SIGNIN_REQUIRED with the reason from every procedure (part $part)',
    async ({ paths }) => {
      const { app, t, invited, jar, userId, opened } = await invitedAndPending();
      const client = app.as({ cookie: jar.header() }, t.host);
      for (const path of paths) {
        const answer = await client.call(path);
        expect(answer.status, path).toBe(403);
        expect(answer.data as ErrorBody, path).toMatchObject({
          code: 'SIGNIN_REQUIRED',
          data: { reason: 'second-factor', secondFactor: true },
        });
      }
      // The walk changed nothing: the session still waits for the second factor.
      // It is the same one session, and the invitation is still open.
      const rows = await sessionRows(userId);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.pending).toBe('second-factor');
      expect(rows[0]?.authenticated_at?.getTime()).toBe(opened?.authenticated_at?.getTime());
      expect(await invitationStatus(invited)).toBe('pending');
    },
  );

  it('signs an invited person in as enrolment-only, gates the routes, and becomes full at the first code', async () => {
    const { s, app, t, invited, jar, at, userId, opened } = await invitedAndPending();

    // The sign-in options of the host say so; the library's own session read still answers.
    const client = app.as({ cookie: jar.header() }, t.host);
    const options = await client.get('/api/signin/options');
    expect(((await options.json()) as { session: string }).session).toBe('pending');
    const own = await s.router.fetch(
      new Request(`https://${t.host}/api/auth/get-session`, {
        headers: { origin: `https://${t.host}`, cookie: jar.header() },
      }),
    );
    expect(own.status).toBe(200);

    // The API refuses the same session before the enrolment (every procedure: the cases above).
    const gated = await client.call('me.get');
    expect(gated.status).toBe(403);
    expect(gated.data as ErrorBody).toMatchObject({
      code: 'SIGNIN_REQUIRED',
      data: { reason: 'second-factor', secondFactor: true },
    });

    // Accepting the invitation and a backup code inside the session: refused before the library.
    const accept = await at('/organization/accept-invitation', { invitationId: invited });
    expect(accept.status).toBe(403);
    expect(await accept.json()).toMatchObject({ code: 'SIGNIN_REQUIRED', reason: 'second-factor' });
    expect(await invitationStatus(invited)).toBe('pending');
    const backup = await at('/two-factor/verify-backup-code', { code: 'abcde-fghij' });
    expect(backup.status).toBe(403);

    // Enrolment: enable, then the first right code. The session becomes full and keeps its time.
    const enabled = await at('/two-factor/enable', {});
    expect(enabled.status).toBe(200);
    const { totpURI } = (await enabled.json()) as { totpURI: string };
    const secret = base32.decode(
      new URL(totpURI).searchParams.get('secret') as string,
    ) as Uint8Array;
    expect((await sessionRows(userId))[0]?.pending).toBe('second-factor');
    const confirmed = await at('/two-factor/verify-totp', {
      code: (await totpCodes(secret)).right,
    });
    expect(confirmed.status).toBe(200);
    const rows = await sessionRows(userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      methods: ['email-code', 'totp'],
      pending: null,
      tenant_id: t.tenantId,
    });
    expect(rows[0]?.authenticated_at?.getTime()).toBe(opened?.authenticated_at?.getTime());

    // Now full: the invitation is accepted and the procedures answer.
    const accepted = await at('/organization/accept-invitation', { invitationId: invited });
    expect(accepted.status, await accepted.clone().text()).toBe(200);
    expect(await invitationStatus(invited)).toBe('accepted');
    const me = await app.as({ cookie: jar.header() }, t.host).call('me.get');
    expect(me.status, JSON.stringify(me.data)).toBe(200);
  });

  it('a person with an authenticator signs in with it and gets a full session; a tenant without the requirement gives full sessions', async () => {
    const s = secondFactorSetup();
    const app = testApp({ auth: s.auth });
    const person = await s.enrolledPerson('spd-enrolled');
    const t = await workspace([person.email]);
    const jar = new Jar();
    const at = async (path: string, body: unknown) =>
      jar.take(await s.router.fetch(post(t.host, path, body, jar.header())));
    await at('/email-otp/send-verification-otp', { email: person.email, type: 'sign-in' });
    const challenge = await at('/sign-in/email-otp', {
      email: person.email,
      otp: s.lastCode(person.email),
    });
    expect(challenge.status).toBe(200);
    expect(await sessionRows(person.userId)).toEqual([]);
    const verified = await at('/two-factor/verify-totp', {
      code: (await totpCodes(person.secret)).right,
    });
    expect(verified.status).toBe(200);
    const [row] = await sessionRows(person.userId);
    expect(row).toMatchObject({ methods: ['email-code', 'totp'], pending: null });
    expect((await app.as({ cookie: jar.header() }, t.host).call('me.get')).status).toBe(200);

    // Control: the same sign-in without an authenticator on a tenant that does not require one.
    const member = `${unique('spd-plain')}@example.test`;
    const plain = await workspace([member], 'optional');
    const other = new Jar();
    other.take(
      await s.router.fetch(
        post(plain.host, '/email-otp/send-verification-otp', { email: member, type: 'sign-in' }),
      ),
    );
    other.take(
      await s.router.fetch(
        post(plain.host, '/sign-in/email-otp', { email: member, otp: s.lastCode(member) }),
      ),
    );
    expect((await sessionRows(plain.users[member] as string))[0]?.pending).toBeNull();
    expect((await app.as({ cookie: other.header() }, plain.host).call('me.get')).status).toBe(200);
  });
});

describe('hand-off refusals', () => {
  it('tenants.handoff answers SIGNIN_REQUIRED before a link for a sign-in without the second factor the tenant requires', async () => {
    const s = secondFactorSetup();
    const app = testApp({ auth: s.auth });
    const owner = `${unique('spd-ho')}@example.test`;
    const t = await workspace([owner]);
    const ownerId = t.users[owner] as string;
    const jar = new Jar();
    expect((await s.signInByCode(jar, owner)).status).toBe(200);
    const count = await handoffCount(ownerId);
    const answer = await app.as({ cookie: jar.header() }, appHost()).call('tenants.handoff', {
      tenantId: t.tenantId,
    });
    expect(answer.status, JSON.stringify(answer.data)).toBe(403);
    expect(answer.data as ErrorBody).toMatchObject({
      code: 'SIGNIN_REQUIRED',
      data: { reason: 'second-factor', secondFactor: true },
    });
    expect(await handoffCount(ownerId)).toBe(count);

    // Control: with the authenticator in the sign-in, the hand-off is made and redeemed into a
    // full session on the workspace.
    const person = await s.enrolledPerson('spd-ho-enrolled');
    const t2 = await workspace([person.email]);
    const strong = new Jar();
    await s.signInByCode(strong, person.email);
    const verified = await s.send(strong, '/two-factor/verify-totp', {
      code: (await totpCodes(person.secret)).right,
    });
    expect(verified.status).toBe(200);
    const made = await app.as({ cookie: strong.header() }, appHost()).call('tenants.handoff', {
      tenantId: t2.tenantId,
    });
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const url = new URL((made.data as { url: string }).url);
    const redeemed = await app.as(null, t2.host).get(url.pathname + url.search);
    expect(redeemed.status).toBe(302);
    const onTenant = (await sessionRows(person.userId)).filter((r) => r.tenant_id === t2.tenantId);
    expect(onTenant).toHaveLength(1);
    expect(onTenant[0]).toMatchObject({ methods: ['email-code', 'totp'], pending: null });
  });

  it('tenants.handoff refuses a session that is not full: enrolment-only, or without the authenticator its person has', async () => {
    const s = secondFactorSetup();
    const person = await s.enrolledPerson('spd-ho-state');
    const plainEmail = `${unique('spd-ho-plain')}@example.test`;
    const plainId = await findOrCreateUser(plainEmail, s.auth);
    // Signed in on the platform address: the person with the authenticator through it, the other
    // with the emailed code. Their cookies let the target lookup of a full session run.
    const strong = new Jar();
    await s.signInByCode(strong, person.email);
    const verified = await s.send(strong, '/two-factor/verify-totp', {
      code: (await totpCodes(person.secret)).right,
    });
    expect(verified.status).toBe(200);
    const weak = new Jar();
    expect((await s.signInByCode(weak, plainEmail)).status).toBe(200);
    const cookieOf: Record<string, string> = {
      [person.userId]: strong.header(),
      [plainId]: weak.header(),
    };
    const handoff = (userId: string, email: string, session: Record<string, unknown>) =>
      call(
        tenants.handoff,
        { tenantId: newId() },
        {
          context: {
            user: { id: userId, email, name: '' },
            session: {
              sessionId: newId(),
              token: newId(),
              userId,
              email,
              tenantId: null,
              expiresAt: new Date(Date.now() + 3600_000),
              supportStaffId: null,
              authenticatedAt: new Date(),
              remember: false,
              pending: null,
              ...session,
            },
            headers: new Headers({ host: appHost(), cookie: cookieOf[userId] ?? '' }),
            auth: s.auth,
          } as never,
        },
      );
    const refusal = async (promise: Promise<unknown>) => {
      const error = await promise.then(
        () => null,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(ORPCError);
      return {
        code: (error as ORPCError<string, unknown>).code,
        data: (error as ORPCError<string, unknown>).data,
      };
    };
    // The person has an authenticator; the session read before holds no second factor.
    expect(
      await refusal(handoff(person.userId, person.email, { methods: ['email-code'] })),
    ).toEqual({ code: 'SIGNIN_REQUIRED', data: { reason: 'second-factor', secondFactor: true } });
    // An enrolment-only session.
    expect(
      await refusal(
        handoff(plainId, plainEmail, { methods: ['email-code'], pending: 'second-factor' }),
      ),
    ).toEqual({ code: 'SIGNIN_REQUIRED', data: { reason: 'second-factor', secondFactor: true } });
    // Control: full sessions pass this check and reach the target lookup (an unknown tenant).
    expect(
      await refusal(handoff(person.userId, person.email, { methods: ['email-code', 'totp'] })),
    ).toMatchObject({ code: 'NOT_FOUND' });
    expect(await refusal(handoff(plainId, plainEmail, { methods: ['email-code'] }))).toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(
      await hasAuthenticator((await instanceOf(s.auth).$context).internalAdapter, plainId),
    ).toBe(false);

    // Through the API such a session is no session: 401.
    const app = testApp({ auth: s.auth });
    await sql('update auth."user" set two_factor_enabled = true where id = $1::uuid', [plainId]);
    const answer = await app.as({ cookie: weak.header() }, appHost()).call('tenants.handoff', {
      tenantId: newId(),
    });
    expect(answer.status).toBe(401);
  });

  it('the redeem route refuses the same: no second factor for a tenant that requires one, or a person with an authenticator', async () => {
    const s = secondFactorSetup();
    const app = testApp({ auth: s.auth });
    const owner = `${unique('spd-rd')}@example.test`;
    const t = await workspace([owner]);
    const ownerId = t.users[owner] as string;
    const person = await s.enrolledPerson('spd-rd-enrolled');
    const optional = await workspace([person.email], 'optional');
    const cases: [string, SeededTenant, string, string[]][] = [
      ['no second factor, required', t, ownerId, ['email-code']],
      ['an authenticator, not in the sign-in', optional, person.userId, ['email-code']],
    ];
    for (const [why, tenant, userId, methods] of cases) {
      const ticket = await platformApi('client').signin_handoff_create(userId, tenant.tenantId, {
        methods,
        authenticatedAt: new Date(),
        remember: false,
      });
      const path = `/api/handoff/redeem?token=${ticket.token}`;
      const res = await app.as(null, tenant.host).get(path);
      expect(res.status, why).toBe(403);
      expect(res.headers.getSetCookie(), why).toEqual([]);
      expect(
        (await sessionRows(userId)).filter((r) => r.tenant_id === tenant.tenantId),
        why,
      ).toEqual([]);
      expect((await app.as(null, tenant.host).get(path)).status, `${why}: spent`).toBe(404);
    }
    // Control: with the second factor carried, both open a full session.
    for (const [why, tenant, userId] of cases) {
      const ticket = await platformApi('client').signin_handoff_create(userId, tenant.tenantId, {
        methods: ['email-code', 'totp'],
        authenticatedAt: new Date(),
        remember: false,
      });
      const res = await app.as(null, tenant.host).get(`/api/handoff/redeem?token=${ticket.token}`);
      expect(res.status, `control: ${why}`).toBe(302);
    }
  });
});

describe('removing totp from SIGNIN_METHODS', () => {
  it('logs the start-up warning whenever SIGNIN_METHODS is set and lacks totp', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const warned = () => warn.mock.calls.some(([text]) => text === TOTP_REMOVED_WARNING);
    assertSigninConfig({ SIGNIN_METHODS: 'password', APP_ENV: 'test' });
    expect(warned()).toBe(true);
    expect(TOTP_REMOVED_WARNING).toMatch(/passkey/);
    expect(TOTP_REMOVED_WARNING).toMatch(/never remove "totp"/i);
    warn.mockClear();
    assertSigninConfig({ SIGNIN_METHODS: 'password,totp', APP_ENV: 'test' });
    expect(warned()).toBe(false);
    // Dormant: nothing is offered, nothing to warn about at every start.
    assertSigninConfig({ SIGNIN_METHODS: '', APP_ENV: 'test' });
    assertSigninConfig({ APP_ENV: 'test' });
    expect(warned()).toBe(false);
  });

  it('a person who enrolled gets no session from the emailed code once totp is switched off', async () => {
    const s = secondFactorSetup();
    const person = await s.enrolledPerson('spd-removed');
    vi.stubEnv('SIGNIN_METHODS', 'password');
    const jar = new Jar();
    const first = await s.signInByCode(jar, person.email);
    expect(first.status).toBeLessThan(500);
    expect(await sessionRows(person.userId)).toEqual([]);
    expect(await s.sessionOf(jar)).toBeNull();
    // The challenge cannot be finished: its routes are closed.
    const second = await s.send(jar, '/two-factor/verify-totp', {
      code: (await totpCodes(person.secret)).right,
    });
    expect(second.status).toBe(404);
    expect(await sessionRows(person.userId)).toEqual([]);
    // Dormant again: the same.
    vi.stubEnv('SIGNIN_METHODS', '');
    const again = new Jar();
    await s.signInByCode(again, person.email);
    expect(await sessionRows(person.userId)).toEqual([]);
    expect(await s.sessionOf(again)).toBeNull();
  });
});
