// A member's context for the unit tests of the assistant's actions: built the one way a request
// builds it (`accessFor`), with a role cache that keeps nothing.
import { createRoleCache } from '@erp/permissions/server';
import { accessFor } from '../../src/context.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import type { Member, Workspace } from '../procedures/support.ts';

export async function contextOf(
  workspace: Workspace,
  member: Member,
  features: readonly string[] = [],
): Promise<TenantContext> {
  const actor = { userId: member.userId, staffId: null, requestId: 'test.ai-actions' };
  const access = await accessFor(
    {
      tenantId: workspace.tenantId,
      user: { id: member.userId },
      features,
      db: workspace.db,
      actor,
    },
    { roles: createRoleCache({ ttlMs: 0 }) },
  );
  return {
    ...access,
    user: { id: member.userId },
    db: workspace.db,
    actor,
    features,
  } as unknown as TenantContext;
}
