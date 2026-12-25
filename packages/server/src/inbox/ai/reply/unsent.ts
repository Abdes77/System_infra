// A meeting whose message never reached the customer (TINB4S08i). A text of the AI that tells of a
// booking, or that one is cancelled, bears the bookings' ids (`tenant.inbox_messages.names_bookings` and
// `names_cancelled`, written with its turn, `commit.ts`). When that message is withheld, fails for good or
// waits too long (`UNSENT_AFTER_MINUTES`), the members are told what became of the meeting, by the notice of a turn that
// was lost (`tellNews` of `handoff.ts` and `commit.ts`): once per booking and state, however often this
// runs. The booking stays as it is: a member has the conversation, or can reach the customer another way.
//
// The send job asks right after it ended a message (`../../send/job.ts`), and the sweep asks for all of
// them (`../../sweep.ts`): a message the provider said later it did not deliver, one that waits, a draft
// that was discarded or replaced, and one whose send job died before the notice.
import type { TenantDb } from '@erp/db';
import type { JobContext } from '@erp/jobs';
import { bookingSeenBy } from '../../../schedule/booking-callers.ts';
import { ScheduleBindingError, scheduleRecords } from '../../../schedule/records.ts';
import type { InboxRecords } from '../../records.ts';
import { tellNews } from './commit.ts';
import type { MeetingNews } from './handoff.ts';

/**
 * A message that names a meeting and still waits after so long counts as undelivered: a draft for a
 * member, one of a channel that is paused or over its hourly limit. A send tried again is over by then.
 */
export const UNSENT_AFTER_MINUTES = 60;

/** An SQL condition: the outbound message `m` still waits, and for less than `UNSENT_AFTER_MINUTES`. */
const mayArrive = (m: string): string => `(${m}.state in ('draft', 'queued', 'sending')
            and coalesce(${m}.queued_at, ${m}.created_at)
                > now() - make_interval(mins => ${UNSENT_AFTER_MINUTES}))`;

/** What one undelivered message told of. */
export interface UnsentMessage {
  conversationId: string;
  /** The bookings it says stand, and those it says are cancelled. */
  names: string[];
  off: string[];
}

/**
 * The undelivered messages of the last day that told of a meeting which is ahead by its hold, and of which
 * staff have no notice yet; at most `limit`, or `messageId` alone. Not one whose
 * meeting another message of the conversation tells of that arrived or may still.
 */
export async function unsentMessages(
  db: TenantDb,
  { messageId = null, limit = 1 }: { messageId?: string | null; limit?: number },
): Promise<UnsentMessage[]> {
  const found = await db.read((tx) =>
    tx.query<{ conversation_id: string; names: string[] | null; off: string[] | null }>(
      `select m.conversation_id,
              array_agg(b.id::text order by b.id) filter (where not b.off) as names,
              array_agg(b.id::text order by b.id) filter (where b.off) as off
         from tenant.inbox_messages m
        cross join lateral (select unnest(m.names_bookings) as id, false as off
                            union all select unnest(m.names_cancelled), true) b
         join tenant.schedule_holds h on h.tenant_id = m.tenant_id and h.booking_id = b.id
        where m.tenant_id = $1::uuid and ($2::uuid is null or m.message_id = $2::uuid)
          and m.state in ('failed', 'skipped', 'draft', 'queued', 'sending')
          and m.updated_at > now() - interval '1 day' and not ${mayArrive('m')} and h.ends_at > now()
          and not exists (
            select 1 from tenant.inbox_messages o
             where o.tenant_id = m.tenant_id and o.conversation_id = m.conversation_id
               and o.direction = 'out' and o.message_id <> m.message_id
               and (o.state in ('sent', 'delivered', 'read') or ${mayArrive('o')})
               and b.id = any(case when b.off then o.names_cancelled else o.names_bookings end))
          and not exists (
            select 1 from tenant.notifications n
             where n.tenant_id = m.tenant_id and n.record_id = m.conversation_id
               and n.subject->>(case when b.off then 'cancelledBookingId' else 'bookingId' end)
                   = b.id::text
               and n.subject ? 'meeting')
        group by m.message_id, m.conversation_id
        -- Those nobody can be told of never hold the places of the others for long.
        order by hashtextextended(m.message_id::text, extract(epoch from now())::bigint)
        limit $3`,
      [tx.tenantId, messageId, limit],
    ),
  );
  return found.map(({ conversation_id, names, off }) => ({
    conversationId: conversation_id,
    names: names ?? [],
    off: off ?? [],
  }));
}

/**
 * Tells the members of the meetings of such messages: of `messageId`, or of at most `limit`. What the
 * bookings are now is read from their records: nobody is told of one that is over, or that a member
 * cancelled or took up again since.
 */
export async function tellUnsentMeetings(
  ctx: JobContext,
  records: () => Promise<InboxRecords>,
  which: { messageId: string } | { limit: number },
): Promise<void> {
  const unsent = await unsentMessages(ctx.db, which);
  if (unsent.length === 0) return;
  let schedule: Awaited<ReturnType<typeof scheduleRecords>>;
  try {
    schedule = await scheduleRecords(ctx.tenantId);
  } catch (error) {
    // Without a bound schedule there is no booking to speak of.
    if (error instanceof ScheduleBindingError) return;
    throw error;
  }
  const now = new Date();
  const asSaid = async (ids: readonly string[], off: boolean) => {
    const still: string[] = [];
    for (const id of ids) {
      if (await bookingSeenBy(ctx.db, schedule.store, id, now, off)) still.push(id);
    }
    return still;
  };
  const inbox = await records();
  for (const { conversationId, ...told } of unsent) {
    const live = await asSaid(told.names, false);
    const [was, ...others] = await asSaid(told.off, true);
    // A meeting that was moved is one notice: what stands, and what it took the place of.
    const news: MeetingNews[] = live.map((bookingId, i) => ({
      bookingId,
      state: 'stands',
      ...(i === 0 && was !== undefined ? { was } : {}),
    }));
    if (live.length === 0 && was !== undefined) news.push({ bookingId: was, state: 'cancelled' });
    for (const bookingId of others) news.push({ bookingId, state: 'cancelled' });
    for (const item of news) await tellNews(ctx, inbox, conversationId, item);
  }
}
