// The inbox and the meetings of the demo workspace acme (TUI17S17a): made-up leads who wrote on
// one test channel, the answers they got, and two coming meetings. `pnpm seed` calls it for acme
// before the generic records, which leave these four record types out (`INBOX_DEMO_TYPES`): an
// invented record of the year 2030 would stand above every real one.
//
// Everything goes the way a real message goes: `stageInbound` and the ingest job for what a
// customer writes, `queueOutbound` and the send job for an answer, `bookSlot` for a meeting. These
// write the time of an answer as now, so `setBack` then moves it to the time of the story.
//
// Every name, address and text is made up. Addresses are at example.com; telephone numbers are of
// ranges kept for fiction (+1 xxx 555 01xx, Sweden 070-174 06 xx, Germany 030 23125 xxx, France
// 06 39 98 xx xx).
//
// A second run makes nothing: a lead whose first message was staged before gets only the messages
// it still lacks (a run cut off half way), and none when its records were deleted since.
import { randomBytes } from 'node:crypto';
import { resetLoaderCaches } from '../../packages/config/src/server/index.ts';
import { loadDbEnv } from '../../packages/db/src/env.ts';
import { newId } from '../../packages/db/src/id.ts';
import { commitChange, getTenantDb, platformApi } from '../../packages/db/src/index.ts';
import { publishedSchema } from '../../packages/server/src/binding/by-keys.ts';
import { accessFor } from '../../packages/server/src/context.ts';
import { bindInbox, readBinding } from '../../packages/server/src/inbox/binding.ts';
import { createChannel, listChannels } from '../../packages/server/src/inbox/channels/store.ts';
import { testChannelTransport } from '../../packages/server/src/inbox/channels/test/adapter.ts';
import { TEST_CHANNEL_SECRET_NAME } from '../../packages/server/src/inbox/channels/test/webhook.ts';
import {
  INBOX_INGEST_JOB,
  INBOX_MESSAGE_STAGED,
  ingestStaged,
} from '../../packages/server/src/inbox/ingest.ts';
import { markLeadRead } from '../../packages/server/src/inbox/leads.ts';
import { queueOutbound } from '../../packages/server/src/inbox/outbound.ts';
import { inboxRecords } from '../../packages/server/src/inbox/records.ts';
import { INBOX_SEND_JOB, runSend } from '../../packages/server/src/inbox/send/job.ts';
import { stageInbound } from '../../packages/server/src/inbox/stage.ts';
import { bindSchedule, readScheduleBinding } from '../../packages/server/src/schedule/binding.ts';
import { bookSlot } from '../../packages/server/src/schedule/book.ts';
import { scheduleRecords } from '../../packages/server/src/schedule/records.ts';
import {
  readScheduleSettings,
  setScheduleSettings,
} from '../../packages/server/src/schedule/settings.ts';
import { scheduleSlots } from '../../packages/server/src/schedule/slots.ts';
import { DEMO_LEADS, DEMO_MEETINGS, DEMO_RULES, minutesBefore } from './inbox-demo-data.mjs';
import { isOnThisMachine } from './local.mjs';

/** The record types whose records only this file makes in a workspace with the demo. */
export const INBOX_DEMO_TYPES = ['lead', 'inbox_conversation', 'inbox_message', 'schedule_booking'];

const SYSTEM = { userId: null, staffId: null, requestId: 'seed' };
const MINUTE = 60_000;
/** The most bookings the demo looks at for the titles of its own. */
const PAGE = 200;

/** Refuses a database that is not on this machine: the demo is for local and test databases. */
function requireLocalDatabase(env) {
  const { platformUrl, tenantUrls } = loadDbEnv('client', env);
  if (![platformUrl, ...Object.values(tenantUrls)].every(isOnThisMachine)) {
    throw new Error('seed: the inbox demo is made on a database of this machine only');
  }
}

