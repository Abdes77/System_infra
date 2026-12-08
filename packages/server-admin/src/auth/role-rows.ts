// The permissions column of a staff role, for the gate's reader (`../staff-roles.ts`). Staff tables
// are read only in this folder (`pnpm check:auth-imports`).
import { authDb } from '@erp/db';

/** The `permissions` of the row of `staff.roles` with this key, as stored; `null` when no row. */
export async function readStaffRolePermissions(key: string): Promise<string[] | null> {
  const rows = await authDb('admin').query<{ permissions: string[] | null }>(
    'select permissions from staff.roles where key = $1',
    [key],
  );
  const row = rows[0];
  if (!row) return null;
  return [...(row.permissions ?? [])];
}
