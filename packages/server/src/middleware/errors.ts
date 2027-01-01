// Error answers of the client API in the shape of the oRPC protocol, so a client decodes the ones
// the middleware writes like the ones a handler raises.
import { ERRORS, type ErrorCode } from '@erp/api-contract';
import { ORPCError } from '@orpc/server';
import type { Context } from 'hono';
import type { AppEnv } from './context.ts';

/** The answer for one of the error codes of the contract (`errors.ts` of api-contract). */
export function errorResponse(code: ErrorCode, data?: unknown, requestId?: string): Response {
  const { status, message } = ERRORS[code];
  const body = { json: { defined: true, code, status, message, data }, meta: [] };
  const headers = new Headers({ 'content-type': 'application/json' });
  if (requestId) headers.set('x-request-id', requestId);
  return new Response(JSON.stringify(body), { status, headers });
}

/** `errorResponse` for the request of a Hono context. */
export function fail(c: Context<AppEnv>, code: ErrorCode, data?: unknown): Response {
  return errorResponse(code, data, c.get('requestId'));
}

/** The two codes that ask the client to come back: both carry `retryAfterSeconds` and `Retry-After`. */
type RetryCode = 'TENANT_BUSY' | 'SERVICE_UNAVAILABLE';

/** `errorResponse` for one of them; `Retry-After` repeats the wait of the body. */
function retryResponse(code: RetryCode, retryAfterSeconds: number, requestId?: string): Response {
  const response = errorResponse(code, { retryAfterSeconds }, requestId);
  response.headers.set('Retry-After', String(retryAfterSeconds));
  return response;
}

/**
 * The same answer as an error of a procedure, for the oRPC handler to encode; `retryAfterOf` adds
 * the header to the handler's answer.
 */
function retryError<C extends RetryCode>(
  code: C,
  retryAfterSeconds: number,
): ORPCError<C, unknown> {
  const { status, message } = ERRORS[code];
  return new ORPCError<C, unknown>(code, {
    defined: true,
    status,
    message,
    data: { retryAfterSeconds },
  });
}

/**
 * `429 TENANT_BUSY` (design part 6, 2.9): every place of the tenant's cap on database work stayed
 * taken for the whole wait. The body names the wait only, and `Retry-After` repeats it.
 */
export function tenantBusyResponse(retryAfterSeconds: number, requestId?: string): Response {
  return retryResponse('TENANT_BUSY', retryAfterSeconds, requestId);
}

/** The same refusal as an error of a procedure, for the oRPC handler to answer. */
export function tenantBusyError(retryAfterSeconds: number): ORPCError<'TENANT_BUSY', unknown> {
  return retryError('TENANT_BUSY', retryAfterSeconds);
}

/**
 * How many seconds a client waits before it tries again after `SERVICE_UNAVAILABLE`: the data
 * `retryAfterSeconds` and the header `Retry-After` (docs/design/part-31.md 2.10).
 */
export const SERVICE_RETRY_AFTER_SECONDS = 60;

/**
 * `503 SERVICE_UNAVAILABLE` for a connection failure of the database (`isDbUnavailable` of
 * `@erp/db`) raised before a procedure ran (host stage, session, gate). The member API, the portal
 * API and the staff API answer with it.
 */
export function serviceUnavailable(requestId: string): Response {
  return retryResponse('SERVICE_UNAVAILABLE', SERVICE_RETRY_AFTER_SECONDS, requestId);
}

/** The same answer for a connection failure raised inside a procedure, for the oRPC handler. */
export function serviceUnavailableError(): ORPCError<'SERVICE_UNAVAILABLE', unknown> {
  return retryError('SERVICE_UNAVAILABLE', SERVICE_RETRY_AFTER_SECONDS);
}

const RETRY_STATUSES: ReadonlySet<number> = new Set([
  ERRORS.TENANT_BUSY.status,
  ERRORS.SERVICE_UNAVAILABLE.status,
]);

/**
 * A handler's `TENANT_BUSY` or `SERVICE_UNAVAILABLE` answer gets `Retry-After` with its
 * `retryAfterSeconds`, as the one written by a stage (`tenantBusyResponse`, `serviceUnavailable`)
 * has. Only a 429 or 503 without the header is read (a copy of its body): other codes share these
 * statuses (`RATE_LIMITED`, `AI_UNAVAILABLE`), so the code decides, never the status alone. The
 * body is the oRPC `{ json, meta }` envelope, or the plain error inside it (`/api/v1`).
 */
export async function retryAfterOf(response: Response): Promise<void> {
  if (!RETRY_STATUSES.has(response.status) || response.headers.has('Retry-After')) return;
  type Retry = { code?: unknown; data?: { retryAfterSeconds?: unknown } };
  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as (Retry & { json?: Retry }) | null;
  const error = body?.json ?? body;
  const code = error?.code;
  const seconds = error?.data?.retryAfterSeconds;
  if ((code === 'TENANT_BUSY' || code === 'SERVICE_UNAVAILABLE') && typeof seconds === 'number') {
    response.headers.set('Retry-After', String(seconds));
  }
}

export function internalError(requestId: string): Response {
  const body = {
    json: { defined: false, code: 'INTERNAL_SERVER_ERROR', status: 500, message: 'Internal error' },
    meta: [],
  };
  return new Response(JSON.stringify(body), {
    status: 500,
    headers: { 'content-type': 'application/json', 'x-request-id': requestId },
  });
}

/** `413`: the body of the request is larger than the API reads. */
export function tooLarge(requestId: string): Response {
  const body = {
    json: {
      defined: false,
      code: 'PAYLOAD_TOO_LARGE',
      status: 413,
      message: 'Request too large',
    },
    meta: [],
  };
  return new Response(JSON.stringify(body), {
    status: 413,
    headers: { 'content-type': 'application/json', 'x-request-id': requestId },
  });
}

/**
 * `429`: too many calls; `retry-after` says in how many seconds to come back. The webhook
 * endpoint's database counter (`routes/hooks.ts`) and the open routes' limiter in memory
 * (`route-limiter.ts`) both answer with it.
 */
export function tooManyRequests(requestId: string, retryAfterSeconds: number): Response {
  const body = {
    json: { defined: false, code: 'TOO_MANY_REQUESTS', status: 429, message: 'Too many requests' },
    meta: [],
  };
  return new Response(JSON.stringify(body), {
    status: 429,
    headers: {
      'content-type': 'application/json',
      'retry-after': String(retryAfterSeconds),
      'x-request-id': requestId,
    },
  });
}