/** The context the job worker gives a handler, for one run of `job` on an event of `messageId`. */
function jobContext(db, job, topic, messageId) {
  const id = newId();
  return {
    job,
    tenantId: db.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db,
    actor: { ...SYSTEM, requestId: `job:${id}` },
    event: { id, topic, payload: { messageId }, createdAt: new Date() },
    idempotencyKey: `${job}:${id}`,
    commit: (change) => commitChange(db, change),
  };
}

/**
 * Seeds the inbox and the meetings of `tenantId`, whose published configuration has the CRM's
 * types. `members`: the user ids of an administrator and of a member who answers. Answers how
 * many messages and bookings it made; 0 and 0 when all were there. `env` names the databases.
 */
export async function seedInboxDemo({ tenantId, members, now = new Date(), env = process.env }) {
  requireLocalDatabase(env);
  const db = getTenantDb(tenantId);
  resetLoaderCaches();
  const features = (await platformApi().tenant_runtime(tenantId))?.features ?? [];
  const people = {};
  for (const [name, userId] of Object.entries(members)) {
    const actor = { userId, staffId: null, requestId: 'seed' };
    const access = await accessFor({ tenantId, user: { id: userId }, features, db, actor });
    people[name] = { userId, actor, store: access.store, policy: access.policy };
  }

  if ((await readBinding(db)).bindings === null) {
    await bindInbox(db, people.admin.actor, await publishedSchema(tenantId));
  }
  const channel = await demoChannel(db, people.admin.actor);
  const inbox = await inboxRecords(tenantId, { requestId: 'seed' });
  const world = { db, inbox, channel, people, now };
  let messages = 0;
  // The lead who wrote last comes last, as in a real inbox.
  for (const lead of [...DEMO_LEADS].reverse()) messages += await seedLead(world, lead);
  const bookings = await seedMeetings(world);
  return { messages, bookings };
}

/** The demo's test channel, made when the workspace has none of its account id. */
async function demoChannel(db, actor) {
  const externalId = `demo-${db.tenantId}`;
  const found = (await listChannels(db)).find(
    (c) => c.kind === 'test' && c.externalId === externalId,
  );
  if (found) return found;
  return createChannel(db, actor, {
    kind: 'test',
    name: 'Website form (test)',
    externalId,
    // Signs the calls of the test channel's webhook, which the demo does not use.
    secrets: { [TEST_CHANNEL_SECRET_NAME]: randomBytes(24).toString('base64url') },
  });
}

// ---------- leads and messages ----------

/** Makes the messages of one lead that are not there yet; answers how many. */
async function seedLead(world, lead) {
  const { db, inbox, now } = world;
  const { store, bindings } = inbox;
  const m = bindings.inbox_message;
  const ago = minutesBefore(lead);
  const at = (i) => new Date(now.getTime() - ago[i] * MINUTE).toISOString();

  // The first message says whether the lead was made before.
  const first = await receive(world, lead, 0, at(0));
  const opening = await store.get(m.typeId, first.messageId);
  if (!opening) return 0;
  const conversationId = opening.values[m.fields.conversation];
  const conversation = await store.get(bindings.inbox_conversation.typeId, conversationId);
  if (!conversation) return 0;
  // The rows of the messages, not their records: a draft a member discarded, or a message
  // somebody deleted, is not made again.
  const [{ have }] = await db.read((tx) =>
    tx.query(
      `select count(*)::int as have from tenant.inbox_messages
        where tenant_id = $1::uuid and conversation_id = $2::uuid and state <> 'staged'`,
      [tx.tenantId, conversationId],
    ),
  );
  const missing = lead.lines.length - have;
  if (first.duplicate && missing <= 0) return 0;

  for (let i = have; i < lead.lines.length; i++) {
    const { from, text } = lead.lines[i];
    if (from === 'customer') await receive(world, lead, i, at(i));
    else await answer(world, { conversationId, from, text, at: at(i) });
  }
  await finishLead(world, lead, conversationId);
  return missing + (first.duplicate ? 0 : 1);
}

