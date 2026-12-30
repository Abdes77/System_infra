// Token requests as JSON, and the lifetime a vendor does not name (docs/design/part-40-sources.md
// 6.4): the cases B01 to B07 of `account-cases.ts`. The bytes of a request are compared at the
// builder and as the vendor received them; `/json/token` and `/json/revoke` take JSON alone,
// `/token` and `/revoke` the form alone. Nothing sleeps: a time runs out by moving `expires_at`.
import { format } from 'node:util';
import type { JsonObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { EgressResponse } from '@erp/egress';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  type ConnectorDef,
  type ConnectorOAuth,
  callConnector,
  defineConnector,
  getConnector,
  readConnection,
  readTokenAnswer,
  refreshConnection,
  revokeRequest,
  revokeTokens,
  tokenRequest,
} from '../../src/connectors/index.ts';
import { oauthDialect } from '../../src/connectors/oauth/dialects.ts';
import { openTokens } from '../../src/connectors/oauth/store.ts';
import { refreshOAuthConnections } from '../../src/jobs/connections-oauth-refresh.ts';
import {
  type AccountVendor,
  type AccountWorkspace,
  accountWorkspace,
  startAccountVendor,
  TOKEN_PATHS,
} from './account-support.ts';
import { captureOutput, tenantRows } from './leak-support.ts';
import { formsOf, foundIn } from './needles.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const SITE = 'timpvhs05.example.test';
/** A vendor that takes the client in the Basic header only, and one that takes it in the body. */
const BASIC = `basic.${SITE}`;
const BODY = `body.${SITE}`;
const GOOGLE = ['www.googleapis.com', 'oauth2.googleapis.com', 'accounts.google.com'] as const;

const labelKey = 'connectors:x.y';
const ENV = {
  clientIdEnv: 'OAUTH_TIMPVHS05_CLIENT_ID',
  clientSecretEnv: 'OAUTH_TIMPVHS05_CLIENT_SECRET',
};

const oauthOn = (
  host: string,
  paths: { token: string; revoke: string },
  over: Partial<ConnectorOAuth> = {},
): ConnectorOAuth => ({
  flow: 'code',
  authorizeUrl: `https://${host}/authorize`,
  tokenUrl: `https://${host}${paths.token}`,
  revokeUrl: `https://${host}${paths.revoke}`,
  scopes: ['read'],
  ...ENV,
  ...over,
});

const clientCredentials = { flow: 'client_credentials', authorizeUrl: undefined } as const;

let made = 0;
function definition(
  host: string,
  oauth: ConnectorOAuth,
  over: Partial<ConnectorDef> = {},
): ConnectorDef {
  made += 1;
  return {
    key: `timpvhs05_${made}`,
    feature: 'connectors.http',
    nameKey: labelKey,
    hosts: { fixed: [host] },
    settings: [],
    secrets: [],
    operations: [
      {
        key: 'me',
        labelKey,
        input: [],
        output: [],
        build: (conn) => ({
          method: 'GET',
          url: `https://${conn.host}/api/me`,
          headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
        }),
        read: () => ({}),
      },
    ],
    test: { operation: 'me', input: {} },
    oauth,
    ...over,
  };
}
const define = (...args: Parameters<typeof definition>) => defineConnector(definition(...args));

const formBasicCc = define(BASIC, oauthOn(BASIC, TOKEN_PATHS.form, clientCredentials));
const jsonBasic = define(BASIC, oauthOn(BASIC, TOKEN_PATHS.json, { tokenBody: 'json' }));
const jsonBasicCc = define(
  BASIC,
  oauthOn(BASIC, TOKEN_PATHS.json, { tokenBody: 'json', ...clientCredentials }),
);
const jsonBody = define(
  BODY,
  oauthOn(BODY, TOKEN_PATHS.json, { tokenBody: 'json', clientAuth: 'body' }),
);
const jsonBodyCc = define(
  BODY,
  oauthOn(BODY, TOKEN_PATHS.json, {
    tokenBody: 'json',
    clientAuth: 'body',
    ...clientCredentials,
  }),
);

const LIFETIME = 900;
const defaulted = define(
  BASIC,
  oauthOn(BASIC, TOKEN_PATHS.form, { defaultLifetimeSeconds: LIFETIME }),
);
const defaultedCc = define(
  BASIC,
  oauthOn(BASIC, TOKEN_PATHS.form, {
    defaultLifetimeSeconds: LIFETIME,
    ...clientCredentials,
  }),
);
/** Its token address is the test's own, answered by the vendor's `other`. */
const OWN_TOKEN = '/own/token';
const defaultedOwn = define(
  BASIC,
  oauthOn(
    BASIC,
    { token: OWN_TOKEN, revoke: TOKEN_PATHS.form.revoke },
    { defaultLifetimeSeconds: LIFETIME },
  ),
);

