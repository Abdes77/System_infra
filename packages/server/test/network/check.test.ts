// The network allow-list on every request that takes or makes a session (Q12.69, step T12FS03):
// a tenant that has a policy row, whatever keys it holds (J-3), is reached only from its ranges, by
// `/api/rpc/*`, by `/api/auth/*` and by the end of an OAuth flow; every other tenant notices
// nothing and pays one statement in 30 seconds. The database is wrapped with a counter (`authDb`, `platformApi`,
// `getTenantDb` and `commitChange` of `@erp/db`), so a case sees every statement a request sends,
// and a read of the policy can be made to fail.

import {
  type Change,
  platformApi,
  TenantBusyError,
  type TenantDb,
  type TenantReadTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import { createAuth, findOrCreateUser } from '../../src/auth/index.ts';
import {
  createConnection,
  OAUTH_FINISH_PATH,
  oauthRedirectUri,
  stateHash,
} from '../../src/connectors/index.ts';
import { applyReadOnly, applyTrial } from '../../src/middleware/allowance.ts';
import type { HostInfo } from '../../src/middleware/context.ts';
import { authenticate } from '../../src/middleware/session.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import {
  FEATURE_SIGNIN_NETWORK,
  forgetNetworkPolicy,
  NETWORK_POLICY_TTL_MS,
  networkPolicyReader,
  networkRefuses,
} from '../../src/network-policy.ts';
import { impl } from '../../src/procedures/base.ts';
import { procedures } from '../../src/procedures/index.ts';
import {
  type SeededTenant,
  seedTenant,
  signInAs,
  type TestApp,
  type TestSession,
  testApp,
} from '../../src/testing.ts';
import { codeBox, cookieOf, sql, unique } from '../auth/support.ts';
import { defineFakeOAuthConnector, startFakeVendor } from '../connectors/oauth-fake.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace } from '../procedures/support.ts';
import { APP_HOST } from '../request-path/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { handoffTicket, workspaceHostname } from '../workspace/support.ts';
import {
  askForCode,
  authFrom,
  callFrom,
  getFrom,
  randomNetwork,
  setNetworkPolicy,
  signInFrom,
  storedNetworkPolicy,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

afterAll(removeSupportStaff);

/** What the counter saw while `on`; `fail`: thrown by every read of the policy. */
const probe = vi.hoisted(() => ({
  on: false,
  log: [] as string[],
  fail: null as (() => Error) | null,
}));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  type Runner = { query: (text: string, params?: readonly unknown[]) => Promise<unknown[]> };
  const note = (text: string) => {
    if (probe.on) probe.log.push(text);
  };
  const counting = (runner: Runner) => ({
    query: (text: string, params?: readonly unknown[]) => {
      note(text);
      return runner.query(text, params);
    },
  });
  const realOf = new WeakMap<object, TenantDb>();
  const tenantTx = <X extends TenantReadTx>(tx: X): X =>
    ({
      tenantId: tx.tenantId,
      storage: tx.storage,
      query: (text: string, params?: unknown[]) => {
        note(text);
        if (probe.fail && text.includes('network_policy')) throw probe.fail();
        return tx.query(text, params as never);
      },
    }) as unknown as X;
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
    platformApi: (...args: Parameters<typeof real.platformApi>) =>
      new Proxy(real.platformApi(...args), {
        get(target, key, receiver) {
          const value = Reflect.get(target, key, receiver);
          if (typeof value !== 'function') return value;
          return (...call: unknown[]) => {
            note(`platform_api.${String(key)}`);
            return value.apply(target, call);
          };
        },
      }),
    getTenantDb: (...args: Parameters<typeof real.getTenantDb>) => {
      const db = real.getTenantDb(...args);
      const wrapped: TenantDb = {
        tenantId: db.tenantId,
        read: (fn) => db.read((tx) => fn(tenantTx(tx))),
      };
      realOf.set(wrapped, db);
      return wrapped;
    },
    commitChange: <T>(db: TenantDb, change: Change<T>) =>
      real.commitChange(realOf.get(db) ?? db, {
        ...change,
        authorize: (tx) => change.authorize(tenantTx(tx)),
        validate: (tx) => change.validate(tenantTx(tx)),
        apply: (tx) => change.apply(tenantTx(tx)),
      }),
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
const policyReads = (sent: readonly string[]) => sent.filter((s) => s.includes('network_policy'));

const CODE = 'NETWORK_NOT_ALLOWED';
const REFUSED = { status: 403, code: CODE };
const PASSWORD = 'correct horse battery staple';
/** The body of a refusal under `/api/auth/*`, the library's shape. */
const AUTH_BODY = { code: CODE, message: 'Not allowed from this network' };

const mail = (prefix: string) => `${unique(prefix)}@example.test`;

afterEach(() => {
  probe.fail = null;
  vi.unstubAllEnvs();
});

interface Party {
  tenant: SeededTenant;
  host: string;
  owner: string;
  member: string;
  /** Sessions made before the policy row was there. */
  ownerSession: TestSession;
  memberSession: TestSession;
}

/** A tenant with an owner and a member, both signed in; `on`: it holds `signin.network`. */
async function party(on = true): Promise<Party> {
  const [owner, member] = [mail('net-owner'), mail('net-member')];
  const tenant = await seedTenant({
    subdomain: unique('net'),
    plan: 'standard',
    users: [owner, member],
  });
  if (on) await grantTenantFeature(tenant.tenantId, FEATURE_SIGNIN_NETWORK);
  return {
    tenant,
    host: tenant.host,
    owner,
    member,
    ownerSession: await signInAs(owner, tenant.host),
    memberSession: await signInAs(member, tenant.host),
  };
}

const tokenOf = (session: { cookie: string }): string =>
  decodeURIComponent(/session_token=([^;]+)/.exec(session.cookie)?.[1] ?? '').split('.')[0] ?? '';
const sessionsOf = async (userId: string) =>
  (await sql('select id from auth.session where user_id = $1::uuid', [userId])).length;

/** A client instance with these methods built and switched on; its codes, and an app on it. */
function instance(methods: string[] = []) {
  vi.stubEnv('SIGNIN_METHODS', methods.join(','));
  const box = codeBox();
  const auth = createAuth({
    builtMethods: methods,
    sendCode: box.sendCode,
    sendNotice: async () => {},
  });
  return { auth, box, app: testApp({ auth }) };
}

/** Gives a user a password on the tenant's host, asked for and set without an address. */
async function setPassword(s: ReturnType<typeof instance>, host: string, email: string) {
  await findOrCreateUser(email, s.auth);
  const none = { from: null };
  const asked = await authFrom(s.app, host, 'POST /email-otp/request-password-reset', none, {
    email,
  });
  expect(asked.status).toBe(200);
  await afterAnswerDone();
  const set = await authFrom(s.app, host, 'POST /email-otp/reset-password', none, {
    email,
    otp: s.box.codes.get(email),
    password: PASSWORD,
  });
  expect(set.status).toBe(200);
}

/** A support session of a staff member acting as the user. */
async function supportSession(app: TestApp, p: Party, email: string) {
  const token = await handoffTicket('support', p.tenant.users[email] as string, p.tenant.tenantId);
  const res = await app.as(null, p.host).get(`/api/handoff/redeem?token=${token}`);
  expect(res.status).toBe(302);
  return { cookie: cookieOf(res) };
}

describe('a procedure of the tenant', () => {
  let p: Party;
  beforeAll(async () => {
    p = await party();
  });

  it('T12F check 1: inside answers, outside and no address are refused before the handler', async () => {
    let ran = 0;
    const router = {
      ...procedures,
      me: {
        ...procedures.me,
        get: impl.me.get.handler(() => {
          ran += 1;
          return {} as never;
        }),
      },
    };
    const app = testApp({ router: router as never });
    const session = p.memberSession;
    await setNetworkPolicy(p.tenant.tenantId, ['203.0.113.0/24', '2001:db8::/32']);

    const refused = [
      '198.51.100.7',
      '2001:db9::7',
      null,
      '',
      'unknown',
      // What the client wrote itself stands before what the proxy added.
      '203.0.113.7, 198.51.100.7',
      '203.0.113.7,',
    ];
    for (const from of refused) {
      const res = await callFrom(app, p.host, 'me.get', { from, session });
      expect(res, String(from)).toMatchObject(REFUSED);
      expect(res.data).toEqual({
        defined: true,
        code: CODE,
        status: 403,
        message: 'Not allowed from this network',
      });
      expect(res.response.headers.get('cache-control')).toBe('no-store');
    }
    // An address in a header nobody configured proves nothing.
    const other = { from: null, session, headers: { 'x-real-ip': '203.0.113.7' } };
    expect(await callFrom(app, p.host, 'me.get', other)).toMatchObject(REFUSED);
    expect(ran).toBe(0);

    const ok = async (from: string) =>
      expect(
        (await callFrom(app, p.host, 'me.get', { from, session })).response.status,
        from,
      ).not.toBe(403);
    const inside = [
      '203.0.113.7',
      '::ffff:203.0.113.7',
      '198.51.100.7, 203.0.113.7',
      '2001:db8::7',
    ];
    for (const from of inside) await ok(from);
    expect(ran).toBe(inside.length);
    // The real handler answers 200.
    for (const from of inside) {
      expect((await callFrom(testApp(), p.host, 'me.get', { from, session })).status).toBe(200);
    }
  });

  it('T12F check 1: a public procedure is not checked, an empty list refuses everyone', async () => {
    const app = testApp();
    await setNetworkPolicy(p.tenant.tenantId, ['203.0.113.0/24']);
    const session = p.memberSession;
    expect((await callFrom(app, p.host, 'branding.get', { from: '198.51.100.7' })).status).toBe(
      200,
    );
    await setNetworkPolicy(p.tenant.tenantId, []);
    expect(await callFrom(app, p.host, 'me.get', { from: '203.0.113.7', session })).toMatchObject(
      REFUSED,
    );
  });

  it('T12F check 1: the staff workspace host runs the same check for its tenant', async () => {
    const w = await party();
    await overrideFeatures(w.tenant.tenantId, { staff: true });
    const host = workspaceHostname();
    const app = testApp({ workspace: { host, tenantHost: w.host } });
    const session = await signInAs(w.member, host, app);
    const net = randomNetwork();
    await setNetworkPolicy(w.tenant.tenantId, [net.range]);
    const [inside, outside] = [
      { from: net.inside, session },
      { from: net.outside, session },
    ];
    expect((await callFrom(app, host, 'me.get', inside)).status).toBe(200);
    expect(await callFrom(app, host, 'me.get', outside)).toMatchObject(REFUSED);
    expect((await authFrom(app, host, 'GET /get-session', inside)).status).toBe(200);
    expect((await authFrom(app, host, 'GET /get-session', outside)).data).toEqual(AUTH_BODY);
    const signIn = await signInFrom(app, host, w.member, '000000', { from: net.outside });
    expect(signIn).toMatchObject(REFUSED);
  });
});

describe('what else is wrong with the session', () => {
  const inside = '203.0.113.7';
  const outside = '198.51.100.7';
  let a: Party;
  let b: Party;
  beforeAll(async () => {
    a = await party();
    b = await party();
  });

  it('T12F check 2: no session, or one of another address, is 401 from outside too', async () => {
    const app = testApp();
    const onPlatform = await signInAs(a.member, APP_HOST);
    await setNetworkPolicy(a.tenant.tenantId, ['203.0.113.0/24']);
    for (const session of [null, { cookie: 'x=y' }, b.memberSession, onPlatform]) {
      for (const from of [outside, inside]) {
        expect(await callFrom(app, a.host, 'me.get', { from, session })).toMatchObject({
          status: 401,
          code: 'UNAUTHENTICATED',
        });
      }
    }
    // The platform address has no list.
    const mine = { from: outside, session: onPlatform };
    expect((await callFrom(app, APP_HOST, 'tenants.mine', mine)).status).toBe(200);
    // Nor has tenant B, which only holds the key.
    const other = { from: outside, session: b.memberSession };
    expect((await callFrom(app, b.host, 'me.get', other)).status).toBe(200);
  });

  it('T12F check 2: a session whose method was switched off is 401 from outside too', async () => {
    const p = await party();
    await grantTenantFeature(p.tenant.tenantId, 'signin.methods');
    const s = instance(['password']);
    await setPassword(s, p.host, p.member);
    const signedIn = await authFrom(
      s.app,
      p.host,
      'POST /sign-in/email',
      { from: null },
      {
        email: p.member,
        password: PASSWORD,
      },
    );
    expect(signedIn.status).toBe(200);
    const session = { cookie: cookieOf(signedIn.response) };
    await setNetworkPolicy(p.tenant.tenantId, ['203.0.113.0/24']);
    const call = (from: string) => callFrom(s.app, p.host, 'me.get', { from, session });
    expect(await call(outside)).toMatchObject(REFUSED);
    expect((await call(inside)).status).toBe(200);
    vi.stubEnv('SIGNIN_METHODS', '');
    for (const from of [outside, inside]) {
      expect(await call(from)).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    }
  });

  it('T12F check 2: an enrolment-only session and a removed member are refused for the network first', async () => {
    const p = await party();
    const app = testApp();
    await setNetworkPolicy(p.tenant.tenantId, ['203.0.113.0/24']);
    await sql(`update auth.session set pending = 'second-factor' where token = $1`, [
      tokenOf(p.ownerSession),
    ]);
    await sql('delete from auth.member where organization_id::text = $1 and user_id::text = $2', [
      p.tenant.tenantId,
      p.memberSession.userId,
    ]);
    for (const [session, code] of [
      [p.ownerSession, 'SIGNIN_REQUIRED'],
      [p.memberSession, 'FORBIDDEN'],
    ] as const) {
      expect(await callFrom(app, p.host, 'me.get', { from: outside, session })).toMatchObject(
        REFUSED,
      );
      expect(await callFrom(app, p.host, 'me.get', { from: inside, session })).toMatchObject({
        status: 403,
        code,
      });
    }
  });

  it('T12F check 2: authenticate itself checks, whoever calls it', async () => {
    const p = await party();
    await setNetworkPolicy(p.tenant.tenantId, ['203.0.113.0/24']);
    const host = {
      hostname: p.host,
      scope: 'tenant',
      tenant: { id: p.tenant.tenantId },
      workspace: false,
    } as unknown as HostInfo;
    const outcome = async (from: string) =>
      authenticate(
        new Request(`https://${p.host}/`, {
          headers: { cookie: p.memberSession.cookie, 'x-forwarded-for': from },
        }),
        host,
        newId(),
      );
    expect(await outcome(outside)).toMatchObject({
      ok: false,
      status: CODE,
      session: { userId: p.memberSession.userId },
    });
    expect(await outcome(inside)).toMatchObject({ ok: true });
  });
});

describe('a support session', () => {
  it('T12F check 3: works from outside, and gets its own refusal from the authenticator', async () => {
    const p = await party();
    const s = instance(['password', 'totp']);
    const support = await supportSession(s.app, p, p.member);
    const net = randomNetwork();
    await setNetworkPolicy(p.tenant.tenantId, [net.range]);
    for (const from of [net.outside, null]) {
      const sent = { from, session: support };
      const me = await callFrom(s.app, p.host, 'me.get', sent);
      expect(me.status).toBe(200);
      expect(me.data).toMatchObject({ user: { id: p.memberSession.userId } });
      const seen = await authFrom(s.app, p.host, 'GET /get-session', sent);
      expect(seen.status).toBe(200);
      expect(seen.data).toMatchObject({ user: { id: p.memberSession.userId } });
    }
    const body = { code: '000000' };
    for (const route of ['POST /two-factor/verify-totp', 'POST /two-factor/verify-backup-code']) {
      const verify = (from: string, session: { cookie: string } | null) =>
        authFrom(s.app, p.host, route, { from, session }, body);
      // The same as from inside: today's refusal of the library's guard.
      for (const from of [net.outside, net.inside]) {
        expect(await verify(from, support), route).toMatchObject({
          status: 403,
          code: 'support_not_allowed',
        });
      }
      expect(await verify(net.outside, p.memberSession), route).toMatchObject(REFUSED);
      expect(await verify(net.outside, null), route).toMatchObject(REFUSED);
    }
    // It is no way in: with its cookie nobody signs in from outside.
    const signIn = await signInFrom(s.app, p.host, p.owner, '000000', {
      from: net.outside,
      session: support,
    });
    expect(signIn).toMatchObject(REFUSED);
  });

  it('T12F check 3: a support session past its hour is exempt no more', async () => {
    const p = await party();
    const app = testApp();
    const support = await supportSession(app, p, p.member);
    const net = randomNetwork();
    await setNetworkPolicy(p.tenant.tenantId, [net.range]);
    const seen = () =>
      authFrom(app, p.host, 'GET /get-session', { from: net.outside, session: support });
    expect((await seen()).status).toBe(200);
    // The row says it lasts, its creation says it is over.
    await sql(
      `update auth.session set created_at = now() - interval '3601 seconds',
              expires_at = now() + interval '1 day' where token = $1`,
      [tokenOf(support)],
    );
    expect(await seen()).toMatchObject(REFUSED);
  });

  it("T12F check 3: another tenant's support session opens no second step here", async () => {
    const [a, b] = [await party(), await party()];
    const s = instance(['password', 'totp']);
    const support = await supportSession(s.app, b, b.member);
    const net = randomNetwork();
    await setNetworkPolicy(a.tenant.tenantId, [net.range]);
    const sent = { from: net.outside, session: support };
    const body = { code: '000000' };
    expect(await authFrom(s.app, a.host, 'POST /two-factor/verify-totp', sent, body)).toMatchObject(
      REFUSED,
    );
    // To a route anyone may ask, a session of another tenant is no session of this one.
    const seen = await authFrom(s.app, a.host, 'GET /get-session', sent);
    expect(seen.code).not.toBe(CODE);
  });
});

describe('the sign-in routes', () => {
  it('T12F check 4: get-session from outside is refused, sign-out ends the session, Stripe is not asked', async () => {
    const p = await party();
    const app = testApp();
    const net = randomNetwork();
    await setNetworkPolicy(p.tenant.tenantId, [net.range]);
    const session = p.memberSession;
    const outside = { from: net.outside, session };

    const seen = await authFrom(app, p.host, 'GET /get-session', outside);
    expect(seen.status).toBe(403);
    expect(seen.data).toEqual(AUTH_BODY);
    expect(seen.response.headers.get('cache-control')).toBe('no-store');
    const own = await authFrom(app, p.host, 'GET /get-session', { from: net.inside, session });
    expect(own.data).toMatchObject({ user: { id: session.userId } });
    // Without a cookie there is nobody to refuse.
    const nobody = await authFrom(app, p.host, 'GET /get-session', { from: net.outside });
    expect(nobody.status).toBe(200);

    // Any other route a session is used on.
    const accept = await authFrom(app, p.host, 'POST /organization/accept-invitation', outside, {
      invitationId: newId(),
    });
    expect(accept).toMatchObject(REFUSED);

    // The Stripe route answers as on a tenant without a list (no valid signature).
    const plain = await party(false);
    const stripe = (host: string) =>
      authFrom(app, host, 'POST /stripe/webhook', { from: net.outside }, { id: 'evt_x' });
    const [here, there] = [await stripe(p.host), await stripe(plain.host)];
    expect(here.code).not.toBe(CODE);
    expect([here.status, here.data]).toEqual([there.status, there.data]);

    const rows = await sessionsOf(session.userId);
    expect((await authFrom(app, p.host, 'POST /sign-out', outside)).status).toBe(200);
    expect(await sessionsOf(session.userId)).toBe(rows - 1);
    expect((await callFrom(app, p.host, 'me.get', { from: net.inside, session })).status).toBe(401);
  });

  it('T12F check 4: a session the request path counts as absent is refused from outside, and none is extended', async () => {
    const p = await party();
    const app = testApp();
    const net = randomNetwork();
    await setNetworkPolicy(p.tenant.tenantId, [net.range]);
    // Due to be extended at its next use from inside.
    const token = tokenOf(p.ownerSession);
    await sql(`update auth.session set expires_at = now() + interval '1 hour' where token = $1`, [
      token,
    ]);
    const expiry = async () =>
      (await sql('select expires_at::text as at from auth.session where token = $1', [token]))[0]
        ?.at;
    const before = await expiry();
    const seen = (from: string, session: TestSession) =>
      authFrom(app, p.host, 'GET /get-session', { from, session });
    expect(await seen(net.outside, p.ownerSession)).toMatchObject(REFUSED);
    expect(await expiry()).toBe(before);

    // Too weak since the person has an authenticator: `/api/rpc` answers 401, the library works on.
    await sql('update auth."user" set two_factor_enabled = true where id = $1::uuid', [
      p.memberSession.userId,
    ]);
    const me = await callFrom(app, p.host, 'me.get', {
      from: net.outside,
      session: p.memberSession,
    });
    expect(me.status).toBe(401);
    expect(await seen(net.outside, p.memberSession)).toMatchObject(REFUSED);
  });

  it('T12F check 5: what the router answers with 404 stays 404 from outside, with no session read', async () => {
    const p = await party();
    const s = instance(['passkey']);
    const net = randomNetwork();
    await setNetworkPolicy(p.tenant.tenantId, [net.range]);
    const sent = { from: net.outside, session: p.memberSession };
    // Warm: the state of the tenant and its host.
    expect((await authFrom(s.app, p.host, 'GET /get-session', sent)).status).toBe(403);
    for (const route of [
      'POST /organization/leave', // not allowed
      'POST /passkey/delete-passkey', // only on the platform address
      'POST /two-factor/verify-totp', // its method is off
      'POST /sign-in/email', // its method is off
    ]) {
      const { result, sent: statements } = await counted(() =>
        authFrom(s.app, p.host, route, sent),
      );
      expect([result.status, result.data], route).toEqual([404, { error: 'NOT_FOUND' }]);
      expect(
        statements.filter((t) => /session|network_policy/.test(t)),
        route,
      ).toEqual([]);
    }
  });

  it('T12F check 6: the emailed code from outside: one answer, nothing written, the code not spent', async () => {
    const p = await party();
    const s = instance();
    const net = randomNetwork();
    await setNetworkPolicy(p.tenant.tenantId, [net.range]);
    const stranger = mail('net-new');
    const memberId = p.tenant.users[p.member] as string;
    const before = await sessionsOf(memberId);
    for (const email of [p.member, stranger]) {
      await askForCode(s.app, p.host, email);
      const right = s.box.codes.get(email) ?? '';
      expect(right).toMatch(/^\d{6}$/);
      const wrong = right === '111111' ? '222222' : '111111';
      const answers = [];
      for (const otp of [wrong, right]) {
        for (const from of [net.outside, null]) {
          const res = await signInFrom(s.app, p.host, email, otp, { from });
          expect(cookieOf(res.response)).toBe('');
          answers.push([res.status, res.data]);
        }
      }
      expect(answers).toEqual(answers.map(() => [403, AUTH_BODY]));
    }
    expect(await sessionsOf(memberId)).toBe(before);
    expect(await sql('select 1 from auth."user" where email = $1', [stranger])).toEqual([]);

    const code = s.box.codes.get(p.member) ?? '';
    const inside = await signInFrom(s.app, p.host, p.member, code, { from: net.inside });
    expect(inside.status).toBe(200);
    expect(await sessionsOf(memberId)).toBe(before + 1);
  });

  it('T12F check 6: the password from outside: right and wrong answer alike', async () => {
    const p = await party();
    await grantTenantFeature(p.tenant.tenantId, 'signin.methods');
    const s = instance(['password']);
    await setPassword(s, p.host, p.member);
    const net = randomNetwork();
    await setNetworkPolicy(p.tenant.tenantId, [net.range]);
    const memberId = p.tenant.users[p.member] as string;
    const before = await sessionsOf(memberId);
    const signIn = (from: string, password: string) =>
      authFrom(s.app, p.host, 'POST /sign-in/email', { from }, { email: p.member, password });
    for (const password of [PASSWORD, 'not the password at all']) {
      const res = await signIn(net.outside, password);
      expect([res.status, res.data]).toEqual([403, AUTH_BODY]);
      expect(cookieOf(res.response)).toBe('');
    }
    expect(await sessionsOf(memberId)).toBe(before);
    expect((await signIn(net.inside, 'not the password at all')).status).toBe(401);
    expect((await signIn(net.inside, PASSWORD)).status).toBe(200);
  });

  it('T12F check 6: a preview tenant named in the request does not choose whose list counts', async () => {
    vi.stubEnv('APP_ENV', 'preview');
    const [p, other] = [await party(), await party(false)];
    const app = testApp();
    const net = randomNetwork();
    await setNetworkPolicy(p.tenant.tenantId, [net.range]);
    const headers = { 'x-tenant': other.tenant.subdomain };
    // The library signs in to the tenant of the hostname, whatever `x-tenant` says.
    const signIn = await signInFrom(app, p.host, p.member, '000000', {
      from: net.outside,
      headers,
    });
    expect(signIn).toMatchObject(REFUSED);
    const seen = await authFrom(app, p.host, 'GET /get-session', {
      from: net.outside,
      session: p.memberSession,
      headers,
    });
    expect(seen).toMatchObject(REFUSED);
  });
});

describe('the end of an OAuth flow', () => {
  it('T12F check 7: from outside 403, never stored, and the state still finishes from inside', async () => {
    const vendorHost = 'id.t12fs03.example.test';
    const def = defineFakeOAuthConnector({ key: 't12fs03_code', host: vendorHost, flow: 'code' });
    const vendor = await startFakeVendor({
      host: vendorHost,
      redirectUri: oauthRedirectUri() as string,
    });
    try {
      vendor.stubClientEnv(def);
      setEgressForTests(vendor.gate);
      const ws = await crmWorkspace();
      await overrideFeatures(ws.tenantId, {
        'connectors.core': true,
        'connectors.oauth': true,
        [FEATURE_SIGNIN_NETWORK]: true,
      });
      const { session, userId } = ws.members.admin;
      const connectionId = newId();
      await createConnection(
        ws.db,
        { userId, staffId: null, requestId: newId() },
        { id: connectionId, key: unique('o_'), name: 'Vendor', connector: def.key, settings: {} },
        { features: [def.feature, 'connectors.oauth'] },
      );
      await setNetworkPolicy(ws.tenantId, ['203.0.113.0/24']);
      const app = testApp();
      const [inside, outside] = ['203.0.113.7', '198.51.100.7'];
      const started = await callFrom(
        app,
        ws.host,
        'connections.oauth.start',
        { from: inside, session },
        { connectionId },
      );
      expect(started.status, JSON.stringify(started.data)).toBe(200);
      const q = new URL((started.data as { url: string }).url).searchParams;
      const state = q.get('state') ?? '';
      const code = vendor.issueCode(q.get('code_challenge') ?? '');
      const path = `${OAUTH_FINISH_PATH}?${new URLSearchParams({ state, code })}`;

      for (const from of [outside, null]) {
        const res = await getFrom(app, ws.host, path, { from, session });
        expect(res.status).toBe(403);
        expect(((await res.json()) as { json: { code: string } }).json.code).toBe(CODE);
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(res.headers.get('location')).toBeNull();
      }
      expect(await platformApi().oauth_state_peek(stateHash(state))).not.toBeNull();
      expect(vendor.requests.filter((r) => r.path === '/token')).toEqual([]);

      const done = await getFrom(app, ws.host, path, { from: inside, session });
      expect([done.status, done.headers.get('location')]).toEqual([
        302,
        '/settings/connections?oauth=ok',
      ]);
    } finally {
      setEgressForTests(null);
      await vendor.close();
    }
  });
});

describe('what the check costs', () => {
  it('T12F check 8: one read per 30 s, with the key and without it', async () => {
    const [on, off] = [await party(), await party(false)];
    const net = randomNetwork();
    // Both have a row: it holds without the key too.
    await setNetworkPolicy(on.tenant.tenantId, [net.range]);
    await setNetworkPolicy(off.tenant.tenantId, [net.range]);
    // The clock of the tenant state stands still, so nothing is read again in between.
    const app = testApp({ now: () => 0 });
    const me = async (p: Party) => {
      const { result, sent } = await counted(() =>
        callFrom(app, p.host, 'me.get', { from: net.inside, session: p.memberSession }),
      );
      expect(result.status).toBe(200);
      return sent;
    };
    for (const p of [on, off]) await me(p);
    const [warmOn, warmOff] = [await me(on), await me(off)];
    expect(warmOff.length).toBeGreaterThan(0);
    expect(policyReads(warmOff)).toEqual([]);
    expect(policyReads(warmOn)).toEqual([]);
    expect(warmOff).toEqual(warmOn);

    forgetNetworkPolicy(on.tenant.tenantId);
    forgetNetworkPolicy(off.tenant.tenantId);
    const [coldOn, coldOff] = [await me(on), await me(off)];
    expect(policyReads(coldOn)).toHaveLength(1);
    expect(coldOn).toHaveLength(warmOn.length + 1);
    expect(policyReads(coldOff)).toHaveLength(1);
    expect(coldOff).toHaveLength(warmOff.length + 1);

    const seen = async (p: Party) => {
      const { result, sent } = await counted(() =>
        authFrom(app, p.host, 'GET /get-session', { from: net.inside, session: p.memberSession }),
      );
      expect(result.status).toBe(200);
      return sent;
    };
    await seen(off);
    await seen(on);
    const [authOff, authOn] = [await seen(off), await seen(on)];
    expect(policyReads(authOff)).toEqual([]);
    expect(authOff).toEqual(authOn);
  });

  it('T12F check 8: a support session and a portal caller are decided without a statement', async () => {
    const tenantId = newId();
    const request = new Request('https://x.test/');
    const { result, sent } = await counted(() =>
      Promise.all([
        networkRefuses({ tenantId, request, supportStaffId: newId() }),
        networkRefuses({ tenantId, request, kind: 'portal' }),
      ]),
    );
    expect(result).toEqual([false, false]);
    expect(sent).toEqual([]);
  });
});

describe('when the list holds', () => {
  const inside = '203.0.113.7';
  const outside = '198.51.100.7';
  const LIST = ['203.0.113.0/24'];

  /** What `me.get` answers from outside and inside, read afresh. */
  async function answers(p: Party) {
    const app = testApp();
    const call = async (from: string) =>
      (await callFrom(app, p.host, 'me.get', { from, session: p.ownerSession })).code ?? 'ok';
    return [await call(outside), await call(inside)];
  }

  it('T12F check 9: the key switched off by the override keeps the list and its force', async () => {
    const p = await party();
    await setNetworkPolicy(p.tenant.tenantId, LIST);
    expect(await answers(p)).toEqual([CODE, 'ok']);
    await overrideFeatures(p.tenant.tenantId, { [FEATURE_SIGNIN_NETWORK]: false });
    expect(await answers(p)).toEqual([CODE, 'ok']);
    expect(await storedNetworkPolicy(p.tenant.tenantId)).toEqual(LIST);
    await overrideFeatures(p.tenant.tenantId, { [FEATURE_SIGNIN_NETWORK]: true });
    expect(await answers(p)).toEqual([CODE, 'ok']);
  });

  it('T12F check 10: a trial offer and an unpaid bill never switch the list off', async () => {
    const p = await party();
    const { tenantId } = p.tenant;
    await setNetworkPolicy(tenantId, LIST);
    const offerId = newId();
    const policy = unique('net-ro');
    await sql(
      `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required,
         features_off, limits, created_by)
       values ($1::uuid, 'campaign', $2, 'standard', 14, false, $3, '{}'::jsonb, $4::uuid)`,
      [offerId, unique('net'), [FEATURE_SIGNIN_NETWORK, 'builder'], newId()],
    );
    await sql(
      `insert into platform.billing_policy (key, name, readonly_features) values ($1, $1, $2)`,
      [policy, ['builder']],
    );
    const setBilling = (trial: string | null, overdueDays: number | null) =>
      sql(
        `insert into platform.tenant_billing
           (tenant_id, past_due_since, trial_ends_at, trial_offer_id, updated_at)
         values ($1::uuid, now() - make_interval(days => $2::int),
                 case when $3::uuid is null then null else now() + interval '10 days' end,
                 $3::uuid, now())
         on conflict (tenant_id) do update
           set past_due_since = excluded.past_due_since, trial_ends_at = excluded.trial_ends_at,
               trial_offer_id = excluded.trial_offer_id, updated_at = now()`,
        [tenantId, overdueDays, trial],
      );
    try {
      await setBilling(offerId, null);
      const trial = await runtimeReader().get(tenantId);
      expect(trial?.billing.state).toBe('trialing');
      expect(trial?.features).not.toContain('builder');
      expect(trial?.features).toContain(FEATURE_SIGNIN_NETWORK);
      expect(await answers(p)).toEqual([CODE, 'ok']);

      await setBilling(null, 15);
      await sql(
        'update platform.tenant_overrides set billing_policy = $2 where tenant_id = $1::uuid',
        [tenantId, policy],
      );
      const unpaid = await runtimeReader().get(tenantId);
      expect(unpaid?.billing.state).toBe('restricted');
      expect(unpaid?.features).toContain('builder');
      expect(unpaid?.features).not.toContain('records.csv');
      expect(unpaid?.features).toContain(FEATURE_SIGNIN_NETWORK);
      expect(await answers(p)).toEqual([CODE, 'ok']);
    } finally {
      await setBilling(null, null);
      await sql(
        'update platform.tenant_overrides set billing_policy = null where tenant_id = $1::uuid',
        [tenantId],
      );
      await sql('delete from platform.billing_policy where key = $1', [policy]);
      await sql('delete from platform.trial_offers where id = $1::uuid', [offerId]);
    }
  });

  it('T12F check 10: the billing rules keep the key, and never add it', () => {
    const trial = { state: 'trialing' as const, trialFeaturesOff: ['a'], trialLimits: null };
    const off = { ...trial, trialFeaturesOff: ['a', FEATURE_SIGNIN_NETWORK] };
    const features = ['a', 'b', FEATURE_SIGNIN_NETWORK];
    expect(applyTrial({ features, limits: {} }, off).features).toEqual([
      'b',
      FEATURE_SIGNIN_NETWORK,
    ]);
    expect(applyTrial({ features: ['a', 'b'], limits: {} }, off).features).toEqual(['b']);
    const unpaid = { stage: 'restricted' as const, readonlyFeatures: ['b'] };
    expect(applyReadOnly(features, unpaid, [])).toEqual(['b', FEATURE_SIGNIN_NETWORK]);
    expect(applyReadOnly(['a', 'b'], unpaid, [])).toEqual(['b']);
  });
});

describe('the reader of the policy', () => {
  /** A reader with a clock and a database that answers what the case says. */
  function reader(answer: () => Promise<readonly string[] | null>) {
    const clock = { now: 1_000 };
    const read = vi.fn((_tenantId: string) => answer());
    return { clock, read, reader: networkPolicyReader({ now: () => clock.now, read }) };
  }

  it('T12F check 11: keeps an answer 30 s, "no row" too, per tenant', async () => {
    expect(NETWORK_POLICY_TTL_MS).toBe(30_000);
    for (const value of [['10.0.0.0/8'], [], null]) {
      const r = reader(async () => value);
      for (const at of [1_000, 1_001, 30_999]) {
        r.clock.now = at;
        expect(await r.reader.get('a')).toEqual(value);
      }
      expect(r.read).toHaveBeenCalledTimes(1);
      r.clock.now = 31_000;
      expect(await r.reader.get('a')).toEqual(value);
      expect(r.read).toHaveBeenCalledTimes(2);
      await r.reader.get('b');
      expect(r.read.mock.calls).toEqual([['a'], ['a'], ['b']]);
    }
  });

  it('T12F check 11: forget reads again, and a read begun before it is not kept', async () => {
    let stored: string[] | null = ['10.0.0.0/8'];
    const r = reader(async () => stored);
    expect(await r.reader.get('a')).toEqual(['10.0.0.0/8']);
    stored = null;
    expect(await r.reader.get('a')).toEqual(['10.0.0.0/8']);
    r.reader.forget('a');
    expect(await r.reader.get('a')).toBeNull();

    const waiting: ((value: string[] | null) => void)[] = [];
    const slow = reader(() => new Promise((resolve) => waiting.push(resolve)));
    const early = slow.reader.get('a');
    slow.reader.forget('a');
    const late = slow.reader.get('a');
    waiting[1]?.(['192.0.2.0/24']);
    expect(await late).toEqual(['192.0.2.0/24']);
    waiting[0]?.(['10.0.0.0/8']);
    await early;
    // The read from before `forget`, though it ended last, did not replace the newer one.
    expect(await slow.reader.get('a')).toEqual(['192.0.2.0/24']);
    expect(slow.read).toHaveBeenCalledTimes(2);
  });

  it('T12F check 11: a failed read throws, is not kept and never brings an old entry back', async () => {
    let fails = false;
    const r = reader(async () => {
      if (fails) throw new Error('the database is away');
      return null;
    });
    expect(await r.reader.get('a')).toBeNull();
    fails = true;
    r.clock.now += NETWORK_POLICY_TTL_MS;
    await expect(r.reader.get('a')).rejects.toThrow('the database is away');
    await expect(r.reader.get('a')).rejects.toThrow('the database is away');
    fails = false;
    expect(await r.reader.get('a')).toBeNull();
    expect(r.read).toHaveBeenCalledTimes(4);
  });

  it('T12F check 11: through the app a failing read is an error, never open', async () => {
    const p = await party();
    const net = randomNetwork();
    await setNetworkPolicy(p.tenant.tenantId, [net.range]);
    const reports: unknown[] = [];
    const app = testApp({ reportError: (error) => void reports.push(error) });
    const session = p.memberSession;
    const statuses = async (from: string) => [
      (await callFrom(app, p.host, 'me.get', { from, session })).status,
      (await authFrom(app, p.host, 'GET /get-session', { from, session })).status,
      (await signInFrom(app, p.host, p.member, '000000', { from })).status,
    ];
    probe.fail = () => new Error('the database is away');
    for (const from of [net.outside, net.inside]) {
      expect(await statuses(from)).toEqual([500, 500, 500]);
    }
    expect(reports).toHaveLength(6);
    // The cap on the tenant's database work is an answer, not a failure.
    probe.fail = () => new TenantBusyError(1);
    expect(await statuses(net.outside)).toEqual([429, 429, 429]);
    expect(reports).toHaveLength(6);
    probe.fail = null;
    expect(await statuses(net.outside)).toEqual([403, 403, 403]);
    expect((await statuses(net.inside)).slice(0, 2)).toEqual([200, 200]);
  });
});
