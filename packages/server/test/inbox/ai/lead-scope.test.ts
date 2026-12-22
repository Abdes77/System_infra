// The AI and a lead joined by a key its owner never proved (TINB2 merge repair, security): the
// website chat takes an email and a phone nobody verified, so a visitor who types someone else's
// joins that person's lead (design 13 L2, the members see it so). The members see the joined lead;
// the AI must not: its turn sees only the conversations of identities joined by keys a channel
// proved, in both directions, and nothing a visitor writes silences, opts out or relabels the
// person whose address they typed.
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { modelHooks } from '../../../src/adapters/model.ts';
import { inboxModelHooks } from '../../../src/inbox/ai/model.ts';
import { replyHooks } from '../../../src/inbox/ai/reply/claim.ts';
import { readContext } from '../../../src/inbox/ai/reply/generate.ts';
import { INBOX_REPLY_JOB, runReply } from '../../../src/inbox/ai/reply/job.ts';
import type { NormalizedInbound } from '../../../src/inbox/channels/contract.ts';
import { leadPaused, pauseLead } from '../../../src/inbox/handoff/locks.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../../src/inbox/ingest.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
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
  type MessageInput,
  messageRow,
  recordsOf,
  rows,
  testMessage,
  unique,
} from '../support.ts';
import { settingsWith, TEST_BUSINESS } from './fixtures.ts';

type GenerateResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;

const answered = (content: GenerateResult['content'], tools = false): GenerateResult => ({
  content,
  finishReason: tools
    ? { unified: 'tool-calls', raw: 'tool_use' }
    : { unified: 'stop', raw: 'end_turn' },
  usage: {
    inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 5, text: 5, reasoning: 0 },
  },
  warnings: [],
});
const REPLY = answered([{ type: 'text', text: 'We can come by on Monday.' }]);
const HANDOFF = answered(
  [
    {
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'handoff_to_human',
      input: JSON.stringify({ reason: 'Asked for a person.', urgency: 'normal' }),
    },
  ],
  true,
);

/** A scripted model; `prompts()` is everything it was sent, as text. */
function scripted(steps: GenerateResult[] = [REPLY]) {
  let at = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async () => steps[Math.min(at++, steps.length - 1)] as GenerateResult,
  });
  modelHooks.languageModel = model;
  return {
    calls: () => model.doGenerateCalls.length,
    prompts: () => JSON.stringify(model.doGenerateCalls.map((c) => c.prompt)),
  };
}

let t: InboxTenant;
const ch = {} as Record<'email' | 'test' | 'widget', StageChannel>;

beforeAll(async () => {
  t = await inboxTenant('inscope');
  await grantFeatures(t.tenantId, ['inbox.core', 'inbox.ai.reply']);
  for (const kind of ['email', 'test', 'widget'] as const) ch[kind] = await addChannel(t, kind);
  const ai = { enabled: true, hours: { afterHoursMode: 'normal' }, business: TEST_BUSINESS };
  await inChange(t.db, async (tx) => {
    await tx.query(`update tenant.inbox_settings set ai = $2::jsonb where tenant_id = $1::uuid`, [
      tx.tenantId,
      JSON.stringify(ai),
    ]);
    await tx.query(`update tenant.inbox_channels set ai_mode = 'auto' where tenant_id = $1::uuid`, [
      tx.tenantId,
    ]);
  });
}, 60_000);

beforeEach(() => {
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
  // Past the debounce.
  replyHooks.now = () => new Date(Date.now() + 6_000);
});
afterEach(() => {
  modelHooks.languageModel = null;
  replyHooks.now = () => new Date();
});
afterAll(async () => {
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]);
  });
});

/** A stored customer message; its conversation. */
async function inbound(kind: keyof typeof ch, message: NormalizedInbound): Promise<string> {
  const { messageId } = await stageInbound(t.db, ch[kind], message);
  await ingestStaged(jobContext(t, messageId));
  return (await messageRow(t, messageId))?.conversation_id as string;
}
const byEmail = (from: string, name: string, text: string) =>
  inbound('email', emailMessage({ from, name, thread: null, text }));
const byTest = (input: MessageInput) => inbound('test', testMessage(input));
/** A website visitor: the name, email and phone are what they typed into the start form. */
const byWidget = (input: MessageInput) =>
  inbound('widget', { ...testMessage(input), channel: 'widget' });

function run(conversationId: string) {
  const eventId = newId();
  return runReply({
    job: INBOX_REPLY_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
    event: {
      id: eventId,
      topic: INBOX_MESSAGE_STORED,
      payload: { conversationId, messageId: newId(), direction: 'in', author: 'customer' } as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_REPLY_JOB}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  });
}

/** What the model is told in the turn of `conversationId`, with the context the guard gets. */
async function told(conversationId: string): Promise<string> {
  const model = scripted();
  const context = await readContext(t.db, await inboxRecords(t.tenantId), {
    conversationId,
    channelKind: 'widget',
    unanswered: 1,
    settings: settingsWith(),
  });
  await run(conversationId);
  expect(model.calls()).toBe(1);
  return `${model.prompts()} ${JSON.stringify(context)}`;
}

async function leadIdOf(conversationId: string): Promise<string> {
  const [row] = await rows<{ lead_id: string }>(
    t,
    `select i.lead_id from tenant.inbox_threads th
       join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
      where th.tenant_id = $1::uuid and th.conversation_id = $2::uuid`,
    [conversationId],
  );
  return row?.lead_id as string;
}
async function expectOneLead(...conversationIds: string[]) {
  const leads = await Promise.all(conversationIds.map(leadIdOf));
  expect(new Set(leads).size).toBe(1);
  return leads[0] as string;
}
let line = 100;
const phone = () => {
  line += 1;
  return `+15125550${line}`;
};

