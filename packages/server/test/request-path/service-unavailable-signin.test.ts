// `SERVICE_UNAVAILABLE` on the sign-in routes of part 5 (docs/design/part-31.md 2.10; TS7A, merge of
// main): password, authenticator, passkey, Google and Microsoft. While the database refuses the
// sign-in library's connections, each allowed route answers 503 with `Retry-After`, never the
// library's own 500, a wrong-password 401 or a redirect to the sign-in page with an error, and the
// same request works once the database is back. A call that has written something keeps the
// library's answer. The connection is ended by the relay of ./fencing-relay.ts.
import { createHash, randomBytes } from 'node:crypto';
import {
  isDbUnavailable,
  platformApi,
  TenantMovedError,
  TenantMovingError,
  TenantNotHostedError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startIdpMock } from '../../../../tools/idp-mock/server.mjs';
import { AUTH_ALLOWED, authRouter, type ClientAuth, createAuth } from '../../src/auth/index.ts';
import { afterSpent } from '../../src/auth/unavailable.ts';
import { platformAppHost } from '../../src/domain.ts';
import { hostingRefusal } from '../../src/middleware/hosting.ts';
import { type SeededTenant, seedTenant, testApp } from '../../src/testing.ts';
import { features, passkeySetup, sessionsOf } from '../auth/passkey-support.ts';
import { Jar, secondFactorSetup, totpCodes } from '../auth/second-factor-support.ts';
import { type IdpMock, socialSetup } from '../auth/social-support.ts';
import { cookieOf, get, post, unique } from '../auth/support.ts';
import { removeSupportStaff, supportStaffMember } from '../support/staff-member.ts';
import { type FencingRelay, fencingRelay } from './fencing-relay.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

afterAll(removeSupportStaff);

const relays: FencingRelay[] = [];
let mock: IdpMock;
let tenant: SeededTenant;

beforeAll(async () => {
  mock = await startIdpMock({ port: 0 });
  tenant = await seedTenant({
    subdomain: unique('svc'),
    plan: 'standard',
    users: [`${unique('owner')}@example.test`],
  });
  await features(tenant.tenantId, ['signin.methods']);
});
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  for (const relay of relays) await relay.stop();
  await mock.close();
});

const appHost = () => platformAppHost('localhost');
const signIn = (text: string) => text.includes('platform_api.auth_');

/**
 * The answer of the whole client API to `request` while the statements `fenced` names lose their
 * connection. The settings of the sign-in methods stay as the caller stubbed them.
 */
async function whileFenced(
  auth: ClientAuth,
  request: Request,
  fenced: (text: string) => boolean = signIn,
) {
  const relay = await fencingRelay('client', fenced);
  relays.push(relay);
  const [[name, url]] = Object.entries(relay.env) as [[string, string]];
  const before = process.env[name];
  process.env[name] = url;
  const reported: { code?: string }[] = [];
  try {
    const app = testApp({ auth, reportError: (error) => void reported.push(error as never) });
    const response = await app.fetch(request);
    expect(relay.ended()).toBeGreaterThan(0);
    return { response, reported };
  } finally {
    if (before === undefined) delete process.env[name];
    else process.env[name] = before;
  }
}

async function expectUnavailable(sent: Awaited<ReturnType<typeof whileFenced>>): Promise<void> {
  const text = await sent.response.text();
  expect(sent.response.status, text).toBe(503);
  expect(sent.response.headers.get('retry-after')).toBe('60');
  expect(sent.response.headers.get('location')).toBeNull();
  expect(sent.response.headers.getSetCookie()).toEqual([]);
  expect((JSON.parse(text) as { json: unknown }).json).toMatchObject({
    code: 'SERVICE_UNAVAILABLE',
    data: { retryAfterSeconds: 60 },
  });
  expect(sent.reported.map((e) => e.code)).toEqual(['57P01']);
}

/** The routes this file and service-unavailable.test.ts cover; checked against the allow-list. */
const covered = new Set<string>([
  // service-unavailable.test.ts
  'POST /email-otp/send-verification-otp',
  'POST /sign-in/email-otp',
  'GET /get-session',
  'POST /sign-out',
  'POST /organization/accept-invitation',
  // Stripe sends its event again after a 500 (TS7AS11a).
  'POST /stripe/webhook',
]);
const covers = (...routes: string[]) => {
  for (const route of routes) covered.add(route);
};

