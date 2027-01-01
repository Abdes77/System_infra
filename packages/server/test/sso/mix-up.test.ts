// The mix-up attack on OpenID Connect (RFC 9700 section 4.4; docs/design/part-12.md 5.4, review of the
// second merge of main into T12E). A workspace may have several connections. A member who manages
// members adds one whose identity provider is their own, sends somebody's browser to its start, and
// that provider's page sends the browser on to the honest provider, as the honest connection's client.
// The honest provider's code then comes back to the workspace while the browser's cookie names the
// attacker's connection. It must never be sent to that connection's token endpoint: whoever runs it
// would redeem the code in a sign-in of their own at the honest connection, and be that person.
import { getTenantDb } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  type SaveSsoConnection,
  type SsoConnection,
  saveSsoConnection,
} from '../../src/sso/connections.ts';
import { testApp } from '../../src/testing.ts';
import { crmWorkspace } from '../procedures/support.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import {
  authorizeOidc,
  getFrom,
  IDP,
  location,
  noCallbackYet,
  oidcCallbackOf,
  type Provider,
  registerClient,
  sessionCookie,
  sql,
  startOidc,
  startProvider,
  type Tenant,
  verifyDomain,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const ISSUER = `${IDP}/oidc/acme`;
const EVIL = 'https://evil.test';
const CLIENT_ID = 'client-mix';
const SECRET = 'the-client-secret';
const DOMAIN = `${unique('corp')}.test`;
const actor = { userId: null, staffId: null, requestId: 'mix-up-test' };

const app = testApp();
let provider: Provider;
let a: Tenant;
let acme: SsoConnection;
let evil: SsoConnection;
/** The codes that reached the token endpoint of the attacker's provider. */
let stolen: string[] = [];

const connect = (over: Partial<SaveSsoConnection>): Promise<SsoConnection> =>
  saveSsoConnection(
    getTenantDb(a.tenantId),
    actor,
    { protocol: 'oidc', name: 'Acme ID', status: 'active', ...over },
    (ids) => [...ids],
  );
const get = (path: string, cookie: string) => getFrom(app, a.host, path, { cookie });
const sessions = async () =>
  (
    await sql<{ n: number }>(
      'select count(*)::int as n from auth.session where tenant_id = $1::uuid',
      [a.tenantId],
    )
  )[0]?.n;

beforeAll(async () => {
  provider = await startProvider({ 'evil.test': ['93.184.216.35'] });
  setEgressForTests({
    check: (url, policy) => provider.egress.check(url, policy),
    // The attacker's provider: a discovery document of its own, and a token endpoint that keeps what
    // it is sent.
    request: async (req, policy) => {
      const url = new URL(req.url);
      if (url.hostname !== 'evil.test') return provider.egress.request(req, policy);
      const like = await provider.ask('GET', `${ISSUER}/.well-known/openid-configuration`);
      const json = (status: number, value: unknown) => ({
        ...like,
        status,
        body: new TextEncoder().encode(JSON.stringify(value)),
      });
      if (url.pathname === '/.well-known/openid-configuration') {
        return json(200, {
          issuer: EVIL,
          authorization_endpoint: `${EVIL}/authorize`,
          token_endpoint: `${EVIL}/token`,
          jwks_uri: `${EVIL}/jwks`,
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['RS256'],
        });
      }
      if (url.pathname === '/token') {
        const body = typeof req.body === 'string' ? req.body : new TextDecoder().decode(req.body);
        stolen.push(new URLSearchParams(body).get('code') ?? '');
        return json(400, { error: 'invalid_grant' });
      }
      return json(404, {});
    },
  });
  a = await crmWorkspace(await seedPlan(['core', 'signin.sso']));
  await verifyDomain(a, DOMAIN);
  const client = await provider.ask('POST', `${IDP}/control/oidc-client`, {
    issuer: 'acme',
    clientId: CLIENT_ID,
    clientSecret: SECRET,
    redirectUris: [noCallbackYet(a.host)],
  });
  expect(client.status).toBe(200);
  acme = await connect({ oidc: { issuer: ISSUER, clientId: CLIENT_ID, clientSecret: SECRET } });
  // The honest provider knows the address of its own connection, and no other.
  await registerClient(provider, { clientId: CLIENT_ID, clientSecret: SECRET }, [
    oidcCallbackOf(a.host, acme),
  ]);
  evil = await connect({
    name: 'Acme ID ',
    oidc: { issuer: EVIL, clientId: 'anything', clientSecret: 'anything' },
  });
}, 180_000);

afterAll(async () => {
  setEgressForTests(null);
  await provider?.close();
});

