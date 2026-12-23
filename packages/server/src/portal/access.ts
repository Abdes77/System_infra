// The access of a portal request (docs/design/part-20.md 2.13): what the signed-in portal user sees
// and may do, and the record store bound to it. Everything comes from the context, whose portal
// user `readPortalSession` read from their row in this request, in the host's tenant. This never
// gets the `Request`, so no header, body or query can reach it.
import { loadPortalAccess } from '@erp/config/server';
import { createRecordStore } from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import { emptyAccess, isNotProvisioned } from '../context.ts';
import type { PortalContext } from './context.ts';

/**
 * The context with its access parts; without a portal user the context as it is. A tenant without a
 * configuration gives the empty access (no type, no right) and version 0.
 */
export async function withPortalAccess(ctx: PortalContext): Promise<PortalContext> {
  const { portalUser, tenant, features, db, actor } = ctx;
  if (portalUser === null) return ctx;
  const { id, recordId, roleIds } = portalUser;
  const access = await loadPortalAccess({
    tenantId: tenant.id,
    portalUser: { id, recordId, roleIds },
    features,
  }).catch((error: unknown) => {
    if (!isNotProvisioned(error)) throw error;
    return { ...emptyAccess({ id }, features), version: 0 };
  });
  const { config, schema } = access;
  // The policy as the store applies it, as `accessFor` hands it out for a member.
  const policy = effectivePolicy(access.policy, schema);
  // No shared totals: they are for callers whose read rule and hidden fields are known to be the
  // same, and a portal store takes no part in that. No org unit: a portal user is in none.
  const store = createRecordStore({ db, schema, policy, actor, actorOrgUnitId: null });
  return { ...ctx, config, schema, policy, store, configVersion: access.version };
}
