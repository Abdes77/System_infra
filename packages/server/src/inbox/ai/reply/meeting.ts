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
// - A customer hears of it only when the lead is this person's (`leadScope`): somebody who only typed
//   another person's address is on that person's lead, and their handover sends the plain notice.
// - What cannot be read is not mentioned, and never stops the handover or the notification.
//
// TINB4S08e: no meeting is left that nobody was told of. `openMeetings` reads, from what is stored
// alone, which bookings of the lead a turn of this conversation made without anybody hearing of them,
// and which the AI cancelled without a word; so a run that is repeated knows it as well as the one that
// did it. `job.ts` takes the first back (`takeBack`) and tells staff of the second.
import { getTenantDb, type TenantDb } from '@erp/db';
import type { RecordStore } from '@erp/records';
import {
  type BookingCaller,
  bookingSeenBy,
  type CallerBooking,
  cancelBookings,
  liveBooking,
} from '../../../schedule/booking-callers.ts';
import { ScheduleBindingError, scheduleRecords } from '../../../schedule/records.ts';
import { leadScope } from '../../lead-scope.ts';
import { leadMergedAway, leadOfWriter } from '../../leads/merged.ts';
import type { InboxRecords } from '../../records.ts';
import { inboxText } from '../../text.ts';

/** The lead's live booking, and whether the conversation's customer may be told of it. */
export interface LiveMeeting extends CallerBooking {
  forCustomer: boolean;
  /** Their other live bookings (two leads were merged); absent without any. */
  others?: CallerBooking[];
}

/** The live future booking the AI made for the lead of `conversationId`; null for none known. */
export async function liveMeeting(
  records: InboxRecords,
  turn: { db: TenantDb; features: readonly string[]; conversationId: string; now: Date },
): Promise<LiveMeeting | null> {
  const { db, features, conversationId, now } = turn;
  const { typeId, fields } = records.bindings.inbox_conversation;
  try {
    const conversation = await records.store.get(typeId, conversationId);
    const leadId = conversation?.values[fields.lead];
    if (typeof leadId !== 'string') return null;
    const answer = await liveBooking(
      {
        kind: 'inbox_lead',
        db,
        features,
        leadId,
        conversationId,
        gone: (tx) => leadMergedAway(tx, leadId),
      },
      now,
    );
    if (answer.status !== 'live' || answer.booking === null) return null;
    const scope = await leadScope(db, conversationId, leadId);
    const { booking, others } = answer;
    return { ...booking, forCustomer: scope?.whole === true, ...(others ? { others } : {}) };
  } catch {
    return null;
  }
}

/** What the booking tools of one run did, by booking id (`../tools/schedule.ts` fills it). */
export interface RunMeetings {
  /** Booked by the run and not cancelled by it again. */
  readonly made: Set<string>;
  /** Cancelled at the customer's word, without those the run had booked itself. */
  readonly cancelled: Set<string>;
  /** The live ones a tool's answer told the model of, those it booked included. */
  readonly named: Set<string>;
  /** The times (slot ids) a website visitor picked that a person has to confirm: staff must hear of it. */
  readonly toConfirm: Set<string>;
}
export const runMeetings = (): RunMeetings => ({
  made: new Set(),
  cancelled: new Set(),
  named: new Set(),
  toConfirm: new Set(),
});

/** The conversation of a run, with what it takes to act for its lead's bookings. */
export interface MeetingTurn {
  db: TenantDb;
  features: readonly string[];
  conversationId: string;
  now: Date;
}

/** The code of a turn row whose text the model wrote knowing of a live booking (no code of the guard). */
export const MEETING_NAMED = 'meeting_named';

/**
 * Cancels the booking `bookingId`, which a turn of the conversation made: for `leadId`, whose turn it
 * was, and else for the writer's lead of now, because a merge moves the bookings. `gone`: it is not
 * live any more; `unavailable`: the tenant's schedule is off or not bound, so nothing was cancelled.
 */
export async function takeBack(
  { db, features, conversationId, now }: MeetingTurn,
  bookingId: string,
  leadId: string | null = null,
): Promise<CallerBooking | 'gone' | 'unavailable'> {
  const cancelFor = (id: string) => {
    const caller: BookingCaller = {
      kind: 'inbox_lead',
      db,
      features,
      leadId: id,
      conversationId,
      gone: (tx) => leadMergedAway(tx, id),
    };
    return cancelBookings(caller, { bookingId }, now);
  };
  let answer = leadId === null ? null : await cancelFor(leadId);
  if (answer?.status !== 'cancelled') {
    const writers = await db.read((tx) => leadOfWriter(tx, conversationId));
    if (writers !== null && writers !== leadId) answer = await cancelFor(writers);
  }
  if (answer?.status === 'cancelled') return answer.bookings[0] ?? 'gone';
  return answer?.code === 'schedule_unavailable' ? 'unavailable' : 'gone';
}

