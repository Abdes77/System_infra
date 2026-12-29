// The OAuth 2 flow code (TOAUS02): PKCE and state, what defineConnector refuses of
// `ConnectorDef.oauth`, the authorize URL, every grant through the real gate against the fake
// vendor, the reading of token answers, and the feature rule `oauthUsable`. No test waits for a
// real timeout: a silent vendor is a gate that throws `EgressError('timeout')`.
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Egress, EgressError, type EgressResponse } from '@erp/egress';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { egress, readFakeEgress, setEgressForTests } from '../../src/adapters/egress.ts';
import {
  authorizeUrl,
  type ConnectorDef,
  type ConnectorOAuth,
  challengeOf,
  defineConnector,
  getConnector,
  http,
  isStateShape,
  isVerifierShape,
  newState,
  newVerifier,
  OAUTH_SECRET_NAMES,
  type OAuthClient,
  type OAuthRequest,
  oauthClient,
  oauthUsable,
  readTokenAnswer,
  revokeRequest,
  slack,
  stateHash,
  tokenRequest,
  vendorErrorCode,
} from '../../src/connectors/index.ts';
import { defineFakeOAuthConnector, type FakeVendor, startFakeVendor } from './oauth-fake.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

const CODE_HOST = 'id.code-vendor.example.com';
const CC_HOST = 'id.cc-vendor.example.com';
const NOW = new Date('2026-12-17T10:00:00.000Z');

const codeDef = defineFakeOAuthConnector({
  key: 'oauth_fake_code',
  host: CODE_HOST,
  flow: 'code',
  revoke: true,
});
const ccDef = defineFakeOAuthConnector({
  key: 'oauth_fake_cc',
  host: CC_HOST,
  flow: 'client_credentials',
  clientAuth: 'body',
});

let codeVendor: FakeVendor;
let ccVendor: FakeVendor;

beforeAll(async () => {
  codeVendor = await startFakeVendor({
    host: CODE_HOST,
    // Characters that RFC 6749 2.3.1 form-encodes before the Basic base64.
    clientId: 'code client:1',
    clientSecret: 'S3cr3t+Code/Vendor=Secret%x',
  });
  ccVendor = await startFakeVendor({ host: CC_HOST, clientAuth: 'body' });
});
afterAll(async () => {
  await codeVendor.close();
  await ccVendor.close();
});
beforeEach(() => {
  codeVendor.reset();
  ccVendor.reset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  setEgressForTests(null);
});

const send = (vendor: FakeVendor, t: OAuthRequest): Promise<EgressResponse> =>
  vendor.gate.request({ ...t.request, secrets: t.secrets }, t.policy);

const clientOf = (vendor: FakeVendor): OAuthClient => ({
  id: vendor.clientId,
  secret: vendor.clientSecret,
});

const answer = (status: number, body: unknown): EgressResponse => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8'),
  address: '203.0.113.1',
  ms: 1,
  call: { method: 'POST', host: CODE_HOST, path: '/token' },
});

/** A code flow up to the token answer: the browser's part played by `issueCode`. */
async function signIn(vendor: FakeVendor, def: ConnectorDef) {
  const verifier = newVerifier();
  const code = vendor.issueCode(challengeOf(verifier));
  const t = tokenRequest(def, clientOf(vendor), {
    type: 'authorization_code',
    code,
    verifier,
    redirectUri: vendor.redirectUri,
  });
  const res = await send(vendor, t);
  return { verifier, code, t, res, read: readTokenAnswer(res, NOW, def.oauth?.scopes) };
}