describe('password', () => {
  const PASSWORD = 'correct horse battery staple';

  it('sign-in, the code that sets a password, and setting it', async () => {
    covers(
      'POST /sign-in/email',
      'POST /email-otp/request-password-reset',
      'POST /email-otp/reset-password',
    );
    vi.stubEnv('SIGNIN_METHODS', 'password');
    const codes: { code: string; kind?: string }[] = [];
    const auth = createAuth({
      sendCode: async (m) => void codes.push(m),
      sendNotice: async () => {},
    });
    const router = authRouter(auth);
    const { host } = tenant;
    const email = `${unique('pw')}@example.test`;
    const send = (path: string, body: unknown) => router.fetch(post(host, path, body));
    const last = (kind: string) => codes.filter((c) => (c.kind ?? 'sign-in') === kind).at(-1)?.code;
    expect(
      (await send('/email-otp/send-verification-otp', { email, type: 'sign-in' })).status,
    ).toBe(200);
    expect((await send('/sign-in/email-otp', { email, otp: last('sign-in') })).status).toBe(200);

    const ask = () => post(host, '/email-otp/request-password-reset', { email });
    await expectUnavailable(await whileFenced(auth, ask()));
    expect((await router.fetch(ask())).status).toBe(200);
    await vi.waitFor(() => expect(last('password')).toMatch(/^\d{6}$/));
    const set = () =>
      post(host, '/email-otp/reset-password', { email, otp: last('password'), password: PASSWORD });
    await expectUnavailable(await whileFenced(auth, set()));
    expect((await router.fetch(set())).status).toBe(200);

    const enter = () => post(host, '/sign-in/email', { email, password: PASSWORD });
    await expectUnavailable(await whileFenced(auth, enter()));
    // The right password, and then the policy of the host cannot be read: our own session hook reads
    // it on another connection, before anything is written.
    let checked = false;
    const lostPolicy = await whileFenced(auth, enter(), (text) => {
      checked ||= text.includes('auth_account_by_user');
      return checked && text.includes('platform_api.tenant_runtime');
    });
    await expectUnavailable(lostPolicy);
    const signedIn = await router.fetch(enter());
    expect(signedIn.status, await signedIn.clone().text()).toBe(200);

    // What a sign-in page asks first: a session that could not be read is not "no session".
    const options = () =>
      new Request(`https://${host}/api/signin/options`, {
        headers: { cookie: cookieOf(signedIn) },
      });
    await expectUnavailable(await whileFenced(auth, options()));
    const open = await testApp({ auth }).fetch(options());
    expect(await open.json()).toMatchObject({ session: 'full' });
  });
});

describe('authenticator', () => {
  it('the challenge after the first step, with a code and with a backup code', async () => {
    covers('POST /two-factor/verify-totp', 'POST /two-factor/verify-backup-code');
    const s = secondFactorSetup();
    const person = await s.enrolledPerson('svc-2fa');
    const jar = new Jar();
    expect(await (await s.signInByCode(jar, person.email)).json()).toMatchObject({
      twoFactorRedirect: true,
    });
    const verify = async () =>
      post(
        appHost(),
        '/two-factor/verify-totp',
        { code: (await totpCodes(person.secret)).right },
        jar.header(),
      );
    await expectUnavailable(await whileFenced(s.auth, await verify()));
    const backup = () =>
      post(
        appHost(),
        '/two-factor/verify-backup-code',
        { code: person.backupCodes[0] },
        jar.header(),
      );
    await expectUnavailable(await whileFenced(s.auth, backup()));

    // The backup code is spent (`auth_two_factor_increment`) and then the session cannot be made: the
    // same code cannot be tried again, so this is no "try again in a minute".
    const spent = await whileFenced(s.auth, backup(), (text) =>
      text.includes('auth_session_insert'),
    );
    expect(spent.response.status).toBe(500);
    expect(spent.response.headers.get('retry-after')).toBeNull();
    const again = new Jar();
    await s.signInByCode(again, person.email);
    const reused = { code: person.backupCodes[0] };
    expect((await s.send(again, '/two-factor/verify-backup-code', reused)).status).toBe(401);
    const next = { code: person.backupCodes[1] };
    expect((await s.send(again, '/two-factor/verify-backup-code', next)).status).toBe(200);
  });

  it('the routes inside a session', async () => {
    const s = secondFactorSetup();
    const jar = new Jar();
    expect((await s.signInByCode(jar, `${unique('svc-in')}@example.test`)).status).toBe(200);
    for (const path of [
      '/two-factor/enable',
      '/two-factor/generate-backup-codes',
      '/two-factor/disable',
    ]) {
      covers(`POST ${path}`);
      await expectUnavailable(await whileFenced(s.auth, post(appHost(), path, {}, jar.header())));
    }
    expect(await s.sessionOf(jar)).not.toBeNull();
    expect((await s.send(jar, '/two-factor/enable', {})).status).toBe(200);
  });
});

