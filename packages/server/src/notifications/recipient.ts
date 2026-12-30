// The recipient of a notification, as a job that mails it sees them (docs/design/part-07.md 2.4
// and 4.1): their record store, built by `accessFor` of `../context.ts`, the code a request of
// theirs runs, with the tenant's features and the recipient as the store's actor; their language;
// their address and name; and the whole access (`access`, for printing as them, design part 10
// 2.14). Roles cannot be given: `accessFor` reads the ones the recipient holds.
// Membership is read now from the sign-in library, never from the people cache, so someone who
// is no longer a member gets nothing. The store is used only to read (`getMany`, `labels`).
import { platformApi, type TenantDb } from '@erp/db';
import type { RecordStore } from '@erp/records';
import { tenantMember } from '../auth/members.ts';
import { type AccessOptions, accessFor, type MemberAccess } from '../context.ts';

export interface Recipient {
  /** The recipient's whole access (configuration, schema, policy, store) from `accessFor`. */
  access: MemberAccess;
  /** The recipient's record store: what a request of theirs would read. */
  store: RecordStore;
  /** From `notification_users`, else `en`. */
  locale: string;
  email: string;
  name: string;
}

/**
 * The access of `userId` in `tenantId` for a job whose request id is `requestId`, or null when
 * they are not a member of the tenant now, or the tenant is gone. `db` is the tenant's database.
 * `staffId` is the staff member of the support session that left the job its work, when there was
 * one: it is part of the actor, so what the job writes as the person says who was acting, as a
 * request of that session does (repair F4). It gives no right: the access is the person's.
 * `options` are those of `accessFor`: a job that needs the rights of this moment hands in caches of
 * its own, the shared ones keep roles and attributes for 30 seconds.
 */
export async function recipientAccess(
  db: TenantDb,
  tenantId: string,
  userId: string,
  requestId: string,
  staffId: string | null = null,
  options?: AccessOptions,
): Promise<Recipient | null> {
  if (db.tenantId !== tenantId) {
    throw new Error('recipientAccess: the database is not of the tenant');
  }
  const member = await tenantMember(tenantId, userId);
  if (!member) return null;
  const runtime = await platformApi().tenant_runtime(tenantId);
  if (runtime?.status !== 'active') return null;
  const access = await accessFor(
    {
      tenantId,
      user: { id: member.userId },
      features: runtime.features,
      db,
      actor: { userId: member.userId, staffId, requestId },
    },
    options,
  );
  const [row] = await db.read((tx) =>
    tx.query<{ locale: string | null }>(
      `select locale from tenant.notification_users
        where tenant_id = $1::uuid and user_id = $2::uuid`,
      [tx.tenantId, member.userId],
    ),
  );
  return {
    access,
    store: access.store,
    locale: row?.locale || 'en',
    email: member.email,
    name: member.name,
  };
}
