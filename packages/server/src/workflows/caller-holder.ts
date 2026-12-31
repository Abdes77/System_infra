// The rights of the person of a request, as a check of their draft or their choice of a role
// reads them: their own in the published configuration, never `ctx.policy`, which a preview
// header replaces.
import type { ConfigStack } from '@erp/config';
import {
  holderAttributes,
  type LoadedConfig,
  loadConfigInput,
  roleIdsIn,
} from '@erp/config/server';
import type { TenantDb, TenantWriteTx } from '@erp/db';
import { grantsOf } from '@erp/permissions';
import { createAttributeCache, getUserRoleIds } from '@erp/permissions/server';
import type { TenantContext } from '../middleware/context.ts';
import { type PublishHolder, publishedHolder } from './publish-check.ts';

/** The rights of nobody: every type unreadable, every field hidden. */
export const NOBODY: PublishHolder = { policy: { types: {} }, grants: grantsOf([]) };

/**
 * The caller's rights in the published configuration; `NOBODY` without a user; null for staff
 * (their work is not checked against rights, as publishing does not).
 */
export async function callerHolder(t: TenantContext): Promise<PublishHolder | null> {
  const staff = t.actor.staffId !== null && t.actor.staffId !== undefined;
  if (staff) return null;
  const userId = t.actor.userId;
  if (userId === null || userId === undefined) return NOBODY;
  const published = await loadConfigInput(t.db.tenantId);
  const stack: ConfigStack = { layers: published.layers, doc: published.doc };
  // The holder's attributes through the process-wide cache, only when a live role of the
  // published configuration names a role variable (design part 12, 2.8).
  const attributes = await holderAttributes(published, t.db, userId);
  return publishedHolder(stack, await getUserRoleIds(t.db, userId), userId, attributes);
}

/**
 * The rights the user holds now, in `stack`: the roles and the org attributes are read in the
 * transaction, never through the caches of the request path, which are up to 30 s old.
 */
export async function holderIn(
  tx: TenantWriteTx,
  stack: LoadedConfig,
  userId: string,
): Promise<PublishHolder> {
  const inside: TenantDb = { tenantId: tx.tenantId, read: (fn) => fn(tx) };
  const attributes = await holderAttributes(stack, inside, userId, createAttributeCache());
  return publishedHolder(stack, await roleIdsIn(tx)(userId), userId, attributes);
}
