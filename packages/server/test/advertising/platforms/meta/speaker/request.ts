// Takes a request to Meta apart: address, query, headers, body and secrets. Written from
// docs/research/advertising-wire-meta.md ("Reading"), not from the wire's code. Whatever Meta would refuse
// as malformed throws; so does what Meta would only ignore, because then the wire meant something else.
import type { WireRequest } from '@erp/ads-wire-meta';
import type { Json } from './types.ts';

export const HOST = 'https://graph.facebook.com';
export const VERSION = 'v27.0';
const TOKEN = '{{secret:oauthAccessToken}}';
const PROOF = '{{secret:appSecretProof}}';
/** Q41.1550, 2: a picture stands in the body as text, a third longer than its bytes. */
const MOST_BYTES = 6_291_456;

export interface Parts {
  method: 'GET' | 'POST';
  /** The address behind the version. */
  path: readonly string[];
  /** Without `appsecret_proof`, which has been checked. */
  query: ReadonlyMap<string, string>;
  /** Lower-case names, without `authorization` and `content-type`, which have been checked. */
  headers: ReadonlyMap<string, string>;
  body: Readonly<Record<string, Json>> | null;
}

export function refuse(why: string): never {
  throw new Error(`Meta would refuse this request: ${why}`);
}

function addressOf(text: string): URL {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return refuse('the address cannot be read');
  }
  // Compared as text too, so that `..`, a port or a user name does not vanish while it is read.
  if (url.origin !== HOST || !text.startsWith(`${HOST}${url.pathname}`)) refuse('a wrong host');
  if (url.hash) refuse('an address with a fragment');
  return url;
}

function pathOf(url: URL): string[] {
  const [, version, ...path] = url.pathname.split('/');
  if (version !== VERSION) refuse(`the version is not ${VERSION}`);
  if (path.length === 0 || !path.every((part) => /^\w+$/.test(part))) refuse('a malformed path');
  return path;
}

function queryOf(url: URL): Map<string, string> {
  const query = new Map<string, string>();
  for (const [name, value] of url.searchParams) {
    if (query.has(name)) refuse(`${name} stands there twice`);
    if (value === '') refuse(`${name} is empty`);
    query.set(name, value);
  }
  if (query.get('appsecret_proof') !== PROOF) {
    refuse(query.has('appsecret_proof') ? 'a proof in clear' : 'appsecret_proof is missing');
  }
  query.delete('appsecret_proof');
  return query;
}

function headersOf(request: WireRequest): Map<string, string> {
  const headers = new Map<string, string>();
  for (const [written, value] of Object.entries(request.headers)) {
    const name = written.toLowerCase();
    if (headers.has(name)) refuse(`the header ${name} stands there twice`);
    headers.set(name, value);
  }
  if (headers.get('authorization') !== `Bearer ${TOKEN}`) {
    refuse(headers.has('authorization') ? 'a token in clear' : 'the token is missing');
  }
  headers.delete('authorization');
  return headers;
}

function bodyOf({ method, body }: WireRequest, headers: Map<string, string>): Parts['body'] {
  if (body === undefined) {
    if (headers.has('content-type')) refuse('a content type without a body');
    return null;
  }
  if (method === 'GET') refuse('a body where something is read');
  if (!/^application\/json(?:;|$)/.test(headers.get('content-type') ?? '')) {
    refuse('the content type is not JSON');
  }
  headers.delete('content-type');
  const { length } = typeof body === 'string' ? new TextEncoder().encode(body) : body;
  if (length > MOST_BYTES) refuse(`a body of ${length} bytes`);
  let read: unknown;
  const text = typeof body === 'string' ? body : new TextDecoder().decode(body);
  if (/"lead_id":\s*"#/.test(text)) refuse('lead_id is a text');
  try {
    // A lead id has up to 17 digits, more than a number of JavaScript holds: a bare one is kept as
    // the text `#<digits>`, which also tells it from one that was sent as text.
    read = JSON.parse(text.replace(/("lead_id":\s*)(\d{15,})(?=\s*[,}])/g, '$1"#$2"'));
  } catch {
    return refuse('the body is no JSON');
  }
  if (typeof read !== 'object' || read === null || Array.isArray(read)) {
    refuse('the body is no JSON object');
  }
  return read as Readonly<Record<string, Json>>;
}

