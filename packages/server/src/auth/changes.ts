// Organization, member and invitation changes of the sign-in library become one audit row and
// one outbox row each, through commitChange on the tenant whose id is the organization id
// (docs/contracts/tenancy.md §7.3). The rows are written after the library's change, in their
// own transaction; a failure there fails the request.
import {
  type Actor,
  commitChange,
  getTenantDb,
  type Json,
  type TenantWriteTx,
  writeAuditEntry,
  writeEvent,
} from '@erp/db';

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

/** Writes the audit row and the outbox row of one change; `alongside` writes in their transaction. */
export async function recordChange(
  tenantId: string,
  actor: RequestActor,
  action: ChangeAction,
  objectId: string,
  detail: { [key: string]: Json },
  alongside?: (tx: TenantWriteTx) => Promise<unknown>,
): Promise<void> {
  const kind = action.split('.')[0] as string;
  await commitChange(getTenantDb(tenantId), {
    actor,
    action,
    object: { kind, id: objectId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await alongside?.(tx);
      return detail;
    },
    audit: (result) => result,
    events: (result) => [{ topic: action, payload: { id: objectId, ...result } }],
  });
}

/** An open invitation to cancel. */
export interface OpenInvitation {
  id: string;
  email: string;
}
export type InvitationState = 'pending' | 'canceled';
/** Moves the invitation in the sign-in store; false when it was not in the state `from`. */
export type MoveInvitation = (from: InvitationState, to: InvitationState) => Promise<boolean>;

/** Why the product cancelled an invitation by itself: whoever made it no longer covers its roles. */
const cancelDetail = (invitation: OpenInvitation) => ({
  email: invitation.email,
  reason: 'exceeds_own_rights',
});

/**
 * The audit row and the event of an invitation cancelled with another change (the inviter lost a
 * role), inside that change's transaction.
 */
export async function writeInvitationCancelled(
  tx: TenantWriteTx,
  actor: Actor,
  invitation: OpenInvitation,
): Promise<void> {
  const action = 'invitation.cancel' satisfies ChangeAction;
  const detail = cancelDetail(invitation);
  const object = { kind: 'invitation', id: invitation.id };
  await writeAuditEntry(tx, { actor, action, object, detail });
  await writeEvent(tx, { topic: action, payload: { id: invitation.id, ...detail } });
}

/** The invitation was answered or cancelled meanwhile: there is nothing to record. */
class NotOpen extends Error {}

/**
 * Cancels an open invitation whose inviter no longer covers its roles, with its audit row and event.
 * The sign-in store is another database: it is written inside the transaction of the audit row, and
 * the invitation is opened again when that transaction fails.
 */
export async function cancelInvitation(
  tenantId: string,
  actor: Actor,
  invitation: OpenInvitation,
  move: MoveInvitation,
): Promise<void> {
  const detail = cancelDetail(invitation);
  let moved = false;
  await commitChange(getTenantDb(tenantId), {
    actor,
    action: 'invitation.cancel' satisfies ChangeAction,
    object: { kind: 'invitation', id: invitation.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {
      moved = await move('pending', 'canceled');
      if (!moved) throw new NotOpen();
    },
    audit: () => detail,
    events: () => [{ topic: 'invitation.cancel', payload: { id: invitation.id, ...detail } }],
  }).catch(async (error: unknown) => {
    if (error instanceof NotOpen) return;
    if (moved) await move('canceled', 'pending');
    throw error;
  });
}