/** The token answers of `OWN_TOKEN`: a refresh names neither a lifetime nor a refresh token. */
const own = { asked: 0, refreshToken: `rt-own-${newId()}` };
function ownToken(req: RecordedRequest): TestReply {
  if (req.path !== OWN_TOKEN) return { status: 404, body: '' };
  own.asked += 1;
  const accessToken = `at-own-${own.asked}-${newId()}`;
  (basic.live.access as Set<string>).add(accessToken);
  const first = new URLSearchParams(req.body).get('grant_type') === 'authorization_code';
  return {
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      access_token: accessToken,
      token_type: 'Bearer',
      ...(first ? { refresh_token: own.refreshToken, expires_in: 3600 } : {}),
    }),
  };
}

let basic: AccountVendor;
let body: AccountVendor;
let google: AccountVendor;
let ws: AccountWorkspace;

beforeAll(async () => {
  basic = await startAccountVendor({
    api: [BASIC],
    oauth: [`login.${BASIC}`],
    other: ownToken,
  });
  body = await startAccountVendor({
    api: [BODY],
    oauth: [`login.${BODY}`],
    clientAuth: 'body',
  });
  google = await startAccountVendor({ api: [GOOGLE[0]], oauth: [GOOGLE[1], GOOGLE[2]] });
  ws = await accountWorkspace({ features: ['schedule.calendars'] });
}, 120_000);

beforeEach(() => {
  basic.reset();
  body.reset();
  google.reset();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
  await Promise.all([basic?.close(), body?.close(), google?.close()]);
});

/** The vendor the gate leads to, its client in the variables of the test's connectors. */
function use(vendor: AccountVendor): AccountVendor {
  setEgressForTests(vendor.gate);
  vendor.stubClient(ENV.clientIdEnv, ENV.clientSecretEnv);
  return vendor;
}

const make = (def: ConnectorDef) => ws.create({ connector: def.key });

async function signedIn(vendor: AccountVendor, def: ConnectorDef): Promise<string> {
  const id = await make(def);
  const { url, state } = await ws.startSignIn(id);
  expect(await ws.finishSignIn(state, vendor.codeFor(url))).toBe('ok');
  return id;
}

const call = (id: string) =>
  callConnector(ws.db, ws.actor, {
    connectionId: id,
    operation: 'me',
    input: {},
    source: 'workflow',
    features: ws.features,
  });
const OK = { ok: true, status: 200 };

/** The token is made to run out in `seconds`, and to have been stored ten minutes ago. */
const endsIn = (id: string, seconds: number) =>
  ws.asMigrator(
    `update tenant.integration_oauth
        set expires_at = now() + make_interval(secs => $3::int),
            connected_at = now() - interval '10 minutes', refreshed_at = null
      where tenant_id = $1::uuid and connection_id = $2::uuid`,
    [ws.tenantId, id, seconds],
  );

/** The seconds from now to the stored end; null for a token stored without one. */
async function secondsLeft(id: string): Promise<number | null> {
  const at = (await ws.oauthRow(id))?.expires_at;
  return at === null || at === undefined
    ? null
    : (new Date(at as string).getTime() - Date.now()) / 1000;
}
async function expectLifetime(id: string, seconds: number): Promise<void> {
  const left = await secondsLeft(id);
  expect(left).not.toBeNull();
  expect(left as number).toBeGreaterThan(seconds - 60);
  expect(left as number).toBeLessThanOrEqual(seconds + 5);
}

async function tokensOf(id: string, def: ConnectorDef) {
  const row = await readConnection(ws.db, id);
  if (row === null) throw new Error('no such connection');
  return openTokens(row, def);
}

const sentTo = (vendor: AccountVendor, path: string) =>
  vendor.requests.filter((r) => r.path === path);
const last = (vendor: AccountVendor, path: string): RecordedRequest => {
  const request = sentTo(vendor, path).at(-1);
  if (request === undefined) throw new Error(`no request to ${path}`);
  return request;
};

