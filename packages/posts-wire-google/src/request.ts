// How every request to Google is written. The credential stands here as a name only, in one header; the
// server's gate puts the value in. It fills placeholders in addresses and headers and never in a body, so
// a customer's `{{secret:x}}` arrives as it is. Every refusal is a TypeError that holds nothing of what
// was handed in.
import type { WireRequest } from '@erp/posts';
import { ACCOUNTS_HOST, PLACES_HOST, POSTS_HOST } from './constants.ts';
import { hasHalfCharacter } from './json.ts';
import { isId } from './read.ts';

const HOSTS: ReadonlySet<string> = new Set([POSTS_HOST, ACCOUNTS_HOST, PLACES_HOST]);
const VERSIONS: ReadonlySet<string> = new Set(['v1', 'v4']);
/** Google's own words in the paths of docs/research/posting-google.md. */
const WORDS: ReadonlySet<string> = new Set(['accounts', 'locations', 'localPosts']);
const NAMES: ReadonlySet<string> = new Set(['pageSize', 'pageToken', 'readMask', 'updateMask']);
/** The contract's limit for a body that names no other. */
const MAX_BODY = 262_144;

/** null and undefined leave the member out. */
export type Query = Readonly<Record<string, string | number | null | undefined>>;

function queryPart(name: string, value: string | number): string {
  if (!NAMES.has(name)) throw new TypeError('the query holds a member that no request may have');
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new TypeError(`${name} must be a whole number`);
  }
  const text = String(value);
  if (hasHalfCharacter(text)) throw new TypeError(`${name} holds half a character`);
  if (text.includes('{{')) throw new TypeError(`${name} holds a placeholder`);
  return `${name}=${encodeURIComponent(text)}`;
}

/** Only ids and known words stand in a path, so nothing in it needs encoding. */
function address(host: string, path: string, query: Query): string {
  if (!HOSTS.has(host)) throw new TypeError('the host of a request must be one of Google');
  const [before, version = '', ...parts] = path.split('/');
  // Pairs of a word and an id; the last id may be missing (a list, or a create).
  const isPart = (part: string, index: number) => (index % 2 === 0 ? WORDS.has(part) : isId(part));
  if (before !== '' || !VERSIONS.has(version) || parts.length === 0 || !parts.every(isPart)) {
    throw new TypeError('the path of a request must be a version, words of Google and ids');
  }
  const members = Object.entries(query).flatMap(([name, value]) =>
    value === null || value === undefined ? [] : [queryPart(name, value)],
  );
  return `https://${host}${path}${members.length === 0 ? '' : `?${members.join('&')}`}`;
}

/** Refuses half a character, at any depth. */
function checkBody(value: unknown): void {
  if (typeof value === 'string' && hasHalfCharacter(value)) {
    throw new TypeError('a text holds half a character');
  }
  if (typeof value !== 'object' || value === null) return;
  for (const [name, inner] of Object.entries(value)) {
    checkBody(name);
    checkBody(inner);
  }
}

function bodyText(body: object): string {
  const text: string | undefined = JSON.stringify(body);
  if (!text?.startsWith('{')) throw new TypeError('a body must be an object');
  // What is sent is looked at, not what was handed in.
  checkBody(JSON.parse(text));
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
  const url = address(host, path, query);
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

export const post = (host: string, path: string, body: object): WireRequest =>
  written('POST', host, path, {}, body);

export const patch = (host: string, path: string, query: Query, body: object): WireRequest =>
  written('PATCH', host, path, query, body);

export const del = (host: string, path: string): WireRequest =>
  written('DELETE', host, path, {}, null);
