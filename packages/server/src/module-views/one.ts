// `oneView`: the figures or the state of one thing as a view (autobuild/SPEC.md Q60.23).
import type { ViewOutput } from '@erp/api-contract';
import {
  MODULE_PARTS,
  type ModuleParts,
  type ModuleViewSpec,
  type PartValues,
} from '@erp/module-registry';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import {
  type PersonOptions,
  refusing,
  rowAnswers,
  type ViewHandler,
  type ViewRow,
} from './handler.ts';

/**
 * Makes the handler of a view of kind `one`. `load` gives null for what is not there and for what
 * this person may not have, so that the answer is the same for both.
 */
export function oneView<const S extends ModuleViewSpec>(
  spec: S,
  load: (ctx: TenantContext, params: PartValues<S['params']>) => Promise<ViewRow<S> | null>,
  { hidden: hiddenFrom, can }: PersonOptions<S> = {},
  parts: readonly ModuleParts[] = MODULE_PARTS,
): ViewHandler<S> {
  if (spec.kind !== 'one') throw new Error(`view ${spec.fullName} is a list of rows, not one`);
  const { hiddenOf, answer } = rowAnswers(spec, can, parts);
  return ({ input, context, errors }) =>
    refusing(errors, async () => {
      const ctx = tenantContext(context);
      const hidden = hiddenOf(hiddenFrom?.(ctx));
      const row = await load(ctx, input.params);
      return { row: row && answer(ctx, hidden, row), hidden: [...hidden] } as ViewOutput<S>;
    });
}
