// The error mapping around a procedure handler, shared by every oRPC handler of the server
// (`rpc.ts`, `../portal/rpc.ts`, `../api-keys/stage.ts`). The portal function bundles this file, so
// it imports nothing of `auth/`, `billing/` or `procedures/`.
import { isDbUnavailable, TenantBusyError } from '@erp/db';
import { ORPCError } from '@orpc/server';
import { serviceUnavailableError, tenantBusyError } from './errors.ts';
import {
  hostingRefusal,
  hostingRefusalError,
  logDatabaseMismatch,
  WRONG_REGION_ERROR,
  wrongRegionRefusal,
} from './hosting.ts';
import type { ErrorReporter } from './report.ts';

/**
 * Whether an error thrown inside a procedure is one to report: anything that is not one of the
 * contract's errors (the oRPC handler answers it as a 500), and a contract error of status 500
 * or more. `NOT_FOUND`, `VALIDATION` and the like are answers, not failures.
 */
function reportable(error: unknown): boolean {
  return !(error instanceof ORPCError) || error.status >= 500;
}

/**
 * The interceptor of an oRPC handler. It turns an error of a handler into its 500 answer itself, so
 * the app's `onError` never sees it: the interceptor hands it to the reporter first (never awaited,
 * a failing reporter changes no answer). A refusal of the tenant's database (a move or restore,
 * design part 30, 2.4) becomes `TENANT_MOVING` and one of the database cap `TENANT_BUSY` before
 * that: answers to retry, not reported. A database another region serves (part 31, 2.18) is
 * `NOT_FOUND`, as an unknown host, and not reported either. A connection failure of the database is reported and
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
      let error = thrown;
      if (thrown instanceof TenantBusyError) error = tenantBusyError(thrown.retryAfterSeconds);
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
