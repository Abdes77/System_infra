// `records`: each procedure is one method of the record store, which holds all enforcement
// (permissions.md). The handlers only map the store's errors to the codes of `@erp/api-contract`.
import { ForbiddenError, ValidationError } from '@erp/db';
import {
  ConflictError,
  ExprError,
  NotFoundError,
  QueryLimitError,
  ReferencedError,
} from '@erp/records';
import { tenantContext } from '../middleware/context.ts';
import { convertedTotals } from '../money/convert-totals.ts';
import { impl } from './base.ts';

/**
 * Runs a store call and raises the contract error for what the store refused. A
 * `RecordTypeMovingError` passes unchanged: the interceptor of the request path answers it for
 * every procedure that writes records, whether or not it runs through here.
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

export const records = {
  list: impl.records.list.handler(({ input, context, errors }) =>
    mapped(errors, () => tenantContext(context).store.list(input)),
  ),
  get: impl.records.get.handler(({ input, context, errors }) =>
    mapped(errors, () => tenantContext(context).store.get(input.typeId, input.id)),
  ),
  totals: impl.records.totals.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      // With `convert`: the caller's own store sums per currency, then the sums are converted
      // (docs/design/part-14.md 4.2, `../money/convert-totals.ts`).
      const { fresh, convert, ...query } = input;
      const t = tenantContext(context);
      if (convert !== undefined) return convertedTotals(t, { ...query, convert, fresh });
      return t.store.totals(query, fresh === undefined ? {} : { fresh });
    }),
  ),
  labels: impl.records.labels.handler(({ input, context, errors }) =>
    mapped(errors, () => tenantContext(context).store.labels(input.typeId, input.ids)),
  ),
  create: impl.records.create.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      const { typeId, ...rest } = input;
      return tenantContext(context).store.create(typeId, rest);
    }),
  ),
  update: impl.records.update.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      const { typeId, id, ...rest } = input;
      return tenantContext(context).store.update(typeId, id, rest);
    }),
  ),
  remove: impl.records.remove.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const { typeId, id, ...rest } = input;
      await tenantContext(context).store.remove(typeId, id, rest);
      return { id: input.id };
    }),
  ),
  computed: impl.records.computed.handler(({ input, context, errors }) =>
    mapped(errors, () =>
      tenantContext(context).store.computed(input.typeId, input.ids, input.fieldIds),
    ),
  ),
  history: impl.records.history.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      const { typeId, id, ...options } = input;
      return tenantContext(context).store.history(typeId, id, options);
    }),
  ),
};
