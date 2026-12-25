// The `google_business` connector (autobuild/SPEC.md Q41.1541, Q41.2301, Q41.2302, step TADQS03b)
// against the fake of Google's hosts, behind the real gate: the sign-in through both hops, the three
// requests byte for byte, every case of the step, and what a removal and the renewal job do. The
// addresses, scope and paths below are written from the spec, not from the code under test.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Actor, JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { readLocation } from '../../src/advertising/business-profile/facts.ts';
import {
  callConnector,
  createConnection,
  getConnector,
  googleAds,
  googleBusiness,
  OAUTH_CALLBACK_PATH,
  OAUTH_FINISH_PATH,
  oauthRedirectUri,
  readConnection,
  readOAuthStatus,
  storeTokens,
} from '../../src/connectors/index.ts';
import { REQUEST_TIMEOUT_MS } from '../../src/connectors/types/google-business.ts';
import { platformAppHost } from '../../src/domain.ts';
import { refreshOAuthConnections } from '../../src/jobs/connections-oauth-refresh.ts';
import { testApp } from '../../src/testing.ts';
import {
  answerById,
  type ConnectorAttack,
  casesOf,
  type Operation,
} from '../advertising/business-profile/cases/cases.ts';
import {
  BUSINESS_FEATURES,
  connectBusinessProfile,
  type FakeGoogle,
  startFakeGoogle,
} from '../advertising/business-profile/fake-google.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';

const SCOPE = 'https://www.googleapis.com/auth/business.manage';
const HOSTS = [
  'mybusinessbusinessinformation.googleapis.com',
  'mybusinessaccountmanagement.googleapis.com',
  'oauth2.googleapis.com',
  'accounts.google.com',
];
const FEATURES = [...BUSINESS_FEATURES, 'advertising.google'];
const LOCATION = '4711000000000000001';
const LIST_MASK = 'name,title,storefrontAddress,metadata';
const READ_MASK =
  'name,languageCode,title,categories,storefrontAddress,serviceArea,phoneNumbers,websiteUri,regularHours,serviceItems,profile,openInfo,metadata';

const cases: readonly ConnectorAttack[] = casesOf('TADQS03b');
type CallCase = ConnectorAttack & { given: { operation: Operation } };
const isCall = (c: ConnectorAttack): c is CallCase => 'operation' in c.given;

const app = testApp();
let google: FakeGoogle;
let ws: Workspace;
let actor: Actor;
/** Signed in by the test of both hops; the other tests call `connectionId`. */
let fresh: string;
let connectionId: string;

const admin = () => app.as(ws.members.admin.session, ws.host);
const call = (operation: string, input: JsonObject, id = connectionId) =>
  callConnector(ws.db, actor, {
    connectionId: id,
    operation,
    input,
    source: 'schedule',
    features: FEATURES,
  });
/** The requests as Google got them: method, host and target. */
const sent = () =>
  google.vendor.requests.map((r) => `${r.method} https://${r.headers.host}${r.url}`);

async function addConnection(connector: string): Promise<string> {
  const id = newId();
  await createConnection(
    ws.db,
    actor,
    { id, key: `c_${id.replaceAll('-', '').slice(-10)}`, name: 'Sign-in', connector, settings: {} },
    { features: FEATURES },
  );
  return id;
}

beforeAll(async () => {
  google = await startFakeGoogle();
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, Object.fromEntries(FEATURES.map((key) => [key, true])));
  actor = { userId: ws.members.admin.userId, staffId: null, requestId: 'tadqs03b' };
  google.vendor.stubClientEnv(googleBusiness);
  fresh = await addConnection('google_business');
  connectionId = (await connectBusinessProfile(ws.db, actor, google)).connectionId;
}, 120_000);

beforeEach(() => {
  google.clear();
  setEgressForTests(google.vendor.gate);
  google.vendor.stubClientEnv(googleBusiness);
  google.vendor.stubClientEnv(googleAds);
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  setEgressForTests(null);
  await google?.close();
});

