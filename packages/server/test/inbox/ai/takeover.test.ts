// Takeover, the send-time withhold and `inbox.handoff` (TINB3S07; autobuild/SPEC.md QINB.47,
// QINB.53, KINB7; docs/design/part-36.md D13, D14). Adapted from the owner's Customer-Support
// repository (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, the takeover cases of
// `packages/handoff/src/handoff.db.test.ts`, owner's own code): a real database, the scripted model
// (the AI SDK's `MockLanguageModelV4` through `modelHooks.languageModel`), the reply and send
// jobs run directly. The cases are this step's: a member's message holds every open thread of the
// lead for 24 hours and marks its conversation answered; a thread the lead opens later is held;
// `'released'` holds until released; a release answers only what nobody answered; a reply from the
// provider's own app holds the lead; an AI message queued before a member's hold is withheld at
// send, the AI's own handover message is not; `inbox.handoff` reaches the right members; and
// KINB7, races between a member's reply and an AI turn cut at a seeded point.
import { commitChange, type Json, type OutboxEvent, platformApi, type UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { setUserRoles } from '@erp/permissions/server';
import type { RecordStore } from '@erp/records';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { modelHooks } from '../../../src/adapters/model.ts';
import { addOrganizationMember, findOrCreateUser } from '../../../src/auth/index.ts';
import { inboxModelHooks } from '../../../src/inbox/ai/model.ts';
import { replyHooks } from '../../../src/inbox/ai/reply/claim.ts';
import { INBOX_REPLY_JOB, runReply } from '../../../src/inbox/ai/reply/job.ts';
import type { InboxAiSettingsInput } from '../../../src/inbox/ai/settings.ts';
import type { ChannelSignal, NormalizedInbound } from '../../../src/inbox/channels/contract.ts';
import { parseTestWebhook } from '../../../src/inbox/channels/test/adapter.ts';
import { MemoryTestTransport } from '../../../src/inbox/channels/test/transport.ts';
import { leadPaused, pauseLead, releaseLead } from '../../../src/inbox/handoff/locks.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../../src/inbox/ingest.ts';
import { outboundHooks, queueOutbound } from '../../../src/inbox/outbound.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import { INBOX_SEND_JOB, runSend, sendHooks } from '../../../src/inbox/send/job.ts';
import { applySignals } from '../../../src/inbox/signals.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import { quotaUsageCache, setQuotaUsage } from '../../../src/limits/quota.ts';
import type { TenantState } from '../../../src/middleware/tenant-state.ts';
import { recipientAccess } from '../../../src/notifications/recipient.ts';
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
import { TEST_BUSINESS } from './fixtures.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

type GenerateResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;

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
const HANDOFF = { reason: 'Asked for the owner.', urgency: 'normal' };

/** A scripted model: each call answers the next step of `steps` (the last one again after). */
function scripted(
  steps: (GenerateResult | (() => Promise<GenerateResult>))[],
): MockLanguageModelV4 {
  let at = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      const step = steps[Math.min(at, steps.length - 1)];
      at += 1;
      if (step === undefined) throw new Error('no step');
      return typeof step === 'function' ? step() : step;
    },
  });
  modelHooks.languageModel = model;
  return model;
}

/** The CRM template's roles. */
const ADMIN_ROLE = '0190f200-0000-7000-8000-000000002001';
const VIEWER_ROLE = '0190f200-0000-7000-8000-000000002003';

const tenants: string[] = [];
let transport: MemoryTestTransport;
let limit: number | undefined;
/** Limits by their full key, laid beside `aiRequests`. */
let limits: Record<string, number>;
let written: UsageItem[];

beforeEach(() => {
  transport = new MemoryTestTransport();
  sendHooks.testTransport = transport;
  limit = undefined;
  limits = {};
  written = [];
  inboxModelHooks.writeUsage = async (batch) => {
    written.push(...batch);
  };
  inboxModelHooks.runtime = {
    get: async () =>
      ({
        limits: { ...limits, ...(limit === undefined ? {} : { aiRequests: limit }) },
      }) as unknown as TenantState,
  };
  // Past the debounce.
  replyHooks.now = () => new Date(Date.now() + 6_000);
  replyHooks.modelBudgetMs = null;
});

afterEach(() => {
  modelHooks.languageModel = null;
  sendHooks.testTransport = null;
  sendHooks.beforeWithhold = null;
  sendHooks.afterWithhold = null;
  outboundHooks.afterStep = null;
  replyHooks.now = () => new Date();
});

afterAll(async () => {
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenants]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenants]);
  });
}, 30_000);

/** Open hours do not matter: the after-hours mode `normal` replies as usual. */
const OPEN: InboxAiSettingsInput = { hours: { afterHoursMode: 'normal' } };

interface Member {
  userId: string;
  store: RecordStore;
}

