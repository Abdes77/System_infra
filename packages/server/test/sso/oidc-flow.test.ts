// T12ES07b: a person signs in to a workspace through its OpenID Connect connection
// (docs/design/part-12.md 2.16, 2.18, 4.3, 5.4): the routes `/api/sso/start`,
// `/api/sso/oidc/callback/<connection id>` and `/api/sso/confirm`, the state cookie and `sso` of `GET /api/signin/options`. The real library,
// the real gate and one HTTPS stand-in named `idp.test`; one `testApp`. Workspaces: `a` and `b` hold
// `signin.sso`, `strict` also a policy that requires a second factor, `n` does not hold the key.
import { getTenantDb, setTenantWorkLimit } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, setTenantWorkWaitMs, withConn } from '@erp/db/testing';
import { getUserRoleIds } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { samlTestCredentials } from '../../../../tools/idp-mock/saml.mjs';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import { findOrCreateUser, isMember } from '../../src/auth/index.ts';
import { platformAppHost } from '../../src/domain.ts';
import {
  type SaveSsoConnection,
  type SsoConnection,
  saveSsoConnection,
} from '../../src/sso/connections.ts';
import { encodeSsoState, readSsoState, ssoCookie } from '../../src/sso/state.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import { crmWorkspace, ROLE_IDS } from '../procedures/support.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import {
  authorizeOidc,
  getFrom,
  IDP,
  location,
  noCallbackYet,
  oidcCallbackOf,
  type Provider,
  postConfirm,
  registerClient,
  rows,
  sessionCookie,
  setCookieOf,
  sql,
  startOidc,
  startProvider,
  type Tenant,
  userOf,
  verifyDomain,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const ISSUER = `${IDP}/oidc/acme`;
const CLIENT_ID = 'client-1';
const SECRET = 'the-client-secret';
const DOMAIN = `${unique('corp')}.test`;
const APP = platformAppHost();
const actor = { userId: null, staffId: null, requestId: 'oidc-flow-test' };

const app = testApp();
let provider: Provider;
/** The requests the product made, `<method> <address>`. */
let asked: string[] = [];
let a: Tenant;
let b: Tenant;
let strict: Tenant;
let n: Tenant;
let acme: SsoConnection;
let warnings: string[] = [];
/** Discovery documents the test answers itself, for an issuer the stand-in cannot be. */
const documents = new Map<string, Record<string, unknown>>();

// ---------- the identity provider ----------

const idp: Provider['ask'] = (...request) => provider.ask(...request);
interface Person {
  sub: string;
  email: string;
  name?: string;
  groups?: string[];
  emailVerified?: boolean;
  fault?: string;
}
/** Who signs in next at the stand-in. */
async function next(person: Person) {
  const res = await idp('POST', `${IDP}/control/next`, { provider: 'oidc:acme', ...person });
  expect(res.status).toBe(200);
}
const person = (over: Partial<Person> = {}): Person => ({
  sub: unique('sub'),
  email: `${unique('p')}@${DOMAIN}`,
  emailVerified: true,
  ...over,
});

// ---------- the workspace ----------

/** The redirect addresses the stand-in's client has: one per connection saved here. */
const redirects: string[] = [];
async function connect(t: Tenant, over: Partial<SaveSsoConnection> = {}): Promise<SsoConnection> {
  const saved = await saveSsoConnection(
    getTenantDb(t.tenantId),
    actor,
    {
      protocol: 'oidc',
      name: 'Acme ID',
      status: 'active',
      oidc: { issuer: ISSUER, clientId: CLIENT_ID, clientSecret: SECRET },
      ...over,
    },
    (ids) => [...ids],
  );
  if (saved.protocol === 'oidc') {
    redirects.push(oidcCallbackOf(t.host, saved));
    await registerClient(provider, { clientId: CLIENT_ID, clientSecret: SECRET }, redirects);
  }
  return saved;
}
const change = (t: Tenant, c: SsoConnection, over: Partial<SaveSsoConnection>) =>
  saveSsoConnection(
    getTenantDb(t.tenantId),
    actor,
    { id: c.id, version: c.version, protocol: c.protocol, name: c.name, status: c.status, ...over },
    (ids) => [...ids],
  );
/** Every session that is on one of the workspaces of this file or of a person of `DOMAIN`. */
const sessionCount = async () => {
  const [row] = await sql<{ n: number }>(
    `select count(*)::int as n from auth.session s join auth."user" u on u.id = s.user_id
      where s.tenant_id = any($1::uuid[]) or u.email like $2`,
    [[a, b, strict, n].map((t) => t.tenantId), `%@${DOMAIN}`],
  );
  return row?.n;
};

// ---------- the browser ----------

const get = (host: string, path: string, cookie = '', headers: Record<string, string> = {}) =>
  getFrom(app, host, path, { ...(cookie ? { cookie } : {}), ...headers });
const start = (t: Tenant = a, connection = acme, to?: string) => startOidc(app, t, connection, to);
const authorize = (url: URL) => authorizeOidc(provider, url);
/** The whole way: start, provider, callback. */
async function signIn(who: Person, t: Tenant = a, connection = acme, to?: string) {
  await next(who);
  const { url, cookie } = await start(t, connection, to);
  return get(t.host, await authorize(url), cookie);
}
const confirm = (t: Tenant, body: unknown, origin?: string) => postConfirm(app, t, body, origin);

/** `run` ends at the sign-in page with `code`, without a session cookie or a session row. */
async function refused(code: string, run: () => Promise<Response>) {
  const before = await sessionCount();
  const res = await run();
  expect(res.status).toBe(302);
  expect(location(res)).toBe(`/login?error=${code}`);
  expect(setCookieOf(res, 'session_token')).toEqual([]);
  expect(await sessionCount()).toBe(before);
}

beforeAll(async () => {
  // `gone.test` resolves to a private address, which the gate refuses.
  provider = await startProvider({ 'gone.test': ['10.0.0.7'] });
  setEgressForTests({
    check: (url, policy) => provider.egress.check(url, policy),
    request: async (req, policy) => {
      asked.push(`${req.method} ${req.url}`);
      const document = documents.get(req.url);
      if (!document) return provider.egress.request(req, policy);
      const answer = await idp('GET', `${ISSUER}/.well-known/openid-configuration`);
      return { ...answer, body: new TextEncoder().encode(JSON.stringify(document)) };
    },
  });
  const [sso, policy, none] = await Promise.all([
    seedPlan(['core', 'signin.sso']),
    seedPlan(['core', 'signin.sso', 'signin.policy', 'signin.methods']),
    seedPlan(['core']),
  ]);
  const seeded = (plan: string) =>
    seedTenant({ subdomain: unique('oidc'), plan, users: [`${unique('owner')}@example.test`] });
  [a, b, strict, n] = await Promise.all([
    crmWorkspace(sso),
    seeded(sso),
    seeded(policy),
    seeded(none),
  ]);
  const client = await idp('POST', `${IDP}/control/oidc-client`, {
    issuer: 'acme',
    clientId: CLIENT_ID,
    clientSecret: SECRET,
    // Each connection's own address follows when it is saved (`connect`).
    redirectUris: [noCallbackYet(a.host)],
  });
  expect(client.status).toBe(200);
  await Promise.all([a, b, strict].map((t) => verifyDomain(t, DOMAIN)));
  acme = await connect(a, { defaultRoleIds: [ROLE_IDS.viewer] });
  vi.spyOn(console, 'warn').mockImplementation((...args) => void warnings.push(args.join(' ')));
}, 180_000);

afterEach(() => {
  asked = [];
  warnings = [];
  vi.unstubAllEnvs();
});

afterAll(async () => {
  vi.restoreAllMocks();
  setEgressForTests(null);
  await provider.close();
}, 30_000);

describe('signing in', () => {
  it('start: PKCE, state and nonce at the provider, a signed host-only cookie for ten minutes', async () => {
    const { res, url, setCookie, cookie } = await start(a, acme, '/deals');
    expect(`${url.origin}${url.pathname}`).toBe(`${ISSUER}/authorize`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: CLIENT_ID,
      response_type: 'code',
      scope: 'openid email profile',
      redirect_uri: oidcCallbackOf(a.host, acme),
      code_challenge: expect.stringMatching(/^[\w-]{43}$/),
      code_challenge_method: 'S256',
      state: expect.stringMatching(/^[\w-]{43}$/),
      nonce: expect.stringMatching(/^[\w-]{43}$/),
    });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(setCookie.split('; ').slice(1).sort()).toEqual(
      ['HttpOnly', 'Max-Age=600', 'Path=/', 'SameSite=Lax', 'Secure'].sort(),
    );
    const state = readSsoState(cookie, a.host);
    expect(state).toMatchObject({
      connectionId: acme.id,
      version: acme.version,
      host: a.host,
      state: url.searchParams.get('state'),
      nonce: url.searchParams.get('nonce'),
      next: '/deals',
    });
    const seconds = (state?.exp ?? 0) - Date.now() / 1000;
    expect(seconds).toBeGreaterThan(580);
    expect(seconds).toBeLessThanOrEqual(600);
    // Every start has values of its own.
    const again = await start();
    for (const name of ['state', 'nonce', 'code_challenge']) {
      expect(again.url.searchParams.get(name)).not.toBe(url.searchParams.get(name));
    }
  });

  it('a new person becomes a member with the default roles and gets a session {sso} of this host', async () => {
    const who = person({ name: 'Ada Example', groups: ['staff'], emailVerified: true });
    const res = await signIn(who, a, acme, '/deals?view=open');
    expect(res.status).toBe(302);
    expect(location(res)).toBe('/deals?view=open');
    expect(res.headers.get('cache-control')).toBe('no-store');
    // Every request went through the gate: both discoveries, the code, the keys.
    expect(asked).toEqual([
      `GET ${ISSUER}/.well-known/openid-configuration`,
      `GET ${ISSUER}/.well-known/openid-configuration`,
      `POST ${ISSUER}/token`,
      `GET ${ISSUER}/jwks`,
    ]);
    const [cleared = ''] = setCookieOf(res, ssoCookie('oidc').name);
    expect(cleared).toMatch(/^__Host-erp\.sso_state=;.*Max-Age=0/);
    expect(cleared).toContain('Path=/');

    const user = await userOf(who.email);
    if (!user) throw new Error('no person was made');
    expect(user).toMatchObject({ name: 'Ada Example', email_verified: true });
    expect(await isMember(a.tenantId, user.id)).toBe(true);
    expect(await getUserRoleIds(getTenantDb(a.tenantId), user.id)).toEqual([ROLE_IDS.viewer]);
    expect(
      await sql(
        'select tenant_id::text, host, methods, pending from auth.session where user_id = $1::uuid',
        [user.id],
      ),
    ).toEqual([{ tenant_id: a.tenantId, host: a.host, methods: ['sso'], pending: null }]);

    // The session is for this host only.
    const cookie = sessionCookie(res);
    expect(setCookieOf(res, 'session_token')[0]).not.toMatch(/domain=/i);
    expect((await app.as({ cookie }, a.host).call('me.get')).status).toBe(200);
    expect((await app.as({ cookie }, b.host).call('me.get')).status).toBe(401);
    expect((await app.as({ cookie }, APP).call('tenants.mine')).status).toBe(401);
  });

  it('a second sign-in in the same browser joins the first (SR-6)', async () => {
    const who = person();
    const first = await signIn(who);
    const named = first.headers.getSetCookie().filter((c) => c.startsWith('__Host-erp.browser='));
    expect(named).toHaveLength(1);
    await next(who);
    const { url, cookie } = await start();
    const browser = named[0]?.split(';')[0];
    await get(a.host, await authorize(url), `${cookie}; ${browser}`);
    const user = await userOf(who.email);
    const rows = await sql<{ browser_id: string }>(
      'select browser_id from auth.session where user_id = $1::uuid',
      [user?.id],
    );
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.browser_id)).size).toBe(1);
  });

  it('a known identity is the same person, whatever address the provider sends now', async () => {
    const who = person();
    expect(location(await signIn(who))).toBe('/');
    const user = await userOf(who.email);
    const moved = { ...who, email: `${unique('moved')}@${DOMAIN}`, name: 'Another Name' };
    const res = await signIn(moved);
    expect(location(res)).toBe('/');
    expect(sessionCookie(res)).not.toBe('');
    expect(await userOf(moved.email)).toBeUndefined();
    expect(await userOf(who.email)).toEqual(user);
    const [count] = await sql<{ n: number }>(
      'select count(*)::int as n from auth.session where user_id = $1::uuid',
      [user?.id],
    );
    expect(count?.n).toBe(2);
  });

  it('claims are taken under the names of the connection', async () => {
    // Another claim than `email` is proved by nothing the provider says: the statement stands for it.
    const c = await connect(a, {
      name: 'Mapped',
      claimMap: { email: 'name', name: 'sub' },
      oidc: { issuer: ISSUER, clientId: CLIENT_ID, clientSecret: SECRET, companyOnly: true },
    });
    const email = `${unique('upn')}@${DOMAIN}`;
    const who = person({ sub: unique('Subject'), name: email, emailVerified: false });
    const res = await signIn(who, a, c);
    expect(location(res)).toBe('/');
    expect((await userOf(email))?.name).toBe(who.sub);
    expect(await userOf(who.email)).toBeUndefined();
  });

  it('a workspace that requires a second factor gets a full session: the provider owns that step', async () => {
    vi.stubEnv('SIGNIN_METHODS', 'totp');
    await rows(
      strict,
      `insert into tenant.signin_policy
         (tenant_id, methods, second_factor, idle_minutes, remember_idle_days, absolute_hours)
       values ($1::uuid, '{email-code}', 'required', 60, 7, 48)`,
    );
    const options = await get(strict.host, '/api/signin/options');
    expect(await options.json()).toMatchObject({ secondFactor: 'required' });
    const who = person();
    const res = await signIn(who, strict, await connect(strict));
    expect(location(res)).toBe('/');
    const user = await userOf(who.email);
    expect(
      await sql('select methods, pending from auth.session where user_id = $1::uuid', [user?.id]),
    ).toEqual([{ methods: ['sso'], pending: null }]);
    const me = await app.as({ cookie: sessionCookie(res) }, strict.host).call('me.get');
    expect(me.status).toBe(200);
  });

  it.each([
    ['/deals/1?tab=files#x', '/deals/1?tab=files#x'],
    ['//evil.example', '/'],
    ['https://evil.example/', '/'],
    ['/\\evil.example', '/'],
    ['deals', '/'],
    [`/${'x'.repeat(600)}`, '/'],
  ])('next %s leads to %s', async (to, expected) => {
    const { cookie } = await start(a, acme, to);
    expect(readSsoState(cookie, a.host)?.next).toBe(expected);
  });
});

