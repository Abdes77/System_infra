// The generic OIDC issuers of the stand-in (T12ES02; docs/design/part-12.md section 8): a client
// per connection, PKCE S256, a code that works once, client authentication by Basic and by form,
// every fault, two issuers kept apart, and `openid-client` discovery plus a full code flow over
// HTTPS through the outgoing-call gate (`createTestEgress` of @erp/egress/testing).
import { createHash, randomBytes, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as client from 'openid-client';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import { createTestEgress } from '../../../packages/egress/src/testing.ts';
import { startIdpMock } from '../server.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

type Mock = Awaited<ReturnType<typeof startIdpMock>>;
type Claims = Record<string, unknown>;

const REDIRECT = 'https://acme.example.test/api/sso/oidc/callback';
const CLIENT_ID = 'acme-client';
const SECRET = 'acme-secret/with+odd chars&=';
const PERSON = {
  sub: 'dir-user-1',
  email: 'ada@corp.example.test',
  name: 'Ada Lovelace',
  groups: ['Engineering', 'Admins'],
  emailVerified: true,
};

let mock: Mock;
beforeAll(async () => {
  mock = await startIdpMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await post('/control/reset', {});
  await registerClient('acme');
});

async function post(path: string, body: unknown, base = mock): Promise<Response> {
  return fetch(`${base.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function registerClient(issuer: string, extra: Record<string, unknown> = {}) {
  const res = await post('/control/oidc-client', {
    issuer,
    clientId: CLIENT_ID,
    clientSecret: SECRET,
    redirectUris: [REDIRECT],
    ...extra,
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { issuer: string; clientId: string };
}

async function setNext(issuer: string, extra: Record<string, unknown> = {}) {
  const res = await post('/control/next', { provider: `oidc:${issuer}`, ...PERSON, ...extra });
  expect(res.status).toBe(200);
}

function pkce() {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

/** Authorize as a browser would; answers the redirect's query. */
async function authorize(issuer: string, params: Record<string, string> = {}) {
  const { verifier, challenge } = pkce();
  const query = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT,
    response_type: 'code',
    scope: 'openid email profile',
    state: 'st-1',
    nonce: 'nonce-1',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    ...params,
  });
  const res = await fetch(`${mock.url}/oidc/${issuer}/authorize?${query}`, { redirect: 'manual' });
  const location = res.headers.get('location');
  return { res, verifier, query: location ? new URL(location).searchParams : undefined };
}

type Auth = 'basic' | 'post' | 'none';

async function exchange(issuer: string, form: Record<string, string>, auth: Auth = 'basic') {
  const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded' };
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    redirect_uri: REDIRECT,
    ...form,
  });
  if (auth === 'basic') {
    const enc = (v: string) => encodeURIComponent(v).replace(/%20/g, '+');
    headers.authorization = `Basic ${Buffer.from(`${enc(CLIENT_ID)}:${enc(SECRET)}`).toString('base64')}`;
  } else if (auth === 'post') {
    body.set('client_id', CLIENT_ID);
    body.set('client_secret', SECRET);
  }
  return fetch(`${mock.url}/oidc/${issuer}/token`, { method: 'POST', headers, body });
}

/** A whole sign-in; answers the token response body. */
async function signIn(issuer: string, auth: Auth = 'basic') {
  const { verifier, query } = await authorize(issuer);
  const res = await exchange(
    issuer,
    { code: query?.get('code') ?? '', code_verifier: verifier },
    auth,
  );
  expect(res.status).toBe(200);
  return (await res.json()) as { access_token: string; id_token: string; token_type: string };
}

function decode(jwt: string): { header: Claims; claims: Claims; valid: boolean } {
  const [head, body, sig] = jwt.split('.') as [string, string, string];
  return {
    header: JSON.parse(Buffer.from(head, 'base64url').toString()),
    claims: JSON.parse(Buffer.from(body, 'base64url').toString()),
    valid: verify(
      'RSA-SHA256',
      Buffer.from(`${head}.${body}`),
      mock.publicKey(),
      Buffer.from(sig, 'base64url'),
    ),
  };
}

describe('registering', () => {
  it('answers the issuer address and refuses a bad registration', async () => {
    const registered = await registerClient('beta');
    expect(registered).toEqual({ issuer: `${mock.url}/oidc/beta`, clientId: CLIENT_ID });
    for (const body of [
      { issuer: 'bad/name', clientId: 'c', clientSecret: 's', redirectUris: [REDIRECT] },
      { issuer: 'x', clientSecret: 's', redirectUris: [REDIRECT] },
      { issuer: 'x', clientId: 'c', redirectUris: [REDIRECT] },
      { issuer: 'x', clientId: 'c', clientSecret: 's', redirectUris: [] },
      { issuer: 'x', clientId: 'c', clientSecret: 's', redirectUris: ['not a url'] },
      { issuer: 'x', clientId: 'c', clientSecret: 's', redirectUris: ['javascript:alert(1)'] },
      {
        issuer: 'x',
        clientId: 'c',
        clientSecret: 's',
        redirectUris: [REDIRECT],
        tokenIssuer: 'not a url',
      },
    ]) {
      expect((await post('/control/oidc-client', body)).status).toBe(400);
    }
  });

  it('serves nothing for an issuer that was never registered, and forgets all on reset', async () => {
    const url = `${mock.url}/oidc/ghost/.well-known/openid-configuration`;
    expect((await fetch(url)).status).toBe(404);
    expect((await fetch(`${mock.url}/oidc/acme/.well-known/openid-configuration`)).status).toBe(
      200,
    );
    await post('/control/reset', {});
    expect((await fetch(`${mock.url}/oidc/acme/.well-known/openid-configuration`)).status).toBe(
      404,
    );
  });

  it('validates /control/next for a generic issuer', async () => {
    for (const body of [
      { provider: 'oidc:bad/name', sub: 's', email: 'a@b.test' },
      { provider: 'oidc:acme', email: 'a@b.test' },
      { provider: 'oidc:acme', sub: 's' },
      { provider: 'oidc:acme', sub: 's', email: 'a@b.test', groups: 'one' },
      { provider: 'oidc:acme', sub: 's', email: 'a@b.test', name: 7 },
      { provider: 'oidc:acme', sub: 's', email: 'a@b.test', fault: 'wrapped' },
      { provider: 'oidc:acme', sub: 's', email: 'a@b.test', claims: ['hd'] },
      { provider: 'oidc:acme', sub: 's', email: 'a@b.test', claims: null },
      ...['iss', 'aud', 'sub', 'exp', 'iat', 'nonce'].map((name) => ({
        provider: 'oidc:acme',
        sub: 's',
        email: 'a@b.test',
        claims: { [name]: 'x' },
      })),
    ]) {
      expect((await post('/control/next', body)).status).toBe(400);
    }
  });
});

describe('discovery', () => {
  it('serves the metadata of its own issuer, with S256 only and both secret methods', async () => {
    const res = await fetch(`${mock.url}/oidc/acme/.well-known/openid-configuration`);
    expect(res.status).toBe(200);
    const meta = (await res.json()) as Record<string, unknown>;
    expect(meta).toMatchObject({
      issuer: `${mock.url}/oidc/acme`,
      authorization_endpoint: `${mock.url}/oidc/acme/authorize`,
      token_endpoint: `${mock.url}/oidc/acme/token`,
      userinfo_endpoint: `${mock.url}/oidc/acme/userinfo`,
      jwks_uri: `${mock.url}/oidc/acme/jwks`,
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
    });
    const keys = (await (await fetch(String(meta.jwks_uri))).json()) as { keys: { kid: string }[] };
    expect(keys.keys).toHaveLength(1);
  });
});

describe('the code flow', () => {
  it('signs a person in with PKCE: state and nonce kept, the token verifies against the key set', async () => {
    await setNext('acme', {});
    const { res, query, verifier } = await authorize('acme');
    expect(res.status).toBe(302);
    expect(query?.get('state')).toBe('st-1');
    expect(new URL(res.headers.get('location') ?? '').origin).toBe('https://acme.example.test');
    const token = await exchange('acme', {
      code: query?.get('code') ?? '',
      code_verifier: verifier,
    });
    expect(token.status).toBe(200);
    const body = (await token.json()) as {
      id_token: string;
      access_token: string;
      token_type: string;
    };
    expect(body.token_type).toBe('Bearer');
    const { header, claims, valid } = decode(body.id_token);
    expect(valid).toBe(true);
    expect(header).toMatchObject({ alg: 'RS256', kid: 'idp-mock-key-1' });
    expect(claims).toMatchObject({
      iss: `${mock.url}/oidc/acme`,
      aud: CLIENT_ID,
      nonce: 'nonce-1',
      sub: PERSON.sub,
      email: PERSON.email,
      email_verified: true,
      name: PERSON.name,
      groups: PERSON.groups,
    });
    expect(Number(claims.exp)).toBeGreaterThan(Date.now() / 1000);
    const info = await fetch(`${mock.url}/oidc/acme/userinfo`, {
      headers: { authorization: `Bearer ${body.access_token}` },
    });
    expect(await info.json()).toMatchObject({
      sub: PERSON.sub,
      email: PERSON.email,
      groups: PERSON.groups,
    });
    expect((await fetch(`${mock.url}/oidc/acme/userinfo`)).status).toBe(401);
  });

  it('signs in with client_secret_post too, and the default person when no next was set', async () => {
    const body = await signIn('acme', 'post');
    const { claims, valid } = decode(body.id_token);
    expect(valid).toBe(true);
    expect(claims).toMatchObject({ sub: 'oidc-user-1', email: 'oidc.user@example.test' });
  });

  it('puts further claims into the token as they are given, for that sign-in only', async () => {
    await setNext('acme', {
      emailVerified: undefined,
      claims: { hd: 'corp.example.test', email_verified: 'true' },
    });
    expect(decode((await signIn('acme')).id_token).claims).toMatchObject({
      sub: PERSON.sub,
      hd: 'corp.example.test',
      email_verified: 'true',
    });
    expect(decode((await signIn('acme')).id_token).claims.hd).toBeUndefined();
  });

  it("a client's tokenIssuer is the iss of its tokens; the metadata keeps its own issuer", async () => {
    const tokenIssuer = 'https://issuer.example.test';
    expect((await registerClient('acme', { tokenIssuer })).issuer).toBe(`${mock.url}/oidc/acme`);
    expect(decode((await signIn('acme')).id_token).claims.iss).toBe(tokenIssuer);
    await registerClient('acme');
    expect(decode((await signIn('acme')).id_token).claims.iss).toBe(`${mock.url}/oidc/acme`);
  });

  it('uses a next once', async () => {
    await setNext('acme');
    expect(decode((await signIn('acme')).id_token).claims.sub).toBe(PERSON.sub);
    expect(decode((await signIn('acme')).id_token).claims.sub).toBe('oidc-user-1');
  });

  it('refuses a code used twice, for any reason', async () => {
    const { query, verifier } = await authorize('acme');
    const code = query?.get('code') ?? '';
    expect((await exchange('acme', { code, code_verifier: verifier })).status).toBe(200);
    const again = await exchange('acme', { code, code_verifier: verifier });
    expect(again.status).toBe(400);
    expect(await again.json()).toMatchObject({ error: 'invalid_grant' });
  });

  it('refuses a wrong code_verifier, a missing one, and burns the code', async () => {
    const { query, verifier } = await authorize('acme');
    const code = query?.get('code') ?? '';
    const wrong = await exchange('acme', { code, code_verifier: pkce().verifier });
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toMatchObject({ error: 'invalid_grant' });
    expect((await exchange('acme', { code, code_verifier: verifier })).status).toBe(400);
    const second = await authorize('acme');
    expect((await exchange('acme', { code: second.query?.get('code') ?? '' })).status).toBe(400);
  });

  it('refuses a wrong secret and an unknown client (401) without burning the code', async () => {
    const { query, verifier } = await authorize('acme');
    const code = query?.get('code') ?? '';
    const form = { code, code_verifier: verifier };
    const bad = await fetch(`${mock.url}/oidc/acme/token`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: `Basic ${Buffer.from(`${CLIENT_ID}:wrong`).toString('base64')}`,
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        redirect_uri: REDIRECT,
        ...form,
      }),
    });
    expect(bad.status).toBe(401);
    expect(bad.headers.get('www-authenticate')).toMatch(/^Basic/);
    expect((await exchange('acme', form, 'none')).status).toBe(401);
    expect((await exchange('acme', form)).status).toBe(200);
  });

  it('refuses another redirect_uri at the token endpoint', async () => {
    const { query, verifier } = await authorize('acme');
    const res = await exchange('acme', {
      code: query?.get('code') ?? '',
      code_verifier: verifier,
      redirect_uri: 'https://evil.example.test/cb',
    });
    expect(res.status).toBe(400);
  });
});

describe('authorize refusals', () => {
  it('answers 400 (never a redirect) for an unknown client or an unregistered redirect address', async () => {
    for (const params of [
      { client_id: 'someone-else' },
      { redirect_uri: 'https://evil.example.test/cb' },
      { redirect_uri: `${REDIRECT}/extra` },
      { redirect_uri: '' },
    ]) {
      const { res } = await authorize('acme', params);
      expect(res.status).toBe(400);
      expect(res.headers.get('location')).toBeNull();
    }
  });

  it('redirects an error, with the state, when PKCE S256 is missing or not S256', async () => {
    for (const params of [
      { code_challenge: '' },
      { code_challenge_method: 'plain' },
      { code_challenge_method: '' },
    ]) {
      const { res, query } = await authorize('acme', params);
      expect(res.status).toBe(302);
      expect(query?.get('error')).toBe('invalid_request');
      expect(query?.get('state')).toBe('st-1');
      expect(query?.get('code')).toBeNull();
    }
    const { query } = await authorize('acme', { response_type: 'token' });
    expect(query?.get('error')).toBe('unsupported_response_type');
  });

  it('keeps no state or nonce it was not given', async () => {
    const { query } = await authorize('acme', { state: '', nonce: '' });
    expect(query?.get('code')).not.toBeNull();
  });
});

describe('faults', () => {
  async function claimsWith(fault: string) {
    await setNext('acme', { fault });
    return decode((await signIn('acme')).id_token);
  }

  it('audience: another client id', async () => {
    const { claims, valid } = await claimsWith('audience');
    expect(valid).toBe(true);
    expect(claims.aud).toBe('another-client-id');
    expect(claims.iss).toBe(`${mock.url}/oidc/acme`);
  });

  it('issuer: another issuer', async () => {
    const { claims, valid } = await claimsWith('issuer');
    expect(valid).toBe(true);
    expect(claims.iss).toBe('https://issuer.invalid');
    expect(claims.aud).toBe(CLIENT_ID);
  });

  it('nonce: not the one sent', async () => {
    const { claims, valid } = await claimsWith('nonce');
    expect(valid).toBe(true);
    expect(claims.nonce).toBe('nonce-1-not-the-one-sent');
  });

  it('expired: an hour ago', async () => {
    const { claims, valid } = await claimsWith('expired');
    expect(valid).toBe(true);
    expect(Number(claims.exp)).toBeLessThan(Date.now() / 1000 - 3000);
  });

  it('signature: signed by a key the key set does not hold', async () => {
    const { claims, valid } = await claimsWith('signature');
    expect(valid).toBe(false);
    expect(claims.iss).toBe(`${mock.url}/oidc/acme`);
    expect(claims.aud).toBe(CLIENT_ID);
  });
});

describe('two connections are two issuers', () => {
  it('keeps clients, codes, tokens and people apart', async () => {
    await registerClient('beta', { clientSecret: 'beta-secret' });
    await setNext('acme', { sub: 'a-person' });
    await setNext('beta', { sub: 'b-person' });
    const a = decode((await signIn('acme')).id_token).claims;
    expect(a).toMatchObject({ sub: 'a-person', iss: `${mock.url}/oidc/acme` });
    // beta has another secret: the acme secret is refused there.
    const { query, verifier } = await authorize('beta');
    expect(
      (await exchange('beta', { code: query?.get('code') ?? '', code_verifier: verifier })).status,
    ).toBe(401);
    // a code of one issuer is not accepted by the other
    const acme = await authorize('acme');
    await registerClient('gamma');
    const cross = await exchange('gamma', {
      code: acme.query?.get('code') ?? '',
      code_verifier: acme.verifier,
    });
    expect(cross.status).toBe(400);
    // an access token of one issuer does not open the other's userinfo
    const token = await signIn('acme');
    const other = await fetch(`${mock.url}/oidc/gamma/userinfo`, {
      headers: { authorization: `Bearer ${token.access_token}` },
    });
    expect(other.status).toBe(401);
    expect(decode((await signIn('gamma')).id_token).claims.iss).toBe(`${mock.url}/oidc/gamma`);
  });

  it('leaves a person set for one issuer to that issuer', async () => {
    await registerClient('beta');
    await setNext('beta', { sub: 'b-person' });
    expect(decode((await signIn('acme')).id_token).claims.sub).toBe('oidc-user-1');
    expect(decode((await signIn('beta')).id_token).claims.sub).toBe('b-person');
  });
});

describe('openid-client against the stand-in', () => {
  it('discovers and runs a whole code flow with PKCE over http', async () => {
    const config = await client.discovery(
      new URL(`${mock.url}/oidc/acme`),
      CLIENT_ID,
      undefined,
      client.ClientSecretBasic(SECRET),
      { execute: [client.allowInsecureRequests, client.enableNonRepudiationChecks] },
    );
    await setNext('acme');
    const flow = await runFlow(config, (url) => fetch(url, { redirect: 'manual' }));
    expect(flow.claims()).toMatchObject({
      sub: PERSON.sub,
      email: PERSON.email,
      name: PERSON.name,
    });
  });
});

async function runFlow(
  config: client.Configuration,
  browser: (url: string) => Promise<Response>,
): Promise<client.TokenEndpointResponse & client.TokenEndpointResponseHelpers> {
  const codeVerifier = client.randomPKCECodeVerifier();
  const nonce = client.randomNonce();
  const state = client.randomState();
  const url = client.buildAuthorizationUrl(config, {
    redirect_uri: REDIRECT,
    scope: 'openid email profile',
    code_challenge: await client.calculatePKCECodeChallenge(codeVerifier),
    code_challenge_method: 'S256',
    nonce,
    state,
  });
  const res = await browser(url.href);
  expect(res.status).toBe(302);
  const callback = new URL(res.headers.get('location') ?? '');
  return client.authorizationCodeGrant(config, callback, {
    pkceCodeVerifier: codeVerifier,
    expectedNonce: nonce,
    expectedState: state,
    idTokenExpected: true,
  });
}

// ---------- HTTPS behind a public name, through the outgoing-call gate ----------

describe('https behind a public name, through the gate', () => {
  const cert = readFileSync(
    new URL('../../../packages/egress/src/testing/cert.pem', import.meta.url),
    'utf8',
  );
  const key = readFileSync(
    new URL('../../../packages/egress/src/testing/key.pem', import.meta.url),
    'utf8',
  );
  const PUBLIC = 'https://idp.test';
  let tls: Mock;
  beforeAll(async () => {
    tls = await startIdpMock({ port: 0, tls: { cert, key }, publicBase: PUBLIC });
  });
  afterAll(async () => {
    await tls.close();
  });

  const gate = () =>
    createTestEgress({
      resolve: { 'idp.test': ['93.184.216.34'] },
      connect: { 'idp.test': tls.connectTarget },
    });
  const policy = { hosts: ['idp.test'] };

  /** A control call, through the gate like everything else. */
  const control = (path: string, body: unknown) =>
    gate().request(
      {
        method: 'POST',
        url: `${PUBLIC}${path}`,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      },
      policy,
    );

  /** `fetch` for openid-client: every call goes through the gate. */
  const gateFetch: client.CustomFetch = async (url, options) => {
    const egress = gate();
    const body = options.body == null ? undefined : String(options.body);
    const res = await egress.request(
      {
        method: options.method as 'GET' | 'POST',
        url,
        headers: Object.fromEntries(new Headers(options.headers as HeadersInit).entries()),
        ...(body === undefined ? {} : { body }),
      },
      policy,
    );
    return new Response(res.body.length === 0 ? null : res.body, {
      status: res.status,
      headers: res.headers,
    });
  };

  it('serves https on the loopback address and names itself by the public base', async () => {
    expect(tls.url).toBe(PUBLIC);
    expect(tls.localUrl).toMatch(/^https:\/\/127\.0\.0\.1:\d+$/);
    expect(tls.connectTarget).toEqual({ address: '127.0.0.1', port: tls.port });
  });

  it('builds every address of an issuer from the public base', async () => {
    await control('/control/oidc-client', {
      issuer: 'acme',
      clientId: CLIENT_ID,
      clientSecret: SECRET,
      redirectUris: [REDIRECT],
    });
    const res = await gate().request(
      { method: 'GET', url: `${PUBLIC}/oidc/acme/.well-known/openid-configuration` },
      policy,
    );
    expect(res.status).toBe(200);
    const meta = JSON.parse(Buffer.from(res.body).toString()) as Record<string, string>;
    expect(meta.issuer).toBe(`${PUBLIC}/oidc/acme`);
    expect(meta.token_endpoint).toBe(`${PUBLIC}/oidc/acme/token`);
    expect(meta.jwks_uri).toBe(`${PUBLIC}/oidc/acme/jwks`);
  });

  it('runs openid-client discovery and a whole code flow through createTestEgress', async () => {
    await control('/control/reset', {});
    await control('/control/oidc-client', {
      issuer: 'acme',
      clientId: CLIENT_ID,
      clientSecret: SECRET,
      redirectUris: [REDIRECT],
    });
    await control('/control/next', { provider: 'oidc:acme', ...PERSON });
    const config = await client.discovery(
      new URL(`${PUBLIC}/oidc/acme`),
      CLIENT_ID,
      undefined,
      client.ClientSecretPost(SECRET),
      { execute: [client.enableNonRepudiationChecks], [client.customFetch]: gateFetch },
    );
    expect(config.serverMetadata().issuer).toBe(`${PUBLIC}/oidc/acme`);
    const flow = await runFlow(config, async (url) => {
      const res = await gate().request({ method: 'GET', url }, policy);
      return new Response(null, { status: res.status, headers: res.headers });
    });
    expect(flow.claims()).toMatchObject({
      iss: `${PUBLIC}/oidc/acme`,
      sub: PERSON.sub,
      email: PERSON.email,
      groups: PERSON.groups,
    });
  });

  it('refuses a plain-http connection to the TLS port', async () => {
    await expect(fetch(`http://127.0.0.1:${tls.port}/health`)).rejects.toThrow();
  });
});
