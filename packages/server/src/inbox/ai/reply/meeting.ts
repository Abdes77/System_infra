// The meeting a handover must not keep quiet about (TSCH2S06b; autobuild/SPEC.md Q37.53, Q37.55). When
// an AI turn ends in a handover, the lead may hold a live booking the turn does not know of: the
// cancel after a refused reply failed in an earlier attempt, or the turn died after
// `book_meeting`. So what is live is read here, fresh, through `schedule/booking-callers.ts`, after
// everything the turn did.
//
// - A handover that sends the customer a text names the meeting in it (`meetingForCustomer`).
// - One that sends them nothing puts the booking's id into the members' notification
//   `inbox.handoff`, whose body names the meeting when it is read (`meetingForMember`), through the
//   reader's own store: the notification keeps no time (docs/design/part-07.md 2.4), and who may
//   not read the booking is told nothing.
// - What cannot be read is not mentioned, and never stops the handover or the notification.
import { getTenantDb, type TenantDb } from '@erp/db';
import type { RecordStore } from '@erp/records';
import {
  bookingSeenBy,
  type CallerBooking,
  liveBooking,
} from '../../../schedule/booking-callers.ts';
import type { InboxRecords } from '../../records.ts';
import { inboxText } from '../../text.ts';

/** The live future booking the AI made for the lead of `conversationId`; null for none known. */
export async function liveMeeting(
  records: InboxRecords,
  turn: { db: TenantDb; features: readonly string[]; conversationId: string; now: Date },
): Promise<CallerBooking | null> {
  const { db, features, conversationId, now } = turn;
  const { typeId, fields } = records.bindings.inbox_conversation;
  try {
    const conversation = await records.store.get(typeId, conversationId);
    const leadId = conversation?.values[fields.lead];
    if (typeof leadId !== 'string') return null;
    const answer = await liveBooking(
      { kind: 'inbox_lead', db, features, leadId, conversationId },
      now,
    );
    return answer.status === 'live' ? answer.booking : null;
  } catch {
    return null;
  }
}

/** What the customer's text of a handover says of their live meeting. */
export function meetingForCustomer({ label }: CallerBooking): string {
  return label === null
    ? inboxText('ai.handoff.meetingLive')
    : inboxText('ai.handoff.meetingLiveAt', { when: label });
}

/**
 * What the notification `inbox.handoff` says of `subject.bookingId` to the member whose store is
 * `store`, as the booking is now; null when there is nothing to say.
 */
export async function meetingForMember(
  subject: unknown,
  tenantId: string,
  store: RecordStore,
): Promise<string | null> {
  const bookingId = (subject as { bookingId?: unknown } | null)?.bookingId;
  if (typeof bookingId !== 'string') return null;
  try {
    const booking = await bookingSeenBy(getTenantDb(tenantId), store, bookingId, new Date());
    if (booking === null) return null;
    return booking.label === null
      ? inboxText('ai.handoff.memberMeeting')
      : inboxText('ai.handoff.memberMeetingAt', { when: booking.label });
  } catch {
    return null;
  }
}