describe('an address of an existing person', () => {
  /** A sign-in that ends at the confirm page: the link and the mailed code. */
  async function pending(to?: string) {
    const who = person();
    const userId = await findOrCreateUser(who.email);
    const before = await sessionCount();
    const res = await signIn(who, a, acme, to);
    expect(res.status).toBe(302);
    expect(sessionCookie(res)).toBe('');
    expect(await sessionCount()).toBe(before);
    const page = new URL(location(res), `https://${a.host}`);
    expect(page.pathname).toBe('/sso-confirm');
    await afterAnswerDone();
    const mails = await readFakeInbox(who.email);
    expect(mails).toHaveLength(1);
    const code = /\b\d{6}\b/.exec(mails[0]?.subject ?? '')?.[0] ?? '';
    expect(code).not.toBe('');
    return { who, userId, id: page.searchParams.get('id') ?? '', code, page };
  }

  it('gets a session only after the mailed code; the identity is known from then on', async () => {
    const { who, userId, id, code, page } = await pending('/deals');
    expect([...page.searchParams.keys()]).toEqual(['id', 'next']);
    const before = await sessionCount();
    const wrong = await confirm(a, { id, code: code === '000000' ? '000001' : '000000' });
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toEqual({ code: 'sso_code_invalid' });
    for (const body of [null, {}, { id }, { id: 1, code }, { id: newId(), code }, 'text']) {
      expect((await confirm(a, body)).status).toBe(400);
    }
    // The link is of this workspace, and the call comes from its own page.
    await connect(b);
    expect((await confirm(b, { id, code })).status).toBe(400);
    expect((await confirm(a, { id, code }, 'https://evil.example')).status).toBe(403);
    expect(await sessionCount()).toBe(before);

    const res = await confirm(a, { id, code, next: page.searchParams.get('next') });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ next: '/deals' });
    expect(res.headers.get('cache-control')).toBe('no-store');
    const me = await app.as({ cookie: sessionCookie(res) }, a.host).call('me.get');
    expect(me).toMatchObject({ status: 200, data: { user: { id: userId } } });
    // Used once.
    expect((await confirm(a, { id, code })).status).toBe(400);
    expect(sessionCookie(await signIn(who))).not.toBe('');
  });

  it('the page gets no next for /, and next is checked again', async () => {
    const { id, code, page } = await pending();
    expect([...page.searchParams.keys()]).toEqual(['id']);
    const res = await confirm(a, { id, code, next: '//evil.example' });
    expect(await res.json()).toEqual({ next: '/' });
  });

  it('a right code of a person the connection does not add gives no session', async () => {
    const c = await connect(a, { name: 'Members only', jit: false });
    const who = person();
    await findOrCreateUser(who.email);
    const res = await signIn(who, a, c);
    const id = new URL(location(res), 'https://x.test').searchParams.get('id');
    await afterAnswerDone();
    const [mail] = await readFakeInbox(who.email);
    const before = await sessionCount();
    const answer = await confirm(a, { id, code: /\b\d{6}\b/.exec(mail?.subject ?? '')?.[0] });
    expect(answer.status).toBe(403);
    expect(await answer.json()).toEqual({ code: 'sso_not_member' });
    expect(sessionCookie(answer)).toBe('');
    expect(await sessionCount()).toBe(before);
  });
});

