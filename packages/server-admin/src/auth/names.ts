// The names of staff members, for screens that say who did something. Staff tables are read only
// in this folder (`pnpm check:auth-imports`).
import { authDb, type SqlRunner } from '@erp/db';

/** Staff id to display name (the name, else the email) for the ids that exist. */
export async function staffNames(ids: readonly string[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return new Map();
  const rows = await authDb('admin').query<{ id: string; name: string; email: string }>(
    `select id::text as id, name, email from staff."user" where id::text = any($1::text[])`,
    [wanted],
  );
  return new Map(rows.map((r) => [r.id, r.name || r.email]));
}

/** An email address anywhere in a text. */
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;

/**
 * The name a tenant is shown for a staff member (`tenant.staff_access`, docs/design/part-01.md
 * 2.10): the staff member's name only, never the email address; null when the name is blank,
 * holds an email address (a staff user entered with the address as the name) or the staff member
 * does not exist.
 */
export async function staffDisplayName(conn: SqlRunner, staffId: string): Promise<string | null> {
  const [row] = await conn.query<{ name: string }>(
    'select name from staff."user" where id = $1::uuid',
    [staffId],
  );
  const name = row?.name.trim() ?? '';
  return name === '' || EMAIL.test(name) ? null : name;
}