interface World {
  t: InboxTenant;
  channel: StageChannel & { externalId: string };
  /** A member with the role `admin`: reads and updates every conversation, writes messages. */
  member: Member;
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

/** A new member of the tenant with `roles`; their user id. */
async function addMember(t: InboxTenant, roles: string[]): Promise<string> {
  const userId = await findOrCreateUser(`${unique('m')}@inbox-takeover.test`);
  await addOrganizationMember(t.tenantId, userId);
  await setUserRoles(
    t.db,
    { userId: null, staffId: null, requestId: 'takeover-test' },
    userId,
    roles,
  );
  return userId;
}

/** A bound tenant with the AI on, a test channel in `auto` and an admin member. */
async function world(options: { settings?: InboxAiSettingsInput } = {}): Promise<World> {
  const t = await inboxTenant('intakeover');
  tenants.push(t.tenantId);
  await grantFeatures(t.tenantId, ['inbox.core', 'inbox.ai.reply', 'notifications.inbox']);
  await setAi(t, options.settings ?? OPEN);
  const channel = await addChannel(t, 'test');
  await setMode(t, channel.id, 'auto');
  const userId = await addMember(t, [ADMIN_ROLE]);
  const access = await recipientAccess(t.db, t.tenantId, userId, 'takeover-test');
  if (!access) throw new Error('the member has no access');
  return { t, channel, member: { userId, store: access.store } };
}

/** A customer message, staged and stored by the ingest; its conversation. */
async function inbound(
  w: { t: InboxTenant; channel: StageChannel },
  message: NormalizedInbound,
): Promise<string> {
  const { messageId } = await stageInbound(w.t.db, w.channel, message);
  await ingestStaged(jobContext(w.t, messageId));
  return (await messageRow(w.t, messageId))?.conversation_id as string;
}

function replyContext(t: InboxTenant, conversationId: string, topic?: string): JobContext {
  const eventId = newId();
  return {
    job: INBOX_REPLY_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
    event: {
      id: eventId,
      topic: topic ?? INBOX_MESSAGE_STORED,
      payload: (topic
        ? { conversationId }
        : { conversationId, messageId: newId(), direction: 'in', author: 'customer' }) as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_REPLY_JOB}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
}

const run = (t: InboxTenant, conversationId: string, topic?: string) =>
  runReply(replyContext(t, conversationId, topic));

function sendContext(t: InboxTenant, messageId: string): JobContext {
  const eventId = newId();
  return {
    job: INBOX_SEND_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
    event: {
      id: eventId,
      topic: `job.${INBOX_SEND_JOB}`,
      payload: { messageId } as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_SEND_JOB}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
}

/**
 * Runs the send job for every outbound message of the conversation still on its way whose send
 * was queued (a member's message still between its steps is not sent yet).
 */
async function sendAll(t: InboxTenant, conversationId: string): Promise<void> {
  for (let pass = 0; pass < 8; pass += 1) {
    // As the queue would: only a message whose `job.inbox.send` event was written (step 3).
    const queued = new Set(
      (
        await rows<{ id: string }>(
          t,
          `select payload->>'messageId' as id from tenant.outbox
            where tenant_id = $1::uuid and topic = 'job.${INBOX_SEND_JOB}'`,
        )
      ).map((r) => r.id),
    );
    const pending = (await outOf(t, conversationId)).filter(
      (r) => (r.state === 'queued' || r.state === 'sending') && queued.has(r.message_id),
    );
    if (pending.length === 0) return;
    for (const row of pending) await runSend(sendContext(t, row.message_id));
  }
}

/** A member's message in the conversation, written with their own store. */
function memberSend(w: World, conversationId: string, text = 'This is Sam, I will call you.') {
  return queueOutbound(
    w.t.db,
    { userId: w.member.userId, staffId: null, requestId: newId() },
    { conversationId, author: 'member', text },
    w.member.store,
  );
}

async function threadOf(t: InboxTenant, conversationId: string) {
  const [row] = await rows<{
    handled: number;
    seq: number;
    paused_until: string | null;
    reason: string | null;
    by: string | null;
    hours: number | null;
  }>(
    t,
    `select handled_through_seq as handled, message_seq as seq,
            ai_paused_until::text as paused_until, ai_paused_reason as reason, ai_paused_by as by,
            case when ai_paused_until <> 'infinity'
                 then extract(epoch from (ai_paused_until - now())) / 3600 end as hours
       from tenant.inbox_threads where tenant_id = $1::uuid and conversation_id = $2::uuid`,
    [conversationId],
  );
  return row;
}

async function outOf(t: InboxTenant, conversationId: string) {
  return rows<{ message_id: string; state: string; error_code: string | null }>(
    t,
    `select message_id, state, error_code from tenant.inbox_messages
      where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'
      order by created_at, message_id`,
    [conversationId],
  );
}

async function leadOf(t: InboxTenant, conversationId: string): Promise<string | null> {
  const [row] = await rows<{ lead_id: string | null }>(
    t,
    `select i.lead_id from tenant.inbox_threads th
       join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
      where th.tenant_id = $1::uuid and th.conversation_id = $2::uuid`,
    [conversationId],
  );
  return row?.lead_id ?? null;
}

async function aiStateOf(t: InboxTenant, conversationId: string): Promise<unknown> {
  const row = (await recordsOf(t, 'inbox_conversation')).find((r) => r.id === conversationId);
  return fieldValue(t, 'inbox_conversation', row, 'ai_state');
}

/** The audit details of `action` on `objectId`, oldest first (read as the admin role). */
async function auditOf(t: InboxTenant, action: string, objectId: string) {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const found = await c.query<{ detail: Record<string, unknown> }>(
      `select detail from tenant.audit_log
        where tenant_id = $1::uuid and action = $2 and object_id = $3
        order by at, id`,
      [t.tenantId, action, objectId],
    );
    await c.query('rollback');
    return found.map((r) => r.detail);
  });
}

/** A change that releases the threads, with the release's events. */
function release(t: InboxTenant, conversationIds: string[]) {
  return commitChange(t.db, {
    actor: { userId: null, staffId: null, requestId: newId() },
    action: 'inboxtest.release',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => releaseLead(tx, conversationIds),
    audit: () => ({}),
    events: (r): OutboxEvent[] => [{ topic: 'inboxtest.noise', payload: {} }, ...r.events],
  });
}

const replyEvents = async (t: InboxTenant) =>
  (
    await rows<{ conversation_id: string }>(
      t,
      `select payload->>'conversationId' as conversation_id from tenant.outbox
        where tenant_id = $1::uuid and topic = 'job.inbox.reply' order by created_at`,
    )
  ).map((r) => r.conversation_id);

/** A lead with a conversation on the test channel and one by email; both conversation ids. */
async function leadOnTwoChannels(w: World) {
  const email = await addChannel(w.t, 'email');
  await setMode(w.t, email.id, 'auto');
  const address = `${unique('pat')}@example.test`;
  const byEmail = await inbound(
    { t: w.t, channel: email },
    emailMessage({ from: address, name: 'Pat', thread: null, text: 'Our gate code is 4417.' }),
  );
  const byTest = await inbound(
    w,
    testMessage({ from: unique('visitor-'), email: address, text: 'Can you come Monday?' }),
  );
  expect(await leadOf(w.t, byTest)).toBe(await leadOf(w.t, byEmail));
  return { byTest, byEmail, address, email };
}

describe('takeover: a member who answers holds the lead', () => {
  it("a member's send holds every open thread of the lead for 24 h and marks its conversation answered", async () => {
    const w = await world();
    const { byTest, byEmail } = await leadOnTwoChannels(w);
    // Another lead is not touched.
    const other = await inbound(w, testMessage({ from: unique('visitor-'), text: 'Hi' }));

    await memberSend(w, byTest);
    for (const id of [byTest, byEmail]) {
      const thread = await threadOf(w.t, id);
      expect(thread).toMatchObject({ reason: 'member', by: w.member.userId });
      expect(Number(thread?.hours)).toBeGreaterThan(23.9);
      expect(Number(thread?.hours)).toBeLessThanOrEqual(24);
      expect(await aiStateOf(w.t, id)).toBe('paused');
    }
    expect(await threadOf(w.t, byTest)).toMatchObject({ handled: 1, seq: 1 });
    // The email conversation stays unanswered: a release answers it.
    expect(await threadOf(w.t, byEmail)).toMatchObject({ handled: 0, seq: 1 });
    expect(await threadOf(w.t, other)).toMatchObject({ paused_until: null, reason: null });

    // The hold is written in the change that wrote the member's message row (its audit row).
    const [out] = await outOf(w.t, byTest);
    const [queued] = await auditOf(w.t, 'inbox.message.queue', out?.message_id as string);
    expect(queued).toMatchObject({ author: 'member' });
    expect(String(queued?.pausedAt)).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
  });

  it('a thread the lead opens after the hold is not answered by the AI', async () => {
    const w = await world();
    const { byTest, address } = await leadOnTwoChannels(w);
    await memberSend(w, byTest);
    const second = await addChannel(w.t, 'test');
    await setMode(w.t, second.id, 'auto');
    const model = scripted([textStep(REPLY)]);
    const later = await inbound(
      { t: w.t, channel: second },
      testMessage({ from: unique('visitor-'), email: address, text: 'Are you coming?' }),
    );
    expect(await leadOf(w.t, later)).toBe(await leadOf(w.t, byTest));
    // The new thread has no hold of its own; the lead's hold stops the turn.
    expect((await threadOf(w.t, later))?.paused_until).toBeNull();
    expect(await w.t.db.read((tx) => leadPaused(tx, later))).toBe(true);
    await run(w.t, later);
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(await outOf(w.t, later)).toEqual([]);
  });

  it("'released' and a null autoReleaseMinutes hold until released ('infinity')", async () => {
    const w = await world();
    const first = await inbound(w, testMessage({ text: 'Hello?' }));
    const pause = await inChange(w.t.db, (tx) =>
      pauseLead(tx, {
        conversationId: first,
        reason: 'member',
        by: w.member.userId,
        until: 'released',
      }),
    );
    expect(pause).toMatchObject({ conversationIds: [first], until: 'infinity' });
    expect((await threadOf(w.t, first))?.paused_until).toBe('infinity');

    await setAi(w.t, { ...OPEN, handoff: { autoReleaseMinutes: null } });
    const second = await inbound(w, testMessage({ text: 'Hello again?' }));
    await memberSend(w, second);
    expect((await threadOf(w.t, second))?.paused_until).toBe('infinity');
  });

  it('a release answers only an unanswered customer message, not one a member answered', async () => {
    const w = await world();
    const { byTest, byEmail } = await leadOnTwoChannels(w);
    await memberSend(w, byTest);
    expect(await replyEvents(w.t)).toEqual([]);

    const released = await release(w.t, [byTest, byEmail]);
    expect([...released.released].sort()).toEqual([byTest, byEmail].sort());
    expect(await replyEvents(w.t)).toEqual([byEmail]);
    for (const id of [byTest, byEmail]) {
      expect(await threadOf(w.t, id)).toMatchObject({ paused_until: null, reason: null, by: null });
    }

    const model = scripted([textStep(REPLY)]);
    await run(w.t, byTest, `job.${INBOX_REPLY_JOB}`);
    expect(model.doGenerateCalls).toHaveLength(0);
    await run(w.t, byEmail, `job.${INBOX_REPLY_JOB}`);
    expect(model.doGenerateCalls).toHaveLength(1);
    expect((await outOf(w.t, byEmail)).map((r) => r.state)).toEqual(['queued']);
  });

  it('a store that refuses the member message leaves no hold behind', async () => {
    const w = await world();
    const conversationId = await inbound(w, testMessage({ text: 'Hello?' }));
    const viewer = await addMember(w.t, [VIEWER_ROLE]);
    const access = await recipientAccess(w.t.db, w.t.tenantId, viewer, 'takeover-test');
    await expect(
      queueOutbound(
        w.t.db,
        { userId: viewer, staffId: null, requestId: newId() },
        { conversationId, author: 'member', text: 'Not allowed.' },
        access?.store as RecordStore,
      ),
    ).rejects.toThrow();
    expect(await outOf(w.t, conversationId)).toEqual([]);
    expect(await threadOf(w.t, conversationId)).toMatchObject({
      paused_until: null,
      reason: null,
      by: null,
      handled: 0,
    });
  });
});

describe("takeover: a reply from the provider's own app", () => {
  /** The channel as the route hands it to `applySignals`. */
  const signalChannel = (c: { id: string; externalId: string }) => ({
    id: c.id,
    kind: 'test' as const,
    externalId: c.externalId,
  });
  /** The signals as `w`'s channel gets them: naming its account. */
  const ofChannel = (w: World, signals: ChannelSignal[]): ChannelSignal[] =>
    signals.map((s) => ({ ...s, externalAccountId: w.channel.externalId }));
  const humanReply = (customerId: string) =>
    parseTestWebhook({
      method: 'POST',
      url: 'https://app.erp.test/api/inbox/hooks/test',
      headers: {},
      query: {},
      rawBody: JSON.stringify({
        accountId: 'test-account',
        events: [
          {
            type: 'human_reply',
            customerId,
            messageId: unique('h-'),
            text: 'This is Sam from the office',
            occurredAt: new Date().toISOString(),
          },
        ],
      }),
    }).signals;

  it('the test channel human_agent_replied signal holds the lead and marks the conversation answered', async () => {
    const w = await world();
    const from = unique('visitor-');
    const conversationId = await inbound(w, testMessage({ from, text: 'Hello?' }));
    const signals = humanReply(from);
    expect(signals.map((s) => s.type)).toEqual(['human_agent_replied']);

    // Another channel of the tenant: its identities only; nothing is held.
    const other = await addChannel(w.t, 'test');
    const none = { applied: 0, ignored: 1, counted: 0, paused: 0 };
    expect(await applySignals(w.t.db, signalChannel(other), signals)).toEqual(none);
    const toOther = signals.map((s) => ({ ...s, externalAccountId: other.externalId }));
    expect(await applySignals(w.t.db, signalChannel(other), toOther)).toEqual(none);
    expect((await threadOf(w.t, conversationId))?.paused_until).toBeNull();

    expect(await applySignals(w.t.db, signalChannel(w.channel), ofChannel(w, signals))).toEqual({
      applied: 1,
      ignored: 0,
      counted: 0,
      paused: 1,
    });
    const thread = await threadOf(w.t, conversationId);
    expect(thread).toMatchObject({ reason: 'provider', by: null, handled: 1, seq: 1 });
    expect(Number(thread?.hours)).toBeGreaterThan(23.9);
    expect(await aiStateOf(w.t, conversationId)).toBe('paused');
    const model = scripted([textStep(REPLY)]);
    await run(w.t, conversationId);
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it('holds nothing when handoff.providerInboxTakeover is off, nor for an echo of our own send', async () => {
    const w = await world({ settings: { ...OPEN, handoff: { providerInboxTakeover: false } } });
    const from = unique('visitor-');
    const conversationId = await inbound(w, testMessage({ from, text: 'Hello?' }));
    // The reply is still recorded on the thread (TINB2S06); it holds nothing.
    expect(
      await applySignals(w.t.db, signalChannel(w.channel), ofChannel(w, humanReply(from))),
    ).toEqual({ applied: 1, ignored: 0, counted: 0, paused: 0 });
    expect(await threadOf(w.t, conversationId)).toMatchObject({ paused_until: null, handled: 0 });

    await setAi(w.t, OPEN);
    const { messageId } = await memberSend(w, conversationId);
    await sendAll(w.t, conversationId);
    await release(w.t, [conversationId]);
    const [sent] = await rows<{ external_id: string }>(
      w.t,
      `select external_id from tenant.inbox_messages where tenant_id = $1::uuid and message_id = $2::uuid`,
      [messageId],
    );
    const echo: ChannelSignal = {
      ...(humanReply(from)[0] as Extract<ChannelSignal, { type: 'human_agent_replied' }>),
      externalMessageId: sent?.external_id as string,
      attribution: 'unverified',
    };
    expect(await applySignals(w.t.db, signalChannel(w.channel), ofChannel(w, [echo]))).toEqual({
      applied: 0,
      ignored: 1,
      counted: 0,
      paused: 0,
    });
    expect((await threadOf(w.t, conversationId))?.paused_until).toBeNull();
  });
});

describe('takeover: the send-time withhold', () => {
  it("an AI message queued before a member's hold is withheld at send; the member's goes", async () => {
    const w = await world();
    scripted([textStep(REPLY)]);
    const conversationId = await inbound(w, testMessage({ text: 'Hello?' }));
    await run(w.t, conversationId);
    const [ai] = await outOf(w.t, conversationId);
    expect(ai?.state).toBe('queued');
    const member = await memberSend(w, conversationId);
    await sendAll(w.t, conversationId);
    const out = await outOf(w.t, conversationId);
    expect(out.find((r) => r.message_id === ai?.message_id)).toMatchObject({
      state: 'skipped',
      error_code: 'takeover',
    });
    expect(out.find((r) => r.message_id === member.messageId)?.state).toBe('sent');
    expect(transport.deliveries.map((d) => d.idempotencyKey)).toEqual([
      `inbox.send:${member.messageId}:0`,
    ]);
    const [withheld] = await auditOf(w.t, 'inbox.message.withhold', ai?.message_id as string);
    expect(withheld).toMatchObject({ outcome: 'takeover' });
  });

  it("the AI's own handover message and the guard's notice are sent; so is an AI message a member approved", async () => {
    const w = await world();
    // The handoff tool: the AI's last message goes out under its own hold (reason `ai`).
    scripted([toolStep('handoff_to_human', HANDOFF), textStep('A person will call you today.')]);
    const handed = await inbound(w, testMessage({ text: 'I want the owner.' }));
    await run(w.t, handed);
    expect(await threadOf(w.t, handed)).toMatchObject({ paused_until: 'infinity', reason: 'ai' });
    await sendAll(w.t, handed);
    expect((await outOf(w.t, handed)).map((r) => r.state)).toEqual(['sent']);

    // A failed guard: the system's notice is sent.
    scripted([textStep('A new roof costs $9,450 all in.')]);
    const guarded = await inbound(w, testMessage({ text: 'How much is a roof?' }));
    await run(w.t, guarded);
    await sendAll(w.t, guarded);
    expect((await outOf(w.t, guarded)).map((r) => r.state)).toEqual(['sent']);

    // An AI message whose record names a member (`author_user`, an approved draft) is theirs.
    scripted([textStep(REPLY)]);
    const approved = await inbound(w, testMessage({ text: 'Hello?' }));
    await run(w.t, approved);
    const [ai] = await outOf(w.t, approved);
    const { store, bindings: b } = await inboxRecords(w.t.tenantId);
    const record = await store.get(b.inbox_message.typeId, ai?.message_id as string);
    await store.update(b.inbox_message.typeId, ai?.message_id as string, {
      expectedVersion: record?.version as number,
      values: { [b.inbox_message.fields.author_user]: w.member.userId },
    });
    await inChange(w.t.db, (tx) =>
      pauseLead(tx, { conversationId: approved, reason: 'member', by: w.member.userId }),
    );
    await sendAll(w.t, approved);
    expect((await outOf(w.t, approved)).map((r) => r.state)).toEqual(['sent']);
  });
});

describe('takeover: the inbox.handoff notification', () => {
  const handoffs = (t: InboxTenant) =>
    rows<{ user_id: string; record_id: string; dedupe_key: string | null; subject: unknown }>(
      t,
      `select user_id, record_id, dedupe_key, subject from tenant.notifications
        where tenant_id = $1::uuid and kind = 'inbox.handoff' order by created_at, id`,
    );

  async function assign(t: InboxTenant, conversationId: string, userId: string) {
    const { store, bindings } = await inboxRecords(t.tenantId);
    const b = bindings.inbox_conversation;
    const row = await store.get(b.typeId, conversationId);
    await store.update(b.typeId, conversationId, {
      expectedVersion: row?.version as number,
      values: { [b.fields.assignee]: userId },
    });
  }

  it('reaches the assignee who may read it, else only the members with the update right who may read it', async () => {
    const w = await world();
    const viewer = await addMember(w.t, [VIEWER_ROLE]);
    const outsider = await addMember(w.t, []);
    const handOver = async (assignee: string | null) => {
      scripted([toolStep('handoff_to_human', HANDOFF), textStep('A person will call you.')]);
      const conversationId = await inbound(w, testMessage({ text: 'Get me a person.' }));
      if (assignee) await assign(w.t, conversationId, assignee);
      await run(w.t, conversationId);
      expect((await threadOf(w.t, conversationId))?.reason).toBe('ai');
      return (await handoffs(w.t))
        .filter((n) => n.record_id === conversationId)
        .map((n) => ({ ...n, conversationId }));
    };

    // No assignee: the members who may update and read conversations.
    const none = await handOver(null);
    const toNone = none.map((n) => n.user_id);
    expect(toNone).toContain(w.member.userId);
    expect(toNone).not.toContain(viewer);
    expect(toNone).not.toContain(outsider);
    expect(none[0]?.subject).toEqual({ conversationId: none[0]?.conversationId });

    // An assignee who may read it: only them.
    expect((await handOver(viewer)).map((n) => n.user_id)).toEqual([viewer]);

    // An assignee who may not read it: the members with the update right instead.
    const fallback = (await handOver(outsider)).map((n) => n.user_id);
    expect(fallback).toContain(w.member.userId);
    expect(fallback).not.toContain(outsider);
    expect(fallback).not.toContain(viewer);
  });

  it('the daily AI limit notifies once an hour per conversation (inbox.unanswered)', async () => {
    const w = await world();
    limit = 0;
    scripted([textStep(REPLY)]);
    const limited = async (from: string) => {
      const conversationId = await inbound(w, testMessage({ from, text: 'Hello?' }));
      await run(w.t, conversationId);
      return conversationId;
    };
    const told = async () =>
      (
        await rows<{ record_id: string; cause: string }>(
          w.t,
          `select record_id, subject->>'cause' as cause from tenant.notifications
            where tenant_id = $1::uuid and kind = 'inbox.unanswered' and user_id = $2::uuid
            order by created_at, id`,
          [w.member.userId],
        )
      ).map((n) => [n.record_id, n.cause]);
    const [from, other] = [unique('visitor-'), unique('visitor-')];
    const first = await limited(from);
    await limited(from);
    expect(await told()).toEqual([[first, 'limit']]);
    const second = await limited(other);
    expect(await told()).toEqual([
      [first, 'limit'],
      [second, 'limit'],
    ]);
    await inChange(w.t.db, (tx) =>
      tx.query(
        `update tenant.notifications set created_at = created_at - interval '61 minutes'
          where tenant_id = $1::uuid`,
        [tx.tenantId],
      ),
    );
    await limited(from);
    expect(await told()).toEqual([
      [first, 'limit'],
      [second, 'limit'],
      [first, 'limit'],
    ]);
    expect(await handoffs(w.t)).toEqual([]);
  });

  it('the AI tokens of the month used up: only the fixed notice is sent, the members are told, the run is not tried again', async () => {
    const w = await world();
    const was = setQuotaUsage(quotaUsageCache());
    try {
      await platformApi().usage_add([
        {
          tenantId: w.t.tenantId,
          day: new Date().toISOString().slice(0, 10),
          metric: 'ai_tokens',
          value: 500,
        },
      ]);
      limits = { 'ai.tokens_month': 500, 'limits.enforce': 1 };
      const model = scripted([textStep(REPLY)]);
      const from = unique('visitor-');
      const conversationId = await inbound(w, testMessage({ from, text: 'Hello?' }));
      // Answers nothing (`again` or a throw would run it again).
      expect(await run(w.t, conversationId)).toBeUndefined();
      expect(model.doGenerateCalls).toHaveLength(0);
      expect(written).toEqual([]);
      // As past the day's limit (TINB4S06d): the writer gets the fixed notice and nothing else.
      const [notice, ...others] = await outOf(w.t, conversationId);
      expect(others).toEqual([]);
      const turns = await rows<{ outcome: string; tokens: number; model: string | null }>(
        w.t,
        `select outcome, tokens, model, guard_codes as codes, message_id from tenant.inbox_ai_turns
          where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [conversationId],
      );
      expect(turns).toEqual([
        {
          ...{ outcome: 'limit', tokens: 0, model: null },
          ...{ codes: ['safety_notice'], message_id: notice?.message_id },
        },
      ]);
      const { store, bindings } = await inboxRecords(w.t.tenantId);
      const { typeId, fields } = bindings.inbox_message;
      const sent = await store.get(typeId, notice?.message_id as string);
      expect(sent?.values[fields.author]).toBe('system');
      expect(sent?.values[fields.body]).toContain('If anyone is in danger right now');
      const told = await rows<{ record_id: string; cause: string }>(
        w.t,
        `select record_id, subject->>'cause' as cause from tenant.notifications
          where tenant_id = $1::uuid and kind = 'inbox.unanswered' and user_id = $2::uuid`,
        [w.member.userId],
      );
      expect(told).toEqual([{ record_id: conversationId, cause: 'limit' }]);
      expect(await handoffs(w.t)).toEqual([]);
      // The plan is raised: the customer's next message is answered.
      limits = { 'ai.tokens_month': 100_000, 'limits.enforce': 1 };
      await inbound(w, testMessage({ from, text: 'Anyone there?' }));
      await run(w.t, conversationId);
      expect(model.doGenerateCalls.length).toBeGreaterThan(0);
      const answers = (await outOf(w.t, conversationId)).slice(1);
      expect(answers).toHaveLength(1);
      const answer = await store.get(typeId, answers[0]?.message_id as string);
      expect(answer?.values[fields.body]).toContain(REPLY);
    } finally {
      setQuotaUsage(was);
    }
  });
});

// KINB7: races between a member's reply and an AI turn. A seeded generator picks, for each race,
// where the member's message is written: during the model call (a step of the mock's
// `doGenerate`), after step 1 or 2 of the AI's `queueOutbound` (`outboundHooks.afterStep`), or
// just before or after the send-time withhold (`sendHooks`); and whether the run waits for it
// there or races on. Never a timer. Ordered by commit: the member's hold carries
// `clock_timestamp()` after its thread locks (the audit's `pausedAt`); the AI's message is queued
// when its turn row is written (`created_at`, `clock_timestamp()` after the thread lock) and
// claimed for sending when the withhold let it go (the audit's `checkedAt`, after the lock).
describe('KINB7: no AI message after a member took over', () => {
  const RACES = process.env.INBOX_KPI === '1' ? 200 : 30;
  const SEED = Number(process.env.KINB7_SEED ?? 20261217);
  const CUTS = ['model', 'outbound1', 'outbound2', 'beforeWithhold', 'afterWithhold'] as const;
  type Cut = (typeof CUTS)[number];

  /** mulberry32: a small seeded generator. */
  function generator(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
  }

  it(`${RACES} races: 0 AI messages queued or cleared for sending after the member's hold committed`, async () => {
    const w = await world();
    const random = generator(SEED);
    let violations = 0;
    const seen = { lost: 0, withheld: 0, sentBefore: 0 };

    for (let race = 0; race < RACES; race += 1) {
      const cut: Cut = CUTS[Math.floor(random() * CUTS.length)] as Cut;
      const waits = random() < 0.5;
      const conversationId = await inbound(
        w,
        testMessage({ from: unique('kinb7-'), text: 'My roof is leaking.' }),
      );
      let member: Promise<string> | null = null;
      let memberError: unknown = null;
      // The cut fires once: the member's own `queueOutbound` passes the same hooks.
      let armed = true;
      const atCut = (point: Cut): Promise<unknown> | undefined => {
        if (point !== cut || !armed) return undefined;
        armed = false;
        return fire();
      };
      const fire = (): Promise<unknown> | undefined => {
        if (!member) {
          member = memberSend(w, conversationId).then(
            (q) => q.messageId,
            (error: unknown) => {
              memberError = error;
              return '';
            },
          );
        }
        return waits ? member : undefined;
      };
      scripted([
        async () => {
          await atCut('model');
          return textStep(REPLY);
        },
      ]);
      outboundHooks.afterStep = async (step) => {
        await atCut(step === 1 ? 'outbound1' : 'outbound2');
      };
      sendHooks.beforeWithhold = async () => {
        await atCut('beforeWithhold');
      };
      sendHooks.afterWithhold = async () => {
        await atCut('afterWithhold');
      };
      await run(w.t, conversationId);
      await sendAll(w.t, conversationId);
      outboundHooks.afterStep = null;
      sendHooks.beforeWithhold = null;
      sendHooks.afterWithhold = null;
      void fire();
      const memberId = await (member as unknown as Promise<string>);
      expect(memberError).toBeNull();
      await sendAll(w.t, conversationId);

      // The order of commits.
      const [queued] = await auditOf(w.t, 'inbox.message.queue', memberId);
      const pausedAt = String(queued?.pausedAt ?? '');
      expect(pausedAt).toMatch(/Z$/);
      const turns = await rows<{ message_id: string; at: string }>(
        w.t,
        `select message_id,
                to_char(created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
           from tenant.inbox_ai_turns
          where tenant_id = $1::uuid and conversation_id = $2::uuid and message_id is not null`,
        [conversationId],
      );
      const delivered = new Set(
        transport.deliveries
          .filter((d) => d.conversationId === conversationId)
          .map((d) => d.idempotencyKey.split(':')[1]),
      );
      for (const turn of turns) {
        if (turn.at > pausedAt) violations += 1;
        const checks = await auditOf(w.t, 'inbox.message.withhold', turn.message_id);
        const cleared = checks.filter((c) => c.outcome === 'send');
        for (const c of cleared) if (String(c.checkedAt) > pausedAt) violations += 1;
        if (delivered.has(turn.message_id) && cleared.length === 0) violations += 1;
        if (checks.some((c) => c.outcome === 'takeover')) seen.withheld += 1;
        if (cleared.length > 0) seen.sentBefore += 1;
      }
      if (turns.length === 0) seen.lost += 1;
      // The member's message always goes.
      expect(delivered.has(memberId)).toBe(true);
      // Where the run waited for the member, the outcome is fixed by the cut.
      if (waits) {
        const out = await outOf(w.t, conversationId);
        const ai = out.filter((r) => r.message_id !== memberId);
        if (cut === 'model') expect(ai).toEqual([]);
        else if (cut === 'afterWithhold') expect(ai.map((r) => r.state)).toEqual(['sent']);
        else expect(ai).toMatchObject([{ state: 'skipped', error_code: 'takeover' }]);
      }
    }

    console.log(`KINB7 seed ${SEED} races ${RACES}, AI after member ${violations}`);
    expect(violations).toBe(0);
    expect(seen.lost + seen.withheld + seen.sentBefore).toBe(RACES);
  }, 600_000);
});

describe("TINB3S10 review: the AI's handover never takes a member's hold over", () => {
  it("F-36: a turn that fails on its last attempt after a member's hold keeps the hold the member's; the AI message queued before it is withheld", async () => {
    const w = await world();
    const from = unique('f29-');
    scripted([textStep(REPLY)]);
    const conversationId = await inbound(w, testMessage({ from, text: 'Hello?' }));
    await run(w.t, conversationId);
    const [ai] = await outOf(w.t, conversationId);
    expect(ai?.state).toBe('queued');

    // The customer writes again; the turn claims it, the member takes over while the model
    // thinks, and the model call fails on the run's last attempt.
    expect(await inbound(w, testMessage({ from, text: 'Are you there?' }))).toBe(conversationId);
    scripted([
      async () => {
        await inChange(w.t.db, (tx) =>
          pauseLead(tx, { conversationId, reason: 'member', by: w.member.userId }),
        );
        throw new Error('the model is down');
      },
    ]);
    await expect(
      runReply({ ...replyContext(w.t, conversationId), lastAttempt: true }),
    ).rejects.toThrow('the model is down');
    const failed = await rows<{ outcome: string }>(
      w.t,
      `select outcome from tenant.inbox_ai_turns
        where tenant_id = $1::uuid and conversation_id = $2::uuid order by created_at`,
      [conversationId],
    );
    expect(failed.map((r) => r.outcome)).toEqual(['replied', 'failed']);

    // The hold is still the member's (now until released), so the withhold holds the AI message.
    expect(await threadOf(w.t, conversationId)).toMatchObject({
      paused_until: 'infinity',
      reason: 'member',
      by: w.member.userId,
    });
    await sendAll(w.t, conversationId);
    expect(
      (await outOf(w.t, conversationId)).find((r) => r.message_id === ai?.message_id),
    ).toMatchObject({ state: 'skipped', error_code: 'takeover' });
    expect(transport.deliveries).toEqual([]);
  });
});
