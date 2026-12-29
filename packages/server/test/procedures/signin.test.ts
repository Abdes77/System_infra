// `signin.policyGet`, `signin.policySet` and `signin.sessionsEnd` (docs/design/part-05.md 2.5 to
// 2.7, 4.6, 5.3; step T05S06): the grant and the step-up, the version, each validation issue, the
// dry run, what a stricter and a looser policy do to the tenant's sessions (and to nobody else's),
// the race with a sign-in, the outbox handler after a stop between commit and apply, and ending a
// member's sessions. Last, a table: the SQL `signin_sessions_apply_policy` keeps and deletes
// exactly the sessions the TypeScript `satisfies` says, for every kind of session and policy.
// Then the person's own account and devices on the platform address (`signin.account`,
// `signin.devices`, `signin.deviceEnd`, `signin.devicesEndOthers`; step T05S11).
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applyInput,
  applyPolicy,
  authRouter,
  type ClientAuth,
  createAuth,
  effectivePolicy,
  NULL_METHODS,
  type SigninPolicy,
  type SigninPolicyRow,
  satisfies,
} from '../../src/auth/index.ts';
import { outboxHandlers } from '../../src/cron.ts';
import { platformAppHost } from '../../src/domain.ts';
import { signInAs, type TestApp, type TestSession, testApp } from '../../src/testing.ts';
import { codeBox, cookieOf, post, unique } from '../auth/support.ts';
import { crmWorkspace, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// `applyPolicy` as a spy over the real one: the outbox case stops it once after the commit.
vi.mock('../../src/auth/signin-apply.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/auth/signin-apply.ts')>();
  return { ...real, applyPolicy: vi.fn(real.applyPolicy) };
});

/** Every method built and switched on, Google and Microsoft with their settings. */
const BUILT = ['password', 'passkey', 'google', 'microsoft', 'totp'];
const PROVIDERS = {
  GOOGLE_CLIENT_ID: 'signin-test-google',
  GOOGLE_CLIENT_SECRET: 'signin-test-google-secret',
  MICROSOFT_CLIENT_ID: 'signin-test-microsoft',
  MICROSOFT_CLIENT_SECRET: 'signin-test-microsoft-secret',
};
const KEYS = ['signin.methods', 'signin.policy'];
const ALL_FIRST = ['email-code', 'password', 'passkey', 'google', 'microsoft'];
const HOUR = 3600;
const DAY = 86400;

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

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

/** The session token a cookie carries. */
function tokenOf(cookie: string): string {
  const part = cookie.split('; ').find((c) => c.includes('session_token=')) ?? '';
  return decodeURIComponent(part.slice(part.indexOf('=') + 1)).split('.')[0] ?? '';
}

interface SessionRow {
  id: string;
  token: string;
  methods: string[] | null;
  remember: boolean | null;
  idle_seconds: number | null;
  authenticated_at: Date | null;
  absolute_expires_at: Date | null;
  expires_at: Date;
  support_staff_id: string | null;
}

const SESSION_COLUMNS = `id::text, token, methods, remember, idle_seconds, authenticated_at,
  absolute_expires_at, expires_at, support_staff_id::text`;

async function sessionOf(cookie: string): Promise<SessionRow | undefined> {
  const [row] = await sql(`select ${SESSION_COLUMNS} from auth.session where token = $1`, [
    tokenOf(cookie),
  ]);
  return row as SessionRow | undefined;
}

async function sessionsOfTenant(tenantId: string): Promise<SessionRow[]> {
  return (await sql(
    `select ${SESSION_COLUMNS} from auth.session where tenant_id = $1::uuid order by id`,
    [tenantId],
  )) as SessionRow[];
}

/** Sets how and when the session of `cookie` was signed in, and its limits. */
async function setSession(
  cookie: string,
  patch: { methods?: string[]; agoSeconds?: number; remember?: boolean; idleSeconds?: number },
): Promise<void> {
  await sql(
    `update auth.session
        set methods = coalesce($2::text[], methods),
            authenticated_at = case when $3::int is null then authenticated_at
                                    else now() - make_interval(secs => $3::int) end,
            created_at = case when $3::int is null then created_at
                              else now() - make_interval(secs => $3::int) end,
            remember = coalesce($4::boolean, remember),
            idle_seconds = coalesce($5::int, idle_seconds),
            expires_at = case when $5::int is null then expires_at
                              else now() + make_interval(secs => $5::int) end,
            absolute_expires_at = now() + interval '90 days'
      where token = $1`,
    [
      tokenOf(cookie),
      patch.methods ?? null,
      patch.agoSeconds ?? null,
      patch.remember ?? null,
      patch.idleSeconds ?? null,
    ],
  );
}

/** Rows of the workspace's own tables, read as the migrator inside the tenant. */
async function tenantRows(w: Workspace, text: string, params: unknown[] = []) {
  const [found] = await sql('select database_id from platform.tenants where id = $1::uuid', [
    w.tenantId,
  ]);
  const id = String(found?.database_id ?? 'main');
  const target = id === 'main' ? 'tenant' : (`tenant:${id}` as const);
  return withConn('migrator', target, async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
      return await c.query(text, params);
    } finally {
      await c.query('commit');
    }
  });
}