describe('the AI sees only what a proven key joins', () => {
  it("a visitor who types V's email or V's phone gets nothing of V in the prompt or the guard; V gets nothing of theirs; V's own two channels see each other", async () => {
    const email = `${unique('vera')}@example.test`;
    const vPhone = phone();
    const v = await byEmail(email, 'Vera Quill', 'The gate code is 4417.');
    const v2 = await byTest({
      email,
      phone: vPhone,
      name: 'Vera Quill',
      text: 'Dog named Biscuit.',
    });
    const typedEmail = await byWidget({ email, name: 'Mal One', text: 'INTRUDER-A what code?' });
    const typedPhone = await byWidget({
      phone: vPhone,
      name: 'Mal Two',
      text: 'INTRUDER-B hello?',
    });
    await expectOneLead(v, v2, typedEmail, typedPhone);

    for (const [conversationId, own, notOwn] of [
      [typedEmail, 'INTRUDER-A', ['INTRUDER-B', 'Mal Two', vPhone]],
      [typedPhone, 'INTRUDER-B', ['INTRUDER-A', 'Mal One', email]],
    ] as const) {
      const text = await told(conversationId);
      expect(text).toContain(own);
      for (const secret of ['4417', 'Biscuit', 'Vera', 'Email', '"email","test"', ...notOwn]) {
        expect(text, `${own} is told ${secret}`).not.toContain(secret);
      }
    }
    for (const conversationId of [v, v2]) {
      const text = await told(conversationId);
      for (const own of ['4417', 'Biscuit', 'Vera Quill', email, vPhone]) {
        expect(text).toContain(own);
      }
      for (const foreign of ['INTRUDER', 'Mal One', 'Mal Two', 'Website']) {
        expect(text, `V is told ${foreign}`).not.toContain(foreign);
      }
    }
  });

  it("a visitor who types A's email and B's phone bridges their leads, never their context", async () => {
    const aEmail = `${unique('ann')}@example.test`;
    const bPhone = phone();
    const a = await byEmail(aEmail, 'Ann Ash', 'ANN-FACT the roof is slate.');
    const bridge = await byWidget({ email: aEmail, phone: bPhone, name: 'Mal', text: 'BRIDGE hi' });
    // The phone a visitor typed does not become the contact of Ann's lead: the members see it on
    // the chat.
    const record = async (type: 'lead' | 'inbox_conversation', id: string) =>
      (await recordsOf(t, type)).find((r) => r.id === id);
    const lead = await record('lead', await expectOneLead(a, bridge));
    expect(fieldValue(t, 'lead', lead, 'email')).toBe(aEmail);
    expect(fieldValue(t, 'lead', lead, 'phone')).toBeUndefined();
    const chat = await record('inbox_conversation', bridge);
    expect(fieldValue(t, 'inbox_conversation', chat, 'customer_phone')).toBe(bPhone);

    const b = await byTest({ phone: bPhone, name: 'Bob Birch', text: 'BOB-FACT the shed is red.' });
    await expectOneLead(a, bridge, b);
    const all = ['ANN-FACT', 'BRIDGE', 'BOB-FACT'];
    for (const [conversationId, own] of [
      [a, 'ANN-FACT'],
      [bridge, 'BRIDGE'],
      [b, 'BOB-FACT'],
    ] as const) {
      const text = await told(conversationId);
      expect(all.filter((fact) => text.includes(fact))).toEqual([own]);
      if (own !== 'ANN-FACT') expect(text).not.toContain('Ann');
    }
  });
});

describe('a visitor never acts on the person whose address they typed', () => {
  it("a STOP or a call for a person in the visitor's chat neither opts V out nor silences V; a member's hold covers the lead for its own time", async () => {
    const email = `${unique('vic')}@example.test`;
    const v = await byEmail(email, 'Vic', 'Can you fix my roof?');
    const stopper = await byWidget({ email, from: unique('w'), text: 'STOP' });
    const caller = await byWidget({ email, from: unique('w'), text: 'Get me a person' });
    const leadId = await expectOneLead(v, stopper, caller);
    const lead = (await recordsOf(t, 'lead')).find((r) => r.id === leadId);
    expect(fieldValue(t, 'lead', lead, 'name')).toBe('Vic');

    scripted([HANDOFF, REPLY]);
    await run(caller);
    const paused = (id: string) => t.db.read((tx) => leadPaused(tx, id));
    expect(await paused(caller)).toBe(true);
    expect(await paused(v)).toBe(false);
    const model = scripted();
    await run(v);
    expect(model.calls()).toBe(1);

    // A member answers the visitor: the whole lead is held, as QINB.53 asks, for the member's 24
    // hours; the visitor's own endless hold (the AI handed over) does not outlast them for V.
    await inChange(t.db, (tx) =>
      pauseLead(tx, { conversationId: caller, reason: 'member', by: newId() }),
    );
    expect(await paused(v)).toBe(true);
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_threads set ai_paused_until = now() - interval '1 second'
          where tenant_id = $1::uuid and ai_paused_until <> 'infinity'`,
        [tx.tenantId],
      ),
    );
    expect(await paused(caller)).toBe(true);
    expect(await paused(v)).toBe(false);
  });
});
