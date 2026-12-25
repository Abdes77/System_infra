// Who hears of an AI handover (TINB3S07; autobuild/SPEC.md QINB.47; docs/design/part-36.md D14):
// the notification `inbox.handoff` instead of the source's SMTP, Twilio and WhatsApp alerts
// (`packages/handoff/src/alerts`, not ported). Sent for every AI handover (`handOver` of
// `commit.ts`) and, once a UTC day, when the tenant's AI limit (day or month) stopped a turn.
//
// The recipients are worked out with no transaction open, before the change that notifies: the
// conversation's assignee when they may read it now (`recipientAccess`: a member of the tenant now,
// their own store answers the conversation); else the members with the update right on the
// conversation type (their policy) whose own store answers the conversation, at most
// `MAX_RECIPIENTS`. The notification holds the conversation's id only, and the id of the lead's live
// booking when the handover told the customer nothing (TSCH2S06b, `meeting.ts`).
import type { TenantDb, TenantWriteTx } from '@erp/db';
import { listTenantMembers } from '../../../auth/members.ts';
import { INBOX_HANDOFF } from '../../../notifications/kinds.ts';
import { MAX_RECIPIENTS, notify } from '../../../notifications/notify.ts';
import { type Recipient, recipientAccess } from '../../../notifications/recipient.ts';
import type { InboxRecords } from '../../records.ts';

/** Who is told of a handover of one conversation, and the conversation's record type. */
export interface HandoffNotice {
  typeId: string;
  userIds: string[];
  /** The lead's live booking the members are told of; absent when there is none to tell. */
  bookingId?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A user field's value as a user id, or null. */
function userOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const id = value.toLowerCase();
  return UUID.test(id) ? id : null;
}

/** Whether `recipient`'s own store answers the conversation (they may read it now). */
async function reads(recipient: Recipient, typeId: string, conversationId: string) {
  return (await recipient.store.getMany(typeId, [conversationId])).length > 0;
}

/**
 * The recipients of `inbox.handoff` for `conversationId`, read now with no transaction open: the
 * assignee who may read it, else every member with the update right on the conversation type who
 * may read it (oldest members first, at most `MAX_RECIPIENTS`). Empty when nobody fits.
 */
export async function handoffRecipients(
  db: TenantDb,
  records: InboxRecords,
  conversationId: string,
  requestId: string,
): Promise<HandoffNotice> {
  const { store, bindings: b } = records;
  const typeId = b.inbox_conversation.typeId;
  const conversation = await store.get(typeId, conversationId);
  if (!conversation) return { typeId, userIds: [] };
  const assignee = userOf(conversation.values[b.inbox_conversation.fields.assignee]);
  if (assignee) {
    const recipient = await recipientAccess(db, db.tenantId, assignee, requestId);
    if (recipient && (await reads(recipient, typeId, conversationId))) {
      return { typeId, userIds: [assignee] };
    }
  }
  const userIds: string[] = [];
  for (const member of await listTenantMembers(db.tenantId)) {
    if (userIds.length >= MAX_RECIPIENTS) break;
    const userId = userOf(member.userId);
    if (!userId || userIds.includes(userId)) continue;
    const recipient = await recipientAccess(db, db.tenantId, userId, requestId);
    if (!recipient) continue;
    const { policy } = recipient.access;
    const rule = policy.types[typeId] ?? policy.all;
    if (rule?.update.allow !== true) continue;
    if (!(await reads(recipient, typeId, conversationId))) continue;
    userIds.push(userId);
  }
  return { typeId, userIds };
}

/** The `dedupeKey` of the AI-limit notice (the day's or the month's): one per UTC day. */
export function aiLimitDedupeKey(now: Date): string {
  return `${INBOX_HANDOFF.key}:ai_limit:${now.toISOString().slice(0, 10)}`;
}

/** `inbox.handoff` for `notice`'s members, inside the caller's change; ids only. */
export async function notifyHandoff(
  tx: TenantWriteTx,
  notice: HandoffNotice,
  conversationId: string,
  dedupeKey?: string,
): Promise<void> {
  if (notice.userIds.length === 0) return;
  await notify(tx, {
    kind: INBOX_HANDOFF.key,
    userIds: notice.userIds,
    typeId: notice.typeId,
    recordId: conversationId,
    subject: { conversationId, ...(notice.bookingId ? { bookingId: notice.bookingId } : {}) },
    ...(dedupeKey ? { dedupeKey } : {}),
  });
}
