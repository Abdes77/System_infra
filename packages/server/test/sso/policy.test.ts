// T12ES09: company sign-on required by the sign-in policy (docs/design/part-12.md 2.20;
// docs/contracts/tenancy.md §6.5): `satisfies` with the person, the session hook, the hand-off,
// `signin.policyGet` and `signin.policySet` with `ssoRequired` and `breakGlassUserId`, the exact
// count of the dry run, and what a domain verified or a connection activated later ends. One
// `testApp`, two workspaces with an active connection and the same verified domain: in each,
// `sales`, `viewer`, `limited` and `mover` have addresses in it and `admin` has not.
import { getTenantDb, platformApi, type SigninProof } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { samlTestCredentials } from '../../../../tools/idp-mock/saml.mjs';
import {
  type AuthDeps,
  applyPolicy,
  authRouter,
  createAuth,
  createHandoffSession,
  createSsoSession,
  effectivePolicy,
  getSession,
  handoffRefusal,
  policyOf,
  type SigninPolicy,
  type SigninPolicyRow,
  satisfies,
} from '../../src/auth/index.ts';
import { outboxHandlers } from '../../src/cron.ts';
import { platformAppHost } from '../../src/domain.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { activeConnections, saveSsoConnection } from '../../src/sso/connections.ts';
import { addDomain, markFound, verifiedDomains } from '../../src/sso/domains.ts';
import { signInAs, type TestApp, type TestSession, testApp } from '../../src/testing.ts';
import { codeBox, post, sql, unique } from '../auth/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

// The read of the verified domains as a spy over the real one, to see when the policy asks for it.
vi.mock('../../src/sso/domains.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/sso/domains.ts')>();
  return { ...real, verifiedDomains: vi.fn(real.verifiedDomains) };
});

const SSO = 'signin.sso';
const KEYS = [SSO, 'signin.methods', 'signin.policy'];
const DOMAIN = `${unique('corp')}.test`;
const APP_HOST = platformAppHost('localhost');
const DAY = 86400;
const actor = { userId: null, staffId: null, requestId: 'sso-policy-test' };

let app: TestApp;
let ws: Workspace;
let other: Workspace;

// ---------- the tenant's rows ----------

const rows = (w: Workspace, text: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
    const found = await c.query(text, params);
    await c.query('commit');
    return found;
  });
const forget = async (w: Workspace, ...tables: string[]) => {
  for (const table of tables) {
    await rows(w, `delete from tenant.${table} where tenant_id = $1::uuid`, [w.tenantId]);
  }
};
const verified = (w: Workspace, domain = DOMAIN) =>
  rows(
    w,
    `insert into tenant.sso_domains (tenant_id, domain, token, verified_at)
     values ($1::uuid, $2, 'token', now())`,
    [w.tenantId, domain],
  );
const setStatus = (w: Workspace, status: string) =>
  rows(w, 'update tenant.sso_connections set status = $2 where tenant_id = $1::uuid', [
    w.tenantId,
    status,
  ]);
interface Stored {
  methods?: string[];
  secondFactor?: string;
  absoluteHours?: number;
  required?: boolean;
  breakGlass?: string | null;
}
/** Stores the policy row as `signin.policySet` would have, without applying it. */
const store = (w: Workspace, p: Stored = {}) =>
  rows(
    w,
    `insert into tenant.signin_policy
       (tenant_id, methods, second_factor, idle_minutes, remember_idle_days, absolute_hours,
        sso_required, break_glass_user_id)
     values ($1::uuid, $2::text[], $3, 60, 1, $4, $5, $6::uuid)`,
    [
      w.tenantId,
      p.methods ?? ['email-code'],
      p.secondFactor ?? 'optional',
      p.absoluteHours ?? 48,
      p.required ?? true,
      p.breakGlass ?? null,
    ],
  );

// ---------- sessions ----------

