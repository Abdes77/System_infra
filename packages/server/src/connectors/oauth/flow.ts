// The pure OAuth 2 flow code (Q37.60, design part 37 M2): it builds the requests a connection
// sends to its vendor and reads the vendor's answers; it calls nothing. Callers send each request
// through the gate, `egress().request({ ...request, secrets }, policy)`, so a token, refresh or
// revoke call goes only to the URL's own host, a fixed host of the connector, on port 443. With
// account hosts the connector writes `{oauth}` for the host and `addressOf` fills it from the
// connection's settings; the policy then names `accountHosts(def, settings).oauth`, never the host
// read back from the filled URL, and a filled URL on another host makes no request.
//
// Secrets: the client's proof travels as `authorization: Basic {{secret:oauthClientBasic}}`, the
// one value handed to the gate as a secret (the gate fills it and cleans it from the answer).
// Everything else of a token request (code, verifier, refresh token, a `body` client secret) is
// the body, a form or for `tokenBody: 'json'` a JSON object, which the gate never records; none of it is handed over as a secret, so a vendor that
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
import type { JsonObject } from '@erp/config';
import { type EgressPolicy, type EgressRequest, type EgressResponse, parseUrl } from '@erp/egress';
import {
  accountHosts,
  type ConnectionOAuth,
  type ConnectorDef,
  type ConnectorOAuth,
  hostsForm,
  platformValues,
} from '../registry.ts';
import { type OAuthDialect, oauthDialect } from './dialects.ts';
import { isVerifierShape } from './pkce.ts';
import { isStateShape } from './state.ts';

/** The client at the vendor: the platform's (`oauthClient`) or the connection's own (`clientOf`). */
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
const JSON_TYPE = 'application/json';
const CONTROL = /\p{Cc}/u;
const VENDOR_ERROR = /^[a-z_]{1,40}$/;
const SCOPE_TOKEN = /^[\x21\x23-\x5B\x5D-\x7E]+$/;
/** The largest `expires_in` taken: about 68 years, so the expiry is always a valid date. */
const MAX_EXPIRES_IN = 2_147_483_647;

/** The OAuth part of a connector, whosever client it signs in with. */
type AnyOAuth = ConnectorOAuth | ConnectionOAuth;

function oauthOf(def: ConnectorDef, fn: string): AnyOAuth {
  if (def.oauth === undefined) throw new TypeError(`${fn}: ${def.key} is not an OAuth connector`);
  return def.oauth;
}

/** An OAuth URL of the connector as it is called, and the one host its call may reach. */
interface Address {
  url: string;
  host: string;
}

/**
 * The one place an OAuth URL is filled in. A connector with fixed hosts has its URL as written. For
 * account hosts the settings are needed (a `TypeError` without them); settings that name no
 * account throw `ConnectorInputError`. The host is `accountHosts(…).oauth` whatever the URL says,
 * and a filled URL that is not on exactly that host is a `TypeError`: nothing is sent.
 */
