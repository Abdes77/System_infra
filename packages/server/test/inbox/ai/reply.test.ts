// The reply job `inbox.reply` (TINB3S06; autobuild/SPEC.md QINB.46, QINB.53; docs/design/part-36.md
// D12, D13, 13 L6). Adapted from the owner's Customer-Support repository
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, `packages/pipeline/src/reply/reply.db.test.ts`, owner's
// own code): its way of proving the pipeline (a real database, a scripted model, the handler run
// directly with a crash hook) is kept; the scripted model is the AI SDK's `MockLanguageModelV4`
// through `modelHooks.languageModel`, the clock is `replyHooks.now`, and the cases are this
// step's: each gate, the reply limit, `auto` and `draft`, after hours and `no_reply`, the
// debounce, two runs at once, a pause or a second turn while the model runs, the model's budget,
// each action on the turn's conversation only, each crash point with the sweeper's repair, no
// transaction open while the model runs, the context without drafts or failed messages, and
// QINB.53 (a fact given by email answers a question on the test channel of the same lead).
import { AsyncResource } from 'node:async_hooks';
import {
  commitChange,
  currentTenantStorage,
  getTenantDb,
  type Json,
  registerPreCommitCheck,
  type TenantDb,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { type JobContext, jobByName, subscribersOf } from '@erp/jobs';
import { setUserRoles } from '@erp/permissions/server';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { modelHooks } from '../../../src/adapters/model.ts';
import { addOrganizationMember, findOrCreateUser } from '../../../src/auth/index.ts';
import { inboxModelHooks } from '../../../src/inbox/ai/model.ts';
import { claimTurn, REPLY_LEASE_SECONDS, replyHooks } from '../../../src/inbox/ai/reply/claim.ts';
import { staffTold } from '../../../src/inbox/ai/reply/handoff.ts';
import {
  INBOX_REPLY_JOB,
  REPLY_MODEL_BUDGET_MS,
  replyJob,
  runReply,
} from '../../../src/inbox/ai/reply/job.ts';
import type { InboxAiSettingsInput } from '../../../src/inbox/ai/settings.ts';
import type { NormalizedInbound } from '../../../src/inbox/channels/contract.ts';
import { MemoryTestTransport } from '../../../src/inbox/channels/test/transport.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../../src/inbox/ingest.ts';
import { outboundHooks, queueOutbound } from '../../../src/inbox/outbound.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import { sendHooks } from '../../../src/inbox/send/job.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import { SWEEP_BATCH, sweepInbox } from '../../../src/inbox/sweep.ts';
import { setRecordRoomLimits } from '../../../src/limits/record-room.ts';
import type { TenantState } from '../../../src/middleware/tenant-state.ts';
import {
  addChannel,
  emailMessage,
  fieldValue,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  messageRow,
  recordsOf,
  rows,
  testMessage,
  unique,
} from '../support.ts';
import { sameHoursOn, TEST_BUSINESS } from './fixtures.ts';

const ADMIN_ROLE = '0190f200-0000-7000-8000-000000002001';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

type GenerateResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
type CallOptions = MockLanguageModelV4['doGenerateCalls'][number];

const USAGE: GenerateResult['usage'] = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};
const textStep = (text: string): GenerateResult => ({
  content: [{ type: 'text', text }],
  finishReason: { unified: 'stop', raw: 'end_turn' },
  usage: USAGE,
  warnings: [],
});
let toolCalls = 0;
const toolStep = (toolName: string, input: unknown): GenerateResult => {
  toolCalls += 1;
  return {
    content: [
      {
        type: 'tool-call',
        toolCallId: `call-${toolCalls}`,
        toolName,
        input: JSON.stringify(input),
      },
    ],
    finishReason: { unified: 'tool-calls', raw: 'tool_use' },
    usage: USAGE,
    warnings: [],
  };
};

const REPLY = 'We can come by on Monday to take a look at the roof.';

/** A scripted model: each call answers the next step of `steps` (the last one again after). */
function scripted(
  steps: (GenerateResult | ((call: CallOptions) => Promise<GenerateResult>))[],
): MockLanguageModelV4 {
  let at = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async (call) => {
      const step = steps[Math.min(at, steps.length - 1)];
      at += 1;
      if (step === undefined) throw new Error('no step');
      return typeof step === 'function' ? step(call) : step;
    },
  });
  modelHooks.languageModel = model;
  return model;
}

/** Everything the model was sent in a call, as text. */
const promptText = (call: CallOptions | undefined) => JSON.stringify(call?.prompt ?? []);

const tenants: string[] = [];
let transport: MemoryTestTransport;
let limit: number | undefined;

beforeEach(() => {
  transport = new MemoryTestTransport();
  sendHooks.testTransport = transport;
  limit = undefined;
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = {
    get: async () =>
      ({ limits: limit === undefined ? {} : { aiRequests: limit } }) as unknown as TenantState,
  };
  // Past the debounce unless a case moves the clock itself.
  replyHooks.now = () => new Date(Date.now() + 6_000);
  replyHooks.modelBudgetMs = null;
});

afterEach(() => {
  modelHooks.languageModel = null;
  sendHooks.testTransport = null;
  outboundHooks.afterStep = null;
  replyHooks.now = () => new Date();
  replyHooks.modelBudgetMs = null;
  inboxModelHooks.writeUsage = async () => {};
});

afterAll(async () => {
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenants]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenants]);
  });
}, 30_000);

/** Open hours do not matter: the after-hours mode `normal` replies as usual. */
const OPEN: InboxAiSettingsInput = { hours: { afterHoursMode: 'normal' } };
const closed = (mode: 'silent' | 'auto_reply'): InboxAiSettingsInput => ({
  hours: {
    weekly: sameHoursOn([], '09:00', '17:00'),
    usFederalHolidays: false,
    afterHoursMode: mode,
  },
});

interface World {
  t: InboxTenant;
  channel: StageChannel;
}