/** Line `i` of the lead comes in on the test channel and is stored by the ingest job. */
async function receive({ db, channel }, lead, i, sentAt) {
  const staged = await stageInbound(
    db,
    { id: channel.id, kind: 'test' },
    {
      channel: 'test',
      externalAccountId: channel.externalId,
      externalMessageId: `${lead.key}-${i + 1}`,
      externalThreadId: null,
      sender: {
        externalId: lead.key,
        displayName: lead.name,
        phone: lead.phone ?? null,
        email: lead.email,
      },
      sentAt,
      kind: 'text',
      text: lead.lines[i].text,
      attachments: [],
      location: null,
      interactiveReply: null,
      reaction: null,
      replyToExternalMessageId: null,
      email: null,
      metadata: {},
    },
    { requestId: 'seed' },
  );
  // A message that is stored already is left as it is.
  await ingestStaged(jobContext(db, INBOX_INGEST_JOB, INBOX_MESSAGE_STAGED, staged.messageId));
  return staged;
}

/**
 * An answer at the time `at`: of a member (`sales` or `admin`), sent; of a member whose send fails
 * (`failed`); or a draft of the AI (`draft`), which waits for a member.
 */
async function answer(world, { conversationId, from, text, at }) {
  const { db, inbox, people } = world;
  if (from === 'draft') {
    // The payload names a turn, as the reply job writes it, so a later draft of the AI replaces it.
    const draft = { turnId: newId() };
    const input = { conversationId, author: 'ai', text, draft };
    const { messageId } = await queueOutbound(db, SYSTEM, input, inbox.store);
    return setBack(world, { conversationId, messageId, at });
  }
  const member = people[from === 'failed' ? 'sales' : from];
  const { messageId } = await queueOutbound(
    db,
    member.actor,
    { conversationId, author: 'member', text },
    member.store,
    { policy: member.policy },
  );
  if (from === 'failed') {
    testChannelTransport.failNext(1, { code: 'recipient_unreachable', retryable: false });
  }
  await runSend(jobContext(db, INBOX_SEND_JOB, `job.${INBOX_SEND_JOB}`, messageId));
  return setBack(world, { conversationId, messageId, at });
}

/**
 * Moves an answer made now to the time `at`: the message record and its delivery, and, when it
 * went out, the conversation's and the lead's last message. The hold a member's answer puts on the
 * AI is moved with it. The messages of a lead are made in the order of their times, so `at` is the
 * latest of the conversation.
 */
async function setBack({ db, inbox }, { conversationId, messageId, at }) {
  const { store, bindings } = inbox;
  const { inbox_message: m, inbox_conversation: c, lead: l } = bindings;
  const state = await commitChange(db, {
    actor: SYSTEM,
    action: 'inbox.message.set_back',
    object: { kind: 'inbox_message', id: messageId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [row] = await tx.query(
        `update tenant.inbox_messages
            set queued_at = case when queued_at is null then null else $3::timestamptz end,
                sent_at = case when sent_at is null then null else $3::timestamptz end,
                failed_at = case when failed_at is null then null else $3::timestamptz end
          where tenant_id = $1::uuid and message_id = $2::uuid
          returning state`,
        [tx.tenantId, messageId, at],
      );
      const sent = row?.state === 'sent';
      if (row?.state !== 'draft') {
        await tx.query(
          `update tenant.inbox_threads
              set ai_paused_until = ai_paused_until - (now() - $3::timestamptz),
                  last_outbound_at = case when $4 then $3::timestamptz else last_outbound_at end,
                  last_message_at = case when $4 then $3::timestamptz else last_message_at end
            where tenant_id = $1::uuid and conversation_id = $2::uuid`,
          [tx.tenantId, conversationId, at, sent],
        );
      }
      if (sent) {
        await tx.query(
          `update tenant.inbox_lead_state set last_message_at = $3::timestamptz
            where tenant_id = $1::uuid
              and lead_id = (select i.lead_id from tenant.inbox_threads t
                               join tenant.inbox_identities i
                                 on i.tenant_id = t.tenant_id and i.id = t.identity_id
                              where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid)`,
          [tx.tenantId, conversationId, at],
        );
      }
      return row?.state ?? null;
    },
    audit: () => ({ at }),
    events: () => [{ topic: 'inbox.message.set_back', payload: { messageId } }],
  });
  await patch(store, m.typeId, messageId, { [m.fields.sent_at]: at });
  if (state !== 'sent') {
    const wanted = ['draft', 'failed'];
    if (!wanted.includes(state)) throw new Error(`seed: an answer of the inbox demo is ${state}`);
    return;
  }
  const conversation = await patch(store, c.typeId, conversationId, {
    [c.fields.last_message_at]: at,
  });
  await patch(store, l.typeId, conversation.values[c.fields.lead], {
    [l.fields.last_message_at]: at,
  });
}

