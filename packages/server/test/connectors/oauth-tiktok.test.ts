// TikTok's token exchange (autobuild/SPEC.md Q41.404, step TADHS04): the request and the reading of
// the answer on their own, then whole sign-ins through both hops (`testApp()`) against the fake
// vendor of `ads-fake.ts`, which takes a POST of JSON with exactly the three members and nothing
// else. The vendor's answers are those of `fixtures/tiktok-token.json`. The app secret, the code, the
// verifier and the token are searched for, in every form of `needles.ts`, in what the sign-ins left.
import { format } from 'node:util';
import { type Actor, platformApi, setTenantWorkLimit } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, setTenantWorkWaitMs, withConn } from '@erp/db/testing';
import type { EgressResponse } from '@erp/egress';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  createConnection,
  MAX_TOKEN_BYTES,
  newVerifier,
  OAUTH_CALLBACK_PATH,
  OAUTH_FINISH_PATH,
  oauthRedirectUri,
  oauthStateOwner,
  openSecrets,
  readConnection,
  readTokenAnswer,
  refreshConnection,
  revokeRequest,
  revokeTokens,
  type SecretBox,
  stateHash,
  type TokenGrant,
  tokenRequest,
} from '../../src/connectors/index.ts';
import { oauthDialect } from '../../src/connectors/oauth/dialects.ts';
import { openTokens, readOAuthStatus } from '../../src/connectors/oauth/store.ts';
import { platformAppHost } from '../../src/domain.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import {
  type AdsVendorOptions,
  adsConnector,
  adsFeatures,
  startAdsVendor,
  TIKTOK_ANSWERS,
  tiktokReply,
} from './ads-fake.ts';
import { formsOf, foundIn, type Needle } from './needles.ts';
import type { FakeVendor } from './oauth-fake.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const DEF = adsConnector('tiktok_ads');
const DIALECT = oauthDialect('tiktok_ads');
const TOKEN_URL = 'https://business-api.tiktok.com/open_api/v1.3/oauth2/access_token/';
const REDIRECT_URI = 'https://app.example.com/api/connections/oauth/callback';
const NOW = new Date('2026-12-22T10:00:00.000Z');
const BAD = { ok: false, code: 'oauth_bad_answer' };

describe('fixtures/tiktok-token.json', () => {
  it('names the page and the day of every answer', () => {
    expect(Object.keys(TIKTOK_ANSWERS)).toEqual([
      'success',
      'wrongCode',
      'usedCode',
      'missingPermission',
    ]);
    for (const [name, fixture] of Object.entries(TIKTOK_ANSWERS)) {
      expect(fixture.page, name).toMatch(
        /^https:\/\/business-api\.tiktok\.com\/portal\/docs\?id=\d+$/,
      );
      expect(fixture.read, name).toMatch(/^20\d\d-\d\d-\d\d$/);
      expect(fixture.body.code === 0, name).toBe(name === 'success');
    }
  });
});