async function setAi(t: InboxTenant, settings: InboxAiSettingsInput & { enabled?: boolean }) {
  const ai = { enabled: true, ...settings, business: { ...TEST_BUSINESS, ...settings.business } };
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set ai = excluded.ai`,
      [tx.tenantId, JSON.stringify(ai)],
    ),
  );
}

async function setMode(t: InboxTenant, channelId: string, mode: 'off' | 'draft' | 'auto') {
  await inChange(t.db, (tx) =>
    tx.query(
      'update tenant.inbox_channels set ai_mode = $3 where tenant_id = $1::uuid and id = $2::uuid',
      [tx.tenantId, channelId, mode],
    ),
  );
}

/** A bound tenant with `inbox.ai.reply`, the AI on and a test channel in `mode`. */
async function world(
  options: { mode?: 'off' | 'draft' | 'auto'; settings?: InboxAiSettingsInput } = {},
): Promise<World> {
  const t = await inboxTenant('inreply');
  tenants.push(t.tenantId);
  await grantFeatures(t.tenantId, ['inbox.core', 'inbox.ai.reply']);
  await setAi(t, options.settings ?? OPEN);
  const channel = await addChannel(t, 'test');
  await setMode(t, channel.id, options.mode ?? 'auto');
  return { t, channel };
}

/** A customer message, staged and stored by the ingest; its conversation. */
async function inbound(
  w: { t: InboxTenant; channel: StageChannel },
  message: NormalizedInbound,
): Promise<{ conversationId: string; messageId: string }> {
  const { messageId } = await stageInbound(w.t.db, w.channel, message);
  await ingestStaged(jobContext(w.t, messageId));
  const row = await messageRow(w.t, messageId);
  return { conversationId: row?.conversation_id as string, messageId };
}

/** The job context of `inbox.reply` for the stored event of a message of `conversationId`. */
function replyContext(
  t: InboxTenant,
  conversationId: string,
  options: { db?: TenantDb; lastAttempt?: boolean; topic?: string } = {},
): JobContext {
  const eventId = newId();
  const db = options.db ?? t.db;
  return {
    job: INBOX_REPLY_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: options.lastAttempt ?? false,
    signal: new AbortController().signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
    event: {
      id: eventId,
      topic: options.topic ?? INBOX_MESSAGE_STORED,
      payload: (options.topic
        ? { conversationId }
        : { conversationId, messageId: newId(), direction: 'in', author: 'customer' }) as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_REPLY_JOB}:${eventId}`,
    commit: (change) => commitChange(db, change),
  };
}

const run = (t: InboxTenant, conversationId: string, options = {}) =>
  runReply(replyContext(t, conversationId, options));

async function threadOf(t: InboxTenant, conversationId: string) {
  const [row] = await rows<{
    handled: number;
    seq: number;
    lease: string | null;
    paused_until: string | null;
    reason: string | null;
    by: string | null;
  }>(
    t,
    `select handled_through_seq as handled, message_seq as seq, reply_lease_until::text as lease,
            ai_paused_until::text as paused_until, ai_paused_reason as reason, ai_paused_by as by
       from tenant.inbox_threads where tenant_id = $1::uuid and conversation_id = $2::uuid`,
    [conversationId],
  );
  return row;
}

async function turnsOf(t: InboxTenant, conversationId?: string) {
  return rows<{
    outcome: string;
    seq: number;
    codes: string[];
    message_id: string | null;
    tokens: number;
    model: string | null;
    prompt_version: string | null;
    conversation_id: string;
  }>(
    t,
    `select outcome, seq, guard_codes as codes, message_id, tokens, model, prompt_version,
            conversation_id
       from tenant.inbox_ai_turns
      where tenant_id = $1::uuid and ($2::uuid is null or conversation_id = $2::uuid)
      order by created_at, id`,
    [conversationId ?? null],
  );
}

async function outOf(t: InboxTenant, conversationId: string) {
  return rows<{ message_id: string; state: string; payload: { turnId?: string } | null }>(
    t,
    `select message_id, state, payload from tenant.inbox_messages
      where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'
      order by created_at, message_id`,
    [conversationId],
  );
}

/** The message records of the tenant's outbound messages, with author and text. */
async function outRecords(t: InboxTenant) {
  const all = await recordsOf(t, 'inbox_message');
  return all
    .filter((r) => fieldValue(t, 'inbox_message', r, 'direction') === 'out')
    .map((r) => ({
      id: r.id,
      conversationId: fieldValue(t, 'inbox_message', r, 'conversation'),
      author: fieldValue(t, 'inbox_message', r, 'author'),
      body: fieldValue(t, 'inbox_message', r, 'body'),
    }));
}

