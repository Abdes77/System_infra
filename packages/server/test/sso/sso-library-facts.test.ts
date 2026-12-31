// Library facts of company sign-on (T12ES01; docs/design/part-12.md 2.16 and 9.1): what
// `openid-client` 6 and `@node-saml/node-saml` 5 do, proven against the real libraries and the
// stand-in identity provider before any sign-on is built. One case per fact; a fact that does not
// hold is a passing test of the observed behaviour plus the precondition of its fallback, titled
// "(fails: fallback taken)". The results are written in docs/research/company-sign-on.md.
// S11 (the bundle) lives in sso-library-facts.slow.test.ts.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { inflateRawSync } from 'node:zlib';
import { closeConnections } from '@erp/db/testing';
import { type CacheItem, type CacheProvider, SAML, type SamlConfig } from '@node-saml/node-saml';
import * as client from 'openid-client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SignedXml } from 'xml-crypto';
import { buildSamlResponse, OTHER_SP, WRAPPED_NAME_ID } from '../../../../tools/idp-mock/saml.mjs';
import { startIdpMock } from '../../../../tools/idp-mock/server.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllGlobals();
  await closeConnections();
  vi.resetModules();
});

type Mock = Awaited<ReturnType<typeof startIdpMock>>;

// The test's own calls (the browser's redirect to the stand-in, its control endpoints) use the
// real fetch; the global one is replaced so a library call that bypasses `customFetch` fails.
const realFetch = globalThis.fetch;
const directCalls: string[] = [];

let mock: Mock;
beforeAll(async () => {
  mock = await startIdpMock({ port: 0 });
  vi.stubGlobal('fetch', (input: string | URL | Request) => {
    directCalls.push(String(input instanceof Request ? input.url : input));
    return Promise.reject(new Error('a direct fetch, not through customFetch'));
  });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await mock.close();
});

// ---------- OIDC: openid-client against the Google shape of tools/idp-mock ----------

const CLIENT_ID = 'sso-client-1';
const REDIRECT = 'http://app.localhost:3000/api/auth/sso/callback';
const PERSON = { sub: 'sso-user-1', email: 'ada@corp.example.test', emailVerified: true };

/** Every request the library made, as the gate `egress()` would see it. */
const viaCustomFetch: { url: string; method: string }[] = [];
const recordingFetch: client.CustomFetch = (url, options) => {
  viaCustomFetch.push({ url, method: options.method });
  return realFetch(url, options as RequestInit);
};

async function discover(strict: boolean): Promise<client.Configuration> {
  return client.discovery(
    new URL(`${mock.url}/google`),
    CLIENT_ID,
    undefined,
    client.ClientSecretPost('sso-client-secret'),
    {
      // http is the stand-in's only; production issuers are https.
      execute: strict
        ? [client.allowInsecureRequests, client.enableNonRepudiationChecks]
        : [client.allowInsecureRequests],
      [client.customFetch]: recordingFetch,
    },
  );
}

async function setNext(fault?: string): Promise<void> {
  const res = await realFetch(`${mock.url}/control/next`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'google', ...PERSON, ...(fault ? { fault } : {}) }),
  });
  expect(res.status).toBe(200);
}

/** Starts a sign-in and follows the stand-in's redirect as a browser would. */
async function startSignIn(config: client.Configuration) {
  const pkceCodeVerifier = client.randomPKCECodeVerifier();
  const expectedNonce = client.randomNonce();
  const expectedState = client.randomState();
  const url = client.buildAuthorizationUrl(config, {
    redirect_uri: REDIRECT,
    scope: 'openid email',
    code_challenge: await client.calculatePKCECodeChallenge(pkceCodeVerifier),
    code_challenge_method: 'S256',
    nonce: expectedNonce,
    state: expectedState,
  });
  const res = await realFetch(url, { redirect: 'manual' });
  expect(res.status).toBe(302);
  const callback = new URL(res.headers.get('location') ?? '');
  return { url, callback, checks: { pkceCodeVerifier, expectedNonce, expectedState } };
}