describe('the token request', () => {
  const client = { id: '7012345678901234567', secret: 'secret/of+the="client"\\' };
  const grant = (code: string): TokenGrant => ({
    type: 'authorization_code',
    code,
    verifier: newVerifier(),
    redirectUri: REDIRECT_URI,
  });

  it('is a POST of JSON with exactly app_id, secret and auth_code', () => {
    const { request, secrets, policy, ...rest } = tokenRequest(DEF, client, grant('the code'));
    expect(rest).toEqual({});
    expect(request).toStrictEqual({
      method: 'POST',
      url: TOKEN_URL,
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ app_id: client.id, secret: client.secret, auth_code: 'the code' }),
    });
    // The secret is in the body alone: not in the address, a header or a value for the gate.
    expect(secrets).toStrictEqual({});
    expect(policy).toStrictEqual({
      hosts: ['business-api.tiktok.com'],
      ports: [443],
      maxRedirects: 0,
      timeoutMs: 10_000,
      maxResponseBytes: 65_536,
    });
  });

  it.each([
    'x","secret":"planted","app_id":"planted',
    'x\\',
    '{{secret:oauthClientBasic}}',
    'é \u2028 </script>',
  ])('a code %j stays one text', (code) => {
    const body = String(tokenRequest(DEF, client, grant(code)).request.body);
    expect(JSON.parse(body)).toStrictEqual({
      app_id: client.id,
      secret: client.secret,
      auth_code: code,
    });
  });

  it('every other grant, and a grant that lacks something, throws a TypeError without a value', () => {
    const good = grant('planted-code') as Extract<TokenGrant, { type: 'authorization_code' }>;
    const wrong: unknown[] = [
      { type: 'refresh_token', refreshToken: 'planted-refresh' },
      { type: 'refresh_token', refreshToken: '' },
      { type: 'client_credentials' },
      { type: 'password', code: 'planted-code' },
      { ...good, code: '' },
      { ...good, redirectUri: '' },
      { ...good, verifier: 'planted' },
    ];
    for (const bad of wrong) {
      let thrown: unknown;
      try {
        tokenRequest(DEF, client, bad as TokenGrant);
      } catch (error) {
        thrown = error;
      }
      expect(thrown, JSON.stringify(bad)).toBeInstanceOf(TypeError);
      const text = format(thrown);
      expect(text).not.toContain('planted');
      expect(foundIn(text, formsOf('secret', client.secret))).toEqual([]);
    }
  });

  it('there is no revoke request', () => {
    expect(DEF.oauth?.revokeUrl).toBeUndefined();
    expect(() => revokeRequest(DEF, client, 'token', 'access_token')).toThrow(TypeError);
  });
});

