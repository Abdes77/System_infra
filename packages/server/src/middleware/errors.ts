// Error answers of the client API in the shape of the oRPC protocol, so a client decodes the ones
// the middleware writes like the ones a handler raises.
import { ERRORS, type ErrorCode } from '@erp/api-contract';
import type { RecordTypeMovingError } from '@erp/records';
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

/**
 * `429 TENANT_BUSY` (design part 6, 2.9): every place of the tenant's cap on database work stayed
 * taken for the whole wait. The body names the wait only, and `Retry-After` repeats it.
 */
export function tenantBusyResponse(retryAfterSeconds: number, requestId?: string): Response {
  const response = errorResponse('TENANT_BUSY', { retryAfterSeconds }, requestId);
  response.headers.set('Retry-After', String(retryAfterSeconds));
  return response;
}

/** The same refusal as an error of a procedure, for the oRPC handler to answer. */
export function tenantBusyError(retryAfterSeconds: number): ORPCError<'TENANT_BUSY', unknown> {
  const { status, message } = ERRORS.TENANT_BUSY;
  return new ORPCError('TENANT_BUSY', {
    defined: true,
    status,
    message,
    data: { retryAfterSeconds },
  });
}

/** The data of `503 RECORD_TYPE_MOVING`: the type and the wait, nothing else of the error. */
const movingData = ({ typeId, retryAfterSeconds }: RecordTypeMovingError) => ({
  typeId,
  retryAfterSeconds,
});

/**
 * `503 RECORD_TYPE_MOVING` (docs/design/part-33.md, "Writes in the window"): the record type of
 * the write is being moved; the refused record was not written. `Retry-After` repeats the wait of the body.
 */
export function recordTypeMovingResponse(
  error: RecordTypeMovingError,
  requestId?: string,
): Response {
  const response = errorResponse('RECORD_TYPE_MOVING', movingData(error), requestId);
  response.headers.set('Retry-After', String(error.retryAfterSeconds));
  return response;
}

/** The same refusal as an error of a procedure, for the oRPC handler to answer. */
export function recordTypeMovingError(
  error: RecordTypeMovingError,
): ORPCError<'RECORD_TYPE_MOVING', unknown> {
  const { status, message } = ERRORS.RECORD_TYPE_MOVING;
  return new ORPCError('RECORD_TYPE_MOVING', {
    defined: true,
    status,
    message,
    data: movingData(error),
  });
}

/**
 * Whether an error thrown inside a procedure is one to report: anything that is not one of the
 * contract's errors (the oRPC handler answers it as a 500), and a contract error of status 500
 * or more. `NOT_FOUND`, `VALIDATION` and the like are answers, not failures; so is
 * `RECORD_TYPE_MOVING`, the one answer from status 500 on that is excepted, by its code.
 */
export function reportable(error: unknown): boolean {
  if (!(error instanceof ORPCError)) return true;
  return error.status >= 500 && error.code !== 'RECORD_TYPE_MOVING';
}

/** The answers whose `retryAfterSeconds` is repeated in `Retry-After`, with their status. */
const RETRY_AFTER_CODES: ReadonlyMap<unknown, number> = new Map(
  (['TENANT_BUSY', 'RECORD_TYPE_MOVING'] as const).map((code) => [code, ERRORS[code].status]),
);
const RETRY_AFTER_STATUSES: ReadonlySet<number> = new Set(RETRY_AFTER_CODES.values());

/**
 * A handler's `TENANT_BUSY` or `RECORD_TYPE_MOVING` answer gets `Retry-After` with its
 * `retryAfterSeconds`, as the refusal written by a stage (`tenantBusyResponse`) has. Only a 429
 * or a 503 without the header is read (a copy of its body).
 */
export async function retryAfterOfBusy(response: Response): Promise<void> {
  if (!RETRY_AFTER_STATUSES.has(response.status) || response.headers.has('Retry-After')) return;
  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as { json?: { code?: unknown; data?: { retryAfterSeconds?: unknown } } };
  const seconds = body?.json?.data?.retryAfterSeconds;
  if (RETRY_AFTER_CODES.get(body?.json?.code) === response.status && typeof seconds === 'number') {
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
