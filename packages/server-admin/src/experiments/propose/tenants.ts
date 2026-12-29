// Whose turn it is and what a tenant may do now, for the questions about tenants' own things (track
// TAB4). What a tenant may do is read from the platform each time it is asked and kept nowhere: a
// question takes minutes, and a tenant may lose the feature, change its route or be deleted in them.
//
// No request and no job stands behind this loop, so it asks for the account itself. While the account
// is not open (billing stage `restricted` or `shut`) the tenant counts as switched off: nothing is
// asked and nothing written goes on. What only ends goes on in every stage (`askTenant`).
import { platformApi } from '@erp/db';
import { accountOpen } from '@erp/jobs';
import type { AiRoute } from '@erp/server/adapters';
import { routeOf, testKinds } from '@erp/server/experiments';
import { claimPage } from '../../fleet/cursors.ts';
import { FEATURE } from '../walk.ts';
import { proposes } from './choose.ts';

const DAY_SECONDS = 86_400;

/** Whether a kind is registered whose versions the AI writes for a tenant. */
const isWanted = (): boolean => testKinds().some((kind) => proposes({ scope: 'tenant' }, kind));

/**
 * The next active tenant whose turn it is, each once a day; null when none is due. The answer is one
 * tenant's turn: whoever took it and dies costs that tenant its day.
 */
export async function nextTenant(
  now: Date,
  {
    cursorPrefix = 'fleet',
    tenantIds,
  }: { cursorPrefix?: string; tenantIds?: readonly string[] } = {},
): Promise<string | null> {
  if (!isWanted()) return null;
  const claim = () =>
    claimPage(`${cursorPrefix}.experiment-proposals.tenants`, {
      now,
      everySeconds: DAY_SECONDS,
      pageSize: 1,
      ...(tenantIds ? { tenantIds } : {}),
    });
  // The first null may only close a walk that ended with a question; the next one may be due.
  const page = (await claim()) ?? (await claim());
  return page?.[0] ?? null;
}

/** What a tenant may do now. */
export interface TenantNow {
  /** It has the feature of the tests. */
  hasTests: boolean;
  /** It may write: neither unpaid after the grace nor past the end of its trial. */
  isAccountOpen: boolean;
  route: AiRoute;
}

/** Null when the tenant is gone or not active. */
export async function tenantNow(tenantId: string): Promise<TenantNow | null> {
  const api = platformApi('admin');
  const runtime = await api.tenant_runtime(tenantId);
  if (runtime?.status !== 'active') return null;
  const { status, features } = runtime;
  const { stage } = await api.billing_stage(tenantId);
  return {
    hasTests: features.includes(FEATURE),
    isAccountOpen: accountOpen({ status, stage }),
    route: routeOf(features),
  };
}

/**
 * The route on which a question about the kind may be asked for the tenant now; null when nothing of
 * it may go on: the tenant is gone, closed or without the feature, its account is not open, or testing
 * is off for the kind.
 */
export async function routeNow(tenantId: string, kind: string): Promise<AiRoute | null> {
  const now = await tenantNow(tenantId);
  if (!now?.hasTests || !now.isAccountOpen) return null;
  return (await platformApi('admin').experiment_off(kind, tenantId)) ? null : now.route;
}
