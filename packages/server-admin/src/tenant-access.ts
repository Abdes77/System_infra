// staffTenantDb (autobuild/SPEC.md Q12.119): the one way a staff request opens a tenant database.
// Before it hands the database out, it writes one row in that tenant's own audit log
// (`staff-tasks/access-log.ts`, which has what the row says and why a deletion refuses it). When the
// row cannot be written the call throws and the procedure has read nothing (fail closed). One row
// per request and tenant: a second open of the same tenant in the same request writes none.
// The deletion itself opens the tenant with `getTenantDb`.
//
// Track T12H moves these requests to staff tasks one by one; this file goes with the last of them.
import { currentDbRole, getTenantDb, type TenantDb } from '@erp/db';
import type { AdminContext } from './procedures/base.ts';
import {
  accessOpened,
  isStaffTenantAccess,
  refuseDeletion,
  type StaffTenantAccess,
  type StaffTenantAccessEntry,
  type StaffTenantRole,
  writeAccessRow,
} from './staff-tasks/access-log.ts';

export {
  STAFF_ACCESS_TOPIC,
  STAFF_TENANT_ACCESS,
  type StaffTenantAccess,
  type StaffTenantAccessEntry,
  type StaffTenantAccessSeam,
  type StaffTenantRole,
  setStaffTenantAccessForTests,
} from './staff-tasks/access-log.ts';

/**
 * The role of the staff process (`setDbRole`): the role of the sites that opened the tenant with a
 * bare `getTenantDb(id)` before the log (`tenantConfig.*`, `upgrades.*`). The staff server sets
 * `admin` when it starts (`apps/admin/server/index.ts`, `hosted.ts`); a process that set nothing
 * (the tests) is `client`. Any other role is refused: no staff request runs as it.
 */
export function staffProcessRole(): StaffTenantRole {
  const role = currentDbRole();
  if (role !== 'client' && role !== 'admin') {
    throw new TypeError(`staffTenantDb: the staff process runs as ${role}, not client or admin`);
  }
  return role;
}

/** The tenants each request already logged (one row per request and tenant). */
const logged = new WeakMap<AdminContext, Set<string>>();

/**
 * Writes the tenant's `staff_access.<access>` row for this request (once per request and tenant),
 * then returns `getTenantDb(tenantId, role)`. Throws, having handed out nothing, when the row
 * cannot be written; a tenant that is gone throws `TenantNotFoundError` unchanged; one whose
 * deletion is `running` is refused with `CONFLICT` `deletion_running`, one whose deletion began to
 * remove its data and failed with `deletion_begun`.
 */
export async function staffTenantDb(
  context: AdminContext,
  tenantId: string,
  access: StaffTenantAccess,
  role: StaffTenantRole,
): Promise<TenantDb> {
  if (!isStaffTenantAccess(access)) {
    throw new TypeError(`staffTenantDb: unknown access ${String(access)}`);
  }
  if (role !== 'client' && role !== 'admin') {
    throw new TypeError(`staffTenantDb: the role must be client or admin, not ${String(role)}`);
  }
  const procedure = context.audit?.procedure;
  if (typeof procedure !== 'string' || procedure === '') {
    throw new TypeError('staffTenantDb: the request carries no procedure path');
  }
  const entry: StaffTenantAccessEntry = {
    tenantId,
    access,
    role,
    procedure,
    staffId: context.staff.staffId,
    requestId: context.requestId,
  };
  await refuseDeletion(tenantId);
  const key = tenantId.toLowerCase();
  if (!logged.get(context)?.has(key)) {
    await writeAccessRow(getTenantDb(tenantId, role), entry);
    const done = logged.get(context) ?? new Set<string>();
    done.add(key);
    logged.set(context, done);
    // Looked at again now that the row is there: a deletion claimed since the look above may
    // have kept the log's tail before the row committed. One claimed after this finds the row.
    await refuseDeletion(tenantId);
  }
  const db = getTenantDb(tenantId, role);
  accessOpened(entry);
  return db;
}
