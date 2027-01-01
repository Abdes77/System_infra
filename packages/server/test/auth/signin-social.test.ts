// Google and Microsoft sign-in (docs/design/part-05.md 2.13, 4.3 and 8; step T05S13), against the
// stand-in identity provider of tools/idp-mock started in this process on a free port. With both
// providers deployed and configured a person starts on the platform address
// (`POST /sign-in/social`), the stand-in answers its authorize address, and the callback
// `/api/auth/callback/google` or `/callback/microsoft` there creates the session. Rule 1 (only an
// address the provider asserts as verified), rule 2 (a known account by its subject id), rule 3
// (a link only to a person verified here), rule 4 (no provider token stored) and rule 5 (the start
// takes only a provider and a path) are proved here; the refusals of the takeover matrix are in
// signin-takeover.test.ts. The stay-signed-in choice crosses the redirect in the step cookie, the
// hand-off takes a provider sign-in back to the workspace it started from (Q5.21), and a founder
// signed in with Google reaches the workspace they just made (the note of T05S05).

import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startIdpMock } from '../../../../tools/idp-mock/server.mjs';
import { BUILT_METHODS } from '../../src/auth/signin-methods.ts';
import { stepCookie } from '../../src/auth/signin-step.ts';
import { type SeededTenant, seedTenant, testApp } from '../../src/testing.ts';
import { ensureStandardPlan, provisionForTest } from '../billing/support.ts';
import { customDomain, features } from './passkey-support.ts';
import {
  accountsOf,
  appHost,
  bodyOf,
  type IdpMock,
  Jar,
  localPerson,
  nextIdentity,
  personOf,
  sessionCookieOf,
  sessionsOfUser,
  socialSetup,
} from './social-support.ts';
import { sql, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const REDEEM = /^https:\/\/([^/]+)\/api\/handoff\/redeem\?token=([0-9a-f]{64})(&next=.*)?$/;
const TOKEN_COLUMNS = [
  'access_token',
  'refresh_token',
  'id_token',
  'access_token_expires_at',
  'refresh_token_expires_at',
  'scope',
  'password',
] as const;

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

const address = (prefix: string): string => `${unique(prefix)}@example.test`;

/** The id of the user a callback signed in, read from the session it set. */
async function signedInUser(s: ReturnType<typeof socialSetup>, jar: Jar): Promise<string> {
  const session = await s.sessionOf(jar);
  expect(session).not.toBeNull();
  return String(session?.userId);
}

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

/** The tenant and methods of the session a redemption set as its cookie. */
async function redeemedSession(res: Response) {
  const token = decodeURIComponent(cookieLine(res).split('=')[1] ?? '').split('.')[0] ?? '';
  const [row] = await sql(
    'select tenant_id::text as tenant, methods from auth.session where token = $1',
    [token],
  );
  return row as { tenant: string; methods: string[] };
}

describe('the methods are built', () => {
  it("BUILT_METHODS holds 'google' and 'microsoft'", () => {
    expect(BUILT_METHODS).toContain('google');
    expect(BUILT_METHODS).toContain('microsoft');
  });
});

describe('the start (guardSocialStart, design 2.13 rule 5)', () => {
  it('answers the provider authorize address with the platform callback and writes the step cookie', async () => {
    const s = socialSetup(mock);
    for (const provider of ['google', 'microsoft'] as const) {
      const jar = new Jar();
      const res = await s.start(jar, { provider, callbackURL: '/home' });
      expect(res.status).toBe(200);
      const url = new URL(String((await bodyOf(res))?.url));
      expect(url.origin).toBe(mock.url);
      expect(url.searchParams.get('redirect_uri')).toBe(
        `https://${appHost()}/api/auth/callback/${provider}`,
      );
      expect(url.searchParams.get('client_id')).toBe(`${provider}-client-id`);
      expect(url.searchParams.get('scope')?.split(' ').sort()).toEqual([
        'email',
        'openid',
        'profile',
      ]);
      expect(jar.find(stepCookie())).toBeTruthy();
      const line = res.headers.getSetCookie().find((c) => c.startsWith(`${stepCookie()}=`)) ?? '';
      expect(line).toMatch(/HttpOnly/i);
      expect(line).toMatch(/Path=\/(;|$)/);
      expect(line).toMatch(/SameSite=Lax/i);
      expect(line).not.toMatch(/Domain=/i);
    }
  });

  it('refuses every field but provider and callbackURL, and writes no step cookie', async () => {
    const s = socialSetup(mock);
    const extra: Record<string, unknown>[] = [
      { idToken: { token: 'x.y.z' } },
      { scopes: ['openid', 'email', 'profile', 'offline_access'] },
      { errorCallbackURL: 'https://evil.example/' },
      { newUserCallbackURL: 'https://evil.example/' },
      { loginHint: 'someone@example.test' },
      { disableRedirect: true },
      { requestSignUp: true },
      { additionalData: { a: 1 } },
      { additionalParams: { prompt: 'none' } },
    ];
    for (const field of extra) {
      const jar = new Jar();
      const res = await s.start(jar, { provider: 'google', callbackURL: '/home', ...field });
      expect([res.status, (await bodyOf(res))?.code], JSON.stringify(field)).toEqual([
        400,
        'field_not_allowed',
      ]);
      expect(jar.find(stepCookie())).toBeUndefined();
    }
  });

  it('refuses a callbackURL that is not a path on the platform address', async () => {
    const s = socialSetup(mock);
    for (const callbackURL of [
      undefined,
      '',
      'https://evil.example/home',
      '//evil.example/home',
      '/\\evil.example',
      'home',
      `/${'a'.repeat(512)}`,
      '/home\nx',
      'javascript:alert(1)',
    ]) {
      const jar = new Jar();
      const body =
        callbackURL === undefined ? { provider: 'google' } : { provider: 'google', callbackURL };
      const res = await s.start(jar, body);
      expect([res.status, (await bodyOf(res))?.code], String(callbackURL)).toEqual([
        400,
        'callback_not_allowed',
      ]);
      expect(jar.find(stepCookie())).toBeUndefined();
    }
  });

  it('refuses a provider that is not deployed and configured', async () => {
    const s = socialSetup(mock, 'google,totp');
    for (const provider of ['microsoft', 'github', 'Google', '']) {
      const res = await s.start(new Jar(), { provider, callbackURL: '/home' });
      expect([res.status, (await bodyOf(res))?.code], provider).toEqual([
        400,
        'provider_not_offered',
      ]);
    }
    expect((await s.start(new Jar(), { provider: 'google', callbackURL: '/home' })).status).toBe(
      200,
    );
    // Without its client id and secret a provider is not deployed, so not offered either.
    vi.stubEnv('GOOGLE_CLIENT_SECRET', '');
    const unconfigured = await s.start(new Jar(), { provider: 'google', callbackURL: '/home' });
    expect(unconfigured.status).toBe(404);
  });
});

describe('a first sign-in', () => {
  it('Google: creates the person with the verified address, a google account by subject id, methods {google}', async () => {
    const s = socialSetup(mock);
    const email = address('so-g-new');
    const sub = unique('g-sub');
    const jar = new Jar();
    const { callback, location } = await s.signIn(jar, 'google', {
      sub,
      email,
      emailVerified: true,
    });
    expect([callback.status, location]).toEqual([302, '/home']);
    expect(sessionCookieOf(callback)).toBeTruthy();
    const person = await personOf(email);
    expect(person?.email_verified).toBe(true);
    const userId = String(person?.id);
    expect(await signedInUser(s, jar)).toBe(userId);
    const accounts = await accountsOf(userId);
    expect(accounts.map((a) => [a.provider_id, a.account_id])).toEqual([['google', sub]]);
    const sessions = await sessionsOfUser(userId);
    expect(sessions.map((r) => [r.methods, r.tenant_id, r.pending])).toEqual([
      [['google'], null, null],
    ]);
    expect((await s.sessionOf(jar))?.methods).toEqual(['google']);
  });

  it('Microsoft: creates the person, a microsoft account keyed by oid, methods {microsoft}', async () => {
    const s = socialSetup(mock);
    const email = address('so-m-new');
    const oid = unique('m-oid');
    const jar = new Jar();
    const { location } = await s.signIn(jar, 'microsoft', { sub: oid, email, emailVerified: true });
    expect(location).toBe('/home');
    const userId = String((await personOf(email))?.id);
    expect(await signedInUser(s, jar)).toBe(userId);
    expect((await accountsOf(userId)).map((a) => [a.provider_id, a.account_id])).toEqual([
      ['microsoft', oid],
    ]);
    expect((await sessionsOfUser(userId)).map((r) => r.methods)).toEqual([['microsoft']]);
  });

  it('Microsoft rule 1: verified_primary_email or verified_secondary_email count only when the token has no email_verified claim', async () => {
    const s = socialSetup(mock);
    // No `email_verified` claim, the address in one of the lists: verified.
    const primary = address('so-m-prim');
    const byPrimary = await s.signIn(new Jar(), 'microsoft', {
      sub: unique('m-oid'),
      email: primary,
      verifiedPrimary: [primary],
    });
    expect(byPrimary.location).toBe('/home');
    expect((await personOf(primary))?.email_verified).toBe(true);
    const secondary = address('so-m-sec');
    const bySecondary = await s.signIn(new Jar(), 'microsoft', {
      sub: unique('m-oid'),
      email: secondary,
      verifiedSecondary: ['other@example.test', secondary],
    });
    expect(bySecondary.location).toBe('/home');
    expect((await personOf(secondary))?.email_verified).toBe(true);
    // `email_verified: false` stays unverified whatever the lists say (stricter than design
    // 2.13's "or"; accepted by the T05S03b review): nothing is created.
    const denied = address('so-m-false');
    const refused = await s.signIn(new Jar(), 'microsoft', {
      sub: unique('m-oid'),
      email: denied,
      emailVerified: false,
      verifiedPrimary: [denied],
    });
    expect(refused.location).toMatch(/^https:\/\/[^/]+\/login\?error=provider_email_not_verified/);
    expect(sessionCookieOf(refused.callback)).toBeUndefined();
    expect(await personOf(denied)).toBeNull();
    // Another address in the list does not verify this one.
    const other = address('so-m-other');
    const unlisted = await s.signIn(new Jar(), 'microsoft', {
      sub: unique('m-oid'),
      email: other,
      verifiedPrimary: ['someone-else@example.test'],
    });
    expect(unlisted.location).toMatch(/error=provider_email_not_verified/);
    expect(await personOf(other)).toBeNull();
  });

  it('links to a person whose address is verified here: one person, a new account, methods {google}', async () => {
    const s = socialSetup(mock);
    const email = address('so-link');
    const userId = await localPerson(email, true, s.auth);
    const sub = unique('g-sub');
    const jar = new Jar();
    const { location } = await s.signIn(jar, 'google', { sub, email, emailVerified: true });
    expect(location).toBe('/home');
    expect(await signedInUser(s, jar)).toBe(userId);
    expect((await accountsOf(userId)).map((a) => [a.provider_id, a.account_id])).toEqual([
      ['google', sub],
    ]);
    expect((await sessionsOfUser(userId)).map((r) => r.methods)).toEqual([['google']]);
    // Microsoft links the same person by its own subject.
    const oid = unique('m-oid');
    const ms = await s.signIn(new Jar(), 'microsoft', { sub: oid, email, emailVerified: true });
    expect(ms.location).toBe('/home');
    expect((await accountsOf(userId)).map((a) => [a.provider_id, a.account_id])).toEqual([
      ['google', sub],
      ['microsoft', oid],
    ]);
  });

  it("a known subject id signs in its own person, even when the token's address is another person's", async () => {
    const s = socialSetup(mock);
    const own = address('so-own');
    const other = address('so-other');
    const oid = unique('m-oid');
    await s.signIn(new Jar(), 'microsoft', { sub: oid, email: own, emailVerified: true });
    const ownId = String((await personOf(own))?.id);
    const otherId = await localPerson(other, true, s.auth);
    const jar = new Jar();
    const { location } = await s.signIn(jar, 'microsoft', {
      sub: oid,
      email: other,
      emailVerified: true,
    });
    expect(location).toBe('/home');
    expect(await signedInUser(s, jar)).toBe(ownId);
    expect(await accountsOf(otherId)).toEqual([]);
    expect(await sessionsOfUser(otherId)).toEqual([]);
  });
});

describe('no provider token is stored (design 2.13 rule 4)', () => {
  /**
   * The accounts of a person: the whole row and the row version PostgreSQL keeps of it. An UPDATE,
   * also one that changes no value, leaves a version with another `xmin` (the transaction that
   * wrote it) or, in the same transaction, another `cmin` (the write's number in it, from 0).
   */
  const accountVersions = (userId: string) =>
    sql(
      `select a.xmin::text as xmin, a.cmin::text as cmin, to_jsonb(a) as row
         from auth.account a where a.user_id = $1::uuid order by a.id`,
      [userId],
    );

  it('every token column of auth.account stays null across three sign-ins, and the account is never rewritten', async () => {
    const s = socialSetup(mock);
    for (const provider of ['google', 'microsoft'] as const) {
      const email = address(`so-tok-${provider}`);
      const sub = unique('sub');
      let first: Awaited<ReturnType<typeof accountVersions>> = [];
      let person: (typeof first)[number] | undefined;
      for (let i = 0; i < 3; i += 1) {
        const { location } = await s.signIn(new Jar(), provider, {
          sub,
          email,
          emailVerified: true,
        });
        expect(location).toBe('/home');
        if (i === 0) {
          const id = String((await personOf(email))?.id);
          first = await accountVersions(id);
          [person] = await sql(
            'select xmin::text as xmin, cmin::text as cmin from auth."user" where id = $1::uuid',
            [id],
          );
        }
      }
      const userId = String((await personOf(email))?.id);
      const accounts = await accountsOf(userId);
      expect(accounts).toHaveLength(1);
      for (const column of TOKEN_COLUMNS) expect(accounts[0]?.[column], column).toBeNull();
      // Not rewritten inside the first sign-in: after it the person and the account are still the
      // first and the second write of the one transaction that made them. `created_at = updated_at`
      // cannot say this: the library reads the clock once for each, so they may be a millisecond
      // apart.
      expect(person?.cmin).toBe('0');
      expect(first).toEqual([{ xmin: person?.xmin, cmin: '1', row: expect.any(Object) }]);
      // Nor by the later ones: the same version of the same row after the third.
      expect(await accountVersions(userId)).toEqual(first);
      expect(await sessionsOfUser(userId)).toHaveLength(3);
    }
  });
});

describe('stay signed in across the redirect (the step cookie)', () => {
  it('the choice of x-erp-remember at the start is the session’s at the callback, and the step cookie is spent', async () => {
    const s = socialSetup(mock);
    for (const remember of [true, false]) {
      const email = address(`so-rem-${remember}`);
      const jar = new Jar();
      const { callback, location } = await s.signIn(
        jar,
        'google',
        { sub: unique('g-sub'), email, emailVerified: true },
        { remember },
      );
      expect(location).toBe('/home');
      const userId = String((await personOf(email))?.id);
      expect((await sessionsOfUser(userId)).map((r) => r.remember)).toEqual([remember]);
      // The callback expired the step cookie it read.
      const expired = callback.headers.getSetCookie().find((c) => c.startsWith(`${stepCookie()}=`));
      expect(expired).toMatch(/Max-Age=0/i);
      expect(jar.find(stepCookie())).toBeUndefined();
    }
  });

  it('a step of the other provider carries no choice', async () => {
    const s = socialSetup(mock);
    const email = address('so-rem-other');
    const jar = new Jar();
    // The start of Microsoft with the choice, then a Google sign-in started elsewhere.
    expect(
      (await s.start(jar, { provider: 'microsoft', callbackURL: '/home' }, { remember: true }))
        .status,
    ).toBe(200);
    const other = new Jar();
    await nextIdentity(mock, 'google', {
      sub: unique('g-sub'),
      email,
      emailVerified: true,
    });
    const started = await s.start(other, { provider: 'google', callbackURL: '/home' });
    const at = await s.authorize(String((await bodyOf(started))?.url));
    // The Google callback reached with the first browser's Microsoft step (and the second's state).
    const step = jar.find(stepCookie()) as string;
    other.cookies.set(stepCookie(), step);
    const res = await s.callback(other, at);
    expect(res.headers.get('location')).toBe('/home');
    const userId = String((await personOf(email))?.id);
    expect((await sessionsOfUser(userId)).map((r) => r.remember)).toEqual([false]);
  });
});

describe('the return path of Q5.21', () => {
  const workspace = (): Promise<SeededTenant> =>
    seedTenant({ subdomain: unique('so'), plan: 'standard', users: [address('so-ws')] });

  it('a Google or Microsoft sign-in started for a workspace ends, through tenants.handoff with host and next, on that host and path (a custom domain too)', async () => {
    const s = socialSetup(mock);
    const app = testApp({ auth: s.auth });
    const t = await workspace();
    await features(t.tenantId, ['signin.methods']);
    const custom = await customDomain(t.tenantId);
    const email = Object.keys(t.users)[0] as string;
    const userId = t.users[email] as string;
    await sql('update auth."user" set email_verified = true where id = $1::uuid', [userId]);

    for (const [provider, host] of [
      ['google', t.host],
      ['microsoft', custom],
    ] as const) {
      // The tenant page's button: app.<domain>/login?workspace=<host>&method=<provider>&next=<path>.
      const options = await app
        .as(null, appHost())
        .get(`/api/signin/options?workspace=${encodeURIComponent(host)}`);
      expect(options.status).toBe(200);
      const offered = (await options.json()) as {
        methods: string[];
        workspace: { tenantId: string; host: string } | null;
        workspaceMethods: string[] | null;
      };
      expect(offered.methods).toContain(provider);
      expect(offered.workspace).toMatchObject({ tenantId: t.tenantId, host });
      expect(offered.workspaceMethods).toContain(provider);

      const jar = new Jar();
      const { location } = await s.signIn(jar, provider, {
        sub: unique(`${provider}-sub`),
        email,
        emailVerified: true,
      });
      expect(location).toBe('/home');
      expect(await signedInUser(s, jar)).toBe(userId);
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
      expect(await redeemedSession(res)).toEqual({ tenant: t.tenantId, methods: [provider] });
    }
  });

  it('a workspace that does not accept the provider answers SIGNIN_REQUIRED at the hand-off', async () => {
    const s = socialSetup(mock);
    const app = testApp({ auth: s.auth });
    const t = await workspace();
    // No `signin.methods`: the workspace accepts the emailed code only.
    const email = Object.keys(t.users)[0] as string;
    const userId = t.users[email] as string;
    await sql('update auth."user" set email_verified = true where id = $1::uuid', [userId]);
    const jar = new Jar();
    await s.signIn(jar, 'google', { sub: unique('g-sub'), email, emailVerified: true });
    const handed = await app
      .as({ cookie: jar.header(), userId, host: appHost() }, appHost())
      .call('tenants.handoff', { tenantId: t.tenantId, host: t.host, next: '/' });
    expect([handed.status, (handed.data as { data?: unknown }).data]).toEqual([
      403,
      {
        reason: 'policy',
        methods: ['email-code'],
        secondFactor: false,
        from: expect.any(String),
      },
    ]);
  });
});

describe('signup with Google (the note of T05S05)', () => {
  beforeAll(async () => {
    await ensureStandardPlan();
  });

  it('a founder signed in with Google is handed over to the new workspace, which accepts the emailed code only', async () => {
    const s = socialSetup(mock);
    const app = testApp({ auth: s.auth });
    const email = address('so-founder');
    const jar = new Jar();
    const { location } = await s.signIn(jar, 'google', {
      sub: unique('g-sub'),
      email,
      emailVerified: true,
    });
    expect(location).toBe('/home');
    const userId = await signedInUser(s, jar);
    expect((await s.sessionOf(jar))?.methods).toEqual(['google']);
    const signup = await platformApi().signup_create({
      id: newId(),
      email,
      userId,
      companyName: `Company ${unique('c')}`,
      subdomain: unique('s'),
      planKey: 'standard',
      seats: 1,
    });
    await platformApi().signup_mark_paid(signup.id);
    const tenantId = await provisionForTest(signup.id, s.auth);
    const session = { cookie: jar.header(), userId, host: appHost() };
    const status = await app.as(session, appHost()).call('signup.status', { signupId: signup.id });
    expect(status.status, JSON.stringify(status.data)).toBe(200);
    const done = status.data as { status: string; host: string; handoffUrl: string };
    expect(done.status).toBe('provisioned');
    const res = await redeem(app, done.handoffUrl, done.host);
    expect(res.status).toBe(302);
    expect(await redeemedSession(res)).toEqual({
      tenant: tenantId,
      methods: ['email-code', 'google'],
    });
    const me = await app.as({ cookie: cookieLine(res) }, done.host).call('me.get');
    expect(me.status).toBe(200);
  });
});
