// No new session from outside the network allow-list (Q12.69, Q12.71; docs/contracts/tenancy.md
// §6.2; step T12FS04). The session hook refuses on its own, asked here through `authRouter(auth)`
// without the check that stands before the library (T12FS03): the emailed code, the password, the
// second step of a sign-in and the session an enrolment would put in the old one's place. The
// redemption of a `self` hand-off refuses too; a support hand-off works from anywhere. A tenant
// without the key pays no statement: the database is wrapped with a counter, as in check.test.ts.
import { base32 } from '@better-auth/utils/base32';
import { type Change, getTenantDb, platformApi, type TenantDb, type TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import { authRouter, createAuth, findOrCreateUser } from '../../src/auth/index.ts';
import { sessionCreateHooks } from '../../src/auth/signin-hooks.ts';
import { FEATURE_SIGNIN_NETWORK } from '../../src/network-policy.ts';
import { type SeededTenant, seedTenant, testApp } from '../../src/testing.ts';
import { Jar, totpCodes } from '../auth/second-factor-support.ts';
import { codeBox, cookieOf, sql, unique } from '../auth/support.ts';
import { APP_HOST } from '../request-path/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { handoffTicket, handoffUsed } from '../workspace/support.ts';
import {
  askForCode,
  authFrom,
  callFrom,
  getFrom,
  type NetworkAnswer,
  randomNetwork,
  setNetworkPolicy,
  signInFrom,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

afterAll(removeSupportStaff);

/** What the counter saw while `on`. */
const probe = vi.hoisted(() => ({ on: false, log: [] as string[] }));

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
      real.commitChange(realOf.get(db) ?? db, change),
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

const CODE = 'NETWORK_NOT_ALLOWED';
const MESSAGE = 'Not allowed from this network';
const PASSWORD = 'correct horse battery staple';

const mail = (prefix: string) => `${unique(prefix)}@example.test`;

afterEach(() => {
  vi.unstubAllEnvs();
});

interface Party {
  tenant: SeededTenant;
  tenantId: string;
  host: string;
  member: string;
  memberId: string;
}

/** A tenant with an owner and a member; `on`: it holds `signin.network`. No policy row yet. */
async function party(on = true): Promise<Party> {
  const member = mail('ses-member');
  const tenant = await seedTenant({
    subdomain: unique('ses'),
    plan: 'standard',
    users: [mail('ses-owner'), member],
  });
  if (on) await grantTenantFeature(tenant.tenantId, FEATURE_SIGNIN_NETWORK);
  const memberId = tenant.users[member] as string;
  return { tenant, tenantId: tenant.tenantId, host: tenant.host, member, memberId };
}

/**
 * A client instance with these methods built and switched on; `router`: the library's routes with
 * nothing before them, so only the hook can refuse; `app`: the whole client API on it.
 */
function instance(methods: string[] = []) {
  vi.stubEnv('SIGNIN_METHODS', methods.join(','));
  const box = codeBox();
  const auth = createAuth({
    builtMethods: methods,
    sendCode: box.sendCode,
    sendNotice: async () => {},
  });
  const app = testApp({ auth });
  const router = authRouter(auth);
  /** The code sent to an address for this host. */
  const codeFor = async (host: string, email: string) => {
    await askForCode(router, host, email);
    return box.codes.get(email) ?? '';
  };
  return { auth, box, app, router, codeFor };
}

/** Every session row of a person, whole, oldest first. */
const sessionsOf = (userId: string) =>
  sql('select * from auth.session where user_id = $1::uuid order by created_at, id', [userId]);

const redeemPath = (token: string) => `/api/handoff/redeem?token=${token}`;

/** The refusal of the session hook: the code in the library's body, no session cookie. */
function expectRefused(res: NetworkAnswer, label = '') {
  expect(res, label).toMatchObject({ status: 403, data: { code: CODE, message: MESSAGE } });
  expect(cookieOf(res.response), label).not.toContain('session_token=');
}

describe('the session hook alone', () => {
  it('T12F session 1: the emailed code opens a session from inside only', async () => {
    const p = await party();
    const s = instance();
    const net = randomNetwork();
    await setNetworkPolicy(p.tenantId, [net.range]);
    for (const from of [net.outside, null]) {
      const otp = await s.codeFor(p.host, p.member);
      expectRefused(await signInFrom(s.router, p.host, p.member, otp, { from }), String(from));
      expect(await sessionsOf(p.memberId)).toEqual([]);
    }
    const otp = await s.codeFor(p.host, p.member);
    const inside = await signInFrom(s.router, p.host, p.member, otp, { from: net.inside });
    expect(inside.status).toBe(200);
    expect(await sessionsOf(p.memberId)).toMatchObject([{ tenant_id: p.tenantId }]);
    const session = { cookie: cookieOf(inside.response) };
    expect((await callFrom(s.app, p.host, 'me.get', { from: net.inside, session })).status).toBe(
      200,
    );
  });

  it('T12F session 1: the password opens a session from inside only', async () => {
    const p = await party();
    await grantTenantFeature(p.tenantId, 'signin.methods');
    const s = instance(['password']);
    await findOrCreateUser(p.member, s.auth);
    const none = { from: null };
    const email = p.member;
    await authFrom(s.router, p.host, 'POST /email-otp/request-password-reset', none, { email });
    await afterAnswerDone();
    const set = await authFrom(s.router, p.host, 'POST /email-otp/reset-password', none, {
      email,
      otp: s.box.codes.get(email),
      password: PASSWORD,
    });
    expect(set.status).toBe(200);
    const net = randomNetwork();
    await setNetworkPolicy(p.tenantId, [net.range]);
    const signIn = (from: string | null) =>
      authFrom(s.router, p.host, 'POST /sign-in/email', { from }, { email, password: PASSWORD });
    for (const from of [net.outside, null]) {
      expectRefused(await signIn(from), String(from));
      expect(await sessionsOf(p.memberId)).toEqual([]);
    }
    expect((await signIn(net.inside)).status).toBe(200);
    expect(await sessionsOf(p.memberId)).toHaveLength(1);
  });

  it('T12F session 1: the address comes from the request, else the headers, else there is none', async () => {
    const p = await party();
    const net = randomNetwork();
    await setNetworkPolicy(p.tenantId, [net.range]);
    // Without the key: the list holds all the same (J-3).
    const features = vi.fn(async () => []);
    const hooks = sessionCreateHooks(
      { tenantFeatures: features },
      async () => ({ findUserById: async () => null, deleteSession: async () => {} }),
      async () => p.tenantId,
    );
    const create = (ctx: unknown) =>
      hooks.before({ userId: p.memberId, tenantId: p.tenantId, token: newId() }, ctx);
    const headers = (from: string) => new Headers({ host: p.host, 'x-forwarded-for': from });
    const request = (from: string) => new Request(`https://${p.host}/`, { headers: headers(from) });
    const path = '/sign-in/email-otp';
    const refused = { body: { code: CODE } };
    // The request wins over the headers, whatever these say.
    const mixed = { path, request: request(net.outside), headers: headers(net.inside) };
    await expect(create(mixed)).rejects.toMatchObject(refused);
    await expect(create({ path, headers: headers(net.outside) })).rejects.toMatchObject(refused);
    await expect(create({ path })).rejects.toMatchObject(refused);
    features.mockClear();
    const made = { data: { tenantId: p.tenantId, methods: ['email-code'] } };
    expect(await create({ path, request: request(net.inside) })).toMatchObject(made);
    // The features are read once, for the policy.
    expect(features).toHaveBeenCalledTimes(1);
    expect(await create({ path, headers: headers(net.inside) })).toMatchObject(made);
    // A server call has no route and no address: whoever makes it checks (the hand-off).
    expect(await create(undefined)).toMatchObject({ data: { tenantId: p.tenantId } });
  });

  /** One browser on the tenant's host that says, per request, where it is. */
  function browser(s: ReturnType<typeof instance>, p: Party) {
    const jar = new Jar();
    const send = async (from: string | null, route: string, body: unknown = {}) => {
      const session = { cookie: jar.header() };
      const res = await authFrom(s.router, p.host, route, { from, session }, body);
      jar.take(res.response);
      return res;
    };
    const firstStep = async (from: string | null) =>
      send(from, 'POST /sign-in/email-otp', {
        email: p.member,
        otp: await s.codeFor(p.host, p.member),
      });
    /** Starts an enrolment; its secret and backup codes. */
    const enable = async () => {
      const enabled = await send(null, 'POST /two-factor/enable');
      expect(enabled.status).toBe(200);
      const { totpURI, backupCodes } = enabled.data as { totpURI: string; backupCodes: string[] };
      const secret = new URL(totpURI).searchParams.get('secret') as string;
      return { secret: base32.decode(secret) as Uint8Array, backupCodes };
    };
    const verify = async (from: string | null, secret: Uint8Array) =>
      send(from, 'POST /two-factor/verify-totp', { code: (await totpCodes(secret)).right });
    return { jar, send, firstStep, enable, verify };
  }

  it('T12F session 2: a challenge begun inside gives no session when its second step comes from outside', async () => {
    const p = await party();
    const s = instance(['password', 'totp']);
    const enrolling = browser(s, p);
    expect((await enrolling.firstStep(null)).status).toBe(200);
    const { secret, backupCodes } = await enrolling.enable();
    expect((await enrolling.verify(null, secret)).status).toBe(200);
    await sql('delete from auth.session where user_id = $1::uuid', [p.memberId]);
    const net = randomNetwork();
    await setNetworkPolicy(p.tenantId, [net.range]);

    const backup = async (from: string, b: ReturnType<typeof browser>, code?: string) =>
      b.send(from, 'POST /two-factor/verify-backup-code', { code });
    const steps = [
      (from: string, b: ReturnType<typeof browser>) => b.verify(from, secret),
      (from: string, b: ReturnType<typeof browser>) => backup(from, b, backupCodes.pop()),
    ];
    for (const second of steps) {
      const moved = browser(s, p);
      const first = await moved.firstStep(net.inside);
      expect(first.data).toMatchObject({ twoFactorRedirect: true });
      expectRefused(await second(net.outside, moved));
      expect(await sessionsOf(p.memberId)).toEqual([]);

      const stayed = browser(s, p);
      expect((await stayed.firstStep(net.inside)).data).toMatchObject({ twoFactorRedirect: true });
      expect((await second(net.inside, stayed)).status).toBe(200);
      expect(await sessionsOf(p.memberId)).toHaveLength(1);
      await sql('delete from auth.session where user_id = $1::uuid', [p.memberId]);
    }
  });

  it('T12F session 3: an enrolment from outside replaces nothing, and the old session goes on inside', async () => {
    const p = await party();
    const s = instance(['password', 'totp']);
    const b = browser(s, p);
    expect((await b.firstStep(null)).status).toBe(200);
    const { secret } = await b.enable();
    const net = randomNetwork();
    await setNetworkPolicy(p.tenantId, [net.range]);
    const before = await sessionsOf(p.memberId);
    expect(before).toHaveLength(1);
    const cookie = b.jar.header();

    expectRefused(await b.verify(net.outside, secret));
    expect(await sessionsOf(p.memberId)).toEqual(before);
    expect(b.jar.header()).toBe(cookie);
    // Nor is the person left with an authenticator that was never confirmed, which would make
    // the old session count as absent.
    const me = () => callFrom(s.app, p.host, 'me.get', { from: net.inside, session: { cookie } });
    expect((await me()).status).toBe(200);

    expect((await b.verify(net.inside, secret)).status).toBe(200);
    const after = await sessionsOf(p.memberId);
    expect(after).toMatchObject([{ methods: ['email-code', 'totp'], tenant_id: p.tenantId }]);
    expect(after[0]?.id).not.toBe(before[0]?.id);
  });
});

describe('signing in through the app', () => {
  it('T12F session 4: from outside no session, from inside one that works', async () => {
    const p = await party();
    const s = instance();
    const net = randomNetwork();
    await setNetworkPolicy(p.tenantId, [net.range]);
    const otp = await s.codeFor(p.host, p.member);
    expectRefused(await signInFrom(s.app, p.host, p.member, otp, { from: net.outside }));
    expect(await sessionsOf(p.memberId)).toEqual([]);
    const inside = await signInFrom(s.app, p.host, p.member, otp, { from: net.inside });
    expect(inside.status).toBe(200);
    const session = { cookie: cookieOf(inside.response) };
    expect((await callFrom(s.app, p.host, 'me.get', { from: net.inside, session })).status).toBe(
      200,
    );
  });

  it('T12F session 10: the platform address has no list', async () => {
    const p = await party();
    const s = instance();
    const net = randomNetwork();
    await setNetworkPolicy(p.tenantId, [net.range]);
    for (const [app, from] of [
      [s.router, net.outside],
      [s.app, net.outside],
      [s.app, net.inside],
    ] as const) {
      const otp = await s.codeFor(APP_HOST, p.member);
      const res = await signInFrom(app, APP_HOST, p.member, otp, { from });
      expect(res.status).toBe(200);
      const session = { cookie: cookieOf(res.response) };
      const mine = await callFrom(s.app, APP_HOST, 'tenants.mine', { from: net.outside, session });
      expect(mine.status).toBe(200);
    }
    const rows = await sessionsOf(p.memberId);
    expect(rows.map((r) => r.tenant_id)).toEqual([null, null, null]);
  });
});

describe('redeeming a hand-off', () => {
  const codeOf = async (res: Response) =>
    ((await res.json()) as { json?: { code?: string } }).json?.code;

  it('T12F session 5: a self hand-off from outside: 403, no cookie, no session, the token spent', async () => {
    const p = await party();
    const app = testApp();
    const net = randomNetwork();
    await setNetworkPolicy(p.tenantId, [net.range]);
    // Before membership: a person who is no member gets the same answer, and learns nothing.
    const stranger = await findOrCreateUser(mail('ses-stranger'));
    for (const [userId, from] of [
      [p.memberId, net.outside],
      [p.memberId, null],
      [stranger, net.outside],
    ] as const) {
      const token = await handoffTicket('self', userId, p.tenantId);
      const res = await getFrom(app, p.host, redeemPath(token), { from });
      expect([res.status, await codeOf(res)]).toEqual([403, CODE]);
      expect(res.headers.getSetCookie()).toEqual([]);
      expect(res.headers.get('location')).toBeNull();
      expect(await sessionsOf(userId)).toEqual([]);
      expect(await handoffUsed(token)).toBe(true);
      const again = await getFrom(app, p.host, redeemPath(token), { from: net.inside });
      expect([again.status, cookieOf(again)]).toEqual([404, '']);
    }
    const token = await handoffTicket('self', stranger, p.tenantId);
    const inside = await getFrom(app, p.host, redeemPath(token), { from: net.inside });
    expect([inside.status, await codeOf(inside)]).toEqual([403, 'FORBIDDEN']);
  });

  it('T12F session 6: a self hand-off from inside opens a session that works there', async () => {
    const p = await party();
    const app = testApp();
    const net = randomNetwork();
    await setNetworkPolicy(p.tenantId, [net.range]);
    const carried = await platformApi('client').signin_handoff_create(p.memberId, p.tenantId, {
      methods: ['email-code'],
      authenticatedAt: new Date(),
      remember: false,
    });
    for (const token of [carried.token, await handoffTicket('self', p.memberId, p.tenantId)]) {
      const res = await getFrom(app, p.host, `${redeemPath(token)}&next=/home`, {
        from: net.inside,
      });
      expect([res.status, res.headers.get('location')]).toEqual([302, '/home']);
      const session = { cookie: cookieOf(res) };
      const me = (from: string) => callFrom(app, p.host, 'me.get', { from, session });
      expect(await me(net.inside)).toMatchObject({
        status: 200,
        data: { user: { id: p.memberId } },
      });
      expect(await me(net.outside)).toMatchObject({ status: 403, code: CODE });
    }
    expect(await sessionsOf(p.memberId)).toHaveLength(2);
  });

  it("T12F session 7: another tenant's hand-off from outside is still 404", async () => {
    const [p, other] = [await party(), await party()];
    const app = testApp();
    const net = randomNetwork();
    await setNetworkPolicy(p.tenantId, [net.range]);
    for (const kind of ['self', 'support'] as const) {
      const token = await handoffTicket(kind, other.memberId, other.tenantId);
      const res = await getFrom(app, p.host, redeemPath(token), { from: net.outside });
      expect([res.status, await codeOf(res), cookieOf(res)], kind).toEqual([404, 'NOT_FOUND', '']);
      expect(await handoffUsed(token), kind).toBe(true);
    }
    expect(await sessionsOf(other.memberId)).toEqual([]);
  });

  it('T12F session 8: a support hand-off from outside opens a session, on record, that works from outside', async () => {
    const p = await party();
    const app = testApp();
    const net = randomNetwork();
    await setNetworkPolicy(p.tenantId, [net.range]);
    const token = await handoffTicket('support', p.memberId, p.tenantId);
    const res = await getFrom(app, p.host, redeemPath(token), { from: net.outside });
    expect([res.status, res.headers.get('location')]).toEqual([302, '/']);
    const rows = await getTenantDb(p.tenantId).read((tx) =>
      tx.query('select staff_name, user_id::text as user_id from tenant.staff_access'),
    );
    expect(rows).toEqual([{ staff_name: 'Test staff', user_id: p.memberId }]);
    const session = { cookie: cookieOf(res) };
    for (const from of [net.outside, null, net.inside]) {
      const me = await callFrom(app, p.host, 'me.get', { from, session });
      expect(me.status, String(from)).toBe(200);
      expect(me.data).toMatchObject({
        user: { id: p.memberId },
        support: { staffId: expect.any(String) },
      });
    }
  });
});

describe('what it costs', () => {
  it('T12F session 9: a tenant without the key pays as one with it', async () => {
    const off = await party(false);
    const net = randomNetwork();
    // A list that was kept holds without the key (J-3); this one lets the address in.
    await setNetworkPolicy(off.tenantId, ['0.0.0.0/0']);
    const s = instance();
    // The clock of the tenant state stands still, so nothing is read again in between.
    const app = testApp({ auth: s.auth, now: () => 0 });
    const signIn = async (p: Party) => {
      const otp = await s.codeFor(p.host, p.member);
      const { result, sent } = await counted(() =>
        signInFrom(app, p.host, p.member, otp, { from: net.outside }),
      );
      expect(result.status).toBe(200);
      return sent;
    };
    const redeem = async (p: Party) => {
      const token = await handoffTicket('self', p.memberId, p.tenantId);
      const { result, sent } = await counted(() =>
        getFrom(app, p.host, redeemPath(token), { from: net.outside }),
      );
      expect(result.status).toBe(302);
      return sent;
    };
    // Warm: the tenant's host and state are cached.
    await signIn(off);
    const [signedIn, redeemed] = [await signIn(off), await redeem(off)];
    const runtimes = (sent: string[]) => sent.filter((t) => t === 'platform_api.tenant_runtime');
    // None for the check: a sign-in reads them for the policy, in the router (TS6DS10c: before the
    // code is spent) and in the hook before and after the insert; a hand-off once in its route and
    // in the same hook.
    expect(runtimes(signedIn)).toHaveLength(3);
    expect(runtimes(redeemed)).toHaveLength(3);
    for (const text of [...signedIn, ...redeemed]) expect(text).not.toContain('network_policy');

    // With the key the list is read once and then kept: warm, the statements are the same.
    const on = await party();
    await setNetworkPolicy(on.tenantId, ['0.0.0.0/0']);
    await signIn(on);
    expect(await signIn(on)).toEqual(signedIn);
    expect(await redeem(on)).toEqual(redeemed);
  });
});
