// What a reply run leaves behind that dies for good (TINB4S09): its worker is gone in the last
// attempt, so nothing after the claim ran. It had booked nothing, so no meeting speaks of it
// (`ai/lost-turn.test.ts` has those): the customer's message stands unanswered. The sweep finds it by the
// lease nobody gave back, and staff are told once, by the notice for unanswered messages. And in a
// conversation longer than what a turn is given, the AI still knows that it wrote there before.
import { newId } from '@erp/db/id';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { modelHooks } from '../../src/adapters/model.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { claimTurn, readGate, replyHooks } from '../../src/inbox/ai/reply/claim.ts';
import { INBOX_REPLY_JOB, runReply } from '../../src/inbox/ai/reply/job.ts';
import { bindInbox } from '../../src/inbox/binding.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../src/inbox/ingest.ts';
import { TIMELINE_LIMIT_MAX } from '../../src/inbox/leads.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import { sweepInbox } from '../../src/inbox/sweep.ts';
import type { TenantState } from '../../src/middleware/tenant-state.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { say } from './ai/conversations.ts';
import { TEST_BUSINESS } from './ai/fixtures.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  inChange,
  jobContext,
  messageRow,
  rows,
  testMessage,
  unique,
} from './support.ts';

const actor = { userId: null, staffId: null, requestId: 'dead-run-test' };
let ws: Workspace;
let t: InboxTenant;
let channel: StageChannel;

