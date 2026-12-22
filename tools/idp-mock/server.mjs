// tools/idp-mock: a local stand-in for Google and Microsoft sign-in (docs/design/part-05.md
// sections 2.13 and 8), so the sign-in code is built and tested without a real account.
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
// Control (JSON, for tests and scripts):
//   POST /control/next {provider, sub, email, emailVerified, verifiedPrimary?, verifiedSecondary?,
//        tid?, fault?}   what the next authorize of that provider returns (used once);
//        fault is 'audience' | 'issuer' | 'nonce' | 'signature' | 'expired' and breaks exactly
//        that claim, or the signature (signed by a key the key set does not hold).
//   POST /control/reset  forgets what was set and every code and access token issued.
// Without a `next` the sign-in is the provider's default person (DEFAULT_IDENTITY).
import { createPublicKey, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The port `pnpm dev:stack` runs the stand-in on. */
export const DEFAULT_PORT = 12112;
export const PROVIDERS = ['google', 'microsoft'];
export const FAULTS = ['audience', 'issuer', 'nonce', 'signature', 'expired'];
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
  /** What the next authorize of each provider returns. */
  const next = new Map();
  /** code -> the sign-in it stands for; deleted when used. */
  const codes = new Map();
  /** access token -> userinfo claims. */
  const accessTokens = new Map();

  const issuerOf = (provider, tid) =>
    provider === 'google' ? `${base}/google` : `${base}/microsoft/${tid}/v2.0`;

  function idTokenFor(grant) {
    const { provider, identity, clientId, nonce } = grant;
    const fault = identity.fault;
    const now = Math.floor(Date.now() / 1000);
    const tid = identity.tid ?? DEFAULT_TID;
    const claims = {
      iss: fault === 'issuer' ? 'https://issuer.invalid' : issuerOf(provider, tid),
      aud: fault === 'audience' ? 'another-client-id' : clientId,
      sub: identity.sub,
      email: identity.email,
      iat: now,
      exp: fault === 'expired' ? now - 3600 : now + TOKEN_LIFETIME,
    };
    if (nonce !== undefined || fault === 'nonce')
      claims.nonce = fault === 'nonce' ? `${nonce ?? ''}-not-the-one-sent` : nonce;
    if (provider === 'google') {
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

  function control(path, body, res) {
    if (path === '/control/reset') {
      next.clear();
      codes.clear();
      accessTokens.clear();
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
    if (!PROVIDERS.includes(input.provider))
      return bad(`provider is one of ${PROVIDERS.join(', ')}`);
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

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const path = url.pathname;
      const get = req.method === 'GET';
      const post = req.method === 'POST';
      if (get && path === '/health') return json(res, 200, { ok: true });
      if (post && (path === '/control/next' || path === '/control/reset'))
        return control(path, await readBody(req), res);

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
  });

  // Loopback only: a connection to any other address of the machine is refused.
  const host = '127.0.0.1';
  await new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(options.port ?? DEFAULT_PORT, host, done);
  });
  const { port } = server.address();
  base = `http://${host}:${port}`;

  return {
    /** The address of the stand-in; `MICROSOFT_AUTHORITY` is `<url>/microsoft`. */
    url: base,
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