describe('the connector', () => {
  it('is that of the spec: hosts in their order, one scope, no revocation', () => {
    expect(getConnector('google_business')).toBe(googleBusiness);
    const { operations, ...rest } = googleBusiness;
    expect(rest).toStrictEqual({
      key: 'google_business',
      feature: 'advertising.business_profile',
      nameKey: 'connectors:google_business.name',
      hosts: { fixed: HOSTS },
      settings: [],
      secrets: [],
      oauth: {
        flow: 'code',
        authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
        tokenUrl: 'https://oauth2.googleapis.com/token',
        scopes: [SCOPE],
        extraParams: { access_type: 'offline', prompt: 'consent' },
        clientIdEnv: 'OAUTH_GOOGLE_BUSINESS_ID',
        clientSecretEnv: 'OAUTH_GOOGLE_BUSINESS_SECRET',
        clientAuth: 'body',
      },
      test: { operation: 'list_accounts', input: {} },
    });
    expect(operations.map((op) => op.key)).toEqual([
      'list_accounts',
      'list_locations',
      'get_location',
    ]);
  });

  it('has three operations that only read, internal, with no output and no rows', () => {
    const input: Record<string, JsonObject> = {
      list_locations: { account: '1' },
      get_location: { location: '1' },
    };
    for (const op of googleBusiness.operations) {
      expect(op.internal, op.key).toBe(true);
      expect(op.output, op.key).toEqual([]);
      // With `rows` a data source could tell a closed operation from a missing one.
      expect(op, op.key).not.toHaveProperty('rows');
      const request = op.build({ host: HOSTS[0] as string, settings: {} }, input[op.key] ?? {});
      expect(request.method, op.key).toBe('GET');
      expect(request.body, op.key).toBeUndefined();
      expect(request.policy, op.key).toStrictEqual({ timeoutMs: REQUEST_TIMEOUT_MS });
    }
    expect(REQUEST_TIMEOUT_MS).toBe(5_000);
  });

  it('is shown without its operations, and its texts say how to remove the app at Google', async () => {
    const res = await answer<{ types: { key: string; enabled: boolean; operations: unknown[] }[] }>(
      admin().call('connections.types'),
    );
    expect(res.data.types.find((t) => t.key === 'google_business')).toMatchObject({
      enabled: true,
      operations: [],
    });
    const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
    expect(en.connectors.google_business.name).toBe('Google Business Profile');
    expect(en.connectors.google_business.removeAtGoogle).toMatch(
      /myaccount\.google\.com\/linkedapps.*ends every other connection of that person/,
    );
  });
});

describe('the sign-in', () => {
  const start = () =>
    answer<{ url: string }>(admin().call('connections.oauth.start', { connectionId: fresh }));

  it.each(['OAUTH_GOOGLE_BUSINESS_ID', 'OAUTH_GOOGLE_BUSINESS_SECRET'])(
    'without %s: oauth_not_configured, and nothing is sent',
    async (name) => {
      // Signed in while both were set; its token must be renewed before the next call.
      const { connectionId: ending } = await signedIn(30_000);
      vi.stubEnv(name, undefined);
      const res = await start();
      expect(res.status).toBe(422);
      expect(JSON.stringify(res.data)).toContain('oauth_not_configured');
      expect(await call('list_accounts', {}, ending)).toMatchObject({
        ok: false,
        code: 'oauth_not_configured',
      });
      expect(sent()).toEqual([]);
    },
  );

  it('goes through both hops with PKCE and exactly one scope', async () => {
    const redirectUri = oauthRedirectUri() as string;
    const started = await start();
    expect(started.status, JSON.stringify(started.data)).toBe(200);
    const url = new URL(started.data.url);
    expect(`${url.origin}${url.pathname}`).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    const query = Object.fromEntries(url.searchParams);
    expect(query).toStrictEqual({
      response_type: 'code',
      client_id: google.vendor.clientId,
      redirect_uri: redirectUri,
      scope: SCOPE,
      access_type: 'offline',
      prompt: 'consent',
      state: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      code_challenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      code_challenge_method: 'S256',
    });

    const code = google.vendor.issueCode(query.code_challenge as string);
    const back = new URLSearchParams({ state: query.state as string, code });
    const forward = await app.as(null, platformAppHost()).get(`${OAUTH_CALLBACK_PATH}?${back}`);
    expect(forward.status).toBe(302);
    const to = new URL(forward.headers.get('location') ?? '');
    expect(`${to.host}${to.pathname}`).toBe(`${ws.host}${OAUTH_FINISH_PATH}`);
    const done = await admin().get(`${OAUTH_FINISH_PATH}${to.search}`);
    expect(done.headers.get('location')).toBe('/settings/connections?oauth=ok');

    expect(sent()).toEqual(['POST https://oauth2.googleapis.com/token']);
    const [request] = google.vendor.requests;
    expect(request?.headers.authorization).toBeUndefined();
    const form = Object.fromEntries(new URLSearchParams(request?.body));
    expect(form).toStrictEqual({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: expect.any(String),
      client_id: google.vendor.clientId,
      client_secret: google.vendor.clientSecret,
    });
    expect(
      createHash('sha256')
        .update(form.code_verifier as string)
        .digest('base64url'),
    ).toBe(query.code_challenge);

    expect(await readOAuthStatus(ws.db, fresh)).toMatchObject({ connected: true });
    // Its test is `list_accounts`, the one call that a person's click makes.
    google.clear();
    const tested = await answer(admin().call('connections.test', { id: fresh }));
    expect(tested.data).toMatchObject({ ok: true, status: 200 });
    expect(google.counts).toEqual({ list_accounts: 1, list_locations: 0, get_location: 0 });
  });
});

