// staffTenantDb (autobuild/SPEC.md Q12.119): the one way a staff request opens a tenant database.
// Before it hands the database out, it writes one row in that tenant's own audit log through
// `commitChange`: actor the staff member (`userId` null), action `staff_access.<access>`, object
// the tenant, detail `{ procedure, staffName }` (the dotted staff procedure path and the staff
// member's display name, left out when there is none; never an email address, never a record or
// input value), with the event `staff_access.logged` (no handler). The tenant's admins see each
// staff touch of their data in their log; `platform.staff_audit` keeps the staff side. When the
// row cannot be written the call throws and the procedure has read nothing (fail closed). One row
// per request and tenant: a second open of the same tenant in the same request writes none.
// While a deletion of the tenant runs it refuses (`CONFLICT` `deletion_running`, T11F): a row
// written after the deletion kept the log's tail would be purged without being kept. It looks
// before the row and again after it committed, so a database is handed out only for a row that a
// deletion beginning later still finds. A deletion past its line has closed the tenant's database for
// every write (`hosting.tenants`), also when it failed: the row cannot be written, so the answer is the
// same `CONFLICT`, reason `deletion_begun`. The deletion itself opens the tenant with `getTenantDb`.
import { ADMIN_ERRORS } from '@erp/api-contract-admin';
import {
  authDb,
  commitChange,
  currentDbRole,
  getTenantDb,
  type JsonObject,
  type TenantDb,
  TenantMovingError,
} from '@erp/db';
import { ORPCError } from '@orpc/server';
import { staffDisplayName } from './auth/names.ts';
import { deletionRunning, removalBegunSql } from './lifecycle/operations.ts';
import type { AdminContext } from './procedures/base.ts';

/** Why a staff request opens a tenant database; the row's action is `staff_access.<access>`. */
export const STAFF_TENANT_ACCESS = [
  'export',
  'audit_read',
  'config_read',
  'config_write',
  'upgrade',
  'job_retry',
  'job_discard',
  'storage_read',
  'totals_read',
  'totals_write',
  'tests_read',
  'tests_write',
  'payments_read',
  'payments_write',
  'advertising_read',
  'advertising_write',
] as const;
export type StaffTenantAccess = (typeof STAFF_TENANT_ACCESS)[number];

/**
 * The role a site opens the tenant with, as it did before the log: `client` (the process role of
 * the staff API) or `admin`.
 */
export type StaffTenantRole = 'client' | 'admin';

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

/** The topic of the event each row writes; no outbox handler takes it. */
export const STAFF_ACCESS_TOPIC = 'staff_access.logged';

/** What one call of `staffTenantDb` is about, as the test seam sees it. */
export interface StaffTenantAccessEntry {
  tenantId: string;
  access: StaffTenantAccess;
  role: StaffTenantRole;
  procedure: string;
  staffId: string;
  requestId: string;
}

/** The test seam of `staffTenantDb` (`setStaffTenantAccessForTests`). */
export interface StaffTenantAccessSeam {
  /**
   * Runs inside the transaction that writes the row, before it commits; a throw stands for a row
   * that cannot be written (the transaction rolls back and `staffTenantDb` throws it).
   */
  write?(entry: StaffTenantAccessEntry): void | Promise<void>;
  /** Called with each database `staffTenantDb` hands out, after its row committed. */
  opened?(entry: StaffTenantAccessEntry): void;
}

let seam: StaffTenantAccessSeam | null = null;

/** Sets (or clears, with null) the test seam of `staffTenantDb`. Tests only. */
export function setStaffTenantAccessForTests(next: StaffTenantAccessSeam | null): void {
  seam = next ? { ...next } : null;
}

/** The tenants each request already logged (one row per request and tenant). */
const logged = new WeakMap<AdminContext, Set<string>>();

const isAccess = (value: unknown): value is StaffTenantAccess =>
  (STAFF_TENANT_ACCESS as readonly unknown[]).includes(value);

/** The `CONFLICT` every staff procedure's contract has, as `tenants.export` answers it. */
function deletionError(reason = 'deletion_running'): ORPCError<'CONFLICT', { reason: string }> {
  const { status, message } = ADMIN_ERRORS.CONFLICT;
  const data = { reason };
  return new ORPCError('CONFLICT', { defined: true, status, message, data });
}

/** What the caller is told when the row cannot be written: a deletion closed the tenant, else the error itself. */
async function refusalOf(error: unknown, tenantId: string): Promise<unknown> {
  if (!(error instanceof TenantMovingError)) return error;
  const [begun] = await authDb('admin').query(
    `select 1 as one from platform.tenant_operations o
      where o.tenant_id = $1::uuid and ${removalBegunSql('o')} limit 1`,
    [tenantId],
  );
  return begun ? deletionError('deletion_begun') : error;
}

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
  if (!isAccess(access)) throw new TypeError(`staffTenantDb: unknown access ${String(access)}`);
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
  if (await deletionRunning(tenantId)) throw deletionError();
  const key = tenantId.toLowerCase();
  if (!logged.get(context)?.has(key)) {
    const staffName = await staffDisplayName(authDb('admin'), context.staff.staffId);
    const detail: JsonObject = staffName === null ? { procedure } : { procedure, staffName };
    await commitChange(getTenantDb(tenantId, role), {
      actor: { userId: null, staffId: context.staff.staffId, requestId: context.requestId },
      action: `staff_access.${access}`,
      object: { kind: 'tenant', id: tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => {
        await seam?.write?.(entry);
        return null;
      },
      audit: () => detail,
      events: () => [{ topic: STAFF_ACCESS_TOPIC, payload: { access } }],
    }).catch(async (error: unknown) => {
      throw await refusalOf(error, tenantId);
    });
    const done = logged.get(context) ?? new Set<string>();
    done.add(key);
    logged.set(context, done);
    // Looked at again now that the row is there: a deletion claimed since the look above may
    // have kept the log's tail before the row committed. One claimed after this finds the row.
    if (await deletionRunning(tenantId)) throw deletionError();
  }
  const db = getTenantDb(tenantId, role);
  seam?.opened?.(entry);
  return db;
}
