// What both halves of the pretended wire read and write an answer with.
import { instantOf, msOf } from '../time.ts';
import type { WireAnswer, WireError, WireErrorClass, WireRequest, WireResponse } from '../wire.ts';

export const value = <T>(x: T): WireAnswer<T> => ({ ok: true, value: x });
export const wrong = (kind: WireErrorClass, code: string, retryAfterMs: number | null = null) => ({
  class: kind,
  code,
  retryAfterMs,
});
export const UNCLEAR: { ok: false; error: WireError } = {
  ok: false,
  error: wrong('unclear', 'unreadable'),
};

/** The body as JSON, or null when it is none. */
export function read(r: WireResponse): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(r.body));
  } catch {
    return null;
  }
}
export const at = (x: unknown, key: string): unknown =>
  typeof x === 'object' && x !== null && Object.hasOwn(x, key)
    ? (x as Record<string, unknown>)[key]
    : undefined;
export const word = (x: unknown): string | null => (typeof x === 'string' && x !== '' ? x : null);

const CLASSES: Readonly<Record<number, WireErrorClass>> = {
  400: 'refused',
  401: 'sign_in',
  403: 'refused',
  404: 'not_found',
  429: 'later',
};
/** A 4xx counts only with a code of the network in its body: a page of something between us says nothing. */
export function errorOf(r: WireResponse): WireError | null {
  if (r.status >= 200 && r.status < 300) return null;
  const code = word(at(read(r), 'refused'));
  const kind = Object.hasOwn(CLASSES, r.status) ? CLASSES[r.status] : undefined;
  if (kind === undefined || code === null || !/^[a-z][a-z0-9_]{0,39}$/.test(code)) {
    return UNCLEAR.error;
  }
  const wait = /^[0-9]{1,6}$/.exec(r.headers['retry-after'] ?? '');
  return wrong(kind, code, kind === 'later' && wait ? Number(wait[0]) * 1_000 : null);
}
/** The body of an answer with exactly this status, or the error. */
export function bodyOf(r: WireResponse, status: number): WireAnswer<unknown> {
  const error = errorOf(r);
  if (error) return { ok: false, error };
  const body = r.status === status ? read(r) : null;
  return body === null ? UNCLEAR : value(body);
}

export const inTime = (x: unknown): string | null => {
  try {
    return instantOf(msOf(x as string));
  } catch {
    return null;
  }
};

export function get(
  host: string,
  path: string,
  account: string | null,
  more: Readonly<Record<string, string>> = {},
): WireRequest {
  const query = new URLSearchParams({ ...(account === null ? {} : { account }), ...more });
  return {
    method: 'GET',
    url: `https://${host}/${path}${query.size === 0 ? '' : `?${query}`}`,
    headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
    secrets: ['oauthAccessToken'],
  };
}
export function send(host: string, path: string, account: string, body?: unknown): WireRequest {
  const r: WireRequest = { ...get(host, path, account), method: 'POST' };
  if (body === undefined) return r;
  return {
    ...r,
    headers: { ...r.headers, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    // A long text can weigh more than the 262 144 bytes a request may have unasked.
    maxRequestBytes: 6_291_456,
  };
}
