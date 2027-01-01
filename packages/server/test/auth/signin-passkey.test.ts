// Passkeys on the platform address (docs/design/part-05.md 2.3, 2.11 and 4.3; step T05S09). With
// `passkey` deployed a person adds a passkey on the platform address in a full session signed in no
// more than 15 minutes ago and signs in with it there; the passkey routes answer 404 on tenant
// hosts and custom domains. A passkey counts as both factors, the session that registered one gains
// `passkey`, and the hand-off takes a passkey sign-in back to the workspace it started from
// (Q5.21), to a passkeys-only workspace an invited person joins (Q5.10) and to a workspace its
// founder just made. The ceremonies are answered by the software authenticator of
// ./webauthn-fake.ts; nothing of the library is mocked. The instance uses the release's own built
// list (`BUILT_METHODS`), with `passkey,totp` switched on.

import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { founderProof } from '../../src/auth/handoff.ts';
import { BUILT_METHODS } from '../../src/auth/signin-methods.ts';
import { DEFAULT_POLICY, LEGACY_POLICY } from '../../src/auth/signin-policy.ts';
import { type SeededTenant, seedTenant, testApp } from '../../src/testing.ts';
import { ensureStandardPlan, provisionForTest } from '../billing/support.ts';
import {
  appHost,
  bodyOf,
  customDomain,
  features,
  invitation,
  Jar,
  PASSKEY_ROUTES,
  passkeySetup,
  passkeysOf,
  policyRow,
  sessionsOf,
} from './passkey-support.ts';
import { get, post, sql, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const REDEEM = /^https:\/\/([^/]+)\/api\/handoff\/redeem\?token=([0-9a-f]{64})(&next=.*)?$/;

afterEach(() => {
  vi.unstubAllEnvs();
});

/** A workspace whose owner is `owner` (or a new address). */
const workspace = (owner = `${unique('pko')}@example.test`): Promise<SeededTenant> =>
  seedTenant({ subdomain: unique('pk'), plan: 'standard', users: [owner] });

/** The redeem route of a hand-off URL, called on `host` by a browser without a session there. */
const redeem = (app: ReturnType<typeof testApp>, url: string, host: string) => {
  const u = new URL(url);
  return app.as(null, host).get(u.pathname + u.search);
};

const cookieLine = (res: Response): string =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');

/** The tenant, methods and sign-in time of the session a redemption set as its cookie. */
async function redeemedSession(res: Response) {
  const token = decodeURIComponent(cookieLine(res).split('=')[1] ?? '').split('.')[0] ?? '';
  const [row] = await sql(
    'select tenant_id::text as tenant, methods from auth.session where token = $1',
    [token],
  );
  return row as { tenant: string; methods: string[] };
}

describe('the method is built', () => {
  it("BUILT_METHODS holds 'passkey'", () => {
    expect(BUILT_METHODS).toContain('passkey');
  });
});

describe('passkeys on the platform address', () => {
  it('registers a passkey in a fresh full session: the session gains passkey and the person is told', async () => {
    const s = passkeySetup();
    const email = `${unique('pk-reg')}@example.test`;
    const jar = new Jar();
    const signedIn = await s.signInByCode(jar, email);
    expect(signedIn.status).toBe(200);
    const userId = String(((await signedIn.json()) as { user: { id: string } }).user.id);
    const key = s.newKey();
    const { options, verified } = await s.register(jar, key);
    expect(options.status).toBe(200);
    const asked = (await bodyOf(options)) as {
      rp: { id: string };
      authenticatorSelection: { residentKey: string; userVerification: string };
    };
    // Design 2.11: the platform's relying party, a discoverable passkey with user verification.
    expect(asked.rp.id).toBe(new URL(`https://${appHost()}`).hostname);
    expect(asked.authenticatorSelection).toMatchObject({
      residentKey: 'required',
      userVerification: 'required',
    });
    expect(verified?.status).toBe(200);
    expect(await passkeysOf(userId)).toEqual([
      { id: expect.any(String), credentialId: key.credentialId, counter: 1, name: 'laptop' },
    ]);
    // `signin_session_add_passkey`: the registering session now holds both factors.
    expect((await sessionsOf(userId)).map((r) => r.methods)).toEqual([['email-code', 'passkey']]);
    expect((await s.sessionOf(jar))?.methods).toEqual(['email-code', 'passkey']);
    expect(s.notices).toEqual([{ email, notice: 'passkey-added', tenantId: null }]);
  });

  it('signs in with the passkey: methods {passkey}, never followed by the authenticator challenge', async () => {
    const s = passkeySetup();
    const email = `${unique('pk-in')}@example.test`;
    const first = new Jar();
    const signedIn = await s.signInByCode(first, email);
    const userId = String(((await signedIn.json()) as { user: { id: string } }).user.id);
    // The person also has an authenticator: a passkey counts as both factors.
    await s.enrol(first);
    const key = s.newKey();
    expect((await s.register(first, key)).verified?.status).toBe(200);
    await sql('delete from auth.session where user_id = $1::uuid', [userId]);

    const jar = new Jar();
    const res = await s.signInWithPasskey(jar, key);
    expect(res.status).toBe(200);
    const body = (await bodyOf(res)) as {
      twoFactorRedirect?: boolean;
      session: { userId: string };
    };
    expect(body.twoFactorRedirect).toBeUndefined();
    expect(body.session.userId).toBe(userId);
    expect(jar.find('two_factor')).toBeUndefined();
    const rows = await sessionsOf(userId);
    expect(rows.map((r) => [r.methods, r.tenant_id])).toEqual([[['passkey'], null]]);
    const session = await s.sessionOf(jar);
    expect(session?.methods).toEqual(['passkey']);
    expect(session?.pending).toBeNull();
    // The counter moved on.
    expect((await passkeysOf(userId)).map((p) => p.counter)).toEqual([2]);
  });

  it('answers 404 on a tenant host and a custom domain, whatever the workspace accepts', async () => {
    const s = passkeySetup();
    const t = await workspace();
    await features(t.tenantId, ['signin.methods']);
    const custom = await customDomain(t.tenantId);
    // A person with a passkey and a session on the workspace's host.
    const { email, userId } = await s.personWithPasskey('pk-404');
    const jar = new Jar();
    expect((await s.signInByCode(jar, email, t.host)).status).toBe(200);
    const before = await passkeysOf(userId);
    for (const host of [t.host, custom]) {
      for (const [method, path] of PASSKEY_ROUTES) {
        const body =
          path === '/passkey/delete-passkey'
            ? { id: before[0]?.id }
            : path.startsWith('/passkey/verify')
              ? { response: {} }
              : undefined;
        const req =
          method === 'GET' ? get(host, path, jar.header()) : post(host, path, body, jar.header());
        const res = await s.router.fetch(req);
        expect([host, path, res.status]).toEqual([host, path, 404]);
        expect(cookieLine(res)).toBe('');
      }
    }
    expect(await passkeysOf(userId)).toEqual(before);
    // On the platform address the same routes are there.
    const options = await s.router.fetch(get(appHost(), '/passkey/generate-authenticate-options'));
    expect(options.status).toBe(200);
  });

  it('a person deletes only their own passkeys; the person is told', async () => {
    const s = passkeySetup();
    const owner = await s.personWithPasskey('pk-del-a');
    const [theirs] = await passkeysOf(owner.userId);
    const other = new Jar();
    const otherEmail = `${unique('pk-del-b')}@example.test`;
    expect((await s.signInByCode(other, otherEmail)).status).toBe(200);
    s.notices.length = 0;
    const refused = await s.send(other, '/passkey/delete-passkey', { id: theirs?.id });
    expect(refused.status).toBe(401);
    expect(await passkeysOf(owner.userId)).toHaveLength(1);
    expect(s.notices).toEqual([]);

    const own = new Jar();
    expect((await s.signInByCode(own, owner.email)).status).toBe(200);
    const deleted = await s.send(own, '/passkey/delete-passkey', { id: theirs?.id });
    expect(deleted.status).toBe(200);
    expect(await passkeysOf(owner.userId)).toEqual([]);
    expect(s.notices).toEqual([{ email: owner.email, notice: 'passkey-removed', tenantId: null }]);
    // Gone: it signs nobody in.
    const gone = await s.signInWithPasskey(new Jar(), owner.key);
    expect(gone.status).toBe(401);
  });

  it('a registration body asking for a new session is refused before the library', async () => {
    const s = passkeySetup();
    const email = `${unique('pk-cs')}@example.test`;
    const jar = new Jar();
    const signedIn = await s.signInByCode(jar, email);
    const userId = String(((await signedIn.json()) as { user: { id: string } }).user.id);
    const key = s.newKey();
    const options = await s.registerOptions(jar);
    const res = await s.send(jar, '/passkey/verify-registration', {
      response: key.register((await options.json()) as never),
      createSession: true,
    });
    expect(res.status).toBe(400);
    expect((await bodyOf(res))?.code).toBe('create_session_not_allowed');
    expect(await passkeysOf(userId)).toEqual([]);
    expect((await sessionsOf(userId)).map((r) => r.methods)).toEqual([['email-code']]);
  });

  it("a workspace's session cannot register or delete a passkey on the platform address", async () => {
    const s = passkeySetup();
    const t = await workspace();
    const email = Object.keys(t.users)[0] as string;
    const userId = t.users[email] as string;
    // A full, fresh session of the workspace's host, carried to the platform address.
    const jar = new Jar();
    expect((await s.signInByCode(jar, email, t.host)).status).toBe(200);
    const sessions = await sessionsOf(userId);
    expect(sessions.map((r) => r.tenant_id)).toEqual([t.tenantId]);
    s.notices.length = 0;
    const options = await s.registerOptions(jar);
    const verified = await s.send(jar, '/passkey/verify-registration', {
      response: s.newKey().register({
        challenge: 'AAAA',
        rp: { name: 'ERP', id: appHost() },
        user: { id: 'AAAA', name: email, displayName: email },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      }),
    });
    const deleted = await s.send(jar, '/passkey/delete-passkey', { id: newId() });
    // `guardPasskey`, before the library.
    for (const res of [options, verified, deleted]) {
      expect(res.status).toBe(401);
      expect(await bodyOf(res)).toMatchObject({
        message: 'the session was issued for another address',
      });
    }
    expect(await passkeysOf(userId)).toEqual([]);
    expect(await sessionsOf(userId)).toEqual(sessions);
    expect(s.notices).toEqual([]);
  });

  it('a support session cannot register a passkey', async () => {
    const s = passkeySetup();
    const email = `${unique('pk-sup')}@example.test`;
    const jar = new Jar();
    const signedIn = await s.signInByCode(jar, email);
    const userId = String(((await signedIn.json()) as { user: { id: string } }).user.id);
    await sql('update auth.session set support_staff_id = $2::uuid where user_id = $1::uuid', [
      userId,
      newId(),
    ]);
    const res = await s.registerOptions(jar);
    expect(res.status).toBe(403);
    expect((await bodyOf(res))?.code).toBe('support_not_allowed');
    expect(await passkeysOf(userId)).toEqual([]);
  });
});

describe('the return path of Q5.21', () => {
  it('a passkey sign-in started for a workspace ends, through tenants.handoff with host and next, on that host and path (a custom domain too)', async () => {
    const s = passkeySetup();
    const app = testApp({ auth: s.auth });
    const t = await workspace();
    await features(t.tenantId, ['signin.methods']);
    const custom = await customDomain(t.tenantId);
    const email = Object.keys(t.users)[0] as string;
    const userId = t.users[email] as string;
    // The member adds a passkey on the platform address, once.
    const setup = new Jar();
    expect((await s.signInByCode(setup, email)).status).toBe(200);
    const key = s.newKey();
    expect((await s.register(setup, key)).verified?.status).toBe(200);

    for (const host of [t.host, custom]) {
      // The tenant page's button: app.<domain>/login?workspace=<host>&method=passkey&next=<path>.
      const options = await app
        .as(null, appHost())
        .get(`/api/signin/options?workspace=${encodeURIComponent(host)}`);
      expect(options.status).toBe(200);
      const offered = (await options.json()) as {
        workspace: { tenantId: string; host: string } | null;
        workspaceMethods: string[] | null;
      };
      expect(offered.workspace).toMatchObject({ tenantId: t.tenantId, host });
      expect(offered.workspaceMethods).toContain('passkey');

      const jar = new Jar();
      const signedIn = await s.signInWithPasskey(jar, key);
      expect(signedIn.status).toBe(200);
      const session = { cookie: jar.header(), userId, host: appHost() };
      const next = '/records/deals?view=open';
      const handed = await app.as(session, appHost()).call('tenants.handoff', {
        tenantId: offered.workspace?.tenantId,
        host: offered.workspace?.host,
        next,
      });
      expect(handed.status, JSON.stringify(handed.data)).toBe(200);
      const url = (handed.data as { url: string }).url;
      expect(REDEEM.exec(url)?.[1]).toBe(host);
      const res = await redeem(app, url, host);
      expect([res.status, res.headers.get('location')]).toEqual([302, next]);
      expect(await redeemedSession(res)).toEqual({ tenant: t.tenantId, methods: ['passkey'] });
    }
  });
});

describe('Q5.10 with a real passkey (API level)', () => {
  it('an invited person signs in by code on the platform address, registers a passkey, is handed over to a passkeys-only workspace and accepts the invitation there', async () => {
    const s = passkeySetup();
    const app = testApp({ auth: s.auth });
    const t = await workspace();
    const ownerId = Object.values(t.users)[0] as string;
    const recipient = `${unique('pk-inv')}@example.test`;
    const invitationId = await invitation(t.tenantId, ownerId, recipient);
    await features(t.tenantId, ['signin.methods', 'signin.policy']);
    await policyRow(t.tenantId, { methods: ['passkey'] });

    // The workspace's own page refuses the emailed code.
    const onTenant = await s.router.fetch(
      post(t.host, '/email-otp/send-verification-otp', { email: recipient, type: 'sign-in' }),
    );
    expect(onTenant.status).toBe(404);
    // The emailed code on the platform address makes the account.
    const jar = new Jar();
    const signedIn = await s.signInByCode(jar, recipient);
    expect(signedIn.status).toBe(200);
    const userId = String(((await signedIn.json()) as { user: { id: string } }).user.id);
    const session = { cookie: '', userId, host: appHost() };
    const call = (input: unknown) =>
      app.as({ ...session, cookie: jar.header() }, appHost()).call('tenants.handoff', input);
    const asked = await call({ tenantId: t.tenantId, host: t.host, next: '/welcome' });
    expect([asked.status, (asked.data as { data?: unknown }).data]).toEqual([
      403,
      // `from`: the sign-in the workspace's own sign-in page joins (SR-6).
      {
        reason: 'policy',
        methods: ['passkey'],
        secondFactor: false,
        from: expect.any(String),
      },
    ]);

    // A real passkey: the registering session gains `passkey`.
    const key = s.newKey();
    expect((await s.register(jar, key)).verified?.status).toBe(200);
    expect((await s.sessionOf(jar))?.methods).toEqual(['email-code', 'passkey']);

    const handed = await call({ tenantId: t.tenantId, host: t.host, next: '/welcome' });
    expect(handed.status, JSON.stringify(handed.data)).toBe(200);
    const res = await redeem(app, (handed.data as { url: string }).url, t.host);
    expect([res.status, res.headers.get('location')]).toEqual([302, '/welcome']);
    expect(await redeemedSession(res)).toEqual({
      tenant: t.tenantId,
      methods: ['email-code', 'passkey'],
    });
    const cookie = cookieLine(res);
    expect((await app.as({ cookie }, t.host).call('me.get')).status).toBe(403);
    const accept = await s.router.fetch(
      post(t.host, '/organization/accept-invitation', { invitationId }, cookie),
    );
    expect(accept.status).toBe(200);
    expect((await app.as({ cookie }, t.host).call('me.get')).status).toBe(200);
  });
});

describe('signup with a passkey (the note of T05S05)', () => {
  beforeAll(async () => {
    await ensureStandardPlan();
  });

  it('founderProof: email-code in front of a passkey sign-in only where the new workspace needs it and the address is verified', () => {
    const at = new Date('2026-12-18T12:00:00Z');
    const proof = (methods: string[]) => ({ methods, authenticatedAt: at, remember: false });
    const legacy = { ...LEGACY_POLICY, methods: [...LEGACY_POLICY.methods] };
    expect(founderProof(legacy, proof(['passkey']), true)).toEqual(
      proof(['email-code', 'passkey']),
    );
    // Accepted as it is, unverified, no passkey, or a policy without the emailed code: unchanged.
    expect(founderProof(legacy, proof(['email-code']), true)).toEqual(proof(['email-code']));
    expect(founderProof(DEFAULT_POLICY, proof(['passkey']), true)).toEqual(proof(['passkey']));
    expect(founderProof(legacy, proof(['passkey']), false)).toEqual(proof(['passkey']));
    // A Google or Microsoft sign-in proves the address as the emailed code does (T05S13).
    expect(founderProof(legacy, proof(['google']), true)).toEqual(proof(['email-code', 'google']));
    expect(founderProof(legacy, proof(['google']), false)).toEqual(proof(['google']));
    expect(founderProof(legacy, proof(['totp']), true)).toEqual(proof(['totp']));
    expect(
      founderProof({ ...DEFAULT_POLICY, methods: ['password'] }, proof(['passkey']), true),
    ).toEqual(proof(['passkey']));
  });

  it('a founder signed in with a passkey is handed over to the new workspace', async () => {
    const s = passkeySetup();
    const app = testApp({ auth: s.auth });
    const { personWithPasskey, signInWithPasskey } = s;
    const founder = await personWithPasskey('pk-founder');
    const jar = new Jar();
    expect((await signInWithPasskey(jar, founder.key)).status).toBe(200);
    expect((await s.sessionOf(jar))?.methods).toEqual(['passkey']);
    const signup = await platformApi().signup_create({
      id: newId(),
      email: founder.email,
      userId: founder.userId,
      companyName: `Company ${unique('c')}`,
      subdomain: unique('s'),
      planKey: 'standard',
      seats: 1,
    });
    await platformApi().signup_mark_paid(signup.id);
    const tenantId = await provisionForTest(signup.id, s.auth);
    const session = { cookie: jar.header(), userId: founder.userId, host: appHost() };
    const status = await app.as(session, appHost()).call('signup.status', { signupId: signup.id });
    expect(status.status, JSON.stringify(status.data)).toBe(200);
    const done = status.data as { status: string; host: string; handoffUrl: string };
    expect(done.status).toBe('provisioned');
    const res = await redeem(app, done.handoffUrl, done.host);
    expect(res.status).toBe(302);
    expect(await redeemedSession(res)).toEqual({
      tenant: tenantId,
      methods: ['email-code', 'passkey'],
    });
    const me = await app.as({ cookie: cookieLine(res) }, done.host).call('me.get');
    expect(me.status).toBe(200);
  });
});
