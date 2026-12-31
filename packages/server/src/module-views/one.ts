// `oneView`: the figures or the state of one thing as a view (autobuild/SPEC.md Q60.23).
import type { ViewOutput } from '@erp/api-contract';
import {
  MODULE_PARTS,
  type ModuleParts,
  type ModuleViewSpec,
  type PartValues,
} from '@erp/module-registry';
import type { TenantContext } from '../middleware/context.ts';
import {
  type PersonOptions,
  refusing,
  rowAnswers,
  type Side,
  TENANT_SIDE,
  type ViewHandler,
  type ViewRow,
} from './handler.ts';

export type LoadOne<S extends ModuleViewSpec, C = TenantContext> = (
  ctx: C,
  params: PartValues<S['params']>,
) => Promise<ViewRow<S> | null>;

/**
 * Makes the handler of a view of kind `one`. `load` gives null for what is not there and for what
 * this person may not have, so that the answer is the same for both.
 */
export function oneViewFor<S extends ModuleViewSpec, X, C>(
  side: Side<X, C>,
  spec: S,
  load: LoadOne<S, C>,
  { hidden: hiddenFrom, can }: PersonOptions<S, C>,
  parts: readonly ModuleParts[],
): ViewHandler<S, X> {
  if (spec.kind !== 'one') throw new Error(`view ${spec.fullName} is a list of rows, not one`);
  const { hiddenOf, answer } = rowAnswers(spec, can, parts);
  return ({ input, context, errors }) =>
    refusing(errors, async () => {
      const ctx = side.contextOf(context);
      const hidden = hiddenOf(hiddenFrom?.(ctx));
      const row = await load(ctx, input.params);
      return { row: row && answer(ctx, hidden, row), hidden: [...hidden] } as ViewOutput<S>;
    });
}

/** `oneViewFor` the members of a tenant. */
export const oneView = <const S extends ModuleViewSpec>(
  spec: S,
  load: LoadOne<S>,
  options: PersonOptions<S> = {},
  parts: readonly ModuleParts[] = MODULE_PARTS,
): ViewHandler<S> => oneViewFor(TENANT_SIDE, spec, load, options, parts);