describe('readTokenAnswer with the TikTok dialect', () => {
  const raw = (body: string, status = 200): EgressResponse => ({
    status,
    headers: { 'content-type': 'application/json' },
    body: new TextEncoder().encode(body),
    url: TOKEN_URL,
    durationMs: 1,
  });
  const read = (body: unknown, status = 200) =>
    readTokenAnswer(raw(JSON.stringify(body), status), NOW, ['asked.for'], DIALECT);
  const good = TIKTOK_ANSWERS.success.body;
  const withData = (data: Record<string, unknown>) =>
    read({ ...good, data: { ...good.data, ...data } });
  const scopesOf = (data: Record<string, unknown>) => {
    const got = withData(data);
    return got.ok ? got.tokens.scopes : got;
  };
  /** 19 digits, as TikTok's account ids are. */
  const id = (i: number) => String(7_000_000_000_000_000_000n + BigInt(i));

  it("reads the vendor's example: a token without an end, no refresh token", () => {
    expect(read(good)).toStrictEqual({
      ok: true,
      tokens: {
        accessToken: 'xxxxxxxxxxxxx',
        expiresAt: null,
        scopes: ['4', 'advertiser:123456789', 'advertiser:123456781'],
      },
    });
  });

  it('an end or a refresh token in the answer changes nothing', () => {
    const more = { expires_in: 60, refresh_token: 'planted-refresh', token_type: 'mac' };
    expect(withData(more)).toStrictEqual(read(good));
    expect(read({ ...good, ...more, error: 'planted' })).toStrictEqual(read(good));
  });

  it.each([
    ['wrongCode', '40101'],
    ['usedCode', '40110'],
    ['missingPermission', '40001'],
  ] as const)("%s: the vendor's number and nothing of its text", (name, vendorCode) => {
    const { body, status } = TIKTOK_ANSWERS[name];
    const refused = { ok: false, code: 'oauth_vendor_error', vendorCode };
    expect(read(body, status)).toStrictEqual(refused);
    // The code decides, whatever the HTTP status and whatever else is in the answer.
    for (const other of [400, 401, 500]) expect(read(body, other)).toStrictEqual(refused);
    expect(read({ ...good, code: body.code })).toStrictEqual(refused);
  });

  it.each([-1, 1.5, 12_345_678_901, 1e21])('code %d has no number to show', (code) => {
    expect(read({ ...good, code })).toStrictEqual({ ok: false, code: 'oauth_vendor_error' });
  });

  it('without the fourth argument the answer is read as before', () => {
    expect(readTokenAnswer(raw(JSON.stringify(good)), NOW)).toStrictEqual(BAD);
    const standard = { access_token: 'a', scope: 'x y' };
    const res = raw(JSON.stringify(standard));
    for (const dialect of [undefined, {}, oauthDialect('meta_ads')]) {
      expect(readTokenAnswer(res, NOW, [], dialect)).toStrictEqual({
        ok: true,
        tokens: { accessToken: 'a', expiresAt: null, scopes: ['x', 'y'] },
      });
    }
    expect(read(standard)).toStrictEqual(BAD);
  });

  it.each<[string, unknown]>([
    ['no code', { ...good, code: undefined }],
    ['a code of null', { ...good, code: null }],
    ['a code as text', { ...good, code: '0' }],
    ['an error code as text', { ...good, code: '40110' }],
    ['a code in a list', { ...good, code: [0] }],
    ['no data', { ...good, data: undefined }],
    ['data of null', { ...good, data: null }],
    ['data as a list', { ...good, data: [good.data] }],
    ['data as text', { ...good, data: JSON.stringify(good.data) }],
    ['a token beside data', { ...good, data: {}, access_token: 'planted' }],
    ['a list', [good]],
    ['null', null],
    ['a text', 'OK'],
  ])('%s is oauth_bad_answer', (_name, body) => {
    expect(read(body)).toStrictEqual(BAD);
  });

  it.each<[string, unknown]>([
    ['missing', undefined],
    ['null', null],
    ['a number', 42],
    ['empty', ''],
    ['a list', ['token']],
    ['an object', { token: 'token' }],
    ['with a line break', 'to\nken'],
    ['too long', 'k'.repeat(MAX_TOKEN_BYTES + 1)],
  ])('an access token that is %s is oauth_bad_answer', (_name, access_token) => {
    expect(withData({ access_token })).toStrictEqual(BAD);
  });

  it('a body that is not JSON, and a status without a readable code, are oauth_bad_answer', () => {
    for (const body of ['', '<html>40110</html>', '{"code":0', 'code=0']) {
      for (const status of [200, 404, 502]) {
        expect(readTokenAnswer(raw(body, status), NOW, [], DIALECT)).toStrictEqual(BAD);
      }
    }
    for (const status of [199, 300, 302, 400, 500]) {
      expect(read(good, status), String(status)).toStrictEqual(BAD);
      expect(read({ ...good, code: '40110' }, status), String(status)).toStrictEqual(BAD);
    }
  });

  it('10,000 account ids: the first 60, in the order of the vendor', () => {
    const ids = Array.from({ length: 10_000 }, (_, i) => id(9_999 - i));
    expect(scopesOf({ advertiser_ids: ids })).toEqual([
      '4',
      ...ids.slice(0, 60).map((one) => `advertiser:${one}`),
    ]);
  });

  it('an account id that is not 1 to 30 digits is dropped, a repeat is kept once', () => {
    const ids = [
      '1',
      [id(1)],
      [[id(1)]],
      { id: id(1) },
      123,
      null,
      true,
      '',
      '12a',
      '-1',
      '1.5',
      ' 1',
      '1\n',
      '1,2',
      '\u0661\u0662',
      '9'.repeat(31),
      'advertiser:1',
      '9'.repeat(30),
      '1',
      id(2),
      id(2),
    ];
    expect(scopesOf({ advertiser_ids: ids })).toEqual([
      '4',
      'advertiser:1',
      `advertiser:${'9'.repeat(30)}`,
      `advertiser:${id(2)}`,
    ]);
    // Neither what is dropped nor a repeat counts among the 60.
    const sixty = Array.from({ length: 60 }, (_, i) => id(i));
    const mixed = sixty.flatMap((one) => ['nothing', one, one]);
    expect(scopesOf({ scope: [], advertiser_ids: mixed })).toEqual(
      sixty.map((one) => `advertiser:${one}`),
    );
  });

  it('500 scopes: the first 40, so that 60 account ids still fit in the 100 of the store', () => {
    const scope = Array.from({ length: 500 }, (_, i) => i + 1);
    const ids = Array.from({ length: 500 }, (_, i) => id(i));
    const scopes = scopesOf({ scope, advertiser_ids: ids });
    expect(scopes).toEqual([
      ...scope.slice(0, 40).map(String),
      ...ids.slice(0, 60).map((one) => `advertiser:${one}`),
    ]);
    expect(scopes).toHaveLength(100);
  });

  it('a scope that is no number JavaScript holds exactly is dropped, a repeat is kept once', () => {
    const scope = [4, 4, '5', [6], null, -1, 1.5, 7_043_626_160_646_947_000, 1e300, 0, 12_000_000];
    expect(scopesOf({ scope, advertiser_ids: [] })).toEqual(['4', '0', '12000000']);
  });

  it.each<[string, unknown]>([
    ['missing', undefined],
    ['null', null],
    ['text', '4'],
    ['an object', { 0: 4, length: 1 }],
  ])('lists that are %s are empty, never what was asked for', (_name, list) => {
    expect(scopesOf({ scope: list, advertiser_ids: list })).toEqual([]);
  });
});

