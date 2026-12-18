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

/**
 * How many seconds a client waits before it tries again after `SERVICE_UNAVAILABLE`: the data
 * `retryAfterSeconds` and the header `Retry-After` (docs/design/part-31.md 2.10).
 */
export const SERVICE_RETRY_AFTER_SECONDS = 60;

/**
 * `503 SERVICE_UNAVAILABLE` for a connection failure of the database (`isDbUnavailable` of
 * `@erp/db`) raised before a procedure ran (host stage, session, gate): the contract's answer of
 * `errorResponse` with `retryAfterSeconds`, and `retry-after` like `tooManyRequests`. Both APIs
 * answer with it.
 */
export function serviceUnavailable(requestId: string): Response {
  const response = errorResponse(
    'SERVICE_UNAVAILABLE',
    { retryAfterSeconds: SERVICE_RETRY_AFTER_SECONDS },
    requestId,
  );
  response.headers.set('retry-after', String(SERVICE_RETRY_AFTER_SECONDS));
  return response;
}

/**
 * The same answer for a connection failure raised inside a procedure: the contract error the oRPC
 * handler encodes like `errorResponse`; `withRetryAfter` adds the header to the handler's answer.
 */
export function serviceUnavailableError(): ORPCError<'SERVICE_UNAVAILABLE', unknown> {
  const { status, message } = ERRORS.SERVICE_UNAVAILABLE;
  return new ORPCError('SERVICE_UNAVAILABLE', {
    defined: true,
    status,
    message,
    data: { retryAfterSeconds: SERVICE_RETRY_AFTER_SECONDS },
  });
}

/**
 * The oRPC handler's answer with `retry-after` when it is `SERVICE_UNAVAILABLE`: the one code of
 * the contract with status 503 (the handler's answer carries no header of its own; the context
 * an interceptor sees is a copy, so the status is what tells).
 */
export function withRetryAfter(response: Response): Response {
  if (response.status === ERRORS.SERVICE_UNAVAILABLE.status) {
    response.headers.set('retry-after', String(SERVICE_RETRY_AFTER_SECONDS));
  }
  return response;
}
