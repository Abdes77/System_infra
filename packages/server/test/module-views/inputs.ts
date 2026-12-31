// The isolation input of a view, made from its spec (autobuild/SPEC.md Q60.20), for
// ../isolation-inputs/views.ts. The suite calls it with ids of tenant A, then with one of B's in
// place of each id `swap` names.
import type { ViewParamsInput } from '@erp/api-contract';
import type { ModuleViewSpec } from '@erp/module-registry';
import type { ProcedureEntry, TenantIds } from '../isolation-inputs/types.ts';

export interface ViewInputOptions<S extends ModuleViewSpec> {
  /** The params of a valid call as the tenant whose ids are given. */
  params?: (ids: TenantIds) => ViewParamsInput<S['params']>;
  /** The ids among them, as in `ProcedureEntry`. */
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
  { params, swap = {}, valid }: ViewInputOptions<S> = {},
): ProcedureEntry {
  const takesParams = Object.keys(spec.params).length > 0;
  if (takesParams && !params) throw new Error(`${spec.procedure} takes params: name them`);
  if (!takesParams && (params || Object.keys(swap).length > 0)) {
    throw new Error(`${spec.procedure} takes no params: there is nothing to name or to swap`);
  }
  return {
    input: (ids) => (params ? { params: params(ids) } : {}),
    swap,
    ...(valid && { valid }),
  };
}
