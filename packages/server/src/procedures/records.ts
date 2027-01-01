// `records`: each procedure is one method of the record store, which holds all enforcement
// (permissions.md). The handlers only map the store's errors to the codes of `@erp/api-contract`.
import { ValidationError } from '@erp/records';
import { accessContext, tenantContext } from '../middleware/context.ts';
import { convertedTotals } from '../money/convert-totals.ts';
import { mapped } from '../store-errors.ts';
import { impl } from './base.ts';

export { mapped } from '../store-errors.ts';

// The procedures an API key may call (`publicApi: true`) take `accessContext`; the others take
// `tenantContext`, which needs a member.
export const records = {
  list: impl.records.list.handler(({ input, context, errors }) =>
    mapped(errors, () => accessContext(context).store.list(input)),
  ),
  get: impl.records.get.handler(({ input, context, errors }) =>
    mapped(errors, () => accessContext(context).store.get(input.typeId, input.id)),
  ),
  totals: impl.records.totals.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      // With `convert`: the caller's own store sums per currency, then the sums are converted
      // (docs/design/part-14.md 4.2, `../money/convert-totals.ts`).
      const { fresh, convert, ...query } = input;
      const t = accessContext(context);
      if (convert !== undefined) return convertedTotals(t, { ...query, convert, fresh });
      return t.store.totals(query, fresh === undefined ? {} : { fresh });
    }),
  ),
  labels: impl.records.labels.handler(({ input, context, errors }) =>
    mapped(errors, () => accessContext(context).store.labels(input.typeId, input.ids)),
  ),
  create: impl.records.create.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      const { typeId, ...rest } = input;
      // Let pass as the repeat of a command: then it is that command and nothing else.
      if (context.repeats !== undefined && context.repeats !== rest.commandId) {
        throw new ValidationError([{ path: 'commandId', code: 'invalid_format' }]);
      }
      return accessContext(context).store.create(typeId, rest);
    }),
  ),
  update: impl.records.update.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      const { typeId, id, ...rest } = input;
      return accessContext(context).store.update(typeId, id, rest);
    }),
  ),
  remove: impl.records.remove.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const { typeId, id, ...rest } = input;
      await accessContext(context).store.remove(typeId, id, rest);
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
