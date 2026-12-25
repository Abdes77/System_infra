// How every request to Google is written. The credential stands here as a name only, in one header, and
// the server puts the value in. No gate for posts exists yet: TPO1 builds it. It must fill placeholders
// for Google in headers only, and for no network in a body: a customer can write
// `{{secret:oauthAccessToken}}` into a post, and a gate that filled bodies would print the company's
// access token on its public profile. So a body is neither refused nor changed for such a text.
// `packages/egress/src/request.ts` fills address and headers and leaves bodies alone. Every refusal is a
// TypeError with fixed words that holds nothing of what was handed in.
import type { WireRequest } from '@erp/posts';
import { ACCOUNTS_HOST, PLACES_HOST, POSTS_HOST } from './constants.ts';
import { hasHalfCharacter } from './json.ts';
import { ID } from './read.ts';

type Method = WireRequest['method'];

interface Row {
  form: RegExp;
  methods: readonly Method[];
}

const row = (path: string, methods: readonly Method[]): Row => ({
  form: new RegExp(`^${path}$`),
  methods,
});

const POSTS = `/v4/accounts/${ID}/locations/${ID}/localPosts`;

/**
 * Each host, the paths of docs/research/posting-google.md it is asked with, anchored at both ends, and the
 * methods of each. A method is part of the path: a place that is read is never changed or deleted here.
 */
const PATHS: ReadonlyMap<string, readonly Row[]> = new Map([
  [POSTS_HOST, [row(POSTS, ['GET', 'POST']), row(`${POSTS}/${ID}`, ['GET', 'PATCH', 'DELETE'])]],
  [ACCOUNTS_HOST, [row('/v1/accounts', ['GET'])]],
  [PLACES_HOST, [row(`/v1/(?:accounts/${ID}/locations|locations/${ID})`, ['GET'])]],
]);
const NAMES: ReadonlySet<string> = new Set(['pageSize', 'pageToken', 'readMask', 'updateMask']);
/** The contract's limit for a body that names no other. */
const MAX_BODY = 262_144;
const MAX_QUERY = 4_000;
const MAX_ADDRESS = 8_000;
/** Ours have 5 levels. A fixed number, so that no limit hangs on the engine's stack. */
const MAX_DEPTH = 20;
const NOT_PLAIN = `a body must be plain JSON of finite numbers, at most ${MAX_DEPTH} deep`;

/** null and undefined leave the member out. */
export type Query = Readonly<Record<string, string | number | null | undefined>>;

function queryPart(name: string, value: string | number): string {
  if (!NAMES.has(name)) throw new TypeError('the query holds a member that no request may have');
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new TypeError(`${name} must be a whole number`);
  } else if (typeof value !== 'string') {
    // Not turned into text: an object, a list or `true` is a mistake of the caller.
    throw new TypeError(`${name} must be a text or a whole number`);
  }
  const text = String(value);
  if (hasHalfCharacter(text)) throw new TypeError(`${name} holds half a character`);
  if (text.includes('{{')) throw new TypeError(`${name} holds a placeholder`);
  return `${name}=${encodeURIComponent(text)}`;
}

/**
 * The members of a query, read once. Anything but a plain object would be written as no query (a `Map`,
 * a list, a number), and a page token would vanish.
 */
function membersOf(query: unknown): [string, string | number | null | undefined][] {
  let members: [string, string | number | null | undefined][] | null = null;
  try {
    if (typeof query === 'object' && query !== null) {
      const prototype = Object.getPrototypeOf(query);
      if (prototype === Object.prototype || prototype === null) {
        members = Object.entries(query as Query);
      }
    }
  } catch {
    // A getter or a `Proxy` that throws: its words may be a customer's.
    throw new TypeError('the query of a request cannot be read');
  }
  if (members === null) throw new TypeError('the query of a request must be a plain object');
  return members;
}

