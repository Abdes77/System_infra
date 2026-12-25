// The tenant's half of the record that a member of the platform's staff looked at its tests (design
// part 43): an audit row and a notification to the tenant's administrators, once per staff member and
// UTC day. The caller (@erp/server-admin, `noteStaffRead`) shows nothing before this is committed.
import { AUDIT_LOG_SOURCE, commitChange, type SqlRunner, type TenantDb } from '@erp/db';
import { STAFF_READ_TESTS } from '../notifications/kinds.ts';
import { MAX_RECIPIENTS, notify } from '../notifications/notify.ts';
import { tenantAdmins } from '../tenant-admins.ts';

/** The action of the audit row in both homes, and the topic of the tenant's event. */
export const STAFF_READ_ACTION = 'experiments.staff_read';

/** Leaves the change without a trace: another call has written the row of the day. */
class AlreadyNotedError extends Error {}

/**
 * Whether the row of `day` is there. The day stands in the row's detail, because `at` is the clock of
 * the database. A row about a day is written on that day, so only the ids of the last two days by
 * that clock are read, not the whole log.
 */
async function isNoted(
  conn: SqlRunner,
  tenantId: string,
  staffId: string,
  day: string,
): Promise<boolean> {
  const [row] = await conn.query(
    `select 1 from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.id >= tenant_fn.uuid7_floor(now() - interval '2 days')
        and a.action = $2 and a.actor_staff_id = $3::uuid and a.detail->>'day' = $4
      limit 1`,
    [tenantId, STAFF_READ_ACTION, staffId, day],
  );
  return row !== undefined;
}

/**
 * Records in the tenant that the staff member looked at its tests on the UTC day of `now`, and tells
 * its administrators; `added` is false when that was recorded before. `db` must be of the role
 * `admin`: no other app role reads the audit log. The row and the notification hold no name; the
 * tenant's log shows the staff member's display name beside the row, from the `staff_access.*` row
 * the staff request wrote before it (`auditStaffNames`).
 */
export async function commitStaffRead(
  db: TenantDb,
  { staffId, requestId }: { staffId: string; requestId: string },
  now: Date,
): Promise<{ added: boolean }> {
  const { tenantId } = db;
  const day = now.toISOString().slice(0, 10);
  // Most reads of a day end here, without a walk over the tenant's members.
  if (await db.read((tx) => isNoted(tx, tenantId, staffId, day))) return { added: false };
  // The oldest members first; more than `notify` takes would make every look of the staff fail.
  const admins = (await tenantAdmins(tenantId)).slice(0, MAX_RECIPIENTS);
  try {
    await commitChange(db, {
      actor: { userId: null, staffId, requestId },
      action: STAFF_READ_ACTION,
      object: { kind: 'staff', id: staffId },
      authorize: async () => {},
      validate: async (tx) => {
        await tx.query(
          `select pg_advisory_xact_lock(hashtextextended(
             'tenant.staff_read:' || ($1::uuid)::text || ':' || ($2::uuid)::text || ':' || $3::text, 0))`,
          [tenantId, staffId, day],
        );
        // A statement of its own: it sees what the call it waited for has committed.
        if (await isNoted(tx, tenantId, staffId, day)) throw new AlreadyNotedError();
      },
      apply: (tx) =>
        notify(tx, {
          kind: STAFF_READ_TESTS.key,
          userIds: admins.map((admin) => admin.userId),
          dedupeKey: `${STAFF_READ_TESTS.key}:${staffId}:${day}`,
        }),
      audit: () => ({ day }),
      events: () => [{ topic: STAFF_READ_ACTION, payload: { day } }],
    });
  } catch (error) {
    if (error instanceof AlreadyNotedError) return { added: false };
    throw error;
  }
  return { added: true };
}
