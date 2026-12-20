// Who a document is built for (design part 10, 2.14): the person who asked, as a request of theirs
// would read. There is no second "act as user" helper: this is `recipientAccess` of T07A, which
// builds the member's access with `accessFor` (the roles they hold now, the tenant's features,
// the person as the store's actor) and is null for someone who is no longer a member or a tenant
// that is not active. Every read of a print goes through the `store` returned here.
import type { TenantDb } from '@erp/db';
import type { RecordStore } from '@erp/records';
import type { MemberAccess } from '../context.ts';
import { recipientAccess } from '../notifications/recipient.ts';

export interface PrintAccess {
  /** The person's resolved configuration, schema, policy and store. */
  access: MemberAccess;
  /** The person's record store (the same as `access.store`). */
  store: RecordStore;
  /** The person's language for notifications, else `en`. */
  locale: string;
}

/**
 * The access of `userId` in `tenantId` for printing, with `requestId` as the audit request id of
 * the store; null for a non-member or an inactive tenant. `db` is the tenant's database.
 */
export async function printAccess(
  db: TenantDb,
  tenantId: string,
  userId: string,
  requestId: string,
): Promise<PrintAccess | null> {
  const recipient = await recipientAccess(db, tenantId, userId, requestId);
  if (!recipient) return null;
  return { access: recipient.access, store: recipient.store, locale: recipient.locale };
}
