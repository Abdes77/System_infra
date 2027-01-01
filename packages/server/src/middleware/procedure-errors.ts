// The error mapping around a procedure handler, shared by every oRPC handler of the server
// (`rpc.ts`, `../portal/rpc.ts`, `../api-keys/stage.ts`). The portal function bundles this file, so
// it imports nothing of `auth/`, `billing/` or `procedures/`.
import { isDbUnavailable } from '@erp/db';
import { RecordTypeMovingError } from '@erp/records';
import { ORPCError } from '@orpc/server';
import { busySeconds } from './busy.ts';
import {
  recordTypeMovingError,
  reportable,
  serviceUnavailableError,
  tenantBusyError,
} from './errors.ts';
import {
  hostingRefusal,
  hostingRefusalError,
  logDatabaseMismatch,
  WRONG_REGION_ERROR,
  wrongRegionRefusal,
} from './hosting.ts';
import type { ErrorReporter } from './report.ts';

/**
 * The answer to try again later: `TENANT_BUSY` for a call refused by the cap on database work and
 * for a save held up by the tenant's locks, `RECORD_TYPE_MOVING` for a write of a record type that
 * is being moved; null for any other error. The assistant's door (`../assistant/run.ts`) asks it
 * too, so both doors give the same answer.
 */
export function retryRefusal(
  thrown: unknown,
): ORPCError<'TENANT_BUSY' | 'RECORD_TYPE_MOVING', unknown> | null {
  if (thrown instanceof RecordTypeMovingError) return recordTypeMovingError(thrown);
  const busy = busySeconds(thrown);
  return busy === null ? null : tenantBusyError(busy);
}

/**
 * The interceptor of an oRPC handler. It turns an error of a handler into its 500 answer itself, so
 * the app's `onError` never sees it: the interceptor hands it to the reporter first (never awaited,
 * a failing reporter changes no answer). A refusal of the tenant's database (a move or restore,
 * design part 30, 2.4) becomes `TENANT_MOVING`, one of the database cap `TENANT_BUSY` and a write of
 * a record type that is being moved `RECORD_TYPE_MOVING` before that, whatever procedure made it:
 * answers to retry, not reported. A database another region serves (part 31, 2.18) is
 * `NOT_FOUND`, as an unknown host, and not reported either. A save that ran out of time waiting for
 * the tenant's locks (`isWriteHeldUp`: a tenant restore is swapping the rows) is `TENANT_BUSY` too:
 * that change wrote nothing, though the request may have saved another one before it;
 * any other end by the time limit stays a 500. A connection failure of the database is reported and
 * becomes `SERVICE_UNAVAILABLE` (design part 31, 2.10); one inside a started transaction stays a
 * 500. The caller gives the answer to `withRetryAfter`. `deps.report` is read when an error happens.
 */
export function procedureErrors(deps: { report?: ErrorReporter | undefined }) {
  return async <T>(options: { context: { requestId: string }; next(): Promise<T> }): Promise<T> => {
    try {
      return await options.next();
    } catch (thrown) {
      const refusal = hostingRefusal(thrown);
      if (refusal) throw new ORPCError(...hostingRefusalError(options.context, refusal));
      if (wrongRegionRefusal(thrown)) throw new ORPCError(...WRONG_REGION_ERROR);
      logDatabaseMismatch(thrown);
      const error = retryRefusal(thrown) ?? thrown;
      const report = deps.report;
      if (report !== undefined && reportable(error)) {
        const { requestId } = options.context;
        try {
          Promise.resolve(report(error, { requestId })).catch(() => {});
        } catch {
          // A reporter that throws at once changes no answer either.
        }
      }
      if (isDbUnavailable(error)) throw serviceUnavailableError();
      throw error;
    }
  };
}