describe('the requests', () => {
  it.each([
    ['list_accounts', {}, `https://${HOSTS[1]}/v1/accounts?pageSize=20`],
    [
      'list_accounts',
      { pageToken: 'accounts-page-2' },
      `https://${HOSTS[1]}/v1/accounts?pageSize=20&pageToken=accounts-page-2`,
    ],
    [
      'list_locations',
      { account: '100000000000000000001' },
      `https://${HOSTS[0]}/v1/accounts/100000000000000000001/locations?pageSize=100&readMask=${LIST_MASK}`,
    ],
    [
      'list_locations',
      { account: '1', pageToken: 'locations-page-2' },
      `https://${HOSTS[0]}/v1/accounts/1/locations?pageSize=100&readMask=${LIST_MASK}&pageToken=locations-page-2`,
    ],
    [
      'get_location',
      { location: LOCATION },
      `https://${HOSTS[0]}/v1/locations/${LOCATION}?readMask=${READ_MASK}`,
    ],
  ])('%s with %j is byte for byte that of the spec', async (operation, input, url) => {
    await call(operation, input);
    expect(sent()).toEqual([`GET ${url}`]);
    const [request] = google.vendor.requests;
    expect(request?.body).toBe('');
    expect(google.vendor.live.access).toContain(request?.headers.authorization?.slice(7));
  });

  it.each([
    'a&readMask=*&alt=media',
    'a#fragment',
    '../../v1/locations/1',
    '//evil.example.test/',
    '%2e%2e%2f',
    'a\r\nx-http-method-override: PATCH',
    '{{secret:oauthAccessToken}}{{secret:oauthRefreshToken}}',
    'half \ud800',
  ])('the page token %j stays one value of the query', async (pageToken) => {
    await call('list_accounts', { pageToken });
    await call('list_locations', { account: '1', pageToken });
    expect(google.strays).toEqual([]);
    const value = pageToken.toWellFormed();
    expect(
      google.vendor.requests.map((r) => [r.method, r.headers.host, r.path, r.query, r.body]),
    ).toEqual([
      ['GET', HOSTS[1], '/v1/accounts', { pageSize: '20', pageToken: value }, ''],
      [
        'GET',
        HOSTS[0],
        '/v1/accounts/1/locations',
        { pageSize: '100', readMask: LIST_MASK, pageToken: value },
        '',
      ],
    ]);
    expect(google.vendor.requests.map((r) => r.headers)).not.toContainEqual(
      expect.objectContaining({ 'x-http-method-override': expect.anything() }),
    );
  });

  it.each([
    ['no id', {}],
    ['an empty id', { location: '' }],
    ['a number', { location: 1 }],
    ['a list', { location: ['1'] }],
    ['a line break behind the digits', { location: '1\n' }],
    ['digits of another script', { location: '١٢٣' }],
    ['a method for the custom verb', { location: '1:getGoogleUpdated' }],
    ['an encoded slash', { location: '1%2F..' }],
    ['a placeholder', { location: '{{secret:oauthAccessToken}}' }],
    ['a page token where there are no pages', { location: '1', pageToken: 'a' }],
  ])('%s is refused before anything is sent', async (_, input) => {
    expect(await call('get_location', input)).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(sent()).toEqual([]);
  });
});

