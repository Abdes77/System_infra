// Opt-out (TINB3S07; autobuild/SPEC.md QINB.48; docs/design/part-36.md D13). Adapted from the
// owner's Customer-Support repository (https://github.com/Abdes77/customer-support, branch
// claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1: the `matchKeyword` cases of
// `packages/handoff/src/units.test.ts` and the opt-out cases of `handoff.db.test.ts`, owner's own
// code): a message that consists of a stop word opts its identity out in the ingest's change,
// whatever the AI's feature key; the reply job answers once with the catalog confirmation when
// the AI is on; while opted out no AI message goes out (the gate, and the send-time withhold for
// one queued before); a start word lifts it and is answered; members can still write.
import { commitChange, type Json } from '@erp/db';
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
import { defaultAiSettings, type InboxAiSettingsInput } from '../../../src/inbox/ai/settings.ts';
import type { NormalizedInbound } from '../../../src/inbox/channels/contract.ts';
import { MemoryTestTransport } from '../../../src/inbox/channels/test/transport.ts';
import { matchKeyword, normalizeKeyword } from '../../../src/inbox/handoff/opt-out.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../../src/inbox/ingest.ts';
import { queueOutbound } from '../../../src/inbox/outbound.ts';
import { INBOX_SEND_JOB, runSend, sendHooks } from '../../../src/inbox/send/job.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import { inboxText } from '../../../src/inbox/text.ts';
import type { TenantState } from '../../../src/middleware/tenant-state.ts';
import { recipientAccess } from '../../../src/notifications/recipient.ts';
import {
  addChannel,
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

const REPLY = 'We can come by on Monday to take a look at the roof.';
const ADMIN_ROLE = '0190f200-0000-7000-8000-000000002001';

function scripted(text: string): MockLanguageModelV4 {
  const step: GenerateResult = {
    content: [{ type: 'text', text }],
    finishReason: { unified: 'stop', raw: 'end_turn' },
    usage: {
      inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 5, text: 5, reasoning: 0 },
    },
    warnings: [],
  };
  const model = new MockLanguageModelV4({ doGenerate: async () => step });
  modelHooks.languageModel = model;
  return model;
}

const tenants: string[] = [];
let transport: MemoryTestTransport;

beforeEach(() => {
  transport = new MemoryTestTransport();
  sendHooks.testTransport = transport;
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
  replyHooks.now = () => new Date(Date.now() + 6_000);
});

afterEach(() => {
  modelHooks.languageModel = null;
  sendHooks.testTransport = null;
  replyHooks.now = () => new Date();
});

afterAll(async () => {
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenants]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenants]);
  });
}, 30_000);

const OPEN: InboxAiSettingsInput = { hours: { afterHoursMode: 'normal' } };

interface World {
  t: InboxTenant;
  channel: StageChannel;
  member: { userId: string; store: RecordStore };
}

/** A bound tenant with a test channel in `mode`; the AI on unless `ai` is false. */
async function world(
  options: { ai?: boolean; mode?: 'off' | 'auto'; features?: string[] } = {},
): Promise<World> {
  const t = await inboxTenant('inoptout');
  tenants.push(t.tenantId);
  await grantFeatures(t.tenantId, options.features ?? ['inbox.core', 'inbox.ai.reply']);
  const ai = { enabled: options.ai ?? true, ...OPEN, business: TEST_BUSINESS };
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set ai = excluded.ai`,
      [tx.tenantId, JSON.stringify(ai)],
    ),
  );
  const channel = await addChannel(t, 'test');
  await inChange(t.db, (tx) =>
    tx.query(
      'update tenant.inbox_channels set ai_mode = $3 where tenant_id = $1::uuid and id = $2::uuid',
      [tx.tenantId, channel.id, options.mode ?? 'auto'],
    ),
  );
  const userId = await findOrCreateUser(`${unique('m')}@inbox-optout.test`);
  await addOrganizationMember(t.tenantId, userId);
  await setUserRoles(t.db, { userId: null, staffId: null, requestId: 'optout' }, userId, [
    ADMIN_ROLE,
  ]);
  const access = await recipientAccess(t.db, t.tenantId, userId, 'optout');
  if (!access) throw new Error('the member has no access');
  return { t, channel, member: { userId, store: access.store } };
}

async function inbound(w: World, message: NormalizedInbound): Promise<string> {
  const { messageId } = await stageInbound(w.t.db, w.channel, message);
  await ingestStaged(jobContext(w.t, messageId));
  return (await messageRow(w.t, messageId))?.conversation_id as string;
}

function context(t: InboxTenant, job: string, topic: string, payload: Json): JobContext {
  const eventId = newId();
  return {
    job,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
    event: { id: eventId, topic, payload, createdAt: new Date() },
    idempotencyKey: `${job}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
}

/** The reply job for the stored event of a customer message of the conversation. */
const runStored = (t: InboxTenant, conversationId: string) =>
  runReply(
    context(t, INBOX_REPLY_JOB, INBOX_MESSAGE_STORED, {
      conversationId,
      messageId: newId(),
      direction: 'in',
      author: 'customer',
    }),
  );

