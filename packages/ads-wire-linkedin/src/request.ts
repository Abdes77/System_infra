// Every request to `api.linkedin.com` (Q41.1007): the address, the headers, the credential by its
// name in one header, and LinkedIn's and the gate's limits.
import { constants } from './constants.ts';
import { bareId } from './ids.ts';
import { startOf } from './json.ts';
import { literal, value, type Written } from './restli.ts';
import type { WireRequest } from './wire.ts';

const ROOT = 'https://api.linkedin.com/rest/';
/** The longest address and query of any request (Q41.1007). */
export const MAX_ADDRESS = 8_000;
export const MAX_QUERY = 4_000;
/** The most the gate sends without `maxRequestBytes`. */
export const MAX_BODY = 262_144;
/** The largest answer the gate takes, for a request that asks for it. */
export const MAX_RESPONSE = 8_388_608;
/** The credential by its name. The gate puts the token in its place. */
export const BEARER = 'Bearer {{secret:oauthAccessToken}}';

export interface RestRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** The segments after `/rest/`, joined with `/`. Plain strings are our own literals. */
  path: readonly (string | Written)[];
  query?: readonly (readonly [string, Written])[];
  restliMethod?: 'FINDER' | 'PARTIAL_UPDATE' | 'BATCH_PARTIAL_UPDATE' | 'BATCH_CREATE' | 'DELETE';
  /** Written with `JSON.stringify`. */
  body?: unknown;
  maxResponseBytes?: number;
}

/** The path of an ad account; what stands in it follows. */
export const inAccount = (accountId: string) =>
  ['adAccounts', value(bareId('sponsoredAccount', accountId))] as const;

/** The rows asked for in one page of a list. */
export const PAGE_ROWS = 100;
/** The old paging, by `count` and `start`. */
export const rowsFrom = (cursor: string | null) =>
  [
    ['count', value(`${PAGE_ROWS}`)],
    ['start', value(`${startOf(cursor)}`)],
  ] as const;
/** The new paging: the token of the page, but for the first. */
export const pageToken = (cursor: string | null) =>
  cursor === null ? [] : [['pageToken', value(cursor)] as const];

function segment(part: string | Written): string {
  const written = typeof part === 'string' ? literal(part) : part.written;
  // An empty segment names the whole collection, and `.` and `..` another path.
  if (written === '' || written === '.' || written === '..') {
    throw new TypeError('A path segment is empty or only dots');
  }
  return written;
}

function bodyText(body: unknown): string {
  const text: string | undefined = JSON.stringify(body);
  if (text === undefined) throw new TypeError('The body cannot be written as JSON');
  if (text.includes('{{secret:')) {
    throw new TypeError('The body holds the sign of a credential placeholder');
  }
  if (new TextEncoder().encode(text).length > MAX_BODY) {
    throw new TypeError(`The body is over ${MAX_BODY} bytes`);
  }
  return text;
}

export function restRequest(r: RestRequest): WireRequest {
  const path = r.path.map(segment).join('/');
  if (path === '') throw new TypeError('The path is empty');
  const query = (r.query ?? []).map(([name, v]) => `${literal(name)}=${v.written}`).join('&');
  const url = `${ROOT}${path}${query === '' ? '' : `?${query}`}`;
  // The address is ASCII, so its length is its bytes.
  if (query.length > MAX_QUERY) throw new TypeError(`The query is over ${MAX_QUERY} bytes`);
  if (url.length > MAX_ADDRESS) throw new TypeError(`The address is over ${MAX_ADDRESS} bytes`);
  const body = r.body === undefined ? undefined : bodyText(r.body);
  return {
    method: r.method,
    url,
    headers: {
      Authorization: BEARER,
      'LinkedIn-Version': constants.apiVersion,
      'X-Restli-Protocol-Version': '2.0.0',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(r.restliMethod === undefined ? {} : { 'X-RestLi-Method': r.restliMethod }),
    },
    ...(body === undefined ? {} : { body }),
    secrets: ['oauthAccessToken'],
    ...(r.maxResponseBytes === undefined ? {} : { maxResponseBytes: r.maxResponseBytes }),
  };
}