describe('the cases', () => {
  it.each(cases.filter(isCall))('[$id] $title', async ({ given, expect: expected }) => {
    const { operation, input } = given;
    if (given.answer !== undefined) google.next({ operation, answer: given.answer });
    if (given.raw !== undefined) google.next({ operation, raw: given.raw });
    const result = await call(operation, input);

    expect(result.ok, JSON.stringify(result)).toBe(expected.ok);
    expect(google.vendor.requests).toHaveLength(expected.requests);
    if (result.ok) expect(result.output).toStrictEqual(expected.output);
    else {
      expect(result.code).toBe(expected.code);
      if (expected.detail !== undefined) expect(result.detail ?? null).toEqual(expected.detail);
      // Nothing else of the answer is in the result.
      expect(
        Object.keys(result)
          .filter((k) => k !== 'detail' && k !== 'status')
          .sort(),
      ).toEqual(['code', 'ms', 'ok', 'transient']);
    }
  });

  const removal = cases.filter((c) => !isCall(c));
  it.each(removal)('[$id] $title', async ({ given, expect: expected }) => {
    expect(given).toEqual({ act: 'connections.remove' });
    const { connectionId: id } = await signedIn();
    const ads = await adsConnection();
    const adsBefore = await readConnection(ws.db, ads);
    google.clear();

    const res = await answer<{ ok: boolean }>(admin().call('connections.remove', { id }));
    expect(res.data).toEqual({ ok: expected.ok });
    expect(sent()).toHaveLength(expected.requests);
    expect(await readConnection(ws.db, id)).toEqual(expected.connection);
    expect(await readConnection(ws.db, ads)).toEqual(adsBefore);

    // The same fake does see the revocation of a connector that has one.
    await answer(admin().call('connections.remove', { id: ads }));
    expect(sent()).toEqual(['POST https://oauth2.googleapis.com/revoke']);
  });
});

describe('the answers without a case', () => {
  it('a location is what facts.ts makes of it', async () => {
    google.next({ operation: 'get_location', answer: 'location-full' });
    const result = await call('get_location', { location: LOCATION });
    expect(result).toMatchObject({ ok: true });
    if (result.ok)
      expect(result.output).toStrictEqual(readLocation(answerById('location-full').body));
  });

  it('titles and cities are cleaned and cut, and members of another type count as missing', async () => {
    google.next({
      operation: 'list_locations',
      status: 200,
      body: {
        locations: [
          {
            name: 'locations/1',
            title: `Harbour\u202e\n${'b'.repeat(200)}`,
            storefrontAddress: { locality: 'c'.repeat(61) },
            metadata: { hasVoiceOfMerchant: 'true' },
          },
          { name: 'locations/2', title: 7, storefrontAddress: 'Main Street', metadata: null },
        ],
        nextPageToken: 5,
      },
    });
    expect(await call('list_locations', { account: '1' })).toMatchObject({
      output: {
        locations: [
          { id: '1', title: `Harbour ${'b'.repeat(92)}`, city: 'c'.repeat(60), verified: false },
          { id: '2', title: '', city: null, verified: false },
        ],
        next: null,
      },
    });
  });

  it.each([
    ['list_locations', { account: '1' }, '[]'],
    ['list_locations', { account: '1' }, '{"locations":null}'],
    ['list_locations', { account: '1' }, '{"locations":[null]}'],
    ['list_locations', { account: '1' }, `{"locations":[{"name":"locations/${'1'.repeat(26)}"}]}`],
    ['list_accounts', {}, '{"accounts":[]}'],
    ['list_accounts', {}, '{"accounts":[{"name":"locations/1"}]}'],
    ['get_location', { location: '1' }, '[]'],
    ['get_location', { location: '1' }, '<html></html>'],
  ] as const)('%s %j refuses %s', async (operation, input, raw) => {
    google.next({ operation, raw });
    const { ms: _, ...result } = await call(operation, input);
    expect(result).toEqual({ ok: false, code: 'invalid_answer', transient: false });
  });

  it('a redirect of Google is not followed', async () => {
    // To a place on the same host that would answer: only not following it ends in one request.
    const location = `https://${HOSTS[1]}/v1/accounts?pageSize=1`;
    google.next({ operation: 'list_accounts', status: 302, body: {}, headers: { location } });
    expect(await call('list_accounts', {})).toMatchObject({ ok: false, code: 'invalid_answer' });
    expect(sent()).toEqual([`GET https://${HOSTS[1]}/v1/accounts?pageSize=20`]);
  });

  it.each([
    ['error-429', { code: 'http_429', transient: true }],
    ['error-401', { code: 'http_401', transient: false }],
  ])('%s has no detail, whatever reason it names', async (id, expected) => {
    for (const { key, input } of googleBusiness.operations) {
      const operation = key as Operation;
      google.next({ operation, answer: id });
      const result = await call(
        operation,
        Object.fromEntries(input.filter((f) => f.required).map((f) => [f.name, '1'])),
      );
      expect(result).toMatchObject(expected);
      expect(result).not.toHaveProperty('detail');
    }
  });

  it.each([
    '{"error":{"details":[null,{"reason":7},{"reason":"SERVICE_DISABLED"}]}}',
    '{"error":{"details":"SERVICE_DISABLED"}}',
    '[]',
    'SERVICE_DISABLED',
  ])('a 403 with the body %s ends as http_403', async (body) => {
    google.next({ operation: 'list_accounts', status: 403, body });
    const result = await call('list_accounts', {});
    expect(result).toMatchObject({ ok: false, code: 'http_403' });
    expect('detail' in result ? result.detail : null).toEqual(
      body.includes('null') ? { reason: 'SERVICE_DISABLED' } : null,
    );
  });

  it('a token that the answer repeats does not leave the call, nor stand in its record', async () => {
    const { connectionId: id, tokens } = await signedIn();
    google.next({
      operation: 'list_locations',
      status: 200,
      body: {
        locations: [{ name: 'locations/1', title: tokens.accessToken }],
        nextPageToken: `${tokens.accessToken} ${tokens.refreshToken}`,
      },
    });
    const result = await call('list_locations', { account: '1' }, id);
    expect(result.ok).toBe(true);
    const records = await rows('select * from tenant.connector_calls where connection_id = $1', id);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ method: 'GET', path: '/v1/accounts/1/locations' });
    const text = JSON.stringify([result, records]);
    expect(text).not.toContain(tokens.accessToken);
    expect(text).not.toContain(tokens.refreshToken);
  });
});

