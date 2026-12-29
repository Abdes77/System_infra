// What an answer of Google that is no success means (docs/research/posting-google.md, `## Errors`).
// Only the HTTP status, `error.status`, `error.code` and the quota member decide, and the header
// `retry-after`; no message of Google or word of the customer goes into an error. A change and a removal
// have no reader, so their answer is held against the request it belongs to.
import type { WireAnswer, WireError, WireErrorClass, WireRequest, WireResponse } from '@erp/posts';
import { normalText } from '@erp/posts';
import { accountOf } from './account-of.ts';
import { ACCOUNTS_HOST, PLACES_HOST, POSTS_HOST } from './constants.ts';
import { readJson } from './json.ts';
import { accountName, at, isJsonObject, postName } from './read.ts';

/**
 * Every code of this package. The last three are never `errorOf`'s: `publish` gives `place_gone`, a look
 * `rejected` and the list of places `not_verified`.
 */
export const CODES = [
  'unknown',
  'unreadable',
  'not_approved',
  'signed_out',
  'no_right',
  'gone',
  'rate',
  'invalid',
  'place_gone',
  'rejected',
  'not_verified',
] as const;

type Code = (typeof CODES)[number];

/** Seconds; a longer wait is broken and would stop an account. */
const MAX_WAIT_S = 24 * 3600;

/** An answer that is no success, as a reader returns it. */
export const failed = (
  kind: WireErrorClass,
  code: Code,
  retryAfterMs: number | null = null,
): { ok: false; error: WireError } => ({
  ok: false,
  error: { class: kind, code, retryAfterMs },
});

const errorFor = (kind: WireErrorClass, code: Code, wait: number | null = null) =>
  failed(kind, code, wait).error;

/** The classes and codes of a 4xx whose JSON names its own status, by `<status> <error.status>`. */
const ROWS: ReadonlyMap<string, readonly [WireErrorClass, Code]> = new Map([
  ['401 UNAUTHENTICATED', ['sign_in', 'signed_out']],
  ['403 PERMISSION_DENIED', ['refused', 'no_right']],
  ['404 NOT_FOUND', ['not_found', 'gone']],
  ['429 RESOURCE_EXHAUSTED', ['later', 'rate']],
  ['400 INVALID_ARGUMENT', ['refused', 'invalid']],
  ['400 FAILED_PRECONDITION', ['refused', 'invalid']],
]);

/** A quota of 0 means the project has no access. It is read from this member, never from a sentence. */
const hasNoQuota = (details: unknown): boolean =>
  Array.isArray(details) &&
  details.some((detail) => at(detail, 'metadata', 'quota_limit_value') === '0');

/** The wait the header `retry-after` names in seconds, in milliseconds; null for anything else. */
function waitOf(headers: unknown): number | null {
  const text = at(headers, 'retry-after');
  if (typeof text !== 'string' || !/^\d+$/.test(text)) return null;
  const seconds = Number(text);
  // 0 is no wait: a sender that took it at its word would ask again at once for as long as it is said.
  return seconds > 0 && seconds <= MAX_WAIT_S ? seconds * 1000 : null;
}

/** What the answer says by itself; null: a 200 with a JSON object that names no error. */
function errorIn(r: WireResponse): WireError | null {
  // A reader is asked after a sending: an answer that is missing says nothing, and nothing is thrown.
  if (!isJsonObject(r)) return errorFor('unclear', 'unreadable');
  const { status } = r;
  // 200 alone. No page of Google names the status of a good answer; should it be another 2xx, every
  // answer ends `unclear`, a person decides, and the live check shows it at once: the safe side.
  const isSuccess = status === 200;
  const isRefusal = status >= 400 && status < 500 && status !== 408;
  // Decided before the body is looked at: with any other status the thing may have been done.
  if (!isSuccess && !isRefusal) return errorFor('unclear', 'unknown');

  const json = readJson(r.body);
  if (!isJsonObject(json)) return errorFor('unclear', 'unreadable');
  if (isSuccess) return Object.hasOwn(json, 'error') ? errorFor('unclear', 'unknown') : null;

  // No status is believed by itself: the body has to repeat it and name its word.
  const word = at(json, 'error', 'status');
  if (at(json, 'error', 'code') !== status || typeof word !== 'string') {
    return errorFor('unclear', 'unreadable');
  }
  if (
    (status === 403 || status === 429) &&
    (word === 'PERMISSION_DENIED' || word === 'RESOURCE_EXHAUSTED') &&
    hasNoQuota(at(json, 'error', 'details'))
  ) {
    return errorFor('refused', 'not_approved');
  }
  const row = ROWS.get(`${status} ${word}`);
  if (row === undefined) return errorFor('unclear', 'unreadable');
  return errorFor(...row, row[1] === 'rate' ? waitOf(r.headers) : null);
}

