// What an answer of LinkedIn that is no success means: a class of `wire.ts` and a code of ours
// (docs/research/posting-linkedin.md, "Errors"). The class decides whether a post is sent again, so
// `later`, `sign_in` and `not_found`, which say that nothing was done, and `refused` stand only where a
// page bears them out; everything else is `unclear`. Nothing of LinkedIn's words leaves this file.
import type { WireAnswer, WireError, WireErrorClass, WireRequest, WireResponse } from '@erp/posts';
import { HOST } from './constants.ts';
import { readJson } from './json.ts';
import { at } from './read.ts';

/** Every code of the package: a closed list, and a new one is added here. */
export const CODES = [
  'signed_out',
  'no_right',
  'upload_gone',
  'gone',
  'gone_or_no_right',
  'maybe_there',
  'conflict',
  'text',
  'media',
  'invalid',
  'version',
  'rate',
  'unclear',
  'strange_answer',
  'strange_address',
  'not_published',
  // Of an account that is told and cannot be used (`FoundAccount.blocked`), never of an answer.
  'role_missing',
  'not_available',
] as const;
export type ErrorCode = (typeof CODES)[number];

/** What the answered request was for: the same status means different things to different requests. */
export type About =
  | 'post'
  | 'edit'
  | 'remove'
  | 'start'
  | 'picture_upload'
  | 'part_upload'
  | 'part_finish'
  | 'file_state'
  | 'look'
  | 'account_one'
  | 'comments'
  | 'comment_one'
  | 'answer'
  | 'read';

/** An address of the API: its path and, behind the `?`, its query. */
export const ADDRESS = new RegExp(
  `^https://${HOST.replaceAll('.', '\\.')}/([^?#]*)(?:\\?([^#]*))?$`,
);

/** The value of one member of a query, as it is written; null when it stands there not exactly once. */
function memberOf(query: string, name: string): string | null {
  const values = query.split('&').filter((member) => member.startsWith(`${name}=`));
  return values.length === 1 ? (values[0] as string).slice(name.length + 1) : null;
}

/** The kind of a request of ours. What is not known by its marks counts as a `post`, the most careful. */
export function aboutOf(sent: WireRequest): About {
  const { method, url, headers, uploadOf, account } = sent;
  if (uploadOf !== undefined) {
    if (uploadOf.startsWith('image.')) return 'picture_upload';
    return uploadOf.startsWith('part.') ? 'part_upload' : 'post';
  }
  const parts = ADDRESS.exec(url);
  if (parts === null) return 'post';
  const [version, resource, name, below, id, ...more] = (parts[1] as string).split('/');
  const query = parts[2] ?? '';
  const get = method === 'GET';
  const other = get ? 'read' : 'post';
  if (version !== 'rest' || more.length > 0 || name === '' || id === '') return other;

  if (resource === 'posts' && below === undefined) {
    if (name === undefined) return get && memberOf(query, 'q') === 'author' ? 'look' : other;
    if (get) return 'look';
    if (method === 'DELETE') return 'remove';
    const changes = headers['x-restli-method'] === 'PARTIAL_UPDATE';
    return method === 'POST' && changes ? 'edit' : other;
  }
  if ((resource === 'images' || resource === 'videos') && below === undefined) {
    if (name !== undefined) return get && resource === 'videos' ? 'file_state' : other;
    if (get) return resource === 'images' && memberOf(query, 'ids') !== null ? 'file_state' : other;
    const action = method === 'POST' ? memberOf(query, 'action') : null;
    if (action === 'initializeUpload') return 'start';
    return action === 'finalizeUpload' && resource === 'videos' ? 'part_finish' : other;
  }
  if (resource === 'socialActions' && name !== undefined && below === 'comments') {
    if (id !== undefined) return get ? 'comment_one' : other;
    if (get) return 'comments';
    return method === 'POST' ? 'answer' : other;
  }
  if (resource === 'organizationsLookup' && name === undefined && get) {
    const own = account !== undefined && memberOf(query, 'ids') === `List(${account})`;
    return own ? 'account_one' : 'read';
  }
  return other;
}

/**
 * Whether `x` can be the message of an error: a text. One of digits alone is none, for `readJson` gives a bare
 * number that is too long as a text too.
 */
export const isMessage = (x: unknown): x is string => typeof x === 'string' && !/^-?\d+$/.test(x);

/** LinkedIn's error in the body of an answer; null when it is none, whatever else it is. */
function errorBody(r: WireResponse): { code: unknown; message: string } | null {
  const json = readJson(r.body);
  const message = at(json, 'message');
  if (at(json, 'status') !== r.status || !isMessage(message)) return null;
  return { code: at(json, 'code'), message };
}

/** Whether the body is LinkedIn's error of this very status. Without one a 4xx says nothing. */
export const isReadable = (r: WireResponse): boolean => errorBody(r) !== null;

export const failed = (
  kind: WireErrorClass,
  code: ErrorCode,
  retryAfterMs: number | null = null,
): { ok: false; error: WireError } => ({
  ok: false,
  error: { class: kind, code, retryAfterMs },
});

const UNCLEAR = () => failed('unclear', 'unclear').error;
const refused = (code: ErrorCode) => failed('refused', code).error;
const gone = (code: ErrorCode) => failed('not_found', code).error;