/** The `job.inbox.reply` events of the conversation, as the outbox holds them. */
const replyEvents = (t: InboxTenant, conversationId: string) =>
  rows<{ payload: Json }>(
    t,
    `select payload from tenant.outbox
      where tenant_id = $1::uuid and topic = 'job.inbox.reply' and payload->>'conversationId' = $2
      order by created_at`,
    [conversationId],
  );

/** Runs the reply job for every `job.inbox.reply` event of the conversation, as the queue would. */
async function runReplyEvents(t: InboxTenant, conversationId: string) {
  for (const { payload } of await replyEvents(t, conversationId)) {
    await runReply(context(t, INBOX_REPLY_JOB, `job.${INBOX_REPLY_JOB}`, payload));
  }
}

async function sendAll(t: InboxTenant, conversationId: string) {
  for (let pass = 0; pass < 6; pass += 1) {
    const pending = (await outOf(t, conversationId)).filter(
      (r) => r.state === 'queued' || r.state === 'sending',
    );
    if (pending.length === 0) return;
    for (const row of pending) {
      await runSend(
        context(t, INBOX_SEND_JOB, `job.${INBOX_SEND_JOB}`, { messageId: row.message_id }),
      );
    }
  }
}

const outOf = (t: InboxTenant, conversationId: string) =>
  rows<{ message_id: string; state: string; error_code: string | null }>(
    t,
    `select message_id, state, error_code from tenant.inbox_messages
      where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'
      order by created_at, message_id`,
    [conversationId],
  );

async function identityOf(t: InboxTenant, conversationId: string) {
  const [row] = await rows<{ opted_out_at: Date | null; handled: number; seq: number }>(
    t,
    `select i.opted_out_at, th.handled_through_seq as handled, th.message_seq as seq
       from tenant.inbox_threads th
       join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
      where th.tenant_id = $1::uuid and th.conversation_id = $2::uuid`,
    [conversationId],
  );
  return row;
}

const turnsOf = async (t: InboxTenant, conversationId: string) =>
  (
    await rows<{ outcome: string }>(
      t,
      `select outcome from tenant.inbox_ai_turns
        where tenant_id = $1::uuid and conversation_id = $2::uuid order by created_at, id`,
      [conversationId],
    )
  ).map((r) => r.outcome);

/** The bodies and authors of the conversation's outbound message records, oldest first. */
async function outTexts(t: InboxTenant, conversationId: string) {
  const ids = (await outOf(t, conversationId)).map((r) => r.message_id);
  const records = await recordsOf(t, 'inbox_message');
  return ids.map((id) => {
    const row = records.find((r) => r.id === id);
    return {
      author: fieldValue(t, 'inbox_message', row, 'author'),
      body: fieldValue(t, 'inbox_message', row, 'body'),
    };
  });
}

describe('opt-out words', () => {
  const keywords = defaultAiSettings().optOut.stopWords;
  const startWords = defaultAiSettings().optOut.startWords;

  it('matches a message that consists of a keyword, whatever its case and punctuation', () => {
    expect(matchKeyword('STOP', keywords)).toBe('stop');
    expect(matchKeyword(' Stop. ', keywords)).toBe('stop');
    expect(matchKeyword('stop!!', keywords)).toBe('stop');
    expect(matchKeyword('Opt  out', keywords)).toBe('opt out');
    expect(matchKeyword('“Unsubscribe”', keywords)).toBe('unsubscribe');
    expect(normalizeKeyword('  “Opt   OUT!” ')).toBe('opt out');
  });

  it('matches the short requests that mean the same', () => {
    expect(matchKeyword('Please stop', keywords)).toBe('stop');
    expect(matchKeyword('STOP texting me', keywords)).toBe('stop');
    expect(matchKeyword('stop messaging me please!', keywords)).toBe('stop');
    expect(matchKeyword('Unsubscribe me', keywords)).toBe('unsubscribe');
    expect(matchKeyword('remove me please', keywords)).toBe('remove me');
    expect(matchKeyword('Start please', startWords)).toBe('start');
  });

  it('does not match a sentence that merely contains one', () => {
    expect(matchKeyword("please don't stop the work", keywords)).toBeNull();
    expect(matchKeyword('Can you stop by tomorrow?', keywords)).toBeNull();
    expect(matchKeyword('stop the leak please', keywords)).toBeNull();
    expect(matchKeyword("please don't stop", keywords)).toBeNull();
    expect(matchKeyword("the water won't stop", keywords)).toBeNull();
    expect(matchKeyword('', keywords)).toBeNull();
    expect(matchKeyword(null, keywords)).toBeNull();
  });
});