const CLIENT = { id: 'id:+ 1', secret: 'se cret&=%' };
const BASIC_HEADER = 'Basic {{secret:oauthClientBasic}}';
const VERIFIER = 'v'.repeat(43);
const REDIRECT = 'https://app.example.test/cb';
const CODE_GRANT = {
  type: 'authorization_code',
  code: 'c-1',
  verifier: VERIFIER,
  redirectUri: REDIRECT,
} as const;
const FORM_HEADERS = {
  'content-type': 'application/x-www-form-urlencoded',
  accept: 'application/json',
};
const JSON_HEADERS = { 'content-type': 'application/json', accept: 'application/json' };

const answerOf = (members: Record<string, unknown>): EgressResponse =>
  ({
    status: 200,
    headers: {},
    body: new TextEncoder().encode(JSON.stringify(members)),
  }) as unknown as EgressResponse;
const NOW = new Date('2026-01-01T00:00:00Z');
const after = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
const USELESS = [0, -1, 1.5, 'soon', '12345678901', 2_147_483_648, true, {}];

describe('token requests as JSON', () => {
  it('B01: a built-in connector and one of the flow client_credentials send the form as before', async () => {
    const def = getConnector('google_calendar') as ConnectorDef;
    expect(def.oauth?.tokenBody).toBeUndefined();
    expect(def.oauth?.defaultLifetimeSeconds).toBeUndefined();
    setEgressForTests(google.gate);
    google.stubClient('OAUTH_GOOGLE_CLIENT_ID', 'OAUTH_GOOGLE_CLIENT_SECRET');
    const id = await signedIn(google, def);
    const exchange = last(google, TOKEN_PATHS.form.token);
    const sent = new URLSearchParams(exchange.body);
    expect([...sent.keys()]).toEqual(['grant_type', 'code', 'redirect_uri', 'code_verifier']);
    expect(exchange.body).toBe(sent.toString());
    expect(exchange.headers['content-type']).toBe('application/x-www-form-urlencoded');
    expect(exchange.headers.authorization).toMatch(/^Basic /);

    const refresh = tokenRequest(def, CLIENT, { type: 'refresh_token', refreshToken: 'r t' });
    expect(refresh.request.headers).toEqual({ ...FORM_HEADERS, authorization: BASIC_HEADER });
    expect(refresh.request.body).toBe('grant_type=refresh_token&refresh_token=r+t');
    const revoke = revokeRequest(def, CLIENT, 't k', 'access_token');
    expect(revoke.request.body).toBe('token=t+k&token_type_hint=access_token');
    const before = (await tokensOf(id, def)).refreshToken as string;
    expect(await revokeTokens(ws.db, id)).toBe('ok');
    expect(last(google, TOKEN_PATHS.form.revoke).body).toBe(
      new URLSearchParams({ token: before, token_type_hint: 'refresh_token' }).toString(),
    );

    use(basic);
    const own = await make(formBasicCc);
    expect(await call(own)).toMatchObject(OK);
    expect(last(basic, TOKEN_PATHS.form.token).body).toBe(
      'grant_type=client_credentials&scope=read',
    );
    await expectLifetime(own, 3600);
    // Without the member: no end without a refresh token, and a useless lifetime is refused.
    const bare = { access_token: 'a' };
    expect(readTokenAnswer(answerOf(bare), NOW)).toMatchObject({ tokens: { expiresAt: null } });
    expect(readTokenAnswer(answerOf({ ...bare, refresh_token: 'r' }), NOW)).toMatchObject({
      tokens: { expiresAt: after(3600) },
    });
    for (const expires_in of USELESS) {
      expect(readTokenAnswer(answerOf({ ...bare, expires_in }), NOW)).toEqual({
        ok: false,
        code: 'oauth_bad_answer',
      });
    }
  });

  it('B02: a token request with the client in the body goes out as one JSON object of texts', async () => {
    const { request, secrets, policy } = tokenRequest(jsonBody, CLIENT, CODE_GRANT);
    expect(request.headers).toEqual(JSON_HEADERS);
    expect(secrets).toEqual({});
    expect(request.body).toBe(
      `{"grant_type":"authorization_code","code":"c-1","redirect_uri":"${REDIRECT}",` +
        `"code_verifier":"${VERIFIER}","client_id":"id:+ 1","client_secret":"se cret&=%"}`,
    );
    // The same members as the form, in its order, and the same policy.
    const asForm = tokenRequest(
      { ...jsonBody, oauth: { ...(jsonBody.oauth as ConnectorOAuth), tokenBody: 'form' } },
      CLIENT,
      CODE_GRANT,
    );
    expect(Object.entries(JSON.parse(request.body as string) as JsonObject)).toEqual([
      ...new URLSearchParams(asForm.request.body as string),
    ]);
    expect(policy).toEqual(asForm.policy);
    expect(policy.hosts).toEqual([BODY]);

    use(body);
    const id = await signedIn(body, jsonBody);
    const sent = last(body, TOKEN_PATHS.json.token);
    expect(sent.headers['content-type']).toBe('application/json');
    expect(sent.headers.authorization).toBeUndefined();
    expect(JSON.parse(sent.body)).toMatchObject({
      grant_type: 'authorization_code',
      client_id: body.platformClient.id,
      client_secret: body.platformClient.secret,
    });
    expect(await call(id)).toMatchObject(OK);
    const cc = await make(jsonBodyCc);
    expect(await call(cc)).toMatchObject(OK);
    expect(last(body, TOKEN_PATHS.json.token).body).toBe(
      JSON.stringify({
        grant_type: 'client_credentials',
        scope: 'read',
        client_id: body.platformClient.id,
        client_secret: body.platformClient.secret,
      }),
    );
  });

  it('B03: with the client proof basic the client stays in the header and is not in the body', async () => {
    const { request, secrets } = tokenRequest(jsonBasic, CLIENT, CODE_GRANT);
    expect(request.headers).toEqual({ ...JSON_HEADERS, authorization: BASIC_HEADER });
    expect(Object.keys(secrets)).toEqual(['oauthClientBasic']);
    expect(request.body).toBe(
      `{"grant_type":"authorization_code","code":"c-1","redirect_uri":"${REDIRECT}",` +
        `"code_verifier":"${VERIFIER}"}`,
    );

    use(basic);
    const id = await signedIn(basic, jsonBasic);
    const sent = last(basic, TOKEN_PATHS.json.token);
    expect(sent.headers.authorization).toMatch(/^Basic [A-Za-z0-9+/=]+$/);
    expect(Object.keys(JSON.parse(sent.body) as object)).toEqual([
      'grant_type',
      'code',
      'redirect_uri',
      'code_verifier',
    ]);
    expect(sent.body).not.toContain(basic.platformClient.secret);
    expect(await call(id)).toMatchObject(OK);
    const cc = await make(jsonBasicCc);
    expect(await call(cc)).toMatchObject(OK);
    expect(last(basic, TOKEN_PATHS.json.token).body).toBe(
      '{"grant_type":"client_credentials","scope":"read"}',
    );
  });

  it('B04: the refresh and the revoke follow, and no value of a JSON body is kept or logged', async () => {
    expect(revokeRequest(jsonBody, CLIENT, 't"k', 'refresh_token').request.body).toBe(
      '{"token":"t\\"k","token_type_hint":"refresh_token",' +
        '"client_id":"id:+ 1","client_secret":"se cret&=%"}',
    );
    const lines: string[] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        lines.push(format(...args));
      }),
    );
    const values: string[] = [];
    try {
      for (const [vendor, def] of [
        [basic, jsonBasic],
        [body, jsonBody],
      ] as const) {
        use(vendor);
        const id = await signedIn(vendor, def);
        const first = await tokensOf(id, def);
        await endsIn(id, 30);
        expect(await call(id)).toMatchObject(OK);
        const refreshed = last(vendor, TOKEN_PATHS.json.token);
        expect(refreshed.headers['content-type']).toBe('application/json');
        expect(JSON.parse(refreshed.body)).toMatchObject({
          grant_type: 'refresh_token',
          refresh_token: first.refreshToken,
        });
        const second = await tokensOf(id, def);
        expect(await revokeTokens(ws.db, id)).toBe('ok');
        const revoked = last(vendor, TOKEN_PATHS.json.revoke);
        expect(revoked.headers['content-type']).toBe('application/json');
        expect(JSON.parse(revoked.body)).toMatchObject({
          token: second.refreshToken,
          token_type_hint: 'refresh_token',
        });
        expect(vendor.live.refresh.has(second.refreshToken as string)).toBe(false);
        values.push(
          vendor.platformClient.secret,
          JSON.parse(sentTo(vendor, TOKEN_PATHS.json.token)[0]?.body ?? '{}').code as string,
          ...[first, second].flatMap((t) => [t.accessToken as string, t.refreshToken as string]),
        );
      }
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    const rows = await tenantRows(ws.tenantId, { integration_connections: 'secret_box' });
    expect(rows.find((sink) => sink.table === 'audit_log')?.rows).toBeGreaterThan(0);
    const texts = [...rows.map((sink) => sink.text), ...lines].join('\n');
    expect(values.every((value) => typeof value === 'string' && value.length > 8)).toBe(true);
    expect(
      foundIn(
        texts,
        values.flatMap((value) => formsOf('secret', value)),
      ),
    ).toEqual([]);
  });

  it('B04: a refused JSON refresh whose answer repeats the body keeps and logs its code alone', async () => {
    const consoleLines: string[] = [];
    const streamWrites: string[] = [];
    const values: string[] = [];
    try {
      use(body);
      const id = await signedIn(body, jsonBody);
      const { accessToken, refreshToken } = await tokensOf(id, jsonBody);
      values.push(body.platformClient.secret, accessToken as string, refreshToken as string);
      captureOutput({ canary: refreshToken as string, consoleLines, streamWrites });
      body.mode.error = {
        status: 400,
        error: 'invalid_grant',
        description: JSON.stringify({
          refresh_token: refreshToken,
          client_secret: body.platformClient.secret,
        }),
      };
      await endsIn(id, 30);
      expect(await call(id)).toMatchObject({ ok: false, code: 'oauth_refresh_failed' });
      expect(JSON.parse(last(body, TOKEN_PATHS.json.token).body)).toMatchObject({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_secret: body.platformClient.secret,
      });
      expect((await ws.oauthRow(id))?.refresh_failed_code).toBe('oauth_invalid_grant');
    } finally {
      vi.restoreAllMocks();
    }
    const rows = await tenantRows(ws.tenantId, { integration_connections: 'secret_box' });
    const texts = [...rows.map((sink) => sink.text), ...consoleLines, ...streamWrites].join('\n');
    expect(values.every((value) => typeof value === 'string' && value.length > 8)).toBe(true);
    const needles = values.flatMap((value) => formsOf('secret', value));
    expect(foundIn(texts, needles)).toEqual([]);
  });
});