const eventCount = async (t: InboxTenant, topic: string, key: string, value: string) =>
  (
    await rows<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.outbox
        where tenant_id = $1::uuid and topic = $2 and payload->>$3 = $4`,
      [topic, key, value],
    )
  )[0]?.n ?? 0;

/** Nothing of a turn was written: no turn row, no outbound row, nothing answered, no lease. */
async function expectNothingWritten(t: InboxTenant, conversationId: string) {
  expect(await turnsOf(t, conversationId)).toEqual([]);
  expect(await outOf(t, conversationId)).toEqual([]);
  const thread = await threadOf(t, conversationId);
  expect(thread?.handled).toBe(0);
  expect(thread?.lease).toBeNull();
}

const pauseNow = (t: InboxTenant, conversationId: string, until: string) =>
  inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_threads set ai_paused_until = $3::timestamptz,
              ai_paused_reason = 'member'
        where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [tx.tenantId, conversationId, until],
    ),
  );

/**
 * A counting wrapper around the job's tenant database: the open read transactions of this db
 * object, and the write transactions of this tenant (a pre-commit check marks each with an async
 * resource of its own scope, which tells once it ended). Only this test's tenant and this file's
 * module state are looked at, no view of the server that other test files share.
 */
function countedDb(tenantId: string) {
  const db = getTenantDb(tenantId);
  const read = db.read.bind(db);
  let reads = 0;
  (db as { read: TenantDb['read'] }).read = async (fn) => {
    reads += 1;
    try {
      return await read(fn);
    } finally {
      reads -= 1;
    }
  };
  const writes: AsyncResource[] = [];
  const off = registerPreCommitCheck(async (_change, tx) => {
    if (tx.tenantId === tenantId) writes.push(new AsyncResource('inbox-reply-test-write'));
  });
  const stillOpen = (r: AsyncResource) =>
    r.runInAsyncScope(() => {
      try {
        currentTenantStorage();
        return true;
      } catch {
        return false;
      }
    });
  return {
    db,
    open: () => ({ reads, writes: writes.filter(stillOpen).length, seen: writes.length }),
    off,
  };
}

describe('inbox.reply: the job', () => {
  it('is on the interactive queue with the feature inbox.ai.reply, on inbox.message.stored and job.inbox.reply', () => {
    const job = replyJob();
    expect(jobByName(INBOX_REPLY_JOB)).toBe(job);
    expect(job).toMatchObject({ queue: 'interactive', feature: 'inbox.ai.reply' });
    expect(subscribersOf(INBOX_MESSAGE_STORED)).toContain(job);
    expect(subscribersOf(`job.${INBOX_REPLY_JOB}`)).toContain(job);
    expect(replyJob()).toBe(job);
    expect(REPLY_MODEL_BUDGET_MS).toBe(15_000);
    expect(REPLY_LEASE_SECONDS).toBe(60);
  });
});

describe('inbox.reply: auto and draft', () => {
  it('auto: one model call, the reply queued as the AI, the turn recorded, presence shown', async () => {
    const w = await world();
    const model = scripted([textStep(REPLY)]);
    const { conversationId } = await inbound(w, testMessage({ text: 'My roof is leaking.' }));
    expect(await run(w.t, conversationId)).toBeUndefined();

    expect(model.doGenerateCalls).toHaveLength(1);
    const thread = await threadOf(w.t, conversationId);
    expect(thread).toMatchObject({ handled: 1, seq: 1, lease: null, paused_until: null });
    const out = await outOf(w.t, conversationId);
    expect(out.map((r) => r.state)).toEqual(['queued']);
    const [turn] = await turnsOf(w.t, conversationId);
    expect(turn).toMatchObject({
      outcome: 'replied',
      seq: 1,
      message_id: out[0]?.message_id,
      tokens: 15,
      model: 'mock-model-id',
    });
    expect(turn?.prompt_version).toMatch(/^reply-v1\./);
    const records = await outRecords(w.t);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ conversationId, author: 'ai' });
    expect(String(records[0]?.body)).toContain(REPLY);
    expect(await eventCount(w.t, 'job.inbox.send', 'messageId', out[0]?.message_id as string)).toBe(
      1,
    );
    // The read receipt and the typing indicator on the test channel.
    expect(transport.signals.map((s) => s.type)).toEqual(['read', 'typing_on']);
    // The bound `ai_state` shows the AI on.
    const [conversation] = await recordsOf(w.t, 'inbox_conversation');
    expect(fieldValue(w.t, 'inbox_conversation', conversation, 'ai_state')).toBe('on');
  });

  it('draft: the reply is a draft of the turn, no send; a newer draft replaces an older pending one', async () => {
    const w = await world({ mode: 'draft' });
    scripted([textStep(REPLY)]);
    const from = 'visitor-draft';
    const { conversationId } = await inbound(w, testMessage({ from, text: 'Leak in the attic.' }));
    await run(w.t, conversationId);
    const [first] = await outOf(w.t, conversationId);
    const [turn] = await turnsOf(w.t, conversationId);
    expect(first?.state).toBe('draft');
    expect(turn?.outcome).toBe('drafted');
    expect(first?.payload).toEqual({ turnId: expect.any(String) });
    expect(await eventCount(w.t, 'job.inbox.send', 'messageId', first?.message_id as string)).toBe(
      0,
    );

    await inbound(w, testMessage({ from, text: 'Also the gutter.' }));
    await run(w.t, conversationId);
    const out = await outOf(w.t, conversationId);
    expect(out.map((r) => r.state)).toEqual(['skipped', 'draft']);
    expect(out[0]?.payload).toBeNull();
    // The older draft's record is removed; the newer one's stays.
    const ids = (await outRecords(w.t)).map((r) => r.id);
    expect(ids).toEqual([out[1]?.message_id]);
    expect((await threadOf(w.t, conversationId))?.handled).toBe(2);
  });
});

describe('inbox.reply: the gates', () => {
  const gates: [string, (w: World, conversationId: string) => Promise<unknown>][] = [
    ['the AI settings off', (w) => setAi(w.t, { ...OPEN, enabled: false })],
    ['the channel ai_mode off', (w) => setMode(w.t, w.channel.id, 'off')],
    [
      'the channel not active',
      (w) =>
        inChange(w.t.db, (tx) =>
          tx.query(
            `update tenant.inbox_channels set status = 'paused'
              where tenant_id = $1::uuid and id = $2::uuid`,
            [tx.tenantId, w.channel.id],
          ),
        ),
    ],
    [
      'the conversation closed',
      (w, c) =>
        inChange(w.t.db, (tx) =>
          tx.query(
            `update tenant.inbox_threads set state = 'closed'
              where tenant_id = $1::uuid and conversation_id = $2::uuid`,
            [tx.tenantId, c],
          ),
        ),
    ],
    ['the conversation paused', (w, c) => pauseNow(w.t, c, 'infinity')],
    [
      'the identity opted out',
      (w, c) =>
        inChange(w.t.db, (tx) =>
          tx.query(
            `update tenant.inbox_identities i set opted_out_at = now()
               from tenant.inbox_threads t
              where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid
                and i.tenant_id = t.tenant_id and i.id = t.identity_id`,
            [tx.tenantId, c],
          ),
        ),
    ],
    [
      'nothing unanswered',
      (w, c) =>
        inChange(w.t.db, (tx) =>
          tx.query(
            `update tenant.inbox_threads set handled_through_seq = message_seq
              where tenant_id = $1::uuid and conversation_id = $2::uuid`,
            [tx.tenantId, c],
          ),
        ),
    ],
  ];

  for (const [name, close] of gates) {
    it(`${name}: no model call, nothing written`, async () => {
      const w = await world();
      const model = scripted([textStep(REPLY)]);
      const { conversationId } = await inbound(w, testMessage({ text: 'Hello?' }));
      await close(w, conversationId);
      const before = await threadOf(w.t, conversationId);
      expect(await run(w.t, conversationId)).toBeUndefined();
      expect(model.doGenerateCalls).toHaveLength(0);
      expect(await turnsOf(w.t, conversationId)).toEqual([]);
      expect(await outOf(w.t, conversationId)).toEqual([]);
      expect(await threadOf(w.t, conversationId)).toEqual(before);
    });
  }

  it('a pause in the past counts as none: the turn runs', async () => {
    const w = await world();
    const model = scripted([textStep(REPLY)]);
    const { conversationId } = await inbound(w, testMessage({ text: 'Hello?' }));
    await pauseNow(w.t, conversationId, new Date(Date.now() - 60_000).toISOString());
    await run(w.t, conversationId);
    expect(model.doGenerateCalls).toHaveLength(1);
    expect((await turnsOf(w.t, conversationId)).map((r) => r.outcome)).toEqual(['replied']);
  });

  it('an event naming no conversation of this tenant, or an outbound one, writes nothing', async () => {
    const w = await world();
    const model = scripted([textStep(REPLY)]);
    const { conversationId } = await inbound(w, testMessage({ text: 'Hello?' }));
    expect(await run(w.t, newId())).toBeUndefined();
    const ctx = replyContext(w.t, conversationId);
    (ctx.event as { payload: Json }).payload = { conversationId, direction: 'out' };
    expect(await runReply(ctx)).toBeUndefined();
    expect(model.doGenerateCalls).toHaveLength(0);
    await expectNothingWritten(w.t, conversationId);
  });

  it('at conversation.maxBotReplies the AI hands over once, without a model call', async () => {
    const w = await world({ settings: { ...OPEN, conversation: { maxBotReplies: 5 } } });
    const model = scripted([textStep(REPLY)]);
    const from = 'visitor-limit';
    const { conversationId } = await inbound(w, testMessage({ from, text: 'One' }));
    // Five earlier AI messages of the conversation (one failed and one skipped do not count).
    await inChange(w.t.db, async (tx) => {
      const states = ['sent', 'sent', 'delivered', 'read', 'queued', 'failed', 'skipped'];
      for (const [i, state] of states.entries()) {
        const id = newId();
        await tx.query(
          `insert into tenant.inbox_messages
             (tenant_id, message_id, type_id, conversation_id, channel_id, direction, state,
              command_id)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'out', $6, $7::uuid)`,
          [
            tx.tenantId,
            id,
            w.t.bindings.inbox_message.typeId,
            conversationId,
            w.channel.id,
            state,
            newId(),
          ],
        );
        await tx.query(
          `insert into tenant.inbox_ai_turns
             (tenant_id, id, conversation_id, seq, task, outcome, message_id)
           values ($1::uuid, $2::uuid, $3::uuid, 0, 'inbox.reply', 'replied', $4::uuid)`,
          [tx.tenantId, newId(), conversationId, id],
        );
        expect(i).toBeLessThan(states.length);
      }
    });
    await run(w.t, conversationId);
    expect(model.doGenerateCalls).toHaveLength(0);
    const thread = await threadOf(w.t, conversationId);
    expect(thread).toMatchObject({ handled: 1, paused_until: 'infinity', reason: 'ai', by: null });
    const turns = await turnsOf(w.t, conversationId);
    expect(turns.at(-1)).toMatchObject({ outcome: 'handoff', seq: 1, message_id: null });
    expect(await eventCount(w.t, 'inbox.ai.handed_over', 'conversationId', conversationId)).toBe(1);
    const [conversation] = await recordsOf(w.t, 'inbox_conversation');
    expect(fieldValue(w.t, 'inbox_conversation', conversation, 'ai_state')).toBe('paused');

    // Once: the next message finds the conversation paused.
    await inbound(w, testMessage({ from, text: 'Two' }));
    await run(w.t, conversationId);
    expect(await turnsOf(w.t, conversationId)).toHaveLength(turns.length);
    expect(model.doGenerateCalls).toHaveLength(0);
  });
});

describe('inbox.reply: no room for another record', () => {
  it('hands over once and at once, without a model call', async () => {
    const w = await world({ settings: OPEN });
    const model = scripted([textStep(REPLY)]);
    const { conversationId } = await inbound(w, testMessage({ text: 'Hello?' }));
    setRecordRoomLimits({
      get: async () => ({ limits: { 'records.count': 0, 'limits.enforce_quotas': 1 } }) as never,
    });
    try {
      await run(w.t, conversationId);
    } finally {
      setRecordRoomLimits(null);
    }
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(await outOf(w.t, conversationId)).toEqual([]);
    expect(await threadOf(w.t, conversationId)).toMatchObject({
      paused_until: 'infinity',
      reason: 'ai',
    });
    expect(await eventCount(w.t, 'inbox.ai.handed_over', 'conversationId', conversationId)).toBe(1);
  });

  it('leaves a conversation alone that it would not have answered', async () => {
    const w = await world({ settings: closed('silent') });
    const model = scripted([textStep(REPLY)]);
    const { conversationId } = await inbound(w, testMessage({ text: 'Are you open?' }));
    setRecordRoomLimits({
      get: async () => ({ limits: { 'records.count': 0, 'limits.enforce_quotas': 1 } }) as never,
    });
    try {
      await run(w.t, conversationId);
    } finally {
      setRecordRoomLimits(null);
    }
    // Asked for an emergency only, as with room.
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(await outOf(w.t, conversationId)).toEqual([]);
    expect(await threadOf(w.t, conversationId)).toMatchObject({ handled: 0, paused_until: null });
  });

  it('hands over an emergency after hours, without a word it could not keep a record of', async () => {
    const w = await world({ settings: closed('silent') });
    scripted([
      toolStep('handoff_to_human', { reason: 'Water everywhere.', urgency: 'high' }),
      textStep('Somebody will call you at once.'),
    ]);
    const { conversationId } = await inbound(w, testMessage({ text: 'The pipe has burst!' }));
    setRecordRoomLimits({
      get: async () => ({ limits: { 'records.count': 0, 'limits.enforce_quotas': 1 } }) as never,
    });
    try {
      await run(w.t, conversationId);
    } finally {
      setRecordRoomLimits(null);
    }
    expect(await outOf(w.t, conversationId)).toEqual([]);
    expect(await turnsOf(w.t, conversationId)).toMatchObject([
      { outcome: 'handoff', message_id: null },
    ]);
    expect(await threadOf(w.t, conversationId)).toMatchObject({ paused_until: 'infinity' });
  });

  it('past the AI limit after hours: staff are told, and no notice is tried', async () => {
    const w = await world({ settings: closed('silent') });
    await grantFeatures(w.t.tenantId, ['notifications.inbox']);
    const member = await findOrCreateUser(`${unique('m')}@inbox-reply.test`);
    await addOrganizationMember(w.t.tenantId, member);
    const byNobody = { userId: null, staffId: null, requestId: 'reply-test' };
    await setUserRoles(w.t.db, byNobody, member, [ADMIN_ROLE]);
    limit = 0;
    scripted([textStep(REPLY)]);
    const { conversationId } = await inbound(w, testMessage({ text: 'Are you open?' }));
    setRecordRoomLimits({
      get: async () => ({ limits: { 'records.count': 0, 'limits.enforce_quotas': 1 } }) as never,
    });
    try {
      await run(w.t, conversationId);
    } finally {
      setRecordRoomLimits(null);
    }
    expect(await outOf(w.t, conversationId)).toEqual([]);
    expect(await turnsOf(w.t, conversationId)).toMatchObject([
      { outcome: 'silent', message_id: null },
    ]);
    expect((await threadOf(w.t, conversationId))?.handled).toBe(0);
    expect(await w.t.db.read((tx) => staffTold(tx, conversationId, 'limit'))).toBe(true);
  });
});

describe('inbox.reply: after hours and no reply', () => {
  it('after hours, silent: nothing sent, one model call, the messages stay unanswered', async () => {
    const w = await world({ settings: closed('silent') });
    const model = scripted([textStep(REPLY)]);
    const { conversationId } = await inbound(w, testMessage({ text: 'Are you open?' }));
    await run(w.t, conversationId);
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(await outOf(w.t, conversationId)).toEqual([]);
    expect((await turnsOf(w.t, conversationId)).map((r) => r.outcome)).toEqual(['silent']);
    expect(await threadOf(w.t, conversationId)).toMatchObject({ handled: 0, lease: null });
    // The same unanswered message does not get a second silent turn.
    await run(w.t, conversationId);
    expect(await turnsOf(w.t, conversationId)).toHaveLength(1);
  });

  it('after hours, auto reply: the after-hours message as written, once per closed period, one model call each', async () => {
    const w = await world({ settings: closed('auto_reply') });
    const model = scripted([textStep(REPLY)]);
    const from = 'visitor-night';
    const { conversationId } = await inbound(w, testMessage({ from, text: 'Are you open?' }));
    await run(w.t, conversationId);
    expect(model.doGenerateCalls).toHaveLength(1);
    const [turn] = await turnsOf(w.t, conversationId);
    expect(turn).toMatchObject({ outcome: 'after_hours', seq: 1 });
    const [record] = await outRecords(w.t);
    expect(record).toMatchObject({ author: 'ai' });
    expect(String(record?.body)).toContain('The office is closed right now');
    expect(String(record?.body)).toContain(TEST_BUSINESS.name);
    expect((await threadOf(w.t, conversationId))?.handled).toBe(1);

    // A second message in the same closed period: silent.
    await inbound(w, testMessage({ from, text: 'Hello again' }));
    await run(w.t, conversationId);
    expect(model.doGenerateCalls).toHaveLength(2);
    expect((await turnsOf(w.t, conversationId)).map((r) => r.outcome)).toEqual([
      'after_hours',
      'silent',
    ]);
    expect(await outOf(w.t, conversationId)).toHaveLength(1);
  });

  it('the model answers no_reply: nothing sent, the message answered', async () => {
    const w = await world();
    const model = scripted([textStep('<no_reply/>')]);
    const { conversationId } = await inbound(w, testMessage({ text: 'ok thanks' }));
    await run(w.t, conversationId);
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(await outOf(w.t, conversationId)).toEqual([]);
    expect((await turnsOf(w.t, conversationId)).map((r) => r.outcome)).toEqual(['silent']);
    expect((await threadOf(w.t, conversationId))?.handled).toBe(1);
  });

  it('the model asks for the after-hours message: it is sent as written', async () => {
    const w = await world();
    scripted([textStep('<after_hours_message/>')]);
    const { conversationId } = await inbound(w, testMessage({ text: 'Anyone there?' }));
    await run(w.t, conversationId);
    expect((await turnsOf(w.t, conversationId)).map((r) => r.outcome)).toEqual(['after_hours']);
    expect(String((await outRecords(w.t))[0]?.body)).toContain('The office is closed right now');
  });

  it('past the daily AI limit: the turn records limit, only the fixed notice is sent', async () => {
    const w = await world();
    limit = 0;
    const model = scripted([textStep(REPLY)]);
    const { conversationId } = await inbound(w, testMessage({ text: 'Hello?' }));
    await run(w.t, conversationId);
    expect(model.doGenerateCalls).toHaveLength(0);
    expect((await turnsOf(w.t, conversationId)).map((r) => r.outcome)).toEqual(['limit']);
    expect(await outOf(w.t, conversationId)).toMatchObject([{ state: 'queued' }]);
    const [notice] = await outRecords(w.t);
    expect(notice?.author).toBe('system');
    expect(notice?.body).toContain('If anyone is in danger right now');
  });
});

describe('inbox.reply: one answer', () => {
  it('three messages within the wait are answered by one call', async () => {
    const w = await world();
    const model = scripted([textStep(REPLY)]);
    const from = 'visitor-three';
    replyHooks.now = () => new Date();
    let conversationId = '';
    const results: unknown[] = [];
    for (const text of ['Hi', 'My roof leaks', 'Near the chimney']) {
      ({ conversationId } = await inbound(w, testMessage({ from, text })));
      results.push(await run(w.t, conversationId));
    }
    // Each run waits for more messages.
    for (const r of results) {
      expect(r).toMatchObject({ again: { afterSeconds: expect.any(Number) } });
      const after = (r as { again: { afterSeconds: number } }).again.afterSeconds;
      expect(after).toBeGreaterThan(0);
      expect(after).toBeLessThanOrEqual(5);
    }
    expect(model.doGenerateCalls).toHaveLength(0);
    // The wait is over: the three runs again; one call answers all three.
    replyHooks.now = () => new Date(Date.now() + 6_000);
    for (let n = 0; n < 3; n += 1) expect(await run(w.t, conversationId)).toBeUndefined();
    expect(model.doGenerateCalls).toHaveLength(1);
    const prompt = promptText(model.doGenerateCalls[0]);
    for (const text of ['Hi', 'My roof leaks', 'Near the chimney']) expect(prompt).toContain(text);
    expect((await turnsOf(w.t, conversationId)).map((r) => [r.outcome, r.seq])).toEqual([
      ['replied', 3],
    ]);
    expect(await outOf(w.t, conversationId)).toHaveLength(1);
  });

  it('the wait ends at conversation.maxWaitSeconds after the first unanswered message', async () => {
    const w = await world({
      settings: { ...OPEN, conversation: { replyWaitSeconds: 60, maxWaitSeconds: 5 } },
    });
    scripted([textStep(REPLY)]);
    const { conversationId } = await inbound(w, testMessage({ text: 'Hi' }));
    replyHooks.now = () => new Date(Date.now() + 2_000);
    const waited = await run(w.t, conversationId);
    expect((waited as { again: { afterSeconds: number } }).again.afterSeconds).toBeLessThanOrEqual(
      5,
    );
    replyHooks.now = () => new Date(Date.now() + 6_000);
    expect(await run(w.t, conversationId)).toBeUndefined();
    expect(await outOf(w.t, conversationId)).toHaveLength(1);
  });

  it('two runs at once give one call', async () => {
    const w = await world();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const model = scripted([
      async () => {
        await held;
        return textStep(REPLY);
      },
    ]);
    const { conversationId } = await inbound(w, testMessage({ text: 'Hello?' }));
    const first = run(w.t, conversationId);
    // The second run finds the first one's lease and waits until its end.
    await expect.poll(() => model.doGenerateCalls.length).toBe(1);
    const second = await run(w.t, conversationId);
    expect(second).toMatchObject({ again: { afterSeconds: expect.any(Number) } });
    expect((second as { again: { afterSeconds: number } }).again.afterSeconds).toBeLessThanOrEqual(
      REPLY_LEASE_SECONDS,
    );
    release();
    await first;
    // Run again once the lease is gone: the message is answered, so nothing more.
    expect(await run(w.t, conversationId)).toBeUndefined();
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(await turnsOf(w.t, conversationId)).toHaveLength(1);
    expect(await outOf(w.t, conversationId)).toHaveLength(1);

    // Started together from the start: still one call.
    const v = await world();
    const model2 = scripted([textStep(REPLY)]);
    const c2 = (await inbound(v, testMessage({ text: 'Hello?' }))).conversationId;
    await Promise.all([run(v.t, c2), run(v.t, c2), run(v.t, c2)]);
    expect(model2.doGenerateCalls).toHaveLength(1);
    expect(await outOf(v.t, c2)).toHaveLength(1);
  });

  it('a pause set while the model runs leaves nothing of the turn written', async () => {
    const w = await world();
    let conversationId = '';
    scripted([
      async () => {
        await pauseNow(w.t, conversationId, 'infinity');
        return textStep(REPLY);
      },
    ]);
    ({ conversationId } = await inbound(w, testMessage({ text: 'Hello?' })));
    expect(await run(w.t, conversationId)).toBeUndefined();
    await expectNothingWritten(w.t, conversationId);
    expect(transport.deliveries).toEqual([]);
  });

  it('a second turn committed while the model runs leaves nothing of this one written', async () => {
    const w = await world();
    let conversationId = '';
    scripted([
      async () => {
        await inChange(w.t.db, (tx) =>
          tx.query(
            `update tenant.inbox_threads set handled_through_seq = message_seq
              where tenant_id = $1::uuid and conversation_id = $2::uuid`,
            [tx.tenantId, conversationId],
          ),
        );
        return textStep(REPLY);
      },
    ]);
    ({ conversationId } = await inbound(w, testMessage({ text: 'Hello?' })));
    await run(w.t, conversationId);
    expect(await turnsOf(w.t, conversationId)).toEqual([]);
    expect(await outOf(w.t, conversationId)).toEqual([]);
    expect((await threadOf(w.t, conversationId))?.lease).toBeNull();
  });

  it('a model call past its budget is aborted: the lease is given back, nothing else written, the run fails', async () => {
    const w = await world();
    replyHooks.modelBudgetMs = 100;
    let reason: unknown;
    scripted([
      (call) =>
        new Promise<GenerateResult>((_, reject) => {
          const stop = () => {
            reason = call.abortSignal?.reason;
            reject(call.abortSignal?.reason);
          };
          // The budget runs from before the settings are read, so on a slow machine it can be over
          // already: a real call refuses such a signal at once, and no event comes any more.
          if (call.abortSignal?.aborted) stop();
          else call.abortSignal?.addEventListener('abort', stop);
        }),
    ]);
    const { conversationId } = await inbound(w, testMessage({ text: 'Hello?' }));
    await expect(run(w.t, conversationId)).rejects.toBeDefined();
    expect((reason as Error | undefined)?.name).toBe('TimeoutError');
    await expectNothingWritten(w.t, conversationId);
    expect((await threadOf(w.t, conversationId))?.paused_until).toBeNull();

    // The last attempt records the turn failed and hands over.
    await expect(run(w.t, conversationId, { lastAttempt: true })).rejects.toBeDefined();
    expect((await turnsOf(w.t, conversationId)).map((r) => r.outcome)).toEqual(['failed']);
    expect(await threadOf(w.t, conversationId)).toMatchObject({
      handled: 0,
      lease: null,
      paused_until: 'infinity',
      reason: 'ai',
    });
  });

  it('no transaction of the run is open while the model runs', async () => {
    const w = await world();
    const counted = countedDb(w.t.tenantId);
    const seen: { reads: number; writes: number; seen: number; inTx: boolean }[] = [];
    try {
      scripted([
        async () => {
          let inTx = true;
          try {
            currentTenantStorage();
          } catch {
            inTx = false;
          }
          seen.push({ ...counted.open(), inTx });
          return textStep(REPLY);
        },
      ]);
      const { conversationId } = await inbound(w, testMessage({ text: 'Hello?' }));
      await runReply(replyContext(w.t, conversationId, { db: counted.db }));
      expect(await outOf(w.t, conversationId)).toHaveLength(1);
    } finally {
      counted.off();
    }
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ reads: 0, writes: 0, inTx: false });
    // The claim (and the ingest's writes) were counted: the wrapper does see this tenant's writes.
    expect(seen[0]?.seen).toBeGreaterThan(0);
  });
});

describe('inbox.reply: the actions apply to the turn conversation only', () => {
  async function twoConversations() {
    const w = await world();
    const other = (await inbound(w, testMessage({ from: 'visitor-other', text: 'Hi' })))
      .conversationId;
    const { conversationId } = await inbound(w, testMessage({ from: 'visitor-own', text: 'Hi' }));
    return { w, conversationId, other };
  }

  const cases: [string, unknown, string, boolean][] = [
    ['handoff_to_human', { reason: 'Asked for the owner.', urgency: 'normal' }, 'handoff', true],
    ['mark_not_a_fit', { reason: 'Sells software.', category: 'solicitation' }, 'not_a_fit', true],
    ['end_conversation', { reason: 'All set.', disposition: 'completed' }, 'ended', false],
    ['end_conversation', { reason: 'Abuse.', disposition: 'stop_replying' }, 'ended', true],
  ];
  for (const [tool, input, outcome, paused] of cases) {
    it(`${tool} ${JSON.stringify(input)}: ${outcome}, ${paused ? 'handed over' : 'not paused'}; another conversation named by the model is untouched`, async () => {
      const { w, conversationId, other } = await twoConversations();
      // The model names the other conversation: no tool takes an id, so it changes nothing there.
      scripted([
        toolStep(tool, { ...(input as object), conversationId: other }),
        textStep('Thanks, all noted.'),
      ]);
      await run(w.t, conversationId);
      const [turn] = await turnsOf(w.t, conversationId);
      expect(turn?.outcome).toBe(outcome);
      expect(turn?.message_id).not.toBeNull();
      const thread = await threadOf(w.t, conversationId);
      expect(thread?.paused_until).toBe(paused ? 'infinity' : null);
      if (paused) expect(thread?.reason).toBe('ai');
      expect(await threadOf(w.t, other)).toMatchObject({
        handled: 0,
        paused_until: null,
        reason: null,
      });
      expect(await turnsOf(w.t, other)).toEqual([]);
      expect(await outOf(w.t, other)).toEqual([]);
    });
  }

  it('a failed guard hands over with its codes and, in auto mode, the catalog notice by the system', async () => {
    const w = await world();
    scripted([textStep('A new roof costs $9,450 all in.')]);
    const { conversationId } = await inbound(w, testMessage({ text: 'How much is a roof?' }));
    await run(w.t, conversationId);
    const [turn] = await turnsOf(w.t, conversationId);
    expect(turn).toMatchObject({ outcome: 'handoff', codes: ['price_not_allowed'] });
    const [record] = await outRecords(w.t);
    expect(record).toMatchObject({ author: 'system' });
    expect(String(record?.body)).toContain('a member of our team is taking over');
    expect(String(record?.body)).not.toContain('9,450');
    expect((await threadOf(w.t, conversationId))?.paused_until).toBe('infinity');
  });

  it('a failed guard in draft mode hands over without a notice', async () => {
    const w = await world({ mode: 'draft' });
    scripted([textStep('A new roof costs $9,450 all in.')]);
    const { conversationId } = await inbound(w, testMessage({ text: 'How much is a roof?' }));
    await run(w.t, conversationId);
    expect((await turnsOf(w.t, conversationId))[0]).toMatchObject({
      outcome: 'handoff',
      message_id: null,
    });
    expect(await outOf(w.t, conversationId)).toEqual([]);
    expect((await threadOf(w.t, conversationId))?.paused_until).toBe('infinity');
  });
});

describe('inbox.reply: crash points', () => {
  /** Moves the rows' `updated_at` back past the sweeper's 5 minutes. */
  const age = (t: InboxTenant, ids: string[]) =>
    inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_messages set updated_at = now() - interval '400 seconds'
          where tenant_id = $1::uuid and message_id = any($2::uuid[])`,
        [tx.tenantId, ids],
      ),
    );
  const sweep = (t: InboxTenant) =>
    sweepInbox({
      ...replyContext(t, newId()),
      job: 'inbox.sweep',
      event: undefined,
    } as JobContext);

  it('after the claim: the lease runs out, then the next run answers once', async () => {
    const w = await world();
    const model = scripted([textStep(REPLY)]);
    const { conversationId } = await inbound(w, testMessage({ text: 'Hello?' }));
    // A run that died right after its claim.
    expect((await claimTurn(replyContext(w.t, conversationId), conversationId)).kind).toBe(
      'claimed',
    );
    const waited = await run(w.t, conversationId);
    expect(waited).toMatchObject({ again: { afterSeconds: expect.any(Number) } });
    expect(model.doGenerateCalls).toHaveLength(0);
    await inChange(w.t.db, (tx) =>
      tx.query(
        `update tenant.inbox_threads set reply_lease_until = now() - interval '1 second'
          where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [tx.tenantId, conversationId],
      ),
    );
    await run(w.t, conversationId);
    await run(w.t, conversationId);
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(await outOf(w.t, conversationId)).toHaveLength(1);
  });

  for (const mode of ['auto', 'draft'] as const) {
    it(`${mode}: cut after queueOutbound's step 1, never answered twice; the sweeper's repair answers once`, async () => {
      const w = await world({ mode });
      const model = scripted([textStep(REPLY)]);
      const { conversationId } = await inbound(w, testMessage({ text: 'Hello?' }));
      outboundHooks.afterStep = (step) => {
        if (step === 1) throw new Error('crash after step 1');
      };
      await expect(run(w.t, conversationId)).rejects.toThrow('crash after step 1');
      outboundHooks.afterStep = null;
      const [row] = await outOf(w.t, conversationId);
      expect(row?.state).toBe(mode === 'auto' ? 'queued' : 'draft');
      expect(await outRecords(w.t)).toEqual([]);
      expect((await turnsOf(w.t, conversationId))[0]).toMatchObject({
        message_id: row?.message_id,
      });
      expect((await threadOf(w.t, conversationId))?.handled).toBe(1);

      // The queue's retry finds the message answered: no second call, nothing more.
      await run(w.t, conversationId);
      expect(model.doGenerateCalls).toHaveLength(1);
      expect(await outOf(w.t, conversationId)).toHaveLength(1);

      // The sweeper: the row goes, the turn is failed, the thread unanswered, the job queued.
      await age(w.t, [row?.message_id as string]);
      await sweep(w.t);
      expect(await outOf(w.t, conversationId)).toEqual([]);
      expect((await turnsOf(w.t, conversationId)).map((r) => r.outcome)).toEqual(['failed']);
      expect((await threadOf(w.t, conversationId))?.handled).toBe(0);
      expect(await eventCount(w.t, 'job.inbox.reply', 'conversationId', conversationId)).toBe(1);
      // A second sweep repairs nothing twice.
      await sweep(w.t);
      expect(await eventCount(w.t, 'job.inbox.reply', 'conversationId', conversationId)).toBe(1);

      // The queued reply job answers once.
      await run(w.t, conversationId, { topic: `job.${INBOX_REPLY_JOB}` });
      await run(w.t, conversationId, { topic: `job.${INBOX_REPLY_JOB}` });
      expect(model.doGenerateCalls).toHaveLength(2);
      const out = await outOf(w.t, conversationId);
      expect(out.map((r) => r.state)).toEqual([mode === 'auto' ? 'queued' : 'draft']);
      expect((await outRecords(w.t)).map((r) => r.id)).toEqual([out[0]?.message_id]);
      expect((await turnsOf(w.t, conversationId)).map((r) => r.outcome)).toEqual([
        'failed',
        mode === 'auto' ? 'replied' : 'drafted',
      ]);
    });
  }

  it("cut after queueOutbound's step 2: the record stands, the sweeper sends it, no second answer", async () => {
    const w = await world();
    const model = scripted([textStep(REPLY)]);
    const { conversationId } = await inbound(w, testMessage({ text: 'Hello?' }));
    outboundHooks.afterStep = (step) => {
      if (step === 2) throw new Error('crash after step 2');
    };
    await expect(run(w.t, conversationId)).rejects.toThrow('crash after step 2');
    outboundHooks.afterStep = null;
    const [row] = await outOf(w.t, conversationId);
    expect(await eventCount(w.t, 'job.inbox.send', 'messageId', row?.message_id as string)).toBe(0);
    await run(w.t, conversationId);
    expect(model.doGenerateCalls).toHaveLength(1);
    await age(w.t, [row?.message_id as string]);
    await sweep(w.t);
    expect(await eventCount(w.t, 'job.inbox.send', 'messageId', row?.message_id as string)).toBe(1);
    expect((await turnsOf(w.t, conversationId)).map((r) => r.outcome)).toEqual(['replied']);
    expect((await threadOf(w.t, conversationId))?.handled).toBe(1);
  });
  it('the sweeper finds a lost AI draft behind more than a batch of pending ones and does not loop on them', async () => {
    // Review of TINB3S06: drafts waiting for a member keep their records and never move; read
    // as one slice of the oldest, they hid a newer lost draft and made every sweep answer `again`.
    const w = await world({ mode: 'draft' });
    const { conversationId } = await inbound(w, testMessage({ text: 'Hello?' }));
    const { store } = await inboxRecords(w.t.tenantId);
    const b = w.t.bindings.inbox_message;
    const pending = Array.from({ length: SWEEP_BATCH + 1 }, () => newId());
    const lost = newId();
    const all = [...pending, lost];
    await inChange(w.t.db, async (tx) => {
      // Oldest first: the pending drafts, then the lost one (all older than the 5 minutes).
      await tx.query(
        `insert into tenant.inbox_messages
           (tenant_id, message_id, type_id, conversation_id, channel_id, direction, state,
            command_id, payload, updated_at)
         select $1::uuid, m.id, $3::uuid, $4::uuid, $5::uuid, 'out', 'draft', m.command_id,
                '{"turnId":"x"}'::jsonb, now() - make_interval(secs => 3600 - m.n)
           from unnest($2::uuid[], $6::uuid[]) with ordinality as m(id, command_id, n)`,
        [tx.tenantId, all, b.typeId, conversationId, w.channel.id, all.map(() => newId())],
      );
      await tx.query(
        `insert into tenant.inbox_ai_turns
           (tenant_id, id, conversation_id, seq, task, outcome, message_id)
         select $1::uuid, m.turn_id, $2::uuid, 1, 'inbox.reply', 'drafted', m.id
           from unnest($3::uuid[], $4::uuid[]) as m(id, turn_id)`,
        [tx.tenantId, conversationId, all, all.map(() => newId())],
      );
      await tx.query(
        `update tenant.inbox_threads set handled_through_seq = 1
          where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [tx.tenantId, conversationId],
      );
    });
    for (let i = 0; i < pending.length; i += 50) {
      await Promise.all(
        pending.slice(i, i + 50).map((id) =>
          store.create(b.typeId, {
            id,
            commandId: newId(),
            values: {
              [b.fields.conversation]: conversationId,
              [b.fields.direction]: 'out',
              [b.fields.author]: 'ai',
              [b.fields.sent_at]: new Date().toISOString(),
              [b.fields.kind]: 'text',
              [b.fields.body]: 'Pending draft',
            },
          }),
        ),
      );
    }

    expect(await sweep(w.t)).toBeUndefined();
    const out = await outOf(w.t, conversationId);
    expect(out.map((r) => r.message_id)).not.toContain(lost);
    expect(out).toHaveLength(pending.length);
    expect((await turnsOf(w.t, conversationId)).filter((r) => r.outcome === 'failed')).toEqual([
      expect.objectContaining({ message_id: lost }),
    ]);
    expect((await threadOf(w.t, conversationId))?.handled).toBe(0);
    expect(await eventCount(w.t, 'job.inbox.reply', 'conversationId', conversationId)).toBe(1);
    // Nothing left to do: the pending drafts do not make the sweep run again.
    expect(await sweep(w.t)).toBeUndefined();
    expect(await outOf(w.t, conversationId)).toHaveLength(pending.length);
  }, 60_000);
});

