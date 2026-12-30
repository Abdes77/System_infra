// What an answer of Meta that is no success means to us: a class that says what the caller does next, and
// a code of ours. The table and its reasons are docs/research/posting-meta.md, "Error codes". Nothing of
// Meta's words goes into an error: only `error.code`, `error.error_subcode`, `is_transient`,
// `debug_info.retriable` and the two headers that name a wait are read. The form of the table is that of
// packages/ads-wire-meta/src/errors.ts, whose classes are other ones.
import type { WireAnswer, WireError, WireErrorClass, WireRequest, WireResponse } from '@erp/posts';
import { readJson } from './json.ts';
import { at, objectIdOf } from './read.ts';

export const failed = (
  kind: WireErrorClass,
  code: string,
  retryAfterMs: number | null = null,
): { ok: false; error: WireError } => ({
  ok: false,
  error: { class: kind, code, retryAfterMs },
});

const error = (kind: WireErrorClass, code: string, wait: number | null = null): WireError =>
  failed(kind, code, wait).error;

interface Row {
  class: WireErrorClass;
  code: string;
  /** The row's own wait, when no header names one. */
  wait?: number;
  /** What a removal is answered with instead. */
  onDelete?: { class: WireErrorClass; code: string };
}

const row = (kind: WireErrorClass, code: string, more: Partial<Row> = {}): Row => ({
  class: kind,
  code,
  ...more,
});

const BY_HAND = { class: 'refused', code: 'by_hand' } as const;
// `not_found` after a removal is booked as removed, and none of 803, 100/33 and -2/2207020 proves that.
const STANDS = { class: 'refused', code: 'gone_or_no_right' } as const;

const MISSING = row('not_found', 'gone_or_no_right', { onDelete: STANDS });
const RATE = row('later', 'rate');
const SIGNED_OUT = row('sign_in', 'signed_out');
const NO_RIGHT = row('refused', 'no_right', { onDelete: BY_HAND });
const NOT_SUPPORTED = row('refused', 'not_supported', { onDelete: BY_HAND });
const ROLE_MISSING = row('refused', 'role_missing', { onDelete: BY_HAND });
const MEDIA = row('refused', 'media');
const TEXT = row('refused', 'text');
const INVALID = row('refused', 'invalid');
const NO_FIGURES = row('refused', 'no_figures');
const UNKNOWN = row('unclear', 'unknown');

const each = (codes: readonly number[], of: Row): [string, Row][] =>
  codes.map((code) => [String(code), of]);

/** By `code/subcode`, then by `code`. What is in neither, and every code below 0 else, is `unclear`. */
const TABLE: ReadonlyMap<string, Row> = new Map<string, Row>([
  ...each([4, 17, 32, 613, 80001, 80002], RATE),
  ['4/2207051', row('refused', 'blocked')],
  ['9/2207042', row('later', 'quota')],
  ['9007/2207027', row('later', 'not_ready', { wait: 60_000 })],
  ...each([102, 190, 459, 463, 464, 467, 483], SIGNED_OUT),
  // The person lost the role on this one Page; the sign-in can still hold for others.
  ['102/492', ROLE_MISSING],
  ['190/492', ROLE_MISSING],
  ['190/2069032', row('refused', 'wrong_token')],
  ['104', row('refused', 'wrong_proof')],
  ...each([3, 10], NO_RIGHT),
  ...each(
    Array.from({ length: 100 }, (_, i) => 200 + i),
    NO_RIGHT,
  ),
  ['1/2853006', NO_RIGHT],
  ['200/2069030', NOT_SUPPORTED],
  ['200/2069031', NOT_SUPPORTED],
  ['200/2069033', NOT_SUPPORTED],
  ['25/2207050', row('refused', 'account_restricted')],
  ['368', row('refused', 'blocked')],
  ['506', row('refused', 'duplicate')],
  ['1609005', row('refused', 'link')],
  ...each([324, 352, 382, 389, 6000, 9004, 36000, 36001, 36003], MEDIA),
  ...each([1363040, 1363127, 1363128, 1363129], MEDIA),
  ['36004', TEXT],
  ['100/2207040', TEXT],
  ['-1/2207073', NOT_SUPPORTED],
  // One name for both: 803 is Meta's answer to somebody who lost the access, too.
  ['803', MISSING],
  ['100/33', MISSING],
  ['-2/2207020', row('not_found', 'draft_gone', { onDelete: STANDS })],
  ...each([100, 2500, 3001], INVALID),
  ...each([2874008, 2932001, 2932004, 2932010], NO_FIGURES),
]);

