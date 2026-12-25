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
// environment, the end of a refresh token, only the scopes asked for) is its connector's entry in
// `dialects.ts`; without an entry nothing differs.
// TikTok's token call (`token: 'tiktok'`, Q41.404) is JSON with the app secret in its body, the
// one place the vendor takes it; like a form body it is neither recorded nor handed over as a
// secret. Its token has no end and no refresh token, so no other grant is ever built for it.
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
  /**
   * When the refresh token ends, read only where the dialect says so (`refreshEnd`). Left out: the
   * answer names no end. null: it names one that cannot be read, which counts as not named;
   * `storeTokens` says so in the log.
   */
  refreshEndsAt?: Date | null;
}

/**
 * The tokens, or a code. `vendorCode` is the vendor's own number for the refusal (1 to 10 digits),
 * where its answer has one; never its text.
 */
export type TokenAnswer =
  | { ok: true; tokens: OAuthTokens }
  | { ok: false; code: string; vendorCode?: string };

/** The longest token taken, in UTF-8 bytes (written by the platform, not typed by a person). */
export const MAX_TOKEN_BYTES = 16_384;
/** The lifetime given to an access token that came with a refresh token but no `expires_in`. */
export const DEFAULT_LIFETIME_SECONDS = 3600;
/** The most scopes a connection keeps (`tenant.integration_oauth`). */
export const MAX_SCOPES = 100;
/** The policy limits of every token and revoke call. */
export const OAUTH_TIMEOUT_MS = 10_000;
export const OAUTH_MAX_RESPONSE_BYTES = 65_536;

/**
 * What is kept of TikTok's answer beside the token: together no more than the 100 scopes a
 * connection may have (`store.ts`).
 */
const MAX_TIKTOK_SCOPES = 40;
const MAX_TIKTOK_ADVERTISERS = 60;
const ADVERTISER_ID = /^[0-9]{1,30}$/;
const VENDOR_NUMBER = /^[0-9]{1,10}$/;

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

/** The proof of a client in a `basic` header: RFC 6749 2.3.1, form-encoded, a colon, base64. */
const basicProof = (id: string, secret: string): string =>
  Buffer.from(`${formEncode(id)}:${formEncode(secret)}`, 'utf8').toString('base64');

/**
 * Every value that stands for the client's secret in a request: the secret, as a form sends it, and
 * in the header of a `basic` client. Only to be cleaned from what comes back, so the secret counts
 * also while the rest of the client is not configured; none when it is empty.
 */
export function clientSecretValues(def: ConnectorDef): string[] {
  if (def.oauth === undefined) return [];
  const id = process.env[def.oauth.clientIdEnv] ?? '';
  const secret = process.env[def.oauth.clientSecretEnv] ?? '';
  return secret.trim() === '' ? [] : [secret, formEncode(secret), basicProof(id, secret)];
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
    secrets.oauthClientBasic = basicProof(client.id, client.secret);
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

type CodeGrant = Extract<TokenGrant, { type: 'authorization_code' }>;

/** The checks of a code grant; a TypeError never holds a value. */
function checkCodeGrant(def: ConnectorDef, o: ConnectorOAuth, grant: CodeGrant): void {
  if (o.flow !== 'code') throw new TypeError(`tokenRequest: ${def.key} has no code flow`);
  if (!nonEmpty(grant.code) || !nonEmpty(grant.redirectUri)) {
    throw new TypeError('tokenRequest: no code or redirect URI');
  }
  if (!isVerifierShape(grant.verifier)) throw new TypeError('tokenRequest: not a verifier');
}

/**
 * TikTok's exchange of an `auth_code`: JSON with exactly these three members. Any other grant is a
 * mistake of the caller, for the vendor has none.
 */
function tiktokTokenRequest(
  def: ConnectorDef,
  o: ConnectorOAuth,
  client: OAuthClient,
  grant: TokenGrant,
): OAuthRequest {
  if (grant.type !== 'authorization_code') {
    throw new TypeError(`tokenRequest: ${def.key} exchanges a code only`);
  }
  checkCodeGrant(def, o, grant);
  return {
    request: {
      method: 'POST',
      url: o.tokenUrl,
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ app_id: client.id, secret: client.secret, auth_code: grant.code }),
    },
    secrets: {},
    policy: policyOf(o.tokenUrl),
  };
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
  if (dialect?.token === 'tiktok') return tiktokTokenRequest(def, o, client, grant);
  const form = new URLSearchParams();
  switch (grant.type) {
    case 'authorization_code':
      checkCodeGrant(def, o, grant);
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

/**
 * `expires_in` or `refresh_token_expires_in` as a positive whole number of seconds (a JSON number,
 * or digits as text), or null.
 */
function lifetimeOf(value: unknown): number | null | 'bad' {
  if (value === undefined || value === null) return null;
  const n = typeof value === 'string' && /^[0-9]{1,10}$/.test(value) ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n <= 0 || n > MAX_EXPIRES_IN) return 'bad';
  return n;
}

