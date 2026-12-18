// What a request answers when the tenant's database refuses it (docs/design/part-30.md 2.4, 4.1):
// a move or restore in progress is `TENANT_MOVING` (503, `Retry-After`, never reported), a wrong
// route (`DatabaseMismatchError`) stays the internal error and writes one log line of database ids.
// The one place both APIs (client and staff) take this from.
import { ERRORS, type TenantMovingData } from '@erp/api-contract';
import {
  DatabaseMismatchError,
  TenantMovedError,
  TenantMovingError,
  TenantNotHostedError,
} from '@erp/db';

/** What a client waits before it asks again, in seconds (also the `Retry-After` header). */
export const TENANT_MOVING_RETRY_SECONDS = 30;

/** How far down `cause` an error is searched (an error a handler wrapped). */
const CAUSE_DEPTH = 4;

function causes(error: unknown): unknown[] {
  const chain: unknown[] = [];
  for (let e = error, i = 0; e !== undefined && e !== null && i < CAUSE_DEPTH; i += 1) {
    chain.push(e);
    e = (e as { cause?: unknown } | null)?.cause;
  }
  return chain;
}

/**
 * The `TENANT_MOVING` data when `error` is a refusal of the tenant's database (`TenantMovedError`,
 * `TenantNotHostedError`, `TenantMovingError` of `@erp/db`), otherwise null.
 */
export function hostingRefusal(error: unknown): TenantMovingData | null {
  const isRefusal = causes(error).some(
    (e) =>
      e instanceof TenantMovedError ||
      e instanceof TenantNotHostedError ||
      e instanceof TenantMovingError,
  );
  return isRefusal ? { retryAfterSeconds: TENANT_MOVING_RETRY_SECONDS } : null;
}

/**
 * Writes the one log line `db.mismatch {"routed":"<id>","own":"<id>"}` when `error` is a
 * `DatabaseMismatchError`: database ids only, never a tenant id, URL, user or SQL. Returns whether
 * it was one; the error itself stays the internal error.
 */
export function logDatabaseMismatch(error: unknown): boolean {
  const found = causes(error).find((e) => e instanceof DatabaseMismatchError);
  if (!(found instanceof DatabaseMismatchError)) return false;
  console.error(`db.mismatch ${JSON.stringify({ routed: found.routedId, own: found.ownId })}`);
  return true;
}

/** The answer of the client and staff APIs for a hosting refusal, in the oRPC protocol's shape. */
export function hostingRefusalResponse(requestId?: string): Response {
  const { status, message } = ERRORS.TENANT_MOVING;
  const data: TenantMovingData = { retryAfterSeconds: TENANT_MOVING_RETRY_SECONDS };
  const body = { json: { defined: true, code: 'TENANT_MOVING', status, message, data }, meta: [] };
  const headers = new Headers({
    'content-type': 'application/json',
    'cache-control': 'no-store',
    'retry-after': String(TENANT_MOVING_RETRY_SECONDS),
  });
  if (requestId) headers.set('x-request-id', requestId);
  return new Response(JSON.stringify(body), { status, headers });
}

/**
 * The ids of the requests whose procedure ended in a hosting refusal, so the answer gets
 * `Retry-After` (oRPC passes a copy of the context to the interceptor, so the request id is the
 * one thing both sides share); an id leaves the set when its answer is read.
 */
const refused = new Set<string>();
const idOf = (context: object): string => String((context as { requestId?: unknown }).requestId);

/**
 * For the interceptor of an oRPC handler: the arguments of the `ORPCError` to throw instead of a
 * hosting refusal (`throw new ORPCError(...hostingRefusalError(context, data))`), so the handler
 * answers `TENANT_MOVING` itself; `context` is remembered for `withRetryAfter`. The caller builds
 * the error with its own `@orpc/server`, whose class the handler of that package recognises.
 */
export function hostingRefusalError(
  context: object,
  data: TenantMovingData,
): readonly [
  'TENANT_MOVING',
  { status: number; message: string; data: TenantMovingData; defined: true },
] {
  refused.add(idOf(context));
  const { status, message } = ERRORS.TENANT_MOVING;
  return ['TENANT_MOVING', { status, message, data, defined: true }];
}

/** Adds `Retry-After` to the answer of a call that `hostingRefusalError` turned into `TENANT_MOVING`. */
export function withRetryAfter(context: object, response: Response): Response {
  if (refused.delete(idOf(context)))
    response.headers.set('retry-after', String(TENANT_MOVING_RETRY_SECONDS));
  return response;
}