describe('PKCE and state', () => {
  it('computes the S256 challenge of RFC 7636 appendix B', () => {
    expect(challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('makes 43-character base64url verifiers from 32 random bytes, and refuses a bad verifier', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const v = newVerifier();
      expect(v).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Buffer.from(v, 'base64url')).toHaveLength(32);
      expect(isVerifierShape(v)).toBe(true);
      expect(challengeOf(v)).toBe(createHash('sha256').update(v).digest('base64url'));
      seen.add(v);
    }
    expect(seen.size).toBe(50);
    for (const bad of [
      'short',
      'x'.repeat(42),
      'x'.repeat(129),
      `${'x'.repeat(43)} `,
      'ä'.repeat(43),
    ]) {
      expect(isVerifierShape(bad)).toBe(false);
      expect(() => challengeOf(bad)).toThrow(TypeError);
    }
  });

  it('makes 43-character states whose stored form is the SHA-256 in lower-case hex', () => {
    const a = newState();
    const b = newState();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(a, 'base64url')).toHaveLength(32);
    expect(isStateShape(a)).toBe(true);
    expect(stateHash(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(stateHash(a)).toBe(createHash('sha256').update(a).digest('hex'));
    expect(stateHash(a)).not.toBe(stateHash(b));
    for (const bad of [
      '',
      'x'.repeat(42),
      'x'.repeat(44),
      `${'x'.repeat(42)}+`,
      `${'x'.repeat(42)}=`,
      `${'x'.repeat(42)}.`,
      42,
      null,
    ]) {
      expect(isStateShape(bad)).toBe(false);
    }
  });
});

describe('defineConnector refuses what an OAuth connector may not be', () => {
  const op = {
    key: 'me',
    labelKey: 'connectors:x.me',
    input: [],
    output: [],
    build: () => ({ method: 'GET' as const, url: `https://${CODE_HOST}/api/me` }),
    read: () => ({}),
  };
  const oauth: ConnectorOAuth = {
    flow: 'code',
    authorizeUrl: `https://${CODE_HOST}/authorize`,
    tokenUrl: `https://${CODE_HOST}/token`,
    revokeUrl: `https://${CODE_HOST}/revoke`,
    scopes: ['me.read'],
    clientIdEnv: 'OAUTH_PROBE_CLIENT_ID',
    clientSecretEnv: 'OAUTH_PROBE_CLIENT_SECRET',
  };
  let n = 0;
  const def = (
    o: Partial<ConnectorOAuth> | null,
    over: Partial<ConnectorDef> = {},
  ): ConnectorDef => ({
    key: `oauth_probe_${n++}`,
    feature: 'connectors.oauth',
    nameKey: 'connectors:x.name',
    hosts: { fixed: [CODE_HOST, 'other.example.com'] },
    settings: [],
    secrets: [],
    operations: [op],
    ...(o === null ? {} : { oauth: { ...oauth, ...o } as ConnectorOAuth }),
    ...over,
  });
  const refused = (d: ConnectorDef, why: RegExp) => {
    expect(() => defineConnector(d)).toThrow(TypeError);
    expect(() => defineConnector(d)).toThrow(why);
    expect(getConnector(d.key)).toBeUndefined();
  };

  it('accepts a well-formed one (a host other than the first, a query, a trailing dot)', () => {
    const ok = def({ tokenUrl: 'https://Other.Example.com./oauth/token?tenant=x' });
    expect(defineConnector(ok)).toBe(ok);
    expect(getConnector(ok.key)).toBe(ok);
    const cc = def({ flow: 'client_credentials', authorizeUrl: undefined, scopes: [] });
    expect(defineConnector(cc)).toBe(cc);
  });

  it('refuses hosts that are not fixed', () => {
    refused(
      def(
        {},
        {
          hosts: { fromSetting: 'baseUrl' },
          settings: [{ name: 'baseUrl', type: 'url', labelKey: 'connectors:x.base' }],
        },
      ),
      /needs fixed hosts/,
    );
  });

  it('refuses a token, authorize or revoke URL that is not https, has user info, a fragment or a port, or leaves the fixed hosts', () => {
    for (const field of ['tokenUrl', 'authorizeUrl', 'revokeUrl'] as const) {
      for (const [url, why] of [
        [`http://${CODE_HOST}/x`, /is not https/],
        [`ftp://${CODE_HOST}/x`, /is not https/],
        [`//${CODE_HOST}/x`, /is not https/],
        ['not a url', /is not https/],
        [`https://user:pw@${CODE_HOST}/x`, /holds user info/],
        [`https://user@${CODE_HOST}/x`, /holds user info/],
        [`https://${CODE_HOST}/x#frag`, /holds a fragment/],
        [`https://${CODE_HOST}/x#`, /holds a fragment/],
        [`https://${CODE_HOST}:8443/x`, /names a port/],
        [`https://${CODE_HOST}:443/x`, /names a port/],
        ['https://evil.example.net/x', /is not on a fixed host/],
        [`https://sub.${CODE_HOST}/x`, /is not on a fixed host/],
        ['https://127.0.0.1/x', /is not on a fixed host/],
      ] as const) {
        refused(def({ [field]: url }), new RegExp(`${field} ${why.source}`));
      }
    }
    refused(def({ tokenUrl: 42 as never }), /tokenUrl is not a URL/);
  });

  it('refuses code without authorizeUrl and client_credentials with one', () => {
    refused(def({ authorizeUrl: undefined }), /code flow has no authorizeUrl/);
    refused(def({ flow: 'client_credentials' }), /client_credentials flow has an authorizeUrl/);
    refused(def({ flow: 'implicit' as never }), /unknown flow/);
    refused(def({ clientAuth: 'jwt' as never }), /unknown clientAuth/);
  });

  it('refuses env names outside OAUTH_[A-Z0-9_]{1,60}', () => {
    for (const name of [
      'CLIENT_ID',
      'OAUTH_',
      'OAUTH_lower',
      'OAUTH_A-B',
      ' OAUTH_X',
      `OAUTH_${'X'.repeat(61)}`,
      42,
    ]) {
      refused(def({ clientIdEnv: name as string }), /clientIdEnv is not OAUTH_/);
      refused(def({ clientSecretEnv: name as string }), /clientSecretEnv is not OAUTH_/);
    }
    expect(defineConnector(def({ clientIdEnv: `OAUTH_${'X'.repeat(60)}` }))).toBeDefined();
  });

  it('refuses an empty scope or one with a space', () => {
    for (const scope of ['', 'a b', ' a', 'a\tb', 'a"b', 'a\\b', 'ä']) {
      refused(def({ scopes: ['ok', scope] }), /invalid scope/);
    }
    refused(def({ scopes: 'a b' as never }), /scopes is not a list/);
  });

  it('refuses extraParams that set a parameter of the flow', () => {
    for (const name of [
      'response_type',
      'client_id',
      'redirect_uri',
      'scope',
      'state',
      'code_challenge',
      'code_challenge_method',
      '',
    ]) {
      refused(def({ extraParams: { [name]: 'x' } }), /extraParams sets/);
    }
    refused(def({ extraParams: { prompt: 1 as never } }), /extraParams prompt is not text/);
  });

  it('refuses, for every connector, a secret named like the platform OAuth secrets', () => {
    expect(OAUTH_SECRET_NAMES).toEqual([
      'oauthAccessToken',
      'oauthRefreshToken',
      'oauthClientBasic',
      'oauthClientSecret',
    ]);
    for (const name of OAUTH_SECRET_NAMES) {
      const secrets = [{ name, labelKey: 'connectors:x.secret' }];
      refused(def(null, { feature: 'connectors.http', secrets }), /declares the platform secret/);
      refused(def({}, { secrets }), /declares the platform secret/);
    }
  });

  it('returns the registered connector when the fake is defined again', () => {
    expect(
      defineFakeOAuthConnector({ key: 'oauth_fake_code', host: 'other.example.com', flow: 'code' }),
    ).toBe(codeDef);
  });
});

describe('the authorize URL', () => {
  const def = defineFakeOAuthConnector({
    key: 'oauth_fake_extra',
    host: CODE_HOST,
    flow: 'code',
    scopes: ['openid', 'https://vendor.example.com/auth/calendar', 'me:read'],
    extraParams: { access_type: 'offline', prompt: 'consent' },
  });

  it('names the code flow, the client, the redirect, the scopes, the state and S256, then the extras', () => {
    const state = newState();
    const challenge = challengeOf(newVerifier());
    const url = new URL(
      authorizeUrl(def, {
        clientId: 'client 1',
        redirectUri: 'https://app.example.com/api/connections/oauth/callback',
        state,
        challenge,
      }),
    );
    expect(`${url.origin}${url.pathname}`).toBe(`https://${CODE_HOST}/authorize`);
    expect([...url.searchParams.entries()]).toEqual([
      ['response_type', 'code'],
      ['client_id', 'client 1'],
      ['redirect_uri', 'https://app.example.com/api/connections/oauth/callback'],
      ['scope', 'openid https://vendor.example.com/auth/calendar me:read'],
      ['state', state],
      ['code_challenge', challenge],
      ['code_challenge_method', 'S256'],
      ['access_type', 'offline'],
      ['prompt', 'consent'],
    ]);
  });

  it('refuses a bad state or challenge and a connector without the code flow', () => {
    const input = {
      clientId: 'c',
      redirectUri: 'https://app.example.com/cb',
      state: newState(),
      challenge: challengeOf(newVerifier()),
    };
    expect(() => authorizeUrl(def, { ...input, state: 'short' })).toThrow(/not a state/);
    expect(() => authorizeUrl(def, { ...input, challenge: 'plain' })).toThrow(/not an S256/);
    expect(() => authorizeUrl(ccDef, input)).toThrow(/has no code flow/);
    expect(() => authorizeUrl(http, input)).toThrow(/not an OAuth connector/);
  });
});

describe('the client from the environment', () => {
  it('reads the two variables the connector names; null when either is empty', () => {
    expect(oauthClient(codeDef)).toBeNull();
    expect(oauthClient(http)).toBeNull();
    codeVendor.stubClientEnv(codeDef);
    expect(oauthClient(codeDef)).toEqual(clientOf(codeVendor));
    vi.stubEnv(codeDef.oauth?.clientSecretEnv ?? '', '');
    expect(oauthClient(codeDef)).toBeNull();
    vi.stubEnv(codeDef.oauth?.clientSecretEnv ?? '', 'x');
    vi.stubEnv(codeDef.oauth?.clientIdEnv ?? '', '  ');
    expect(oauthClient(codeDef)).toBeNull();
  });
});

describe('the grants through the real gate against the fake vendor', () => {
  it('authorization code with PKCE: Basic proof as a placeholder, tokens read, the API answers', async () => {
    const secret = codeVendor.clientSecret;
    const { t, res, read } = await signIn(codeVendor, codeDef);
    // What is handed to the gate: the proof as a placeholder, its value only in `secrets`.
    expect(t.request.headers?.authorization).toBe('Basic {{secret:oauthClientBasic}}');
    expect(Object.keys(t.secrets)).toEqual(['oauthClientBasic']);
    expect(t.request.url).toBe(`https://${CODE_HOST}/token`);
    expect(JSON.stringify(t.request)).not.toContain(secret);
    expect(JSON.stringify(t.request)).not.toContain(t.secrets.oauthClientBasic);
    expect(t.policy).toEqual({
      hosts: [CODE_HOST],
      ports: [443],
      maxRedirects: 0,
      timeoutMs: 10_000,
      maxResponseBytes: 65_536,
    });
    // The gate filled it: the vendor received the real Basic value, and the gate's record does
    // not hold it.
    expect(codeVendor.requests[0]?.headers.authorization).toBe(
      `Basic ${t.secrets.oauthClientBasic}`,
    );
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.call)).not.toContain(secret);
    expect(JSON.stringify(res.call)).not.toContain(t.secrets.oauthClientBasic);
    expect(res.call).toEqual({ method: 'POST', host: CODE_HOST, path: '/token' });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(codeVendor.live.access.has(read.tokens.accessToken)).toBe(true);
    expect(codeVendor.live.refresh.has(read.tokens.refreshToken ?? '')).toBe(true);
    expect(read.tokens.expiresAt).toEqual(new Date(NOW.getTime() + 3600_000));
    expect(read.tokens.scopes).toEqual(['me.read']);
    expect(JSON.stringify(read)).not.toContain(secret);
    // The access token works at the API through the connector's own operation.
    const op = codeDef.operations[0];
    if (op === undefined) throw new Error('no operation me');
    const req = op.build({ host: CODE_HOST, settings: {} }, {});
    expect(req.headers?.authorization).toBe('Bearer {{secret:oauthAccessToken}}');
    const me = await codeVendor.gate.request(
      { ...req, secrets: { oauthAccessToken: read.tokens.accessToken } },
      { hosts: [CODE_HOST], ports: [443] },
    );
    expect(me.status).toBe(200);
    expect(op.read(me)).toEqual({ id: 'fake-user-1' });
  });

  it('the fake checks the code once, the verifier and the redirect URI', async () => {
    const first = await signIn(codeVendor, codeDef);
    expect(first.read.ok).toBe(true);
    const again = await send(codeVendor, first.t);
    expect(readTokenAnswer(again, NOW)).toEqual({ ok: false, code: 'oauth_invalid_grant' });

    const code = codeVendor.issueCode(challengeOf(newVerifier()));
    const wrongVerifier = tokenRequest(codeDef, clientOf(codeVendor), {
      type: 'authorization_code',
      code,
      verifier: newVerifier(),
      redirectUri: codeVendor.redirectUri,
    });
    const r1 = readTokenAnswer(await send(codeVendor, wrongVerifier), NOW);
    expect(r1).toEqual({ ok: false, code: 'oauth_invalid_grant' });
    expect(JSON.stringify(r1)).not.toContain('PKCE');

    const verifier = newVerifier();
    const code2 = codeVendor.issueCode(challengeOf(verifier));
    const wrongRedirect = tokenRequest(codeDef, clientOf(codeVendor), {
      type: 'authorization_code',
      code: code2,
      verifier,
      redirectUri: 'https://elsewhere.example.com/cb',
    });
    expect(readTokenAnswer(await send(codeVendor, wrongRedirect), NOW)).toEqual({
      ok: false,
      code: 'oauth_invalid_grant',
    });
  });

  it('refuses a wrong client secret as oauth_invalid_client, with no vendor text', async () => {
    const verifier = newVerifier();
    const t = tokenRequest(
      codeDef,
      { id: codeVendor.clientId, secret: 'wrong' },
      {
        type: 'authorization_code',
        code: codeVendor.issueCode(challengeOf(verifier)),
        verifier,
        redirectUri: codeVendor.redirectUri,
      },
    );
    const read = readTokenAnswer(await send(codeVendor, t), NOW);
    expect(read).toEqual({ ok: false, code: 'oauth_invalid_client' });
  });

  it('refresh rotates the refresh token and the old one dies', async () => {
    const { read } = await signIn(codeVendor, codeDef);
    if (!read.ok) throw new Error('sign-in failed');
    const old = read.tokens.refreshToken ?? '';
    const t = tokenRequest(codeDef, clientOf(codeVendor), {
      type: 'refresh_token',
      refreshToken: old,
    });
    expect(Object.keys(t.secrets)).toEqual(['oauthClientBasic']);
    expect(new URLSearchParams(String(t.request.body)).get('refresh_token')).toBe(old);
    const next = readTokenAnswer(await send(codeVendor, t), NOW);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.tokens.refreshToken).not.toBe(old);
    expect(next.tokens.accessToken).not.toBe(read.tokens.accessToken);
    expect(codeVendor.live.refresh.has(old)).toBe(false);
    expect(readTokenAnswer(await send(codeVendor, t), NOW)).toEqual({
      ok: false,
      code: 'oauth_invalid_grant',
    });
  });

  it('a vendor that answers a refresh with the same refresh token gives back the real value', async () => {
    const { read } = await signIn(codeVendor, codeDef);
    if (!read.ok) throw new Error('sign-in failed');
    codeVendor.mode.rotate = false;
    const old = read.tokens.refreshToken ?? '';
    const t = tokenRequest(codeDef, clientOf(codeVendor), {
      type: 'refresh_token',
      refreshToken: old,
    });
    const res = await send(codeVendor, t);
    expect(Buffer.from(res.body).toString('utf8')).not.toContain('[secret]');
    const next = readTokenAnswer(res, NOW);
    expect(next.ok && next.tokens.refreshToken).toBe(old);
  });

  it('client credentials with the proof in the form: no header, nothing handed to the gate as a secret', async () => {
    const t = tokenRequest(ccDef, clientOf(ccVendor), { type: 'client_credentials' });
    expect(t.request.headers?.authorization).toBeUndefined();
    expect(t.secrets).toEqual({});
    const form = new URLSearchParams(String(t.request.body));
    expect(form.get('grant_type')).toBe('client_credentials');
    expect(form.get('scope')).toBe('me.read');
    expect(form.get('client_id')).toBe(ccVendor.clientId);
    expect(form.get('client_secret')).toBe(ccVendor.clientSecret);
    // The secret is in the form body only: never in the URL or a header.
    expect(t.request.url).not.toContain(ccVendor.clientSecret);
    expect(JSON.stringify(t.request.headers)).not.toContain(ccVendor.clientSecret);
    const res = await send(ccVendor, t);
    expect(JSON.stringify(res.call)).not.toContain(ccVendor.clientSecret);
    const read = readTokenAnswer(res, NOW);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.tokens.refreshToken).toBeUndefined();
    expect(read.tokens.expiresAt).toEqual(new Date(NOW.getTime() + 3600_000));
    expect(ccVendor.live.access.has(read.tokens.accessToken)).toBe(true);

    ccVendor.mode.expiresIn = null;
    const forever = readTokenAnswer(await send(ccVendor, t), NOW);
    expect(forever.ok && forever.tokens.expiresAt).toBeNull();

    ccVendor.mode.expiresIn = 120;
    const short = readTokenAnswer(await send(ccVendor, t), NOW);
    expect(short.ok && short.tokens.expiresAt).toEqual(new Date(NOW.getTime() + 120_000));

    expect(() =>
      tokenRequest(ccDef, clientOf(ccVendor), {
        type: 'authorization_code',
        code: 'c',
        verifier: newVerifier(),
        redirectUri: 'https://app.example.com/cb',
      }),
    ).toThrow(/has no code flow/);
    expect(() =>
      tokenRequest(codeDef, clientOf(codeVendor), { type: 'client_credentials' }),
    ).toThrow(/has no client_credentials flow/);
  });

  it('revoke kills the token at the vendor and the API refuses it after', async () => {
    const { read } = await signIn(codeVendor, codeDef);
    if (!read.ok) throw new Error('sign-in failed');
    const t = revokeRequest(codeDef, clientOf(codeVendor), read.tokens.accessToken, 'access_token');
    expect(t.request.url).toBe(`https://${CODE_HOST}/revoke`);
    expect(t.policy.hosts).toEqual([CODE_HOST]);
    expect(t.request.headers?.authorization).toBe('Basic {{secret:oauthClientBasic}}');
    expect(Object.fromEntries(new URLSearchParams(String(t.request.body)))).toEqual({
      token: read.tokens.accessToken,
      token_type_hint: 'access_token',
    });
    expect((await send(codeVendor, t)).status).toBe(200);
    expect(codeVendor.live.access.has(read.tokens.accessToken)).toBe(false);
    expect(() => revokeRequest(ccDef, clientOf(ccVendor), 'x', 'access_token')).toThrow(
      /has no revokeUrl/,
    );
  });

  it('a vendor error becomes a code without the vendor description, even one holding secrets', async () => {
    const secret = codeVendor.clientSecret;
    codeVendor.mode.error = {
      status: 400,
      error: 'invalid_scope',
      description: `scope refused for ${secret} and code abc`,
    };
    const { res, read, code, verifier } = await signIn(codeVendor, codeDef);
    expect(read).toEqual({ ok: false, code: 'oauth_invalid_scope' });
    const text = JSON.stringify(read);
    for (const needle of ['refused', secret, code, verifier]) expect(text).not.toContain(needle);
    expect(JSON.stringify(res.call)).not.toContain(secret);

    codeVendor.mode.error = {
      status: 400,
      error: 'Invalid-Grant! see https://x',
      description: 'x',
    };
    expect((await signIn(codeVendor, codeDef)).read).toEqual({
      ok: false,
      code: 'oauth_vendor_error',
    });
  });

  it('a silent vendor is the gate timeout, and the error holds no secret, code or verifier', async () => {
    const calls: unknown[] = [];
    const silent: Egress = {
      check: () => ({ ok: true, host: CODE_HOST }),
      request: async (req) => {
        calls.push(req);
        throw new EgressError('timeout', { method: req.method, host: CODE_HOST, path: '/token' });
      },
    };
    setEgressForTests(silent);
    const verifier = newVerifier();
    const code = codeVendor.issueCode(challengeOf(verifier));
    const t = tokenRequest(codeDef, clientOf(codeVendor), {
      type: 'authorization_code',
      code,
      verifier,
      redirectUri: codeVendor.redirectUri,
    });
    const error = await egress()
      .request({ ...t.request, secrets: t.secrets }, t.policy)
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(calls).toHaveLength(1);
    expect(error).toBeInstanceOf(EgressError);
    expect((error as EgressError).code).toBe('timeout');
    const shown = `${String(error)} ${JSON.stringify(error)} ${(error as Error).stack ?? ''}`;
    for (const needle of [
      codeVendor.clientSecret,
      t.secrets.oauthClientBasic ?? '',
      code,
      verifier,
    ]) {
      expect(shown).not.toContain(needle);
    }
    expect(codeVendor.requests).toHaveLength(0);
  });

  it('the recorded call of the file fake keeps the placeholder and names the secret only', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'oauth-egress-'));
    try {
      vi.stubEnv('FAKE_EGRESS_DIR', dir);
      const t = tokenRequest(codeDef, clientOf(codeVendor), {
        type: 'refresh_token',
        refreshToken: 'rt-recorded',
      });
      await egress().request({ ...t.request, secrets: t.secrets }, t.policy);
      const [call] = await readFakeEgress(dir);
      expect(call?.request.url).toBe(`https://${CODE_HOST}/token`);
      expect(call?.request.headers.authorization).toBe('Basic {{secret:oauthClientBasic}}');
      expect(call?.request.secretNames).toEqual(['oauthClientBasic']);
      const recorded = JSON.stringify({ url: call?.request.url, headers: call?.request.headers });
      expect(recorded).not.toContain(codeVendor.clientSecret);
      expect(recorded).not.toContain(t.secrets.oauthClientBasic);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('no result of any function echoes the client secret; refusals name no value', () => {
    const secret = codeVendor.clientSecret;
    const client = clientOf(codeVendor);
    const verifier = newVerifier();
    const results = [
      authorizeUrl(codeDef, {
        clientId: client.id,
        redirectUri: codeVendor.redirectUri,
        state: newState(),
        challenge: challengeOf(verifier),
      }),
      tokenRequest(codeDef, client, {
        type: 'authorization_code',
        code: 'c1',
        verifier,
        redirectUri: codeVendor.redirectUri,
      }),
      tokenRequest(codeDef, client, { type: 'refresh_token', refreshToken: 'r1' }),
      revokeRequest(codeDef, client, 'r1', 'refresh_token'),
      readTokenAnswer(answer(200, { access_token: 'a', refresh_token: 'r' }), NOW),
      readTokenAnswer(answer(401, { error: 'invalid_client', error_description: secret }), NOW),
    ];
    for (const r of results) expect(JSON.stringify(r)).not.toContain(secret);
    // With the proof in the form, the secret is in the form body and nowhere else.
    const body = tokenRequest(ccDef, clientOf(ccVendor), { type: 'client_credentials' });
    const { body: _form, ...rest } = body.request;
    expect(JSON.stringify({ ...body, request: rest })).not.toContain(ccVendor.clientSecret);
    // Refusals name no code, verifier, token or secret.
    const thrown = (f: () => unknown) => {
      try {
        f();
      } catch (e) {
        return String((e as Error).message);
      }
      return '';
    };
    const messages = [
      thrown(() =>
        tokenRequest(codeDef, client, {
          type: 'authorization_code',
          code: 'code-planted',
          verifier: `verifier-planted ${secret}`,
          redirectUri: 'https://app.example.com/cb',
        }),
      ),
      thrown(() =>
        tokenRequest(
          codeDef,
          { id: 'id', secret: '' },
          { type: 'refresh_token', refreshToken: 'rt-planted' },
        ),
      ),
      thrown(() => revokeRequest(codeDef, client, 'tok-planted', 'nope' as never)),
      thrown(() => challengeOf(`planted ${secret}`)),
    ];
    for (const m of messages) {
      expect(m).not.toBe('');
      for (const needle of ['planted', secret]) expect(m).not.toContain(needle);
    }
  });
});

