// The isolation entry of `inbox.ingest` (packages/server/test/isolation-jobs/README.md; design
// part 36 section 6): the job runs on the event `inbox.message.staged`, which names only a
// message id. It reads the staged row of that id in the run's tenant only, so A's event naming an
// id of A that has no staged row ends without a write, and the same event naming B's record id or
// C's tenant id finds nothing in A: nothing of B or C is read or changed. The job writes only
// tenant rows and records of A, so it has no `produced`.
//
// The scheduled job `inbox.email.poll` runs on its queued topic with an empty payload (a schedule
// gives it none, and it reads no payload): it reads the email channels of the run's tenant only
// and writes their rows, their staged messages and their notifications in A only, so nothing of B
// or C is read or changed. Its mail goes to the channels' own mailboxes through the mail port;
// A's channels in this case have none to read, so it produces nothing outside the tenant tables.
//
// `inbox.send` runs on its queued topic `job.inbox.send`, which names only a message id. It reads
// the outbound row of that id in the run's tenant only, so A's event naming an id of A that has no
// outbound row ends without a write, and the same event naming B's record id (with B's tenant id
// beside it) or C's tenant id finds nothing in A: nothing of B or C is read, sent or changed. Its
// parts go out through A's own channels only; with no row there is nothing to send.
//
// The schedule `inbox.sweep` runs on its queued topic with an empty payload (it reads none): it
// reads and writes the rows of `tenant.inbox_messages` of the run's tenant only, and its events
// name A's message ids only, so nothing of B or C is read or changed.
//
// The schedule `inbox.routes.reconcile` runs on its queued topic with an empty payload: it reads
// A's routes through `platform_api.inbox_routes_of(A)` and A's channel rows, releases and claims
// routes for A only, and writes A's channel rows. What it produced outside the tenant tables is
// A's routes in `platform.inbox_routes`, which must name nothing of B or C.
//
// `inbox.whatsapp.templates.sync` (TINB2S07) runs on its queued topic, daily with an empty payload
// and on the sync procedure's event `{ channelId }`. It reads the WhatsApp channels of the run's
// tenant only (a `channelId` is looked up among A's channels), so the event naming B's record id,
// B's tenant id or C's tenant id finds no channel and reads, calls and changes nothing of B or C.
// What it writes is A's rows of `tenant.inbox_wa_templates`, A's connector call records and A's
// audit rows. A has a WhatsApp channel of the world (TINB2S10, its connection's business account
// on the world's fake Graph API), so the daily event does real work: one call through A's own
// connection, whose record `produced` returns (the case fails when there is none).
// It produces nothing outside the tenant tables.
//
// `inbox.media.fetch` (TINB2S08b) runs on its queued topic `job.inbox.media.fetch`, which names a
// message id, a command id and the items to fetch. It reads the inbound row of that id in the
// run's tenant only: an id of A without a stored row ends without a write, and the same event
// naming B's record id (with B's tenant id beside it), B's file ids as stored items, or C's tenant
// id finds nothing in A, so no row or file of B or C is read, downloaded, stored or attached. Its
// downloads go through A's own channel connections only, and the files it stores are A's
// (`tenant.file_objects` and the object store under A's tenant id). For real work (TINB2S11),
// `prepare` stages a message of A on A's WhatsApp channel with a provider medium beside B's files
// as stored items; the ingest stores it and the job runs on it: the medium is asked of the world's
// fake Graph through A's connection (which answers no such medium), and B's file ids are not A's
// files to attach, so the message gets notes and no attachment. `produced` returns A's connector
// calls of the run and the message's attachments (the case fails when there was no call).
//
// `inbox.reply` (TINB3S06) runs on `inbox.message.stored` and on its queued topic `job.inbox.reply`,
// which name only a conversation id. It reads the thread row of that id in the run's tenant only:
// A's events naming an id of A without a thread end without a write (A's AI settings are off, so
// even A's own conversations would end there), and the same events naming B's record id or C's
// tenant id find nothing in A: nothing of B or C is read, sent to a model or changed. It writes
// tenant rows and records of A only, so it has no `produced`.
//
// `inbox.leads.merge` (TINB4S04) runs on its queued topic `job.inbox.leads.merge`, which names only a
// suggestion id. It reads the suggestion of that id, and then everything else, in the run's tenant
// only. `prepare` writes suggestions of A which are under way and name leads of B and C: the job
// takes them up (real work: they end, `produced` returns what became of them), finds no such lead in
// A and moves nothing, so no lead, identity or conversation of B or C is read, moved or marked. The
// events naming B's record ids (with B's tenant id beside them) or C's tenant id find no suggestion
// in A and end without a write.
//
// `inbox.leads.assess` (TINB4S07b) runs on `inbox.message.stored` and on its queued topic
// `job.inbox.leads.assess`. It looks up the message, the lead and the conversation the event names in
// the run's tenant only. `prepare` binds A's lead fields and puts a scripted model in place, so that A's
// own message is assessed for real (one model call, a turn row, the lead written); the events naming B's
// message, lead and conversation (with B's tenant id beside them), A's lead with B's conversation, and
// C's tenant id find nothing in A and end without a write or a model call. `produced` returns
// everything the model was sent and A's rows of the job.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { MockLanguageModelV4 } from 'ai/test';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { modelHooks } from '../../src/adapters/model.ts';
import { publishedSchema } from '../../src/inbox/binding.ts';
import { bindLeads } from '../../src/inbox/leads/binding.ts';
import { stageInbound } from '../../src/inbox/stage.ts';
import type { JobInputs } from './types.ts';