const MOST_WAIT = 24 * 60 * 60 * 1000;

/** A number of 0 or more in a header or in its JSON, sent as a number or in digits. */
function amountOf(x: unknown): number | null {
  const isText = typeof x === 'string' && /^\d+(?:\.\d+)?$/.test(x.trim());
  // `readJson` makes a bigint of a long whole number, and leaves one of more than 40 digits a number.
  const n = isText || typeof x === 'bigint' ? Number(x) : x;
  return typeof n === 'number' && n >= 0 ? n : null;
}

/** The longest `estimated_time_to_regain_access` (minutes) anywhere in the header; 0 says nothing. */
function usageMinutes(header: unknown): number {
  if (typeof header !== 'string') return 0;
  const left: unknown[] = [readJson(new TextEncoder().encode(header))];
  let longest = 0;
  while (left.length > 0) {
    const value = left.pop();
    if (typeof value !== 'object' || value === null) continue;
    for (const [name, inner] of Object.entries(value)) {
      if (name !== 'estimated_time_to_regain_access') left.push(inner);
      else longest = Math.max(longest, amountOf(inner) ?? 0);
    }
  }
  return longest;
}

/** The wait Meta names, in milliseconds, at most a day; else the row's own. */
function waitOf(r: WireResponse, own: number | null): number | null {
  const seconds = amountOf(at(r.headers, 'retry-after'));
  const minutes = usageMinutes(at(r.headers, 'x-business-use-case-usage'));
  const named = seconds !== null ? seconds * 1000 : minutes > 0 ? minutes * 60_000 : own;
  return named === null ? null : Math.min(Math.ceil(named), MOST_WAIT);
}

/** `/<id>` and the like: what stands behind the version, without the query. */
const pathOf = (url: string): string =>
  (url.split('?')[0] ?? '').replace(/^https:\/\/[^/]+\/v\d+\.\d+(?=\/)/, '');

const CHANGES = ['message', 'description', 'is_hidden', 'hide'];

/** A request without a reader of its own: only `success` proves that it was carried out. */
function needsSuccess(sent: WireRequest): boolean {
  if (sent.method === 'DELETE') return true;
  if (sent.method !== 'POST') return false;
  const path = pathOf(sent.url);
  if (path.endsWith('/subscribed_apps')) return true;
  if (objectIdOf(path.slice(1)) === null) return false;
  const query = (sent.url.split('?')[1] ?? '').split('&').map((part) => part.split('=')[0]);
  const { body } = sent;
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
  const json = bytes === undefined ? undefined : readJson(bytes);
  return CHANGES.some((name) => query.includes(name) || at(json, name) !== undefined);
}

/** A 2xx: a success unless it says otherwise, or does not say what it has to. */
function accepted(r: WireResponse, json: unknown, sent: WireRequest | undefined): WireError | null {
  const success = at(json, 'success');
  const proven = success === true || success === 'true';
  const isError = typeof json === 'object' && json !== null && Object.hasOwn(json, 'error');
  if (json !== undefined && !isError && (proven || sent === undefined || !needsSuccess(sent))) {
    return null;
  }
  return error('unclear', 'unknown', waitOf(r, null));
}