interface PolicyIn {
  methods: string[];
  secondFactor: 'optional' | 'required';
  idleMinutes: number;
  rememberIdleDays: number | null;
  absoluteHours: number;
}
const policy = (patch: Partial<PolicyIn> = {}): PolicyIn => ({
  methods: ['email-code'],
  secondFactor: 'optional',
  idleMinutes: 720,
  rememberIdleDays: 30,
  absoluteHours: 2160,
  ...patch,
});

interface Answer<T = unknown> {
  status: number;
  data: T;
}
type ErrorBody = { code?: string; data?: { reason?: string; issues?: { code: string }[] } };

let auth: ClientAuth;
let app: TestApp;
const box = codeBox();
let appHost = '';

const call = <T = unknown>(
  who: TestSession,
  host: string,
  path: string,
  input?: unknown,
): Promise<Answer<T>> => app.as(who, host).call(path, input) as Promise<Answer<T>>;

/** A workspace with both sign-in keys (`keys`), its members signed in. */
let ws: Workspace;
/** A workspace with neither key. */
let plain: Workspace;
/** A workspace with `signin.policy` and without `signin.methods`. */
let policyOnly: Workspace;

const asAdmin = (path: string, input?: unknown, w: Workspace = ws) =>
  call(w.members.admin.session, w.host, path, input);
const versionOf = async (w: Workspace = ws): Promise<number> =>
  ((await asAdmin('signin.policyGet', undefined, w)).data as { version: number }).version;

beforeAll(async () => {
  vi.stubEnv('SIGNIN_METHODS', BUILT.join(','));
  for (const [name, value] of Object.entries(PROVIDERS)) vi.stubEnv(name, value);
  auth = createAuth({ builtMethods: BUILT, sendCode: box.sendCode });
  app = testApp({ auth });
  appHost = platformAppHost('localhost');
  [ws, plain, policyOnly] = await Promise.all([crmWorkspace(), crmWorkspace(), crmWorkspace()]);
  await features(ws.tenantId, KEYS);
  await features(policyOnly.tenantId, ['signin.policy']);
}, 180_000);

afterAll(() => {
  vi.unstubAllEnvs();
});

describe('the grant, the feature, the step-up and the version', () => {
  it('a member without manageMembers gets FORBIDDEN on all three', async () => {
    const sales = ws.members.sales.session;
    const calls: [string, unknown][] = [
      ['signin.policyGet', undefined],
      ['signin.policySet', { policy: policy(), version: 0, dryRun: true }],
      ['signin.sessionsEnd', { userId: ws.members.viewer.userId }],
    ];
    for (const [path, input] of calls) {
      const answer = await call<ErrorBody>(sales, ws.host, path, input);
      expect(answer.status, path).toBe(403);
      expect(answer.data.code, path).toBe('FORBIDDEN');
    }
    expect(await sessionOf(ws.members.viewer.session.cookie)).toBeDefined();
  });

  it('a tenant without signin.policy gets NOT_FOUND on policyGet and policySet', async () => {
    expect((await asAdmin('signin.policyGet', undefined, plain)).status).toBe(404);
    const set = await asAdmin('signin.policySet', { policy: policy(), version: 0 }, plain);
    expect(set.status).toBe(404);
  });

  it('policyGet without a row: the default, version 0, and what may be chosen', async () => {
    const answer = await asAdmin('signin.policyGet');
    expect(answer).toEqual({
      status: 200,
      data: {
        policy: {
          methods: ALL_FIRST,
          secondFactor: 'optional',
          idleMinutes: 720,
          rememberIdleDays: 30,
          absoluteHours: 2160,
          ssoRequired: false,
          breakGlassUserId: null,
        },
        isDefault: true,
        version: 0,
        editable: true,
        available: { methods: ALL_FIRST, secondFactor: true, ssoRequired: false },
      },
    });
    // Without `signin.methods`: the emailed code only.
    const only = await asAdmin('signin.policyGet', undefined, policyOnly);
    expect(only.data).toMatchObject({
      policy: { methods: ['email-code'] },
      isDefault: true,
      available: { methods: ['email-code'], secondFactor: true },
    });
  });

  it('a sign-in older than 15 minutes gets SIGNIN_REQUIRED (reason fresh) and writes nothing', async () => {
    const admin = ws.members.admin.session.cookie;
    await setSession(admin, { agoSeconds: 16 * 60 });
    try {
      const answer = await asAdmin('signin.policySet', { policy: policy(), version: 0 });
      expect(answer.status).toBe(403);
      expect(answer.data).toMatchObject({ code: 'SIGNIN_REQUIRED', data: { reason: 'fresh' } });
    } finally {
      await setSession(admin, { agoSeconds: 0 });
    }
    expect(await versionOf()).toBe(0);
  });

  it('a stale version gets CONFLICT and writes nothing', async () => {
    const answer = await asAdmin('signin.policySet', { policy: policy(), version: 3 });
    expect(answer.status).toBe(409);
    expect((answer.data as ErrorBody).code).toBe('CONFLICT');
    expect(await versionOf()).toBe(0);
  });
});