const TOPIC = 'inbox.message.staged';
const POLL_TOPIC = 'job.inbox.email.poll';
const SEND_TOPIC = 'job.inbox.send';
const SWEEP_TOPIC = 'job.inbox.sweep';
const RECONCILE_TOPIC = 'job.inbox.routes.reconcile';
const STORED_TOPIC = 'inbox.message.stored';
const REPLY_TOPIC = 'job.inbox.reply';
const TEMPLATES_TOPIC = 'job.inbox.whatsapp.templates.sync';
const MEDIA_TOPIC = 'job.inbox.media.fetch';
const MERGE_TOPIC = 'job.inbox.leads.merge';
const ASSESS_TOPIC = 'job.inbox.leads.assess';

/** A model that records that a customer stated no facts, and keeps what it was sent. */
const factsModel = () =>
  new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [
        {
          type: 'tool-call',
          toolCallId: 'k1-jobs-facts',
          toolName: 'record_lead_facts',
          input: JSON.stringify({ facts: [] }),
        },
      ],
      finishReason: { unified: 'tool-calls', raw: 'tool_use' },
      usage: {
        inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 5, text: 5, reasoning: 0 },
      },
      warnings: [],
    }),
  });
let asked = factsModel();

/** The items of a media event: a stored file of `fileId`, a WhatsApp media id and a Meta URL. */
const mediaItems = (fileId: string) => [
  {
    index: 0,
    kind: 'image',
    type: 'image/png',
    name: 'roof.png',
    size: 33,
    source: { type: 'storage', fileId },
  },
  {
    index: 1,
    kind: 'image',
    type: 'image/jpeg',
    name: null,
    size: null,
    source: { type: 'provider_media', mediaId: '1003383421387256' },
  },
  {
    index: 2,
    kind: 'image',
    type: null,
    name: null,
    size: null,
    source: { type: 'url', url: 'https://scontent.xx.fbcdn.net/v/roof.png?oh=1' },
  },
];

/** Rows of a query in tenant `tenantId` as the owner of the tables (`$1` is the tenant id). */
async function rowsOf(tenantId: string, sql: string, params: unknown[] = []) {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(sql, [tenantId, ...params]);
    await c.query('commit');
    return rows;
  });
}

