// The queries of `/plans`: the plans as staff manage them (`plans.list`, `plans.get`). A change of a
// plan's features answers with the plan after the change, which replaces both answers.
import type { Plan } from '@erp/api-contract-admin';
import { type QueryClient, queryOptions } from '@tanstack/react-query';
import { api } from '../../api';

export const plansListQuery = () =>
  queryOptions({ queryKey: ['plans', 'list'], queryFn: () => api.plans.list() });

export const planQuery = (key: string) =>
  queryOptions({ queryKey: ['plans', 'plan', key], queryFn: () => api.plans.get({ key }) });

/** Puts a plan answered by a change in both cached answers, so no read is needed after it. */
export function storePlan(client: QueryClient, plan: Plan): void {
  client.setQueryData(planQuery(plan.key).queryKey, plan);
  client.setQueryData(plansListQuery().queryKey, (old) =>
    old ? { plans: old.plans.map((p) => (p.key === plan.key ? plan : p)) } : old,
  );
}