describe('the lifetime a vendor does not name', () => {
  it('B05: the default counts for a token with a refresh token, and a named lifetime wins', async () => {
    use(basic);
    basic.mode.expiresIn = null;
    const id = await signedIn(basic, defaulted);
    await expectLifetime(id, LIFETIME);

    basic.mode.expiresIn = 7200;
    await endsIn(id, 30);
    expect(await call(id)).toMatchObject(OK);
    await expectLifetime(id, 7200);

    // The vendor rotated the refresh token: the answer is taken, with the default.
    const old = await tokensOf(id, defaulted);
    basic.mode.expiresIn = 0;
    await endsIn(id, 30);
    expect(await call(id)).toMatchObject(OK);
    const fresh = await tokensOf(id, defaulted);
    expect(fresh.accessToken).not.toBe(old.accessToken);
    expect(fresh.refreshToken).not.toBe(old.refreshToken);
    expect(basic.live.refresh.has(fresh.refreshToken as string)).toBe(true);
    await expectLifetime(id, LIFETIME);

    const read = (members: Record<string, unknown>) =>
      readTokenAnswer(answerOf({ access_token: 'a', ...members }), NOW, [], undefined, {
        defaultLifetimeSeconds: LIFETIME,
      });
    for (const members of [{}, { expires_in: null }, { refresh_token: 'r' }]) {
      expect(read(members)).toMatchObject({ tokens: { expiresAt: after(LIFETIME) } });
    }
    for (const expires_in of USELESS) {
      expect(read({ expires_in })).toMatchObject({ tokens: { expiresAt: after(LIFETIME) } });
    }
    for (const expires_in of [60, '60', 2_147_483_647]) {
      expect(read({ expires_in })).toMatchObject({
        tokens: { expiresAt: after(Number(expires_in)) },
      });
    }
  });

  it('B06: an answer of the TikTok dialect, which names no lifetime, gets the default too', () => {
    const answer = answerOf({
      code: 0,
      message: 'OK',
      data: { access_token: 'a', scope: [4], advertiser_ids: ['123'] },
    });
    const dialect = oauthDialect('tiktok_ads');
    expect(dialect?.token).toBe('tiktok');
    expect(readTokenAnswer(answer, NOW, [], dialect)).toMatchObject({
      tokens: { expiresAt: null },
    });
    expect(
      readTokenAnswer(answer, NOW, [], dialect, { defaultLifetimeSeconds: LIFETIME }),
    ).toMatchObject({ ok: true, tokens: { accessToken: 'a', expiresAt: after(LIFETIME) } });
  });

  it('B06: the default counts without a refresh token, and client_credentials asks again', async () => {
    use(basic);
    basic.mode.expiresIn = null;
    const id = await make(defaultedCc);
    expect(await call(id)).toMatchObject(OK);
    await expectLifetime(id, LIFETIME);
    expect(await call(id)).toMatchObject(OK);
    expect(sentTo(basic, TOKEN_PATHS.form.token)).toHaveLength(1);
    await endsIn(id, 30);
    expect(await call(id)).toMatchObject(OK);
    expect(sentTo(basic, TOKEN_PATHS.form.token)).toHaveLength(2);
    await expectLifetime(id, LIFETIME);
  });

  it('B06: a code-flow token without a refresh token is used to its end, also once marked', async () => {
    use(basic);
    basic.mode.expiresIn = null;
    basic.mode.refreshTokens = false;
    const id = await signedIn(basic, defaulted);
    expect((await tokensOf(id, defaulted)).refreshToken).toBeUndefined();
    await expectLifetime(id, LIFETIME);

    // The job skips a token stored less than five minutes ago.
    await endsIn(id, LIFETIME - 300);
    const ctx = {
      job: 'connections.oauth.refresh',
      tenantId: ws.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: ws.db,
      actor: { userId: null, staffId: null, requestId: 'timpvhs05-job' },
      idempotencyKey: 'timpvhs05',
      commit: () => {
        throw new Error('not used');
      },
    } as unknown as JobContext;
    await refreshOAuthConnections(ctx);
    expect((await ws.oauthRow(id))?.refresh_failed_code).toBe('oauth_no_refresh_token');
    expect(await call(id)).toMatchObject(OK);
    await endsIn(id, 30);
    expect(await call(id)).toMatchObject({ ok: false, code: 'oauth_refresh_failed' });
    expect(sentTo(basic, TOKEN_PATHS.form.token)).toHaveLength(1);
  });

  it('B06: a refresh answer that names neither a lifetime nor a refresh token gets the default', async () => {
    use(basic);
    own.asked = 0;
    const id = await signedIn(basic, defaultedOwn);
    await endsIn(id, 30);
    expect(await call(id)).toMatchObject(OK);
    await expectLifetime(id, LIFETIME);
    expect((await tokensOf(id, defaultedOwn)).refreshToken).toBe(own.refreshToken);
    await endsIn(id, 30);
    expect(
      await refreshConnection(ws.db, ws.actor, id, { within: 60, features: ws.features }),
    ).toEqual({ ok: true, refreshed: true });
    expect(own.asked).toBe(3);
  });
});