describe('passkey', () => {
  it('signing in, and adding and removing one', async () => {
    covers(
      'GET /passkey/generate-authenticate-options',
      'POST /passkey/verify-authentication',
      'GET /passkey/generate-register-options',
      'POST /passkey/verify-registration',
      'POST /passkey/delete-passkey',
    );
    const s = passkeySetup();
    const person = await s.personWithPasskey('svc-pk');
    const jar = new Jar();
    const asking = () => get(appHost(), '/passkey/generate-authenticate-options', jar.header());
    await expectUnavailable(await whileFenced(s.auth, asking()));
    const start = jar.take(await s.router.fetch(asking()));
    const response = person.key.authenticate((await start.json()) as never, {});
    const answer = () =>
      post(appHost(), '/passkey/verify-authentication', { response }, jar.header());
    // The library takes the challenge in a transaction: the connection is lost as it begins (one lost
    // inside a started transaction stays a 500, as everywhere).
    const lost = await whileFenced(s.auth, answer(), (text) => /\bbegin\b/i.test(text));
    await expectUnavailable(lost);
    expect(await sessionsOf(person.userId)).toEqual([]);
    expect(jar.take(await s.router.fetch(answer())).status).toBe(200);

    const inside = [
      get(appHost(), '/passkey/generate-register-options', jar.header()),
      post(appHost(), '/passkey/verify-registration', { response: {} }, jar.header()),
      post(appHost(), '/passkey/delete-passkey', { id: person.userId }, jar.header()),
    ];
    for (const request of inside) await expectUnavailable(await whileFenced(s.auth, request));
    expect(await s.sessionOf(jar)).not.toBeNull();
  });
});

describe('Google and Microsoft', () => {
  it.each(['google', 'microsoft'] as const)(
    'the start and the callback of %s',
    async (provider) => {
      covers('POST /sign-in/social', `GET /callback/${provider}`);
      const s = socialSetup(mock);
      const jar = new Jar();
      const body = { provider, callbackURL: '/home' };
      await expectUnavailable(
        await whileFenced(s.auth, post(appHost(), '/sign-in/social', body, jar.header())),
      );
      const started = await s.start(jar, body);
      const at = await s.authorize(String(((await started.json()) as { url: string }).url));
      // The library would send the browser to the sign-in page with `error=internal_server_error`.
      const back = () => new Request(at, { headers: { cookie: jar.header() } });
      await expectUnavailable(await whileFenced(s.auth, back()));
      // Nothing was used up: loading the same address again signs the person in.
      const signedIn = await s.callback(jar, at);
      expect([signedIn.status, signedIn.headers.get('location')]).toEqual([302, '/home']);
      expect(await s.sessionOf(jar)).not.toBeNull();
    },
  );
});