describe('validation', () => {
  const issuesOf = async (input: PolicyIn, w: Workspace = ws): Promise<string[]> => {
    const answer = await asAdmin('signin.policySet', { policy: input, version: 0 }, w);
    expect(answer.status, JSON.stringify(answer.data)).toBe(422);
    return ((answer.data as ErrorBody).data?.issues ?? []).map((i) => i.code);
  };

  it('no_method, method_unavailable, needs_second_factor and limits', async () => {
    expect(await issuesOf(policy({ methods: [] }))).toEqual(['no_method']);
    expect(await issuesOf(policy({ methods: ['email-code', 'sso'] }))).toEqual([
      'method_unavailable',
    ]);
    // Without `signin.methods` only the emailed code may be chosen.
    expect(await issuesOf(policy({ methods: ['email-code', 'password'] }), policyOnly)).toEqual([
      'method_unavailable',
    ]);
    for (const provider of ['google', 'microsoft']) {
      expect(
        await issuesOf(policy({ methods: ['passkey', provider], secondFactor: 'required' })),
        provider,
      ).toEqual(['needs_second_factor']);
    }
    const limits: Partial<PolicyIn>[] = [
      { idleMinutes: 14 },
      { idleMinutes: 43201 },
      { idleMinutes: 15.5 },
      { rememberIdleDays: 0 },
      { rememberIdleDays: 91 },
      { absoluteHours: 0 },
      { absoluteHours: 2161 },
      // An idle limit longer than the total one.
      { idleMinutes: 120, rememberIdleDays: null, absoluteHours: 1 },
      { rememberIdleDays: 2, absoluteHours: 24, idleMinutes: 60 },
    ];
    for (const patch of limits) {
      const codes = await issuesOf(policy(patch));
      expect(codes.length, JSON.stringify(patch)).toBeGreaterThan(0);
      expect(new Set(codes), JSON.stringify(patch)).toEqual(new Set(['limits']));
    }
    expect(await versionOf()).toBe(0);
  });

  it('second_factor_unavailable: required while no authenticator is deployed, also with passkeys', async () => {
    const admin = ws.members.admin.session.cookie;
    vi.stubEnv('SIGNIN_METHODS', 'password,passkey');
    try {
      expect(
        await issuesOf(policy({ methods: ['email-code', 'password'], secondFactor: 'required' })),
      ).toEqual(['second_factor_unavailable']);
      // Passkeys alone do not do (J-3): whoever has none yet could not get in to add one.
      await setSession(admin, { methods: ['passkey'] });
      for (const methods of [['email-code', 'passkey'], ['passkey']]) {
        expect(await issuesOf(policy({ methods, secondFactor: 'required' }))).toEqual([
          'second_factor_unavailable',
        ]);
      }
      expect((await asAdmin('signin.policyGet')).data).toMatchObject({
        available: { secondFactor: false },
      });
    } finally {
      vi.stubEnv('SIGNIN_METHODS', BUILT.join(','));
      await setSession(admin, { methods: ['email-code'] });
    }
    // With the authenticator deployed, the emailed code may be required (followed by it).
    const withTotp = await asAdmin('signin.policySet', {
      policy: policy({ methods: ['email-code'], secondFactor: 'required' }),
      version: 0,
      dryRun: true,
    });
    expect((withTotp.data as ErrorBody).data?.issues?.map((i) => i.code)).toEqual(['own_session']);
  });

  it("own_session: the caller's own session would not satisfy the new policy", async () => {
    expect(await issuesOf(policy({ methods: ['password'] }))).toEqual(['own_session']);
    expect(await versionOf()).toBe(0);
  });
});