/** Only ids and known words stand in a path, so nothing in it needs encoding. */
function address(method: Method, host: string, path: string, query: Query): string {
  const rows = PATHS.get(host);
  if (rows === undefined) throw new TypeError('the host of a request must be one of Google');
  // A text alone: what is checked here is what is written below, not what an object says twice.
  const found = typeof path === 'string' ? rows.find(({ form }) => form.test(path)) : undefined;
  if (found === undefined) {
    throw new TypeError('the path of a request must be a version, words of Google and ids');
  }
  if (!found.methods.includes(method)) {
    throw new TypeError('the method of a request does not belong to its path');
  }
  const members = membersOf(query).flatMap(([name, value]) =>
    value === null || value === undefined ? [] : [queryPart(name, value)],
  );
  const written = members.join('&');
  if (written.length > MAX_QUERY) {
    throw new TypeError(`the query of a request is over ${MAX_QUERY} characters`);
  }
  const url = `https://${host}${path}${written === '' ? '' : `?${written}`}`;
  if (url.length > MAX_ADDRESS) {
    throw new TypeError(`the address of a request is over ${MAX_ADDRESS} characters`);
  }
  return url;
}

/** Refuses half a character, at any depth, and more than `MAX_DEPTH` objects and lists in one another. */
function checkBody(value: unknown, depth: number): void {
  if (typeof value === 'string' && hasHalfCharacter(value)) {
    throw new TypeError('a text holds half a character');
  }
  if (typeof value !== 'object' || value === null) return;
  if (depth > MAX_DEPTH) throw new TypeError(NOT_PLAIN);
  for (const [name, inner] of Object.entries(value)) {
    checkBody(name, depth);
    checkBody(inner, depth + 1);
  }
}

/**
 * Refuses what would be written as null without being it: NaN and the infinities, a date that is none, and
 * in a list what an object would leave out.
 */
function asHandedIn(this: unknown, name: string, value: unknown): unknown {
  const isNumber = typeof value === 'number' || value instanceof Number;
  if (isNumber && !Number.isFinite(Number(value))) throw new TypeError(NOT_PLAIN);
  // `value` is what `toJSON` made of the member: a date that is none says null.
  if (value === null && (this as Record<string, unknown>)[name] !== null) {
    throw new TypeError(NOT_PLAIN);
  }
  const isLeftOut = ['undefined', 'function', 'symbol'].includes(typeof value);
  if (isLeftOut && Array.isArray(this)) throw new TypeError(NOT_PLAIN);
  return value;
}

function jsonOf(body: object): string | undefined {
  try {
    return JSON.stringify(body, asHandedIn);
  } catch {
    // A loop, a bigint, a nesting the engine cannot write, or a `toJSON` that throws, whose words may
    // be a customer's: one sentence, without the cause.
    throw new TypeError(NOT_PLAIN);
  }
}

function bodyText(body: object): string {
  const text = jsonOf(body);
  if (!text?.startsWith('{')) throw new TypeError('a body must be an object');
  // What is sent is looked at, not what was handed in.
  checkBody(JSON.parse(text), 1);
  if (new TextEncoder().encode(text).length > MAX_BODY) {
    throw new TypeError(`a body must fit ${MAX_BODY} bytes`);
  }
  return text;
}

function written(
  method: WireRequest['method'],
  host: string,
  path: string,
  query: Query,
  body: object | null,
): WireRequest {
  const url = address(method, host, path, query);
  const headers = {
    authorization: 'Bearer {{secret:oauthAccessToken}}',
    // Asks for the details of an error, where the quota of 0 stands.
    'x-goog-api-format-version': '2',
  };
  const secrets = ['oauthAccessToken'] as const;
  if (body === null) return { method, url, headers, secrets };
  return {
    method,
    url,
    headers: { ...headers, 'content-type': 'application/json' },
    body: bodyText(body),
    secrets,
  };
}

/** `path` is the whole path, with its version: `/v1/accounts`. */
export const get = (host: string, path: string, query: Query): WireRequest =>
  written('GET', host, path, query, null);

/** A body must be there: a change that names a member and holds none may empty it. */
function bodied(body: object): object {
  if (typeof body !== 'object' || body === null) throw new TypeError('a body must be an object');
  return body;
}

export const post = (host: string, path: string, body: object): WireRequest =>
  written('POST', host, path, {}, bodied(body));

export const patch = (host: string, path: string, query: Query, body: object): WireRequest =>
  written('PATCH', host, path, query, bodied(body));

export const del = (host: string, path: string): WireRequest =>
  written('DELETE', host, path, {}, null);
