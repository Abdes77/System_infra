// The units of the workspace in the data layer (docs/design/part-12.md 2.6): one query of
// `org.unitsList` for every unit field on screen, asked when the first component that uses
// `useUnits` is drawn. Units change rarely, so there is no polling: the answer is fresh for 30 s,
// and later a component that is drawn, or the page that gets the focus, asks again. The cache key
// is not under `records` (`keys.ts`), so the device copy never stores it. What puts the units in
// tree order is not in the first load of the client (K6): it comes beside the first answer.
import type { TenantContract } from '@erp/api-contract';
import type { UnitOption, UnitsState } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import type { ContractRouterClient } from '@orpc/contract';
import { skipToken, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { orgUnitsKey } from './keys.ts';

/** The part of `org.*` the runtime calls. */
export type OrgUnitsApi = Pick<ContractRouterClient<TenantContract>['org'], 'unitsList'>;
type Units = Awaited<ReturnType<OrgUnitsApi['unitsList']>>['units'];

/** The feature key of the org units. */
export const ORG_UNITS_FEATURE = 'org.units';
/** How long the units are fresh. */
export const ORG_UNITS_STALE_MS = 30_000;

/** `unitOptions`, once loaded; no answer is held before that. */
let order: typeof import('@erp/blocks/fields/units').unitOptions | undefined;

/** The units, with what orders them: asked for at the same time. */
async function read(org: OrgUnitsApi): Promise<Units> {
  const [answer, tree] = await Promise.all([org.unitsList(), import('@erp/blocks/fields/units')]);
  order = tree.unitOptions;
  return answer.units;
}

/** The tree of each answer in the language last shown, so that all fields on screen share one. */
const trees = new WeakMap<Units, { lang: string; options: UnitOption[] }>();

function treeOf(units: Units, lang: string): UnitOption[] {
  let tree = trees.get(units);
  if (tree?.lang !== lang) {
    tree = { lang, options: order?.(units, lang) ?? [] };
    trees.set(units, tree);
  }
  return tree.options;
}

/** The units of the tenant in tree order, in the reader's language; asks nothing when `on` is false. */
export function useOrgUnits(
  org: OrgUnitsApi | undefined,
  tenantId: string,
  on: boolean,
): UnitsState {
  const { i18n } = useTranslation();
  const lang = i18n.language || 'en';
  const { status, data, refetch } = useQuery({
    queryKey: orgUnitsKey(tenantId),
    queryFn: on && org ? () => read(org) : skipToken,
    staleTime: ORG_UNITS_STALE_MS,
    refetchInterval: false,
  });
  // The same object while nothing changed, so a block's effects do not run again.
  return useMemo<UnitsState>(
    () => ({
      // A re-read that failed leaves the units on screen: only a first read can fail visibly.
      status: data ? 'success' : status,
      units: data ? treeOf(data, lang) : [],
      // A read on its way is waited for, not started a second time.
      refetch: () => void refetch({ cancelRefetch: false }),
    }),
    [status, data, lang, refetch],
  );
}
