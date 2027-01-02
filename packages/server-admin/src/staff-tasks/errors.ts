// How the error of a staff task travels from the runner to the request (track T12H). It is stored as
// one of three, and the request throws it again, so the caller is answered as if the handler had done
// the work:
//   contract   a code of the staff contract with its data and message;
//   hosting    the tenant's database refuses the request (a move, a restore): its code and the seconds
//              to wait. The interceptor of `app.ts` answers `TENANT_MOVING` with `Retry-After`;
//   internal   anything else, without a word of it. The answer is a plain 500.
// And `interrupted`, which `platform_api.staff_tasks_clean()` and the runner write for a task whose
// runner died.
//
// What is a failure (every 5xx but a hosting refusal) is reported by the runner, once, and never by a
// request: many may read the same row. What the request throws says so (`reportedByRunner`).
import { ADMIN_ERRORS } from '@erp/api-contract-admin';
import { isDbUnavailable, TenantMovingError } from '@erp/db';
import { busySeconds, hostingRefusal, serviceUnavailableError, tenantBusyError } from '@erp/server';
import { ORPCError } from '@orpc/server';
import { fleetErrorCode } from '../fleet/budget.ts';
import { conflict } from './access-log.ts';

export type StoredError =
  | { type: 'contract'; code: string; message?: string; data?: unknown }
  | { type: 'hosting'; code: string; retryAfterSeconds: number }
  | { type: 'internal' }
  | { type: 'interrupted' };

/** A task that failed for a reason the runner has reported. Answered as an internal error. */
class StaffTaskFailedError extends Error {
  constructor() {
    super('the staff task failed; its runner reported why');
    this.name = 'StaffTaskFailedError';
  }
}

/** What a request throws for work of a pass that failed for a reason the pass has reported. */
export const failedInPass = (): Error => new StaffTaskFailedError();

/** Whether the runner of a task has reported what lies behind `error`. */
export const reportedByRunner = (error: unknown): boolean =>
  error instanceof StaffTaskFailedError ||
  // oRPC makes a new error of one it checked against the contract; the cause stays.
  (error instanceof ORPCError && error.cause instanceof StaffTaskFailedError);

const isContractCode = (code: string): code is keyof typeof ADMIN_ERRORS =>
  Object.hasOwn(ADMIN_ERRORS, code);

/** An error of the staff contract, to be thrown by a kind or the runner. */
export function contractError(
  code: keyof typeof ADMIN_ERRORS,
  data?: unknown,
): ORPCError<string, unknown> {
  const { status, message } = ADMIN_ERRORS[code];
  return new ORPCError(code, { defined: true, status, message, data });
}

/** `contractError` in the shape of the `errors` a handler gets, for a body that moved to a kind unchanged. */
export const contractErrors = Object.fromEntries(
  (Object.keys(ADMIN_ERRORS) as (keyof typeof ADMIN_ERRORS)[]).map((code) => [
    code,
    (options?: { data?: unknown }) => contractError(code, options?.data),
  ]),
) as Record<
  keyof typeof ADMIN_ERRORS,
  (options?: { data?: unknown }) => ORPCError<string, unknown>
>;

/** What the row keeps of `error`, and whether it is a failure somebody must hear of. */
export function storedError(error: unknown): { stored: StoredError; report: boolean } {
  const refusal = hostingRefusal(error);
  if (refusal) {
    return { stored: { type: 'hosting', code: fleetErrorCode(error), ...refusal }, report: false };
  }
  const busy = busySeconds(error);
  const unavailable = isDbUnavailable(error);
  const known =
    busy !== null ? tenantBusyError(busy) : unavailable ? serviceUnavailableError() : error;
  if (known instanceof ORPCError && isContractCode(known.code)) {
    const { code, message, data } = known;
    return { stored: { type: 'contract', code, message, data }, report: known.status >= 500 };
  }
  return { stored: { type: 'internal' }, report: true };
}

/** What the request throws for a task that ended with `stored`. */
export function thrownFor(stored: StoredError, tenantId: string | null): unknown {
  switch (stored.type) {
    case 'contract': {
      // 10 minutes after the end only the code is left: an answer nobody keeps any more.
      if (stored.message === undefined || !isContractCode(stored.code)) {
        return contractError('NOT_FOUND');
      }
      const { status } = ADMIN_ERRORS[stored.code];
      return new ORPCError(stored.code, {
        defined: true,
        status,
        message: stored.message,
        data: stored.data,
        ...(status >= 500 ? { cause: new StaffTaskFailedError() } : {}),
      });
    }
    case 'hosting':
      return new TenantMovingError(tenantId ?? '', '');
    case 'interrupted':
      return conflict('task_interrupted');
    default:
      return new StaffTaskFailedError();
  }
}
