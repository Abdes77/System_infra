// The isolation input of a view, made from its spec (autobuild/SPEC.md Q60.20), for
// ../isolation-inputs/views.ts. The suite calls it with ids of tenant A, then with one of B's in
// place of each id `swap` names.
import type { ModuleViewSpec, PartValues } from '@erp/module-registry';
import type { Expr } from '@erp/records/expr';
import type { ProcedureEntry, TenantIds } from '../isolation-inputs/types.ts';

export interface ViewInputOptions<S extends ModuleViewSpec> {
  /** Every param of a valid call as the tenant whose ids are given; null for one not used. */
  params?: (ids: TenantIds) => PartValues<S['params']>;
  /** A filter that names an id of the tenant, for a view whose twin takes that id. */
  filter?: (ids: TenantIds) => Expr;
  /** The ids among the params and in the filter, as in `ProcedureEntry`. */
  swap?: ProcedureEntry['swap'];
  valid?: number[];
}

/**
 * The entry of a view. One without params gets the empty input and nothing to swap. A view that
 * takes params has to name them here, the optional ones too: one left out unseen is an id no
 * attack tries.
 */
export function viewInput<const S extends ModuleViewSpec>(
  spec: S,
  { params, filter, swap = {}, valid }: ViewInputOptions<S> = {},
): ProcedureEntry {
  const names = Object.keys(spec.params);
  const takesParams = names.length > 0;
  if (takesParams && !params) throw new Error(`${spec.procedure} takes params: name them`);
  if (!takesParams && (params || (!filter && Object.keys(swap).length > 0))) {
    throw new Error(`${spec.procedure} takes no params: there is nothing to name or to swap`);
  }
  return {
    input: (ids) => {
      const narrowed = filter && { filter: filter(ids) };
      if (!params) return { ...narrowed };
      const given = params(ids);
      // When it runs, not by type alone: no tsconfig includes the tests of this package.
      const missing = names.filter((name) => !Object.hasOwn(given, name));
      if (missing.length > 0) throw new Error(`${spec.procedure}: name the params ${missing}`);
      return { params: given, ...narrowed };
    },
    swap,
    ...(valid && { valid }),
  };
}