describe('refusals', () => {
  it('an address outside the verified domains, or one the provider calls unverified; nobody is made', async () => {
    const other = person({ email: `${unique('p')}@${unique('other')}.test` });
    await refused('sso_domain_not_verified', () => signIn(other));
    expect(await userOf(other.email)).toBeUndefined();
    const unproven = person({ emailVerified: false });
    await refused('sso_email_unproven', () => signIn(unproven));
    // Also where the connection names the claim itself.
    const named = await connect(a, { name: 'Named', claimMap: { email: 'email' } });
    await refused('sso_email_unproven', () => signIn(unproven, a, named));
    expect(await userOf(unproven.email)).toBeUndefined();
  });

  it('a person the connection does not add', async () => {
    const c = await connect(a, { name: 'No newcomers', jit: false });
    await refused('sso_not_member', () => signIn(person(), a, c));
  });

  it.each([
    ['nonce', /"nonce"/],
    ['audience', /"aud"/],
    ['issuer', /"iss"/],
    ['expired', /"exp"/],
    ['signature', /signature/],
  ])('an ID token with a wrong %s', async (fault, reason) => {
    const who = person({ fault });
    await refused('sso_response_invalid', () => signIn(who));
    // For its own reason, and without the person in the log line.
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(reason);
    expect(warnings[0]).not.toContain(who.email);
    expect(await userOf(who.email)).toBeUndefined();
  });

  it("Microsoft's address for every directory: any directory's admin could name an address of ours", async () => {
    const issuer = 'https://login.microsoftonline.com/common/v2.0';
    const at = `${IDP}/microsoft/common`;
    documents.set(`${issuer}/.well-known/openid-configuration`, {
      issuer: `${IDP}/microsoft/{tenantid}/v2.0`,
      authorization_endpoint: `${at}/oauth2/v2.0/authorize`,
      token_endpoint: `${at}/oauth2/v2.0/token`,
      jwks_uri: `${at}/discovery/v2.0/keys`,
      id_token_signing_alg_values_supported: ['RS256'],
    });
    const c = await connect(a, { name: 'Any directory' });
    const oidc = { issuer, clientId: CLIENT_ID, clientSecret: SECRET };
    await expect(change(a, c, { oidc })).rejects.toMatchObject({
      issues: [{ path: 'oidc.issuer', code: 'oidc_discovery_failed' }],
    });
    // Stored all the same: neither the start nor an answer already on its way signs anyone in.
    await rows(
      a,
      `update tenant.sso_connections set oidc_issuer = $3
        where tenant_id = $1::uuid and id = $2::uuid`,
      [c.id, issuer],
    );
    await refused('sso_provider_unavailable', () =>
      get(a.host, `/api/sso/start?connection=${c.id}`),
    );
    const who = { ...person(), tid: '99999999-0000-4000-8000-000000000000' };
    const set = await idp('POST', `${IDP}/control/next`, { provider: 'microsoft', ...who });
    expect(set.status).toBe(200);
    const { url, cookie } = await start();
    const own = readSsoState(cookie, a.host);
    if (!own) throw new Error('no state');
    const to = new URL(`${at}/oauth2/v2.0/authorize${url.search}`);
    // The answer comes to the address of that connection, as its own start would have asked for.
    to.searchParams.set('redirect_uri', oidcCallbackOf(a.host, c));
    const theirs = encodeSsoState({ ...own, connectionId: c.id, version: c.version });
    const path = await authorize(to);
    await refused('sso_provider_unavailable', () =>
      get(a.host, path, `${ssoCookie('oidc').name}=${theirs}`),
    );
    expect(await userOf(who.email)).toBeUndefined();
  });

  it('a state that is not the one of the cookie: the provider is not asked', async () => {
    await next(person());
    const { url, cookie } = await start();
    const back = new URL(await authorize(url), `https://${a.host}`);
    asked = [];
    for (const change of [
      (q: URLSearchParams) => q.set('state', 'another-state'),
      (q: URLSearchParams) => q.delete('state'),
    ]) {
      const wrong = new URL(back);
      change(wrong.searchParams);
      await refused('sso_state_invalid', () =>
        get(a.host, `${wrong.pathname}${wrong.search}`, cookie),
      );
    }
    expect(asked).toEqual([]);
  });

  it('a state cookie that is missing, altered, expired, of another host or of another connection', async () => {
    await next(person());
    const { url, cookie } = await start();
    const path = await authorize(url);
    const own = readSsoState(cookie, a.host);
    if (!own) throw new Error('no state');
    asked = [];
    const as = (value: string) => `${ssoCookie('oidc').name}=${value}`;
    const [version, payload, signature] = cookie
      .slice(ssoCookie('oidc').name.length + 1)
      .split('.');
    const forged = Buffer.from(JSON.stringify({ ...own, next: '/x' })).toString('base64url');
    const { codeVerifier: _verifier, ...withoutVerifier } = own;
    const cookies: Record<string, string> = {
      missing: '',
      altered: as(`${version}.${forged}.${signature}`),
      unsigned: as(`${version}.${payload}.`),
      expired: as(encodeSsoState({ ...own, exp: Math.floor(Date.now() / 1000) - 1 })),
      'without a verifier': as(encodeSsoState(withoutVerifier)),
      // Sealed by this server for another host.
      'of another host': as(encodeSsoState({ ...own, host: b.host })),
      // Sealed for another sign-in of this host.
      'of another connection': (await start(a, await connect(a, { name: 'Other' }))).cookie,
    };
    asked = [];
    for (const value of Object.values(cookies)) {
      await refused('sso_state_invalid', () => get(a.host, path, value));
    }
    // A state begun at A and carried to B's host.
    await refused('sso_state_invalid', () => get(b.host, path, cookie));
    expect(asked).toEqual([]);
    // Another verifier: the provider refuses the code, which is then used up.
    const other = as(encodeSsoState({ ...own, codeVerifier: 'v'.repeat(43) }));
    await refused('sso_response_invalid', () => get(a.host, path, other));
    await refused('sso_response_invalid', () => get(a.host, path, cookie));
  });

  it('a callback used a second time', async () => {
    await next(person());
    const { url, cookie } = await start();
    const path = await authorize(url);
    expect(location(await get(a.host, path, cookie))).toBe('/');
    await refused('sso_response_invalid', () => get(a.host, path, cookie));
  });

  it("the provider's own refusal: the code only, nothing of its text", async () => {
    const { url, cookie } = await start();
    const query = new URLSearchParams({
      error: 'access_denied',
      error_description: 'some text',
      state: url.searchParams.get('state') ?? '',
    });
    await refused('sso_response_invalid', () =>
      get(a.host, `/api/sso/oidc/callback/${acme.id}?${query}`, cookie),
    );
  });

  it.each([
    ['switched off', { status: 'disabled' as const }],
    ['changed', { name: 'Renamed' }],
  ])('a connection %s since the start', async (_name, over) => {
    const c = await connect(a, { name: 'Short-lived' });
    const who = person();
    await next(who);
    const { url, cookie } = await start(a, c);
    const path = await authorize(url);
    await change(a, c, over);
    asked = [];
    await refused('sso_connection_changed', () => get(a.host, path, cookie));
    expect(asked).toEqual([]);
    expect(await userOf(who.email)).toBeUndefined();
  });

  it("the tenant's cap on database work: 429 TENANT_BUSY as everywhere, not a refused sign-in", async () => {
    const who = person();
    await next(who);
    const { url, cookie } = await start();
    const callback = await authorize(url);
    const before = await sessionCount();
    let release: () => void = () => {};
    const until = new Promise<void>((resolve) => {
      release = resolve;
    });
    let begun: () => void = () => {};
    const started = new Promise<void>((resolve) => {
      begun = resolve;
    });
    setTenantWorkWaitMs(50);
    setTenantWorkLimit(a.tenantId, { max: 1, enforce: true });
    const held = getTenantDb(a.tenantId).read(async () => {
      begun();
      await until;
    });
    let res: Response;
    try {
      await started;
      res = await get(a.host, callback, cookie);
    } finally {
      release();
      await held;
      setTenantWorkLimit(a.tenantId, { max: 4, enforce: false });
      setTenantWorkWaitMs(null);
    }
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('1');
    expect(await res.json()).toMatchObject({ json: { code: 'TENANT_BUSY' } });
    expect(setCookieOf(res, 'session_token')).toEqual([]);
    expect(await sessionCount()).toBe(before);
    // The answer was not read, so the same one signs the person in once a place is free.
    expect(location(await get(a.host, callback, cookie))).toBe('/');
  });

  it('a provider that cannot be reached', async () => {
    const c = await connect(a, { name: 'Gone' });
    await rows(
      a,
      `update tenant.sso_connections set oidc_issuer = 'https://gone.test/oidc/acme'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [c.id],
    );
    await refused('sso_provider_unavailable', () =>
      get(a.host, `/api/sso/start?connection=${c.id}`),
    );
  });
});

describe('where the routes exist', () => {
  const everywhere404 = async (host: string, connection: string, headers = {}) => {
    for (const path of [
      `/api/sso/start?connection=${connection}`,
      `/api/sso/oidc/callback/${connection}?x=1`,
    ]) {
      const res = await get(host, path, '', headers);
      expect(res.status, path).toBe(404);
      expect(res.headers.getSetCookie()).toEqual([]);
    }
    const res = await app.fetch(
      new Request(`https://${host}/api/sso/confirm`, { method: 'POST', body: '{}', headers }),
    );
    expect(res.status).toBe(404);
  };

  it('404 on the platform address, also as the preview of a workspace, and without the feature', async () => {
    await everywhere404(APP, acme.id);
    await everywhere404(APP, acme.id, { 'x-tenant': a.host.split('.')[0] });
    await everywhere404(n.host, (await connect(n)).id);
    expect(asked.filter((call) => !call.includes('.well-known'))).toEqual([]);
  });

  it('404 for a workspace another process closed while the host stage still keeps its hostname', async () => {
    const shut = await seedTenant({
      subdomain: unique('oidc'),
      plan: await seedPlan(['core', 'signin.sso']),
      users: [`${unique('owner')}@example.test`],
    });
    const connection = await connect(shut);
    await start(shut, connection);
    await withConn('migrator', 'platform', (c) =>
      c.query("update platform.tenants set status = 'closed' where id = $1", [shut.tenantId]),
    );
    await everywhere404(shut.host, connection.id);
  });

  it('start: 404 for a connection that is not an active one of this workspace', async () => {
    const theirs = await connect(b, { name: 'Of B' });
    const draft = await connect(a, { name: 'Draft', status: 'draft' });
    const off = await change(a, await connect(a, { name: 'Off' }), { status: 'disabled' });
    asked = [];
    const bodies = new Set<string>();
    for (const id of [theirs.id, draft.id, off.id, newId(), 'no-id', '']) {
      const res = await get(a.host, `/api/sso/start?connection=${id}`);
      expect(res.status, id).toBe(404);
      bodies.add(await res.text());
    }
    expect(bodies.size).toBe(1);
    expect((await get(a.host, '/api/sso/start')).status).toBe(404);
    expect(asked).toEqual([]);
  });

  it('GET /api/signin/options lists the active connections of its own workspace only', async () => {
    const options = async (host: string, query = '', headers = {}) => {
      const res = await get(host, `/api/signin/options${query}`, '', headers);
      expect(res.status).toBe(200);
      return ((await res.json()) as { sso: unknown }).sso;
    };
    const t = await seedTenant({
      subdomain: unique('opts'),
      plan: await seedPlan(['core', 'signin.sso']),
      users: [`${unique('owner')}@example.test`],
    });
    await connect(t, { name: 'Draft', status: 'draft' });
    expect(await options(t.host)).toEqual([]);
    const oidc = await connect(t, { name: 'Main' });
    const saml = await connect(t, {
      name: 'Old',
      protocol: 'saml',
      oidc: undefined,
      saml: {
        entityId: 'urn:old',
        ssoUrl: `${IDP}/saml/sso`,
        certificates: [samlTestCredentials().certificate],
      },
    });
    expect(await options(t.host, `?workspace=${a.host}`)).toEqual([
      { id: oidc.id, name: 'Main', protocol: 'oidc' },
      { id: saml.id, name: 'Old', protocol: 'saml' },
    ]);
    expect(await options(n.host)).toEqual([]);
    expect(await options(APP)).toEqual([]);
    expect(await options(APP, `?workspace=${t.host}`)).toEqual([]);
    expect(await options(APP, '', { 'x-tenant': t.host.split('.')[0] })).toEqual([]);
  });
});