const tokenOf = (cookie: string): string => {
  const part = cookie.split('; ').find((c) => c.includes('session_token=')) ?? '';
  return decodeURIComponent(part.slice(part.indexOf('=') + 1)).split('.')[0] ?? '';
};
/** A session row of `userId`, signed in `ago` seconds ago; its id. */
async function session(
  userId: string,
  tenantId: string | null,
  methods: string[] | null,
  { ago = 0, staff = false }: { ago?: number; staff?: boolean } = {},
): Promise<string> {
  const id = newId();
  await sql(
    `insert into auth.session (id, token, user_id, tenant_id, methods, authenticated_at, remember,
                               idle_seconds, absolute_expires_at, expires_at, created_at, updated_at,
                               support_staff_id)
     values ($1::uuid, $2, $3::uuid, $4::uuid, $5::text[], now() - make_interval(secs => $6::int),
             false, 43200, now() + interval '30 days', now() + interval '1 hour',
             now() - make_interval(secs => $6::int), now(), $7::uuid)`,
    [id, `sso-policy-${id}`, userId, tenantId, methods, ago, staff ? newId() : null],
  );
  return id;
}
/** Every session of the ids as it is stored. */
const stored = (ids: string[]) =>
  sql(`select to_jsonb(s) as row from auth.session s where id = any($1::uuid[]) order by id`, [
    ids,
  ]);
const left = async (ids: string[]): Promise<string[]> =>
  (await sql('select id::text from auth.session where id = any($1::uuid[])', [ids])).map((r) =>
    String(r.id),
  );
const sessionsAt = async (userId: string, w: Workspace): Promise<number> =>
  Number(
    (
      await sql(
        'select count(*)::int as n from auth.session where user_id = $1::uuid and tenant_id = $2::uuid',
        [userId, w.tenantId],
      )
    )[0]?.n,
  );
const setOwnSession = (s: TestSession, methods: string[]) =>
  sql('update auth.session set methods = $2::text[], authenticated_at = now() where token = $1', [
    tokenOf(s.cookie),
    methods,
  ]);
const setEmail = (userId: string, email: string) =>
  sql('update auth."user" set email = $2 where id = $1::uuid', [userId, email]);

// ---------- calls ----------

interface PolicyIn {
  methods: string[];
  secondFactor: 'optional' | 'required';
  idleMinutes: number;
  rememberIdleDays: number | null;
  absoluteHours: number;
  ssoRequired?: boolean;
  breakGlassUserId?: string | null;
}
const policy = (patch: Partial<PolicyIn> = {}): PolicyIn => ({
  methods: ['email-code', 'sso'],
  secondFactor: 'optional',
  idleMinutes: 60,
  rememberIdleDays: 1,
  absoluteHours: 48,
  ...patch,
});
interface SetAnswer {
  version: number;
  applied: boolean;
  sessionsEnded: number;
  data?: { issues: { path: string; code: string }[] };
}
interface GetAnswer {
  policy: PolicyIn;
  isDefault: boolean;
  version: number;
  available: { methods: string[]; secondFactor: boolean; ssoRequired: boolean };
}
const call = async <T>(path: string, input?: unknown, w: Workspace = ws) =>
  (await app.as(w.members.admin.session, w.host).call(path, input)) as { status: number; data: T };
const get = async () => (await call<GetAnswer>('signin.policyGet')).data;
const set = (p: PolicyIn, dryRun = false, version = 0) =>
  call<SetAnswer>('signin.policySet', { policy: p, version, dryRun });
const issuesOf = async (p: PolicyIn) => {
  const answer = await set(p);
  expect(answer.status, JSON.stringify(answer.data)).toBe(422);
  return answer.data.data?.issues ?? [];
};

const instance = (deps: AuthDeps = {}) => createAuth({ tenantFeatures: async () => KEYS, ...deps });
const refusedWith = (code: string) =>
  expect.objectContaining({ body: expect.objectContaining({ code }) });
const proof = (methods: string[]): SigninProof => ({
  methods,
  authenticatedAt: new Date(),
  remember: false,
});

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  app = testApp();
  [ws, other] = await Promise.all([crmWorkspace(), crmWorkspace()]);
  for (const w of [ws, other]) {
    await sql(
      `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)`,
      [w.tenantId, JSON.stringify(Object.fromEntries(KEYS.map((k) => [k, true])))],
    );
    for (const member of [w.members.sales, w.members.viewer, w.members.limited, w.mover]) {
      member.email = `${unique('person')}@${DOMAIN}`;
      await setEmail(member.userId, member.email);
    }
    await saveSsoConnection(
      getTenantDb(w.tenantId),
      actor,
      {
        protocol: 'saml',
        name: 'Acme',
        status: 'active',
        saml: {
          entityId: `urn:${unique('idp')}`,
          ssoUrl: 'https://idp.test/saml',
          certificates: [samlTestCredentials().certificate],
        },
      },
      (ids) => [...ids],
    );
  }
}, 120_000);