describe('a sign-in through both hops', () => {
  const app = testApp();
  const OK = '/settings/connections?oauth=ok';
  const failedWith = (code: string) => `/settings/connections?oauth=failed&code=${code}`;
  const INVALID = { status: 400, location: null, body: '{"code":"oauth_state_invalid"}' };
  const features = Object.keys(adsFeatures(DEF));
  let vendor: FakeVendor;
  let ws: Workspace;
  let actor: Actor;
  /** What the vendor sends for a good request; null for its page's answer. */
  let reply: AdsVendorOptions['tiktokAnswer'] | null = null;
  /** Every secret, code, verifier, state and token of the sign-ins, in every form. */
  const needles: Needle[] = [];
  const lines: string[] = [];
  const answers: string[] = [];
  const connections: string[] = [];

  beforeAll(async () => {
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        lines.push(format(...args));
      });
    }
    vendor = await startAdsVendor(DEF, oauthRedirectUri() as string, {
      tiktokAnswer: (good, sent) => reply?.(good, sent) ?? tiktokReply(good),
    });
    needles.push(...formsOf('app secret', vendor.clientSecret));
    ws = await crmWorkspace();
    await overrideFeatures(ws.tenantId, adsFeatures(DEF));
    actor = { userId: ws.members.admin.userId, staffId: null, requestId: 'tadhs04' };
  }, 120_000);

  afterEach(() => {
    vi.unstubAllEnvs();
    reply = null;
  });

  afterAll(async () => {
    setEgressForTests(null);
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await vendor.close();
  });

  interface Hop {
    status: number;
    location: string | null;
    body: string;
  }

  async function hop(path: string, params: [string, string][], host: string, signedIn: boolean) {
    const session = signedIn ? ws.members.admin.session : null;
    const res = await app.as(session, host).get(`${path}?${new URLSearchParams(params)}`);
    return { status: res.status, location: res.headers.get('location'), body: await res.text() };
  }

  const finish = async (params: [string, string][]): Promise<Hop> => {
    const done = await hop(OAUTH_FINISH_PATH, params, ws.host, true);
    answers.push(JSON.stringify(done));
    return done;
  };

  interface Started {
    connectionId: string;
    /** The one the vendor would exchange. */
    authCode: string;
    /** What the first hop forwards to the finish. */
    params: [string, string][];
  }

  /** A new connection, its start and the first hop with a `code` of another value beside. */
  async function start(): Promise<Started> {
    vendor.reset();
    setEgressForTests(vendor.gate);
    vendor.stubClientEnv(DEF);
    const connectionId = newId();
    connections.push(connectionId);
    await createConnection(
      ws.db,
      actor,
      {
        id: connectionId,
        key: `tiktok_${connections.length}`,
        name: 'TikTok',
        connector: DEF.key,
        settings: {},
      },
      { features },
    );
    const started = await answer<{ url: string }>(
      app.as(ws.members.admin.session, ws.host).call('connections.oauth.start', { connectionId }),
    );
    expect(started.status, JSON.stringify(started.data)).toBe(200);
    const url = new URL(started.data.url);
    expect(url.searchParams.get('app_id')).toBe(vendor.clientId);
    const state = url.searchParams.get('state') ?? '';
    const hash = stateHash(state);
    const row = await platformApi().oauth_state_peek(hash);
    const box = openSecrets(ws.tenantId, oauthStateOwner(hash), row?.codeVerifierBox as SecretBox);
    const authCode = vendor.issueCode('');
    needles.push(
      ...formsOf('state', state),
      ...formsOf('verifier', box.verifier ?? ''),
      ...formsOf('auth_code', authCode),
      ...formsOf('code', 'planted-other-code'),
    );
    const forward = await hop(
      OAUTH_CALLBACK_PATH,
      [
        ['state', state],
        ['code', 'planted-other-code'],
        ['auth_code', authCode],
        ['id', '123'],
      ],
      platformAppHost(),
      false,
    );
    expect(forward.status, forward.body).toBe(302);
    const to = new URL(forward.location ?? '');
    expect(`${to.origin}${to.pathname}`).toBe(`https://${ws.host}${OAUTH_FINISH_PATH}`);
    const params = [...to.searchParams] as [string, string][];
    expect(params).toEqual([
      ['state', state],
      ['auth_code', authCode],
    ]);
    return { connectionId, authCode, params };
  }

  /** The token the connection holds, and its other secrets by name. */
  async function held(connectionId: string) {
    const row = await readConnection(ws.db, connectionId);
    if (row === null) throw new Error('no such connection');
    const tokens = openTokens(row, DEF);
    if (tokens.accessToken !== undefined) needles.push(...formsOf('token', tokens.accessToken));
    return tokens;
  }

  /** Every token the vendor gave, stored or not, is searched for at the end. */
  const watchTokens = () => {
    for (const one of vendor.live.access) needles.push(...formsOf('token', one));
  };

  async function notConnected(connectionId: string): Promise<void> {
    watchTokens();
    expect((await held(connectionId)).accessToken).toBeUndefined();
    expect((await readOAuthStatus(ws.db, connectionId))?.connected ?? false).toBe(false);
  }

  it('stores a token without an end, the scopes and the account ids; the vendor saw one request', async () => {
    const { connectionId, authCode, params } = await start();
    expect(await finish(params)).toEqual({ status: 302, location: OK, body: '' });

    expect(vendor.requests).toHaveLength(1);
    const [sent] = vendor.requests;
    expect(sent?.method).toBe('POST');
    expect(`https://${sent?.headers.host}${sent?.url}`).toBe(TOKEN_URL);
    expect(sent?.headers['content-type']).toBe('application/json');
    expect(JSON.parse(sent?.body ?? '')).toStrictEqual({
      app_id: vendor.clientId,
      secret: vendor.clientSecret,
      auth_code: authCode,
    });
    // The app secret once, in that body; nowhere else in the request.
    expect(sent?.body.split(vendor.clientSecret)).toHaveLength(2);
    const outside = JSON.stringify([sent?.url, sent?.headers]);
    expect(foundIn(outside, needles)).toEqual([]);

    const { accessToken, refreshToken } = await held(connectionId);
    expect(vendor.live.access).toEqual(new Set([accessToken]));
    expect(refreshToken).toBeUndefined();
    expect(await readOAuthStatus(ws.db, connectionId)).toMatchObject({
      flow: 'code',
      connected: true,
      expiresAt: null,
      scopes: ['4', 'advertiser:123456789', 'advertiser:123456781'],
      refreshFailedCode: null,
    });
  });

  it('is never refreshed and never revoked at the vendor', async () => {
    const { connectionId, params } = await start();
    expect((await finish(params)).location).toBe(OK);
    const before = await held(connectionId);
    for (const within of [0, 3600, 1e9]) {
      expect(await refreshConnection(ws.db, actor, connectionId, { within, features })).toEqual({
        ok: true,
        refreshed: false,
      });
    }
    // Even with an end in the past there is nothing to ask the vendor with.
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      await c.query(
        `update tenant.integration_oauth set expires_at = now() - interval '1 hour'
          where tenant_id = $1::uuid and connection_id = $2::uuid`,
        [ws.tenantId, connectionId],
      );
      await c.query('commit');
    });
    expect(await refreshConnection(ws.db, actor, connectionId, { within: 60, features })).toEqual({
      ok: false,
      code: 'oauth_refresh_failed',
      transient: false,
    });
    expect(await revokeTokens(ws.db, connectionId)).toBe('none');
    expect(await held(connectionId)).toEqual(before);
    expect(vendor.requests).toHaveLength(1);
  });

  it('the finish repeated exchanges nothing', async () => {
    const { params } = await start();
    expect((await finish(params)).location).toBe(OK);
    watchTokens();
    expect(await finish(params)).toEqual(INVALID);
    expect(vendor.requests).toHaveLength(1);
  });

  it('the finish twice at once: one signs in, one request reaches the vendor', async () => {
    const { connectionId, params } = await start();
    const both = await Promise.all([finish(params), finish(params)]);
    expect(both.filter((done) => done.location === OK)).toHaveLength(1);
    const lost = both.find((done) => done.location !== OK);
    expect([INVALID.body, failedWith('oauth_state_invalid')]).toContain(
      lost?.location ?? lost?.body,
    );
    expect(vendor.requests).toHaveLength(1);
    expect(vendor.live.access).toEqual(new Set([(await held(connectionId)).accessToken]));
  });

  it('a code that was used before, in another flow, is refused', async () => {
    const first = await start();
    expect((await finish(first.params)).location).toBe(OK);
    await held(first.connectionId);
    // The second flow of another connection brings the first one's code; the vendor remembers it.
    const spent = first.authCode;
    const requests = vendor.requests.length;
    const reset = vi.spyOn(vendor, 'reset').mockImplementation(() => {});
    const second = await start();
    reset.mockRestore();
    const state = second.params[0] as [string, string];
    const done = await finish([state, ['auth_code', spent]]);
    expect(done.location).toBe(failedWith('oauth_vendor_error'));
    expect(vendor.requests).toHaveLength(requests + 1);
    await notConnected(second.connectionId);
  });

  it('a code the vendor never gave, and a wrong app secret, are refused', async () => {
    const unknown = await start();
    const state = unknown.params[0] as [string, string];
    expect((await finish([state, ['auth_code', 'planted-other-code']])).location).toBe(
      failedWith('oauth_vendor_error'),
    );
    await notConnected(unknown.connectionId);

    const wrong = await start();
    vi.stubEnv(DEF.oauth?.clientSecretEnv ?? '', 'planted-wrong-secret');
    needles.push(...formsOf('wrong secret', 'planted-wrong-secret'));
    expect((await finish(wrong.params)).location).toBe(failedWith('oauth_vendor_error'));
    await notConnected(wrong.connectionId);
  });

  it('missing permission: the code of the finish, nothing stored, no text of the vendor', async () => {
    const { body, status } = TIKTOK_ANSWERS.missingPermission;
    reply = () => tiktokReply(body, status);
    const { connectionId, params } = await start();
    expect(await finish(params)).toEqual({
      status: 302,
      location: failedWith('oauth_vendor_error'),
      body: '',
    });
    await notConnected(connectionId);
  });

  /** An answer that says the app secret and the code wherever an answer has room. */
  const echo = (
    good: Parameters<NonNullable<AdsVendorOptions['tiktokAnswer']>>[0],
    sent: Record<string, string>,
  ) => {
    const said = [sent.secret, sent.auth_code, JSON.stringify(sent)];
    return {
      ...good,
      ...sent,
      message: `Invalid parameter: ${said.join(' ')}`,
      request_id: said.join(' '),
      error: sent.secret,
      error_description: said.join(' '),
      data: {
        ...good.data,
        ...sent,
        scope: [4, ...said, said, sent],
        advertiser_ids: ['123456789', ...said, said, sent],
      },
    };
  };

  it('code 0 with an error message that names the app secret: signed in, the message is nowhere', async () => {
    reply = (good, sent) => tiktokReply({ ...good, message: `Bad secret ${sent.secret}` });
    const { connectionId, params } = await start();
    expect(await finish(params)).toEqual({ status: 302, location: OK, body: '' });
    expect(vendor.live.access).toEqual(new Set([(await held(connectionId)).accessToken]));
  });

  it('an answer that sends the app secret and the code back: neither is kept', async () => {
    reply = (good, sent) => tiktokReply(echo(good, sent));
    const kept = await start();
    expect(await finish(kept.params)).toEqual({ status: 302, location: OK, body: '' });
    await held(kept.connectionId);
    expect((await readOAuthStatus(ws.db, kept.connectionId))?.scopes).toEqual([
      '4',
      'advertiser:123456789',
    ]);

    for (const [code, status, expected] of [
      [40101, 200, 'oauth_vendor_error'],
      [40101, 401, 'oauth_vendor_error'],
      ['secret', 200, 'oauth_bad_answer'],
      [0, 500, 'oauth_bad_answer'],
    ] as const) {
      reply = (good, sent) => tiktokReply({ ...echo(good, sent), code }, status);
      const refused = await start();
      expect(await finish(refused.params)).toEqual({
        status: 302,
        location: failedWith(expected),
        body: '',
      });
      await notConnected(refused.connectionId);
    }
  });

  it('10,000 account entries and 500 scopes: 100 are stored', async () => {
    const some = Array.from({ length: 1_000 }, (_, i) => String(i));
    const ids = Array.from({ length: 10 }, () => some).flat();
    const scope = Array.from({ length: 500 }, (_, i) => i + 1);
    reply = (good) => tiktokReply({ ...good, data: { ...good.data, scope, advertiser_ids: ids } });
    const { connectionId, params } = await start();
    expect((await finish(params)).location).toBe(OK);
    await held(connectionId);
    expect((await readOAuthStatus(ws.db, connectionId))?.scopes).toEqual([
      ...scope.slice(0, 40).map(String),
      ...ids.slice(0, 60).map((one) => `advertiser:${one}`),
    ]);
  });

  it('an answer over 64 KiB, and a redirect, are refused by the gate', async () => {
    const ids = Array.from({ length: 10_000 }, (_, i) => String(7_000_000_000 + i));
    reply = (good) => tiktokReply({ ...good, data: { ...good.data, advertiser_ids: ids } });
    const large = await start();
    expect((await finish(large.params)).location).toBe(failedWith('response_too_large'));
    await notConnected(large.connectionId);

    // A 307 would send the body, with the app secret, to another address.
    reply = () => ({ status: 307, headers: { location: `${TOKEN_URL}again` } });
    const moved = await start();
    const done = await finish(moved.params);
    expect(done.location).toMatch(/^\/settings\/connections\?oauth=failed&code=[a-z0-9_]+$/);
    expect(vendor.requests).toHaveLength(1);
    await notConnected(moved.connectionId);
  });

  // The first hop reads the connection for a query with an `auth_code` (Q41.403), so the tenant's
  // database can refuse it. It answers as every other route does (design part 30, 2.4; part 6, 2.9):
  // come back shortly, with the state still there, never an internal error.
  describe('the first hop while the database of the tenant refuses the read', () => {
    const setState = (state: string | null) =>
      withConn('migrator', 'tenant', (c) =>
        c.query('select hosting.set_state($1::uuid, $2::text, null)', [ws.tenantId, state]),
      );
    const again = (params: [string, string][]) =>
      app.as(null, platformAppHost()).get(`${OAUTH_CALLBACK_PATH}?${new URLSearchParams(params)}`);

    async function expectLater(res: Response, status: number, code: string, seconds: number) {
      const body = await res.text();
      answers.push(JSON.stringify([...res.headers]), body);
      expect(res.status, body).toBe(status);
      expect(res.headers.get('retry-after')).toBe(String(seconds));
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
      expect(JSON.parse(body).json).toMatchObject({ code, data: { retryAfterSeconds: seconds } });
    }

    afterEach(async () => {
      setTenantWorkWaitMs(null);
      setTenantWorkLimit(ws.tenantId, { max: 4, enforce: false });
      await setState(null);
    });

    it.each(['incoming', 'restored'])('a move or restore (%s) is TENANT_MOVING', async (state) => {
      const { params } = await start();
      await setState(state);
      await expectLater(await again(params), 503, 'TENANT_MOVING', 30);
      await setState(null);
      expect((await finish(params)).location).toBe(OK);
      watchTokens();
    });

    it('no place free under the cap on database work is TENANT_BUSY', async () => {
      const { params } = await start();
      setTenantWorkWaitMs(50);
      setTenantWorkLimit(ws.tenantId, { max: 1, enforce: true });
      let release = () => {};
      const until = new Promise<void>((resolve) => {
        release = resolve;
      });
      let entered = () => {};
      const running = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const held = ws.db.read(async () => {
        entered();
        await until;
      });
      await running;
      try {
        await expectLater(await again(params), 429, 'TENANT_BUSY', 1);
      } finally {
        release();
        await held;
      }
      setTenantWorkLimit(ws.tenantId, { max: 4, enforce: false });
      expect((await finish(params)).location).toBe(OK);
      watchTokens();
    });
  });

  it('no secret, code, verifier or token in an answer, a location, a log line or a row', async () => {
    const labels = new Set(needles.map((n) => n.label.replace(/ \(.*$/, '')));
    for (const label of ['app secret', 'auth_code', 'code', 'verifier', 'state', 'token']) {
      expect(labels).toContain(label);
    }
    expect(needles.every((n) => n.value.length >= 12)).toBe(true);
    for (const connectionId of connections) {
      const status = await answer(
        app
          .as(ws.members.admin.session, ws.host)
          .call('connections.oauth.status', { connectionId }),
      );
      expect(status.status).toBe(200);
      answers.push(JSON.stringify(status.data));
    }
    expect(foundIn(answers.join('\n'), needles), 'answers and locations').toEqual([]);
    expect(foundIn(lines.join('\n'), needles), 'log').toEqual([]);

    // Every row of the tenant in every table, the sealed box included: it is ciphertext.
    const rows = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const tables = await c.query(
        `select c.relname::text as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relkind in ('r', 'p') order by 1`,
      );
      const found: Record<string, string> = {};
      for (const { name } of tables) {
        const some = await c.query(
          `select x::text as t from tenant."${String(name)}" x where x.tenant_id = $1::uuid`,
          [ws.tenantId],
        );
        found[String(name)] = some.map((r) => String(r.t)).join('\n');
      }
      await c.query('commit');
      return found;
    });
    for (const table of ['audit_log', 'outbox', 'integration_oauth', 'integration_connections']) {
      expect(rows[table], table).toContain(connections[0]);
    }
    for (const [table, text] of Object.entries(rows)) {
      expect(foundIn(text, needles), table).toEqual([]);
    }
    const states = await withConn('migrator', 'platform', (c) =>
      c.query('select x::text as t from platform.oauth_states x where tenant_id = $1::uuid', [
        ws.tenantId,
      ]),
    );
    expect(foundIn(states.map((r) => String(r.t)).join('\n'), needles)).toEqual([]);
  });
});
