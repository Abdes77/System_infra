// Finding T05S14a F1 (step T05S14b): a stricter effective policy that comes from a switch, not from
// `signin.policySet`, ends the sessions it no longer accepts at their next request (tenancy §6.5,
// design 2.4). The request path treats a session as absent (401) when none of its first factors
// survives the method cut of `effectivePolicy` (`survivesMethodCut`):
//
// - on the platform address: `email-code` plus the first factors `SIGNIN_METHODS` switches on;
// - on a workspace host: `email-code`, plus those only while the tenant holds `signin.methods`.
//
// The rows are not deleted: switched on again, such a session works again within its own limits.
// An emailed-code session and a support session are never cut. The passkey routes refuse such a
// session too, so it cannot gain a first factor that survives the switch. The check reads only
// the environment and the features the request path already read: it sends no statement.
import { createHash, randomBytes } from 'node:crypto';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startIdpMock } from '../../../../tools/idp-mock/server.mjs';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import {
  type AuthDeps,
  authRouter,
  type ClientAuth,
  createAuth,
  findOrCreateUser,
  getSession,
  signinSwitchedOff,
} from '../../src/auth/index.ts';
import { survivesMethodCut } from '../../src/auth/signin-policy.ts';
import { type SeededTenant, seedTenant, testApp } from '../../src/testing.ts';
import { removeSupportStaff, supportStaffMember } from '../support/staff-member.ts';
import { features } from './passkey-support.ts';
import { appHost, type IdpMock, Jar, socialSetup } from './social-support.ts';
import { codeBox, cookieOf, post, sql, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

afterAll(removeSupportStaff);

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

const PASSWORD = 'correct horse battery staple';
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

let mock: IdpMock;

beforeAll(async () => {
  mock = await startIdpMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/control/reset`, { method: 'POST' });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

type Router = ReturnType<typeof authRouter>;
type Box = ReturnType<typeof codeBox>;

/** Signs in on `host` with the emailed code; the session cookie. */
async function signInByCode(router: Router, box: Box, host: string, email: string) {
  const sent = await router.fetch(
    post(host, '/email-otp/send-verification-otp', { email, type: 'sign-in' }),
  );
  expect(sent.status).toBe(200);
  const otp = box.codes.get(email);
  const res = await router.fetch(post(host, '/sign-in/email-otp', { email, otp }));
  expect(res.status, await res.clone().text()).toBe(200);
  return cookieOf(res);
}

/** Sets a password with the emailed code and signs in with it on `host`; the session cookie. */
async function signInByPassword(
  s: { router: Router; box: Box; auth: ClientAuth },
  host: string,
  email: string,
) {
  const { router, box } = s;
  await findOrCreateUser(email, s.auth);
  const asked = await router.fetch(post(host, '/email-otp/request-password-reset', { email }));
  await afterAnswerDone();
  expect(asked.status).toBe(200);
  const otp = box.codes.get(email);
  const set = await router.fetch(
    post(host, '/email-otp/reset-password', { email, otp, password: PASSWORD }),
  );
  expect(set.status, await set.clone().text()).toBe(200);
  const res = await router.fetch(post(host, '/sign-in/email', { email, password: PASSWORD }));
  expect(res.status, await res.clone().text()).toBe(200);
  return cookieOf(res);
}

/** A `support` hand-off as `support.start` writes it (admin role), valid 60 s; its token. */
async function supportTicket(userId: string, tenantId: string): Promise<string> {
  const token = randomBytes(32).toString('hex');
  const staffId = await supportStaffMember();
  await withConn('admin', 'platform', (c) =>
    c.query(
      `insert into platform.handoffs
         (id, token_hash, kind, user_id, tenant_id, staff_id, staff_name, expires_at)
       values ($1, $2, 'support', $3, $4, $5, 'Test staff', now() + interval '60 seconds')`,
      [newId(), sha256(token), userId, tenantId, staffId],
    ),
  );
  return token;
}

/** A client instance with `password` and `passkey` built; codes kept; tenant features given. */
function instance(deps: AuthDeps = {}) {
  const box = codeBox();
  const auth = createAuth({
    builtMethods: ['password', 'passkey'],
    sendCode: box.sendCode,
    sendNotice: async () => {},
    ...deps,
  });
  return { auth, router: authRouter(auth), box, app: testApp({ auth }) };
}

describe('the method cut (pure)', () => {
  it('a session survives while one of its first factors is accepted at all on its host', () => {
    // The platform address: the emailed code and the deployed first factors.
    expect(survivesMethodCut(['google'], null, ['google', 'totp'])).toBe(true);
    expect(survivesMethodCut(['google'], null, ['microsoft', 'totp'])).toBe(false);
    expect(survivesMethodCut(['email-code'], null, [])).toBe(true);
    expect(survivesMethodCut(['password', 'totp'], null, ['totp'])).toBe(false);
    expect(survivesMethodCut(['email-code', 'google'], null, [])).toBe(true);
    // A workspace: the deployed first factors only with `signin.methods`.
    expect(survivesMethodCut(['password'], ['signin.methods'], ['password'])).toBe(true);
    expect(survivesMethodCut(['password'], ['signin.policy'], ['password'])).toBe(false);
    expect(survivesMethodCut(['password'], [], ['password'])).toBe(false);
    expect(survivesMethodCut(['email-code', 'totp'], [], ['password'])).toBe(true);
    expect(survivesMethodCut(['passkey'], ['signin.methods'], ['password'])).toBe(false);
  });
});

describe('a method switched off for the deployment, on the platform address', () => {
  it('a Google session answers 401 once google leaves SIGNIN_METHODS, and works again when it is back', async () => {
    const box = codeBox();
    const s = socialSetup(mock, 'google,microsoft,totp', { sendCode: box.sendCode });
    const app = testApp({ auth: s.auth });
    const jar = new Jar();
    const { location } = await s.signIn(jar, 'google', {
      sub: unique('g-sub'),
      email: `${unique('so-google')}@example.test`,
      emailVerified: true,
    });
    expect(location).toBe('/home');
    expect((await s.sessionOf(jar))?.methods).toEqual(['google']);
    const google = app.as({ cookie: jar.header() }, appHost());
    // Control: an emailed-code session on the same address.
    const code = app.as(
      { cookie: await signInByCode(s.router, box, appHost(), `${unique('so-code')}@example.test`) },
      appHost(),
    );

    expect((await google.call('tenants.mine')).status).toBe(200);
    vi.stubEnv('SIGNIN_METHODS', 'microsoft,totp');
    expect((await google.call('tenants.mine')).status).toBe(401);
    expect((await google.call('signin.devices')).status).toBe(401);
    expect((await code.call('tenants.mine')).status).toBe(200);
    vi.stubEnv('SIGNIN_METHODS', '');
    expect((await google.call('tenants.mine')).status).toBe(401);
    expect((await code.call('tenants.mine')).status).toBe(200);
    // The row was not deleted: switched on again, the session works again.
    vi.stubEnv('SIGNIN_METHODS', 'google,microsoft,totp');
    expect((await google.call('tenants.mine')).status).toBe(200);
  });

  it('a password session cannot register a passkey once password is switched off', async () => {
    vi.stubEnv('SIGNIN_METHODS', 'password,passkey');
    const s = instance();
    const password = await signInByPassword(s, appHost(), `${unique('so-pk')}@example.test`);
    const code = await signInByCode(s.router, s.box, appHost(), `${unique('so-pkc')}@example.test`);
    const options = (cookie: string) =>
      s.router.fetch(
        new Request(`https://${appHost()}/api/auth/passkey/generate-register-options`, {
          headers: { origin: `https://${appHost()}`, cookie },
        }),
      );
    expect((await options(password)).status).toBe(200);
    vi.stubEnv('SIGNIN_METHODS', 'passkey');
    const refused = await options(password);
    expect(refused.status).toBe(401);
    expect(((await refused.json()) as { code?: string }).code).toBe('method_switched_off');
    // Control: the emailed code is never switched off.
    expect((await options(code)).status).toBe(200);
  });
});

