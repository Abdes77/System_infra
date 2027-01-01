// The calls of the API, each answered as one value that says what happened. Nothing is thrown, and
// nothing here holds or logs the token or the visitor's words beyond the call itself.
//
// Ported from the owner's repository Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/widget-embed/src/browser/main.ts (`call` in
// `boot`).

import { WidgetClientError, type WidgetErrorCode } from './errors.ts';
import { isSafeAddress, isToken } from './input.ts';
import { CALL_TIMEOUT } from './pace.ts';
import type { ClockPort, FetchPort, WidgetRequestInit, WidgetResponse } from './ports.ts';
import {
  type ListResponse,
  LOCAL_ID,
  MESSAGES_PATH,
  type PostResponse,
  SESSION_PATH,
  type SessionRequest,
  type SessionResponse,
  type UploadRequest,
  type UploadResponse,
  VISIBLE_AUTHORS,
  type WidgetAuthor,
  type WidgetListItem,
} from './wire.ts';

export type Outcome<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'limited'; retryAfterMs: number }
  | { kind: 'refused' }
  /** The company's chat takes nobody for now; the only refusal a page on another site can read. */
  | { kind: 'closed' }
  | { kind: 'server'; status: number }
  | { kind: 'unreachable' }
  | { kind: 'aborted' };

export interface Transport {
  session(body: SessionRequest, signal?: AbortSignal): Promise<Outcome<SessionResponse>>;
  /** A text, a file that was put to its address, or both. */
  post(
    token: string,
    text: string,
    signal?: AbortSignal,
    fileId?: string,
  ): Promise<Outcome<PostResponse>>;
  /** Announces a file. */
  start(token: string, file: UploadRequest, signal?: AbortSignal): Promise<Outcome<UploadResponse>>;
  list(token: string, cursor: string, signal?: AbortSignal): Promise<Outcome<ListResponse>>;
}

export interface TransportOptions {
  origin: string;
  fetch: FetchPort;
  clock: ClockPort;
}

/** `retry-after` in whole seconds, 1 to 3,600; 60 when missing or unreadable. */
function retryAfterMs(header: string | null): number {
  const text = header?.trim() ?? '';
  const seconds = /^\d+$/.test(text) ? Math.min(Math.max(Number(text), 1), 3600) : 60;
  return seconds * 1000;
}

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/** An ISO instant. The shape too: beyond it, what `Date.parse` takes differs per browser. */
const instant = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(value) &&
  !Number.isNaN(Date.parse(value));

/** An id only the server gives; one like the client's own would take the place of an unsent message. */
const serverId = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && !value.startsWith(LOCAL_ID);

function sessionOf(body: unknown): SessionResponse | null {
  const b = record(body);
  if (!b) return null;
  const { token, greeting, expiresAt, resumed } = b;
  if (!isToken(token) || typeof greeting !== 'string') return null;
  if (!instant(expiresAt) || typeof resumed !== 'boolean') return null;
  return { token, greeting, expiresAt, resumed };
}

function postOf(body: unknown): PostResponse | null {
  const messageId = record(body)?.messageId;
  return serverId(messageId) ? { messageId } : null;
}

/** Headers of a `PUT` to what may be another server: never a proof of who asks. */
const harmless = (headers: Record<string, unknown>): headers is Record<string, string> =>
  Object.entries(headers).every(
    ([name, value]) => typeof value === 'string' && !/^authorization$/i.test(name),
  );

function uploadOf(body: unknown, origin: string): UploadResponse | null {
  const b = record(body);
  const upload = record(b?.upload);
  const headers = record(upload?.headers);
  if (!b || !upload || !headers || !harmless(headers)) return null;
  const { fileId, expiresAt } = b;
  if (!serverId(fileId) || !instant(expiresAt) || upload.method !== 'PUT') return null;
  if (typeof upload.url !== 'string') return null;
  try {
    // The local store signs a path of the API's own origin.
    const url = new URL(upload.url, origin);
    return isSafeAddress(url) ? { fileId, url: url.href, headers, expiresAt } : null;
  } catch {
    return null;
  }
}

function itemOf(value: unknown): WidgetListItem | null {
  const item = record(value);
  if (!item) return null;
  const { id, author, body, at } = item;
  if (!serverId(id) || typeof body !== 'string' || !instant(at)) return null;
  if (!VISIBLE_AUTHORS.includes(author as WidgetAuthor)) return null;
  return { id, author: author as WidgetAuthor, body, at };
}