describe('the hand-off to a workspace (tenancy §6.3; review of the merge of main)', () => {
  it('is a 503 while its token is unspent, and a 500 once it is spent', async () => {
    const auth = createAuth({ sendCode: async () => {}, sendNotice: async () => {} });
    const userId = Object.values(tenant.users)[0] as string;
    const ticket = () =>
      platformApi('client').signin_handoff_create(userId, tenant.tenantId, {
        methods: ['email-code'],
        authenticatedAt: new Date(),
        remember: false,
      });
    const redeem = (token: string) =>
      new Request(`https://${tenant.host}/api/handoff/redeem?token=${token}`);

    // The connection is lost as the token is asked for: nothing was used up.
    const first = await ticket();
    await expectUnavailable(
      await whileFenced(auth, redeem(first.token), (text) => text.includes('handoff_redeem')),
    );
    const signedIn = await testApp({ auth }).fetch(redeem(first.token));
    expect(signedIn.status, await signedIn.clone().text()).toBe(302);
    // The session, and the name of the browser's sign-in (SR-6), which opens nothing.
    expect(signedIn.headers.getSetCookie().map((c) => c.split('=')[0])).toEqual([
      expect.stringMatching(/session_token$/),
      expect.stringMatching(/erp\.browser$/),
    ]);

    // The token is spent and then the connection is lost: the same address never works again, so
    // this is no "try again in a minute".
    for (const later of ['signin_handoff_proof', 'auth_member_', 'auth_session_insert']) {
      const next = await ticket();
      const spent = await whileFenced(auth, redeem(next.token), (text) => text.includes(later));
      const body = await spent.response.text();
      expect([spent.response.status, spent.response.headers.get('retry-after')], later).toEqual([
        500,
        null,
      ]);
      expect(body).not.toContain('SERVICE_UNAVAILABLE');
      expect(spent.response.headers.getSetCookie()).toEqual([]);
      expect(spent.reported.length, later).toBe(1);
      expect((await testApp({ auth }).fetch(redeem(next.token))).status).toBe(404);
    }
  });

  // Independent review of the merge of TS6A and TS7A: a support hand-off writes a row in the
  // tenant's database after the token is spent. While a move refuses writes, that answered
  // `TENANT_MOVING` with `Retry-After`, though the same address never works again.
  it('is a 500, no "try again", when the tenant database refuses it after the token is spent', async () => {
    const userId = Object.values(tenant.users)[0] as string;
    const setState = (state: string | null) =>
      withConn('migrator', 'tenant', (c) =>
        c.query('select hosting.set_state($1::uuid, $2::text, null)', [tenant.tenantId, state]),
      );
    const ticket = async (): Promise<string> => {
      const token = randomBytes(32).toString('hex');
      // A real staff member: the redeem asks whether they are still allowed (T12GS01).
      const staffId = await supportStaffMember();
      await withConn('admin', 'platform', (c) =>
        c.query(
          `insert into platform.handoffs
             (id, token_hash, kind, user_id, tenant_id, staff_id, staff_name, expires_at)
           values ($1, $2, 'support', $3, $4, $5, 'Dana Support', now() + interval '60 seconds')`,
          [
            newId(),
            createHash('sha256').update(token).digest('hex'),
            userId,
            tenant.tenantId,
            staffId,
          ],
        ),
      );
      return token;
    };
    const reported: Error[] = [];
    const app = testApp({ reportError: (error) => void reported.push(error as Error) });
    const redeem = (token: string) =>
      app.fetch(new Request(`https://${tenant.host}/api/handoff/redeem?token=${token}`));
    try {
      for (const state of ['read_only', 'restored']) {
        const token = await ticket();
        reported.length = 0;
        await setState(state);
        const spent = await redeem(token);
        const body = await spent.text();
        expect([spent.status, spent.headers.get('retry-after')], state).toEqual([500, null]);
        expect(body).not.toContain('TENANT_MOVING');
        expect(spent.headers.getSetCookie()).toEqual([]);
        expect(reported.length, state).toBe(1);
        expect(reported[0]?.message).not.toContain(tenant.tenantId);
        // The tenant is served again: the token is spent all the same.
        await setState(null);
        expect((await redeem(token)).status).toBe(404);
      }
    } finally {
      await setState(null);
    }
    expect((await redeem(await ticket())).status).toBe(302);
  });
});

// `afterSpent` stands behind both one-time secrets of our own routes: the hand-off token and the code
// of a signup (review of the merge of TS6A and TS7A).
describe('what follows a spent one-time secret', () => {
  const refusals = [
    new TenantMovingError('t', 'main'),
    new TenantMovedError('t', 'main', 'b'),
    new TenantNotHostedError('t', 'main'),
  ];
  it.each(['handoff', 'signup.verify'])(
    '%s: no refusal asks for the same call again',
    async (what) => {
      for (const refusal of [
        ...refusals,
        new Error('wrapped', { cause: refusals[0] }),
        Object.assign(new Error('gone'), { code: '57P01', severity: 'FATAL' }),
      ]) {
        const e = await afterSpent(what, () => Promise.reject(refusal)).catch((x: unknown) => x);
        expect(e).toBeInstanceOf(Error);
        // Neither answer of "try again" finds it, also not through its causes.
        expect([hostingRefusal(e), isDbUnavailable(e)]).toEqual([null, false]);
        expect((e as Error).message).toContain(`${what}: `);
      }
      const other = new Error('other');
      await expect(afterSpent(what, () => Promise.reject(other))).rejects.toBe(other);
      expect(await afterSpent(what, async () => 'done')).toBe('done');
    },
  );
});

it('every allowed sign-in route has its case', () => {
  expect([...covered].sort()).toEqual([...AUTH_ALLOWED].sort());
});
