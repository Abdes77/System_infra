// The row a staff touch leaves in the tenant's own audit log (autobuild/SPEC.md Q12.119), written
// before anything of the tenant is read: actor the staff member (`userId` null), action
// `staff_access.<access>`, object the tenant, detail `{ procedure, staffName }` (the dotted staff
// procedure path and the staff member's display name, left out when there is none; never an email
// address, never a record or input value), with the event `staff_access.logged` (no handler). The
// tenant's admins see each staff touch of their data in their log; `platform.staff_audit` keeps the
// staff side. When the row cannot be written the caller throws and nothing was read (fail closed).
//
// While a deletion of the tenant runs the touch is refused (`CONFLICT` `deletion_running`, T11F): a
// row written after the deletion kept the log's tail would be purged without being kept. The caller
// looks before the row and again after it committed (`refuseDeletion`), so work begins only on a row
// that a deletion beginning later still finds. A deletion past its line has closed the tenant's
// database for every write (`hosting.tenants`), also when it failed: the row cannot be written, so the
// answer is the same `CONFLICT`, reason `deletion_begun`.
//
// Two callers: the runner of the staff tasks (`runner.ts`), and `staffTenantDb` (`../tenant-access.ts`)
// for the requests that still open the tenant themselves.
import { ADMIN_ERRORS } from '@erp/api-contract-admin';
import { authDb, commitChange, type JsonObject, type TenantDb, TenantMovingError } from '@erp/db';
import { ORPCError } from '@orpc/server';
import { staffDisplayName } from '../auth/names.ts';
import { deletionRunning, removalBegunSql } from '../lifecycle/operations.ts';

/** Why the staff side opens a tenant database; the row's action is `staff_access.<access>`. */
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
] as const;
export type StaffTenantAccess = (typeof STAFF_TENANT_ACCESS)[number];

export const isStaffTenantAccess = (value: unknown): value is StaffTenantAccess =>
  (STAFF_TENANT_ACCESS as readonly unknown[]).includes(value);

/**
 * The role a request opens the tenant with, as it did before the log: `client` (the process role of
 * the staff API) or `admin`.
 */
export type StaffTenantRole = 'client' | 'admin';

/** The topic of the event each row writes; no outbox handler takes it. */
export const STAFF_ACCESS_TOPIC = 'staff_access.logged';

/** What one touch of a tenant is about, as the test seam sees it. */
export interface StaffTenantAccessEntry {
  tenantId: string;
  access: StaffTenantAccess;
  /** `reach`: a staff task, opened by the reach of the database. */
  role: StaffTenantRole | 'reach';
  procedure: string;
  staffId: string;
  requestId: string;
}

/** The test seam of the rows (`setStaffTenantAccessForTests`). */
export interface StaffTenantAccessSeam {
  /**
   * Runs inside the transaction that writes the row, before it commits; a throw stands for a row
   * that cannot be written (the transaction rolls back and the caller throws it).
   */
  write?(entry: StaffTenantAccessEntry): void | Promise<void>;
  /** Called with each touch that may begin, after its row committed. */
  opened?(entry: StaffTenantAccessEntry): void;
}

let seam: StaffTenantAccessSeam | null = null;

/** Sets (or clears, with null) the test seam of the rows. Tests only. */
export function setStaffTenantAccessForTests(next: StaffTenantAccessSeam | null): void {
  seam = next ? { ...next } : null;
}

/** Tells the test seam that the work of `entry` may begin. */
export const accessOpened = (entry: StaffTenantAccessEntry): void => seam?.opened?.(entry);

/** The `CONFLICT` every staff procedure's contract has, as `tenants.export` answers it. */
export function conflict(
  reason: string,
  fields?: string[],
): ORPCError<'CONFLICT', { reason: string; fields?: string[] }> {
  const { status, message } = ADMIN_ERRORS.CONFLICT;
  const data = { reason, ...(fields ? { fields } : {}) };
  return new ORPCError('CONFLICT', { defined: true, status, message, data });
}

/** Throws `CONFLICT` `deletion_running` while a deletion of the tenant is `running`. */
export async function refuseDeletion(tenantId: string): Promise<void> {
  if (await deletionRunning(tenantId)) throw conflict('deletion_running');
}

/** What the caller is told when the row cannot be written: a deletion closed the tenant, else the error itself. */
async function refusalOf(error: unknown, tenantId: string): Promise<unknown> {
  if (!(error instanceof TenantMovingError)) return error;
  const [begun] = await authDb('admin').query(
    `select 1 as one from platform.tenant_operations o
      where o.tenant_id = $1::uuid and ${removalBegunSql('o')} limit 1`,
    [tenantId],
  );
  return begun ? conflict('deletion_begun') : error;
}

/**
 * Writes the row of `entry` in the tenant database `db`. Throws when it cannot be written: `CONFLICT`
 * `deletion_begun` for a tenant whose deletion began to remove its data and failed, else the error.
 */
export async function writeAccessRow(db: TenantDb, entry: StaffTenantAccessEntry): Promise<void> {
  const { tenantId, access, procedure, staffId, requestId } = entry;
  const staffName = await staffDisplayName(authDb('admin'), staffId);
  const detail: JsonObject = staffName === null ? { procedure } : { procedure, staffName };
  try {
    await commitChange(db, {
      actor: { userId: null, staffId, requestId },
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
    });
  } catch (error) {
    throw await refusalOf(error, tenantId);
  }
}