const BAD: TokenAnswer = { ok: false, code: 'oauth_bad_answer' };

/** The first `max` different texts `read` makes of a list's values, in order; none without a list. */
function firstOf(list: unknown, max: number, read: (value: unknown) => string | null): string[] {
  const kept = new Set<string>();
  if (!Array.isArray(list)) return [];
  for (const value of list) {
    if (kept.size === max) break;
    const text = read(value);
    if (text !== null) kept.add(text);
  }
  return [...kept];
}

/** A scope number as text; null for one JavaScript cannot hold exactly, which is another number. */
const scopeNumber = (value: unknown): string | null =>
  Number.isSafeInteger(value) && (value as number) >= 0 ? String(value) : null;

const advertiser = (value: unknown): string | null =>
  typeof value === 'string' && ADVERTISER_ID.test(value) ? `advertiser:${value}` : null;

/**
 * Reads TikTok's token answer, `{ code, message, data, request_id }`: `code` decides, not the HTTP
 * status. The scopes are a hint only: what cannot be kept of them or of the account ids is dropped.
 */
function readTiktokAnswer(status: number, answer: Record<string, unknown>): TokenAnswer {
  const { code, data } = answer;
  if (typeof code !== 'number') return BAD;
  if (code !== 0) {
    const vendorCode = String(code);
    return {
      ok: false,
      code: 'oauth_vendor_error',
      ...(VENDOR_NUMBER.test(vendorCode) ? { vendorCode } : {}),
    };
  }
  if (status < 200 || status > 299) return BAD;
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return BAD;
  const { access_token: accessToken, scope, advertiser_ids: ids } = data as Record<string, unknown>;
  if (!tokenOk(accessToken)) return BAD;
  return {
    ok: true,
    tokens: {
      accessToken,
      expiresAt: null,
      scopes: [
        ...firstOf(scope, MAX_TIKTOK_SCOPES, scopeNumber),
        ...firstOf(ids, MAX_TIKTOK_ADVERTISERS, advertiser),
      ],
    },
  };
}

/** The longest `scope` text taken from an answer. */
const MAX_SCOPE_TEXT = 4096;

/** A secret shorter than this is no secret, and would be found in every scope. */
const MIN_SECRET = 8;

/**
 * The scopes of `texts` without any that holds one of `secrets`, as it is or as a URL writes it: a
 * vendor may repeat a token in `scope`, and scopes are shown and kept in the audit log. A secret
 * with a space in it is found before the text is split. At most `MAX_SCOPES`.
 */
function scopesOf(texts: readonly string[], secrets: readonly string[]): string[] {
  const forms = secrets
    .filter((s) => s.length >= MIN_SECRET)
    .flatMap((s) => [s, encodeURIComponent(s), new URLSearchParams([['', s]]).toString().slice(1)])
    .sort((a, b) => b.length - a.length);
  return texts
    .flatMap((text) =>
      forms.reduce((rest, form) => rest.replaceAll(form, '\u0000'), text).split(' '),
    )
    .filter((scope) => scope !== '' && !scope.includes('\u0000'))
    .slice(0, MAX_SCOPES);
}