/** The bookings of a conversation's lead that somebody still has to act on. */
export interface OpenMeetings {
  /** Live, booked in this conversation, and nobody was told: neither the customer nor staff. */
  untold: string[];
  /** The customer or staff knew of them, the AI cancelled them since, and nobody was told that. */
  off: string[];
  /** Live ones that staff were told of, or that a later turn's text names. */
  known: Set<string>;
  /** The seconds a turn of this conversation may still be under way (its lease); null for none. */
  leaseSeconds: number | null;
  /** That lease, to tell the run's own from another's (`ReplyClaim.lease`). */
  lease: string | null;
}

/** How far back a booking or a cancel is looked at: the attempts of a run are long over by then. */
const OPEN_FOR = '1 day';

/** The turn rows `a` whose text the model or a handover wrote: the fixed texts name nothing. */
const SAID = `a.task = 'inbox.reply' and a.message_id is not null
            and a.outcome in ('replied', 'drafted', 'ended', 'not_a_fit', 'handoff')`;

/**
 * Read from what is stored: the AI's holds of the lead (`tenant.schedule_holds`), the times offered in
 * its conversations, its reply turns whose text went out or waits as a draft, and the notices staff got.
 * - The customer knows of a booking when the message of a turn, in whichever conversation of the lead,
 *   names it (`inbox_messages.names_bookings`), and of a cancel when one says so (`names_cancelled`). Of a
 *   message from before 3638, which bears neither, it is taken from the text's place and time: a text
 *   after the booking in a conversation its time was offered in, or after the cancel.
 * - Staff know of it when a notice that was not held back names it.
 * - A booking of a turn under way in another conversation of the lead is that turn's.
 * - What a member cancelled is theirs to tell, and what a member changed they know of: only a record the
 *   system wrote last counts, for either.
 */
