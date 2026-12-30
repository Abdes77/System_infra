// The session rule (docs/design/part-05.md 2.8, 2.10 and 4.2; docs/contracts/tenancy.md §6.1,
// §6.4, §6.6; step T05S04). What a new session records comes from the route that creates it and
// the host's policy, never from input; `x-erp-remember` only selects one of the policy's idle
// limits; the library never extends a session, `touchIfDue` calls `signin_session_touch` only
// under 90 % of the idle limit and never for a support session; a session that races a policy
// change is deleted; R-A refuses and its second layer treats a weak session as absent. The
// database is wrapped with a counter (`authDb` and `platformApi` of `@erp/db`), so a test sees
// every statement `getSession` sends.
import { createHash, randomBytes } from 'node:crypto';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, withConn } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  type AuthDeps,
  authRouter,
  createAuth,
  createHandoffSession,
  createSupportSession,
  findOrCreateUser,
  getSession,
} from '../../src/auth/index.ts';
import { instanceOf } from '../../src/auth/instance.ts';
import { sessionCreateHooks } from '../../src/auth/signin-hooks.ts';
import {
  assertFreshSignIn,
  methodsOfRoute,
  sessionState,
  touchDue,
  touchIfDue,
} from '../../src/auth/signin-session.ts';
import { codeBox, cookieOf, sql, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** What the counter saw while `on`. */
const probe = vi.hoisted(() => ({ on: false, log: [] as string[] }));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  type Runner = { query: (text: string, params?: readonly unknown[]) => Promise<unknown[]> };
  const counting = (runner: Runner) => ({
    query: (text: string, params?: readonly unknown[]) => {
      if (probe.on) probe.log.push(text);
      return runner.query(text, params);
    },
  });
  return {
    ...real,
    authDb: (...args: Parameters<typeof real.authDb>) => {
      const db = real.authDb(...args);
      return {
        ...counting(db),
        transaction: <T>(fn: (tx: Runner) => Promise<T>) =>
          db.transaction((tx) => fn(counting(tx))),
      };
    },
    platformApi: (...args: Parameters<typeof real.platformApi>) => {
      const api = real.platformApi(...args);
      return new Proxy(api, {
        get(target, key, receiver) {
          const value = Reflect.get(target, key, receiver);
          if (typeof value !== 'function') return value;
          return (...call: unknown[]) => {
            if (probe.on) probe.log.push(`platform_api.${String(key)}`);
            return value.apply(target, call);
          };
        },
      });
    },
  };
});

/** Runs `fn` with the counter on; what it sent. */
async function counted<T>(fn: () => Promise<T>): Promise<{ result: T; sent: string[] }> {
  probe.log = [];
  probe.on = true;
  try {
    const result = await fn();
    return { result, sent: [...probe.log] };
  } finally {
    probe.on = false;
  }
}

const HOUR = 3600;
const DAY = 86400;
const APP_HOST = `app.${process.env.APP_DOMAIN ?? 'erp.test'}`;

afterEach(() => {
  vi.unstubAllEnvs();
});

/** A request to a sign-in route as a browser on that hostname sends it. */
function authPost(
  host: string,
  path: string,
  body: unknown,
  extra: Record<string, string> = {},
): Request {
  return new Request(`https://${host}/api/auth${path}`, {
    method: 'POST',
    headers: { origin: `https://${host}`, 'content-type': 'application/json', ...extra },
    body: JSON.stringify(body),
  });
}

/** A client instance with a code box; `deps` add to it. */
function instance(deps: AuthDeps = {}) {
  const box = codeBox();
  const auth = createAuth({ sendCode: box.sendCode, ...deps });
  return { auth, router: authRouter(auth), box };
}

/** Signs in by emailed code; the response of the sign-in. */
async function signInByCode(
  setup: ReturnType<typeof instance>,
  host: string,
  email: string,
  options: { headers?: Record<string, string>; body?: Record<string, unknown> } = {},
): Promise<Response> {
  const send = authPost(host, '/email-otp/send-verification-otp', { email, type: 'sign-in' });
  await setup.router.fetch(send);
  const otp = setup.box.codes.get(email);
  return setup.router.fetch(
    authPost(host, '/sign-in/email-otp', { email, otp, ...options.body }, options.headers),
  );
}

