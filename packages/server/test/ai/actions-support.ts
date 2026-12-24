// A member's context for the unit tests of the assistant's actions: built the one way a request
// builds it (`accessFor`), with a role cache that keeps nothing. `more` replaces parts of the request
// around it (its session, headers, billing stage, limits).
import { createRoleCache } from '@erp/permissions/server';
import { accessFor } from '../../src/context.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import type { Member, Workspace } from '../procedures/support.ts';

export async function contextOf(
  workspace: Workspace,
  member: Member,
  features: readonly string[] = [],
  more: Partial<Record<keyof TenantContext, unknown>> = {},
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
    tenant: { id: workspace.tenantId },
    session: { supportStaffId: null },
    headers: new Headers(),
    runtime: { billing: { stage: 'ok' } },
    limits: {},
    ...access,
    user: { id: member.userId },
    db: workspace.db,
    actor,
    features,
    ...more,
  } as unknown as TenantContext;
}
