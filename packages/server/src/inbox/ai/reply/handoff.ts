// Who hears of an AI handover (TINB3S07; autobuild/SPEC.md QINB.47; docs/design/part-36.md D14):
// the notification `inbox.handoff` instead of the source's SMTP, Twilio and WhatsApp alerts
// (`packages/handoff/src/alerts`, not ported). Sent for every AI handover (`handOver` of
// `commit.ts`). When the model could not answer, or the writer opted out of the AI's answers, the
// same people get `inbox.unanswered` instead (TINB4S06d), which says why: at most once an hour per
// conversation and cause.
// The same holds for a conversation in which a message marked `automated` waits (bundle 4: a forged
// sender), whose notice (cause `marked`) is `inbox.handoff`: the AI leaves the whole conversation to them.
//
// Anyone may open a website chat, any number of them, so of the chats of `UNPROVEN_KEY_CHANNELS` at
// most `CHAT_NOTICES_PER_HOUR` such notices are raised per tenant in any hour (TINB4S08b). Anyone may
// also send any number of emails, each in another name, so all other channels together have a cap of
// their own, `MESSAGE_NOTICES_PER_HOUR` (TINB4S08c): neither uses up the other's (`NOTICE_CAPS`). What a
// cap holds back is not lost: the recipients get one closing notice of that cap (`more`) that says how
// many conversations wait, brought up to date for an hour, and each one held back stays a row with no
// channel on, which is what is counted. The caps never touch the `inbox.handoff` of a
// handover, which is also how staff hear at once of an emergency the model named before its call broke
// off (`tellEmergency` of `commit.ts`). Past the day's or the month's AI limit no model runs, so nothing can tell an
// emergency among those held back: the closing notice and the writer's safety notice cover them.
// The notice of cause `marked` has a cap of its own of the same size: a forged From costs its sender
// nothing and may name anybody, so without a cap one flood of them would be one email to staff each; and
// counted with the others it would hold back the notice of every ordinary customer for as long as it
// lasts. No model reads such a mail, so nothing is held back that is known to be an emergency. Both share
// one closing notice. The mails of strangers in a customer's thread (`other_sender`, TINB4S08f) count
// with the forged ones: whoever sends one can send any number too. An emergency the model finds in one
// is told past the cap, once an hour and conversation (`emergencyTold`).
//
// The recipients are worked out with no transaction open, before the change that notifies: the
// conversation's assignee when they may read it now (`recipientAccess`: a member of the tenant now,
// their own store answers the conversation); else the members with the update right on the
// conversation type (their policy) whose own store answers the conversation, at most
// `MAX_RECIPIENTS`. The notification holds the conversation's id only, and the id of the lead's live
// booking when the customer was told nothing of it (TSCH2S06b, `meeting.ts`).
import type { TenantDb, TenantReadTx, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { listTenantMembers } from '../../../auth/members.ts';
import { INBOX_HANDOFF, INBOX_UNANSWERED } from '../../../notifications/kinds.ts';
import { MAX_RECIPIENTS, type NotifyInput, notify } from '../../../notifications/notify.ts';
import { type Recipient, recipientAccess } from '../../../notifications/recipient.ts';
import { lockAll, provenIdentitySql } from '../../leads-resolve.ts';
import type { InboxRecords } from '../../records.ts';
import type { CannotAnswerCause } from './cannot-answer.ts';

/** Who is told of a handover of one conversation, and the conversation's record type. */
export interface HandoffNotice {
  typeId: string;
  userIds: string[];
  /** The lead's live booking the members are told of; absent when there is none to tell. */
  bookingId?: string;
}

/** What a notification says of `notice`'s live booking. */
const bookingOf = ({ bookingId }: HandoffNotice): { bookingId?: string } =>
  bookingId === undefined ? {} : { bookingId };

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

/**
 * Who is told what became of a customer's meeting: the recipients of a handover, and the member who
 * holds the lead when they may read the conversation, because they may have written of the meeting.
 */
export async function meetingRecipients(
  db: TenantDb,
  records: InboxRecords,
  conversationId: string,
  requestId: string,
): Promise<HandoffNotice> {
  const notice = await handoffRecipients(db, records, conversationId, requestId);
  const [thread] = await db.read((tx) =>
    tx.query<{ by: string | null }>(
      `select ai_paused_by::text as by from tenant.inbox_threads
        where tenant_id = $1::uuid and conversation_id = $2::uuid
          and ai_paused_reason = 'member' and ai_paused_until > now()`,
      [tx.tenantId, conversationId],
    ),
  );
  const by = userOf(thread?.by);
  if (!by || notice.userIds.includes(by)) return notice;
  const holder = await recipientAccess(db, db.tenantId, by, requestId);
  if (!holder || !(await reads(holder, notice.typeId, conversationId))) return notice;
  return { ...notice, userIds: [by, ...notice.userIds].slice(0, MAX_RECIPIENTS) };
}

/** A booking the customer was not told the truth of: it `stands`, or the AI `cancelled` it. */
export interface MeetingNews {
  bookingId: string;
  state: 'stands' | 'cancelled';
  /** Of one that stands: the meeting it took the place of, which the same text told was cancelled. */
  was?: string;
}
/** The subject of its notice; a booking that is off is no live one, so it has a key of its own. */
const newsOf = ({ bookingId, state }: Omit<MeetingNews, 'was'>): Record<string, string> =>
  state === 'stands' ? { bookingId } : { cancelledBookingId: bookingId };

/**
 * `inbox.handoff` that says what became of a meeting, inside the caller's change, which holds the
 * thread's row lock: once per booking and state. False when nobody was, or had been, told.
 */
export async function notifyMeeting(
  tx: TenantWriteTx,
  notice: HandoffNotice,
  conversationId: string,
  news: MeetingNews,
): Promise<boolean> {
  const subject = { conversationId, meeting: news.state, ...newsOf(news) };
  const told = await tx.query(
    `select 1 from tenant.notifications
      where tenant_id = $1::uuid and kind = $2 and record_id = $3::uuid and subject @> $4::jsonb
      limit 1`,
    [tx.tenantId, INBOX_HANDOFF.key, conversationId, JSON.stringify(subject)],
  );
  if (told.length > 0) return true;
  if (notice.userIds.length === 0) return false;
  const { created } = await notify(tx, {
    kind: INBOX_HANDOFF.key,
    userIds: notice.userIds,
    typeId: notice.typeId,
    recordId: conversationId,
    subject: { ...subject, ...(news.was ? { cancelledBookingId: news.was } : {}) },
  });
  return created > 0;
}

/**
 * `inbox.handoff` for `notice`'s members, inside the caller's change; ids only. `emergencySeq`: told
 * at once, before the handover, of an emergency in the messages through that number. `cause`
 * (`other_sender`): the emergency is in what a stranger wrote into the conversation (`tellStranger` of
 * `./commit.ts`). No handover follows that notice and the customer's own messages are answered on, so
 * it stands for no notice about them: `staffTold` and `notToldYet` leave out a notice with a cause.
 */
export async function notifyHandoff(
  tx: TenantWriteTx,
  notice: HandoffNotice,
  conversationId: string,
  emergencySeq: number | null = null,
  cause: 'other_sender' | null = null,
): Promise<void> {
  if (notice.userIds.length === 0) return;
  await notify(tx, {
    kind: INBOX_HANDOFF.key,
    userIds: notice.userIds,
    typeId: notice.typeId,
    recordId: conversationId,
    subject: {
      conversationId,
      ...bookingOf(notice),
      ...(emergencySeq === null ? {} : { emergencySeq }),
      ...(cause === null ? {} : { cause }),
    },
  });
}

/** Whether staff were told of an emergency in this conversation within the hour (`notifyHandoff`). */
export async function emergencyTold(tx: TenantWriteTx, conversationId: string): Promise<boolean> {
  const told = await tx.query(
    `select 1 from tenant.notifications
      where tenant_id = $1::uuid and kind = $2 and record_id = $3::uuid
        and created_at > clock_timestamp() - interval '1 hour' and subject ? 'emergencySeq'
      limit 1`,
    [tx.tenantId, INBOX_HANDOFF.key, conversationId],
  );
  return told.length > 0;
}

/**
 * `notice` without the members who were told at once, within the hour, of an emergency in messages
 * that still stand unanswered: the handover that follows is about the same messages, so it does not
 * tell them twice. Called before the caller's change marks the messages handled. An emergency in a
 * stranger's mail (a notice with a `cause`) is about other messages: who heard of it is told of the
 * handover too.
 */
export async function notToldYet(
  tx: TenantWriteTx,
  notice: HandoffNotice | null,
  conversationId: string,
): Promise<HandoffNotice | null> {
  if (!notice || notice.userIds.length === 0) return notice;
  const told = await tx.query<{ user_id: string }>(
    `select n.user_id::text as user_id from tenant.notifications n
       join tenant.inbox_threads th on th.tenant_id = n.tenant_id and th.conversation_id = n.record_id
      where n.tenant_id = $1::uuid and n.kind = $2 and n.record_id = $3::uuid
        and n.created_at > clock_timestamp() - interval '1 hour'
        and not n.subject ? 'cause'
        and (n.subject->>'emergencySeq')::bigint > th.handled_through_seq`,
    [tx.tenantId, INBOX_HANDOFF.key, conversationId],
  );
  return {
    ...notice,
    userIds: notice.userIds.filter((id) => !told.some((row) => row.user_id === id)),
  };
}

/**
 * Why a customer's message stands unanswered, as staff are told. `marked`: a message its adapter
 * marked `automated` (a forged sender) waits in the conversation, so no turn starts there.
 * `other_sender`: somebody else than the customer may have written it (`strangerMailSql`), so the AI
 * does nothing at its word (TINB4S08f).
 */
export type UnansweredCause = CannotAnswerCause | 'opted_out' | 'marked' | 'other_sender';

/** The causes of messages that are not known to be the customer's: they have a cap of their own. */
const NOT_THE_CUSTOMER: readonly UnansweredCause[] = ['marked', 'other_sender'];

/** The most notices of an `UnansweredCause` a tenant's website chats raise one by one within an hour. */
export const CHAT_NOTICES_PER_HOUR = 5;
/**
 * The same for the conversations of all other channels together: as many of the causes `marked` and
 * `other_sender`, and as many of all other causes.
 */
export const MESSAGE_NOTICES_PER_HOUR = 30;

/** A cap: its conversations, and the `cause` of the closing notice that stands for the held back. */
interface NoticeCap {
  website: boolean;
  perHour: number;
  more: 'more' | 'more_messages';
}
const NOTICE_CAPS: readonly NoticeCap[] = [
  { website: true, perHour: CHAT_NOTICES_PER_HOUR, more: 'more' },
  { website: false, perHour: MESSAGE_NOTICES_PER_HOUR, more: 'more_messages' },
];

/**
 * Whether staff were told of `cause` in this conversation within the hour, one held back by the cap
 * included: the closing notice stands for it. Told at once of an emergency (`tellEmergency`) stands
 * for `unreachable`, and for any cause while the messages it was in are unanswered. Told of an
 * emergency in a stranger's mail (`tellStranger`) stands for `other_sender` alone: the customer's own
 * mail the AI cannot answer within that hour is told as ever.
 */
export async function staffTold(
  tx: TenantReadTx | TenantWriteTx,
  conversationId: string,
  cause: UnansweredCause,
): Promise<boolean> {
  const [row] = await tx.query(
    `select 1 from tenant.notifications n
      where n.tenant_id = $1::uuid and n.record_id = $3::uuid
        and n.created_at > clock_timestamp() - interval '1 hour'
        and (n.kind in ($2, $5) and n.subject->>'cause' = $4
             or n.kind = $5 and n.subject ? 'emergencySeq' and not n.subject ? 'cause'
                and ($4 = 'unreachable'
                     or exists (select 1 from tenant.inbox_threads th
                                 where th.tenant_id = $1::uuid and th.conversation_id = $3::uuid
                                   and th.handled_through_seq
                                       < (n.subject->>'emergencySeq')::bigint)))
      limit 1`,
    [tx.tenantId, INBOX_UNANSWERED.key, conversationId, cause, INBOX_HANDOFF.key],
  );
  return row !== undefined;
}

/**
 * `inbox.unanswered` (`inbox.handoff` for the cause `marked`) for `notice`'s members, unless they were
 * told within the hour. Inside the caller's change, which holds the thread's row lock, so two runs tell
 * them once; ids and the cause's code only. Past the cap (`capReached`) it is held
 * back (`holdBack`), always as `inbox.unanswered`, of which the closing notice is.
 */
export async function notifyUnanswered(
  tx: TenantWriteTx,
  notice: HandoffNotice | null,
  conversationId: string,
  cause: UnansweredCause,
): Promise<void> {
  if (!notice || notice.userIds.length === 0) return;
  if (await staffTold(tx, conversationId, cause)) return;
  const input = {
    kind: INBOX_UNANSWERED.key,
    userIds: notice.userIds,
    typeId: notice.typeId,
    recordId: conversationId,
    subject: { conversationId, cause, ...bookingOf(notice) },
  };
  const reached = await capReached(tx, conversationId, cause);
  if (reached) await holdBack(tx, input, reached);
  else await notify(tx, cause === 'marked' ? { ...input, kind: INBOX_HANDOFF.key } : input);
}

/** An SQL condition: the conversation `conversation` is of a channel of `UNPROVEN_KEY_CHANNELS`. */
const websiteChatSql = (conversation: string): string =>
  `exists (select 1 from tenant.inbox_threads th
             join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
            where th.tenant_id = $1::uuid and th.conversation_id = ${conversation}
              and not ${provenIdentitySql('i')})`;

/**
 * The cap of the conversation's channels when they raised all their notices of the hour, those of forged
 * mail (`NOT_THE_CUSTOMER`) and those of every other cause each counted without the other; else null. Two
 * runs cannot both take the last one: from here to the end of the change this run holds the tenant's
 * lock, which others wait for after their thread's row lock.
 */
async function capReached(
  tx: TenantWriteTx,
  conversationId: string,
  cause: UnansweredCause,
): Promise<NoticeCap | null> {
  const [chat] = await tx.query<{ website: boolean }>(
    `select ${websiteChatSql('$2::uuid')} as website`,
    [tx.tenantId, conversationId],
  );
  const cap = NOTICE_CAPS.find(({ website }) => website === (chat?.website === true));
  if (!cap) return null;
  await lockAll(tx, [`inbox.unanswered:${tx.tenantId}`]);
  const [raised] = await tx.query<{ n: number }>(
    `select count(*)::int as n
       from (select distinct record_id, subject->>'cause' from tenant.notifications
              where tenant_id = $1::uuid and record_id is not null
                and kind in ($2, $4) and (subject->>'cause' = any($5::text[])) = $6::boolean
                and created_at > clock_timestamp() - interval '1 hour'
                and not subject ? 'window') told (conversation_id, cause)
      where ${websiteChatSql('told.conversation_id')} = $3::boolean`,
    [
      tx.tenantId,
      INBOX_UNANSWERED.key,
      cap.website,
      INBOX_HANDOFF.key,
      NOT_THE_CUSTOMER,
      NOT_THE_CUSTOMER.includes(cause),
    ],
  );
  return Number(raised?.n ?? 0) >= cap.perHour ? cap : null;
}

/**
 * Holds `input` back, under the lock of `capReached`: each recipient gets a row of it that is never
 * shown or sent, and the closing notice of the cap's hour, once, with the number of conversations held
 * back from them. A number that grew makes the notice unread again, and brings it back when it was archived;
 * there is no second email. The hour (`window`) is the tenant's: it begins with the first closing notice.
 */
async function holdBack(
  tx: TenantWriteTx,
  input: Omit<NotifyInput, 'subject'> & { subject: Record<string, string> },
  { more }: NoticeCap,
): Promise<void> {
  const { kind, userIds } = input;
  const [open] = await tx.query<{ window: string }>(
    `select subject->>'window' as window from tenant.notifications
      where tenant_id = $1::uuid and kind = $2 and record_id is null and subject->>'cause' = $3
        and created_at > clock_timestamp() - interval '2 hours'
      group by 1 having min(created_at) > clock_timestamp() - interval '1 hour'
      order by min(created_at) desc limit 1`,
    [tx.tenantId, kind, more],
  );
  const window = open?.window ?? newId();
  const held = { ...input, subject: { ...input.subject, window } };
  if ((await notify(tx, held, { heldBack: true })).created === 0) return;
  const has = await tx.query<{ user_id: string }>(
    `select user_id::text as user_id from tenant.notifications
      where tenant_id = $1::uuid and kind = $2 and record_id is null
        and user_id = any($3::uuid[]) and subject->>'window' = $4
        and created_at > clock_timestamp() - interval '2 hours'`,
    [tx.tenantId, kind, [...userIds], window],
  );
  const without = userIds.filter((id) => !has.some((row) => row.user_id === id));
  await notify(tx, { kind, userIds: without, subject: { cause: more, window, count: 1 } });
  await tx.query(
    `update tenant.notifications closing
        set subject = jsonb_set(closing.subject, '{count}', to_jsonb(waiting.n)),
            read_at = null, archived_at = null
       from (select user_id, count(distinct record_id)::int as n from tenant.notifications
              where tenant_id = $1::uuid and kind = $2 and record_id is not null
                and user_id = any($3::uuid[]) and subject->>'window' = $4
                and created_at > clock_timestamp() - interval '2 hours'
              group by user_id) waiting
      where closing.tenant_id = $1::uuid and closing.kind = $2 and closing.record_id is null
        and closing.user_id = waiting.user_id and closing.subject->>'window' = $4
        and closing.created_at > clock_timestamp() - interval '2 hours'
        and closing.subject->'count' <> to_jsonb(waiting.n)`,
    [tx.tenantId, kind, [...userIds], window],
  );
}