/** A 4xx other than 408 and 429, by `error.code`; the upload host has `debug_info` instead. */
function rejected(r: WireResponse, json: unknown, sent: WireRequest | undefined): WireError {
  const said = at(json, 'error');
  if (said === undefined && at(json, 'debug_info', 'retriable') === false) {
    return error('refused', 'upload', waitOf(r, null));
  }
  const code = at(said, 'code');
  const subcode = at(said, 'error_subcode') ?? null;
  // A subcode that cannot be read may be the one that changes the class.
  if (!Number.isSafeInteger(code) || !(subcode === null || Number.isSafeInteger(subcode))) {
    return error('unclear', 'unknown', waitOf(r, null));
  }
  const found = TABLE.get(`${code}/${subcode}`) ?? TABLE.get(String(code)) ?? UNKNOWN;
  const meant = sent?.method === 'DELETE' ? (found.onDelete ?? found) : found;
  const transient = at(said, 'is_transient');
  // One failure that passes would sign a customer out of every channel, so `sign_in` is not believed either.
  const mayPass = (transient === true || transient === 'true') && meant.class !== 'later';
  const { class: kind, code: ours } = mayPass ? UNKNOWN : meant;
  return error(kind, ours, waitOf(r, found.wait ?? null));
}

/** What `errorOf` says of an answer whose body `json` is. */
function judged(r: WireResponse, json: unknown, sent: WireRequest | undefined): WireError | null {
  const { status } = r;
  // A 429 whose body cannot be read says nothing about what was done, as any other 4xx.
  if (status === 429) {
    return json === undefined
      ? error('unclear', 'unknown', waitOf(r, null))
      : error('later', 'rate', waitOf(r, null));
  }
  if (status >= 200 && status < 300) return accepted(r, json, sent);
  if (status >= 400 && status < 500 && status !== 408) return rejected(r, json, sent);
  return error('unclear', 'unknown', waitOf(r, null));
}

/**
 * null: the answer is a success. Never throws. `sent`: the request it answers, handed in where there is
 * no reader (`edit`, `remove`, `hide`, `fields.write`).
 *
 * A class speaks of the one request that was answered, never of an earlier one: in answer to a look or to
 * a second publishing neither `not_found` nor `refused` says that the first one did nothing.
 */
export function errorOf(r: WireResponse, sent?: WireRequest): WireError | null {
  try {
    return judged(r, readJson(r.body), sent);
  } catch {
    return error('unclear', 'unknown');
  }
}

/**
 * `not_found` lets the caller drop what it has and begin anew. In answer to a request that cannot say so it
 * is `refused` with its own code (nothing of ours was named, so it is a missing right), or `unclear`
 * (something of ours may still stand there). Everything else stays as it is.
 */
export function notFoundAs<T>(kind: 'refused' | 'unclear', read: WireAnswer<T>): WireAnswer<T> {
  if (read.ok || read.error.class !== 'not_found') return read;
  const { code, retryAfterMs } = read.error;
  return failed(kind, kind === 'refused' ? code : 'unknown', retryAfterMs);
}

/**
 * An error in answer to a question before the publishing (a state, the day's limit). It refuses the question
 * and not the post: once a sending has begun (`sentAt`), an earlier one may be public, and a target that ends
 * as `refused` would be sent anew beside it. Before that nothing can stand there, and it stays `refused`.
 * `not_found` can be a missing right, so it never drops what was made.
 */
export function questionAs<T>(sentAt: string | null, read: WireAnswer<T>): WireAnswer<T> {
  const known = notFoundAs('unclear', read);
  if (known.ok || known.error.class !== 'refused' || sentAt === null) return known;
  return failed('unclear', 'unknown', known.error.retryAfterMs);
}

/**
 * An answer with a reader: what `errorOf` says first, then `read`; its null, or what it throws, is
 * `unclear`. So is a `success` that says no, whatever id stands beside it. The body is parsed once.
 */
export function readAnswer<T>(r: WireResponse, read: (json: unknown) => T | null): WireAnswer<T> {
  try {
    const json = readJson(r.body);
    const found = judged(r, json, undefined);
    if (found !== null) return { ok: false, error: found };
    const success = at(json, 'success');
    if (success === false || success === 'false') {
      return failed('unclear', 'unknown', waitOf(r, null));
    }
    const value = read(json);
    return value === null ? failed('unclear', 'unknown') : { ok: true, value };
  } catch {
    return failed('unclear', 'unknown');
  }
}
