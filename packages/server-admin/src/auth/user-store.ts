// The rows of `staff."user"` for the staff-user procedures (`../procedures/staff-users.ts`, docs/
// design/part-12.md 2.3, 2.4 and 4.2) and for `ensureStaffUser`: list, read one, write one (insert
// refusing a taken address, or create-or-update for the seed), change the role, disable or enable,
// and end a person's sessions and support access. Every write runs on the caller's transaction;
// the procedures take `lockStaffChanges` first, and decide whether the write may happen. The SQL
// lives here because SQL naming a `staff.` or `auth.` table is allowed only in the sign-in folder
// (`pnpm check:auth-imports`).
import type { SqlRunner } from '@erp/db';
import { STAFF_ENROL_DAYS } from './enrolment.ts';

/** A row of `staff."user"` as the staff screens see it. */
export interface StaffUserRow {
  staffId: string;
  name: string;
  email: string;
  roleKey: string | null;
  /** `banned` is true. */
  disabled: boolean;
  /** An authenticator is enrolled: marked (`two_factor_enabled`) and confirmed. */
  twoFactor: boolean;
  /** ISO, UTC. */
  createdAt: string;
  /** Until when an authenticator may be enrolled (ISO, UTC); null: closed. */
  enrolUntil: string | null;
}

type Row = {
  id: string;
  name: string;
  email: string;
  role_key: string | null;
  banned: boolean | null;
  two_factor_enabled: boolean | null;
  created_at: Date | string;
  enrol_until: Date | string | null;
};

const SELECT = `select u.id::text as id, u.name, u.email, u.role_key, u.banned,
          (u.two_factor_enabled is true and exists (
             select 1 from staff.two_factor f where f.user_id = u.id and f.verified is not false
           )) as two_factor_enabled,
          u.created_at, u.enrol_until
     from staff."user" u`;

const rowOf = (r: Row): StaffUserRow => ({
  staffId: r.id,
  name: r.name,
  email: r.email,
  roleKey: r.role_key,
  disabled: r.banned === true,
  twoFactor: r.two_factor_enabled === true,
  createdAt: new Date(r.created_at).toISOString(),
  enrolUntil: r.enrol_until === null ? null : new Date(r.enrol_until).toISOString(),
});

/** Every staff user, disabled ones included, by address. */
export async function listStaffUserRows(db: SqlRunner): Promise<StaffUserRow[]> {
  const rows = await db.query<Row>(`${SELECT} order by u.email, u.id`);
  return rows.map(rowOf);
}

/** The ids of the staff users who have the role. */
export async function staffIdsOfRole(tx: SqlRunner, roleKey: string): Promise<string[]> {
  const rows = await tx.query<{ id: string }>(
    'select u.id::text as id from staff."user" u where u.role_key = $1 order by u.id',
    [roleKey],
  );
  return rows.map((r) => r.id);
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
 * enables them (the seed, `pnpm staff:owner` and tests, `ensureStaffUser`). Both give the person the
 * days to enrol an authenticator, from now.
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
         enrol_until = excluded.enrol_until, updated_at = now()`;
  const rows = await tx.query<{ id: string }>(
    `insert into staff."user"
       (id, name, email, email_verified, two_factor_enabled, role_key, created_at, updated_at,
        enrol_until)
     values ($1, $2, $3, true, $4, $5, now(), now(), now() + make_interval(days => $6::int))
     ${onConflict}
     returning id::text as id`,
    [user.id, user.name, user.email, user.twoFactor, user.roleKey, STAFF_ENROL_DAYS],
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

/**
 * Gives the staff user the days to enrol an authenticator, from now, and returns their end (ISO).
 * Null, and nothing written, for one who has a confirmed authenticator. A mark without a confirmed
 * authenticator goes: with it the person would be asked for a code nobody has.
 */
export async function openStaffEnrolment(tx: SqlRunner, staffId: string): Promise<string | null> {
  // The row first: a confirmation that holds it is then decided before the authenticator is read.
  await tx.query('select 1 from staff."user" where id = $1::uuid for update', [staffId]);
  const rows = await tx.query<{ enrol_until: Date | string }>(
    `update staff."user" u
        set enrol_until = now() + make_interval(days => $2::int),
            two_factor_enabled = false, updated_at = now()
      where u.id = $1::uuid
        and not exists (
          select 1 from staff.two_factor f where f.user_id = u.id and f.verified is not false
        )
      returning u.enrol_until`,
    [staffId, STAFF_ENROL_DAYS],
  );
  return rows[0] ? new Date(rows[0].enrol_until).toISOString() : null;
}

/**
 * The staff users who may sign in and have had no confirmed authenticator for a day of their time
 * to enrol (`enrol_until` less the days it gives, plus one), by id. On the database's clock.
 */
export async function staffWithoutAuthenticator(db: SqlRunner): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    `select u.id::text as id
       from staff."user" u
      where u.banned is not true
        and (u.enrol_until is null
             or u.enrol_until < now() + make_interval(days => $1::int - 1))
        and not exists (
          select 1 from staff.two_factor f where f.user_id = u.id and f.verified is not false
        )
      order by u.id
      limit 1000`,
    [STAFF_ENROL_DAYS],
  );
  return rows.map((r) => r.id);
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