describe('opt-out: STOP and START', () => {
  it('STOP is recorded with inbox.ai.reply off and the AI off too; nothing is answered', async () => {
    const w = await world({ ai: false, features: ['inbox.core'] });
    const from = unique('visitor-');
    const conversationId = await inbound(w, testMessage({ from, text: 'STOP' }));
    const identity = await identityOf(w.t, conversationId);
    expect(identity?.opted_out_at).not.toBeNull();
    // The word itself is not left for the AI to answer.
    expect(identity).toMatchObject({ handled: 1, seq: 1 });
    await runStored(w.t, conversationId);
    await runReplyEvents(w.t, conversationId);
    expect(await outOf(w.t, conversationId)).toEqual([]);
  });

  it('with the AI on: one confirmation by the system, none for a second STOP; no AI reply while opted out', async () => {
    const w = await world();
    const model = scripted(REPLY);
    const from = unique('visitor-');
    const conversationId = await inbound(w, testMessage({ from, text: 'Stop texting me' }));
    expect((await identityOf(w.t, conversationId))?.opted_out_at).not.toBeNull();
    await runStored(w.t, conversationId);
    await runReplyEvents(w.t, conversationId);
    // The same event again (a retry) answers nothing more.
    await runReplyEvents(w.t, conversationId);
    expect(await outTexts(w.t, conversationId)).toEqual([
      { author: 'system', body: inboxText('ai.optOut.confirmed') },
    ]);
    expect(await turnsOf(w.t, conversationId)).toEqual(['opted_out']);
    expect(model.doGenerateCalls).toHaveLength(0);

    // A second STOP changes nothing and is not answered.
    const before = (await identityOf(w.t, conversationId))?.opted_out_at;
    await inbound(w, testMessage({ from, text: 'STOP' }));
    expect((await identityOf(w.t, conversationId))?.opted_out_at).toEqual(before);
    expect(await replyEvents(w.t, conversationId)).toHaveLength(1);
    await runStored(w.t, conversationId);
    await runReplyEvents(w.t, conversationId);
    expect(await outOf(w.t, conversationId)).toHaveLength(1);

    // Anything else the customer writes gets no AI reply while opted out.
    await inbound(w, testMessage({ from, text: 'Actually, how much is a roof?' }));
    await runStored(w.t, conversationId);
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(await outOf(w.t, conversationId)).toHaveLength(1);

    // The confirmation goes out; a member can still write.
    await queueOutbound(
      w.t.db,
      { userId: w.member.userId, staffId: null, requestId: newId() },
      { conversationId, author: 'member', text: 'Understood, Sam here.' },
      w.member.store,
    );
    await sendAll(w.t, conversationId);
    expect((await outOf(w.t, conversationId)).map((r) => r.state)).toEqual(['sent', 'sent']);
  });

  it('START lifts the opt-out and is answered once; the AI answers again after', async () => {
    const w = await world();
    const model = scripted(REPLY);
    const from = unique('visitor-');
    const conversationId = await inbound(w, testMessage({ from, text: 'unsubscribe' }));
    await runReplyEvents(w.t, conversationId);
    await inbound(w, testMessage({ from, text: 'Start please' }));
    expect((await identityOf(w.t, conversationId))?.opted_out_at).toBeNull();
    await runStored(w.t, conversationId);
    await runReplyEvents(w.t, conversationId);
    await runReplyEvents(w.t, conversationId);
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(await outTexts(w.t, conversationId)).toEqual([
      { author: 'system', body: inboxText('ai.optOut.confirmed') },
      { author: 'system', body: inboxText('ai.optOut.lifted') },
    ]);
    expect(await turnsOf(w.t, conversationId)).toEqual(['opted_out', 'opted_out']);

    await inbound(w, testMessage({ from, text: 'My roof is leaking.' }));
    await runStored(w.t, conversationId);
    expect(model.doGenerateCalls).toHaveLength(1);
    expect((await outTexts(w.t, conversationId)).at(-1)).toMatchObject({ author: 'ai' });
  });

  it('an AI reply queued before the STOP is withheld at send (opted_out); the confirmation goes', async () => {
    const w = await world();
    scripted(REPLY);
    const from = unique('visitor-');
    const conversationId = await inbound(w, testMessage({ from, text: 'Hello?' }));
    await runStored(w.t, conversationId);
    const [ai] = await outOf(w.t, conversationId);
    expect(ai?.state).toBe('queued');
    await inbound(w, testMessage({ from, text: 'STOP' }));
    await runReplyEvents(w.t, conversationId);
    await sendAll(w.t, conversationId);
    const out = await outOf(w.t, conversationId);
    expect(out.map((r) => [r.state, r.error_code])).toEqual([
      ['skipped', 'opted_out'],
      ['sent', null],
    ]);
    expect(transport.deliveries.map((d) => d.idempotencyKey)).toEqual([
      `inbox.send:${out[1]?.message_id}:0`,
    ]);
  });

  it('a channel whose ai_mode is off records the STOP and answers nothing', async () => {
    const w = await world({ mode: 'off' });
    const conversationId = await inbound(w, testMessage({ text: 'STOP' }));
    expect((await identityOf(w.t, conversationId))?.opted_out_at).not.toBeNull();
    await runReplyEvents(w.t, conversationId);
    expect(await outOf(w.t, conversationId)).toEqual([]);
  });
});
