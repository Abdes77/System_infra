// The pure OAuth 2 flow code (Q37.60, design part 37 M2): it builds the requests a connection
// sends to its vendor and reads the vendor's answers; it calls nothing. Callers send each request
// through the gate, `egress().request({ ...request, secrets }, policy)`, so a token, refresh or
// revoke call goes only to the URL's own host, a fixed host of the connector, on port 443.
//
// Secrets: the client's proof travels as `authorization: Basic {{secret:oauthClientBasic}}`, the
// one value handed to the gate as a secret (the gate fills it and cleans it from the answer).
// Everything else of a token request (code, verifier, refresh token, a `body` client secret) is
// form body, which the gate never records; none of it is handed over as a secret, so a vendor that
// gives a refresh token back unchanged gives back the real value. No function here returns,
// throws or logs a token, a code, a verifier, the client secret or the vendor's error text.
// What a vendor wants otherwise (no PKCE, another name for the client id, members from the
// environment) is its connector's entry in `dialects.ts`; without an entry nothing differs.
// The authorize URL's parameter order follows `authorizationUrl` of the owner's customer-support
// repository (THIRD_PARTY.md).
import type { EgressPolicy, EgressRequest, EgressResponse } from '@erp/egress';
import type { ConnectorDef, ConnectorOAuth } from '../registry.ts';
import { type OAuthDialect, oauthDialect } from './dialects.ts';
import { isVerifierShape } from './pkce.ts';
import { isStateShape } from './state.ts';

/** The platform's client at the vendor, from the environment. */
export interface OAuthClient {
  id: string;
  secret: string;
}

/** A grant of RFC 6749 sections 4.1.3, 6 and 4.4.2. */
export type TokenGrant =
  | { type: 'authorization_code'; code: string; verifier: string; redirectUri: string }
  | { type: 'refresh_token'; refreshToken: string }
  | { type: 'client_credentials' };

/** A request for the gate: the request, the secrets the gate injects and the policy. */
export interface OAuthRequest {
  request: EgressRequest;
  secrets: Record<string, string>;
  policy: EgressPolicy;
}

export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  /** null: the vendor gave neither a lifetime nor a refresh token. */
  expiresAt: Date | null;
  scopes: string[];
}

export type TokenAnswer = { ok: true; tokens: OAuthTokens } | { ok: false; code: string };

/** The longest token taken, in UTF-8 bytes (written by the platform, not typed by a person). */
export const MAX_TOKEN_BYTES = 16_384;
/** The lifetime given to an access token that came with a refresh token but no `expires_in`. */
export const DEFAULT_LIFETIME_SECONDS = 3600;
/** The policy limits of every token and revoke call. */
export const OAUTH_TIMEOUT_MS = 10_000;
export const OAUTH_MAX_RESPONSE_BYTES = 65_536;

const FORM = 'application/x-www-form-urlencoded';
const CONTROL = /\p{Cc}/u;
const VENDOR_ERROR = /^[a-z_]{1,40}$/;
const SCOPE_TOKEN = /^[\x21\x23-\x5B\x5D-\x7E]+$/;
/** The largest `expires_in` taken: about 68 years, so the expiry is always a valid date. */
const MAX_EXPIRES_IN = 2_147_483_647;

function oauthOf(def: ConnectorDef, fn: string): ConnectorOAuth {
  if (def.oauth === undefined) throw new TypeError(`${fn}: ${def.key} is not an OAuth connector`);
  return def.oauth;
}

/**
 * The authorize URL's members a dialect reads from the environment, in its order; null when a
 * variable is missing or blank.
 */
function envParams(dialect: OAuthDialect | undefined): [name: string, value: string][] | null {
  const params: [string, string][] = [];
  for (const [name, variable] of Object.entries(dialect?.paramsFromEnv ?? {})) {
    const value = process.env[variable] ?? '';
    if (value.trim() === '') return null;
    params.push([name, value]);
  }
  return params;
}

/**
 * The client id and secret from the environment; null when either is empty, or a variable the
 * connector's dialect needs (`paramsFromEnv`).
 */
export function oauthClient(def: ConnectorDef): OAuthClient | null {
  const o = def.oauth;
  if (o === undefined) return null;
  const id = process.env[o.clientIdEnv] ?? '';
  const secret = process.env[o.clientSecretEnv] ?? '';
  if (id.trim() === '' || secret.trim() === '') return null;
  if (envParams(oauthDialect(def.key)) === null) return null;
  return { id, secret };
}

/**
 * The URL the browser opens: code flow, PKCE S256 (unless the dialect has none), scopes joined by
 * one space, then the extras, then the dialect's members from the environment.
 */
