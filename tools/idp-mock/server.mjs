// tools/idp-mock: a local stand-in for Google, Microsoft and company sign-on (docs/design/part-05.md
// sections 2.13 and 8; docs/design/part-12.md section 8), so the sign-in code is built and tested
// without a real account.
//
//   node tools/idp-mock/server.mjs [--port 12112]
//
// Listens on 127.0.0.1 only. Tokens are RS256, signed with a key pair made at start.
//   GET  /health
// Google shape (issuer `<url>/google`):
//   GET  /google/.well-known/openid-configuration
//   GET  /google/authorize?client_id&redirect_uri&state&nonce   302 to redirect_uri with code, state
//   POST /google/token (form: grant_type=authorization_code, code, ...)   code works once
//   GET  /google/jwks     GET /google/userinfo (Bearer access token)
// Microsoft shape (the fixed addresses of oauthProviders; issuer `<url>/microsoft/<tid>/v2.0`):
//   GET  /microsoft/common/oauth2/v2.0/authorize
//   POST /microsoft/common/oauth2/v2.0/token
//   GET  /microsoft/common/discovery/v2.0/keys
// Generic OIDC issuer per connection (issuer `<url>/oidc/<name>`; the client is registered first):
//   GET  /oidc/<name>/.well-known/openid-configuration
//   GET  /oidc/<name>/authorize   the client and the exact redirect address are checked (a wrong one
//        answers 400, never a redirect), PKCE `S256` is required, `state` and `nonce` are kept;
//        302 to redirect_uri with code and state
//   POST /oidc/<name>/token       client_secret_basic or client_secret_post; the code works once
//        (whatever else is wrong), `code_verifier` must match the challenge, `redirect_uri` must
//        be the one authorize saw; answers access_token and id_token
//   GET  /oidc/<name>/jwks        GET /oidc/<name>/userinfo (Bearer access token of that issuer)
// SAML 2.0 identity provider (`<url>/saml/<name>` is the entity id; signs with
// `tools/idp-mock/saml.mjs`, the test key of `fixtures/`):
//   GET  /saml/sso?idp=<name>&SAMLRequest&RelayState   HTTP-Redirect binding (the request is
//        deflated, then base64); reads the request's ID, Issuer and AssertionConsumerServiceURL and
//        answers an HTML page that posts SAMLResponse and RelayState to that address; with
//        `Accept: application/json` it answers { acsUrl, SAMLResponse, RelayState } instead
// Control (JSON, for tests and scripts):
//   POST /control/next {provider, sub, email, emailVerified, verifiedPrimary?, verifiedSecondary?,
//        tid?, fault?}   what the next authorize of that provider returns (used once);
//        fault is 'audience' | 'issuer' | 'nonce' | 'signature' | 'expired' and breaks exactly
//        that claim, or the signature (signed by a key the key set does not hold).
//   POST /control/next {provider: 'oidc:<name>', sub, email, name?, groups?, emailVerified?, claims?,
//        fault?}   the same for a generic issuer (faults as above); `claims` is an object of further
//        claims of the ID token, as they are (`hd`, an `email_verified` that is text), never one of
//        RESERVED_CLAIMS
//   POST /control/next {provider: 'saml:<name>', nameId?, email?, attributes?, fault?}   what the
//        next response of that identity provider carries (used once); fault is one of
//        saml.mjs's SAML_FAULTS (unsigned, wrapped, expired, audience, recipient, encrypted) or
//        'replay' (the previous response of that identity provider again, byte for byte) or
//        'unsolicited' (an InResponseTo no request had)
//   POST /control/oidc-client {issuer: <name>, clientId, clientSecret, redirectUris, tokenIssuer?}
//        registers a client of the issuer `<url>/oidc/<name>` (answers { issuer, clientId });
//        `tokenIssuer` is the `iss` of the ID tokens this client gets, for a test that answers the
//        discovery document of another issuer itself
//   POST /control/saml-idp {name}   registers an identity provider (answers { entityId,
//        ssoUrl: '<url>/saml/sso?idp=<name>', certificate })
//   POST /control/reset  forgets what was set, every registered client and identity provider, and
//        every code, access token and remembered response.
// Without a `next` the sign-in is the provider's default person (DEFAULT_IDENTITY).
//
// `startIdpMock({ port, tls: { cert, key }, publicBase: 'https://idp.test' })` serves HTTPS and builds
// every issuer, `iss`, discovery address, ssoUrl and entity id from `publicBase`, so product code
// reaches it through the outgoing-call gate (`createTestEgress` with a `connect` entry for the
// name to `mock.connectTarget`). Without the options it serves http on 127.0.0.1 as before.
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { buildSamlResponse, samlId, samlTestCredentials } from './saml.mjs';