describe('applying a policy', () => {
  const admin = () => ws.members.admin.session;
  let other: TestSession;
  let platform: TestSession;
  let support: string;

  it('a dry run counts the sessions it would end and changes nothing', async () => {
    await setSession(admin().cookie, { methods: ['password'] });
    const before = await sessionsOfTenant(ws.tenantId);
    const failing = before.filter((s) => !(s.methods ?? NULL_METHODS).includes('password'));
    expect(failing.length).toBeGreaterThan(0);
    const answer = await asAdmin('signin.policySet', {
      policy: policy({ methods: ['password'] }),
      version: 0,
      dryRun: true,
    });
    expect(answer).toEqual({
      status: 200,
      data: { version: 0, applied: false, sessionsEnded: failing.length },
    });
    expect(await sessionsOfTenant(ws.tenantId)).toEqual(before);
    expect(await versionOf()).toBe(0);
    expect(
      await tenantRows(ws, `select 1 from tenant.audit_log where action = 'signin.policy_set'`),
    ).toEqual([]);
  });

  it('a stricter policy deletes the sessions that no longer satisfy it and shortens the others; nobody else is touched', async () => {
    const m = ws.members;
    await setSession(m.admin.session.cookie, { methods: ['password'], agoSeconds: 0 });
    await setSession(m.sales.session.cookie, { methods: ['email-code'] });
    await setSession(m.viewer.session.cookie, {
      methods: ['password'],
      remember: true,
      idleSeconds: 30 * DAY,
    });
    await setSession(m.limited.session.cookie, {
      methods: ['passkey'],
      remember: false,
      idleSeconds: 12 * HOUR,
    });
    await setSession(ws.mover.session.cookie, { methods: ['google'] });
    // A support session of the tenant: outside the policy.
    const supportSession = await signInAs(m.sales.email, ws.host);
    support = tokenOf(supportSession.cookie);
    await sql(
      `update auth.session set support_staff_id = $2::uuid, methods = '{support}' where token = $1`,
      [support, newId()],
    );
    // The admin on the platform address, and a session of another tenant.
    platform = await signInAs(m.admin.email, appHost);
    other = plain.members.sales.session;
    const untouched = async () => [
      await sessionOf(platform.cookie),
      await sessionOf(other.cookie),
      (await sql(`select ${SESSION_COLUMNS} from auth.session where token = $1`, [support]))[0],
    ];
    const kept = await untouched();
    expect(kept.every((s) => s !== undefined)).toBe(true);
    const before = await sessionsOfTenant(ws.tenantId);

    const strict = policy({
      methods: ['password', 'passkey'],
      idleMinutes: 60,
      rememberIdleDays: 1,
      absoluteHours: 24,
    });
    const answer = await asAdmin('signin.policySet', { policy: strict, version: 0 });
    expect(answer.status, JSON.stringify(answer.data)).toBe(200);
    const after = await sessionsOfTenant(ws.tenantId);
    const gone = before.filter((s) => !after.some((a) => a.id === s.id));
    expect(answer.data).toEqual({ version: 1, applied: true, sessionsEnded: gone.length });
    expect(await sessionOf(m.sales.session.cookie)).toBeUndefined();
    expect(await sessionOf(ws.mover.session.cookie)).toBeUndefined();
    // Every remaining non-support session satisfies the policy; every gone one did not.
    for (const s of gone) expect(s.methods ?? NULL_METHODS).not.toContain('password');
    const now = Date.now();
    const viewer = await sessionOf(m.viewer.session.cookie);
    expect(viewer?.idle_seconds).toBe(DAY);
    expect(viewer?.expires_at.getTime()).toBeLessThanOrEqual(now + DAY * 1000 + 5000);
    expect(viewer?.absolute_expires_at?.getTime()).toBeLessThanOrEqual(
      (viewer?.authenticated_at?.getTime() ?? 0) + 24 * HOUR * 1000,
    );
    const limited = await sessionOf(m.limited.session.cookie);
    expect(limited?.idle_seconds).toBe(HOUR);
    expect(limited?.expires_at.getTime()).toBeLessThanOrEqual(now + HOUR * 1000 + 5000);
    // The caller's session survives and works.
    expect(await sessionOf(m.admin.session.cookie)).toBeDefined();
    expect((await asAdmin('me.get')).status).toBe(200);
    // Another tenant, the platform address and the support session: untouched.
    expect(await untouched()).toEqual(kept);

    const audit = await tenantRows(
      ws,
      `select actor_user_id::text, object_kind, object_id, detail from tenant.audit_log
        where action = 'signin.policy_set'`,
    );
    expect(audit).toEqual([
      {
        actor_user_id: m.admin.userId,
        object_kind: 'signin_policy',
        object_id: ws.tenantId,
        detail: { old: null, new: strict },
      },
    ]);
    const events = await tenantRows(
      ws,
      `select payload from tenant.outbox where topic = 'signin.policy_changed'`,
    );
    expect(events).toEqual([{ payload: { version: 1 } }]);
    expect((await asAdmin('signin.policyGet')).data).toMatchObject({
      policy: strict,
      isDefault: false,
      version: 1,
    });
  });

  it('a looser policy lengthens no session', async () => {
    const before = await sessionsOfTenant(ws.tenantId);
    const loose = policy({
      methods: ALL_FIRST,
      idleMinutes: 43200,
      rememberIdleDays: 90,
      absoluteHours: 2160,
    });
    const answer = await asAdmin('signin.policySet', { policy: loose, version: 1 });
    expect(answer).toEqual({ status: 200, data: { version: 2, applied: true, sessionsEnded: 0 } });
    const after = await sessionsOfTenant(ws.tenantId);
    expect(after.map((s) => s.id)).toEqual(before.map((s) => s.id));
    for (const s of after) {
      const was = before.find((b) => b.id === s.id) as SessionRow;
      expect(s.expires_at.getTime(), s.id).toBeLessThanOrEqual(was.expires_at.getTime());
      expect(s.idle_seconds ?? 0, s.id).toBeLessThanOrEqual(was.idle_seconds ?? 0);
      expect(s.absolute_expires_at?.getTime() ?? 0).toBeLessThanOrEqual(
        was.absolute_expires_at?.getTime() ?? Number.POSITIVE_INFINITY,
      );
    }
    // A stale version after the change.
    const stale = await asAdmin('signin.policySet', { policy: loose, version: 1 });
    expect(stale.status).toBe(409);
  });

  it('a sign-in racing the change leaves no session under the old policy', async () => {
    const email = `${unique('racer')}@example.test`;
    const version = await versionOf();
    let fired: Answer | null = null;
    // The instance the racer signs in through: while its session row exists and before the
    // after-hook reads the version again, an administrator sets a stricter policy.
    const racing = createAuth({
      builtMethods: BUILT,
      sendCode: box.sendCode,
      tenantFeatures: async (tenantId) => {
        if (tenantId !== ws.tenantId) return [];
        if (!fired) {
          const rows = await sql(
            `select 1 from auth.session s join auth."user" u on u.id = s.user_id
              where u.email = $1 and s.tenant_id = $2::uuid`,
            [email, ws.tenantId],
          );
          if (rows.length > 0) {
            fired = await asAdmin('signin.policySet', {
              policy: policy({ methods: ['password', 'passkey'] }),
              version,
            });
          }
        }
        return KEYS;
      },
    });
    const router = authRouter(racing);
    const sent = await router.fetch(
      post(ws.host, '/email-otp/send-verification-otp', { email, type: 'sign-in' }),
    );
    expect(sent.status).toBe(200);
    const res = await router.fetch(
      post(ws.host, '/sign-in/email-otp', { email, otp: box.codes.get(email) }),
    );
    expect(fired, 'the policy changed during the sign-in').not.toBeNull();
    expect((fired as unknown as Answer).status).toBe(200);
    expect(res.status).not.toBe(200);
    expect(cookieOf(res)).not.toMatch(/session_token=[^;]/);
    const left = await sql(
      `select 1 from auth.session s join auth."user" u on u.id = s.user_id where u.email = $1`,
      [email],
    );
    expect(left).toEqual([]);
  });

  it('sessionsEnd ends the member’s sessions of this tenant only and writes the audit row', async () => {
    const viewer = ws.members.viewer;
    const elsewhere = await signInAs(viewer.email, appHost);
    const limited = await sessionOf(ws.members.limited.session.cookie);
    expect(limited).toBeDefined();
    const answer = await asAdmin('signin.sessionsEnd', { userId: viewer.userId });
    expect(answer).toEqual({ status: 200, data: { ended: 1 } });
    expect(await sessionOf(viewer.session.cookie)).toBeUndefined();
    expect((await call(viewer.session, ws.host, 'me.get')).status).toBe(401);
    expect(await sessionOf(elsewhere.cookie)).toBeDefined();
    expect(await sessionOf(ws.members.limited.session.cookie)).toEqual(limited);
    const audit = await tenantRows(
      ws,
      `select actor_user_id::text, object_kind, object_id, detail from tenant.audit_log
        where action = 'signin.sessions_ended'`,
    );
    expect(audit).toEqual([
      {
        actor_user_id: ws.members.admin.userId,
        object_kind: 'member',
        object_id: viewer.userId,
        detail: { userId: viewer.userId },
      },
    ]);
  });

  it('sessionsEnd for a person who is no member of this tenant: NOT_FOUND, their session elsewhere lives', async () => {
    const stranger = plain.members.viewer;
    const answer = await asAdmin('signin.sessionsEnd', { userId: stranger.userId });
    expect(answer.status).toBe(404);
    expect(await sessionOf(stranger.session.cookie)).toBeDefined();
    expect((await call(stranger.session, plain.host, 'me.get')).status).toBe(200);
    // An id in another spelling names nobody either.
    const upper = await asAdmin('signin.sessionsEnd', {
      userId: ws.members.limited.userId.toUpperCase(),
    });
    expect(upper.status).toBe(404);
    expect(await sessionOf(ws.members.limited.session.cookie)).toBeDefined();
  });
});