/** Who works on the lead, the state of its conversation, and whether it was read. */
async function finishLead({ db, inbox, people }, lead, conversationId) {
  const { store, bindings } = inbox;
  const { inbox_conversation: c, lead: l } = bindings;
  const assignee = lead.assignee ? people[lead.assignee].userId : undefined;
  const conversation = await patch(store, c.typeId, conversationId, {
    ...(assignee ? { [c.fields.assignee]: assignee } : {}),
    ...(lead.status ? { [c.fields.status]: lead.status } : {}),
  });
  const leadId = conversation.values[c.fields.lead];
  await patch(store, l.typeId, leadId, assignee ? { [l.fields.assignee]: assignee } : {});
  if (lead.read) {
    const reader = people[lead.assignee ?? 'sales'];
    await markLeadRead(db, reader.actor, reader.store, bindings, leadId);
  }
}

/** The record with `values` written on it; as it is when there are none. */
async function patch(store, typeId, id, values) {
  const row = await store.get(typeId, id);
  if (!row) throw new Error('seed: a record of the inbox demo is gone');
  if (Object.keys(values).length === 0) return row;
  return store.update(typeId, id, { expectedVersion: row.version, values });
}

// ---------- meetings ----------

/** Binds the schedule, sets its rules once and books the coming meetings; answers how many. */
async function seedMeetings({ db, people, now }) {
  const { tenantId } = db;
  const { actor } = people.admin;
  if ((await readScheduleBinding(db)).bindings === null) {
    await bindSchedule(db, actor, await publishedSchema(tenantId));
  }
  // Version 1 is the bind's: nobody saved rules yet.
  const saved = await readScheduleSettings(db);
  const settings =
    saved.version > 1 ? saved : await setScheduleSettings(db, actor, DEMO_RULES, saved.version);
  const { store, bindings } = await scheduleRecords(tenantId);
  const { typeId, fields } = bindings.schedule_booking;
  const titles = (await store.list({ typeId, limit: PAGE })).rows.map(
    (r) => r.values[fields.title],
  );
  let made = 0;
  for (const { by, afterHours, ...meeting } of DEMO_MEETINGS) {
    if (titles.includes(meeting.title)) continue;
    const member = people[by];
    const search = { store: member.store, bindings, settings, now, calendarBusy: [] };
    const from = new Date(now.getTime() + afterHours * 60 * MINUTE);
    const slot = (await scheduleSlots({ ...search, from })).find(
      (s) => Date.parse(s.startsAt) >= from.getTime(),
    );
    if (!slot) throw new Error(`seed: no free time for the meeting "${meeting.title}"`);
    await bookSlot({
      ...search,
      ...meeting,
      db,
      actor: member.actor,
      slotId: slot.id,
      commandId: newId(),
      source: 'manual',
    });
    made++;
  }
  return made;
}
