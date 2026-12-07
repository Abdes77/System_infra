// The names of staff members, for screens that say who did something. Staff tables are read only
// in this folder (`pnpm check:auth-imports`).
import { authDb } from '@erp/db';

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
