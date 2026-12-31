// The outbox handler of `staff_access.started` (docs/design/part-01.md 2.10): when staff sign in
// as one of a tenant's users, each admin of the tenant gets an email naming the staff member, the
// user and the time. The event carries the id of the `tenant.staff_access` row; the row is read
// through `getTenantDb`. A failed send, and a tenant's database that does not take the event's end (it
// moves), make the outbox send the whole event again; the key of each email, event and admin, keeps an
// admin who already got it from getting a second copy. Every message sent is counted as `emails_sent`
// of the event's tenant, once.
import { getTenantDb, type OutboxDelivery } from '@erp/db';
import { sendEmail } from './adapters/email.ts';
import { listTenantMembers } from './auth/index.ts';
import { staffAccessMessage } from './emails/index.ts';
import { tenantAdmins } from './tenant-admins.ts';

type AccessRow = {
  staff_name: string;
  user_id: string;
  started_at: Date;
  expires_at: Date;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function staffAccessStarted(event: OutboxDelivery): Promise<void> {
  const id = (event.payload as { id?: unknown } | null)?.id;
  if (typeof id !== 'string' || !UUID.test(id)) {
    throw new Error(`staff_access.started ${event.id}: the payload has no row id`);
  }
  const rows = await getTenantDb(event.tenantId).read((tx) =>
    tx.query<AccessRow>(
      `select staff_name, user_id::text as user_id, started_at, expires_at
         from tenant.staff_access where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );
  const row = rows[0];
  if (!row) throw new Error(`staff_access.started ${event.id}: row ${id} not found`);

  const members = await listTenantMembers(event.tenantId);
  const user = members.find((m) => m.userId === row.user_id);
  const admins = await tenantAdmins(event.tenantId);

  // Every admin is tried; one failure does not keep the others from their mail, and the
  // outbox retries the event afterwards.
  const failures: unknown[] = [];
  for (const admin of admins) {
    if (!admin.email) continue;
    try {
      const message = await staffAccessMessage(admin.email, {
        staffName: row.staff_name,
        userName: user?.name || user?.email || '',
        userEmail: user?.email ?? '',
        startedAt: new Date(row.started_at),
        expiresAt: new Date(row.expires_at),
      });
      // Platform mail (design part 9, 2.23): the platform tells the admins what its own staff
      // did; it never goes from the tenant's sender. Sent for the event's tenant: counted as its
      // `emails_sent` (design part 11, 2.19). The key: an event that is sent again, because another
      // mail failed or the tenant's database did not take its end, mails nobody twice.
      await sendEmail({
        ...message,
        platform: true,
        tenantId: event.tenantId,
        idempotencyKey: `staff_access.started:${event.id}:${admin.userId}`,
      });
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new Error(
      `staff_access.started ${event.id}: ${failures.length} of ${admins.length} emails failed`,
      { cause: failures[0] },
    );
  }
}