/** Why a call was refused: openid-client's message and the one of its cause (oauth4webapi). */
async function reason(call: Promise<unknown>): Promise<string> {
  try {
    await call;
  } catch (error) {
    const e = error as Error & { code?: string; cause?: unknown };
    const cause = e.cause instanceof Error ? e.cause.message : '';
    return `${e.code ?? ''} ${e.message} ${cause}`;
  }
  return 'accepted';
}

async function finishSignIn(config: client.Configuration, fault?: string) {
  await setNext(fault);
  const { callback, checks } = await startSignIn(config);
  return client.authorizationCodeGrant(config, callback, { ...checks, idTokenExpected: true });
}

describe('openid-client 6', () => {
  let config: client.Configuration;
  let plain: client.Configuration;
  beforeAll(async () => {
    config = await discover(true);
    plain = await discover(false);
  });

  it('S1: discovers, builds an authorization URL with PKCE S256 and a nonce, refuses a callback whose state differs, and sends every request through customFetch', async () => {
    const server = config.serverMetadata();
    expect(server.issuer).toBe(`${mock.url}/google`);
    expect(server.token_endpoint).toBe(`${mock.url}/google/token`);

    const { url, callback, checks } = await startSignIn(config);
    expect(url.origin + url.pathname).toBe(`${mock.url}/google/authorize`);
    const params = url.searchParams;
    expect(params.get('client_id')).toBe(CLIENT_ID);
    expect(params.get('response_type')).toBe('code');
    expect(params.get('code_challenge_method')).toBe('S256');
    expect(params.get('code_challenge')).toBe(
      await client.calculatePKCECodeChallenge(checks.pkceCodeVerifier),
    );
    expect(params.get('nonce')).toBe(checks.expectedNonce);
    expect(params.get('state')).toBe(checks.expectedState);

    // The stand-in answers with the state sent; the callback is checked against another one.
    expect(callback.searchParams.get('state')).toBe(checks.expectedState);
    expect(
      await reason(
        client.authorizationCodeGrant(config, callback, {
          ...checks,
          expectedState: client.randomState(),
        }),
      ),
    ).toMatch(/unexpected "state" response parameter value/);
    // A callback carrying another state than the one kept is refused too.
    const forged = new URL(callback);
    forged.searchParams.set('state', 'not-the-state-sent');
    expect(await reason(client.authorizationCodeGrant(config, forged, checks))).toMatch(
      /unexpected "state" response parameter value/,
    );

    // A whole sign-in: discovery, token and key set all went through customFetch, none direct.
    viaCustomFetch.length = 0;
    const fresh = await discover(true);
    await finishSignIn(fresh);
    const urls = viaCustomFetch.map((c) => c.url);
    expect(urls).toContain(`${mock.url}/google/.well-known/openid-configuration`);
    expect(urls).toContain(`${mock.url}/google/token`);
    expect(urls).toContain(`${mock.url}/google/jwks`);
    expect(viaCustomFetch.find((c) => c.url.endsWith('/token'))?.method).toBe('POST');
    expect(directCalls).toEqual([]);
  });

  it('S2: refuses an ID token with a wrong audience, issuer, nonce, an expired time and a bad signature', async () => {
    const reasons: Record<string, string> = {};
    for (const fault of ['audience', 'issuer', 'nonce', 'expired', 'signature']) {
      const why = await reason(finishSignIn(config, fault));
      expect(why, fault).not.toBe('accepted');
      reasons[fault] = why;
    }
    // Each for its own reason, not for something else that broke.
    expect(reasons.audience).toMatch(/"aud"/);
    expect(reasons.issuer).toMatch(/"iss"/);
    expect(reasons.nonce).toMatch(/"nonce"/);
    expect(reasons.expired).toMatch(/"exp"/);
    expect(reasons.signature).toMatch(/signature/i);
    // The signature is checked only under enableNonRepudiationChecks: without it the library
    // trusts an ID token from the token endpoint as TLS delivered it (OIDC Core 3.1.3.7), so the
    // option is part of the configuration T12ES06a builds.
    const unchecked = await finishSignIn(plain, 'signature');
    expect(unchecked.claims()?.sub).toBe(PERSON.sub);
    expect(directCalls).toEqual([]);
  });

  it('S3: returns sub and email', async () => {
    const tokens = await finishSignIn(config);
    const claims = tokens.claims();
    expect(claims?.sub).toBe(PERSON.sub);
    expect(claims?.email).toBe(PERSON.email);
    expect(claims?.email_verified).toBe(true);
    expect(claims?.iss).toBe(`${mock.url}/google`);
    expect(claims?.aud).toBe(CLIENT_ID);
  });
});

