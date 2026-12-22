// Whether a tenant's AI use above its monthly allowance is billed instead of refused (Q6.52,
// narrowed in docs/DECISIONS.md, T06D plan 10). The request path hands this to the quota
// (`QuotaContext.billedBeyond`), which imports nothing of `billing/`; `limits.status` shows it.
import { fairUseOf } from '@erp/config';
import type { BillingState } from '@erp/db';
import { subscriptionSeats } from './store.ts';
import type { BillingDeps } from './types.ts';

/** What the check reads of a tenant: the state the request already holds. */
export interface BeyondInput {
  tenantId: string;
  limits: Readonly<Record<string, number>>;
  billing: Pick<BillingState, 'state'>;
}

/**
 * True for a tenant with an allowance (`ai.tokens_month`), `ai.overage` = 1, the billing state
 * `active` and a current subscription. The subscription is read last, and only when the rest
 * holds: a tenant whose subscription ended is `active` too, and there is nothing to bill it on.
 */
export async function billedBeyondOf(
  tenant: BeyondInput,
  deps: Pick<BillingDeps, 'db'> = {},
): Promise<boolean> {
  const fair = fairUseOf(tenant.limits);
  if (fair.aiTokensMonth === null || fair.aiOverage !== 1) return false;
  if (tenant.billing.state !== 'active') return false;
  return (await subscriptionSeats(tenant.tenantId, deps.db)) !== null;
}