beforeAll(async () => {
  ws = await crmWorkspace();
  const { tenantId, db } = ws;
  await grantFeatures(tenantId, ['inbox.core', 'inbox.ai.reply', 'notifications.inbox']);
  const schema = await publishedSchema(tenantId);
  t = { tenantId, db, schema, bindings: await bindInbox(db, actor, schema) };
  channel = await addChannel(t, 'test');
  const ai = { enabled: true, hours: { afterHoursMode: 'normal' }, business: TEST_BUSINESS };
  await inChange(db, async (tx) => {
    await tx.query(
      `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set ai = excluded.ai`,
      [tx.tenantId, JSON.stringify(ai)],
    );
    await tx.query(
      `update tenant.inbox_channels set ai_mode = 'auto' where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, channel.id],
    );
  });
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
  // Past the debounce.
  replyHooks.now = () => new Date(Date.now() + 6_000);
}, 60_000);
afterAll(async () => {
  replyHooks.now = () => new Date();
  // Nothing of this tenant is swept by another file.
  await threads('reply_lease_until = null');
});

const threads = (set: string, conversationId: string | null = null) =>
  inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_threads set ${set}
        where tenant_id = $1::uuid and ($2::uuid is null or conversation_id = $2::uuid)`,
      [tx.tenantId, conversationId],
    ),
  );
async function writes(from: string, text = 'Can someone come?'): Promise<string> {
  const { messageId } = await stageInbound(ws.db, channel, testMessage({ from, text }));
  await ingestStaged(jobContext(t, messageId), { schemaOf: async () => t.schema });
  return (await messageRow(t, messageId))?.conversation_id as string;
}
/** A customer wrote, and the run for it died right after its claim, `minutes` ago. */
async function died(minutes = 11): Promise<{ from: string; conversationId: string }> {
  const from = unique('dead');
  const conversationId = await writes(from);
  expect((await claimTurn(jobContext(t, newId()), conversationId)).kind).toBe('claimed');
  await threads(
    `reply_lease_until = now() - interval '${minutes} minutes',
     last_inbound_at = now() - interval '${minutes + 2} minutes'`,
    conversationId,
  );
  return { from, conversationId };
}
const sweep = () =>
  sweepInbox(jobContext(t, newId()), { featuresOf: async () => ['inbox.ai.reply'] });
const told = (conversationId: string) =>
  rows<{ kind: string; cause: string }>(
    t,
    `select kind, subject->>'cause' as cause from tenant.notifications
      where tenant_id = $1::uuid and record_id = $2::uuid and user_id = $3::uuid and inbox
        and kind in ('inbox.unanswered', 'inbox.handoff')`,
    [conversationId, ws.members.admin.userId],
  );
/** Runs the reply job for the conversation; what its one model call was asked. */
async function answers(conversationId: string): Promise<string> {
  const asked: string[] = [];
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async (options) => {
      asked.push(JSON.stringify(options.prompt));
      return say('Yes, somebody can.');
    },
  });
  const id = newId();
  await runReply({
    ...jobContext(t, newId()),
    job: INBOX_REPLY_JOB,
    event: {
      id,
      topic: INBOX_MESSAGE_STORED,
      payload: { conversationId, messageId: newId(), direction: 'in', author: 'customer' },
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_REPLY_JOB}:${id}`,
  }).finally(() => {
    modelHooks.languageModel = null;
  });
  expect(asked).toHaveLength(1);
  return asked[0] as string;
}
const UNANSWERED = [{ kind: 'inbox.unanswered', cause: 'unreachable' }];

it("F-TINB4-1: of a customer's message whose last run died, staff are told, once", async () => {
  const { conversationId } = await died();
  await sweep();
  expect(await told(conversationId)).toEqual(UNANSWERED);
  // Two sweeps at once, and one after the hour in which nobody is told twice.
  await Promise.all([sweep(), sweep()]);
  await inChange(t.db, (tx) =>
    tx.query(
      `update tenant.notifications set created_at = created_at - interval '2 hours'
        where tenant_id = $1::uuid and record_id = $2::uuid`,
      [tx.tenantId, conversationId],
    ),
  );
  await sweep();
  expect(await told(conversationId)).toEqual(UNANSWERED);
  // The message is still the customer's to have answered: the AI, too, may answer the next one.
  expect(await readGate(ws.db, conversationId)).toMatchObject({
    handledThroughSeq: 0,
    messageSeq: 1,
  });
});

it('nobody is told while a run may still come, or when a person or a later run has the conversation', async () => {
  const young = await died(5);
  const later = await died();
  await writes(later.from, 'Hello?');
  const held = await died();
  await threads(
    `ai_paused_until = now() + interval '1 hour', ai_paused_reason = 'member'`,
    held.conversationId,
  );
  const answered = await died();
  await threads('handled_through_seq = message_seq', answered.conversationId);
  const off = await died();
  await threads(`state = 'closed'`, off.conversationId);
  await sweep();
  for (const { conversationId } of [young, later, held, answered, off]) {
    expect(await told(conversationId)).toEqual([]);
  }
});

it('in a conversation longer than a turn is given, the AI’s next answer is not its first', async () => {
  const from = unique('long');
  const conversationId = await writes(from);
  const FIRST = 'this is your first message';
  expect(await answers(conversationId)).toContain(FIRST);
  // What the customer wrote since fills all a turn is given: stored as the ingest does, without the
  // ingest itself, and answered by nobody.
  const { store, bindings } = await inboxRecords(t.tenantId, { schemaOf: async () => t.schema });
  const { typeId, fields } = bindings.inbox_message;
  const at = new Date(Date.now() + 60_000).toISOString();
  const ids = await Promise.all(
    Array.from({ length: TIMELINE_LIMIT_MAX }, async (_, n) => {
      const values = {
        [fields.conversation]: conversationId,
        [fields.direction]: 'in',
        [fields.author]: 'customer',
        [fields.body]: `Message ${n}`,
        [fields.kind]: 'text',
        [fields.sent_at]: at,
      };
      return (await store.create(typeId, { values } as Parameters<typeof store.create>[1])).id;
    }),
  );
  await inChange(t.db, async (tx) => {
    await tx.query(
      `insert into tenant.inbox_messages (tenant_id, message_id, type_id, conversation_id, channel_id,
              direction, state, command_id, received_at, seq)
       select $1::uuid, m.id, $2::uuid, $3::uuid, $4::uuid, 'in', 'stored', gen_random_uuid(), now(),
              th.message_seq + m.n
         from unnest($5::uuid[]) with ordinality m(id, n)
         join tenant.inbox_threads th on th.tenant_id = $1::uuid and th.conversation_id = $3::uuid`,
      [tx.tenantId, typeId, conversationId, channel.id, ids],
    );
  });
  await threads(`message_seq = message_seq + ${TIMELINE_LIMIT_MAX}`, conversationId);
  const prompt = await answers(conversationId);
  expect(prompt).toContain('Message 99');
  expect(prompt).not.toContain(FIRST);
});
