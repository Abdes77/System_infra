// Who a document is built for (design part 10, 2.14): the person who asked, as a request of theirs
// would read. There is no second "act as user" helper: this is `recipientAccess` of T07A, which
// builds the member's access with `accessFor` (the roles they hold now, the tenant's features,
// the person as the store's actor) and is null for someone who is no longer a member or a tenant
// that is not active. Every read of a print goes through the `store` returned here.
import type { Actor, TenantDb } from '@erp/db';
import { actionPolicy } from '@erp/permissions';
import { createRecordStore, type RecordStore } from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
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

/** What a server PDF is built with: the person's access narrowed to what they may export. */
export interface ExportAccess {
  /** `policy` of `access` under `actionPolicy(…, 'export')`, as the store applies it. */
  policy: MemberAccess['policy'];
  /** A store of that policy: it reads only records whose type's `read` and `export` both hold. */
  store: RecordStore;
}

/**
 * The access a server PDF is built with (design part 12, 2.14; T12DS03b): the person's policy
 * under `actionPolicy(policy, 'export')`, so the printed record and every related or child record
 * the document reads follow their own type's `export` rule (and `read`), never more than the
 * person reads. Its store writes nothing (the export policy allows no write). `actor` is the
 * person as the store's actor. With `rollups` the store may answer totals from stored totals, for
 * the rule of this very policy (permissions.md §5.2): only a report export asks for it.
 */
export function exportAccess(
  db: TenantDb,
  access: Pick<MemberAccess, 'schema' | 'policy'>,
  actor: Actor,
  options: { rollups?: boolean } = {},
): ExportAccess {
  const policy = effectivePolicy(actionPolicy(access.policy, 'export'), access.schema);
  const deps = { db, schema: access.schema, policy, actor };
  const rollups = options.rollups === true ? { rollups: true } : {};
  return { policy, store: createRecordStore({ ...deps, ...rollups }) };
}