describe('readTokenAnswer', () => {
  const ok = { access_token: 'at-1', token_type: 'Bearer', expires_in: 3600 };
  const bad = { ok: false, code: 'oauth_bad_answer' };

  it('takes token_type bearer in any case, or none; refuses any other type', () => {
    for (const type of ['bearer', 'Bearer', 'BEARER', undefined, null]) {
      expect(readTokenAnswer(answer(200, { ...ok, token_type: type }), NOW).ok).toBe(true);
    }
    for (const type of ['mac', 'DPoP', '', 42]) {
      expect(readTokenAnswer(answer(200, { ...ok, token_type: type }), NOW)).toEqual(bad);
    }
  });

  it('takes tokens up to 16 KiB without control characters; refuses longer, empty or other', () => {
    const at16k = 'a'.repeat(16_384);
    const read = readTokenAnswer(
      answer(200, { ...ok, access_token: at16k, refresh_token: at16k }),
      NOW,
    );
    expect(read.ok && read.tokens.accessToken).toBe(at16k);
    expect(read.ok && read.tokens.refreshToken).toBe(at16k);
    for (const token of [
      'a'.repeat(16_385),
      'é'.repeat(8193),
      '',
      'a\nb',
      'a\u0000b',
      'a\u007fb',
      42,
      null,
    ]) {
      expect(readTokenAnswer(answer(200, { ...ok, access_token: token }), NOW)).toEqual(bad);
      if (token !== null) {
        expect(readTokenAnswer(answer(200, { ...ok, refresh_token: token }), NOW)).toEqual(bad);
      }
    }
    expect(readTokenAnswer(answer(200, { token_type: 'Bearer' }), NOW)).toEqual(bad);
  });

  it('expires_in: a positive integer; none with a refresh token is one hour, none without is no expiry', () => {
    const at = (v: unknown) => readTokenAnswer(answer(200, { ...ok, expires_in: v }), NOW);
    expect(at(60)).toMatchObject({
      ok: true,
      tokens: { expiresAt: new Date(NOW.getTime() + 60_000) },
    });
    expect(at('60')).toMatchObject({
      ok: true,
      tokens: { expiresAt: new Date(NOW.getTime() + 60_000) },
    });
    for (const v of [0, -1, 1.5, '1.5', 'soon', '', true, 2 ** 31]) {
      expect(at(v)).toEqual(bad);
    }
    const withRefresh = readTokenAnswer(
      answer(200, { access_token: 'a', refresh_token: 'r' }),
      NOW,
    );
    expect(withRefresh).toEqual({
      ok: true,
      tokens: {
        accessToken: 'a',
        refreshToken: 'r',
        expiresAt: new Date(NOW.getTime() + 3600_000),
        scopes: [],
      },
    });
    const without = readTokenAnswer(answer(200, { access_token: 'a' }), NOW);
    expect(without).toEqual({
      ok: true,
      tokens: { accessToken: 'a', expiresAt: null, scopes: [] },
    });
  });

  it('scopes: the answer’s, else the ones asked for; refuses bad scope text', () => {
    const asked = ['a.read'];
    expect(readTokenAnswer(answer(200, ok), NOW, asked)).toMatchObject({
      tokens: { scopes: asked },
    });
    expect(readTokenAnswer(answer(200, { ...ok, scope: 'x  y' }), NOW, asked)).toMatchObject({
      tokens: { scopes: ['x', 'y'] },
    });
    expect(readTokenAnswer(answer(200, { ...ok, scope: 42 }), NOW)).toEqual(bad);
    expect(readTokenAnswer(answer(200, { ...ok, scope: 'a"b' }), NOW)).toEqual(bad);
  });

  it('scopes: a token repeated there is dropped, a short one too, and never refuses the answer', () => {
    const repeated = { access_token: 'at7', refresh_token: 'r-long-token', scope: '' };
    repeated.scope = 'at7 r-long-token t:r-long-token at7.read mail';
    expect(readTokenAnswer(answer(200, repeated), NOW)).toMatchObject({
      ok: true,
      // Only the whole word: text as short as `at7` stands in honest scopes.
      tokens: { accessToken: 'at7', refreshToken: 'r-long-token', scopes: ['at7.read', 'mail'] },
    });
  });

  it('a vendor error is oauth_<error> when plain, else oauth_vendor_error; no vendor text at all', () => {
    const r = readTokenAnswer(
      answer(400, {
        error: 'invalid_grant',
        error_description: 'Refresh token planted-description expired',
        error_uri: 'https://vendor.example.com/planted',
      }),
      NOW,
    );
    expect(r).toEqual({ ok: false, code: 'oauth_invalid_grant' });
    expect(JSON.stringify(r)).not.toContain('planted');
    // An error member wins even with 200 (some vendors answer errors so).
    expect(readTokenAnswer(answer(200, { ...ok, error: 'access_denied' }), NOW)).toEqual({
      ok: false,
      code: 'oauth_access_denied',
    });
    for (const e of ['Invalid', 'a-b', 'x'.repeat(41), '', 42, { planted: 1 }]) {
      expect(readTokenAnswer(answer(400, { error: e }), NOW)).toEqual({
        ok: false,
        code: 'oauth_vendor_error',
      });
      expect(vendorErrorCode(e)).toBe('oauth_vendor_error');
    }
    expect(vendorErrorCode('x'.repeat(40))).toBe(`oauth_${'x'.repeat(40)}`);
    expect(vendorErrorCode('temporarily_unavailable')).toBe('oauth_temporarily_unavailable');
  });

  it('anything else is oauth_bad_answer', () => {
    for (const res of [
      answer(200, 'not json planted'),
      answer(200, '[1]'),
      answer(200, 'null'),
      answer(200, '"text"'),
      answer(500, '<html>planted</html>'),
      answer(503, { message: 'planted' }),
      answer(302, ok),
      { ...answer(200, ok), body: new Uint8Array([0xff, 0xfe, 0x7b]) },
    ]) {
      expect(readTokenAnswer(res, NOW)).toEqual(bad);
    }
  });
});

describe('oauthUsable', () => {
  it('needs connectors.oauth and the connector’s own feature for an OAuth connector', () => {
    const own = { ...codeDef, feature: 'connectors.http' } as ConnectorDef;
    expect(oauthUsable(own, [])).toBe(false);
    expect(oauthUsable(own, ['connectors.http'])).toBe(false);
    expect(oauthUsable(own, ['connectors.oauth'])).toBe(false);
    expect(oauthUsable(own, ['connectors.http', 'connectors.oauth'])).toBe(true);
    expect(oauthUsable(codeDef, ['connectors.oauth'])).toBe(true);
  });

  it('a connector without oauth needs only its own feature', () => {
    expect(oauthUsable(slack, ['connectors.slack'])).toBe(true);
    expect(oauthUsable(slack, ['connectors.oauth'])).toBe(false);
    expect(oauthUsable(http, ['connectors.http'])).toBe(true);
  });
});
