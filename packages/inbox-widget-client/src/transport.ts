// The three calls, each answered as one value that says what happened. Nothing is thrown, and
// nothing here holds or logs the token or the visitor's words beyond the call itself.
//
// Ported from the owner's repository Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/widget-embed/src/browser/main.ts (`call` in
// `boot`).

import { isToken } from './input.ts';
import type { ClockPort, FetchPort, WidgetRequestInit, WidgetResponse } from './ports.ts';
import {
  type ListResponse,
  LOCAL_ID,
  MESSAGES_PATH,
  type PostResponse,
  SESSION_PATH,
  type SessionRequest,
  type SessionResponse,
  VISIBLE_AUTHORS,
  type WidgetAuthor,
  type WidgetListItem,
} from './wire.ts';

export type Outcome<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'limited'; retryAfterMs: number }
  | { kind: 'refused' }
  | { kind: 'server'; status: number }
  | { kind: 'unreachable' }
  | { kind: 'aborted' };

export interface Transport {
  session(body: SessionRequest, signal?: AbortSignal): Promise<Outcome<SessionResponse>>;
  post(token: string, text: string, signal?: AbortSignal): Promise<Outcome<PostResponse>>;
  list(token: string, cursor: string, signal?: AbortSignal): Promise<Outcome<ListResponse>>;
}

export interface TransportOptions {
  origin: string;
  fetch: FetchPort;
  clock: ClockPort;
}

/** How long a call may take, the body included. */
const TIMEOUT_MS = 15_000;

interface Request {
  method: 'GET' | 'POST';
  path: string;
  token?: string;
  body?: unknown;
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
    if (status !== 200) return { kind: 'server', status };
    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      // Not JSON is the server's fault; anything else is a connection lost under way.
      return error instanceof SyntaxError ? { kind: 'server', status } : { kind: 'unreachable' };
    }
    const value = read(body);
    return value === null ? { kind: 'server', status } : { kind: 'ok', value };
  }

  async function call<T>(
    request: Request,
    read: (body: unknown) => T | null,
    signal: AbortSignal | undefined,
  ): Promise<Outcome<T>> {
    if (signal?.aborted) return { kind: 'aborted' };
    const controller = new AbortController();
    // Settles when the call is given up, so that a fetch or body that ignores the abort cannot
    // keep the caller waiting.
    let giveUp: (outcome: Outcome<T>) => void = () => {};
    const givenUp = new Promise<Outcome<T>>((resolve) => {
      giveUp = resolve;
    });
    const stop = (kind: 'aborted' | 'unreachable') => {
      giveUp({ kind });
      controller.abort();
    };
    const onAbort = () => stop('aborted');
    signal?.addEventListener('abort', onAbort);
    let timer: unknown;

    const send = async (): Promise<Outcome<T>> => {
      const headers: Record<string, string> = {};
      const init: WidgetRequestInit = {
        method: request.method,
        headers,
        credentials: 'omit',
        mode: 'cors',
        // A redirect would carry the token elsewhere.
        redirect: 'error',
        cache: 'no-store',
        signal: controller.signal,
      };
      if (request.token !== undefined) headers.authorization = `Bearer ${request.token}`;
      if (request.body !== undefined) {
        headers['content-type'] = 'application/json';
        init.body = JSON.stringify(request.body);
      }
      return answer(await options.fetch(`${origin}${request.path}`, init), read);
    };

    try {
      timer = clock.setTimeout(() => stop('unreachable'), TIMEOUT_MS);
      return await Promise.race([givenUp, send()]);
    } catch {
      return { kind: 'unreachable' };
    } finally {
      clock.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  return {
    session: (body, signal) =>
      call({ method: 'POST', path: SESSION_PATH, body }, sessionOf, signal),
    post: (token, text, signal) =>
      call({ method: 'POST', path: MESSAGES_PATH, token, body: { text } }, postOf, signal),
    list: (token, cursor, signal) => {
      // No cursor yet: the list starts from the beginning without the parameter.
      const query = cursor === '' ? '' : `?${new URLSearchParams({ after: cursor })}`;
      return call({ method: 'GET', path: `${MESSAGES_PATH}${query}`, token }, listOf, signal);
    },
  };
}