describe('the two members of a definition', () => {
  const withOAuth = (over: Record<string, unknown>) =>
    definition(BASIC, oauthOn(BASIC, TOKEN_PATHS.form, over as Partial<ConnectorOAuth>));

  it('B07: a bad tokenBody or defaultLifetimeSeconds is refused', () => {
    for (const tokenBody of ['xml', 'JSON', '', null, true]) {
      expect(() => defineConnector(withOAuth({ tokenBody }))).toThrow(/unknown tokenBody/);
    }
    for (const defaultLifetimeSeconds of [
      299,
      31_536_001,
      0,
      -900,
      300.5,
      '900',
      Number.NaN,
      Number.POSITIVE_INFINITY,
      null,
    ]) {
      expect(
        () => defineConnector(withOAuth({ defaultLifetimeSeconds })),
        String(defaultLifetimeSeconds),
      ).toThrow(/defaultLifetimeSeconds/);
    }
    for (const over of [
      { tokenBody: 'form' },
      { tokenBody: 'json' },
      { defaultLifetimeSeconds: 300 },
      { defaultLifetimeSeconds: 31_536_000 },
    ]) {
      const def = withOAuth(over);
      expect(defineConnector(def)).toBe(def);
    }
  });

  it('B07: a tokenBody beside a dialect with its own token request is refused', async () => {
    vi.resetModules();
    // Alone, so that the built-in `tiktok_ads` is not registered and its key is free.
    const registry = await import('../../src/connectors/registry.ts');
    for (const tokenBody of ['json', 'form'] as const) {
      const def = { ...withOAuth({ tokenBody }), key: 'tiktok_ads' };
      expect(() => registry.defineConnector(def)).toThrow(
        'defineConnector: tiktok_ads oauth has a tokenBody, but its dialect makes the token request',
      );
    }
    const def = { ...withOAuth({}), key: 'tiktok_ads' };
    expect(registry.defineConnector(def)).toBe(def);
  });
});