function addressOf(
  def: ConnectorDef,
  written: string,
  settings: JsonObject | undefined,
  fn: string,
): Address {
  if (hostsForm(def).form !== 'account') {
    return { url: written, host: new URL(written).hostname.toLowerCase().replace(/\.$/, '') };
  }
  if (settings === undefined) throw new TypeError(`${fn}: ${def.key} needs the settings`);
  const hosts = accountHosts(def, settings);
  const url = written.replace(
    /^https:\/\/\{(api|oauth)\}/,
    (_whole, name: 'api' | 'oauth') => `https://${hosts[name]}`,
  );
  // `host` holds a port too, so one is another host.
  const parsed = parseUrl(url);
  if (parsed?.protocol !== 'https:' || parsed.host !== hosts.oauth) {
    throw new TypeError(`${fn}: a URL of ${def.key} is not on its sign-in host`);
  }
  return { url, host: hosts.oauth };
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
 * The platform's client id and secret from the environment; null when either is empty, or a
 * variable the connector's dialect needs (`paramsFromEnv`), and for a connector whose client is the
 * connection's own (`clientOf` of `store.ts` opens that one).
 */
export function oauthClient(def: ConnectorDef): OAuthClient | null {
  const o = def.oauth;
  if (o === undefined || o.client === 'connection') return null;
  const id = process.env[o.clientIdEnv] ?? '';
  const secret = process.env[o.clientSecretEnv] ?? '';
  if (id.trim() === '' || secret.trim() === '') return null;
  if (envParams(oauthDialect(def.key)) === null) return null;
  return { id, secret };
}

/**
 * Every value that stands for the client's secret in a request: the secret, as a form sends it, and
 * in the header of a `basic` client. Only to be cleaned from what comes back. Of the `client` a request
 * is sent with, or without one of the platform's: its secret counts also while the rest of the client
 * is not configured. None when it is empty, or when the client is the connection's own and not given.
 */
export function clientSecretValues(def: ConnectorDef, client?: OAuthClient): string[] {
  const o = def.oauth;
  if (o === undefined || (client === undefined && o.client === 'connection')) return [];
  const { id, secret } = client ?? {
    id: process.env[o.clientIdEnv ?? ''] ?? '',
    secret: process.env[o.clientSecretEnv ?? ''] ?? '',
  };
  return secret.trim() === '' ? [] : [secret, formEncode(secret), basicValue({ id, secret })];
}

/**
 * The URL the browser opens: code flow, PKCE S256 (unless the dialect has none), scopes joined by
 * one space, then the extras, then the dialect's members from the environment. `settings` are the
 * connection's, needed for account hosts.
 */
export function authorizeUrl(
  def: ConnectorDef,
  input: { clientId: string; redirectUri: string; state: string; challenge: string },
  settings?: JsonObject,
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
  const url = new URL(addressOf(def, o.authorizeUrl, settings, 'authorizeUrl').url);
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
function policyOf({ host }: Address): EgressPolicy {
  return {
    hosts: [host],
    ports: [443],
    maxRedirects: 0,
    timeoutMs: OAUTH_TIMEOUT_MS,
    maxResponseBytes: OAUTH_MAX_RESPONSE_BYTES,
  };
}

/** The value of a Basic header; RFC 6749 2.3.1: form-encoded id and secret, a colon, then base64. */
function basicValue(client: OAuthClient): string {
  const pair = `${formEncode(client.id)}:${formEncode(client.secret)}`;
  return Buffer.from(pair, 'utf8').toString('base64');
}

const provesByBasic = (o: AnyOAuth): boolean => (o.clientAuth ?? 'basic') === 'basic';

/** A POST of one JSON object to the address. */
function jsonPost(
  address: Address,
  members: Record<string, string>,
  headers: Record<string, string> = {},
  secrets: Record<string, string> = {},
): OAuthRequest {
  return {
    request: {
      method: 'POST',
      url: address.url,
      headers: { 'content-type': JSON_TYPE, accept: 'application/json', ...headers },
      body: JSON.stringify(members),
    },
    secrets,
    policy: policyOf(address),
  };
}

/**
 * A POST to the address with the client's proof (Basic placeholder, or the pair in the body), as a
 * form or, for `tokenBody: 'json'`, as one JSON object of the form's members.
 */
function clientPost(
  o: AnyOAuth,
  address: Address,
  client: OAuthClient,
  form: URLSearchParams,
): OAuthRequest {
  const proof: Record<string, string> = {};
  const secrets: Record<string, string> = {};
  if (provesByBasic(o)) {
    secrets.oauthClientBasic = basicValue(client);
    proof.authorization = 'Basic {{secret:oauthClientBasic}}';
  } else {
    form.set('client_id', client.id);
    form.set('client_secret', client.secret);
  }
  if (o.tokenBody === 'json') {
    return jsonPost(address, Object.fromEntries(form), proof, secrets);
  }
  const headers = { 'content-type': FORM, accept: 'application/json', ...proof };
  return {
    request: { method: 'POST', url: address.url, headers, body: form.toString() },
    secrets,
    policy: policyOf(address),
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
function checkCodeGrant(def: ConnectorDef, o: AnyOAuth, grant: CodeGrant): void {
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
  o: AnyOAuth,
  address: Address,
  client: OAuthClient,
  grant: TokenGrant,
): OAuthRequest {
  if (grant.type !== 'authorization_code') {
    throw new TypeError(`tokenRequest: ${def.key} exchanges a code only`);
  }
  checkCodeGrant(def, o, grant);
  return jsonPost(address, { app_id: client.id, secret: client.secret, auth_code: grant.code });
}

/**
 * The token request of a grant, for the gate. `settings` are those of the row the grant belongs to,
 * needed for account hosts.
 */
export function tokenRequest(
  def: ConnectorDef,
  client: OAuthClient,
  grant: TokenGrant,
  settings?: JsonObject,
): OAuthRequest {
  const o = oauthOf(def, 'tokenRequest');
  checkClient(client, 'tokenRequest');
  const address = addressOf(def, o.tokenUrl, settings, 'tokenRequest');
  const dialect = oauthDialect(def.key);
  if (dialect?.token === 'tiktok') return tiktokTokenRequest(def, o, address, client, grant);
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
  return clientPost(o, address, client, form);
}

/** The revocation request of RFC 7009 for a token, for the gate; `settings` as `tokenRequest`. */
export function revokeRequest(
  def: ConnectorDef,
  client: OAuthClient,
  token: string,
  hint: 'access_token' | 'refresh_token',
  settings?: JsonObject,
): OAuthRequest {
  const o = oauthOf(def, 'revokeRequest');
  if (o.revokeUrl === undefined) throw new TypeError(`revokeRequest: ${def.key} has no revokeUrl`);
  checkClient(client, 'revokeRequest');
  if (!nonEmpty(token)) throw new TypeError('revokeRequest: no token');
  if (hint !== 'access_token' && hint !== 'refresh_token') {
    throw new TypeError('revokeRequest: unknown hint');
  }
  const address = addressOf(def, o.revokeUrl, settings, 'revokeRequest');
  const form = new URLSearchParams();
  form.set('token', token);
  form.set('token_type_hint', hint);
  return clientPost(o, address, client, form);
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
function readTiktokAnswer(
  status: number,
  answer: Record<string, unknown>,
  expiresAt: Date | null,
): TokenAnswer {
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
      expiresAt,
      scopes: [
        ...firstOf(scope, MAX_TIKTOK_SCOPES, scopeNumber),
        ...firstOf(ids, MAX_TIKTOK_ADVERTISERS, advertiser),
      ],
    },
  };
}

/** The longest `scope` text taken from an answer. */
const MAX_SCOPE_TEXT = 4096;

/**
 * The first whole scopes that have no more than `MAX_SCOPE_TEXT` characters together: only the
 * answer to a refresh gets here with more.
 */
function scopesThatFit(scopes: readonly string[]): string[] {
  let length = 0;
  return scopes.filter((scope) => {
    length += scope.length + 1;
    return length <= MAX_SCOPE_TEXT + 1;
  });
}

/** What the caller of `readTokenAnswer` knows beside the answer. */
export interface TokenAnswerContext {
  /**
   * What must not come back in a scope or as an error: the code or the refresh token that was sent,
   * the access token held until now, and what stands for the client's secret (`clientSecretValues`).
   * No value of the platform: a tenant may have typed the client secret (`cleanTokenAnswer`).
   */
  sent?: readonly string[];
  /** The connector's platform values (`platformValues`): looked for first, and by themselves. */
  platform?: readonly string[];
  /**
   * The answer to a refresh: the vendor may have ended the old refresh token, so a `scope` nobody
   * can read loses only the scopes (the ones held stay), an `expires_in` nobody can read gives the
   * default lifetime, and an empty or unusable `refresh_token` counts as none sent (the one held
   * stays). A `token_type` other than Bearer is taken as Bearer, the only way we send a token: the
   * vendor gave that to this very sign-in before, and if it means it, the next call is refused while
   * the connection still holds what it needs. Never are the new tokens lost for any of these.
   */
  refresh?: boolean;
  /**
   * The connector's own scopes, which a dialect with `onlyAsked` keeps to. Left out: `requested`,
   * which at a refresh holds the ones granted and may be fewer.
   */
  asked?: readonly string[];
  /** `ConnectorOAuth.defaultLifetimeSeconds`. */
  defaultLifetimeSeconds?: number | undefined;
  /** What the vendor's `error_description` says, word for word, of a token that is dead. */
  deadWords?: readonly string[];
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
 *
 * A vendor may repeat a token in `scope`, and scopes are shown and kept in the audit log: those that
 * repeat a token of the answer or what was `sent` are dropped here (`scopesWithout`), before the
 * list is cut, for a secret with a space in it could be cut in two there. A caller that stores the
 * answer hands it to `cleanTokenAnswer` too, which knows the rest and cleans the error.
 *
 * Without `defaultLifetimeSeconds` an answer that names no lifetime gives 3,600 s with a refresh
 * token and no end without one, and an `expires_in` that is no lifetime is refused. With it both
 * cases take the default, refresh token or not: a vendor that rotates has spent the old refresh
 * token already, so refusing the answer would lose the connection.
 */
export function readTokenAnswer(
  res: EgressResponse,
  now: Date,
  requested: readonly string[] = [],
  dialect?: OAuthDialect,
  context: TokenAnswerContext = {},
): TokenAnswer {
  const { sent = [], platform = [], refresh: refreshing = false, deadWords = [] } = context;
  const { asked = requested } = context;
  const fallback = context.defaultLifetimeSeconds;
  const endsIn = (seconds: number | null): Date | null =>
    seconds === null ? null : new Date(now.getTime() + seconds * 1000);
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(res.body));
  } catch {
    return BAD;
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return BAD;
  const answer = body as Record<string, unknown>;
  if (dialect?.token === 'tiktok') {
    return readTiktokAnswer(res.status, answer, endsIn(fallback ?? null));
  }
  if (answer.error !== undefined && answer.error !== null) {
    const words = answer.error_description;
    if (typeof words === 'string' && deadWords.includes(words.trim().replace(/\.$/, ''))) {
      return { ok: false, code: 'oauth_invalid_grant' };
    }
    const code = vendorErrorCode(answer.error);
    // A code is stored and shown: one that repeats what was sent is no code.
    const repeats = sent.some((value) => value.length >= SHORT_SECRET && code.includes(value));
    return { ok: false, code: repeats ? vendorErrorCode(null) : code };
  }
  if (res.status < 200 || res.status > 299) return BAD;
  const type = answer.token_type;
  if (type !== undefined && type !== null && !refreshing) {
    if (typeof type !== 'string' || type.toLowerCase() !== 'bearer') return BAD;
  }
  if (!tokenOk(answer.access_token)) return BAD;
  let refresh = answer.refresh_token;
  if (refresh !== undefined && refresh !== null && !tokenOk(refresh)) {
    if (!refreshing) return BAD;
    refresh = null;
  }
  const refreshToken = typeof refresh === 'string' ? refresh : undefined;
  const named = lifetimeOf(answer.expires_in);
  if (named === 'bad' && fallback === undefined && !refreshing) return BAD;
  const lifetime = named === 'bad' ? (fallback ?? DEFAULT_LIFETIME_SECONDS) : named;
  const secrets = [answer.access_token, refreshToken, ...sent];
  const clean = (texts: string[]) =>
    scopesWithout(scopesWithout(texts, soughtOf(platform)), soughtOf(secrets)).slice(0, MAX_SCOPES);
  let scopes = clean([...requested]);
  const { scope } = answer;
  if (scope !== undefined && scope !== null) {
    const readable = typeof scope === 'string' && (refreshing || scope.length <= MAX_SCOPE_TEXT);
    if (readable && dialect?.onlyAsked === true) {
      // Our own words, never the vendor's: what else the answer names is dropped here.
      const words = new Set(scope.split(/[ ,]/));
      scopes = clean(asked.filter((s) => words.has(s)));
    } else {
      const given = readable ? clean(scope.split(' ').filter(nonEmpty)) : null;
      if (given?.every((s) => SCOPE_TOKEN.test(s))) {
        const kept = scopesThatFit(given);
        // Not one of them fits: nothing readable, the scopes held stay.
        if (kept.length > 0 || given.length === 0) scopes = kept;
      } else if (!refreshing) return BAD;
    }
  }
  // An unusable refresh token is still the word of a vendor whose tokens end.
  const ends = (answer.refresh_token ?? null) !== null;
  const seconds = lifetime ?? fallback ?? (ends ? DEFAULT_LIFETIME_SECONDS : null);
  return {
    ok: true,
    tokens: {
      accessToken: answer.access_token,
      ...(refreshToken === undefined ? {} : { refreshToken }),
      expiresAt: endsIn(seconds),
      scopes,
      ...(dialect?.refreshEnd === true ? refreshEndOf(answer.refresh_token_expires_in, now) : {}),
    },
  };
}

/** A value shorter than this counts as repeated only by a scope or an error that is the value. */
const SHORT_SECRET = 8;
/**
 * The most steps `holds` takes for one answer and one list of values, some 20 ms. An honest answer
 * takes under 200,000; a scope and tokens made for it would take millions and hold the one thread.
 */
const MAX_HOLD_STEPS = 1_000_000;

const oneSpace = (text: string): string => text.replace(/ +/g, ' ').trim();

const SPACE = 0x20;
const PLUS = 0x2b;
const PERCENT = 0x25;

/** The byte that two hex digits (either case) at `at` name; -1 when there are none. */
function hexPair(text: Uint8Array, at: number): number {
  const digit = (code = 0): number => {
    if (code >= 0x30 && code <= 0x39) return code - 0x30;
    const small = code | 0x20;
    return small >= 0x61 && small <= 0x66 ? small - 0x57 : -1;
  };
  const [high, low] = [digit(text[at]), digit(text[at + 1])];
  return high === -1 || low === -1 ? -1 : high * 16 + low;
}

/**
 * Tells `end` each place where one byte of a value, read from `at`, can stop: the byte itself, its
 * `%xx`, and that with its `%` encoded again (`%25xx`); a space is also a `+`, plain or encoded.
 */
function readByte(text: Uint8Array, at: number, byte: number, end: (at: number) => void): void {
  if (text[at] === byte || (byte === SPACE && text[at] === PLUS)) end(at + 1);
  if (text[at] !== PERCENT) return;
  for (let pair = at + 1; ; pair += 2) {
    const code = hexPair(text, pair);
    if (code === byte || (byte === SPACE && code === PLUS)) end(pair + 2);
    if (code !== PERCENT) return;
  }
}

/** What is left of `MAX_HOLD_STEPS`; below 0 the steps are used up. */
interface Steps {
  left: number;
}

/**
 * Whether a text holds the value, or with `whole` is the value but for spaces around it, both as
 * UTF-8. Each byte of the value is looked for by itself, plain or encoded, so the text is never
 * decoded and nothing before the value (`100%` and then a hex digit) can hide it. All starts go on
 * together, each place once a byte: the time is at most the product of the two lengths, and `steps`
 * ends it before that. Once they are used up the answer is always yes, the safe one.
 */
function holds(text: Uint8Array, value: Uint8Array, whole: boolean, steps: Steps): boolean {
  // Every byte of the value takes at least one of the text.
  if (value.length > text.length) return false;
  const seen = new Uint32Array(text.length + 1);
  let round = 1;
  let places: number[] = [];
  const reach = (at: number): void => {
    steps.left -= 1;
    if (seen[at] === round) return;
    seen[at] = round;
    places.push(at);
  };
  // A run of spaces counts as one. The loop also visits the places it adds.
  const passSpaces = (): void => {
    for (const at of places) readByte(text, at, SPACE, reach);
  };
  if (whole) {
    reach(0);
    passSpaces();
  } else {
    for (let at = 0; at <= text.length - value.length; at += 1) reach(at);
  }
  for (const byte of value) {
    if (steps.left < 0) return true;
    const from = places;
    places = [];
    round += 1;
    for (const at of from) readByte(text, at, byte, reach);
    if (byte === SPACE) passSpaces();
    if (places.length === 0) return false;
  }
  if (!whole) return true;
  passSpaces();
  return seen[text.length] === round;
}

/** Values to look for in one token answer, and the steps they may take together. */
interface Sought {
  values: { bytes: Uint8Array; short: boolean; spaced: boolean }[];
  steps: Steps;
}

/** Made once for all scopes: a token may have 16 KB, an answer 2,000 scopes. */
function soughtOf(texts: readonly (string | undefined)[]): Sought {
  const values = texts
    .map((text) => oneSpace(text ?? ''))
    .filter(nonEmpty)
    .map((text) => ({
      bytes: Buffer.from(text, 'utf8'),
      short: text.length < SHORT_SECRET,
      spaced: text.includes(' '),
    }));
  return { values, steps: { left: MAX_HOLD_STEPS } };
}

/** Whether a text repeats one of the values, or the steps are used up. */
function repeatsOne(text: string, { values, steps }: Sought): boolean {
  const bytes = Buffer.from(text, 'utf8');
  return values.some((v) => holds(bytes, v.bytes, v.short, steps)) || steps.left < 0;
}

/**
 * The scopes that repeat none of the values. None at all when a value with a space, which comes apart
 * at the split of the scopes, stands in all of them joined, and none when the steps are used up,
 * also of those already looked at: their number would tell where the steps ended.
 */
function scopesWithout(scopes: string[], sought: Sought): string[] {
  const { values, steps } = sought;
  const joined = Buffer.from(scopes.join(' '), 'utf8');
  if (values.some((v) => v.spaced && holds(joined, v.bytes, false, steps))) return [];
  const kept = scopes.filter((scope) => !repeatsOne(scope, sought));
  return steps.left < 0 ? [] : kept;
}

/**
 * What `readTokenAnswer` read, without the scopes and the error that repeat a secret of the
 * exchange: the client secret, the value of the Basic header, the tokens of the answer, the refresh
 * token that was sent and the connector's platform values (one that is missing or blank is not
 * looked for: a sign-in works without it). Scopes and errors are stored, audited and shown, so
 * every token answer that is stored, marked or answered goes through here first. A scope that
 * repeats one is dropped, or every scope (`scopesWithout`). An error that repeats a value or is the
 * client id becomes `oauth_vendor_error`; a client id in a scope stays, for some vendors name scopes
 * by it.
 *
 * The platform's values go first and count their own steps, because a tenant may have typed the client
 * secret: found in a scope together with a part of a platform value (`read P`), or using up the steps
 * they shared, it would tell a right guess of that value from a wrong one.
 */
export function cleanTokenAnswer(
  def: ConnectorDef,
  answer: TokenAnswer,
  sent: { client: OAuthClient; refreshToken?: string },
): TokenAnswer {
  const { client, refreshToken } = sent;
  const o = oauthOf(def, 'cleanTokenAnswer');
  const tokens = answer.ok ? [answer.tokens.accessToken, answer.tokens.refreshToken] : [];
  const platform = soughtOf(Object.values(platformValues(def).values));
  const others = soughtOf([
    client.secret,
    // Without its padding, which an echo may leave out.
    ...(provesByBasic(o) ? [basicValue(client).replace(/=+$/, '')] : []),
    ...tokens,
    refreshToken,
  ]);
  if (!answer.ok) {
    const error = answer.code.replace(/^oauth_/, '');
    const hidden = repeatsOne(error, platform) || error === client.id || repeatsOne(error, others);
    return hidden ? { ok: false, code: 'oauth_vendor_error' } : answer;
  }
  const scopes = scopesWithout(scopesWithout(answer.tokens.scopes, platform), others);
  return { ok: true, tokens: { ...answer.tokens, scopes } };
}