interface Row {
  id: string;
  methods: string[] | null;
  authenticated_at: Date | null;
  remember: boolean | null;
  idle_seconds: number | null;
  absolute_expires_at: Date | null;
  pending: string | null;
  expires_at: Date;
  created_at: Date;
}

/** The session rows of a user, oldest first. */
async function sessionsOf(userId: string): Promise<Row[]> {
  return (await sql(
    `select id::text, methods, authenticated_at, remember, idle_seconds, absolute_expires_at,
            pending, expires_at, created_at
       from auth.session where user_id = $1::uuid order by created_at, id`,
    [userId],
  )) as unknown as Row[];
}

const userIdOf = async (res: Response): Promise<string> =>
  ((await res.clone().json()) as { user: { id: string } }).user.id;

const near = (a: Date | null | undefined, b: number, ms = 60_000) =>
  Math.abs((a?.getTime() ?? 0) - b) < ms;

const requestOf = (host: string, cookie: string) =>
  new Request(`https://${host}/`, { headers: { cookie } });

/** Inserts a policy row for the tenant (the default reader is replaced by `tenantFeatures`). */
async function insertPolicy(
  tenant: Awaited<ReturnType<typeof createTestTenant>>,
  methods: string,
): Promise<void> {
  await withConn('migrator', tenant.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    await c.query(
      `insert into tenant.signin_policy
         (tenant_id, methods, second_factor, idle_minutes, remember_idle_days, absolute_hours)
       values ($1::uuid, $2::text[], 'optional', 720, 30, 2160)`,
      [tenant.tenantId, methods],
    );
    await c.query('commit');
  });
}