/** The names of LinkedIn's that say more than their status 400; every other one is `invalid`. */
const TEXT_NAMES = ['FIELD_LENGTH_TOO_LONG', 'INVALID_VALUE_BLANK_FIELD'];
const MEDIA_NAMES = [
  'MEDIA_ASSET_PROCESSING_FAILED',
  'MEDIA_ASSET_WAITING_UPLOAD',
  'UPDATING_ASSET_FAILED',
];
const EXPIRED = 'EXPIRED_UPLOAD_URL';
/** The images page tells a missing picture by 400. */
const MISSING = 'NOT_FOUND';
const NAMES = [...TEXT_NAMES, ...MEDIA_NAMES, EXPIRED, MISSING];

/**
 * The names an error carries: its `code` when that is one of them, else those that stand in its
 * `message` as whole words, for the pages do not show where a name stands.
 */
function namesOf({ code, message }: { code: unknown; message: string }): string[] {
  const named = NAMES.filter((name) => name === code);
  if (named.length > 0) return named;
  return NAMES.filter((name) =>
    new RegExp(`(?<![\\p{L}\\p{N}_])${name}(?![\\p{L}\\p{N}_])`, 'u').test(message),
  );
}

function badRequest(names: string[], about: About): WireError {
  if (names.some((name) => TEXT_NAMES.includes(name))) return refused('text');
  if (names.some((name) => MEDIA_NAMES.includes(name))) return refused('media');
  const upload = about === 'part_upload' || about === 'part_finish';
  if (upload && names.includes(EXPIRED)) return gone('upload_gone');
  if (about === 'file_state' && names.includes(MISSING)) return gone('upload_gone');
  return refused('invalid');
}

function unauthorized(message: string, about: About): WireError {
  // No token is sent with a part: its address is no longer there.
  if (about === 'part_upload') return gone('upload_gone');
  // Older pages: the sign-in lives and the right is missing.
  if (about === 'look' && message.includes('have author access')) return refused('no_right');
  if (about === 'post' && message.includes('unauthorized to create')) return refused('no_right');
  return failed('sign_in', 'signed_out').error;
}

function notFound(about: About): WireError {
  switch (about) {
    case 'post':
    case 'answer':
    case 'account_one':
      return failed('unclear', 'maybe_there').error;
    case 'edit':
    case 'remove':
      return refused('gone_or_no_right');
    case 'start':
      return refused('no_right');
    case 'part_finish':
    case 'file_state':
      return gone('upload_gone');
    case 'look':
    case 'comment_one':
    case 'read':
      return gone('gone');
    case 'picture_upload':
    case 'part_upload':
    case 'comments':
      return UNCLEAR();
  }
}

/** The wait of a 429 in milliseconds: whole seconds up to a day, else none is known. */
function waitOf(header: string | undefined): number | null {
  if (header === undefined || !/^\d+$/.test(header)) return null;
  const seconds = Number(header);
  return seconds <= 86_400 ? seconds * 1_000 : null;
}

/**
 * null: the answer is a success. `about` null: the request is not known, and it counts as a `post`.
 * Never throws.
 */
export function classify(r: WireResponse, about: About | null): WireError | null {
  const { status } = r;
  const kind = about ?? 'post';
  if (status >= 200 && status < 300) {
    // Their pages promise 204 and nothing else.
    return (kind === 'edit' || kind === 'remove') && status !== 204 ? UNCLEAR() : null;
  }
  // A 5xx, a 1xx and a 3xx whatever their body says.
  if (!(status >= 400 && status < 500) || status === 408) return UNCLEAR();
  const body = errorBody(r);
  // It may be of something between us and LinkedIn.
  if (body === null) return UNCLEAR();

  const upload = kind === 'picture_upload' || kind === 'part_upload';
  const making = kind === 'post' || kind === 'answer';
  switch (status) {
    case 400:
      return badRequest(namesOf(body), kind);
    case 401:
      return unauthorized(body.message, kind);
    case 403:
      return upload ? UNCLEAR() : refused('no_right');
    case 404:
      return notFound(kind);
    case 405:
    case 411:
      return refused('invalid');
    case 409:
      return failed('unclear', 'conflict').error;
    case 413:
    case 415:
      return upload ? refused('media') : UNCLEAR();
    case 422:
      // A duplicate is answered so, and the first one may be the sending whose answer was lost.
      if (making) return failed('unclear', 'maybe_there').error;
      return refused(upload ? 'media' : 'invalid');
    case 426:
      return refused('version');
    case 429:
      return failed('later', 'rate', waitOf(r.headers['retry-after'])).error;
    default:
      // 412 and 414 among them: no page of what we call names them.
      return UNCLEAR();
  }
}

/**
 * `errorOf` of the wire. A class speaks of the one request that was answered, never of an earlier one:
 * in answer to a look neither `not_found` nor `refused` says that the sending did nothing.
 */
export const errorOf = (r: WireResponse, sent?: WireRequest): WireError | null =>
  classify(r, sent ? aboutOf(sent) : null);

/**
 * How a reader begins and ends: the error of the answer, else what `read` makes of its JSON. `statuses`
 * are those the page promises; another 2xx, and null from `read`, are `unclear`.
 */
export function readAnswer<T>(
  r: WireResponse,
  about: About,
  statuses: readonly number[],
  read: (json: unknown) => T | null,
): WireAnswer<T> {
  const error = classify(r, about);
  if (error !== null) return { ok: false, error };
  const value = statuses.includes(r.status) ? read(readJson(r.body)) : null;
  return value === null ? failed('unclear', 'unclear') : { ok: true, value };
}