/** What the caller of `readTokenAnswer` knows beside the answer. */
export interface TokenAnswerContext {
  /**
   * What was sent to the vendor and must not come back in a scope or as an error: the code or the
   * refresh token, and what stands for the client's secret (`clientSecretValues`).
   */
  sent?: readonly string[];
  /**
   * The answer to a refresh: the vendor may have ended the old refresh token, so a `scope` nobody
   * can read loses only the scopes (the ones held stay), never the new tokens.
   */
  refresh?: boolean;
  /**
   * The connector's own scopes, which a dialect with `onlyAsked` keeps to. Left out: `requested`,
   * which at a refresh holds the ones granted and may be fewer.
   */
  asked?: readonly string[];
}

/**
 * The end of the refresh token an answer names, as the member of `OAuthTokens`. A value that cannot
 * be read never refuses the answer: LinkedIn names the seconds that remain, so the last ones can be
 * 0, and with the answer of a renewal its new refresh token would be lost.
 */
function refreshEndOf(value: unknown, now: Date): Pick<OAuthTokens, 'refreshEndsAt'> {
  const seconds = lifetimeOf(value);
  if (seconds === null) return {};
  return { refreshEndsAt: seconds === 'bad' ? null : new Date(now.getTime() + seconds * 1000) };
}

/**
 * Reads a token answer (RFC 6749 5.1 and 5.2, or the `dialect`'s own). Returns the tokens, or a
 * code; never vendor text. Without `scope` in the answer the scopes are the ones asked for
 * (`requested`; at a renewal the caller gives the ones granted).
 */
export function readTokenAnswer(
  res: EgressResponse,
  now: Date,
  requested: readonly string[] = [],
  dialect?: OAuthDialect,
  { sent = [], refresh: refreshing = false, asked = requested }: TokenAnswerContext = {},
): TokenAnswer {
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(res.body));
  } catch {
    return BAD;
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return BAD;
  const answer = body as Record<string, unknown>;
  if (dialect?.token === 'tiktok') return readTiktokAnswer(res.status, answer);
  if (answer.error !== undefined && answer.error !== null) {
    const code = vendorErrorCode(answer.error);
    // A code is stored and shown: one that repeats what was sent is no code.
    const repeats = sent.some((value) => value.length >= MIN_SECRET && code.includes(value));
    return { ok: false, code: repeats ? vendorErrorCode(null) : code };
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
  const secrets = [answer.access_token, ...(refresh ? [refresh as string] : []), ...sent];
  let scopes = scopesOf(requested, secrets);
  const { scope } = answer;
  if (scope !== undefined && scope !== null) {
    const readable = typeof scope === 'string' && (refreshing || scope.length <= MAX_SCOPE_TEXT);
    if (readable && dialect?.onlyAsked === true) {
      // Our own words, never the vendor's: what else the answer names is dropped here.
      const words = new Set(scope.split(/[ ,]/));
      scopes = asked.filter((s) => words.has(s));
    } else {
      let named = readable ? scopesOf([scope], secrets) : null;
      if (named?.every((s) => SCOPE_TOKEN.test(s))) {
        // Whole scopes up to the length a sign-in may name: only a refresh gets here with more.
        let length = 0;
        const all = named;
        named = all.filter((s) => {
          length += s.length + 1;
          return length <= MAX_SCOPE_TEXT + 1;
        });
        // Not one of them fits: nothing readable, the scopes held stay.
        if (named.length > 0 || all.length === 0) scopes = named;
      } else if (!refreshing) return BAD;
    }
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
      ...(dialect?.refreshEnd === true ? refreshEndOf(answer.refresh_token_expires_in, now) : {}),
    },
  };
}