/** The placeholders are exactly the two, each in its one place, and nothing looks like a real token. */
function checkSecrets(request: WireRequest): void {
  const { url, headers, body = '' } = request;
  const open = [url, ...Object.values(headers)].join('\n');
  const inBody = typeof body === 'string' ? body : new TextDecoder().decode(body);
  if (/\bEAA[0-9A-Za-z]{12,}/.test(open) || /"access_token"\s*:/.test(inBody)) {
    refuse('a token in clear');
  }
  const used = [...`${open}\n${inBody}`.matchAll(/\{\{secret:(\w*)\}\}/g)].map(([, name]) => name);
  const wanted = 'appSecretProof,oauthAccessToken';
  if (used.sort().join() !== wanted) refuse('a secret in a wrong place');
  if ([...request.secrets].sort().join() !== wanted) refuse('the list of secrets is wrong');
}

export function takeApart(request: WireRequest): Parts {
  const { method } = request;
  if (method !== 'GET' && method !== 'POST') return refuse(`the method ${method}`);
  const url = addressOf(request.url);
  const path = pathOf(url);
  const query = queryOf(url);
  const headers = headersOf(request);
  const body = bodyOf(request, headers);
  checkSecrets(request);
  return { method, path, query, headers, body };
}

/** Refuses a member that is not known, or one that must be there and is not. */
export function members(
  there: Iterable<string>,
  { required = [], optional = [] }: { required?: readonly string[]; optional?: readonly string[] },
): void {
  const names = new Set(there);
  for (const name of names) {
    if (!required.includes(name) && !optional.includes(name)) refuse(`${name} is not known here`);
  }
  for (const name of required) if (!names.has(name)) refuse(`${name} is missing`);
}

export function isId(text: string): boolean {
  return /^[1-9]\d{0,24}$/.test(text);
}

export function idOf(text: string): string {
  return isId(text) ? text : refuse(`${JSON.stringify(text)} is no id`);
}

/** The digits of `act_<id>`, or null when the text is no name of an account. */
export function accountOf(text: string): string | null {
  return text.startsWith('act_') ? idOf(text.slice(4)) : null;
}

/** A list of different texts, written as JSON inside the query. */
export function listOf(name: string, text: string): string[] {
  let read: unknown;
  try {
    read = JSON.parse(text);
  } catch {
    return refuse(`${name} is no JSON`);
  }
  if (!Array.isArray(read) || !read.every((one) => typeof one === 'string')) {
    return refuse(`${name} is no list of texts`);
  }
  if (new Set(read).size !== read.length) refuse(`${name} names something twice`);
  return read;
}

/** One object inside the body, with the members that may stand in it. */
export function objectOf(
  name: string,
  value: Json | undefined,
  known: { required?: readonly string[]; optional?: readonly string[] },
): Readonly<Record<string, Json>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return refuse(`${name} is no object`);
  }
  members(Object.keys(value), known);
  return value as Readonly<Record<string, Json>>;
}

export function entriesOf(name: string, value: Json | undefined): readonly Json[] {
  return Array.isArray(value) && value.length > 0
    ? value
    : refuse(`${name} is no list of anything`);
}

export function textOf(name: string, value: Json | undefined): string {
  return typeof value === 'string' && value.trim() !== '' ? value : refuse(`${name} is no text`);
}

/** The one meaning of a word of Meta's, from a small table; any other word is refused by its name. */
export function meaningOf<T>(
  name: string,
  value: Json | undefined,
  table: Readonly<Record<string, T>>,
): T {
  const word = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return Object.hasOwn(table, word) ? (table[word] as T) : refuse(`${name} is ${word}`);
}

/** The same names, each once, in any order. */
export function sameNames(some: readonly string[], others: readonly string[]): boolean {
  return [...some].sort().join() === [...others].sort().join();
}