describe('two connections of one workspace', () => {
  it("a code of the honest provider never reaches another connection's token endpoint, and signs nobody in", async () => {
    const victim = {
      sub: unique('sub'),
      email: `${unique('boss')}@${DOMAIN}`,
      emailVerified: true,
    };
    const next = () =>
      provider.ask('POST', `${IDP}/control/next`, { provider: 'oidc:acme', ...victim });
    // The victim is known at the honest connection.
    await next();
    const known = await startOidc(app, a, acme);
    const first = await get(await authorizeOidc(provider, known.url), known.cookie);
    expect(sessionCookie(first)).not.toBe('');
    const before = await sessions();

    // The attacker begins a sign-in of their own at the honest connection, and stops.
    const mine = await startOidc(app, a, acme);
    // The victim's browser is sent to the start of the attacker's connection.
    const theirs = await startOidc(app, a, evil);
    expect(theirs.url.origin).toBe(EVIL);
    // Its page sends the browser on to the honest provider: the honest client, the attacker's nonce
    // and challenge, the state of the victim's browser.
    const forged = new URL(mine.url);
    forged.searchParams.set('state', theirs.url.searchParams.get('state') ?? '');
    await next();
    const back = await authorizeOidc(provider, forged);
    const answer = new URL(back, `https://${a.host}`);
    const code = answer.searchParams.get('code') ?? '';
    expect(code).not.toBe('');
    // The honest provider knows one address: that of its own connection.
    expect(answer.pathname).toBe(new URL(oidcCallbackOf(a.host, acme)).pathname);

    // The honest provider sends the victim's browser back: its cookie names the attacker's connection.
    stolen = [];
    const answered = await get(back, theirs.cookie);
    expect(location(answered)).toBe('/login?error=sso_state_invalid');
    expect(sessionCookie(answered)).toBe('');
    // The code went nowhere: not to the attacker's token endpoint, which would have kept it.
    expect(stolen).toEqual([]);
    expect(await sessions()).toBe(before);

    // Control: the token endpoint of the attacker's provider does see what its own address is sent.
    const own = await startOidc(app, a, evil);
    const query = new URLSearchParams({
      code: 'their-own',
      state: own.url.searchParams.get('state') ?? '',
    });
    const there = await get(
      `${new URL(oidcCallbackOf(a.host, evil)).pathname}?${query}`,
      own.cookie,
    );
    expect(location(there)).toBe('/login?error=sso_response_invalid');
    expect(stolen).toEqual(['their-own']);
  });

  it("an answer at the address of another connection than the cookie's asks no provider, whichever of the two it is", async () => {
    const before = await sessions();
    stolen = [];
    const honest = await startOidc(app, a, acme);
    const theirs = await startOidc(app, a, evil);
    const answerTo = (connection: SsoConnection, begun: typeof honest, id = connection.id) => {
      const query = new URLSearchParams({
        code: 'any-code',
        state: begun.url.searchParams.get('state') ?? '',
      });
      return get(`/api/sso/oidc/callback/${id}?${query}`, begun.cookie);
    };
    // The cookie of the honest connection at the attacker's address, and the other way round.
    for (const res of [await answerTo(evil, honest), await answerTo(acme, theirs)]) {
      expect(location(res)).toBe('/login?error=sso_state_invalid');
      expect(sessionCookie(res)).toBe('');
    }
    // The id as the cookie has it, letter for letter; a part more is no address at all.
    const loud = await answerTo(evil, theirs, evil.id.toUpperCase());
    expect(location(loud)).toBe('/login?error=sso_state_invalid');
    const longer = await answerTo(evil, theirs, `${evil.id}/${acme.id}`);
    expect(longer.status).toBe(404);
    expect(stolen).toEqual([]);
    expect(await sessions()).toBe(before);
  });

  it("the address without a connection is none, and the honest provider's part: it knows one address", async () => {
    const begun = await startOidc(app, a, acme);
    const res = await get(`/api/sso/oidc/callback${begun.url.search}`, begun.cookie);
    expect(res.status).toBe(404);
    expect(begun.url.searchParams.get('redirect_uri')).toBe(oidcCallbackOf(a.host, acme));
    // The provider's part of the defence, shown on the stand-in: it sends a code to a registered
    // address only, so the attacker's page cannot have it sent to the address of their connection.
    const forged = new URL(begun.url);
    forged.searchParams.set('redirect_uri', oidcCallbackOf(a.host, evil));
    const refused = await provider.ask('GET', forged.href);
    expect(refused.status).toBe(400);
  });
});
