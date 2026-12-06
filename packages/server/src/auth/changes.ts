// Organization, member and invitation changes of the sign-in library become one audit row and
// one outbox row each, through commitChange on the tenant whose id is the organization id
// (docs/contracts/tenancy.md §7.3). The rows are written after the library's change, in their
// own transaction; a failure there fails the request.
import { commitChange, getTenantDb, type Json } from '@erp/db';

export type ChangeAction =
  | 'organization.create'
  | 'organization.update'
  | 'member.add'
  | 'member.update'
  | 'member.remove'
  | 'invitation.create'
  | 'invitation.cancel'
  | 'invitation.reject'
  | 'invitation.accept';

export interface RequestActor {
  userId: string | null;
  staffId: string | null;
  requestId: string;
}

/** Writes the audit row and the outbox row of one change. */
export async function recordChange(
  tenantId: string,
  actor: RequestActor,
  action: ChangeAction,
  objectId: string,
  detail: { [key: string]: Json },
): Promise<void> {
  const kind = action.split('.')[0] as string;
  await commitChange(getTenantDb(tenantId), {
    actor,
    action,
    object: { kind, id: objectId },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => detail,
    audit: (result) => result,
    events: (result) => [{ topic: action, payload: { id: objectId, ...result } }],
  });
}
