// How every request to the Graph API is written. The credentials stand here as names only, once in the
// header and once at the end of the address; the server's gate puts the values in. It fills placeholders
// in addresses and headers and never in a body, so a customer's `{{secret:x}}` arrives as it is.
// Every refusal is a TypeError that holds nothing of what was handed in.
import type { WireRequest } from '@erp/posts';
import { API_VERSION, HOST } from './constants.ts';
import { hasHalfCharacter } from './json.ts';
import { idOf, objectIdOf } from './read.ts';

const TOKEN = 'Bearer {{secret:oauthAccessToken}}';
/** The last member of every address. */
export const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
/** What carries a credential at Meta: never written, and never asked for in `fields`. */
const CREDENTIAL = /access_token|appsecret_proof/i;
/** The headers of every request, word for word: the guard (`account-of.ts`) knows no others. */
export const headersFor = (hasBody: boolean): Readonly<Record<string, string>> => ({
  authorization: TOKEN,
  ...(hasBody ? { 'content-type': 'application/json' } : {}),
});
/** The contract's limit for a body that names no other. */
const MAX_BODY = 262_144;

/** Meta's own words in the paths of docs/research/posting-meta.md. */
const WORDS: ReadonlySet<string> = new Set([
  'accounts',
  'comments',
  'content_publishing_limit',
  'feed',
  'insights',
  'me',
  'media',
  'media_publish',
  'permissions',
  'photos',
  'replies',
  'subscribed_apps',
  'video_insights',
  'video_reels',
]);

/** null and undefined leave the member out. */
export type Query = Readonly<Record<string, string | number | boolean | null | undefined>>;

/** An id as it may stand in a path: 1 to 20 digits, or two such numbers joined by `_`. */
export function objectId(id: string): string {
  if (typeof id !== 'string' || objectIdOf(id) === null) {
    throw new TypeError('an id must be 1 to 20 digits, or two such numbers joined by _');
  }
  return id;
}

function queryPart(name: string, value: string | number | boolean): string {
  if (!/^[a-z_]+$/.test(name) || CREDENTIAL.test(name)) {
    throw new TypeError('the query holds a member that no request may have');
  }
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new TypeError(`${name} must be a whole number`);
  }
  const text = String(value);
  if (hasHalfCharacter(text)) throw new TypeError(`${name} holds half a character`);
  if (text.includes('{{')) throw new TypeError(`${name} holds a placeholder`);
  if (name === 'fields' && CREDENTIAL.test(text)) {
    throw new TypeError('no request asks for a credential');
  }
  return `${name}=${encodeURIComponent(text)}`;
}

/** Only ids and known words stand in a path, so nothing in it needs encoding. */
function address(path: string, query: Query): string {
  const [before, ...parts] = path.split('/');
  const isPart = (part: string) => WORDS.has(part) || objectIdOf(part) !== null;
  if (before !== '' || parts.length === 0 || !parts.every(isPart)) {
    throw new TypeError('the path of a request must be ids and words of Meta');
  }
  const members = Object.entries(query).flatMap(([name, value]) =>
    value === null || value === undefined ? [] : [queryPart(name, value)],
  );
  return `https://${HOST}/${API_VERSION}${path}?${[...members, PROOF].join('&')}`;
}

/** Refuses what no body may hold, at any depth; a RangeError for one too deep to follow. */
export function checkBody(value: unknown): void {
  if (typeof value === 'string' && hasHalfCharacter(value)) {
    throw new TypeError('a text holds half a character');
  }
  if (typeof value !== 'object' || value === null) return;
  for (const [name, inner] of Object.entries(value)) {
    if (CREDENTIAL.test(name)) throw new TypeError('a body holds no credential');
    // Meta answers a POST with the members that `fields` names.
    if (name === 'fields' && CREDENTIAL.test(JSON.stringify(inner))) {
      throw new TypeError('no request asks for a credential');
    }
    checkBody(name);
    checkBody(inner);
  }
}

/**
 * The engine's own refusals (a body that holds itself, one nested too deep) name members of the body or
 * are no TypeError, so ours stands in their place.
 */
function ownRefusal<T>(run: () => T): T {
  try {
    return run();
  } catch {
    throw new TypeError('a body cannot be written as JSON');
  }
}

function bodyText(body: object): string {
  const text: string | undefined = ownRefusal(() => JSON.stringify(body));
  if (!text?.startsWith('{')) throw new TypeError('a body must be an object');
  // What is sent is looked at, not what was handed in. Its depth can exceed what a walk can follow.
  try {
    checkBody(JSON.parse(text));
  } catch (error) {
    if (error instanceof TypeError) throw error;
    throw new TypeError('a body cannot be written as JSON');
  }
  if (new TextEncoder().encode(text).length > MAX_BODY) {
    throw new TypeError(`a body must fit ${MAX_BODY} bytes`);
  }
  return text;
}

function written(
  method: WireRequest['method'],
  path: string,
  query: Query,
  body: object | null,
  account: string | undefined,
): WireRequest {
  if (account !== undefined && (typeof account !== 'string' || idOf(account) === null)) {
    throw new TypeError('the account must be 1 to 20 digits');
  }
  const url = address(path, query);
  const secrets = ['oauthAccessToken', 'appSecretProof'] as const;
  const acting = account === undefined ? {} : { account };
  if (body === null) return { method, url, headers: headersFor(false), secrets, ...acting };
  return {
    method,
    url,
    headers: headersFor(true),
    body: bodyText(body),
    secrets,
    ...acting,
  };
}

/** `path` starts with a slash and leaves the version out: `/me/accounts`. */
export const get = (path: string, query: Query, account?: string): WireRequest =>
  written('GET', path, query, null, account);

/** `body` null: everything stands in the query, and the request has no body. */
export const post = (
  path: string,
  body: object | null,
  { account, query = {} }: { account?: string | undefined; query?: Query } = {},
): WireRequest => written('POST', path, query, body, account);

export const del = (path: string, account?: string): WireRequest =>
  written('DELETE', path, {}, null, account);