// ---------- SAML: @node-saml/node-saml against tools/idp-mock/saml.mjs ----------

const IDP = 'https://idp.corp.example.test/saml';
const SP = 'https://app.example.test/api/auth/sso/saml/metadata';
const ACS = 'https://app.example.test/api/auth/sso/saml/acs';
const NAME_ID = 'ada@corp.example.test';
const ATTRIBUTES = {
  email: NAME_ID,
  givenName: 'Ada',
  groups: ['finance', 'admins'],
};

/** Our own store of the request ids we issued (later: a table), as node-saml's cache provider. */
class RequestIds implements CacheProvider {
  readonly items = new Map<string, CacheItem>();
  async saveAsync(key: string, value: string): Promise<CacheItem | null> {
    if (this.items.has(key)) return null;
    const item = { value, createdAt: Date.now() };
    this.items.set(key, item);
    return item;
  }
  async getAsync(key: string): Promise<string | null> {
    return this.items.get(key)?.value ?? null;
  }
  async removeAsync(key: string | null): Promise<string | null> {
    if (key === null) return null;
    const value = this.items.get(key)?.value ?? null;
    this.items.delete(key);
    return value;
  }
  async consumeAsync(key: string): Promise<string | null> {
    return this.removeAsync(key);
  }
  async saveIfAbsentAsync(key: string, value: string, expiresAtMs: number): Promise<boolean> {
    if (this.items.has(key)) return false;
    this.items.set(key, { value, createdAt: expiresAtMs });
    return true;
  }
}

/** The service provider as T12ES07a configures it: no private key, assertions must be signed. */
function serviceProvider(certificate: string, extra: Partial<SamlConfig> = {}): SAML {
  return new SAML({
    idpCert: certificate,
    idpIssuer: IDP,
    issuer: SP,
    audience: SP,
    callbackUrl: ACS,
    entryPoint: 'https://idp.corp.example.test/saml/sso',
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: false,
    validateInResponseTo: 'never' as SamlConfig['validateInResponseTo'],
    ...extra,
  });
}

function response(fault?: string, input: Record<string, unknown> = {}) {
  return buildSamlResponse(
    {
      idpEntityId: IDP,
      audience: SP,
      destination: ACS,
      nameId: NAME_ID,
      attributes: ATTRIBUTES,
      ...input,
    },
    fault ? { fault } : {},
  );
}

const SIGNATURE = /<ds:Signature\b[\s\S]*<\/ds:Signature>/;
const rootId = (xml: string) => /^<saml:Assertion\b[^>]*\sID="([^"]+)"/.exec(xml)?.[1];
const recipientOf = (xml: string) =>
  /<saml:SubjectConfirmationData\b[^>]*\sRecipient="([^"]+)"/.exec(xml)?.[1];