describe('inbox.reply: the context', () => {
  it('holds no draft and no failed message, only messages sent or queued and the customer ones', async () => {
    const w = await world();
    const from = 'visitor-context';
    const { conversationId } = await inbound(w, testMessage({ from, text: 'First question' }));
    const { store } = await inboxRecords(w.t.tenantId);
    const actor = { userId: null, staffId: null, requestId: newId() };
    const draft = await queueOutbound(
      w.t.db,
      actor,
      { conversationId, author: 'ai', text: 'DRAFT-TEXT never sent', draft: { source: 'x' } },
      store,
    );
    const failed = await queueOutbound(
      w.t.db,
      actor,
      { conversationId, author: 'ai', text: 'FAILED-TEXT never arrived' },
      store,
    );
    await queueOutbound(
      w.t.db,
      actor,
      { conversationId, author: 'ai', text: 'SENT-TEXT we called you' },
      store,
    );
    await inChange(w.t.db, (tx) =>
      tx.query(
        `update tenant.inbox_messages set state = 'failed', failed_at = now()
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tx.tenantId, failed.messageId],
      ),
    );
    await inChange(w.t.db, (tx) =>
      tx.query(
        `update tenant.inbox_threads set handled_through_seq = message_seq
          where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [tx.tenantId, conversationId],
      ),
    );
    expect(draft.state).toBe('draft');
    const model = scripted([textStep(REPLY)]);
    await inbound(w, testMessage({ from, text: 'Second question' }));
    await run(w.t, conversationId);
    const prompt = promptText(model.doGenerateCalls[0]);
    expect(prompt).toContain('First question');
    expect(prompt).toContain('Second question');
    expect(prompt).toContain('SENT-TEXT we called you');
    expect(prompt).not.toContain('DRAFT-TEXT');
    expect(prompt).not.toContain('FAILED-TEXT');
    // A conversation id never reaches the model.
    expect(prompt).not.toContain(conversationId);
  });

  it('QINB.53: a fact given by email is in the prompt, marked Email, for a question on the test channel; the reply goes only there', async () => {
    const w = await world();
    const email = await addChannel(w.t, 'email');
    const address = 'pat.lead@example.test';
    const byEmail = await inbound(
      { t: w.t, channel: email },
      emailMessage({
        from: address,
        name: 'Pat',
        thread: null,
        text: 'Our gate code is 4417, the dog is friendly.',
      }),
    );
    const model = scripted([textStep('The gate code we have is 4417, thanks.')]);
    const { conversationId } = await inbound(
      w,
      testMessage({ from: 'visitor-pat', email: address, text: 'What gate code did I give you?' }),
    );
    expect(conversationId).not.toBe(byEmail.conversationId);
    // The same lead.
    const leads = await recordsOf(w.t, 'lead');
    expect(leads).toHaveLength(1);

    await run(w.t, conversationId);
    const call = model.doGenerateCalls[0];
    const userText = JSON.stringify(call?.prompt.filter((m) => m.role === 'user') ?? []);
    expect(userText).toMatch(/platform=\\"Email\\"[^<]*>\\n[^<]*gate code is 4417/);
    expect(userText).toContain('What gate code did I give you?');
    // The reply is written and queued only in the test conversation.
    expect(await outOf(w.t, byEmail.conversationId)).toEqual([]);
    expect(await outOf(w.t, conversationId)).toHaveLength(1);
    expect((await outRecords(w.t)).map((r) => r.conversationId)).toEqual([conversationId]);
    expect(await turnsOf(w.t, byEmail.conversationId)).toEqual([]);
  });
});