export function authorizeUrl(
  def: ConnectorDef,
  input: { clientId: string; redirectUri: string; state: string; challenge: string },
): string {
  const o = oauthOf(def, 'authorizeUrl');
  if (o.flow !== 'code' || o.authorizeUrl === undefined) {
    throw new TypeError(`authorizeUrl: ${def.key} has no code flow`);
  }
  if (!isStateShape(input.state)) throw new TypeError('authorizeUrl: not a state');
  if (!/^[A-Za-z0-9_-]{43}$/.test(input.challenge)) {
    throw new TypeError('authorizeUrl: not an S256 challenge');
  }
  if (input.clientId === '' || input.redirectUri === '') {
    throw new TypeError('authorizeUrl: no client id or redirect URI');
  }
  const dialect = oauthDialect(def.key);
  const fromEnv = envParams(dialect);
  if (fromEnv === null) throw new TypeError(`authorizeUrl: ${def.key} is not configured`);
  const url = new URL(o.authorizeUrl);
  const params = url.searchParams;
  params.set('response_type', 'code');
  params.set(dialect?.clientIdParam ?? 'client_id', input.clientId);
  params.set('redirect_uri', input.redirectUri);
  if (o.scopes.length > 0) params.set('scope', o.scopes.join(' '));
  params.set('state', input.state);
  if (dialect?.pkce !== false) {
    params.set('code_challenge', input.challenge);
    params.set('code_challenge_method', 'S256');
  }
  for (const [name, value] of Object.entries(o.extraParams ?? {})) params.set(name, value);
  for (const [name, value] of fromEnv) params.set(name, value);
  return url.toString();
}

/** `application/x-www-form-urlencoded` of one value (RFC 6749 appendix B). */
function formEncode(value: string): string {
  return new URLSearchParams([['', value]]).toString().slice(1);
}

/** The policy of a call to one OAuth URL: its host only, port 443, no redirect, 10 s, 64 KiB. */
function policyOf(url: string): EgressPolicy {
  return {
    hosts: [new URL(url).hostname.toLowerCase().replace(/\.$/, '')],
    ports: [443],
    maxRedirects: 0,
    timeoutMs: OAUTH_TIMEOUT_MS,
    maxResponseBytes: OAUTH_MAX_RESPONSE_BYTES,
  };
}

/** A form POST to `url` with the client's proof (Basic placeholder, or the pair in the form). */
function formPost(
  o: ConnectorOAuth,
  url: string,
  client: OAuthClient,
  form: URLSearchParams,
): OAuthRequest {
  const headers: Record<string, string> = { 'content-type': FORM, accept: 'application/json' };
  const secrets: Record<string, string> = {};
  if ((o.clientAuth ?? 'basic') === 'basic') {
    // RFC 6749 2.3.1: id and secret form-encoded, joined by a colon, then base64.
    const pair = `${formEncode(client.id)}:${formEncode(client.secret)}`;
    secrets.oauthClientBasic = Buffer.from(pair, 'utf8').toString('base64');
    headers.authorization = 'Basic {{secret:oauthClientBasic}}';
  } else {
    form.set('client_id', client.id);
    form.set('client_secret', client.secret);
  }
  return {
    request: { method: 'POST', url, headers, body: form.toString() },
    secrets,
    policy: policyOf(url),
  };
}

function checkClient(client: OAuthClient, fn: string): void {
  if (
    typeof client?.id !== 'string' ||
    typeof client.secret !== 'string' ||
    client.id === '' ||
    client.secret === ''
  ) {
    throw new TypeError(`${fn}: no client`);
  }
}

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

/** The token request of a grant, for the gate. */
export function tokenRequest(
  def: ConnectorDef,
  client: OAuthClient,
  grant: TokenGrant,
): OAuthRequest {
  const o = oauthOf(def, 'tokenRequest');
  checkClient(client, 'tokenRequest');
  const dialect = oauthDialect(def.key);
  // Never a form request to a vendor that takes none: it would only spend the code.
  if ((dialect?.token ?? 'form') !== 'form') {
    throw new TypeError(`tokenRequest: ${def.key} takes no form`);
  }
  const form = new URLSearchParams();
  switch (grant.type) {
    case 'authorization_code':
      if (o.flow !== 'code') throw new TypeError(`tokenRequest: ${def.key} has no code flow`);
      if (!nonEmpty(grant.code) || !nonEmpty(grant.redirectUri)) {
        throw new TypeError('tokenRequest: no code or redirect URI');
      }
      if (!isVerifierShape(grant.verifier)) throw new TypeError('tokenRequest: not a verifier');
      form.set('grant_type', 'authorization_code');
      form.set('code', grant.code);
      form.set('redirect_uri', grant.redirectUri);
      if (dialect?.pkce !== false) form.set('code_verifier', grant.verifier);
      break;
    case 'refresh_token':
      if (!nonEmpty(grant.refreshToken)) throw new TypeError('tokenRequest: no refresh token');
      form.set('grant_type', 'refresh_token');
      form.set('refresh_token', grant.refreshToken);
      break;
    case 'client_credentials':
      if (o.flow !== 'client_credentials') {
        throw new TypeError(`tokenRequest: ${def.key} has no client_credentials flow`);
      }
      form.set('grant_type', 'client_credentials');
      if (o.scopes.length > 0) form.set('scope', o.scopes.join(' '));
      break;
    default:
      throw new TypeError('tokenRequest: unknown grant');
  }
  return formPost(o, o.tokenUrl, client, form);
}