describe('a method switched off on a workspace host', () => {
  let ws: SeededTenant;
  const owner = `${unique('so-owner')}@example.test`;
  const member = `${unique('so-member')}@example.test`;
  let tenantFeatures: string[] = ['signin.methods'];

  beforeAll(async () => {
    ws = await seedTenant({ subdomain: unique('so'), plan: 'standard', users: [owner, member] });
  });

  it('a password session answers 401 on me.get once password leaves SIGNIN_METHODS, and once the tenant loses signin.methods', async () => {
    vi.stubEnv('SIGNIN_METHODS', 'password,passkey');
    tenantFeatures = ['signin.methods'];
    const s = instance({
      tenantFeatures: async (id) => (id === ws.tenantId ? tenantFeatures : []),
    });
    const password = s.app.as({ cookie: await signInByPassword(s, ws.host, owner) }, ws.host);
    const code = s.app.as(
      { cookie: await signInByCode(s.router, s.box, ws.host, member) },
      ws.host,
    );
    const redeemed = await s.app
      .as(null, ws.host)
      .get(
        `/api/handoff/redeem?token=${await supportTicket(ws.users[member] as string, ws.tenantId)}`,
      );
    expect(redeemed.status).toBe(302);
    const support = s.app.as({ cookie: cookieOf(redeemed) }, ws.host);
    const statuses = async () => [
      (await password.call('me.get')).status,
      (await code.call('me.get')).status,
      (await support.call('me.get')).status,
    ];

    expect(await statuses()).toEqual([200, 200, 200]);
    vi.stubEnv('SIGNIN_METHODS', 'passkey');
    expect(await statuses()).toEqual([401, 200, 200]);
    vi.stubEnv('SIGNIN_METHODS', '');
    expect(await statuses()).toEqual([401, 200, 200]);
    vi.stubEnv('SIGNIN_METHODS', 'password,passkey');
    expect(await statuses()).toEqual([200, 200, 200]);
    // A plan change or an override takes `signin.methods` away.
    tenantFeatures = ['signin.policy'];
    expect(await statuses()).toEqual([401, 200, 200]);
    tenantFeatures = [];
    expect(await statuses()).toEqual([401, 200, 200]);
    tenantFeatures = ['signin.methods'];
    expect(await statuses()).toEqual([200, 200, 200]);
  });

  it('in the release the request path passes the features it read: a tenant that loses signin.methods ends a password session', async () => {
    vi.stubEnv('SIGNIN_METHODS', 'password,passkey');
    const email = `${unique('so-rt')}@example.test`;
    const tenant = await seedTenant({
      subdomain: unique('sort'),
      plan: 'standard',
      users: [email],
    });
    await features(tenant.tenantId, ['signin.methods']);
    // The instance of the release: no `tenantFeatures` of its own, so the cut uses the features
    // `rpc.ts` read from `tenant_runtime` (each `testApp` starts with an empty runtime cache).
    const s = instance();
    const cookie = await signInByPassword(s, tenant.host, email);
    const meGet = async () =>
      (await testApp({ auth: s.auth }).as({ cookie }, tenant.host).call('me.get')).status;
    expect(await meGet()).toBe(200);
    await sql(
      `update platform.tenant_overrides set features = features - 'signin.methods'
        where tenant_id = $1::uuid`,
      [tenant.tenantId],
    );
    expect(await meGet()).toBe(401);
    await features(tenant.tenantId, ['signin.methods']);
    expect(await meGet()).toBe(200);
  });

  it('the check sends no statement: it reads the environment and the features already read', async () => {
    vi.stubEnv('SIGNIN_METHODS', 'password');
    // The instance of the release: no `tenantFeatures` of its own, the request path's are used.
    const s = instance();
    const cookie = await signInByCode(s.router, s.box, ws.host, member);
    const session = await getSession(
      new Request(`https://${ws.host}/`, { headers: { cookie } }),
      s.auth,
    );
    expect(session?.methods).toEqual(['email-code']);
    if (!session) return;
    const onWorkspace = await counted(() => signinSwitchedOff(session, [], s.auth));
    expect(onWorkspace).toEqual({ result: false, sent: [] });
    const cut = await counted(() =>
      signinSwitchedOff({ ...session, methods: ['password'] }, [], s.auth),
    );
    expect(cut).toEqual({ result: true, sent: [] });
    const kept = await counted(() =>
      signinSwitchedOff({ ...session, methods: ['password'] }, ['signin.methods'], s.auth),
    );
    expect(kept).toEqual({ result: false, sent: [] });
    const platform = await counted(() =>
      signinSwitchedOff({ ...session, tenantId: null, methods: ['google'] }, null, s.auth),
    );
    expect(platform).toEqual({ result: true, sent: [] });
    // And the ordinary request answers as before.
    expect((await s.app.as({ cookie }, ws.host).call('me.get')).status).toBe(200);
  });
});