// The XML parser xml-crypto (the signer of saml.mjs) is built on; loaded from xml-crypto's own
// dependencies so the stand-in adds no package of its own (one copy, the version it signs with).
const { DOMParser } = createRequire(createRequire(import.meta.url).resolve('xml-crypto'))(
  '@xmldom/xmldom',
);

/** The port `pnpm dev:stack` runs the stand-in on. */
export const DEFAULT_PORT = 12112;
export const PROVIDERS = ['google', 'microsoft'];
export const FAULTS = ['audience', 'issuer', 'nonce', 'signature', 'expired'];
/** The claims `claims` of a `next` may not name: they say whose token it is and how long it lasts. */
export const RESERVED_CLAIMS = ['iss', 'aud', 'sub', 'exp', 'iat', 'nonce'];
/** The faults of a SAML response: those of saml.mjs, and the two that need the stand-in's memory. */
export const SAML_NEXT_FAULTS = [
  'unsigned',
  'wrapped',
  'expired',
  'audience',
  'recipient',
  'encrypted',
  'replay',
  'unsolicited',
];
/** The name of an issuer or of a SAML identity provider: one safe path or query segment. */
const NAME_PATTERN = /^[A-Za-z0-9._~-]{1,64}$/;
/** Who signs in to a generic OIDC issuer or a SAML identity provider when no `next` was set. */
export const DEFAULT_OIDC_IDENTITY = {
  sub: 'oidc-user-1',
  email: 'oidc.user@example.test',
  emailVerified: true,
};
export const DEFAULT_SAML_IDENTITY = { nameId: 'saml.user@example.test' };
/** The Microsoft directory the default Microsoft person belongs to. */
export const DEFAULT_TID = '9188040d-6c67-4c5b-b112-36a304b66dad';
/** Who signs in when no `next` was set. */
export const DEFAULT_IDENTITY = {
  google: {
    sub: 'google-user-1',
    email: 'google.user@example.test',
    emailVerified: true,
  },
  microsoft: {
    sub: 'microsoft-user-1',
    email: 'microsoft.user@example.test',
    emailVerified: true,
  },
};
const TOKEN_LIFETIME = 3600;
const KID = 'idp-mock-key-1';

const b64url = (input) => Buffer.from(input).toString('base64url');

function makeKey() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  return {
    privateKey,
    publicJwk: {
      ...publicKey.export({ format: 'jwk' }),
      kid: KID,
      use: 'sig',
      alg: 'RS256',
    },
  };
}

function signJwt(claims, privateKey) {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: KID }));
  const body = b64url(JSON.stringify(claims));
  const signature = sign('RSA-SHA256', Buffer.from(`${head}.${body}`), privateKey);
  return `${head}.${body}.${b64url(signature)}`;
}

/** True for a text the engine reads as an address. */
function isAddress(value) {
  try {
    return typeof value === 'string' && Boolean(new URL(value));
  } catch {
    return false;
  }
}

const isRedirectUri = (value) => {
  try {
    const parsed = new URL(value);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hash === '';
  } catch {
    return false;
  }
};

const sha256Base64url = (value) => createHash('sha256').update(value).digest('base64url');

/** `client_secret_basic`: base64 of the form-encoded id, a colon, the form-encoded secret. */
function basicCredentials(header) {
  const found = /^Basic ([A-Za-z0-9+/=_-]+)$/i.exec(header ?? '');
  if (!found) return undefined;
  const text = Buffer.from(found[1], 'base64').toString('utf8');
  const colon = text.indexOf(':');
  if (colon < 0) return undefined;
  const decode = (part) => {
    try {
      return decodeURIComponent(part.replace(/\+/g, ' '));
    } catch {
      return undefined;
    }
  };
  const id = decode(text.slice(0, colon));
  const secret = decode(text.slice(colon + 1));
  return id === undefined || secret === undefined ? undefined : { id, secret };
}

const escapeHtml = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function oauthError(res, status, error, description) {
  json(res, status, {
    error,
    ...(description ? { error_description: description } : {}),
  });
}

