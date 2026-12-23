// The access of a portal request (docs/design/part-20.md 2.13): what the signed-in portal user sees
// and may do, and the record store bound to it. Everything comes from the context, whose portal
// user `readPortalSession` read from their row in this request, in the host's tenant. This never
// gets the `Request`, so no header, body or query can reach it. A write of that store asks again, in
// its own transaction, whether the row still says what the access was built from (T20BS09).
import { loadPortalAccess } from '@erp/config/server';
import { type Actor, ForbiddenError, registerPreCommitCheck } from '@erp/db';
import { createRecordStore } from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import { emptyAccess, isNotProvisioned } from '../context.ts';
import type { PortalContext, PortalUserInfo } from './context.ts';

/** The portal user behind the actor of each portal store, as the session read gave them. */
const writers = new WeakMap<Actor, PortalUserInfo>();

/** The session a write came with is over, or its user is no longer active. */
export class PortalSessionEnded extends Error {}

/**
 * Before a write of a portal store commits: the user is still active and the session still lasts
 * (else `PortalSessionEnded`, as `portal.profileSet`), and they hold the same roles and stand for the
 * same record as when the request began (else `ForbiddenError`; the next request is judged by the new
 * ones). It runs once the write has its record's lock, and `for share` makes a disabling, an ending
 * or a change of the user that comes later wait for the write. Every other change passes.
 */
registerPreCommitCheck(async (change, tx) => {
  const user = writers.get(change.actor);
  if (user === undefined) return;
  const [now] = await tx.query<{ same: boolean }>(
    `select u.role_ids = $4::uuid[] and u.record_type_id is not distinct from $5::uuid
            and u.record_id is not distinct from $6::uuid as same
       from tenant.portal_users u
       join tenant.portal_sessions s on s.tenant_id = u.tenant_id and s.portal_user_id = u.id
      where u.tenant_id = $1::uuid and u.id = $2::uuid and u.status = 'active'
        and s.id = $3::uuid and s.expires_at > now()
        for share of u, s`,
    [tx.tenantId, user.id, user.sessionId, user.roleIds, user.recordTypeId, user.recordId],
  );
  if (now === undefined) throw new PortalSessionEnded();
  if (!now.same) throw new ForbiddenError();
});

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
  const writer: Actor = { ...actor };
  writers.set(writer, portalUser);
  const store = createRecordStore({ db, schema, policy, actor: writer, actorOrgUnitId: null });
  return { ...ctx, config, schema, policy, store, configVersion: access.version };
}