const POSTS_ADDRESS = `https://${POSTS_HOST}/v4/`;

/** The place and the post that an address of ours names, or null. */
function postAt(url: unknown): ReturnType<typeof postName> {
  if (typeof url !== 'string' || !url.startsWith(POSTS_ADDRESS)) return null;
  return postName(url.slice(POSTS_ADDRESS.length).split('?')[0]);
}

/** The words of a post; a member that is missing is a post without words. Null: no text. */
function wordsOf(json: unknown): string | null {
  const summary = at(json, 'summary');
  if (summary === undefined) return '';
  return typeof summary === 'string' ? normalText(summary) : null;
}

/** Whether the answer to a change names the post that was asked for, with the words that were sent. */
function isChanged(json: unknown, sent: WireRequest): boolean {
  const asked = postAt(sent.url);
  const named = postName(at(json, 'name'));
  // The account in front may be another one: a place can move.
  if (asked === null || named?.place !== asked.place || named.post !== asked.post) return false;
  const body = typeof sent.body === 'string' ? new TextEncoder().encode(sent.body) : sent.body;
  const change = body === undefined ? undefined : readJson(body);
  const ours = at(change, 'summary');
  if (typeof ours !== 'string') return false;
  // Longer than Google could have made of ours: not normalised, which takes seconds for a hostile text.
  const theirs = at(json, 'summary');
  if (typeof theirs === 'string' && theirs.length > 4 * ours.length + 64) return false;
  return wordsOf(json) === wordsOf(change);
}

/**
 * null: the answer is a success. Never throws.
 *
 * A class speaks of the one request that was answered. In answer to a look, neither `refused` nor
 * `not_found` says anything about the sending before it: the post may have been made all the same.
 *
 * `sent`: the request that is answered. A change is done only when the answer names the post and the new
 * words, a removal only when the answer is exactly the empty object: nothing else proves it. A `sent` that
 * is no request of the wire is never done, and never `not_found` either: after a removal that means the
 * post is gone, and a 404 to another address says nothing of a post of ours. No request of the wire: another
 * method, a change or removal that is not at a post, a `GET` or `POST` at an address the wire does not ask.
 */
export function errorOf(r: WireResponse, sent?: WireRequest): WireError | null {
  const error = errorIn(r);
  if (sent === undefined || (error !== null && error.class !== 'not_found')) return error;
  if (!isOfWire(sent)) return errorFor('unclear', 'unreadable');
  return error !== null || isDone(r, sent) ? error : errorFor('unclear', 'unreadable');
}

/** Whether `url` is one of the two lists that name no place, for which `accountOf` has no row. */
function isList(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  const [address = ''] = url.split('?');
  if (address === `https://${ACCOUNTS_HOST}/v1/accounts`) return true;
  const [start, end] = [`https://${PLACES_HOST}/v1/`, '/locations'];
  if (!address.startsWith(start) || !address.endsWith(end)) return false;
  return accountName(address.slice(start.length, -end.length)) !== null;
}

/** Whether `url` is an address `accountOf` knows a row for: every row has a `GET`. */
const isAtPlace = (url: unknown): boolean =>
  accountOf({ method: 'GET', url: url as string, headers: {}, secrets: [] }) !== null;

/** Whether `sent` is a request of the wire: its method, and an address that belongs to it. */
function isOfWire(sent: unknown): sent is WireRequest {
  switch (at(sent, 'method')) {
    case 'GET':
      return isList(at(sent, 'url')) || isAtPlace(at(sent, 'url'));
    case 'POST':
      return isAtPlace(at(sent, 'url'));
    case 'PATCH':
    case 'DELETE':
      return postAt(at(sent, 'url')) !== null;
    default:
      return false;
  }
}

/** Whether a good answer proves that `sent` was done. `errorIn` has found a JSON object in `r`. */
function isDone(r: WireResponse, sent: WireRequest): boolean {
  const json = readJson(r.body);
  if (sent.method === 'PATCH') return isChanged(json, sent);
  // Read and create have readers of their own.
  return sent.method !== 'DELETE' || Object.keys(json as object).length === 0;
}

/** The answer of a reader: `errorOf` first, then what `read` makes of the JSON; null is `unreadable`. */
export function readAnswer<T>(r: WireResponse, read: (json: unknown) => T | null): WireAnswer<T> {
  const error = errorOf(r);
  if (error !== null) return { ok: false, error };
  const value = read(readJson(r.body));
  return value === null ? failed('unclear', 'unreadable') : { ok: true, value };
}