describe('the renewal', () => {
  /** One run of the schedule's job for the tenant. */
  const run = () =>
    refreshOAuthConnections({
      tenantId: ws.tenantId,
      db: ws.db,
      actor: { userId: null, staffId: null, requestId: 'tadqs03b-job' },
      signal: new AbortController().signal,
    } as unknown as JobContext);

  it('the job renews no token of it and one of another connector; a call renews it', async () => {
    const { connectionId: id, tokens } = await signedIn(30_000);
    const ads = await adsConnection(30_000);
    // Stored ten minutes ago: the job leaves a token of the last five alone.
    await rows(
      `update tenant.integration_oauth set connected_at = now() - interval '10 minutes'
        where connection_id = any($1::uuid[]) returning connection_id`,
      [id, ads],
    );
    google.clear();
    await run();
    expect(sent()).toEqual(['POST https://oauth2.googleapis.com/token']);
    expect((await readOAuthStatus(ws.db, ads))?.refreshedAt).toBeInstanceOf(Date);
    expect((await readOAuthStatus(ws.db, id))?.refreshedAt).toBeNull();

    google.clear();
    expect(await call('list_accounts', {}, id)).toMatchObject({ ok: true });
    expect(sent()).toEqual([
      'POST https://oauth2.googleapis.com/token',
      `GET https://${HOSTS[1]}/v1/accounts?pageSize=20`,
    ]);
    const form = Object.fromEntries(new URLSearchParams(google.vendor.requests[0]?.body));
    expect(form).toMatchObject({
      grant_type: 'refresh_token',
      refresh_token: tokens.refreshToken,
      client_secret: google.vendor.clientSecret,
    });
    expect(google.vendor.requests[1]?.headers.authorization).not.toContain(tokens.accessToken);
  });
});

/** Another connection to the profile, signed in; what the sign-in sent is forgotten. */
async function signedIn(expiresInMs?: number) {
  const made = await connectBusinessProfile(ws.db, actor, google, { expiresInMs });
  google.clear();
  return made;
}

/** The same person's Google Ads, in the same tenant. */
async function adsConnection(expiresInMs = 3_600_000): Promise<string> {
  const id = await addConnection('google_ads');
  const tokens = await google.signIn();
  await storeTokens(ws.db, actor, {
    connectionId: id,
    flow: 'code',
    tokens: { ...tokens, expiresAt: new Date(Date.now() + expiresInMs) },
    kind: 'connect',
  });
  return id;
}

/** One statement as the migrator in the tenant. */
async function rows(sql: string, param: unknown): Promise<Record<string, unknown>[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const found = await c.query(sql, [param]);
    await c.query('commit');
    return found as Record<string, unknown>[];
  });
}