/** The revocation request of RFC 7009 for a token, for the gate. */
export function revokeRequest(
  def: ConnectorDef,
  client: OAuthClient,
  token: string,
  hint: 'access_token' | 'refresh_token',
): OAuthRequest {
  const o = oauthOf(def, 'revokeRequest');
  if (o.revokeUrl === undefined) throw new TypeError(`revokeRequest: ${def.key} has no revokeUrl`);
  checkClient(client, 'revokeRequest');
  if (!nonEmpty(token)) throw new TypeError('revokeRequest: no token');
  if (hint !== 'access_token' && hint !== 'refresh_token') {
    throw new TypeError('revokeRequest: unknown hint');
  }
  const form = new URLSearchParams();
  form.set('token', token);
  form.set('token_type_hint', hint);
  return formPost(o, o.revokeUrl, client, form);
}

/** A vendor's `error` as a code: `oauth_<error>` when it is a plain code, else `oauth_vendor_error`. */
export function vendorErrorCode(value: unknown): string {
  return typeof value === 'string' && VENDOR_ERROR.test(value)
    ? `oauth_${value}`
    : 'oauth_vendor_error';
}

function tokenOk(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value !== '' &&
    Buffer.byteLength(value, 'utf8') <= MAX_TOKEN_BYTES &&
    !CONTROL.test(value)
  );
}

/** `expires_in` as a positive whole number of seconds (a JSON number, or digits as text), or null. */
function lifetimeOf(value: unknown): number | null | 'bad' {
  if (value === undefined || value === null) return null;
  const n = typeof value === 'string' && /^[0-9]{1,10}$/.test(value) ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n <= 0 || n > MAX_EXPIRES_IN) return 'bad';
  return n;
}

const BAD: TokenAnswer = { ok: false, code: 'oauth_bad_answer' };

/**
 * Reads a token answer (RFC 6749 5.1 and 5.2). Returns the tokens, or a code; never vendor
 * text. Without `scope` in the answer the scopes are the ones asked for (`requested`).
 */
export function readTokenAnswer(
  res: EgressResponse,
  now: Date,
  requested: readonly string[] = [],
): TokenAnswer {
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(res.body));
  } catch {
    return BAD;
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return BAD;
  const answer = body as Record<string, unknown>;
  if (answer.error !== undefined && answer.error !== null) {
    return { ok: false, code: vendorErrorCode(answer.error) };
  }
  if (res.status < 200 || res.status > 299) return BAD;
  const type = answer.token_type;
  if (type !== undefined && type !== null) {
    if (typeof type !== 'string' || type.toLowerCase() !== 'bearer') return BAD;
  }
  if (!tokenOk(answer.access_token)) return BAD;
  const refresh = answer.refresh_token;
  if (refresh !== undefined && refresh !== null && !tokenOk(refresh)) return BAD;
  const lifetime = lifetimeOf(answer.expires_in);
  if (lifetime === 'bad') return BAD;
  let scopes = [...requested];
  if (answer.scope !== undefined && answer.scope !== null) {
    if (typeof answer.scope !== 'string' || answer.scope.length > 4096) return BAD;
    scopes = answer.scope.split(' ').filter((s) => s !== '');
    if (!scopes.every((s) => SCOPE_TOKEN.test(s))) return BAD;
  }
  const hasRefresh = typeof refresh === 'string';
  const seconds = lifetime ?? (hasRefresh ? DEFAULT_LIFETIME_SECONDS : null);
  return {
    ok: true,
    tokens: {
      accessToken: answer.access_token,
      ...(hasRefresh ? { refreshToken: refresh } : {}),
      expiresAt: seconds === null ? null : new Date(now.getTime() + seconds * 1000),
      scopes,
    },
  };
}