function listOf(body: unknown): ListResponse | null {
  const b = record(body);
  if (!b || !Array.isArray(b.items) || typeof b.cursor !== 'string') return null;
  const items = b.items.map(itemOf).filter((item) => item !== null);
  return { items, cursor: b.cursor };
}

/** What becomes an error: a call that failed, or a code of its own. */
export type Failure =
  | Exclude<Outcome<unknown>, { kind: 'ok' }>
  | { kind: Exclude<WidgetErrorCode, 'limited' | 'server'> };

/** The error of a failure, with the id of the message it is about. */
export function errorOf(failure: Failure, localId?: string): WidgetClientError {
  const { kind } = failure;
  return new WidgetClientError(kind === 'aborted' ? 'stopped' : kind, {
    ...(kind === 'limited' && { retryAfterMs: failure.retryAfterMs }),
    ...(kind === 'invalid_input' && { field: 'file' }),
    ...(localId && { localId }),
  });
}

/**
 * Does `work` within `ms`; a failure and the end of the time are both `unreachable`. It settles when
 * the work is given up, so that a fetch or body that ignores the abort cannot keep the caller waiting.
 */
export async function within<T>(
  clock: ClockPort,
  ms: number,
  signal: AbortSignal | undefined,
  work: (signal: AbortSignal) => Promise<Outcome<T>>,
): Promise<Outcome<T>> {
  if (signal?.aborted) return { kind: 'aborted' };
  const controller = new AbortController();
  let stop: (kind: 'aborted' | 'unreachable') => void = () => {};
  const givenUp = new Promise<Outcome<T>>((resolve) => {
    stop = (kind) => {
      resolve({ kind });
      controller.abort();
    };
  });
  const onAbort = () => stop('aborted');
  signal?.addEventListener('abort', onAbort);
  let timer: unknown;
  try {
    timer = clock.setTimeout(() => stop('unreachable'), ms);
    return await Promise.race([givenUp, work(controller.signal)]);
  } catch {
    return { kind: 'unreachable' };
  } finally {
    clock.clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export function createTransport(options: TransportOptions): Transport {
  const { origin, clock } = options;

  async function answer<T>(
    response: WidgetResponse,
    read: (body: unknown) => T | null,
  ): Promise<Outcome<T>> {
    const { status } = response;
    if (status === 429) {
      return { kind: 'limited', retryAfterMs: retryAfterMs(response.headers.get('retry-after')) };
    }
    if (status === 401) return { kind: 'refused' };
    const broken: Outcome<T> = { kind: 'server', status };
    if (status !== 200 && status !== 403) return broken;
    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      // Not JSON is the server's fault; anything else is a connection lost under way.
      return error instanceof SyntaxError ? broken : { kind: 'unreachable' };
    }
    // By its body: a 403 of anything between the page and the API says nothing of the chat.
    if (status === 403) {
      return record(record(body)?.json)?.code === 'FORBIDDEN' ? { kind: 'closed' } : broken;
    }
    const value = read(body);
    return value === null ? broken : { kind: 'ok', value };
  }

  /** A call with a body is a `POST`, one without it a `GET`. */
  const call = <T>(
    path: string,
    read: (body: unknown) => T | null,
    signal: AbortSignal | undefined,
    token?: string,
    body?: object,
  ): Promise<Outcome<T>> =>
    within(clock, CALL_TIMEOUT, signal, async (stop) => {
      const init: WidgetRequestInit = {
        method: body ? 'POST' : 'GET',
        headers: {
          ...(token && { authorization: `Bearer ${token}` }),
          ...(body && { 'content-type': 'application/json' }),
        },
        ...(body && { body: JSON.stringify(body) }),
        credentials: 'omit',
        mode: 'cors',
        // A redirect would carry the token elsewhere.
        redirect: 'error',
        cache: 'no-store',
        signal: stop,
      };
      // Waited for here: a page's own `then` that throws would leave an error nobody catches.
      return await answer(await options.fetch(origin + path, init), read);
    });

  return {
    session: (body, signal) => call(SESSION_PATH, sessionOf, signal, undefined, body),
    post: (token, text, signal, fileId) =>
      call(MESSAGES_PATH, postOf, signal, token, {
        ...(text && { text }),
        ...(fileId && { fileId }),
      }),
    start: (token, uploadStart, signal) =>
      call(MESSAGES_PATH, (body) => uploadOf(body, origin), signal, token, { uploadStart }),
    // No cursor yet: the list starts from the beginning without the parameter.
    list: (token, cursor, signal) =>
      call(
        MESSAGES_PATH + (cursor && `?${new URLSearchParams({ after: cursor })}`),
        listOf,
        signal,
        token,
      ),
  };
}
