// A customer's meeting as an earlier turn of the AI leaves it, for tests of what comes after it: booked
// by the schedule's own module for the lead of the conversation, and told in a message that arrived. The
// turn itself (its model, its tools, the send job) is not run again for each of them; the tests of a
// booking run it. The same for a customer whose first mail was answered (`answeredTurn`), and for
// one who has only just written (`newCustomer`).
import { newId } from '@erp/db/id';
import type { CreateInput } from '@erp/records';
import { inboxRecords } from '../../../src/inbox/records.ts';
import type { StageChannel } from '../../../src/inbox/stage.ts';
import { bookOffered } from '../../../src/schedule/booking-callers.ts';
import { keepOffers } from '../../../src/schedule/offers.ts';
import { type InboxTenant, inChange } from '../support.ts';

const actor = { userId: null, staffId: null, requestId: 'told-meeting' };

/** The time `slotId` was offered in the conversation, as `offer_times` of an earlier turn leaves it. */
export const offered = (t: InboxTenant, conversationId: string, slotId: string) =>
  keepOffers(t.db, actor, { kind: 'inbox_lead', key: conversationId }, [slotId], new Date());

/** Books `slotId` for the lead of the conversation; the time as a customer is told it. */
export async function toldMeeting(
  t: InboxTenant,
  conversationId: string,
  slotId: string,
): Promise<string> {
  const { db } = t;
  const now = new Date();
  const [lead] = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select i.lead_id::text as id from tenant.inbox_threads th
         join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
        where th.tenant_id = $1::uuid and th.conversation_id = $2::uuid`,
      [tx.tenantId, conversationId],
    ),
  );
  await offered(t, conversationId, slotId);
  const booked = await bookOffered(
    {
      kind: 'inbox_lead',
      db,
      features: ['schedule.core'],
      leadId: lead?.id as string,
      conversationId,
      gone: async () => false,
    },
    { slotId, customer: { name: 'A customer' }, title: 'Meeting' },
    now,
  );
  if (booked.status !== 'booked') throw new Error(`not booked: ${booked.code}`);
  await wrote(t, conversationId, [booked.booking.bookingId]);
  return booked.booking.label ?? '';
}

/** The rows of a turn whose text arrived; `names`: the live bookings it tells of. */
const wrote = (t: InboxTenant, conversationId: string, names: string[]) =>
  inChange(t.db, (tx) =>
    tx.query(
      `with message as (
         insert into tenant.inbox_messages (tenant_id, message_id, type_id, conversation_id, channel_id,
                direction, state, command_id, sent_at, names_bookings, names_cancelled)
         select $1::uuid, $3::uuid, $4::uuid, conversation_id, channel_id, 'out', 'sent',
                gen_random_uuid(), now(), $5::uuid[], '{}'
           from tenant.inbox_threads where tenant_id = $1::uuid and conversation_id = $2::uuid
         returning message_id)
       insert into tenant.inbox_ai_turns (tenant_id, id, conversation_id, seq, task, outcome, message_id)
       select $1::uuid, gen_random_uuid(), $2::uuid, 0, 'inbox.reply', 'replied', message_id from message`,
      [tx.tenantId, conversationId, newId(), t.bindings.inbox_message.typeId, names],
    ),
  );

/** The conversation as such a turn leaves it when it answered all of it; `slotId`: and booked that time. */
export async function answeredTurn(
  t: InboxTenant,
  conversationId: string,
  slotId?: string,
): Promise<void> {
  if (slotId === undefined) await wrote(t, conversationId, []);
  else await toldMeeting(t, conversationId, slotId);
  await inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_threads set handled_through_seq = message_seq
        where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [tx.tenantId, conversationId],
    ),
  );
}

/**
 * Somebody whose first message waits, as the ingest leaves them: lead, conversation and message by the
 * record store, and the rows beside them. The ingest itself has tests of its own. With an `assignee` that
 * member alone is told of the conversation: whom else a notice goes to is asked of every member anew.
 */
export async function newCustomer(
  t: InboxTenant,
  channel: StageChannel,
  from: string,
  text: string,
  { assignee }: { assignee?: string } = {},
): Promise<{ conversationId: string; leadId: string }> {
  const { store, bindings: b } = await inboxRecords(t.tenantId, { schemaOf: async () => t.schema });
  const at = new Date().toISOString();
  const create = async (of: 'lead' | 'inbox_conversation' | 'inbox_message', said: object) => {
    const fields: Record<string, string | undefined> = b[of].fields;
    const values = Object.entries(said).map(([key, value]) => [fields[key], value]);
    const input = { values: Object.fromEntries(values) } as CreateInput;
    return (await store.create(b[of].typeId, input)).id;
  };
  const last = { last_message_at: at, last_message_preview: text };
  const leadId = await create('lead', {
    ...last,
    name: 'Pat',
    channels: [channel.kind],
    last_channel: channel.kind,
  });
  const conversationId = await create('inbox_conversation', {
    ...last,
    subject: text,
    channel: channel.kind,
    customer_name: 'Pat',
    status: 'open',
    ...(assignee ? { assignee } : {}),
    lead: leadId,
  });
  const messageId = await create('inbox_message', {
    conversation: conversationId,
    direction: 'in',
    author: 'customer',
    body: text,
    preview: text,
    sent_at: at,
    kind: 'text',
  });
  await inChange(t.db, (tx) =>
    tx.query(
      `with identity as (
         insert into tenant.inbox_identities (tenant_id, id, channel_id, external_id, channel_kind,
                display_name, lead_id, lead_type_id)
         values ($1::uuid, $2::uuid, $3::uuid, $4, $5, 'Pat', $6::uuid, $7::uuid)),
       thread as (
         insert into tenant.inbox_threads (tenant_id, conversation_id, type_id, channel_id, identity_id,
                message_seq, last_inbound_at, last_message_at)
         values ($1::uuid, $8::uuid, $9::uuid, $3::uuid, $2::uuid, 1, $12::timestamptz, $12::timestamptz)),
       message as (
         insert into tenant.inbox_messages (tenant_id, message_id, type_id, conversation_id, channel_id,
                direction, state, seq, command_id, external_id, received_at)
         values ($1::uuid, $10::uuid, $11::uuid, $8::uuid, $3::uuid, 'in', 'stored', 1,
                 gen_random_uuid(), $10::text, now()))
       insert into tenant.inbox_lead_state (tenant_id, lead_id, type_id, unread_count, last_inbound_at,
              last_message_at)
       values ($1::uuid, $6::uuid, $7::uuid, 1, $12::timestamptz, $12::timestamptz)`,
      [
        tx.tenantId,
        newId(),
        channel.id,
        from,
        channel.kind,
        leadId,
        b.lead.typeId,
        conversationId,
        b.inbox_conversation.typeId,
        messageId,
        b.inbox_message.typeId,
        at,
      ],
    ),
  );
  return { conversationId, leadId };
}