describe('the outbox handler of signin.policy_changed', () => {
  it('applies the stored policy after a stop between the commit and the apply', async () => {
    const m = policyOnly.members;
    await setSession(m.admin.session.cookie, { agoSeconds: 0 });
    // A member who signed in two hours ago.
    await setSession(m.sales.session.cookie, { agoSeconds: 2 * HOUR });
    vi.mocked(applyPolicy).mockRejectedValueOnce(new Error('stopped'));
    const answer = await asAdmin(
      'signin.policySet',
      {
        policy: policy({ idleMinutes: 60, rememberIdleDays: null, absoluteHours: 1 }),
        version: 0,
      },
      policyOnly,
    );
    expect(answer).toEqual({ status: 200, data: { version: 1, applied: false, sessionsEnded: 0 } });
    expect(await sessionOf(m.sales.session.cookie), 'not applied yet').toBeDefined();
    const [event] = await tenantRows(
      policyOnly,
      `select id::text, payload from tenant.outbox where topic = 'signin.policy_changed'`,
    );
    expect(event).toBeDefined();
    const handler = outboxHandlers['signin.policy_changed'];
    expect(handler).toBeDefined();
    await handler?.({
      id: String(event?.id),
      tenantId: policyOnly.tenantId,
      topic: 'signin.policy_changed',
      payload: event?.payload as never,
      attempts: 1,
    });
    expect(await sessionOf(m.sales.session.cookie)).toBeUndefined();
    expect((await asAdmin('me.get', undefined, policyOnly)).status).toBe(200);
    // The other workspaces' sessions are not the handler's.
    expect(await sessionOf(plain.members.sales.session.cookie)).toBeDefined();
  });
});

