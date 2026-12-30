// What the samples share. They are short forms of the networks' real requests, made to see whether the types
// carry them; the wires themselves are packages of their own (tracks TPO10 to TPO12, TPO8, TPO15, TPO16).
// Three rules every reader keeps, and every wire has to: `errorOf` is asked first; only statuses and states
// that are named are believed; everything else is `unclear`.
import type {
  MediaPart,
  PostWire,
  Prepared,
  SendMedia,
  SendPlan,
  WireAnswer,
  WireError,
  WireErrorClass,
  WireRequest,
  WireResponse,
} from '../../src/wire.ts';

export type Sample = Pick<
  PostWire,
  | 'network'
  | 'hosts'
  | 'uploadHosts'
  | 'prepare'
  | 'readPrepare'
  | 'publish'
  | 'readPublish'
  | 'look'
  | 'readLook'
  | 'accountOf'
  | 'errorOf'
>;

export const failed = (
  kind: WireErrorClass,
  code: string,
  retryAfterMs: number | null = null,
): { ok: false; error: WireError } => ({ ok: false, error: { class: kind, code, retryAfterMs } });
export const unclear = failed('unclear', 'unreadable');
export const value = <T>(x: T): WireAnswer<T> => ({ ok: true, value: x });

/** The body as JSON, or null when it is none. Never throws. */
export function read(r: WireResponse): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(r.body));
  } catch {
    return null;
  }
}
/** What stands at a path of names and numbers, or undefined. */
export function at(x: unknown, ...path: (string | number)[]): unknown {
  let here = x;
  for (const key of path) {
    if (typeof here !== 'object' || here === null || !Object.hasOwn(here, key)) return undefined;
    here = (here as Record<string | number, unknown>)[key];
  }
  return here;
}
export const word = (x: unknown): string | null => (typeof x === 'string' && x !== '' ? x : null);

/**
 * By status, where the network names its refusals in a member of the body. A 4xx whose body cannot be read
 * says nothing, 401, 404 and 429 too: it may be of something between us and the network.
 */
export function plainError(
  r: WireResponse,
  refusal: (body: unknown) => string | null,
): WireError | null {
  const body = read(r);
  if (r.status >= 400 && r.status < 500 && body === null) return unclear.error;
  if (r.status === 401) return failed('sign_in', 'signed_out').error;
  if (r.status === 404) return failed('not_found', 'gone').error;
  if (r.status === 429) {
    const wait = /^[0-9]{1,6}$/.exec(r.headers['retry-after'] ?? '');
    return failed('later', 'rate', wait ? Number(wait[0]) * 1_000 : null).error;
  }
  if (r.status >= 200 && r.status < 300) return null;
  const code = r.status === 400 || r.status === 403 || r.status === 422 ? refusal(body) : null;
  return code === null ? unclear.error : failed('refused', code).error;
}

const TOKEN = { authorization: 'Bearer {{secret:oauthAccessToken}}' };
export const get = (url: string, account?: string): WireRequest => ({
  method: 'GET',
  url,
  headers: TOKEN,
  secrets: ['oauthAccessToken'],
  ...(account === undefined ? {} : { account }),
});
export const send = (url: string, body: unknown, account?: string): WireRequest => ({
  ...get(url, account),
  method: 'POST',
  headers: { ...TOKEN, 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
/** Bytes to an address the network handed out; `key` names it in `Prepared.addresses`. */
export function upload(
  done: Prepared,
  key: string,
  bodyOf: MediaPart,
  headers: Readonly<Record<string, string>> = {},
): WireRequest {
  const url = done.addresses[key];
  if (url === undefined) throw new TypeError(`no address for ${key}`);
  return {
    method: 'PUT',
    url,
    headers,
    bodyOf,
    secrets: [],
    maxRequestBytes: 6_291_456,
    uploadOf: key,
  };
}

/** `done` with more in it; what stood there stays. */
export const keep = (done: Prepared, more: Partial<Omit<Prepared, 'kind'>>): WireAnswer<Prepared> =>
  value({
    ...done,
    ...more,
    values: { ...done.values, ...more.values },
    addresses: { ...done.addresses, ...more.addresses },
  });

export function first(t: SendPlan): SendMedia {
  const [m] = t.media;
  if (!m) throw new TypeError('this post needs a file');
  return m;
}
export const inHours = (from: string, hours: number): string =>
  new Date(Date.parse(from) + hours * 3_600_000).toISOString();

/** The account in the path, by a pattern with one group, or else the one the request names beside it. */
export function accountIn(r: WireRequest, pattern: RegExp): string | null {
  const inPath = pattern.exec(new URL(r.url).pathname)?.[1] ?? null;
  if (inPath !== null && r.account !== undefined && r.account !== inPath) {
    throw new TypeError('the request names two accounts');
  }
  return inPath ?? r.account ?? null;
}
