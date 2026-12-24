// `tenantAdmins(tenantId)`: the people a tenant's security mail goes to (docs/design/part-01.md
// 2.10, "Who is told"): the members whose roles hold the grant `manageMembers`; when there is
// none, the person responsible for payment (`billingUserId` of `tenant_runtime`). Members and
// users come from `./auth/` (the sign-in library's store); roles and grants from the tenant's
// configuration and `@erp/permissions`, as the request path reads them.
import { ConfigConflictError, effectiveConfig } from '@erp/config';
import { loadConfigInput, rolesOf, toSchemaView } from '@erp/config/server';
import { getTenantDb, platformApi } from '@erp/db';
import { type GrantKey, grantsOf } from '@erp/permissions';
import { getUserRoleIds } from '@erp/permissions/server';
import { type ClientAuth, listTenantMembers } from './auth/index.ts';

export interface TenantAdmin {
  userId: string;
  email: string;
  name: string;
}

/** The ids among `userIds` whose roles hold `grant` (none for a tenant without configuration). */
export async function grantHolders(
  tenantId: string,
  userIds: readonly string[],
  grant: GrantKey = 'manageMembers',
): Promise<Set<string>> {
  let loaded: Awaited<ReturnType<typeof loadConfigInput>>;
  try {
    loaded = await loadConfigInput(tenantId);
  } catch (error) {
    if (error instanceof ConfigConflictError && error.reason === 'not_provisioned') {
      return new Set();
    }
    throw error;
  }
  const effective = effectiveConfig({ layers: loaded.layers, doc: loaded.doc });
  const db = getTenantDb(tenantId);
  const holders = new Set<string>();
  // The schema the tag rules are expanded with, built once for every member, not once each.
  let schema: ReturnType<typeof toSchemaView> | undefined;
  const schemaOf = () => {
    schema ??= toSchemaView(effective);
    return schema;
  };
  for (const userId of userIds) {
    const roles = rolesOf(effective, await getUserRoleIds(db, userId), schemaOf);
    if (grantsOf(roles)[grant]) holders.add(userId);
  }
  return holders;
}

/**
 * The admins of the tenant, oldest member first. Members holding `manageMembers`; if there is
 * none, the member responsible for payment; an empty list when neither exists.
 */
export async function tenantAdmins(tenantId: string, auth?: ClientAuth): Promise<TenantAdmin[]> {
  const members = await listTenantMembers(tenantId, auth);
  const holders = await grantHolders(
    tenantId,
    members.map((m) => m.userId),
  );
  let chosen = members.filter((m) => holders.has(m.userId));
  if (chosen.length === 0) {
    const runtime = await platformApi().tenant_runtime(tenantId);
    const billingUserId = runtime?.billingUserId ?? null;
    chosen = billingUserId ? members.filter((m) => m.userId === billingUserId) : [];
  }
  return chosen.map((m) => ({ userId: m.userId, email: m.email, name: m.name }));
}