describe('the SQL apply and the TypeScript satisfies agree', () => {
  /** The session kinds of the table: `null` is a session from before the release. */
  const KINDS: (string[] | null)[] = [
    null,
    ['email-code'],
    ['password'],
    ['passkey'],
    ['email-code', 'totp'],
    ['password', 'backup-code'],
    ['support'],
  ];
  const row = (
    methods: string[],
    secondFactor: 'optional' | 'required' = 'optional',
  ): SigninPolicyRow => ({
    methods,
    second_factor: secondFactor,
    idle_minutes: 720,
    remember_idle_days: 30,
    absolute_hours: 2160,
  });
  const SHAPES: [string, SigninPolicy][] = [
    ['legacy', effectivePolicy(null, [], BUILT)],
    ['a key without a row', effectivePolicy(null, KEYS, BUILT)],
    ...ALL_FIRST.map((m): [string, SigninPolicy] => [
      `a row of ${m}`,
      effectivePolicy(row([m]), KEYS, BUILT),
    ]),
    [
      'required, with passkey',
      effectivePolicy(row(['email-code', 'password', 'passkey'], 'required'), KEYS, BUILT),
    ],
    [
      'required, without passkey',
      effectivePolicy(row(['email-code', 'password'], 'required'), KEYS, BUILT),
    ],
  ];

  it('keeps and deletes exactly what satisfies says, for every session kind and policy shape', async () => {
    const tenant = await createTestTenant();
    const userId = ws.members.admin.userId;
    const api = platformApi();
    for (const [name, shape] of SHAPES) {
      await sql('delete from auth.session where tenant_id = $1::uuid', [tenant.tenantId]);
      const tokens: string[] = [];
      for (const methods of KINDS) {
        const token = `apply-${newId()}`;
        tokens.push(token);
        await sql(
          `insert into auth.session (id, token, user_id, tenant_id, methods, authenticated_at,
                                     remember, idle_seconds, absolute_expires_at, expires_at,
                                     created_at, updated_at)
           values ($1::uuid, $2, $3::uuid, $4::uuid, $5::text[], now(), false, 3600,
                   now() + interval '90 days', now() + interval '1 hour', now(), now())`,
          [newId(), token, userId, tenant.tenantId, methods],
        );
      }
      const total = await api.signin_sessions_apply_policy(
        applyInput(tenant.tenantId, shape, null, true),
      );
      const expected = KINDS.map((methods) => !satisfies(shape, methods ?? NULL_METHODS));
      const verdicts: boolean[] = [];
      for (const token of tokens) {
        const without = await api.signin_sessions_apply_policy(
          applyInput(tenant.tenantId, shape, token, true),
        );
        verdicts.push(total - without === 1);
      }
      expect(verdicts, name).toEqual(expected);
      expect(total, name).toBe(expected.filter(Boolean).length);
      // The dry runs changed nothing; the real apply deletes exactly those.
      expect((await sessionsOfTenant(tenant.tenantId)).length, name).toBe(KINDS.length);
      const deleted = await api.signin_sessions_apply_policy(
        applyInput(tenant.tenantId, shape, null, false),
      );
      expect(deleted, name).toBe(total);
      const left = new Set((await sessionsOfTenant(tenant.tenantId)).map((s) => s.token));
      expect(
        tokens.map((t) => !left.has(t)),
        name,
      ).toEqual(expected);
    }
  });

  it('applyInput refuses an empty method list or a limit under one second (SIGNIN_POLICY_INVALID)', () => {
    const base = effectivePolicy(null, KEYS, BUILT);
    expect(() => applyInput('t', { ...base, methods: [] })).toThrow(/SIGNIN_POLICY_INVALID/);
    expect(() => applyInput('t', { ...base, idleSeconds: 0 })).toThrow(/SIGNIN_POLICY_INVALID/);
    expect(() => applyInput('t', { ...base, absoluteSeconds: 0.5 })).toThrow(
      /SIGNIN_POLICY_INVALID/,
    );
    expect(() => applyInput('t', { ...base, rememberIdleSeconds: 0 })).toThrow(
      /SIGNIN_POLICY_INVALID/,
    );
    expect(applyInput('t', { ...base, secondFactor: 'required' }, 'keep')).toEqual({
      tenantId: 't',
      methods: base.methods,
      secondFactor: true,
      idleSeconds: base.idleSeconds,
      rememberIdleSeconds: base.rememberIdleSeconds,
      absoluteSeconds: base.absoluteSeconds,
      keepToken: 'keep',
      dryRun: false,
    });
  });
});

