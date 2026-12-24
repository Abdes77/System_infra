// The store's errors as the codes of `@erp/api-contract`, for every API that calls the record
// store. It stands outside `procedures/` because the portal API may import nothing from there.
import { ForbiddenError, ValidationError } from '@erp/db';
import {
  ConflictError,
  ExprError,
  NotFoundError,
  QueryLimitError,
  ReferencedError,
} from '@erp/records';

/**
 * Runs a store call and raises the contract error for what the store refused. A
 * `RecordTypeMovingError` passes unchanged: the interceptor of the request path
 * (`middleware/procedure-errors.ts`) answers it for every procedure that writes records, whether or
 * not it runs through here.
 */
export async function mapped<T>(
  errors: Record<string, unknown>,
  run: () => Promise<T>,
): Promise<T> {
  const raise = errors as unknown as Record<string, (options?: { data?: unknown }) => Error>;
  try {
    return await run();
  } catch (error) {
    if (error instanceof ConflictError) {
      const { current, fields } = error;
      throw raise.CONFLICT?.({ data: fields ? { current, fields } : { current } });
    }
    // A delete that a `block` field refuses: a conflict with the data, naming nothing of the
    // pointing record (records.md §6.10).
    if (error instanceof ReferencedError)
      throw raise.CONFLICT?.({ data: { reason: 'referenced' } });
    if (error instanceof QueryLimitError) {
      // records.md §6.13: the code, the type and the field; never a count.
      const { code, typeId, field } = error;
      throw raise.QUERY_LIMIT?.({
        data: field === undefined ? { code, typeId } : { code, typeId, field },
      });
    }
    if (error instanceof NotFoundError) throw raise.NOT_FOUND?.();
    if (error instanceof ForbiddenError) throw raise.FORBIDDEN?.();
    if (error instanceof ValidationError)
      throw raise.VALIDATION?.({ data: { issues: error.issues } });
    if (error instanceof ExprError) {
      throw raise.VALIDATION?.({ data: { issues: [{ path: 'filter', code: error.reason }] } });
    }
    throw error;
  }
}
