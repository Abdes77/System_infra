// The public part of the contract (docs/design/part-09.md 2.4): the procedures whose meta says
// `publicApi: true`, the ones an API key may call under `/api/v1`. Browser-safe.
//
// The rule, enforced by the check `public-api` (`tools/checks/public-api.mjs`): a public
// procedure fails when `scope !== 'tenant'`, when `grant !== undefined` (an empty list too), or
// when `lockExempt === true`.
import { type AnyContractRouter, isContractProcedure } from '@orpc/contract';
import { eachProcedure } from './json.ts';

/** The version of the public API: the path prefix is `/api/<PUBLIC_API_VERSION>`. */
export const PUBLIC_API_VERSION = 'v1' as const;

const isPublic = (procedure: AnyContractRouter): boolean =>
  isContractProcedure(procedure) &&
  (procedure['~orpc'].meta as { publicApi?: unknown } | undefined)?.publicApi === true;

/** The dotted paths of the public procedures, sorted: `['records.create', 'records.get', ...]`. */
export function publicPaths(router: AnyContractRouter): string[] {
  const out: string[] = [];
  eachProcedure(router, (path, procedure) => {
    if (isPublic(procedure)) out.push(path.join('.'));
  });
  return out;
}

/**
 * The router reduced to its public procedures: the same nesting and the same leaf objects, a
 * group with no public procedure left out. Any leaf `isContractProcedure` accepts is kept, so the
 * implemented router can be reduced with it as well.
 */
export function publicContract<T extends AnyContractRouter>(router: T): T {
  if (isContractProcedure(router)) return (isPublic(router) ? router : {}) as T;
  const wanted = new Set(publicPaths(router));
  if (wanted.size === 0) return {} as T;
  // Rebuild the nesting from the paths; every leaf is taken from `router` itself.
  const out: Record<string, unknown> = {};
  eachProcedure(router, (path, procedure) => {
    if (!wanted.has(path.join('.'))) return;
    let node = out;
    for (const key of path.slice(0, -1)) {
      const next = (node[key] as Record<string, unknown> | undefined) ?? {};
      node[key] = next;
      node = next;
    }
    node[path[path.length - 1] as string] = procedure;
  });
  return out as T;
}
