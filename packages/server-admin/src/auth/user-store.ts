// The rows of `staff."user"` for the staff-user procedures (`../procedures/staff-users.ts`, docs/
// design/part-12.md 2.3, 2.4 and 4.2) and for `ensureStaffUser`: list, read one, write one (insert
// refusing a taken address, or create-or-update for the seed), change the role, disable or enable,
// and end a person's sessions and support access. Every write runs on the caller's transaction;
// the procedures take `lockStaffChanges` first, and decide whether the write may happen. The SQL
// lives here because SQL naming a `staff.` or `auth.` table is allowed only in the sign-in folder
// (`pnpm check:auth-imports`).
import type { SqlRunner } from '@erp/db';

/** A row of `staff."user"` as the staff screens see it. */
export interface StaffUserRow {
  staffId: string;
  name: string;
  email: string;
  roleKey: string | null;
  /** `banned` is true. */
  disabled: boolean;
  /** `two_factor_enabled` is true: an authenticator is enrolled. */
  twoFactor: boolean;
  /** ISO, UTC. */
  createdAt: string;
}

type Row = {
  id: string;
  name: string;
  email: string;
  role_key: string | null;
  banned: boolean | null;
  two_factor_enabled: boolean | null;
  created_at: Date | string;
};

const SELECT = `select u.id::text as id, u.name, u.email, u.role_key, u.banned,
          u.two_factor_enabled, u.created_at
     from staff."user" u`;

const rowOf = (r: Row): StaffUserRow => ({
  staffId: r.id,
  name: r.name,
  email: r.email,
  roleKey: r.role_key,
  disabled: r.banned === true,
  twoFactor: r.two_factor_enabled === true,
  createdAt: new Date(r.created_at).toISOString(),
});

/** Every staff user, disabled ones included, by address. */
export async function listStaffUserRows(db: SqlRunner): Promise<StaffUserRow[]> {
  const rows = await db.query<Row>(`${SELECT} order by u.email, u.id`);
  return rows.map(rowOf);
}

/** The staff user with this id (a uuid, checked by the caller), or null. */
export async function readStaffUserRow(
  db: SqlRunner,
  staffId: string,
): Promise<StaffUserRow | null> {
  const rows = await db.query<Row>(`${SELECT} where u.id = $1::uuid`, [staffId]);
  return rows[0] ? rowOf(rows[0]) : null;
}

/** True when a staff user has this address, compared trimmed and in lower case. */
export async function staffEmailTaken(db: SqlRunner, email: string): Promise<boolean> {
  const rows = await db.query<{ n: number }>(
    'select count(*)::int as n from staff."user" where lower(btrim(email)) = lower(btrim($1))',
    [email],
  );
  return Number(rows[0]?.n ?? 0) > 0;
}

export interface StaffUserWrite {
  /** A new id from `newId()`; an existing user keeps theirs when `existing` is `update`. */
  id: string;
  name: string;
  /** Trimmed and in lower case. */
  email: string;
  roleKey: string;
  /** Whether an authenticator is enrolled (`two_factor_enabled`). */
  twoFactor: boolean;
}

/**
 * Writes a staff user on the caller's transaction and returns its id. `existing: 'refuse'` inserts
 * only when no user has the address and returns null otherwise (nothing written); `'update'`
 * brings an existing user of that address to the given name, role and authenticator state and
 * enables them (the seed and tests, `ensureStaffUser`).
 */
export async function writeStaffUserRow(
  tx: SqlRunner,
  user: StaffUserWrite,
  existing: 'refuse' | 'update',
): Promise<string | null> {
  const onConflict =
    existing === 'refuse'
      ? 'on conflict (email) do nothing'
      : `on conflict (email) do update set
         name = excluded.name, email_verified = true, banned = false,
         two_factor_enabled = excluded.two_factor_enabled, role_key = excluded.role_key,
         updated_at = now()`;
  const rows = await tx.query<{ id: string }>(
    `insert into staff."user"
       (id, name, email, email_verified, two_factor_enabled, role_key, created_at, updated_at)
     values ($1, $2, $3, true, $4, $5, now(), now())
     ${onConflict}
     returning id::text as id`,
    [user.id, user.name, user.email, user.twoFactor, user.roleKey],
  );
  return rows[0] ? String(rows[0].id) : null;
}

/** Gives the staff user another role. */
export async function setStaffUserRole(
  tx: SqlRunner,
  staffId: string,
  roleKey: string,
): Promise<void> {
  await tx.query(`update staff."user" set role_key = $2, updated_at = now() where id = $1::uuid`, [
    staffId,
    roleKey,
  ]);
}

/**
 * Disables (`reason` given: `banned`, that reason, no automatic end) or enables (`reason` null:
 * not banned, no reason, no end) the staff user.
 */
export async function setStaffUserDisabled(
  tx: SqlRunner,
  staffId: string,
  reason: string | null,
): Promise<void> {
  await tx.query(
    `update staff."user"
        set banned = $2, ban_reason = $3, ban_expires = null, updated_at = now()
      where id = $1::uuid`,
    [staffId, reason !== null, reason],
  );
}

/** Ends every staff session of the staff user (the next request of one is `401`). */
export async function endStaffSessions(tx: SqlRunner, staffId: string): Promise<void> {
  await tx.query('delete from staff.session where user_id = $1::uuid', [staffId]);
}

/** Whose support access to end: one staff user, or every holder of a role. */
export type SupportHolders = { staffId: string } | { roleKey: string };

/**
 * Ends the support access of a staff user or of every holder of a role: the tenant sessions they
 * opened (`auth.session` with `support_staff_id`) and the support hand-offs they made and nobody
 * redeemed yet (`platform.handoffs`, kind `support`, `used_at` null).
 */
export async function endSupportAccess(tx: SqlRunner, who: SupportHolders): Promise<void> {
  const holders =
    'staffId' in who
      ? { sql: 'select $1::uuid', param: who.staffId }
      : { sql: 'select u.id from staff."user" u where u.role_key = $1', param: who.roleKey };
  await tx.query(`delete from auth.session where support_staff_id in (${holders.sql})`, [
    holders.param,
  ]);
  await tx.query(
    `delete from platform.handoffs
      where kind = 'support' and used_at is null and staff_id in (${holders.sql})`,
    [holders.param],
  );
}