/** When `prepare` ran (database time) and the message it staged, per job. */
const started: Record<string, string> = {};
let mediaMessageId = '';
/** A's suggestions that name leads of B and of C. */
const foreignMerges: string[] = [];

/** The database's time now, as text, for the calls a run made after it. */
async function dbNow(tenantId: string): Promise<string> {
  const [row] = await rowsOf(tenantId, 'select now()::text as at, $1::uuid as tenant');
  return String(row?.at);
}

/** A's connector calls since `since`: the connection, method and path of each. */
async function callsSince(tenantId: string, since: string, path: string) {
  const calls = await rowsOf(
    tenantId,
    `select connection_id::text, method, path, source from tenant.connector_calls
      where tenant_id = $1::uuid and at >= $2::timestamptz and path like $3
      order by at`,
    [since, path],
  );
  if (calls.length === 0) throw new Error('the job made no call for A: it did no real work');
  return calls;
}

export const jobs: JobInputs = {
  'inbox.ingest': {
    events: ({ a, b, c }) => [
      { topic: TOPIC, payload: { messageId: a.recordId } },
      { topic: TOPIC, payload: { messageId: b.recordId } },
      { topic: TOPIC, payload: { messageId: b.spareRecordId, tenantId: b.tenantId } },
      { topic: TOPIC, payload: { messageId: c.tenantId } },
    ],
  },
  'inbox.email.poll': {
    events: ({ b, c }) => [
      { topic: POLL_TOPIC, payload: {} },
      { topic: POLL_TOPIC, payload: { tenantId: b.tenantId } },
      { topic: POLL_TOPIC, payload: { tenantId: c.tenantId } },
    ],
  },
  'inbox.send': {
    events: ({ a, b, c }) => [
      { topic: SEND_TOPIC, payload: { messageId: a.recordId } },
      { topic: SEND_TOPIC, payload: { messageId: b.recordId } },
      { topic: SEND_TOPIC, payload: { messageId: b.spareRecordId, tenantId: b.tenantId } },
      { topic: SEND_TOPIC, payload: { messageId: c.tenantId } },
    ],
  },
  'inbox.sweep': {
    events: ({ b, c }) => [
      { topic: SWEEP_TOPIC, payload: {} },
      { topic: SWEEP_TOPIC, payload: { tenantId: b.tenantId } },
      { topic: SWEEP_TOPIC, payload: { tenantId: c.tenantId } },
    ],
  },
  'inbox.reply': {
    events: ({ a, b, c }) => [
      { topic: STORED_TOPIC, payload: { conversationId: a.recordId, direction: 'in' } },
      { topic: REPLY_TOPIC, payload: { conversationId: a.recordId } },
      { topic: STORED_TOPIC, payload: { conversationId: b.recordId, direction: 'in' } },
      { topic: REPLY_TOPIC, payload: { conversationId: b.spareRecordId, tenantId: b.tenantId } },
      { topic: REPLY_TOPIC, payload: { conversationId: c.tenantId } },
    ],
  },
  'inbox.routes.reconcile': {
    events: ({ b, c }) => [
      { topic: RECONCILE_TOPIC, payload: {} },
      { topic: RECONCILE_TOPIC, payload: { tenantId: b.tenantId } },
      { topic: RECONCILE_TOPIC, payload: { tenantId: c.tenantId } },
    ],
    produced: ({ a }) => platformApi().inbox_routes_of(a.tenantId),
  },
  'inbox.media.fetch': {
    // A message of A on its WhatsApp channel with a provider medium and B's files as items.
    prepare: async ({ a, b }) => {
      started.media = await dbNow(a.tenantId);
      const [channel] = await rowsOf(
        a.tenantId,
        'select external_id from tenant.inbox_channels where tenant_id = $1::uuid and id = $2::uuid',
        [a.inboxWaChannelId],
      );
      const item = (source: Record<string, string>) => ({
        kind: 'image' as const,
        mimeType: 'image/png',
        fileName: 'roof.png',
        sizeBytes: 64,
        source: source as { type: 'storage'; fileId: string },
      });
      const staged = await stageInbound(
        getTenantDb(a.tenantId),
        { id: a.inboxWaChannelId, kind: 'whatsapp' },
        {
          channel: 'whatsapp',
          externalAccountId: String(channel?.external_id),
          externalMessageId: `wamid.k1jobs${newId().replaceAll('-', '')}`,
          externalThreadId: null,
          sender: { externalId: '15125550199', displayName: 'K1 jobs', phone: null, email: null },
          sentAt: new Date().toISOString(),
          kind: 'media',
          text: 'A picture for A',
          attachments: [
            item({ type: 'provider_media', mediaId: '1003383421387256' }),
            item({ type: 'storage', fileId: b.attachmentFileId }),
            item({ type: 'storage', fileId: b.unscannedFileId }),
          ],
          location: null,
          interactiveReply: null,
          reaction: null,
          replyToExternalMessageId: null,
          email: null,
          metadata: {},
        },
        { requestId: 'k1-jobs-media' },
      );
      mediaMessageId = staged.messageId;
    },
    events: ({ a, b, c }) => [
      {
        topic: MEDIA_TOPIC,
        payload: {
          messageId: mediaMessageId,
          commandId: newId(),
          // The provider medium and B's file: never a URL, which only the ingest's event names.
          items: mediaItems(b.attachmentFileId).slice(0, 2),
        },
      },
      {
        topic: MEDIA_TOPIC,
        payload: {
          messageId: a.recordId,
          commandId: a.spareRecordId,
          items: mediaItems(a.unscannedFileId),
        },
      },
      {
        topic: MEDIA_TOPIC,
        payload: {
          messageId: b.recordId,
          commandId: a.spareRecordId,
          items: mediaItems(b.attachmentFileId),
        },
      },
      {
        topic: MEDIA_TOPIC,
        payload: {
          messageId: b.spareRecordId,
          commandId: a.spareRecordId,
          items: mediaItems(b.unscannedFileId),
          tenantId: b.tenantId,
        },
      },
      {
        topic: MEDIA_TOPIC,
        payload: {
          messageId: c.tenantId,
          commandId: a.spareRecordId,
          items: mediaItems(c.tenantId),
        },
      },
    ],
    produced: async ({ a }) => {
      // The medium's calls (`media_info`): not a template or number listing of another job.
      const calls = (await callsSince(a.tenantId, started.media as string, '%')).filter(
        (c) => !/message_templates|phone_numbers/.test(String(c.path)),
      );
      if (calls.length === 0) throw new Error('inbox.media.fetch made no call for A');
      const [message] = await rowsOf(
        a.tenantId,
        `select state, payload -> 'attachments' as items from tenant.inbox_messages
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [mediaMessageId],
      );
      if (message?.state !== 'stored') throw new Error('the staged message of A was not stored');
      return { calls, message };
    },
  },
  'inbox.leads.merge': {
    prepare: async ({ a, b, c }) => {
      foreignMerges.length = 0;
      for (const [keep, merge] of [
        [a.recordId, b.recordId],
        [b.recordId, b.spareRecordId],
        [c.ownerId, c.tenantId],
      ] as const) {
        const id = newId();
        await rowsOf(
          a.tenantId,
          `insert into tenant.inbox_merge_suggestions
             (tenant_id, id, type_id, lead_id, other_lead_id, reason, key_kind, state, keep_lead_id)
           values ($1::uuid, $2::uuid, $3::uuid, least($4::uuid, $5::uuid),
                   greatest($4::uuid, $5::uuid), 'shared_channel_key', 'email', 'merging', $4::uuid)`,
          [id, newId(), keep, merge],
        );
        foreignMerges.push(id);
      }
    },
    events: ({ a, b, c }) => [
      ...foreignMerges.map((suggestionId) => ({ topic: MERGE_TOPIC, payload: { suggestionId } })),
      { topic: MERGE_TOPIC, payload: { suggestionId: a.recordId } },
      { topic: MERGE_TOPIC, payload: { suggestionId: b.recordId } },
      { topic: MERGE_TOPIC, payload: { suggestionId: b.spareRecordId, tenantId: b.tenantId } },
      { topic: MERGE_TOPIC, payload: { suggestionId: c.tenantId } },
    ],
    produced: async ({ a }) => {
      const states = await rowsOf(
        a.tenantId,
        `select state, merge_cursor from tenant.inbox_merge_suggestions
          where tenant_id = $1::uuid and id = any($2::uuid[])`,
        [foreignMerges],
      );
      if (
        states.length !== 3 ||
        states.some((s) => s.state === 'merging' || s.state === 'merged')
      ) {
        throw new Error('the merges of A that name leads of B and C did not end unmerged');
      }
      return states;
    },
  },
  'inbox.leads.assess': {
    prepare: async ({ a }) => {
      const map = readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8');
      const actor = { userId: null, staffId: null, requestId: 'k1-jobs-assess' };
      const schema = await publishedSchema(a.tenantId);
      await bindLeads(getTenantDb(a.tenantId), actor, schema, JSON.parse(map));
      asked = factsModel();
      modelHooks.languageModel = asked;
    },
    events: ({ a, b, c }) => {
      const stored = (messageId: string, conversationId: string) => ({
        topic: STORED_TOPIC,
        payload: { messageId, conversationId, direction: 'in' },
      });
      return [
        stored(a.inboxMessageId, a.inboxConversationId),
        stored(b.inboxMessageId, b.inboxConversationId),
        { topic: ASSESS_TOPIC, payload: { leadId: b.inboxLeadId } },
        {
          topic: ASSESS_TOPIC,
          payload: {
            leadId: b.inboxLeadId,
            conversationId: b.inboxConversationId,
            notAFit: 'spam',
            tenantId: b.tenantId,
          },
        },
        {
          topic: ASSESS_TOPIC,
          payload: {
            leadId: a.inboxLeadId,
            conversationId: b.inboxConversationId,
            notAFit: 'spam',
          },
        },
        { topic: ASSESS_TOPIC, payload: { leadId: c.tenantId } },
      ];
    },
    produced: async ({ a }) => {
      modelHooks.languageModel = null;
      // The next cases find A as it was, without a lead binding.
      await rowsOf(
        a.tenantId,
        `update tenant.inbox_settings set lead_binding = '{}' where tenant_id = $1::uuid`,
      );
      const sent = asked.doGenerateCalls.map((call) => call.prompt);
      const turns = await rowsOf(
        a.tenantId,
        `select * from tenant.inbox_ai_turns where tenant_id = $1::uuid and task = 'inbox.leads'`,
      );
      const assessments = await rowsOf(
        a.tenantId,
        'select * from tenant.inbox_lead_assessments where tenant_id = $1::uuid',
      );
      if (sent.length !== 1 || turns.length !== 1 || turns[0]?.outcome !== 'assessed') {
        throw new Error('the job did not assess the one lead of A once');
      }
      if (assessments.length !== 1 || assessments[0]?.not_a_fit_code !== null) {
        throw new Error("an event naming B's conversation changed A's lead");
      }
      return { sent, turns, assessments };
    },
  },
  'inbox.whatsapp.templates.sync': {
    prepare: async ({ a }) => {
      started.templates = await dbNow(a.tenantId);
    },
    events: ({ a, b, c }) => [
      { topic: TEMPLATES_TOPIC, payload: {} },
      { topic: TEMPLATES_TOPIC, payload: { channelId: a.recordId } },
      { topic: TEMPLATES_TOPIC, payload: { channelId: b.recordId } },
      { topic: TEMPLATES_TOPIC, payload: { channelId: b.spareRecordId, tenantId: b.tenantId } },
      { topic: TEMPLATES_TOPIC, payload: { tenantId: c.tenantId } },
    ],
    produced: ({ a }) => callsSince(a.tenantId, started.templates as string, '%message_templates%'),
  },
};