export async function openMeetings(db: TenantDb, conversationId: string): Promise<OpenMeetings> {
  const { holds, lease } = await db.read(async (tx) => {
    const found = await tx.query<{
      id: string;
      cancelled: boolean;
      here: boolean;
      elsewhere: boolean;
      told_at: Date | null;
      named: boolean;
      off_said: boolean;
      last_text_at: Date | null;
      live_said: boolean;
      staff: boolean;
      off_told: boolean;
    }>(
      `with own as (
         select t.conversation_id, t.reply_lease_until > now() as busy, i.lead_id
           from tenant.inbox_threads t
           join tenant.inbox_identities i on i.tenant_id = t.tenant_id and i.id = t.identity_id
          where t.tenant_id = $1::uuid and i.lead_id = (
            select i0.lead_id from tenant.inbox_threads t0
              join tenant.inbox_identities i0
                on i0.tenant_id = t0.tenant_id and i0.id = t0.identity_id
             where t0.tenant_id = $1::uuid and t0.conversation_id = $2::uuid)),
       said as (
         select a.conversation_id, a.created_at, $3 = any(a.guard_codes) as named,
                m.names_bookings as live, m.names_cancelled as off
           from tenant.inbox_ai_turns a join own on own.conversation_id = a.conversation_id
           left join tenant.inbox_messages m
             on m.tenant_id = a.tenant_id and m.message_id = a.message_id
          where a.tenant_id = $1::uuid and ${SAID}),
       notices as (
         select n.subject from tenant.notifications n join own on own.conversation_id = n.record_id
          where n.tenant_id = $1::uuid and not n.subject ? 'window'),
       holds as (
         select h.booking_id, h.state, h.created_at,
                array(select o.caller_key from tenant.schedule_offers o
                       where o.tenant_id = h.tenant_id and o.caller_kind = 'inbox_lead'
                         and o.caller_key in (select conversation_id::text from own)
                         and o.slot_id = to_char(h.starts_at at time zone 'utc',
                                                 'YYYY-MM-DD"T"HH24:MI"Z"')) as offered_in
           from tenant.schedule_holds h
          where h.tenant_id = $1::uuid and h.source = 'ai' and h.caller_kind = 'inbox_lead'
            and h.caller_key in (select lead_id::text from own) and h.ends_at > now()
            and greatest(h.created_at, h.updated_at) > now() - $4::interval)
       select h.booking_id as id, h.state = 'cancelled' as cancelled,
              $2::text = any(h.offered_in) as here,
              exists (select 1 from own where own.busy and own.conversation_id <> $2::uuid
                       and own.conversation_id::text = any(h.offered_in)) as elsewhere,
              (select min(s.created_at) from said s
                where case when s.live is null
                           then s.created_at >= h.created_at
                                and s.conversation_id::text = any(h.offered_in)
                           else h.booking_id = any(s.live) end) as told_at,
              exists (select 1 from said s
                       where case when s.live is null then s.named and s.created_at >= h.created_at
                                  else h.booking_id = any(s.live) end) as named,
              exists (select 1 from said s where h.booking_id = any(s.live)) as live_said,
              exists (select 1 from said s where h.booking_id = any(s.off)) as off_said,
              (select max(s.created_at) from said s where s.off is null) as last_text_at,
              exists (select 1 from notices n
                       where n.subject->>'bookingId' = h.booking_id::text) as staff,
              exists (select 1 from notices n
                       where n.subject->>'cancelledBookingId' = h.booking_id::text) as off_told
         from holds h order by h.created_at, h.booking_id`,
      [tx.tenantId, conversationId, MEETING_NAMED, OPEN_FOR],
    );
    if (found.length === 0) return { holds: found, lease: undefined };
    const [thread] = await tx.query<{ left: number; until: string }>(
      `select extract(epoch from (reply_lease_until - now()))::float8 as left,
              reply_lease_until::text as until
         from tenant.inbox_threads
        where tenant_id = $1::uuid and conversation_id = $2::uuid and reply_lease_until > now()`,
      [tx.tenantId, conversationId],
    );
    return { holds: found, lease: thread };
  });
  const mine = holds.filter((h) => !h.elsewhere);
  const off = mine.filter(
    (h) => h.cancelled && !h.off_told && !h.off_said && (h.staff || h.told_at !== null),
  );
  const untold = mine.filter((h) => !h.cancelled && h.here && !h.staff && h.told_at === null);
  const { cancelledAt, byMember } = await bookingRecords(
    db.tenantId,
    [...off, ...untold].map((h) => h.id),
  );
  return {
    untold: untold.map((h) => h.id).filter((id) => !byMember.has(id)),
    off: off
      .filter((h) => {
        const at = cancelledAt.get(h.id);
        if (at === undefined) return false;
        // A text that names the booking told them of it, also one written in the moment of the cancel.
        const knew = h.staff || h.live_said || (h.told_at !== null && h.told_at.getTime() <= at);
        return knew && (h.last_text_at === null || h.last_text_at.getTime() < at);
      })
      .map((h) => h.id),
    known: new Set(holds.filter((h) => !h.cancelled && (h.staff || h.named)).map((h) => h.id)),
    leaseSeconds: lease ? Math.max(1, Math.ceil(Number(lease.left))) : null,
    lease: lease?.until ?? null,
  };
}

/** A booking or a cancel this old is no matter of a run at work: its last attempt is over by then. */
const LEFT_AFTER = '10 minutes';

/**
 * The conversations in which `openMeetings` may find something that no run sees to any more, at most
 * `limit`: a booking or a cancel of the AI of the last day, older than `LEFT_AFTER`, that no text of a
 * turn there tells of and no notice was raised of. A text from before 3638, which does not say what it
 * names, counts when it was written after it. A booking is looked for where its time was
 * offered, a cancelled one where somebody was told of it: its offer may have run out long ago.
 * Not while the lead has a younger one. Which of them have something is for `openMeetings` to say, and
 * whether a turn is under way for `leftOver` of `./job.ts`.
 */