beforeEach(async () => {
  await runJobsUntilIdle({ tenantIds: [ws.tenantId, other.tenantId] });
  for (const w of [ws, other]) {
    await forget(w, 'signin_policy', 'sso_domains');
    await setStatus(w, 'active');
    await verified(w);
    // Only the admin is signed in; each case makes the other sessions it speaks of.
    await sql('delete from auth.session where tenant_id = $1::uuid and token <> $2', [
      w.tenantId,
      tokenOf(w.members.admin.session.cookie),
    ]);
    await setOwnSession(w.members.admin.session, ['email-code']);
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
});

describe('the policy', () => {
  const ROW: SigninPolicyRow = {
    methods: ['email-code'],
    second_factor: 'optional',
    idle_minutes: 60,
    remember_idle_days: 7,
    absolute_hours: 48,
    sso_required: true,
    break_glass_user_id: 'glass',
  };
  const FACTS = { ssoActive: true, ssoDomains: [DOMAIN] };
  const required = effectivePolicy(ROW, KEYS, [], FACTS);

  it('satisfies: every pair of verified domain, break-glass, sso and required', () => {
    const optional = effectivePolicy({ ...ROW, sso_required: false }, KEYS, [], FACTS);
    expect(required).toMatchObject({
      ssoRequired: true,
      breakGlassUserId: 'glass',
      ssoDomains: [DOMAIN],
    });
    for (const inDomain of [true, false]) {
      for (const glass of [true, false]) {
        for (const sso of [true, false]) {
          for (const p of [required, optional]) {
            const user = {
              id: glass ? 'glass' : 'person',
              email: inDomain ? `a@${DOMAIN}` : 'a@example.test',
            };
            const refused = p === required && inDomain && !glass && !sso;
            expect(
              satisfies(p, [sso ? 'sso' : 'email-code'], user),
              JSON.stringify({ inDomain, glass, sso, required: p === required }),
            ).toBe(!refused);
          }
        }
      }
    }
    // The break-glass member is exempt from company sign-on only, not from the row's methods.
    const glass = { id: 'glass', email: `a@${DOMAIN}` };
    expect(satisfies(required, ['password'], glass)).toBe(false);
  });

  it('the domain is the part after the last @, in any case; other names do not count', () => {
    const at = (email: string | null) => satisfies(required, ['email-code'], { id: 'p', email });
    expect(at(`A@${DOMAIN.toUpperCase()}`)).toBe(false);
    expect(at(`"a@b"@${DOMAIN}`)).toBe(false);
    for (const email of [`a@sub.${DOMAIN}`, `a@x${DOMAIN}`, `${DOMAIN}@b.test`, DOMAIN, '', null]) {
      expect(at(email), String(email)).toBe(true);
    }
    // Without a person the rule is not looked at.
    expect(satisfies(required, ['email-code'])).toBe(true);
  });

  it('"second factor required" is met by a company sign-on session, for the person it is required of', () => {
    const p = effectivePolicy({ ...ROW, second_factor: 'required' }, KEYS, ['totp'], FACTS);
    expect(p.secondFactor).toBe('required');
    const user = { id: 'person', email: `a@${DOMAIN}` };
    expect(satisfies(p, ['sso'], user)).toBe(true);
    expect(satisfies(p, ['email-code', 'totp'], user)).toBe(false);
    expect(satisfies(p, ['email-code', 'totp'], { ...user, id: 'glass' })).toBe(true);
    expect(satisfies(p, ['email-code'], { ...user, id: 'glass' })).toBe(false);
  });

  it('is required without the keys too while a connection is active, and nowhere else (J-3)', () => {
    for (const features of [KEYS, ['signin.methods', 'signin.policy'], [SSO], []]) {
      const p = effectivePolicy(ROW, features, [], { ...FACTS, ssoActive: true });
      expect(p, JSON.stringify(features)).toMatchObject({
        ssoRequired: true,
        ssoDomains: FACTS.ssoDomains,
      });
      expect(satisfies(p, ['email-code'], { id: 'person', email: `a@${DOMAIN}` })).toBe(false);
    }
    const cases: [readonly string[] | null, boolean][] = [
      [KEYS, false],
      [[], false],
      [null, true],
    ];
    for (const [features, ssoActive] of cases) {
      const p = effectivePolicy(ROW, features, [], { ...FACTS, ssoActive });
      expect(p, JSON.stringify(features)).toMatchObject({ ssoRequired: false, ssoDomains: [] });
      expect(satisfies(p, ['email-code'], { id: 'person', email: `a@${DOMAIN}` })).toBe(true);
    }
  });

  it('policyOf reads the domains of its own tenant, and only where the stored row requires it', async () => {
    const read = async (features: string[]) => {
      vi.mocked(verifiedDomains).mockClear();
      const found = await policyOf(ws.tenantId, { tenantFeatures: async () => features }, {});
      return { policy: found.policy, reads: vi.mocked(verifiedDomains).mock.calls.length };
    };
    await verified(other, `other.${DOMAIN}`);
    expect(await read(KEYS)).toMatchObject({ reads: 0, policy: { ssoRequired: false } });
    await store(ws, { required: false });
    expect(await read(KEYS)).toMatchObject({ reads: 0, policy: { ssoRequired: false } });
    await forget(ws, 'signin_policy');
    await store(ws, { breakGlass: ws.mover.userId });
    expect(await read(KEYS)).toMatchObject({
      reads: 1,
      policy: { ssoRequired: true, ssoDomains: [DOMAIN], breakGlassUserId: ws.mover.userId },
    });
    // The keys gone, the rule holds.
    for (const keys of [KEYS.filter((k) => k !== SSO), [SSO], []]) {
      expect(await read(keys)).toMatchObject({ reads: 1, policy: { ssoRequired: true } });
    }
    await setStatus(ws, 'disabled');
    expect(await read(KEYS)).toMatchObject({ reads: 0, policy: { ssoRequired: false } });
  });
});

describe('a new session', () => {
  /** Signs in on the workspace's host with the emailed code, as the page does. */
  async function byCode(email: string, deps: AuthDeps = {}) {
    const box = codeBox();
    const router = authRouter(createAuth({ sendCode: box.sendCode, ...deps }));
    await router.fetch(
      post(ws.host, '/email-otp/send-verification-otp', { email, type: 'sign-in' }),
    );
    const res = await router.fetch(
      post(ws.host, '/sign-in/email-otp', { email, otp: box.codes.get(email) }),
    );
    return { status: res.status, body: (await res.json()) as { code?: string; message?: string } };
  }

  it('by the emailed code: refused with sso_required for a person of the verified domain only', async () => {
    const { sales } = ws.members;
    await store(ws, { breakGlass: ws.mover.userId });
    expect(await byCode(sales.email)).toMatchObject({
      status: 403,
      body: {
        code: 'sso_required',
        message: 'this workspace requires single sign-on for your address',
      },
    });
    expect(await sessionsAt(sales.userId, ws)).toBe(0);
    // The break-glass member, and a member with another address.
    expect((await byCode(ws.mover.email)).status).toBe(200);
    expect((await byCode(ws.members.admin.email)).status).toBe(200);
    expect(await sessionsAt(ws.mover.userId, ws)).toBe(1);
    // The same person where nothing is required, and on the platform address.
    expect((await signInAs(sales.email, other.host)).userId).toBe(sales.userId);
    expect((await signInAs(sales.email, APP_HOST)).userId).toBe(sales.userId);
  });

  it('by the emailed code, for a person who is new or has an authenticator: refused too', async () => {
    await store(ws);
    const email = `${unique('new')}@${DOMAIN}`;
    expect(await byCode(email)).toMatchObject({ status: 403, body: { code: 'sso_required' } });
    const { viewer } = ws.members;
    const enrolled = (on: boolean) =>
      sql('update auth."user" set two_factor_enabled = $2 where id = $1::uuid', [
        viewer.userId,
        on,
      ]);
    await enrolled(true);
    try {
      expect(await byCode(viewer.email)).toMatchObject({
        status: 403,
        body: { code: 'sso_required' },
      });
    } finally {
      await enrolled(false);
    }
    expect(await sessionsAt(viewer.userId, ws)).toBe(0);
  });

  it('a connection switched off locks nobody out', async () => {
    await store(ws);
    expect((await byCode(ws.members.sales.email)).status).toBe(403);
    await setStatus(ws, 'disabled');
    expect((await byCode(ws.members.sales.email)).status).toBe(200);
  });

  it('by any other method: refused; by company sign-on: opened', async () => {
    const built = ['password', 'passkey', 'totp'];
    vi.stubEnv('SIGNIN_METHODS', built.join(','));
    const auth = instance({ builtMethods: built });
    await store(ws, { methods: ['email-code', 'password', 'passkey'], secondFactor: 'required' });
    const { sales } = ws.members;
    for (const methods of [['passkey'], ['password', 'totp'], ['email-code', 'backup-code']]) {
      await expect(
        createHandoffSession(sales.userId, ws.tenantId, newId(), ws.host, auth, proof(methods)),
        methods.join(),
      ).rejects.toEqual(refusedWith('sso_required'));
    }
    expect(await sessionsAt(sales.userId, ws)).toBe(0);
    const [connection] = await activeConnections(getTenantDb(ws.tenantId));
    if (!connection) throw new Error('no active connection');
    const made = await createSsoSession(sales.userId, ws.tenantId, ws.host, connection, auth);
    const cookie = made.setCookie.split(';')[0] ?? '';
    const request = new Request(`https://${ws.host}/`, { headers: { cookie } });
    // Full although a second factor is required, and the policy applied later keeps it.
    expect(await getSession(request, auth)).toMatchObject({ methods: ['sso'], pending: null });
    const keep = tokenOf(ws.members.admin.session.cookie);
    await applyPolicy(ws.tenantId, keep, false, { builtMethods: built });
    expect(await sessionsAt(sales.userId, ws)).toBe(1);
  });

  it('a domain verified while the session is made leaves none', async () => {
    await forget(ws, 'sso_domains');
    await store(ws);
    const { sales } = ws.members;
    // The hooks read the features before the row is written and again after it.
    let reads = 0;
    const tenantFeatures = async (tenantId: string) => {
      if (tenantId === ws.tenantId && (await sessionsAt(sales.userId, ws)) === 1) {
        reads += 1;
        if (reads === 1) await verified(ws);
      }
      return KEYS;
    };
    expect(await byCode(sales.email, { tenantFeatures })).toMatchObject({
      status: 403,
      body: { code: 'sso_required' },
    });
    expect(reads).toBe(1);
    expect(await sessionsAt(sales.userId, ws)).toBe(0);
  });
});

describe('the hand-off', () => {
  it('handoffRefusal: policy, for the person it is required of', () => {
    const p: SigninPolicy = {
      ...effectivePolicy(null, [SSO, 'signin.policy'], [], { ssoActive: true }),
      ssoRequired: true,
      ssoDomains: [DOMAIN],
      breakGlassUserId: 'glass',
    };
    const now = new Date();
    const email = `a@${DOMAIN}`;
    expect(handoffRefusal(p, proof(['email-code']), now, { id: 'p', email })).toBe('policy');
    expect(handoffRefusal(p, proof(['email-code']), now, { id: 'glass', email })).toBeNull();
    expect(
      handoffRefusal(p, proof(['email-code']), now, { id: 'p', email: 'a@example.test' }),
    ).toBeNull();
  });

  it('is refused before one is made, and at the redemption of one made earlier', async () => {
    const { sales, admin } = ws.members;
    const redeem = async (userId: string) => {
      const { token } = await platformApi().signin_handoff_create(
        userId,
        ws.tenantId,
        proof(['email-code']),
      );
      return (await app.as(null, ws.host).get(`/api/handoff/redeem?token=${token}`)).status;
    };
    const ask = async (email: string) =>
      app
        .as(await signInAs(email, APP_HOST), APP_HOST)
        .call('tenants.handoff', { tenantId: ws.tenantId });
    expect((await ask(sales.email)).status).toBe(200);

    await store(ws, { breakGlass: ws.mover.userId });
    expect(await ask(sales.email)).toMatchObject({
      status: 403,
      data: { code: 'SIGNIN_REQUIRED', data: { reason: 'policy', methods: ['sso'] } },
    });
    expect(await redeem(sales.userId)).toBe(403);
    expect(await sessionsAt(sales.userId, ws)).toBe(0);
    for (const { email, userId } of [ws.mover, admin]) {
      expect((await ask(email)).status).toBe(200);
      expect(await redeem(userId)).toBe(302);
    }
  });
});

describe('signin.policyGet and signin.policySet', () => {
  it('store and answer both fields; absent they are false and null', async () => {
    expect(await get()).toMatchObject({
      policy: { ssoRequired: false, breakGlassUserId: null },
      isDefault: true,
      available: { ssoRequired: true },
    });
    const wanted = policy({ ssoRequired: true, breakGlassUserId: ws.mover.userId });
    expect(await set(wanted)).toMatchObject({ status: 200, data: { version: 1, applied: true } });
    expect(await get()).toMatchObject({ policy: wanted, version: 1, isDefault: false });
    const audits = async () =>
      (
        await rows(
          ws,
          `select detail from tenant.audit_log where action = 'signin.policy_set'
            order by at desc limit 1`,
        )
      )[0]?.detail;
    expect(await audits()).toEqual({ old: null, new: wanted });

    // A caller from before these fields.
    expect(await set(policy(), false, 1)).toMatchObject({ status: 200, data: { version: 2 } });
    expect(await get()).toMatchObject({ policy: { ssoRequired: false, breakGlassUserId: null } });
    expect(await audits()).toEqual({
      old: wanted,
      new: policy({ ssoRequired: false, breakGlassUserId: null }),
    });
  });

  it('sso_unavailable without a verified domain, an active connection or the key', async () => {
    const unavailable = [{ path: 'policy.ssoRequired', code: 'sso_unavailable' }];
    const wanted = policy({ methods: ['email-code'], ssoRequired: true });
    await forget(ws, 'sso_domains');
    expect((await get()).available.ssoRequired).toBe(false);
    expect(await issuesOf(wanted)).toEqual(unavailable);
    await rows(
      ws,
      `insert into tenant.sso_domains (tenant_id, domain, token) values ($1::uuid, $2, 'token')`,
      [ws.tenantId, `unverified.${DOMAIN}`],
    );
    expect(await issuesOf(wanted)).toEqual(unavailable);
    await verified(ws);
    expect((await get()).available.ssoRequired).toBe(true);
    await setStatus(ws, 'disabled');
    expect((await get()).available.ssoRequired).toBe(false);
    expect(await issuesOf(wanted)).toEqual(unavailable);
    await setStatus(ws, 'active');

    const own = app;
    app = testApp({ auth: createAuth({ tenantFeatures: async () => ['signin.policy'] }) });
    try {
      expect((await get()).available.ssoRequired).toBe(false);
      expect(await issuesOf(wanted)).toEqual(unavailable);
    } finally {
      app = own;
    }
    expect((await get()).version).toBe(0);
  });

  it('unknown_member for anyone but a member of this workspace', async () => {
    const unknown = [{ path: 'policy.breakGlassUserId', code: 'unknown_member' }];
    for (const breakGlassUserId of [
      other.mover.userId,
      newId(),
      'nobody',
      '',
      ws.mover.userId.toUpperCase(),
    ]) {
      for (const ssoRequired of [true, false]) {
        const wanted = policy({ ssoRequired, breakGlassUserId });
        expect(await issuesOf(wanted), breakGlassUserId).toEqual(unknown);
      }
    }
    expect((await get()).version).toBe(0);
  });

  it('no_method for a break-glass member while sso is the only method', async () => {
    const { admin } = ws.members;
    await setOwnSession(admin.session, ['sso']);
    const only = policy({ methods: ['sso'], ssoRequired: true });
    const breakGlassUserId = ws.mover.userId;
    expect(await issuesOf({ ...only, breakGlassUserId })).toEqual([
      { path: 'policy.breakGlassUserId', code: 'no_method' },
    ]);
    // Nobody is named, or the emailed code is there for them.
    expect((await set(only, true)).status).toBe(200);
    expect((await set(policy({ ssoRequired: true, breakGlassUserId }), true)).status).toBe(200);
  });

  it('own_session: an admin of the verified domain needs sso, or to be the break-glass member', async () => {
    const { admin } = ws.members;
    const wanted = policy({ ssoRequired: true });
    await setEmail(admin.userId, `${unique('admin')}@${DOMAIN}`);
    try {
      expect(await issuesOf(wanted)).toEqual([{ path: 'policy.methods', code: 'own_session' }]);
      const exempt = policy({ ssoRequired: true, breakGlassUserId: admin.userId });
      expect((await set(exempt, true)).status).toBe(200);
      await setOwnSession(admin.session, ['sso']);
      expect((await set(wanted)).status).toBe(200);
      expect((await call('me.get')).status).toBe(200);
    } finally {
      await setEmail(admin.userId, admin.email);
    }
  });

  it('the dry run counts exactly what the real run ends, and changes nothing', async () => {
    const { admin, sales, viewer, limited } = ws.members;
    const t = ws.tenantId;
    const old = { ago: 3 * DAY };
    const ends = {
      code: await session(sales.userId, t, ['email-code']),
      before: await session(viewer.userId, t, null),
      withTotp: await session(limited.userId, t, ['email-code', 'totp']),
      // Breaks the new limits and lacks sso: counted once, ended once.
      overlapping: await session(sales.userId, t, ['email-code'], old),
      // Ended by the limits or the methods alone.
      oldSso: await session(sales.userId, t, ['sso'], old),
      oldOutside: await session(admin.userId, t, ['email-code'], old),
      oldBreakGlass: await session(ws.mover.userId, t, ['email-code'], old),
      method: await session(admin.userId, t, ['password']),
    };
    const stays = {
      sso: await session(sales.userId, t, ['sso']),
      outside: await session(admin.userId, t, ['email-code']),
      breakGlass: await session(ws.mover.userId, t, ['email-code']),
      support: await session(sales.userId, t, ['support'], { staff: true }),
      platform: await session(sales.userId, null, ['email-code']),
      elsewhere: await session(sales.userId, other.tenantId, ['email-code']),
      theirs: await session(other.members.sales.userId, other.tenantId, ['email-code']),
    };
    const all = [...Object.values(ends), ...Object.values(stays)];
    const wanted = policy({ ssoRequired: true, breakGlassUserId: ws.mover.userId });
    const count = Object.keys(ends).length;

    const before = await stored(all);
    expect(await set(wanted, true)).toEqual({
      status: 200,
      data: { version: 0, applied: false, sessionsEnded: count },
    });
    expect(await stored(all)).toEqual(before);
    expect((await get()).version).toBe(0);

    expect(await set(wanted)).toEqual({
      status: 200,
      data: { version: 1, applied: true, sessionsEnded: count },
    });
    expect((await left(all)).sort()).toEqual(Object.values(stays).sort());
    // The caller is still signed in, and the outbox handler's second run ends nothing more.
    expect((await call('me.get')).status).toBe(200);
    expect(await set(wanted, true, 1)).toMatchObject({ data: { sessionsEnded: 0 } });
    const ran = await runJobsUntilIdle({ tenantIds: [t] });
    expect(ran.find((r) => r.job === 'on.signin.policy_changed')?.outcome).toBe('done');
    expect((await left(all)).sort()).toEqual(Object.values(stays).sort());
  });

  it("keeps the caller's session also where company sign-on is required of them", async () => {
    const { admin } = ws.members;
    await setEmail(admin.userId, `${unique('admin')}@${DOMAIN}`);
    try {
      await setOwnSession(admin.session, ['sso']);
      const second = await session(admin.userId, ws.tenantId, ['email-code']);
      expect(await set(policy({ ssoRequired: true }))).toMatchObject({
        data: { applied: true, sessionsEnded: 1 },
      });
      expect(await left([second])).toEqual([]);
      expect((await call('me.get')).status).toBe(200);
    } finally {
      await setEmail(admin.userId, admin.email);
    }
  });

  it('the outbox handler ends them after a stop between the commit and the apply', async () => {
    const id = await session(ws.members.sales.userId, ws.tenantId, ['email-code']);
    // The policy is stored and its event waits; nothing was applied.
    await store(ws);
    expect(await left([id])).toEqual([id]);
    await outboxHandlers['signin.policy_changed']?.({
      id: newId(),
      tenantId: ws.tenantId,
      topic: 'signin.policy_changed',
      payload: { version: 1 },
      attempts: 1,
    });
    expect(await left([id])).toEqual([]);
  });
});

describe('after sso_required was saved', () => {
  const people = (w: Workspace): Record<'bound' | 'glass' | 'outside', string> => ({
    bound: w.members.sales.userId,
    glass: w.mover.userId,
    outside: w.members.admin.userId,
  });
  /** One emailed-code session per kind of person. */
  const signedIn = async (w: Workspace) => ({
    bound: await session(people(w).bound, w.tenantId, ['email-code']),
    glass: await session(people(w).glass, w.tenantId, ['email-code']),
    outside: await session(people(w).outside, w.tenantId, ['email-code']),
  });
  /** Runs `ws`'s jobs; the names that ran for it, of the two handlers. */
  const run = async () =>
    (await runJobsUntilIdle({ tenantIds: [ws.tenantId, other.tenantId] }))
      .filter((r) => r.job === 'on.sso.domain.verify' || r.job === 'on.sso.connection.activated')
      .map((r) => [r.tenantId, r.job, r.outcome]);
  const verify = async () => {
    const db = getTenantDb(ws.tenantId);
    const { record } = await addDomain(db, actor, DOMAIN);
    expect(await markFound(db, actor, { domain: DOMAIN, token: record.value })).toBe(true);
  };
  const activate = async () => {
    const db = getTenantDb(ws.tenantId);
    const [c] = await rows(
      ws,
      'select id::text, version from tenant.sso_connections where tenant_id = $1::uuid',
      [ws.tenantId],
    );
    await saveSsoConnection(
      db,
      actor,
      {
        id: String(c?.id),
        version: Number(c?.version),
        protocol: 'saml',
        name: 'Acme',
        status: 'active',
      },
      (ids) => [...ids],
    );
  };

  it.each([
    ['a domain verified', 'on.sso.domain.verify', () => forget(ws, 'sso_domains'), verify],
    [
      'a connection activated',
      'on.sso.connection.activated',
      () => setStatus(ws, 'disabled'),
      activate,
    ],
  ] as const)('%s ends the other sessions of its people', async (_name, job, without, change) => {
    await without();
    for (const w of [ws, other]) await store(w, { breakGlass: w.mover.userId });
    const [mine, theirs] = [await signedIn(ws), await signedIn(other)];
    const all = [...Object.values(mine), ...Object.values(theirs)];
    // Nothing is enforced yet.
    await applyPolicy(ws.tenantId);
    expect(await left(all)).toHaveLength(all.length);

    await change();
    all.push(await session(people(ws).bound, ws.tenantId, ['sso']));
    expect(await run()).toEqual([[ws.tenantId, job, 'done']]);
    expect((await left(all)).sort()).toEqual(all.filter((id) => id !== mine.bound).sort());
  });

  it.each([
    ['a domain verified', () => forget(ws, 'sso_domains'), verify],
    ['a connection activated', () => setStatus(ws, 'disabled'), activate],
  ] as const)(
    '%s ends nothing where the policy does not require it',
    async (_n, without, change) => {
      await without();
      await store(ws, { required: false, absoluteHours: 24 });
      const { sales } = ws.members;
      const ids = [
        await session(sales.userId, ws.tenantId, ['email-code']),
        await session(sales.userId, ws.tenantId, ['email-code'], { ago: 3 * DAY }),
      ];
      await change();
      expect(await run()).toHaveLength(1);
      expect((await left(ids)).sort()).toEqual(ids.sort());
    },
  );
});