// The person's own credentials and devices on the platform address (design 2.2, 4.6, 5.5; step
// T05S11). The person is `plain`'s mover, the other person `plain`'s limited member: no case
// above touches either.
describe('account and devices on the platform address', () => {
  let person: Workspace['mover'];
  let otherPerson: Workspace['mover'];
  let onApp: TestSession;
  let otherOnApp: TestSession;
  let workspaceName = '';
  const mine = (path: string, input?: unknown) => call(onApp, appHost, path, input);
  const secrets = {
    passwordHash: `hash-${newId()}`,
    accessToken: `access-${newId()}`,
    publicKey: `public-key-${newId()}`,
    credentialId: `credential-${newId()}`,
    totpSecret: `totp-${newId()}`,
  };
  const passkeyId = newId();
  const otherPasskeyId = newId();

  /** Every token of a person's sessions as stored. */
  const tokensOf = async (userId: string): Promise<string[]> =>
    (await sql('select token from auth.session where user_id = $1::uuid', [userId])).map((r) =>
      String(r.token),
    );
  const idOf = async (session: TestSession): Promise<string> =>
    String((await sessionOf(session.cookie))?.id);
  /** No value of the answer holds a token, a key or a secret. */
  const expectNoSecret = async (data: unknown) => {
    const text = JSON.stringify(data);
    for (const token of [
      ...(await tokensOf(person.userId)),
      ...(await tokensOf(otherPerson.userId)),
    ]) {
      expect(text).not.toContain(token);
    }
    for (const [name, value] of Object.entries(secrets)) expect(text, name).not.toContain(value);
    expect(text).not.toMatch(/"token"|"secret"|"publicKey"|"credentialID"|"password":"/);
  };
  /** A support session of the person on `plain`, as a support sign-in writes it. */
  const supportSession = async (): Promise<string> => {
    const id = newId();
    await sql(
      `insert into auth.session (id, expires_at, token, created_at, updated_at, user_id, tenant_id,
         support_staff_id, host, methods, authenticated_at)
       values ($1::uuid, now() + interval '1 hour', $2, now(), now(), $3::uuid, $4::uuid,
         $5::uuid, $6, array['support'], now())`,
      [id, `support-${newId()}`, person.userId, plain.tenantId, newId(), plain.host],
    );
    return id;
  };

  beforeAll(async () => {
    person = plain.mover;
    otherPerson = plain.members.limited;
    [onApp, otherOnApp] = await Promise.all([
      signInAs(person.email, appHost),
      signInAs(otherPerson.email, appHost),
    ]);
    const [row] = await sql('select name from platform.tenants where id = $1::uuid', [
      plain.tenantId,
    ]);
    workspaceName = String(row?.name);
    await sql(
      `insert into auth.account (id, account_id, provider_id, user_id, password, access_token,
         created_at, updated_at)
       values ($1::uuid, $2::uuid::text, 'credential', $2::uuid, $3, null, now(), now()),
              ($4::uuid, $5, 'microsoft', $2::uuid, null, $6, now(), now()),
              ($7::uuid, $8, 'google', $9::uuid, null, $6, now(), now())`,
      [
        newId(),
        person.userId,
        secrets.passwordHash,
        newId(),
        `ms-${newId()}`,
        secrets.accessToken,
        newId(),
        `g-${newId()}`,
        otherPerson.userId,
      ],
    );
    await sql(
      `insert into auth.passkey (id, user_id, name, public_key, credential_id, counter, device_type,
         backed_up, created_at)
       values ($1::uuid, $2::uuid, 'Phone', $3, $4, 0, 'multiDevice', true, '2026-12-01T09:00:00Z'),
              ($5::uuid, $6::uuid, 'Theirs', $3, $7, 0, 'singleDevice', false, now())`,
      [
        passkeyId,
        person.userId,
        secrets.publicKey,
        secrets.credentialId,
        otherPasskeyId,
        otherPerson.userId,
        `${secrets.credentialId}-other`,
      ],
    );
    await sql(
      `insert into auth.two_factor (id, user_id, secret, backup_codes)
       values ($1::uuid, $2::uuid, $3, 'codes')`,
      [newId(), otherPerson.userId, secrets.totpSecret],
    );
    await sql('update auth."user" set two_factor_enabled = true where id = $1::uuid', [
      otherPerson.userId,
    ]);
    // With an authenticator, the other person's sessions need their second factor to count.
    for (const session of [otherPerson.session, otherOnApp]) {
      await setSession(session.cookie, { methods: ['email-code', 'totp'] });
    }
  }, 60_000);

  it('signin.account: the address, the deployed methods, each credential fact and fresh; nothing of anyone else', async () => {
    const answer = await mine('signin.account');
    expect(answer).toEqual({
      status: 200,
      data: {
        email: person.email,
        deployed: BUILT,
        password: true,
        authenticator: false,
        providers: ['microsoft'],
        passkeys: [
          {
            id: passkeyId,
            name: 'Phone',
            createdAt: '2026-12-01T09:00:00.000Z',
            deviceType: 'multiDevice',
            backedUp: true,
          },
        ],
        fresh: true,
      },
    });
    await expectNoSecret(answer.data);
    // The other person sees only their own: Google, an authenticator, their passkey.
    const theirs = await call<{
      providers: string[];
      authenticator: boolean;
      passkeys: { id: string }[];
    }>(otherOnApp, appHost, 'signin.account');
    expect(theirs.data).toMatchObject({
      providers: ['google'],
      authenticator: true,
      password: false,
    });
    expect(theirs.data.passkeys.map((p) => p.id)).toEqual([otherPasskeyId]);
    await expectNoSecret(theirs.data);
  });

  it('signin.account: fresh is false for a sign-in older than 15 minutes; deployed is empty while dormant', async () => {
    const late = await signInAs(person.email, appHost);
    await setSession(late.cookie, { agoSeconds: 16 * 60 });
    const old = await call<{ fresh: boolean }>(late, appHost, 'signin.account');
    expect(old.status).toBe(200);
    expect(old.data.fresh).toBe(false);
    vi.stubEnv('SIGNIN_METHODS', '');
    try {
      const dormantAnswer = await call<{ deployed: string[] }>(late, appHost, 'signin.account');
      expect(dormantAnswer.data.deployed).toEqual([]);
    } finally {
      vi.stubEnv('SIGNIN_METHODS', BUILT.join(','));
    }
    expect(await mine('signin.deviceEnd', { sessionId: await idOf(late) })).toEqual({
      status: 200,
      data: { ended: true },
    });
  });

  it('signin.devices: the person’s own sessions by id with host, workspace and current; no support session, no token', async () => {
    const support = await supportSession();
    const answer = await mine('signin.devices');
    expect(answer.status).toBe(200);
    const devices = (answer.data as { devices: Record<string, unknown>[] }).devices;
    const ids = devices.map((d) => d.id);
    const own = [await idOf(onApp), await idOf(person.session)];
    expect([...ids].sort()).toEqual([...own].sort());
    expect(ids).not.toContain(support);
    const here = devices.find((d) => d.id === own[0]);
    expect(here).toMatchObject({
      host: appHost,
      workspace: null,
      current: true,
      methods: ['email-code'],
    });
    const there = devices.find((d) => d.id === own[1]);
    expect(there).toMatchObject({ host: plain.host, workspace: workspaceName, current: false });
    for (const d of devices) {
      expect(Object.keys(d).sort()).toEqual([
        'createdAt',
        'current',
        'expiresAt',
        'host',
        'id',
        'lastActiveAt',
        'methods',
        'userAgent',
        'workspace',
      ]);
    }
    await expectNoSecret(answer.data);
    // The other person's list holds none of the person's sessions.
    const theirs = await call<{ devices: { id: string }[] }>(otherOnApp, appHost, 'signin.devices');
    expect(theirs.data.devices.map((d) => d.id)).not.toContain(own[0]);
    expect(theirs.data.devices.map((d) => d.id)).not.toContain(own[1]);
    await sql('delete from auth.session where id = $1::uuid', [support]);
  });

  it("signin.deviceEnd: another person's session ends nothing; the person's own other session ends", async () => {
    const theirs = await idOf(otherPerson.session);
    for (const sessionId of [theirs, theirs.toUpperCase(), await idOf(otherOnApp), 'not-an-id']) {
      const answer = await mine('signin.deviceEnd', { sessionId });
      expect(answer, sessionId).toEqual({ status: 200, data: { ended: false } });
    }
    expect((await call(otherPerson.session, plain.host, 'me.get')).status).toBe(200);
    expect((await call(otherOnApp, appHost, 'tenants.mine')).status).toBe(200);
    // A support session of the person is no device of theirs either.
    const support = await supportSession();
    expect(await mine('signin.deviceEnd', { sessionId: support })).toEqual({
      status: 200,
      data: { ended: false },
    });
    expect(await sql('select 1 from auth.session where id = $1::uuid', [support])).toHaveLength(1);
    await sql('delete from auth.session where id = $1::uuid', [support]);
    // Control: the person signs another device out.
    const spare = await signInAs(person.email, appHost);
    expect(await mine('signin.deviceEnd', { sessionId: await idOf(spare) })).toEqual({
      status: 200,
      data: { ended: true },
    });
    expect((await call(spare, appHost, 'tenants.mine')).status).toBe(401);
    expect((await mine('signin.devices')).status).toBe(200);
  });

  it('signin.devicesEndOthers: ends the other sessions, keeps this one and the support sessions; nobody else is touched', async () => {
    const support = await supportSession();
    const another = await signInAs(person.email, appHost);
    const otherTokens = await tokensOf(otherPerson.userId);
    const answer = await mine('signin.devicesEndOthers');
    expect(answer).toEqual({ status: 200, data: { ended: 2 } });
    expect((await call(another, appHost, 'tenants.mine')).status).toBe(401);
    expect((await call(person.session, plain.host, 'me.get')).status).toBe(401);
    expect((await mine('tenants.mine')).status).toBe(200);
    expect(await sql('select 1 from auth.session where id = $1::uuid', [support])).toHaveLength(1);
    expect((await tokensOf(otherPerson.userId)).sort()).toEqual(otherTokens.sort());
    const left = (await mine('signin.devices')).data as { devices: { current: boolean }[] };
    expect(left.devices).toEqual([expect.objectContaining({ current: true })]);
    await sql('delete from auth.session where id = $1::uuid', [support]);
  });

  it('the four answer 404 on a workspace host and 401 without a session', async () => {
    const calls: [string, unknown][] = [
      ['signin.account', undefined],
      ['signin.devices', undefined],
      ['signin.deviceEnd', { sessionId: newId() }],
      ['signin.devicesEndOthers', undefined],
    ];
    for (const [path, input] of calls) {
      expect((await call(otherPerson.session, plain.host, path, input)).status, path).toBe(404);
      expect(((await app.as(null, appHost).call(path, input)) as Answer).status, path).toBe(401);
    }
    expect((await call(otherPerson.session, plain.host, 'me.get')).status).toBe(200);
  });
});