/** A redeemed hand-off of `kind` for the user and tenant (0122, 0123), as the redeem route leaves it. */
async function redeemedHandoff(
  userId: string,
  tenantId: string,
  kind: 'self' | 'support',
): Promise<{ id: string; staffId: string }> {
  const handoff = { id: newId(), staffId: newId() };
  const hash = createHash('sha256').update(randomBytes(32).toString('hex')).digest('hex');
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.handoffs
         (id, token_hash, kind, user_id, tenant_id, staff_id, expires_at, used_at)
       values ($1::uuid, $2, $3, $4::uuid, $5::uuid, $6::uuid, now() + interval '1 minute', now())`,
      [handoff.id, hash, kind, userId, tenantId, kind === 'support' ? handoff.staffId : null],
    ),
  );
  return handoff;
}

describe('what a new session gets: methods from the route, never from input', () => {
  it('each route gives its methods (design 4.2)', () => {
    expect(methodsOfRoute('/sign-in/email-otp', undefined, null)).toEqual(['email-code']);
    expect(methodsOfRoute('/sign-in/email', undefined, null)).toEqual(['password']);
    expect(methodsOfRoute('/passkey/verify-authentication', undefined, null)).toEqual(['passkey']);
    expect(methodsOfRoute('/callback/:id', { id: 'google' }, null)).toEqual(['google']);
    expect(methodsOfRoute('/callback/:id', { id: 'microsoft' }, null)).toEqual(['microsoft']);
    expect(methodsOfRoute('/callback/:id', { id: 'github' }, null)).toBeNull();
    const old = { createdAt: new Date(), expiresAt: new Date(), methods: ['password'] };
    // Enrolment inside a session: the old session's methods plus totp.
    expect(methodsOfRoute('/two-factor/verify-totp', undefined, old)).toEqual(['password', 'totp']);
    // A row from before the release reads as an emailed code.
    const legacy = { createdAt: new Date(), expiresAt: new Date() };
    expect(methodsOfRoute('/two-factor/verify-totp', undefined, legacy)).toEqual([
      'email-code',
      'totp',
    ]);
    // After a challenge the first factor comes from the step cookie (T05S08a): none yet.
    expect(methodsOfRoute('/two-factor/verify-totp', undefined, null)).toBeNull();
    expect(methodsOfRoute('/two-factor/verify-backup-code', undefined, null)).toBeNull();
    expect(methodsOfRoute('/organization/accept-invitation', undefined, null)).toBeNull();
    expect(methodsOfRoute(undefined, undefined, null)).toBeNull();
  });

  it('the emailed code on a legacy tenant: {email-code}, now, idle 30 days, total 90 days', async () => {
    const setup = instance();
    const tenant = await createTestTenant();
    const res = await signInByCode(setup, tenant.host, `${unique('code')}@example.test`);
    expect(res.status).toBe(200);
    const [row] = await sessionsOf(await userIdOf(res));
    const now = Date.now();
    expect(row?.methods).toEqual(['email-code']);
    expect(near(row?.authenticated_at, now)).toBe(true);
    expect(row?.remember).toBe(false);
    expect(row?.idle_seconds).toBe(30 * DAY);
    expect(near(row?.absolute_expires_at, now + 90 * DAY * 1000)).toBe(true);
    expect(near(row?.expires_at, now + 30 * DAY * 1000)).toBe(true);
    expect(row?.pending).toBeNull();
    const session = await getSession(requestOf(tenant.host, cookieOf(res)), setup.auth);
    expect(session).toMatchObject({ methods: ['email-code'], remember: false, pending: null });
    expect(session?.authenticatedAt.getTime()).toBe(row?.authenticated_at?.getTime());
  });

  it('request input naming any of the six fields changes nothing', async () => {
    const setup = instance();
    const tenant = await createTestTenant();
    const forged = {
      methods: ['passkey', 'totp'],
      authenticatedAt: '2000-01-01T00:00:00Z',
      authenticated_at: '2000-01-01T00:00:00Z',
      remember: true,
      idleSeconds: 999_999_999,
      idle_seconds: 999_999_999,
      absoluteExpiresAt: '2100-01-01T00:00:00Z',
      absolute_expires_at: '2100-01-01T00:00:00Z',
      pending: 'second-factor',
      expiresAt: '2100-01-01T00:00:00Z',
    };
    const res = await signInByCode(setup, tenant.host, `${unique('forge')}@example.test`, {
      body: forged,
    });
    expect(res.status).toBe(200);
    const [row] = await sessionsOf(await userIdOf(res));
    const now = Date.now();
    expect(row?.methods).toEqual(['email-code']);
    expect(near(row?.authenticated_at, now)).toBe(true);
    expect(row?.remember).toBe(false);
    expect(row?.idle_seconds).toBe(30 * DAY);
    expect(near(row?.absolute_expires_at, now + 90 * DAY * 1000)).toBe(true);
    expect(near(row?.expires_at, now + 30 * DAY * 1000)).toBe(true);
    expect(row?.pending).toBeNull();
  });

  it('x-erp-remember: 1 selects the remembered idle limit only where the policy offers it', async () => {
    // A tenant with `signin.methods` and no row: the default policy (12 hours; 30 days remembered).
    const offered = instance({ tenantFeatures: async () => ['signin.methods'] });
    const tenant = await createTestTenant();
    const now = Date.now();
    const plain = await signInByCode(offered, tenant.host, `${unique('plain')}@example.test`);
    const [p] = await sessionsOf(await userIdOf(plain));
    expect([p?.remember, p?.idle_seconds]).toEqual([false, 12 * HOUR]);
    expect(near(p?.expires_at, now + 12 * HOUR * 1000)).toBe(true);

    const stay = await signInByCode(offered, tenant.host, `${unique('stay')}@example.test`, {
      headers: { 'x-erp-remember': '1' },
    });
    const [s] = await sessionsOf(await userIdOf(stay));
    expect([s?.remember, s?.idle_seconds]).toEqual([true, 30 * DAY]);
    expect(near(s?.expires_at, now + 30 * DAY * 1000)).toBe(true);
    expect(near(s?.absolute_expires_at, now + 90 * DAY * 1000)).toBe(true);

    // Any other value is no choice.
    const other = await signInByCode(offered, tenant.host, `${unique('other')}@example.test`, {
      headers: { 'x-erp-remember': 'true' },
    });
    const [o] = await sessionsOf(await userIdOf(other));
    expect([o?.remember, o?.idle_seconds]).toEqual([false, 12 * HOUR]);

    // A legacy tenant offers no box: the header selects nothing.
    const legacy = instance();
    const old = await createTestTenant();
    const res = await signInByCode(legacy, old.host, `${unique('legacy')}@example.test`, {
      headers: { 'x-erp-remember': '1' },
    });
    const [l] = await sessionsOf(await userIdOf(res));
    expect([l?.remember, l?.idle_seconds]).toEqual([false, 30 * DAY]);
  });

  it("a method the host's policy refuses creates no session", async () => {
    vi.stubEnv('SIGNIN_METHODS', 'password');
    const tenant = await createTestTenant();
    const setup = instance({
      builtMethods: ['password'],
      // This tenant has both keys; any other has neither (legacy).
      tenantFeatures: async (id) =>
        id === tenant.tenantId ? ['signin.methods', 'signin.policy'] : [],
    });
    await insertPolicy(tenant, '{password}');
    const email = `${unique('refused')}@example.test`;
    // The router already keeps the emailed code's routes closed on this host (tenancy §7.1 (c))...
    const routed = await signInByCode(setup, tenant.host, email);
    expect(routed.status).toBe(404);
    // ...and the session hook refuses it all the same when the library is reached directly.
    await setup.auth.handler(
      authPost(tenant.host, '/email-otp/send-verification-otp', { email, type: 'sign-in' }),
    );
    const otp = setup.box.codes.get(email);
    const res = await setup.auth.handler(
      authPost(tenant.host, '/sign-in/email-otp', { email, otp }),
    );
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code?: string }).code).toBe('method_not_allowed');
    expect(cookieOf(res)).not.toMatch(/session_token=/);
    const userId = await findOrCreateUser(email, setup.auth);
    expect(await sessionsOf(userId)).toEqual([]);

    // The password the policy accepts gets a session that records it.
    const context = await instanceOf(setup.auth).$context;
    await sql('update auth."user" set email_verified = true where id = $1::uuid', [userId]);
    const password = 'correct horse battery staple';
    await context.internalAdapter.linkAccount({
      userId,
      providerId: 'credential',
      accountId: userId,
      password: await context.password.hash(password),
    });
    const ok = await setup.router.fetch(
      authPost(tenant.host, '/sign-in/email', { email, password }, { 'x-erp-remember': '1' }),
    );
    expect(ok.status).toBe(200);
    const [row] = await sessionsOf(userId);
    expect(row?.methods).toEqual(['password']);
    // The row's limits: 720 minutes, 30 days remembered, 2160 hours.
    expect([row?.remember, row?.idle_seconds]).toEqual([true, 30 * DAY]);

    // On a legacy tenant the same password is refused: only the emailed code is accepted there.
    const legacy = await createTestTenant();
    const refused = await setup.auth.handler(
      authPost(legacy.host, '/sign-in/email', { email, password }),
    );
    expect(refused.status).toBe(403);
    expect(await sessionsOf(userId)).toHaveLength(1);
  });

  it('a hand-off session made without values keeps the six columns null; a support session gets {support} and its one-hour end', async () => {
    const setup = instance();
    const tenant = await createTestTenant();
    const userId = await findOrCreateUser(`${unique('handoff')}@example.test`, setup.auth);
    const self = await redeemedHandoff(userId, tenant.tenantId, 'self');
    await createHandoffSession(userId, tenant.tenantId, self.id, tenant.host, setup.auth);
    const [h] = await sessionsOf(userId);
    expect([
      h?.methods,
      h?.authenticated_at,
      h?.remember,
      h?.idle_seconds,
      h?.absolute_expires_at,
      h?.pending,
    ]).toEqual([null, null, null, null, null, null]);
    expect(near(h?.expires_at, Date.now() + 30 * DAY * 1000)).toBe(true);

    const other = await findOrCreateUser(`${unique('support')}@example.test`, setup.auth);
    const support = await redeemedHandoff(other, tenant.tenantId, 'support');
    const end = new Date(Date.now() + HOUR * 1000);
    const made = await createSupportSession(
      other,
      tenant.tenantId,
      support.id,
      support.staffId,
      setup.auth,
      end,
      tenant.host,
    );
    const [s] = await sessionsOf(other);
    expect(s?.methods).toEqual(['support']);
    expect(Math.abs((s?.expires_at.getTime() ?? 0) - end.getTime())).toBeLessThan(1000);
    const cookie = made.setCookie.split(';')[0] ?? '';
    const session = await getSession(requestOf(tenant.host, cookie), setup.auth);
    expect(session?.methods).toEqual(['support']);
  });
});

describe('rule R-A and its second layer', () => {
  it('a person with an authenticator gets no session from a method without a second factor', async () => {
    vi.stubEnv('SIGNIN_METHODS', 'google,passkey');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'session-google');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', 'session-google-secret');
    const setup = instance({ builtMethods: ['google', 'passkey'] });
    const userId = await findOrCreateUser(`${unique('ra')}@example.test`, setup.auth);
    await sql('update auth."user" set two_factor_enabled = true where id = $1::uuid', [userId]);
    const context = await instanceOf(setup.auth).$context;
    const hooks = sessionCreateHooks({ builtMethods: ['google', 'passkey'] }, async () => ({
      findUserById: (id: string) => context.internalAdapter.findUserById(id),
      deleteSession: (token: string) => context.internalAdapter.deleteSession(token),
    }));
    const data = { userId, token: newId(), expiresAt: new Date(), createdAt: new Date() };
    const headers = new Headers({ host: APP_HOST });
    await expect(
      hooks.before(data, { path: '/callback/:id', params: { id: 'google' }, headers }),
    ).rejects.toMatchObject({ body: { code: 'second_factor_required' } });
    // A passkey counts as both factors.
    const passkey = await hooks.before(data, { path: '/passkey/verify-authentication', headers });
    expect(passkey.data.methods).toEqual(['passkey']);
    // A server call without values counts as an emailed code: refused too.
    await expect(hooks.before(data, null)).rejects.toMatchObject({
      body: { code: 'second_factor_required' },
    });
  });

  it('the second layer: a session without a second factor of a person with an authenticator is absent; enrolment keeps the sign-in', async () => {
    const setup = instance();
    const tenant = await createTestTenant();
    const email = `${unique('layer')}@example.test`;
    const first = await signInByCode(setup, tenant.host, email);
    const second = await signInByCode(setup, tenant.host, email);
    const userId = await userIdOf(first);
    const [a] = await sessionsOf(userId);

    // Enrolment inside the first session (the library's own route, as server code may call it).
    const library = setup.auth.handler;
    const enabled = await library(
      authPost(tenant.host, '/two-factor/enable', {}, { cookie: cookieOf(first) }),
    );
    expect(enabled.status).toBe(200);
    const uri = ((await enabled.json()) as { totpURI: string }).totpURI;
    const { base32 } = await import('@better-auth/utils/base32');
    const { createOTP } = await import('@better-auth/utils/otp');
    const secret = base32.decode(new URL(uri).searchParams.get('secret') as string);
    const code = await createOTP(secret, { digits: 6, period: 30 }).totp();
    const verified = await library(
      authPost(tenant.host, '/two-factor/verify-totp', { code }, { cookie: cookieOf(first) }),
    );
    expect(verified.status).toBe(200);
    const enrolled = (await sessionsOf(userId)).find((r) => r.methods?.includes('totp'));
    expect(enrolled?.methods).toEqual(['email-code', 'totp']);
    expect(enrolled?.authenticated_at?.getTime()).toBe(a?.authenticated_at?.getTime());
    expect(enrolled?.pending).toBeNull();

    // The other session holds no second factor: absent.
    expect(await getSession(requestOf(tenant.host, cookieOf(second)), setup.auth)).toBeNull();
    const full = await getSession(requestOf(tenant.host, cookieOf(verified)), setup.auth);
    expect(full?.methods).toEqual(['email-code', 'totp']);

    expect(
      sessionState(
        { methods: ['email-code'], pending: null, supportStaffId: null },
        { twoFactorEnabled: true },
      ),
    ).toBe('insufficient');
    expect(
      sessionState(
        { methods: ['support'], pending: null, supportStaffId: newId() },
        { twoFactorEnabled: true },
      ),
    ).toBe('full');
    expect(
      sessionState(
        { methods: ['passkey'], pending: null, supportStaffId: null },
        { twoFactorEnabled: true },
      ),
    ).toBe('full');
    expect(
      sessionState(
        { methods: ['email-code'], pending: 'second-factor', supportStaffId: null },
        { twoFactorEnabled: false },
      ),
    ).toBe('pending');
    expect(sessionState({ methods: ['email-code'], pending: null, supportStaffId: null }, {})).toBe(
      'full',
    );
  });
});

describe('limits and touch', () => {
  /** A signed-in session on a tenant with the default policy (12 hours idle, 90 days total). */
  async function defaultSession() {
    const setup = instance({ tenantFeatures: async () => ['signin.methods'] });
    const tenant = await createTestTenant();
    const res = await signInByCode(setup, tenant.host, `${unique('limits')}@example.test`);
    expect(res.status).toBe(200);
    const userId = await userIdOf(res);
    const [row] = await sessionsOf(userId);
    const cookie = cookieOf(res);
    const read = () => getSession(requestOf(tenant.host, cookie), setup.auth);
    // The library's own read of the same cookie: what `getSession` sent before this step.
    const library = () =>
      instanceOf(setup.auth).api.getSession({
        headers: new Headers({ cookie, host: tenant.host }),
      });
    const expiresAt = async () => (await sessionsOf(userId))[0]?.expires_at;
    return { setup, row: row as Row, userId, read, library, expiresAt };
  }
  const touches = (sent: readonly string[]) =>
    sent.filter((s) => s.includes('signin_session_touch'));

  it('a session unused for its idle limit is refused', async () => {
    const { row, read } = await defaultSession();
    expect(await read()).not.toBeNull();
    // Twelve hours and a second later, unused: every time of the row moved back by that much.
    await sql(
      `update auth.session set created_at = created_at - interval '12 hours 1 second',
              updated_at = updated_at - interval '12 hours 1 second',
              authenticated_at = authenticated_at - interval '12 hours 1 second',
              absolute_expires_at = absolute_expires_at - interval '12 hours 1 second',
              expires_at = expires_at - interval '12 hours 1 second'
        where id = $1::uuid`,
      [row.id],
    );
    expect(await read()).toBeNull();
  });

  it('a used session lives until its total limit and not longer', async () => {
    const { row, read, expiresAt, userId } = await defaultSession();
    // Signed in almost 90 days ago and used all along: one hour of its total limit left, half an
    // hour of its idle limit left (under 90 %).
    await sql(
      `update auth.session set created_at = now() - interval '89 days 23 hours',
              authenticated_at = now() - interval '89 days 23 hours',
              absolute_expires_at = now() + interval '1 hour',
              expires_at = now() + interval '30 minutes'
        where id = $1::uuid`,
      [row.id],
    );
    const used = await read();
    expect(used).not.toBeNull();
    const [touched] = await sessionsOf(userId);
    // Extended, but only to the total limit, not twelve hours from now.
    expect(touched?.expires_at.getTime()).toBe(touched?.absolute_expires_at?.getTime());
    expect(used?.expiresAt.getTime()).toBe((await expiresAt())?.getTime());
    // The total limit passes: refused, used or not.
    await sql(
      `update auth.session set absolute_expires_at = now() - interval '1 second',
              expires_at = now() - interval '1 second' where id = $1::uuid`,
      [row.id],
    );
    expect(await read()).toBeNull();
  });

  it('touch only under 90 % of the idle limit', async () => {
    const { row, read, expiresAt } = await defaultSession();
    // 95 % left: no touch, nothing moves.
    await sql(
      `update auth.session set expires_at = now() + interval '11 hours 24 minutes'
        where id = $1::uuid`,
      [row.id],
    );
    const before = (await expiresAt())?.getTime();
    const plain = await counted(read);
    expect(plain.result).not.toBeNull();
    expect(touches(plain.sent)).toEqual([]);
    expect((await expiresAt())?.getTime()).toBe(before);

    // 50 % left: one touch, to twelve hours from now; one statement more than an ordinary read.
    await sql(
      `update auth.session set expires_at = now() + interval '6 hours' where id = $1::uuid`,
      [row.id],
    );
    const due = await counted(read);
    expect(touches(due.sent)).toHaveLength(1);
    expect(due.sent.length).toBe(plain.sent.length + 1);
    expect(near(await expiresAt(), Date.now() + 12 * HOUR * 1000)).toBe(true);
    expect(due.result?.expiresAt.getTime()).toBe((await expiresAt())?.getTime());

    // The rule itself, on the row in hand.
    const now = new Date();
    const at = (hours: number) => new Date(now.getTime() + hours * HOUR * 1000);
    const fresh = { createdAt: now, idleSeconds: 12 * HOUR, absoluteExpiresAt: at(2000) };
    expect(touchDue({ ...fresh, expiresAt: at(10.9) }, now)).toBe(false);
    expect(touchDue({ ...fresh, expiresAt: at(10.7) }, now)).toBe(true);
    // A row from before the release has no total limit yet: its first use sets it.
    expect(touchDue({ createdAt: now, expiresAt: at(29 * 24) }, now)).toBe(true);
  });

  it('no touch for a support session', async () => {
    const now = new Date();
    const soon = new Date(now.getTime() + 60_000);
    const support = {
      token: 'support-token',
      createdAt: now,
      expiresAt: soon,
      supportStaffId: newId(),
    };
    expect(touchDue(support, now)).toBe(false);
    const sent = await counted(() => touchIfDue(support, now));
    expect(sent.result).toBeNull();
    expect(sent.sent).toEqual([]);
    // Without a total limit either.
    expect(touchDue({ ...support, idleSeconds: 3600 }, now)).toBe(false);
  });

  it('an ordinary request sends exactly as many statements as before the change', async () => {
    const { read, library } = await defaultSession();
    const ours = await counted(read);
    expect(ours.result).not.toBeNull();
    const theirs = await counted(library);
    expect(theirs.result).not.toBeNull();
    expect(ours.sent).toEqual(theirs.sent);
    expect(ours.sent.length).toBeGreaterThan(0);
    expect(ours.sent.filter((s) => s.startsWith('platform_api.'))).toEqual([]);
  });

  it('assertFreshSignIn: SIGNIN_REQUIRED with reason fresh after the given seconds', () => {
    const now = new Date();
    const at = (seconds: number) => ({ authenticatedAt: new Date(now.getTime() - seconds * 1000) });
    expect(() => assertFreshSignIn(at(899), 900, now)).not.toThrow();
    expect(() => assertFreshSignIn(at(901), 900, now)).toThrow(
      expect.objectContaining({ code: 'SIGNIN_REQUIRED', status: 403, data: { reason: 'fresh' } }),
    );
  });
});

describe('the race with a policy change', () => {
  /** A tenant with `signin.policy` and a row; `bump` raises its version at every feature read. */
  async function racing(bump: boolean) {
    const tenant = await createTestTenant();
    await insertPolicy(tenant, '{email-code}');
    const tenantFeatures = async (tenantId: string) => {
      if (bump && tenantId === tenant.tenantId) {
        await withConn('migrator', tenant.target, async (c) => {
          await c.query('begin');
          await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
          await c.query('update tenant.signin_policy set version = version + 1');
          await c.query('commit');
        });
      }
      return ['signin.policy'];
    };
    const setup = instance({ tenantFeatures });
    const email = `${unique('race')}@example.test`;
    const res = await signInByCode(setup, tenant.host, email);
    return { res, userId: await findOrCreateUser(email, setup.auth) };
  }

  it('a policy that changed between the two hooks deletes the session', async () => {
    const { res, userId } = await racing(true);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code?: string }).code).toBe('policy_changed');
    expect(cookieOf(res)).not.toMatch(/session_token=/);
    expect(await sessionsOf(userId)).toEqual([]);
  });

  it('a policy that stayed keeps the session', async () => {
    const { res, userId } = await racing(false);
    expect(res.status).toBe(200);
    expect(await sessionsOf(userId)).toHaveLength(1);
  });
});
