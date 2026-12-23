// The public plans as the shell's locks read them: platform data without anything of a tenant, so
// one copy serves the process. The sign-in instance keeps a list of its own (`pluginPlans`).
import { type PlatformApi, type PublicPlan, platformApi } from '@erp/db';
import { PLAN_LIST_TTL_MS } from '../billing/index.ts';

export type PublicPlanList = () => Promise<readonly PublicPlan[]>;

/**
 * The active, public plans, read through `plans_public` at most once per five minutes (a failed
 * read is not kept, so the next call asks again).
 */
export function publicPlanList(
  platform: () => Pick<PlatformApi, 'plans_public'> = platformApi,
  now: () => number = Date.now,
): PublicPlanList {
  let cached: { plans: readonly PublicPlan[]; at: number } | null = null;
  return async () => {
    if (cached && now() - cached.at < PLAN_LIST_TTL_MS) return cached.plans;
    const plans = await platform().plans_public();
    cached = { plans, at: now() };
    return plans;
  };
}

const processPlans = publicPlanList();
let current = processPlans;

/** The process's copy of the public plans. */
export const publicPlans: PublicPlanList = () => current();

/** Test seam: the plan list the locks read from now on; null puts the process's one back. */
export function setPublicPlansForTests(list: PublicPlanList | null): void {
  current = list ?? processPlans;
}