export async function leftConversations(db: TenantDb, limit: number): Promise<string[]> {
  const found = await db.read((tx) =>
    tx.query<{ id: string }>(
      `with recent as (
         select h.booking_id, h.caller_key::uuid as lead_id, h.starts_at, h.state = 'cancelled' as off,
                greatest(h.created_at, h.updated_at) as changed_at
           from tenant.schedule_holds h
          where h.tenant_id = $1::uuid and h.source = 'ai' and h.caller_kind = 'inbox_lead'
            and h.ends_at > now()
            and greatest(h.created_at, h.updated_at) > now() - $2::interval)
       select t.conversation_id as id
         from recent h
         join tenant.inbox_identities i on i.tenant_id = $1::uuid and i.lead_id = h.lead_id
         join tenant.inbox_threads t on t.tenant_id = i.tenant_id and t.identity_id = i.id
        where (h.off
               or exists (select 1 from tenant.schedule_offers o
                           where o.tenant_id = $1::uuid and o.caller_kind = 'inbox_lead'
                             and o.caller_key = t.conversation_id::text
                             and o.slot_id = to_char(h.starts_at at time zone 'utc',
                                                     'YYYY-MM-DD"T"HH24:MI"Z"')))
          and not exists (select 1 from recent young
                           where young.lead_id = h.lead_id
                             and young.changed_at > now() - $3::interval)
          and not exists (select 1 from tenant.inbox_ai_turns a
                           where a.tenant_id = $1::uuid and a.conversation_id = t.conversation_id
                             and ${SAID}
                             and coalesce((select h.booking_id = any(case when h.off then m.names_cancelled
                                                                          else m.names_bookings end)
                                             from tenant.inbox_messages m
                                            where m.tenant_id = $1::uuid
                                              and m.message_id = a.message_id),
                                          a.created_at >= h.changed_at))
          and not exists (select 1 from tenant.notifications n
                           where n.tenant_id = $1::uuid and n.record_id = t.conversation_id
                             and not n.subject ? 'window'
                             and n.subject->>(case when h.off then 'cancelledBookingId'
                                                   else 'bookingId' end) = h.booking_id::text)
          and (not h.off
               or exists (select 1 from tenant.inbox_messages m
                           where m.tenant_id = $1::uuid and m.conversation_id = t.conversation_id
                             and h.booking_id = any(m.names_bookings))
               or exists (select 1 from tenant.notifications n
                           where n.tenant_id = $1::uuid and n.record_id = t.conversation_id
                             and n.subject->>'bookingId' = h.booking_id::text))
        group by t.conversation_id
        -- Those that stay (a member's own cancel) never hold the places of the others for long.
        order by hashtextextended(t.conversation_id::text, extract(epoch from now())::bigint)
        limit $4`,
      [tx.tenantId, OPEN_FOR, LEFT_AFTER, limit],
    ),
  );
  return found.map((row) => row.id);
}

/** Of the bookings' records: when the system cancelled one, and which a member was the last to write. */
async function bookingRecords(
  tenantId: string,
  ids: readonly string[],
): Promise<{ cancelledAt: Map<string, number>; byMember: Set<string> }> {
  const found = { cancelledAt: new Map<string, number>(), byMember: new Set<string>() };
  if (ids.length === 0) return found;
  try {
    const { store, bindings } = await scheduleRecords(tenantId);
    const { typeId, fields } = bindings.schedule_booking;
    for (const record of await store.getMany(typeId, [...ids])) {
      if (record.updatedBy !== null) found.byMember.add(record.id);
      else if (record.values[fields.status] === 'cancelled') {
        found.cancelledAt.set(record.id, Date.parse(record.updatedAt));
      }
    }
  } catch (error) {
    // Without a bound schedule there is no booking to speak of.
    if (!(error instanceof ScheduleBindingError)) throw error;
  }
  return found;
}

/** What the customer's text of a handover says of their live meeting, or of each when they have several. */
export function meetingForCustomer({
  label,
  others = [],
}: CallerBooking & Pick<LiveMeeting, 'others'>): string {
  const said = [label, ...others.map((other) => other.label)].map((when) =>
    when === null
      ? inboxText('ai.handoff.meetingLive')
      : inboxText('ai.handoff.meetingLiveAt', { when }),
  );
  return [...new Set(said)].join(' ');
}

/**
 * What the notification `inbox.handoff` says of `subject.bookingId`, or of `subject.cancelledBookingId`
 * (a meeting the AI cancelled), or of both (one it moved), to the member whose store is `store`, as the
 * bookings are now; null when there is nothing to say.
 */
export async function meetingForMember(
  subject: unknown,
  tenantId: string,
  store: RecordStore,
): Promise<string | null> {
  const named = subject as { bookingId?: unknown; cancelledBookingId?: unknown } | null;
  const said = [
    await oneForMember(named?.bookingId, false, tenantId, store),
    await oneForMember(named?.cancelledBookingId, true, tenantId, store),
  ].filter((text) => text !== null);
  return said.length === 0 ? null : said.join(' ');
}

/** What `meetingForMember` says of one of the two; `off`: the one that is cancelled. */
async function oneForMember(
  bookingId: unknown,
  off: boolean,
  tenantId: string,
  store: RecordStore,
): Promise<string | null> {
  if (typeof bookingId !== 'string') return null;
  try {
    const booking = await bookingSeenBy(getTenantDb(tenantId), store, bookingId, new Date(), off);
    if (booking === null) return null;
    if (off) {
      return booking.label === null
        ? null
        : inboxText('ai.handoff.memberMeetingCancelledAt', { when: booking.label });
    }
    return booking.label === null
      ? inboxText('ai.handoff.memberMeeting')
      : inboxText('ai.handoff.memberMeetingAt', { when: booking.label });
  } catch {
    return null;
  }
}
