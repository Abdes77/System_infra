// The Google and Microsoft providers of the client instance (docs/design/part-05.md 2.13,
// packages/server/src/auth/signin-providers.ts). Each is configured only when switched on; Microsoft is
// the fallback of library fact L10 (docs/research/sign-in-methods.md): a `genericOAuth` provider
// with fixed addresses whose own `getUserInfo` verifies the identity token. Microsoft's keys come
// from a stand-in answering the key-set address; nothing outside is fetched.
import { generateKeyPairSync } from 'node:crypto';
import { SignJWT } from 'jose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MICROSOFT_DEFAULT_AUTHORITY,
  microsoftUserInfo,
  oauthProviders,
} from '../../src/auth/signin-providers.ts';
import { unique } from './support.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('oauthProviders', () => {
  const env = {
    GOOGLE_CLIENT_ID: 'google-id',
    GOOGLE_CLIENT_SECRET: 'google-secret',
    MICROSOFT_CLIENT_ID: 'microsoft-id',
    MICROSOFT_CLIENT_SECRET: 'microsoft-secret',
  };

  it('none while neither is switched on', () => {
    expect(oauthProviders([], env)).toEqual([]);
    expect(oauthProviders(['password', 'passkey', 'totp'], env)).toEqual([]);
  });

  it('Google from its discovery address, verifying the identity token, three scopes', () => {
    expect(oauthProviders(['google'], env)).toEqual([
      {
        providerId: 'google',
        discoveryUrl: 'https://accounts.google.com/.well-known/openid-configuration',
        clientId: 'google-id',
        clientSecret: 'google-secret',
        scopes: ['openid', 'email', 'profile'],
        requireIdTokenVerification: true,
      },
    ]);
    const local = { ...env, GOOGLE_OIDC_DISCOVERY_URL: 'http://idp.localhost/.well-known/x' };
    expect(oauthProviders(['google'], local)[0]?.discoveryUrl).toBe(
      'http://idp.localhost/.well-known/x',
    );
  });

  it("Microsoft with the fixed addresses of the common tenant under Microsoft's own authority", () => {
    const [microsoft] = oauthProviders(['microsoft'], env);
    expect(microsoft).toMatchObject({
      providerId: 'microsoft',
      clientId: 'microsoft-id',
      clientSecret: 'microsoft-secret',
      authorizationUrl: `${MICROSOFT_DEFAULT_AUTHORITY}/common/oauth2/v2.0/authorize`,
      tokenUrl: `${MICROSOFT_DEFAULT_AUTHORITY}/common/oauth2/v2.0/token`,
      scopes: ['openid', 'profile', 'email'],
    });
    expect(microsoft?.getUserInfo).toEqual(expect.any(Function));
    expect(microsoft?.discoveryUrl).toBeUndefined();
    const local = { ...env, MICROSOFT_AUTHORITY: 'http://login.localhost/' };
    expect(oauthProviders(['microsoft'], local)[0]?.tokenUrl).toBe(
      'http://login.localhost/common/oauth2/v2.0/token',
    );
  });

  it('both, Google first', () => {
    expect(oauthProviders(['google', 'microsoft'], env).map((p) => p.providerId)).toEqual([
      'google',
      'microsoft',
    ]);
  });
});

describe('microsoftUserInfo', () => {
  const clientId = 'microsoft-client';
  const signer = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });

  /** A stand-in authority whose key-set address publishes `signer`'s key (a fresh address per case). */
  function authority(): string {
    const base = `https://${unique('login')}.microsoft.stand-in.test`;
    const jwk = {
      ...signer.publicKey.export({ format: 'jwk' }),
      kid: 'k1',
      alg: 'RS256',
      use: 'sig',
    };
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (`${url.origin}${url.pathname}` !== `${base}/common/discovery/v2.0/keys`) {
        return new Response('not found', { status: 404 });
      }
      return new Response(JSON.stringify({ keys: [jwk] }), {
        headers: { 'content-type': 'application/json' },
      });
    });
    return base;
  }

  const tid = '9188040d-6c67-4c5b-b112-36a304b66dad';
  async function token(
    base: string,
    claims: Record<string, unknown>,
    key = signer.privateKey,
  ): Promise<string> {
    return new SignJWT({ tid, oid: 'oid-1', email: 'ann@example.test', name: 'Ann', ...claims })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(String(claims.iss ?? `${base}/${tid}/v2.0`))
      .setAudience(String(claims.aud ?? clientId))
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(key);
  }

  it('a sound token names the person by oid; its address counts as verified only when the token says so', async () => {
    const base = authority();
    const verified = await token(base, { email_verified: true });
    expect(await microsoftUserInfo(verified, { authority: base, clientId })).toEqual({
      id: 'oid-1',
      email: 'ann@example.test',
      emailVerified: true,
      name: 'Ann',
    });
    const listed = await token(base, { verified_secondary_email: ['ann@example.test'] });
    expect((await microsoftUserInfo(listed, { authority: base, clientId }))?.emailVerified).toBe(
      true,
    );
    // The plain address of a work account is never trusted alone.
    const plain = await token(base, {});
    expect((await microsoftUserInfo(plain, { authority: base, clientId }))?.emailVerified).toBe(
      false,
    );
    const otherListed = await token(base, { verified_primary_email: ['bob@example.test'] });
    expect(
      (await microsoftUserInfo(otherListed, { authority: base, clientId }))?.emailVerified,
    ).toBe(false);
  });

  it('refuses a foreign signature, another audience, an issuer of another tenant, and no oid', async () => {
    const base = authority();
    const cases = {
      'foreign signature': await token(base, { email_verified: true }, stranger.privateKey),
      'another audience': await token(base, { aud: 'another-client' }),
      'issuer of another tenant': await token(base, {
        iss: `${base}/00000000-0000-0000-0000-000000000000/v2.0`,
      }),
      'another authority': await token(base, { iss: `https://evil.example/${tid}/v2.0` }),
      'no oid': await token(base, { oid: undefined }),
    };
    for (const [name, value] of Object.entries(cases)) {
      expect(await microsoftUserInfo(value, { authority: base, clientId }), name).toBeNull();
    }
    expect(await microsoftUserInfo(undefined, { authority: base, clientId })).toBeNull();
  });
});