function json(res, status, body, headers = {}) {
  res.writeHead(status, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

/** Starts the stand-in. `port` 0 takes a free one. Answers `{ url, port, close, state }`. */
export async function startIdpMock(options = {}) {
  const { privateKey, publicJwk } = makeKey();
  // The key of the `signature` fault: same `kid`, not in the served key set.
  const strangerKey = makeKey().privateKey;
  const jwks = { keys: [publicJwk] };
  let base = '';
  const publicBase = options.publicBase?.replace(/\/+$/, '');
  if (options.tls && !(options.tls.cert && options.tls.key))
    throw new TypeError('tls takes { cert, key }');
  if (publicBase !== undefined && !/^https?:\/\/[^/?#\s]+$/.test(publicBase))
    throw new TypeError('publicBase is an origin such as https://idp.test');
  /** name -> clientId -> { clientSecret, redirectUris }. */
  const oidcClients = new Map();
  /** name -> { last: the previous SAMLResponse of that identity provider, base64 }. */
  const samlIdps = new Map();
  /** access token -> { issuer, claims } of the generic issuers. */
  const oidcAccessTokens = new Map();
  /** What the next authorize of each provider returns. */
  const next = new Map();
  /** code -> the sign-in it stands for; deleted when used. */
  const codes = new Map();
  /** access token -> userinfo claims. */
  const accessTokens = new Map();

  const issuerOf = (provider, tid, clientId) => {
    if (provider.startsWith('oidc:')) {
      const name = provider.slice(5);
      return oidcClientOf(name, clientId)?.tokenIssuer ?? `${base}/oidc/${name}`;
    }
    return provider === 'google' ? `${base}/google` : `${base}/microsoft/${tid}/v2.0`;
  };

  function idTokenFor(grant) {
    const { provider, identity, clientId, nonce } = grant;
    const fault = identity.fault;
    const now = Math.floor(Date.now() / 1000);
    const tid = identity.tid ?? DEFAULT_TID;
    const claims = {
      iss: fault === 'issuer' ? 'https://issuer.invalid' : issuerOf(provider, tid, clientId),
      aud: fault === 'audience' ? 'another-client-id' : clientId,
      sub: identity.sub,
      email: identity.email,
      iat: now,
      exp: fault === 'expired' ? now - 3600 : now + TOKEN_LIFETIME,
    };
    if (nonce !== undefined || fault === 'nonce')
      claims.nonce = fault === 'nonce' ? `${nonce ?? ''}-not-the-one-sent` : nonce;
    if (provider.startsWith('oidc:')) {
      if (typeof identity.emailVerified === 'boolean')
        claims.email_verified = identity.emailVerified;
      if (identity.name !== undefined) claims.name = identity.name;
      if (identity.groups !== undefined) claims.groups = identity.groups;
      Object.assign(claims, identity.claims);
    } else if (provider === 'google') {
      claims.email_verified = identity.emailVerified === true;
    } else {
      claims.tid = tid;
      claims.oid = identity.sub;
      if (typeof identity.emailVerified === 'boolean')
        claims.email_verified = identity.emailVerified;
      if (identity.verifiedPrimary) claims.verified_primary_email = identity.verifiedPrimary;
      if (identity.verifiedSecondary) claims.verified_secondary_email = identity.verifiedSecondary;
    }
    return signJwt(claims, fault === 'signature' ? strangerKey : privateKey);
  }

  function authorize(provider, url, res) {
    const redirectUri = url.searchParams.get('redirect_uri');
    const clientId = url.searchParams.get('client_id');
    if (!redirectUri || !clientId) {
      return json(res, 400, {
        error: 'invalid_request',
        error_description: 'redirect_uri and client_id are required',
      });
    }
    let target;
    try {
      target = new URL(redirectUri);
    } catch {
      return json(res, 400, {
        error: 'invalid_request',
        error_description: 'redirect_uri is not a URL',
      });
    }
    const identity = next.get(provider) ?? DEFAULT_IDENTITY[provider];
    next.delete(provider);
    const code = randomBytes(24).toString('base64url');
    codes.set(code, {
      provider,
      identity,
      clientId,
      redirectUri,
      nonce: url.searchParams.get('nonce') ?? undefined,
    });
    target.searchParams.set('code', code);
    const state = url.searchParams.get('state');
    if (state !== null) target.searchParams.set('state', state);
    res.writeHead(302, {
      location: target.toString(),
      'cache-control': 'no-store',
    });
    res.end();
  }

  async function token(provider, req, res) {
    const form = new URLSearchParams(await readBody(req));
    if (form.get('grant_type') !== 'authorization_code') {
      return oauthError(res, 400, 'unsupported_grant_type');
    }
    const code = form.get('code') ?? '';
    const grant = codes.get(code);
    codes.delete(code); // a code works once, whatever else is wrong with the request
    if (!grant || grant.provider !== provider) return oauthError(res, 400, 'invalid_grant');
    const sentRedirect = form.get('redirect_uri');
    if (sentRedirect !== null && sentRedirect !== grant.redirectUri) {
      return oauthError(res, 400, 'invalid_grant', 'redirect_uri does not match');
    }
    const accessToken = `at_${randomBytes(18).toString('base64url')}`;
    const { identity } = grant;
    accessTokens.set(accessToken, {
      sub: identity.sub,
      email: identity.email,
      email_verified: identity.emailVerified === true,
    });
    json(res, 200, {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: TOKEN_LIFETIME,
      scope: 'openid email profile',
      id_token: idTokenFor(grant),
    });
  }

  function userinfo(req, res) {
    const auth = req.headers.authorization ?? '';
    const claims = /^Bearer (.+)$/i.test(auth) ? accessTokens.get(auth.slice(7)) : undefined;
    if (!claims) {
      return json(
        res,
        401,
        { error: 'invalid_token' },
        { 'www-authenticate': 'Bearer error="invalid_token"' },
      );
    }
    json(res, 200, claims);
  }

  // ---------- generic OIDC issuers, one per connection ----------

  const oidcClientOf = (name, clientId) => oidcClients.get(name)?.get(clientId);

  function oidcMetadata(name) {
    const issuer = `${base}/oidc/${name}`;
    return {
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      userinfo_endpoint: `${issuer}/userinfo`,
      jwks_uri: `${issuer}/jwks`,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
      scopes_supported: ['openid', 'email', 'profile', 'groups'],
      token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
      claims_supported: [
        'iss',
        'aud',
        'sub',
        'email',
        'email_verified',
        'name',
        'groups',
        'nonce',
        'iat',
        'exp',
      ],
      code_challenge_methods_supported: ['S256'],
    };
  }

  function oidcAuthorize(name, url, res) {
    const clientId = url.searchParams.get('client_id') ?? '';
    const redirectUri = url.searchParams.get('redirect_uri') ?? '';
    const oauthClient = oidcClientOf(name, clientId);
    // A wrong client or redirect address is never answered with a redirect (RFC 6749 4.1.2.1).
    if (!oauthClient)
      return oauthError(res, 400, 'unauthorized_client', 'client_id is not registered');
    if (!oauthClient.redirectUris.includes(redirectUri))
      return oauthError(res, 400, 'invalid_request', 'redirect_uri is not registered');
    const target = new URL(redirectUri);
    const state = url.searchParams.get('state');
    const refuse = (error, description) => {
      target.searchParams.set('error', error);
      target.searchParams.set('error_description', description);
      if (state !== null) target.searchParams.set('state', state);
      res.writeHead(302, { location: target.toString(), 'cache-control': 'no-store' });
      res.end();
    };
    if (url.searchParams.get('response_type') !== 'code')
      return refuse('unsupported_response_type', 'response_type must be code');
    const challenge = url.searchParams.get('code_challenge');
    if (!challenge || url.searchParams.get('code_challenge_method') !== 'S256')
      return refuse('invalid_request', 'PKCE with code_challenge_method S256 is required');
    const provider = `oidc:${name}`;
    const identity = next.get(provider) ?? DEFAULT_OIDC_IDENTITY;
    next.delete(provider);
    const code = randomBytes(24).toString('base64url');
    codes.set(code, {
      provider,
      identity,
      clientId,
      redirectUri,
      nonce: url.searchParams.get('nonce') ?? undefined,
      codeChallenge: challenge,
    });
    target.searchParams.set('code', code);
    if (state !== null) target.searchParams.set('state', state);
    res.writeHead(302, { location: target.toString(), 'cache-control': 'no-store' });
    res.end();
  }

  async function oidcToken(name, req, res) {
    const form = new URLSearchParams(await readBody(req));
    const basic = basicCredentials(req.headers.authorization);
    const posted = form.has('client_secret')
      ? { id: form.get('client_id') ?? '', secret: form.get('client_secret') ?? '' }
      : undefined;
    if (basic && posted) {
      return oauthError(res, 400, 'invalid_request', 'one client authentication method only');
    }
    const credentials = basic ?? posted;
    const oauthClient = credentials ? oidcClientOf(name, credentials.id) : undefined;
    if (!oauthClient || oauthClient.clientSecret !== credentials.secret) {
      return json(
        res,
        401,
        { error: 'invalid_client' },
        basic ? { 'www-authenticate': 'Basic realm="idp-mock"' } : {},
      );
    }
    if (form.get('grant_type') !== 'authorization_code') {
      return oauthError(res, 400, 'unsupported_grant_type');
    }
    const code = form.get('code') ?? '';
    const grant = codes.get(code);
    codes.delete(code); // a code works once, whatever else is wrong with the request
    if (!grant || grant.provider !== `oidc:${name}` || grant.clientId !== credentials.id)
      return oauthError(res, 400, 'invalid_grant');
    if (form.get('redirect_uri') !== grant.redirectUri)
      return oauthError(res, 400, 'invalid_grant', 'redirect_uri does not match');
    const verifier = form.get('code_verifier') ?? '';
    if (
      !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
      sha256Base64url(verifier) !== grant.codeChallenge
    )
      return oauthError(res, 400, 'invalid_grant', 'code_verifier does not match');
    const accessToken = `at_${randomBytes(18).toString('base64url')}`;
    const { identity } = grant;
    const claims = { sub: identity.sub, email: identity.email };
    if (typeof identity.emailVerified === 'boolean') claims.email_verified = identity.emailVerified;
    if (identity.name !== undefined) claims.name = identity.name;
    if (identity.groups !== undefined) claims.groups = identity.groups;
    oidcAccessTokens.set(accessToken, { issuer: name, claims });
    json(res, 200, {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: TOKEN_LIFETIME,
      scope: 'openid email profile',
      id_token: idTokenFor(grant),
    });
  }

  function oidcUserinfo(name, req, res) {
    const auth = req.headers.authorization ?? '';
    const found = /^Bearer (.+)$/i.test(auth) ? oidcAccessTokens.get(auth.slice(7)) : undefined;
    if (!found || found.issuer !== name) {
      return json(
        res,
        401,
        { error: 'invalid_token' },
        { 'www-authenticate': 'Bearer error="invalid_token"' },
      );
    }
    json(res, 200, found.claims);
  }

  /** Answers the request when it is for a generic issuer; false when it is not. */
  async function oidcRoute(method, path, url, req, res) {
    const found = /^\/oidc\/([^/]+)\/(.+)$/.exec(path);
    if (!found) return false;
    const [, name, rest] = found;
    const get = method === 'GET';
    const post = method === 'POST';
    const known =
      (get &&
        ['.well-known/openid-configuration', 'authorize', 'jwks', 'userinfo'].includes(rest)) ||
      (post && rest === 'token');
    if (!known) return false;
    if (!oidcClients.has(name)) {
      json(res, 404, { error: 'unknown_issuer' });
    } else if (rest === 'token') {
      await oidcToken(name, req, res);
    } else if (rest === 'authorize') {
      oidcAuthorize(name, url, res);
    } else if (rest === 'jwks') {
      json(res, 200, jwks);
    } else if (rest === 'userinfo') {
      oidcUserinfo(name, req, res);
    } else {
      json(res, 200, oidcMetadata(name));
    }
    return true;
  }

  // ---------- SAML identity providers ----------

  const samlEntityId = (name) => `${base}/saml/${name}`;
  const samlSsoUrl = (name) => `${base}/saml/sso?idp=${name}`;

  /** Reads the AuthnRequest of the HTTP-Redirect binding: `{ id, acsUrl, issuer }`. */
  function readAuthnRequest(encoded) {
    // A '+' of base64 that came through a query string unescaped is a space by now.
    const deflated = Buffer.from(encoded.replace(/ /g, '+'), 'base64');
    const xml = inflateRawSync(deflated, { maxOutputLength: 64 * 1024 }).toString('utf8');
    if (/<!(DOCTYPE|ENTITY)/i.test(xml)) throw new Error('a DOCTYPE is not accepted');
    const problems = [];
    const doc = new DOMParser({
      errorHandler: {
        warning: () => {},
        error: (m) => problems.push(m),
        fatalError: (m) => problems.push(m),
      },
    }).parseFromString(xml, 'text/xml');
    const root = doc.documentElement;
    if (problems.length > 0 || !root || root.localName !== 'AuthnRequest')
      throw new Error('the request is not a samlp:AuthnRequest');
    const id = root.getAttribute('ID');
    const acsUrl = root.getAttribute('AssertionConsumerServiceURL');
    if (!id || !/^[A-Za-z_][\w.-]*$/.test(id)) throw new Error('the request has no valid ID');
    if (!acsUrl || !/^https?:\/\/[^\s]+$/.test(acsUrl))
      throw new Error('the request has no AssertionConsumerServiceURL');
    let issuer;
    for (let node = root.firstChild; node; node = node.nextSibling) {
      if (node.localName === 'Issuer') issuer = node.textContent?.trim();
    }
    return { id, acsUrl, issuer: issuer || undefined };
  }

  function samlSso(url, req, res) {
    const name = url.searchParams.get('idp') ?? '';
    const idp = samlIdps.get(name);
    if (!idp) return json(res, 404, { error: 'unknown_idp' });
    const encoded = url.searchParams.get('SAMLRequest');
    if (!encoded) return oauthError(res, 400, 'invalid_request', 'SAMLRequest is required');
    let request;
    try {
      request = readAuthnRequest(encoded);
    } catch (error) {
      return oauthError(res, 400, 'invalid_request', String(error?.message ?? error));
    }
    const relayState = url.searchParams.get('RelayState') ?? undefined;
    const key = `saml:${name}`;
    const identity = next.get(key) ?? DEFAULT_SAML_IDENTITY;
    next.delete(key);
    let samlResponse;
    if (identity.fault === 'replay') {
      samlResponse = idp.last;
      if (samlResponse === undefined)
        return json(res, 409, { error: 'no_previous_response', error_description: name });
    } else {
      const attributes = { ...(identity.attributes ?? {}) };
      if (identity.email !== undefined && attributes.email === undefined)
        attributes.email = identity.email;
      const built = buildSamlResponse(
        {
          idpEntityId: samlEntityId(name),
          audience: request.issuer ?? request.acsUrl,
          destination: request.acsUrl,
          inResponseTo: identity.fault === 'unsolicited' ? samlId() : request.id,
          nameId: identity.nameId ?? identity.email,
          attributes,
        },
        identity.fault && identity.fault !== 'unsolicited' ? { fault: identity.fault } : {},
      );
      samlResponse = built.base64;
      idp.last = samlResponse;
    }
    const wantsJson = /\bapplication\/json\b/.test(req.headers.accept ?? '');
    if (wantsJson) {
      return json(res, 200, {
        acsUrl: request.acsUrl,
        SAMLResponse: samlResponse,
        ...(relayState !== undefined ? { RelayState: relayState } : {}),
      });
    }
    const fields = [['SAMLResponse', samlResponse]];
    if (relayState !== undefined) fields.push(['RelayState', relayState]);
    const inputs = fields
      .map(([n, v]) => `<input type="hidden" name="${n}" value="${escapeHtml(v)}">`)
      .join('');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(
      '<!doctype html><html><head><meta charset="utf-8"><title>idp-mock: signing in</title></head>' +
        `<body onload="document.forms[0].submit()"><form method="post" action="${escapeHtml(request.acsUrl)}">` +
        `${inputs}<noscript><button type="submit">Continue</button></noscript></form></body></html>`,
    );
  }

  function registerOidcClient(input, res, bad) {
    if (typeof input.issuer !== 'string' || !NAME_PATTERN.test(input.issuer))
      return bad('issuer is a plain name (letters, digits, . _ ~ -)');
    if (typeof input.clientId !== 'string' || input.clientId === '')
      return bad('clientId is required');
    if (typeof input.clientSecret !== 'string' || input.clientSecret === '')
      return bad('clientSecret is required');
    const uris = input.redirectUris;
    if (!Array.isArray(uris) || uris.length === 0 || !uris.every(isRedirectUri))
      return bad('redirectUris is a list of absolute http or https addresses');
    const { tokenIssuer } = input;
    if (tokenIssuer !== undefined && !isAddress(tokenIssuer))
      return bad('tokenIssuer is an absolute address');
    const clients = oidcClients.get(input.issuer) ?? new Map();
    oidcClients.set(input.issuer, clients);
    clients.set(input.clientId, {
      clientSecret: input.clientSecret,
      redirectUris: [...uris],
      tokenIssuer,
    });
    json(res, 200, { issuer: `${base}/oidc/${input.issuer}`, clientId: input.clientId });
  }

  function registerSamlIdp(input, res, bad) {
    if (typeof input.name !== 'string' || !NAME_PATTERN.test(input.name))
      return bad('name is a plain name (letters, digits, . _ ~ -)');
    if (!samlIdps.has(input.name)) samlIdps.set(input.name, { last: undefined });
    json(res, 200, {
      entityId: samlEntityId(input.name),
      ssoUrl: samlSsoUrl(input.name),
      certificate: samlTestCredentials().certificate,
    });
  }

  function nextOidc(input, res, bad) {
    if (typeof input.sub !== 'string' || input.sub === '') return bad('sub is required');
    if (typeof input.email !== 'string') return bad('email is required');
    if (input.emailVerified !== undefined && typeof input.emailVerified !== 'boolean')
      return bad('emailVerified must be a boolean');
    if (input.name !== undefined && typeof input.name !== 'string')
      return bad('name must be a string');
    if (
      input.groups !== undefined &&
      !(Array.isArray(input.groups) && input.groups.every((v) => typeof v === 'string'))
    )
      return bad('groups must be a list of strings');
    const extra = input.claims;
    if (extra !== undefined && !(extra && typeof extra === 'object' && !Array.isArray(extra)))
      return bad('claims must be an object');
    if (extra !== undefined && RESERVED_CLAIMS.some((name) => Object.hasOwn(extra, name)))
      return bad(`claims may not name ${RESERVED_CLAIMS.join(', ')}`);
    if (input.fault !== undefined && !FAULTS.includes(input.fault))
      return bad(`fault is one of ${FAULTS.join(', ')}`);
    const { provider, ...identity } = input;
    next.set(provider, identity);
    json(res, 200, { ok: true });
  }

  function nextSaml(input, name, res, bad) {
    for (const key of ['nameId', 'email'])
      if (input[key] !== undefined && (typeof input[key] !== 'string' || input[key] === ''))
        return bad(`${key} must be a non-empty string`);
    if (input.nameId === undefined && input.email === undefined)
      return bad('nameId or email is required');
    const attributes = input.attributes;
    if (
      attributes !== undefined &&
      !(
        attributes &&
        typeof attributes === 'object' &&
        !Array.isArray(attributes) &&
        Object.values(attributes).every(
          (v) =>
            typeof v === 'string' || (Array.isArray(v) && v.every((x) => typeof x === 'string')),
        )
      )
    )
      return bad('attributes is an object of strings or lists of strings');
    if (input.fault !== undefined && !SAML_NEXT_FAULTS.includes(input.fault))
      return bad(`fault is one of ${SAML_NEXT_FAULTS.join(', ')}`);
    if (input.fault === 'replay' && samlIdps.get(name)?.last === undefined)
      return bad('replay needs an earlier response of that identity provider');
    const { provider, ...identity } = input;
    next.set(provider, identity);
    json(res, 200, { ok: true });
  }

  function control(path, body, res) {
    if (path === '/control/reset') {
      next.clear();
      codes.clear();
      accessTokens.clear();
      oidcAccessTokens.clear();
      oidcClients.clear();
      samlIdps.clear();
      return json(res, 200, { ok: true });
    }
    let input;
    try {
      input = JSON.parse(body || '{}');
    } catch {
      return json(res, 400, {
        error: 'invalid_request',
        error_description: 'body is not JSON',
      });
    }
    const bad = (why) => json(res, 400, { error: 'invalid_request', error_description: why });
    if (!input || typeof input !== 'object') return bad('body must be an object');
    if (path === '/control/oidc-client') return registerOidcClient(input, res, bad);
    if (path === '/control/saml-idp') return registerSamlIdp(input, res, bad);
    const generic = /^(oidc|saml):(.*)$/.exec(String(input.provider));
    if (generic) {
      if (!NAME_PATTERN.test(generic[2])) return bad('the name after the provider is a plain name');
      return generic[1] === 'oidc'
        ? nextOidc(input, res, bad)
        : nextSaml(input, generic[2], res, bad);
    }
    if (!PROVIDERS.includes(input.provider))
      return bad(`provider is one of ${PROVIDERS.join(', ')}, oidc:<name>, saml:<name>`);
    if (typeof input.sub !== 'string' || input.sub === '') return bad('sub is required');
    if (typeof input.email !== 'string') return bad('email is required');
    if (input.emailVerified !== undefined && typeof input.emailVerified !== 'boolean')
      return bad('emailVerified must be a boolean');
    for (const key of ['verifiedPrimary', 'verifiedSecondary'])
      if (
        input[key] !== undefined &&
        !(Array.isArray(input[key]) && input[key].every((v) => typeof v === 'string'))
      )
        return bad(`${key} must be a list of strings`);
    if (
      input.tid !== undefined &&
      (typeof input.tid !== 'string' || input.tid === '' || /[/?#]/.test(input.tid))
    )
      return bad('tid must be a plain string');
    if (input.fault !== undefined && !FAULTS.includes(input.fault))
      return bad(`fault is one of ${FAULTS.join(', ')}`);
    const { provider, ...identity } = input;
    next.set(provider, identity);
    json(res, 200, { ok: true });
  }

  const handler = async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const path = url.pathname;
      const get = req.method === 'GET';
      const post = req.method === 'POST';
      if (get && path === '/health') return json(res, 200, { ok: true });
      if (
        post &&
        ['/control/next', '/control/reset', '/control/oidc-client', '/control/saml-idp'].includes(
          path,
        )
      )
        return control(path, await readBody(req), res);
      if (get && path === '/saml/sso') return samlSso(url, req, res);
      if (await oidcRoute(req.method, path, url, req, res)) return;

      if (get && path === '/google/.well-known/openid-configuration') {
        return json(res, 200, {
          issuer: `${base}/google`,
          authorization_endpoint: `${base}/google/authorize`,
          token_endpoint: `${base}/google/token`,
          userinfo_endpoint: `${base}/google/userinfo`,
          jwks_uri: `${base}/google/jwks`,
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['RS256'],
          scopes_supported: ['openid', 'email', 'profile'],
          token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
          claims_supported: ['iss', 'aud', 'sub', 'email', 'email_verified', 'nonce', 'iat', 'exp'],
          code_challenge_methods_supported: ['S256', 'plain'],
        });
      }
      if (get && path === '/google/authorize') return authorize('google', url, res);
      if (post && path === '/google/token') return await token('google', req, res);
      if (get && path === '/google/jwks') return json(res, 200, jwks);
      if (get && path === '/google/userinfo') return userinfo(req, res);

      if (get && path === '/microsoft/common/oauth2/v2.0/authorize')
        return authorize('microsoft', url, res);
      if (post && path === '/microsoft/common/oauth2/v2.0/token')
        return await token('microsoft', req, res);
      if (get && path === '/microsoft/common/discovery/v2.0/keys') return json(res, 200, jwks);

      json(res, 404, { error: 'not_found' });
    } catch (error) {
      json(res, 500, {
        error: 'server_error',
        error_description: String(error?.message ?? error),
      });
    }
  };

  const server = options.tls
    ? createSecureServer({ cert: options.tls.cert, key: options.tls.key }, handler)
    : createServer(handler);

  // Loopback only: a connection to any other address of the machine is refused.
  const host = '127.0.0.1';
  await new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(options.port ?? DEFAULT_PORT, host, done);
  });
  const { port } = server.address();
  const localUrl = `${options.tls ? 'https' : 'http'}://${host}:${port}`;
  base = publicBase ?? localUrl;

  return {
    /**
     * The address of the stand-in as clients see it (`publicBase` when given); `MICROSOFT_AUTHORITY`
     * is `<url>/microsoft`.
     */
    url: base,
    /** The address it really listens on (the same as `url` without `publicBase`). */
    localUrl,
    /** The `connect` entry of `createTestEgress` for the public name. */
    connectTarget: { address: host, port },
    port,
    /** The public key the tokens verify against (what /google/jwks serves). */
    publicKey: () => createPublicKey({ key: publicJwk, format: 'jwk' }),
    close: () =>
      new Promise((done) => {
        server.closeAllConnections?.();
        server.close(() => done());
      }),
  };
}

function argOf(argv, name) {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const mock = await startIdpMock({
    port: Number(argOf(argv, '--port') ?? DEFAULT_PORT),
  });
  console.log(`idp-mock: listening on ${mock.url}`);
  const stop = () => mock.close().then(() => process.exit(0));
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop);
}
