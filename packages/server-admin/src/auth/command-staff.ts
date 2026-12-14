// The staff member behind a terminal command (`pnpm tenant:restore`, docs/design/part-38.md §4.5):
// found by email address, with the role key and whether the account is disabled. The command
// reads the role's permissions with `tableRolePermissions` (`../staff-roles.ts`) and refuses a
// missing, disabled or unpermitted member. The SQL lives here because SQL naming a `staff.` table
// is allowed only in the sign-in folder (`pnpm check:auth-imports`).
import { authDb } from '@erp/db';

export interface CommandStaff {
  staffId: string;
  email: string;
  /** The key of the member's role, or null when it has none (it then holds nothing). */
  roleKey: string | null;
  /** `banned` is true. */
  disabled: boolean;
}

type Row = { id: string; email: string; role_key: string | null; banned: boolean | null };

/** The staff user with this address (compared trimmed and in lower case), or null. */
export async function findStaffByEmail(email: string): Promise<CommandStaff | null> {
  const rows = await authDb('admin').query<Row>(
    `select u.id::text as id, u.email, u.role_key, u.banned
       from staff."user" u
      where lower(btrim(u.email)) = lower(btrim($1))
      order by u.id
      limit 1`,
    [email],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    staffId: row.id,
    email: row.email,
    roleKey: row.role_key,
    disabled: row.banned === true,
  };
}
