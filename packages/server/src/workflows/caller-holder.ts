// The rights of the person of a request, as a check of their draft or their choice of a role
// reads them: their own in the published configuration, never `ctx.policy`, which a preview
// header replaces. `judgedByRights` is the one way to write something that will act as a role for the
// person who writes it (an endpoint for the workspace's events, the secret of an incoming address).
import { type ConfigStack, type EffectiveConfig, effectiveConfig } from '@erp/config';
import {
  holderAttributes,
  type LoadedConfig,
  loadConfigInput,
  roleIdsIn,
  rolesOf,
  toSchemaView,
} from '@erp/config/server';
import type { TenantDb, TenantWriteTx } from '@erp/db';
import { grantsOf } from '@erp/permissions';
import { createAttributeCache, getUserRoleIds } from '@erp/permissions/server';
import { holdingPublished } from '../delegation.ts';
import type { TenantContext } from '../middleware/context.ts';
import { type PublishHolder, publishedHolder, serviceRoleIssues } from './publish-check.ts';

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

/**
 * Why `holder` may not have something act as the role `roleId` of `effective`, as publishing judges a
 * workflow that runs as it (`serviceRoleIssues`); null when it is no live role of members.
 */
export function actingIssues(effective: EffectiveConfig, roleId: string) {
  const [role] = rolesOf(effective, [roleId]);
  return (holder: PublishHolder): ReturnType<typeof serviceRoleIssues> | null =>
    role ? serviceRoleIssues(holder, toSchemaView(effective), role) : null;
}

/** Asked in the transaction that writes: throws when the caller may not have it written. */
export type RightsCheck = (tx: TenantWriteTx) => Promise<void>;

/**
 * Runs `write` when the caller's rights allow it. `judge` gets the published configuration and gives
 * the judgment, which throws; it is asked ahead of the transaction, and again inside it by the
 * check `write` is handed and must await before it writes: by the roles the caller holds there, on
 * the version held, so a publish or a role taken away meanwhile counts. Staff have no holder (null).
 */
export const judgedByRights = <T>(
  t: TenantContext,
  judge: (published: EffectiveConfig) => (holder: PublishHolder | null) => void,
  write: (check: RightsCheck) => Promise<T>,
): Promise<T> =>
  holdingPublished(t.db.tenantId, async (stack, hold) => {
    const assertMay = judge(effectiveConfig(stack));
    const before = await callerHolder(t);
    assertMay(before);
    return write(async (tx) => {
      await hold(tx);
      const { userId } = t.actor;
      if (before === null) assertMay(null);
      else assertMay(userId ? await holderIn(tx, stack, userId) : NOBODY);
    });
  });
