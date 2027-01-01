// The check of one connection's role (docs/contracts/tenancy.md §4.3): `assertSafeDbRole`
// (role-safety.ts), the identity check of a reporting copy (reporting.ts) and the standby
// switch-over (tools/standby/switch.mjs) all ask it. A file of its own because reporting.ts is
// loaded by tenant-db.ts, and role-safety.ts needs the lists of databases, which load tenant-db.ts.
import postgres, { type ISql } from 'postgres';
import type { UnsafeDbRoleReason } from './contract.ts';
import { JSON_TYPES } from './json-types.ts';
import { NoAnswerError } from './no-answer.ts';

// `$1` is the role to check; null checks the connection's own role (`current_user`).
const CHECK = `
  select r.rolsuper as superuser,
         r.rolbypassrls as bypassrls,
         exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'tenant' and c.relkind in ('r', 'p', 'v', 'm', 'f')
                    and pg_has_role(r.rolname, c.relowner, 'MEMBER')) as owns_tenant_table,
         exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname in ('platform', 'staff') and c.relkind in ('r', 'p', 'v', 'm', 'f')
                    and (has_table_privilege(r.rolname, c.oid,
                           'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
                      or has_any_column_privilege(r.rolname, c.oid,
                           'SELECT, INSERT, UPDATE, REFERENCES'))) as platform_privilege
    from pg_roles r where r.rolname = coalesce($1::name, current_user)`;

/** The check of `role` (null: the connection's own role) over `sql`, in the order of ORDER. */
async function reasonOver(
  sql: ISql,
  role: string | null,
  kind: 'client' | 'admin',
): Promise<UnsafeDbRoleReason | null> {
  const [row] = await sql.unsafe(CHECK, [role]);
  if (!row) return 'superuser';
  if (row.superuser) return 'superuser';
  if (row.bypassrls) return 'bypassrls';
  if (row.owns_tenant_table) return 'owns-tenant-table';
  if (kind === 'client' && row.platform_privilege) return 'platform-privilege';
  return null;
}

/**
 * The first reason why the role named `role` is not a safe role of `kind` in the database of
 * `sql` (any connection or transaction there, whatever its own role), or null when it is safe: the
 * check of `assertSafeDbRole` for a named role. A role that does not exist reads `superuser`, as
 * the connection's own role without a row does.
 */
export function unsafeRoleReason(
  sql: ISql,
  role: string,
  kind: 'client' | 'admin',
): Promise<UnsafeDbRoleReason | null> {
  return reasonOver(sql, role, kind);
}

/** How long an answer waits for its connection to close. What is not closed then goes on closing. */
const CLOSE_MS = 100;

/**
 * Why the role that `url` connects as is unsafe for `kind`, or null. Internal to this package:
 * `assertSafeDbRole` and the identity check of a reporting copy (reporting.ts) call it. It rejects
 * with NoAnswerError after `limitMs`, and opens nothing when `signal` is over already.
 */
export async function unsafeReason(
  url: string,
  kind: 'client' | 'admin',
  limitMs?: number,
  signal?: AbortSignal,
): Promise<UnsafeDbRoleReason | null> {
  if (signal?.aborted) throw new Error('the check was over before this database had its turn');
  const sql = postgres(url, { max: 1, onnotice: () => {}, types: JSON_TYPES });
  // Drops the connection whatever it waits for: to open, to sign in or for the answer.
  const drop = () => void sql.end({ timeout: 0 });
  let late: NoAnswerError | undefined;
  const timer =
    limitMs === undefined
      ? undefined
      : setTimeout(() => {
          late = new NoAnswerError(limitMs);
          drop();
        }, limitMs);
  signal?.addEventListener('abort', drop, { once: true });
  try {
    return await reasonOver(sql, null, kind);
  } catch (error) {
    throw late ?? error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', drop);
    // The caller may have little time left: a slow close must not keep an unsafe role from being told.
    let waited: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      sql.end({ timeout: 5 }),
      new Promise<void>((resolve) => {
        waited = setTimeout(resolve, CLOSE_MS);
      }),
    ]);
    clearTimeout(waited);
  }
}