describe('@node-saml/node-saml 5', () => {
  it('S4: validates a signed assertion with the IdP certificate (validatePostResponseAsync) and returns the NameID and the attributes', async () => {
    const r = response();
    const { profile, loggedOut } = await serviceProvider(r.certificate).validatePostResponseAsync({
      SAMLResponse: r.base64,
    });
    expect(loggedOut).toBe(false);
    expect(profile?.issuer).toBe(IDP);
    expect(profile?.nameID).toBe(NAME_ID);
    expect(profile?.nameIDFormat).toBe('urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress');
    expect(profile?.attributes).toEqual(ATTRIBUTES);
    expect(profile?.email).toBe(NAME_ID);

    // Another certificate than the IdP's: refused.
    const other = readFileSync(
      new URL('../../../egress/src/testing/cert.pem', import.meta.url),
      'utf8',
    );
    await expect(
      serviceProvider(other).validatePostResponseAsync({ SAMLResponse: r.base64 }),
    ).rejects.toThrow(/signature/i);
  });

  it('S5: refuses an unsigned assertion and a signature-wrapping response', async () => {
    const unsigned = response('unsigned');
    expect(unsigned.xml).not.toMatch(SIGNATURE);
    await expect(
      serviceProvider(unsigned.certificate).validatePostResponseAsync({
        SAMLResponse: unsigned.base64,
      }),
    ).rejects.toThrow(/signature/i);

    // The wrapping is a real attack: the one signature in it is valid for the IdP's key (a
    // reader that only asks "is some signature valid" says yes), and the only assertion outside
    // that signature, the one under the Response, is unsigned and names the attacker.
    const wrapped = response('wrapped');
    const signature = SIGNATURE.exec(wrapped.xml)?.[0] ?? '';
    const naive = new SignedXml({ publicCert: wrapped.certificate });
    naive.loadSignature(signature);
    expect(naive.checkSignature(wrapped.xml)).toBe(true);
    const outside = wrapped.xml.replace(signature, '');
    expect(outside.match(/<saml:Assertion\b/g)).toHaveLength(1);
    expect(/<saml:NameID\b[^>]*>([^<]*)</.exec(outside)?.[1]).toBe(WRAPPED_NAME_ID);
    expect(/<saml:Assertion\b[^>]*\sID="([^"]+)"/.exec(outside)?.[1]).not.toBe(wrapped.assertionId);
    expect(signature).toContain(`URI="#${wrapped.assertionId}"`);

    await expect(
      serviceProvider(wrapped.certificate).validatePostResponseAsync({
        SAMLResponse: wrapped.base64,
      }),
    ).rejects.toThrow(/signature/i);
  });

  it('S6: refuses a wrong audience', async () => {
    const r = response('audience');
    await expect(
      serviceProvider(r.certificate).validatePostResponseAsync({ SAMLResponse: r.base64 }),
    ).rejects.toThrow(/audience/i);
  });

  it('S7: refuses a wrong recipient (Destination and Recipient) (fails: fallback taken)', async () => {
    const r = response('recipient');
    expect(r.xml).toContain(`Destination="${OTHER_SP}/acs"`);
    // Observed: node-saml 5.2.0 only logs a wrong Recipient or Destination (debug "node-saml";
    // "the next major version rejects it") and accepts the response.
    const { profile } = await serviceProvider(r.certificate).validatePostResponseAsync({
      SAMLResponse: r.base64,
    });
    expect(profile?.nameID).toBe(NAME_ID);

    // Fallback precondition: the assertion the library verified is handed back
    // (profile.getAssertionXml), it is the signed one, and its Recipient can be read and refused
    // by our own check; the correct response passes that check.
    const verified = profile?.getAssertionXml?.() ?? '';
    expect(rootId(verified)).toBe(r.assertionId);
    expect(recipientOf(verified)).toBe(`${OTHER_SP}/acs`);
    expect(recipientOf(verified)).not.toBe(ACS);
    const good = response();
    const ok = await serviceProvider(good.certificate).validatePostResponseAsync({
      SAMLResponse: good.base64,
    });
    expect(recipientOf(ok.profile?.getAssertionXml?.() ?? '')).toBe(ACS);
  });

  it('S8: refuses an expired NotOnOrAfter', async () => {
    const r = response('expired');
    await expect(
      serviceProvider(r.certificate).validatePostResponseAsync({ SAMLResponse: r.base64 }),
    ).rejects.toThrow(/subject confirmation|expired|NotOnOrAfter/i);
  });

  it('S9: runs with no service-provider private key (unsigned requests) and checks InResponseTo against an id we keep', async () => {
    const ids = new RequestIds();
    const sp = serviceProvider(response().certificate, {
      validateInResponseTo: 'always' as SamlConfig['validateInResponseTo'],
      cacheProvider: ids,
    });
    const login = new URL(await sp.getAuthorizeUrlAsync('relay-1', undefined, {}));
    expect(login.searchParams.has('SAMLRequest')).toBe(true);
    expect(login.searchParams.has('Signature')).toBe(false);
    expect(login.searchParams.has('SigAlg')).toBe(false);
    const request = inflateRawSync(
      Buffer.from(login.searchParams.get('SAMLRequest') ?? '', 'base64'),
    ).toString('utf8');
    const requestId = /\sID="([^"]+)"/.exec(request)?.[1] ?? '';
    expect(request).toContain(`AssertionConsumerServiceURL="${ACS}"`);
    expect([...ids.items.keys()]).toEqual([requestId]);

    const answer = response(undefined, { inResponseTo: requestId });
    const { profile } = await sp.validatePostResponseAsync({ SAMLResponse: answer.base64 });
    expect(profile?.inResponseTo).toBe(requestId);
    expect(ids.items.has(requestId)).toBe(false); // consumed

    // The same request answered twice, and a request we never issued: refused.
    const again = response(undefined, { inResponseTo: requestId });
    await expect(sp.validatePostResponseAsync({ SAMLResponse: again.base64 })).rejects.toThrow(
      /InResponseTo/,
    );
    const stranger = response(undefined, { inResponseTo: '_never-issued' });
    await expect(sp.validatePostResponseAsync({ SAMLResponse: stranger.base64 })).rejects.toThrow(
      /InResponseTo/,
    );
  });

  it('S10: the assertion ID can be read for our replay table', async () => {
    const r = response();
    const { profile } = await serviceProvider(r.certificate).validatePostResponseAsync({
      SAMLResponse: r.base64,
    });
    // Not a profile field; read from the validated assertion XML the library returns.
    expect(profile?.ID).toBeUndefined();
    expect(rootId(profile?.getAssertionXml?.() ?? '')).toBe(r.assertionId);

    // The library's own replay check keys the same ID: (issuer, assertion ID) in the cache.
    const seen = new RequestIds();
    const sp = serviceProvider(r.certificate, {
      rejectReplayedAssertions: true,
      cacheProvider: seen,
    });
    await sp.validatePostResponseAsync({ SAMLResponse: r.base64 });
    expect([...seen.items.keys()]).toEqual([JSON.stringify(['assertion', IDP, r.assertionId])]);
    await expect(sp.validatePostResponseAsync({ SAMLResponse: r.base64 })).rejects.toThrow(
      /already been received/,
    );
  });
});

// ---------- S12: licences ----------

describe('licences', () => {
  it('S12: openid-client, @node-saml/node-saml (and xml-crypto) are MIT', () => {
    const require = createRequire(import.meta.url);
    const licenceOf = (name: string) => {
      // The package.json beside the resolved entry (the packages do not export it).
      const entry = require.resolve(name);
      const dir = entry.slice(
        0,
        entry.lastIndexOf(`/node_modules/${name}/`) + `/node_modules/${name}`.length,
      );
      return (JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')) as { license?: string })
        .license;
    };
    expect(licenceOf('openid-client')).toBe('MIT');
    expect(licenceOf('@node-saml/node-saml')).toBe('MIT');
    expect(licenceOf('xml-crypto')).toBe('MIT');
  });
});
