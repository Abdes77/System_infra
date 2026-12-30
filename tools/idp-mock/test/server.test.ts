// The stand-in identity provider: both shapes, the round trip of each provider with the token
// checked against the served keys, every fault, reset, a code that works once, loopback only.
import { createPublicKey, verify } from 'node:crypto';
import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import { DEFAULT_IDENTITY, DEFAULT_TID, startIdpMock } from '../server.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

type Mock = Awaited<ReturnType<typeof startIdpMock>>;
type Claims = Record<string, unknown>;

let mock: Mock;
beforeAll(async () => {
  mock = await startIdpMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await post('/control/reset', {});
});

const REDIRECT = 'http://app.localhost:3000/api/auth/callback/x';
const CLIENT = 'client-id-1';

async function post(path: string, body: unknown): Promise<Response> {
  return fetch(`${mock.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const PATHS = {
  google: {
    authorize: '/google/authorize',
    token: '/google/token',
    keys: '/google/jwks',
  },
  microsoft: {
    authorize: '/microsoft/common/oauth2/v2.0/authorize',
    token: '/microsoft/common/oauth2/v2.0/token',
    keys: '/microsoft/common/discovery/v2.0/keys',
  },
} as const;
type Provider = keyof typeof PATHS;

/** Authorize, answering the redirect's code and state. */
async function authorize(provider: Provider, params: Record<string, string> = {}) {
  const query = new URLSearchParams({
    client_id: CLIENT,
    redirect_uri: REDIRECT,
    state: 'st-1',
    response_type: 'code',
    ...params,
  });
  const res = await fetch(`${mock.url}${PATHS[provider].authorize}?${query}`, {
    redirect: 'manual',
  });
  return res;
}

async function exchange(provider: Provider, code: string, extra: Record<string, string> = {}) {
  return fetch(`${mock.url}${PATHS[provider].token}`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: CLIENT,
      client_secret: 'any',
      ...extra,
    }),
  });
}

async function signIn(provider: Provider, params: Record<string, string> = {}) {
  const res = await authorize(provider, params);
  expect(res.status).toBe(302);
  const location = new URL(res.headers.get('location') ?? '');
  const code = location.searchParams.get('code') ?? '';
  const token = await exchange(provider, code);
  expect(token.status).toBe(200);
  return {
    location,
    body: (await token.json()) as {
      id_token: string;
      access_token: string;
      token_type: string;
    },
  };
}

/** The claims of a token whose RS256 signature verifies against the served key set. */
async function verified(provider: Provider, jwt: string): Promise<Claims | 'bad-signature'> {
  const [head, body, signature] = jwt.split('.');
  const header = JSON.parse(Buffer.from(head, 'base64url').toString());
  expect(header.alg).toBe('RS256');
  const set = (await (await fetch(`${mock.url}${PATHS[provider].keys}`)).json()) as {
    keys: (JsonWebKey & { kid: string })[];
  };
  const jwk = set.keys.find((k) => k.kid === header.kid);
  expect(jwk).toBeDefined();
  const ok = verify(
    'RSA-SHA256',
    Buffer.from(`${head}.${body}`),
    createPublicKey({ key: jwk as JsonWebKey, format: 'jwk' }),
    Buffer.from(signature, 'base64url'),
  );
  return ok ? (JSON.parse(Buffer.from(body, 'base64url').toString()) as Claims) : 'bad-signature';
}

describe('plumbing', () => {
  it('answers /health and 404 for an unknown address', async () => {
    expect((await fetch(`${mock.url}/health`)).status).toBe(200);
    expect((await fetch(`${mock.url}/nothing`)).status).toBe(404);
  });

  it('serves the Google discovery document with its own addresses', async () => {
    const doc = await (await fetch(`${mock.url}/google/.well-known/openid-configuration`)).json();
    expect(doc).toMatchObject({
      issuer: `${mock.url}/google`,
      authorization_endpoint: `${mock.url}/google/authorize`,
      token_endpoint: `${mock.url}/google/token`,
      jwks_uri: `${mock.url}/google/jwks`,
      userinfo_endpoint: `${mock.url}/google/userinfo`,
    });
  });

  it('serves one public RSA key, with no private part, on both key addresses', async () => {
    const a = await (await fetch(`${mock.url}/google/jwks`)).json();
    const b = await (await fetch(`${mock.url}/microsoft/common/discovery/v2.0/keys`)).json();
    expect(a).toEqual(b);
    expect(a.keys).toHaveLength(1);
    expect(a.keys[0]).toMatchObject({ kty: 'RSA', alg: 'RS256', use: 'sig' });
    expect(a.keys[0].d).toBeUndefined();
  });

  it('refuses an authorize without redirect_uri and a control body that is not valid', async () => {
    const res = await fetch(`${mock.url}/google/authorize?client_id=x`, {
      redirect: 'manual',
    });
    expect(res.status).toBe(400);
    for (const body of [
      { provider: 'github', sub: 's', email: 'a@b.test' },
      { provider: 'google', email: 'a@b.test' },
      { provider: 'google', sub: 's', email: 'a@b.test', fault: 'weather' },
      { provider: 'microsoft', sub: 's', email: 'a@b.test', tid: 'a/b' },
      {
        provider: 'microsoft',
        sub: 's',
        email: 'a@b.test',
        verifiedPrimary: 'a@b.test',
      },
    ])
      expect((await post('/control/next', body)).status).toBe(400);
  });
});

describe('Google round trip', () => {
  it('redirects with code and state, and issues a verifiable id token with the nonce', async () => {
    await post('/control/next', {
      provider: 'google',
      sub: 'g-42',
      email: 'ada@example.test',
      emailVerified: true,
    });
    const { location, body } = await signIn('google', { nonce: 'n-1' });
    expect(`${location.origin}${location.pathname}`).toBe(REDIRECT);
    expect(location.searchParams.get('state')).toBe('st-1');
    expect(body.token_type).toBe('Bearer');
    const claims = (await verified('google', body.id_token)) as Claims;
    expect(claims).toMatchObject({
      iss: `${mock.url}/google`,
      aud: CLIENT,
      sub: 'g-42',
      email: 'ada@example.test',
      email_verified: true,
      nonce: 'n-1',
    });
    expect(claims.exp as number).toBeGreaterThan(Date.now() / 1000);
    expect(claims.iat as number).toBeLessThanOrEqual(Date.now() / 1000);
  });

  it('answers userinfo for the access token, 401 without one', async () => {
    await post('/control/next', {
      provider: 'google',
      sub: 'g-1',
      email: 'a@b.test',
      emailVerified: false,
    });
    const { body } = await signIn('google');
    const res = await fetch(`${mock.url}/google/userinfo`, {
      headers: { authorization: `Bearer ${body.access_token}` },
    });
    expect(await res.json()).toEqual({
      sub: 'g-1',
      email: 'a@b.test',
      email_verified: false,
    });
    expect((await fetch(`${mock.url}/google/userinfo`)).status).toBe(401);
  });

  it('signs in the default person when nothing was set, and uses what was set once', async () => {
    const first = await signIn('google');
    expect(await verified('google', first.body.id_token)).toMatchObject({
      sub: DEFAULT_IDENTITY.google.sub,
      email: DEFAULT_IDENTITY.google.email,
    });
    await post('/control/next', {
      provider: 'google',
      sub: 'once',
      email: 'o@b.test',
      emailVerified: true,
    });
    expect(await verified('google', (await signIn('google')).body.id_token)).toMatchObject({
      sub: 'once',
    });
    expect(await verified('google', (await signIn('google')).body.id_token)).toMatchObject({
      sub: DEFAULT_IDENTITY.google.sub,
    });
  });
});

describe('Microsoft round trip', () => {
  it('issues tid, oid, the matching iss and the verified lists', async () => {
    await post('/control/next', {
      provider: 'microsoft',
      sub: 'oid-7',
      email: 'bo@corp.test',
      verifiedPrimary: ['bo@corp.test'],
      tid: 'tenant-abc',
    });
    const { location, body } = await signIn('microsoft', { nonce: 'n-2' });
    expect(location.searchParams.get('state')).toBe('st-1');
    const claims = (await verified('microsoft', body.id_token)) as Claims;
    expect(claims).toMatchObject({
      iss: `${mock.url}/microsoft/tenant-abc/v2.0`,
      aud: CLIENT,
      tid: 'tenant-abc',
      oid: 'oid-7',
      email: 'bo@corp.test',
      verified_primary_email: ['bo@corp.test'],
    });
    expect(claims.email_verified).toBeUndefined();
    expect(claims.verified_secondary_email).toBeUndefined();
  });

  it('carries email_verified when set and uses the default tid', async () => {
    await post('/control/next', {
      provider: 'microsoft',
      sub: 'o',
      email: 'c@d.test',
      emailVerified: true,
    });
    const claims = (await verified(
      'microsoft',
      (
        await signIn('microsoft')
      ).body.id_token,
    )) as Claims;
    expect(claims).toMatchObject({
      email_verified: true,
      tid: DEFAULT_TID,
      iss: `${mock.url}/microsoft/${DEFAULT_TID}/v2.0`,
    });
  });

  it('keeps the providers apart: a Google code is no Microsoft code', async () => {
    const res = await authorize('google');
    const code = new URL(res.headers.get('location') ?? '').searchParams.get('code') ?? '';
    const wrong = await exchange('microsoft', code);
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toMatchObject({ error: 'invalid_grant' });
  });
});

describe('codes', () => {
  it('works once; an unknown code, a reused code and another redirect_uri answer 400 invalid_grant', async () => {
    const code = (await authorize('google')).headers.get('location') ?? '';
    const value = new URL(code).searchParams.get('code') ?? '';
    expect((await exchange('google', value)).status).toBe(200);
    const again = await exchange('google', value);
    expect(again.status).toBe(400);
    expect(await again.json()).toMatchObject({ error: 'invalid_grant' });
    expect((await exchange('google', 'never-issued')).status).toBe(400);
    const other =
      new URL((await authorize('google')).headers.get('location') ?? '').searchParams.get('code') ??
      '';
    expect(
      (
        await exchange('google', other, {
          redirect_uri: 'http://elsewhere.test/cb',
        })
      ).status,
    ).toBe(400);
  });
});

describe('faults', () => {
  const sub = 'f-1';
  const set = (provider: Provider, fault: string) =>
    post('/control/next', {
      provider,
      sub,
      email: 'f@b.test',
      emailVerified: true,
      fault,
    });

  for (const provider of ['google', 'microsoft'] as const) {
    const good = (claims: Claims) => {
      expect(claims.sub ?? claims.oid).toBe(sub);
      expect(claims.aud).toBe(CLIENT);
      expect(String(claims.iss)).toContain(mock.url);
      expect(claims.exp as number).toBeGreaterThan(Date.now() / 1000);
    };

    it(`${provider}: audience breaks only aud`, async () => {
      await set(provider, 'audience');
      const claims = (await verified(
        provider,
        (
          await signIn(provider, { nonce: 'n' })
        ).body.id_token,
      )) as Claims;
      expect(claims.aud).not.toBe(CLIENT);
      expect(String(claims.iss)).toContain(mock.url);
      expect(claims.nonce).toBe('n');
      expect(claims.exp as number).toBeGreaterThan(Date.now() / 1000);
    });

    it(`${provider}: issuer breaks only iss`, async () => {
      await set(provider, 'issuer');
      const claims = (await verified(
        provider,
        (
          await signIn(provider, { nonce: 'n' })
        ).body.id_token,
      )) as Claims;
      expect(String(claims.iss)).not.toContain(mock.url);
      expect(claims.aud).toBe(CLIENT);
      expect(claims.nonce).toBe('n');
    });

    it(`${provider}: nonce answers another nonce, the rest sound`, async () => {
      await set(provider, 'nonce');
      const claims = (await verified(
        provider,
        (
          await signIn(provider, { nonce: 'n' })
        ).body.id_token,
      )) as Claims;
      expect(claims.nonce).not.toBe('n');
      good(claims);
    });

    it(`${provider}: signature is signed by a key the key set does not hold`, async () => {
      await set(provider, 'signature');
      expect(await verified(provider, (await signIn(provider, { nonce: 'n' })).body.id_token)).toBe(
        'bad-signature',
      );
    });

    it(`${provider}: expired has exp in the past, the rest sound`, async () => {
      await set(provider, 'expired');
      const claims = (await verified(
        provider,
        (
          await signIn(provider, { nonce: 'n' })
        ).body.id_token,
      )) as Claims;
      expect(claims.exp as number).toBeLessThan(Date.now() / 1000);
      expect(claims.aud).toBe(CLIENT);
      expect(claims.nonce).toBe('n');
      expect(String(claims.iss)).toContain(mock.url);
    });
  }

  it('a fault is used once, then the next sign-in is sound', async () => {
    await set('google', 'signature');
    expect(await verified('google', (await signIn('google')).body.id_token)).toBe('bad-signature');
    expect(await verified('google', (await signIn('google')).body.id_token)).not.toBe(
      'bad-signature',
    );
  });
});

describe('reset', () => {
  it('forgets what was set and the codes not yet used', async () => {
    await post('/control/next', {
      provider: 'google',
      sub: 'gone',
      email: 'g@b.test',
      emailVerified: true,
    });
    const code =
      new URL((await authorize('google')).headers.get('location') ?? '').searchParams.get('code') ??
      '';
    await post('/control/next', {
      provider: 'google',
      sub: 'gone2',
      email: 'g@b.test',
      emailVerified: true,
    });
    expect((await post('/control/reset', {})).status).toBe(200);
    expect((await exchange('google', code)).status).toBe(400);
    expect(await verified('google', (await signIn('google')).body.id_token)).toMatchObject({
      sub: DEFAULT_IDENTITY.google.sub,
    });
  });
});

describe('loopback only', () => {
  const tryConnect = (host: string, port: number) =>
    new Promise<'open' | 'refused'>((done) => {
      const socket = connect({ host, port, timeout: 2000 });
      socket.once('connect', () => {
        socket.destroy();
        done('open');
      });
      socket.once('error', () => done('refused'));
      socket.once('timeout', () => {
        socket.destroy();
        done('refused');
      });
    });

  it('listens on 127.0.0.1 and refuses every other address of the machine', async () => {
    expect(new URL(mock.url).hostname).toBe('127.0.0.1');
    expect(await tryConnect('127.0.0.1', mock.port)).toBe('open');
    const others = Object.values(networkInterfaces())
      .flat()
      .filter((a) => a && a.family === 'IPv4' && a.address !== '127.0.0.1')
      .map((a) => (a as { address: string }).address);
    // 127.0.0.2 is loopback on this machine but is not the address the stand-in bound.
    for (const address of ['127.0.0.2', ...others])
      expect(await tryConnect(address, mock.port), address).toBe('refused');
    expect(await tryConnect('::1', mock.port)).toBe('refused');
  });
});
