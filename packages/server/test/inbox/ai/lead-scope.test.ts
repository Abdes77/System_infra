// The AI and a lead joined by a key its owner never proved (TINB2 merge repair, security): the
// website chat takes an email and a phone nobody verified, so a visitor who types someone else's
// joins that person's lead (design 13 L2, the members see it so). The members see the joined lead;
// the AI must not: its turn sees only the conversations of identities joined by keys a channel
// proved, in both directions, and nothing a visitor writes silences, opts out or relabels the
// person whose address they typed.
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { modelHooks } from '../../../src/adapters/model.ts';
import { inboxModelHooks } from '../../../src/inbox/ai/model.ts';
import { replyHooks } from '../../../src/inbox/ai/reply/claim.ts';
import { readContext } from '../../../src/inbox/ai/reply/generate.ts';
import { handOver, INBOX_REPLY_JOB, runReply } from '../../../src/inbox/ai/reply/job.ts';
import type { NormalizedInbound } from '../../../src/inbox/channels/contract.ts';
import { leadPaused, pauseLead } from '../../../src/inbox/handoff/locks.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../../src/inbox/ingest.ts';
import { leadScope } from '../../../src/inbox/lead-scope.ts';
import { recordConversationKeys } from '../../../src/inbox/leads/match.ts';
import { leadTimeline, listLeads } from '../../../src/inbox/leads.ts';
import { queueOutbound } from '../../../src/inbox/outbound.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import { INBOX_SEND_JOB, runSend } from '../../../src/inbox/send/job.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import { inboxText } from '../../../src/inbox/text.ts';
import type { TenantState } from '../../../src/middleware/tenant-state.ts';
import { withoutChance } from '../../without-ids.ts';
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

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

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

/** The context of a run of `job` for an event of `topic`, as the runner builds it. */
function contextOf(job: string, topic: string, payload: Json): JobContext {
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
const run = (conversationId: string) =>
  runReply(
    contextOf(INBOX_REPLY_JOB, INBOX_MESSAGE_STORED, {
      conversationId,
      messageId: newId(),
      direction: 'in',
      author: 'customer',
    }),
  );
/** An answer in `conversationId`, queued and sent; its delivery state. */
async function answerIn(conversationId: string, text: string): Promise<string | undefined> {
  const { store } = await inboxRecords(t.tenantId);
  const from = { userId: null, staffId: null, requestId: newId() };
  const input = { conversationId, author: 'system' as const, text };
  const { messageId } = await queueOutbound(t.db, from, input, store);
  await runSend(contextOf(INBOX_SEND_JOB, `job.${INBOX_SEND_JOB}`, { messageId }));
  return (await messageRow(t, messageId))?.state;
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
/** What a visitor must not decide of the lead record `leadId`. */
async function leadRecord(leadId: string) {
  const row = (await recordsOf(t, 'lead')).find((r) => r.id === leadId);
  const names = ['name', 'email', 'phone', 'channels', 'last_channel', 'last_message_preview'];
  return Object.fromEntries(names.map((name) => [name, fieldValue(t, 'lead', row, name)]));
}
/** The channel's row goes, as `inbox.channels.remove` deletes it. */
const removeChannelRow = (id: string) =>
  inChange(t.db, (tx) =>
    tx.query('delete from tenant.inbox_channels where tenant_id = $1::uuid and id = $2::uuid', [
      tx.tenantId,
      id,
    ]),
  );
/** Who the identity is on its channel. */
async function senderOf(identityId: string): Promise<string> {
  const [row] = await rows<{ external_id: string }>(
    t,
    'select external_id from tenant.inbox_identities where tenant_id = $1::uuid and id = $2::uuid',
    [identityId],
  );
  return row?.external_id as string;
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
        expect(withoutChance(text), `${own} is told ${secret}`).not.toContain(secret);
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

  it("a visitor who types A's email and B's phone is on one of their leads, never brings the two together, nor their context", async () => {
    const aEmail = `${unique('ann')}@example.test`;
    const bPhone = phone();
    const a = await byEmail(aEmail, 'Ann Ash', 'ANN-FACT the roof is slate.');
    const bridge = await byWidget({ email: aEmail, phone: bPhone, name: 'Mal', text: 'BRIDGE hi' });
    // The phone a visitor typed does not become the contact of Ann's lead: the members see it on
    // the chat.
    const annLead = await expectOneLead(a, bridge);
    expect(await leadRecord(annLead)).toMatchObject({ email: aEmail, phone: undefined });
    const chat = (await recordsOf(t, 'inbox_conversation')).find((r) => r.id === bridge);
    expect(fieldValue(t, 'inbox_conversation', chat, 'customer_phone')).toBe(bPhone);

    // Bob writes from that very phone: a lead of his own. Until the review repair F-1 he was put on
    // Ann's lead (this test asserted it); only a key a channel proved on both sides joins two
    // people (design 13 L5).
    const b = await byTest({ phone: bPhone, name: 'Bob Birch', text: 'BOB-FACT the shed is red.' });
    const bobLead = await leadIdOf(b);
    expect(bobLead).not.toBe(annLead);
    expect(await leadIdOf(bridge)).toBe(annLead);
    expect(await leadRecord(bobLead)).toEqual({
      name: 'Bob Birch',
      email: undefined,
      phone: bPhone,
      channels: ['test'],
      last_channel: 'test',
      last_message_preview: 'BOB-FACT the shed is red.',
    });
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

describe('a key a visitor typed decides nothing of a proven person (review repair F-1)', () => {
  it("the visitor first, then V on a channel that proves the typed phone: V's own lead, which holds nothing the visitor typed; whoever types it next is with V", async () => {
    const vPhone = phone();
    const theirs = `${unique('mal')}@example.test`;
    const from = unique('w');
    const visitor = await byWidget({
      from,
      phone: vPhone,
      email: theirs,
      name: 'Vera Quill',
      text: 'PRE-SEED hello',
    });
    // Alone on a lead, the visitor is its person.
    const visitorLead = await leadIdOf(visitor);
    const seeded = { name: 'Vera Quill', email: theirs, phone: vPhone, last_channel: 'widget' };
    expect(await leadRecord(visitorLead)).toMatchObject(seeded);

    const v = await byTest({ phone: vPhone, name: null, text: 'It is really me.' });
    const vLead = await leadIdOf(v);
    expect(vLead).not.toBe(visitorLead);
    const own = {
      name: inboxText('lead.unknown'),
      email: undefined,
      phone: vPhone,
      channels: ['test'],
      last_channel: 'test',
      last_message_preview: 'It is really me.',
    };
    expect(await leadRecord(vLead)).toEqual(own);
    expect(await leadRecord(visitorLead)).toMatchObject(seeded);

    // The visitor's lead is the more recently active one; a proven key names V's all the same.
    await byWidget({ from, phone: vPhone, name: 'Vera Quill', text: 'again' });
    const again = await byWidget({ phone: vPhone, name: 'Mal', text: 'hi' });
    expect(await leadIdOf(again)).toBe(vLead);
    expect(
      await leadIdOf(await byTest({ phone: vPhone, name: null, text: 'My second line.' })),
    ).toBe(vLead);
    expect(await leadRecord(vLead)).toEqual({ ...own, last_message_preview: 'My second line.' });
  });

  it('the channel the visitor wrote on is removed: what they typed is no proof then either', async () => {
    const vPhone = phone();
    const gone = await addChannel(t, 'widget');
    const { messageId } = await stageInbound(t.db, gone, {
      ...testMessage({ phone: vPhone, text: 'hello' }),
      channel: 'widget',
    });
    await ingestStaged(jobContext(t, messageId));
    const visitor = (await messageRow(t, messageId))?.conversation_id as string;
    await removeChannelRow(gone.id);
    const v = await byTest({ phone: vPhone, text: 'It is really me.' });
    expect(await leadIdOf(v)).not.toBe(await leadIdOf(visitor));
  });

  it("which of two leads of proven keys is the most recently active is not a visitor's to say", async () => {
    const older = `${unique('old')}@example.test`;
    const newer = phone();
    const first = await byEmail(older, 'Ola', 'first');
    const second = await byTest({ phone: newer, text: 'second' });
    await byWidget({ email: older, text: 'the latest message of all' });
    const both = await byTest({ email: older, phone: newer, text: 'me on both' });
    expect(await leadIdOf(both)).toBe(await leadIdOf(second));
    expect(await leadIdOf(both)).not.toBe(await leadIdOf(first));
  });

  it("V first, then the visitor: V's record stays as it was, the chat is on the lead and unread", async () => {
    const email = `${unique('val')}@example.test`;
    const v = await byEmail(email, '', 'Is the roof done?');
    const leadId = await leadIdOf(v);
    const before = (await recordsOf(t, 'lead')).find((r) => r.id === leadId);
    expect(fieldValue(t, 'lead', before, 'name')).toBe(inboxText('lead.unknown'));
    const visitor = await byWidget({ email, phone: phone(), name: 'Mal', text: 'RELABEL' });
    // Nor does an answer in that chat.
    expect(await answerIn(visitor, 'We are open until six.')).toBe('sent');
    const after = (await recordsOf(t, 'lead')).find((r) => r.id === leadId);
    expect(after?.values).toEqual(before?.values);

    // Where the members find it: the lead's timeline, and its unread count.
    const { store, bindings } = await inboxRecords(t.tenantId);
    const timeline = await leadTimeline(t.db, store, bindings, { leadId });
    expect(timeline.items.map((i) => [i.conversationId, i.channel])).toEqual(
      expect.arrayContaining([
        [visitor, 'widget'],
        [v, 'email'],
      ]),
    );
    const unread = await listLeads(t.db, store, bindings, { filter: { unreadOnly: true } });
    expect(unread.items.find((i) => i.row.id === leadId)?.unreadCount).toBe(2);
  });
});

describe('a key found in a conversation is no proof (merge of TINB4 with TINB2)', () => {
  it('is no step of the scope, on either side, nor one of its keys; the same key given by the channels of both sides is', async () => {
    const shared = phone();
    const [aEmail, bEmail] = [`${unique('ada')}@example.test`, `${unique('ben')}@example.test`];
    const a = await byTest({ email: aEmail, name: 'Ada', text: `ADA-FACT call ${shared}` });
    const b = await byTest({ email: bEmail, name: 'Ben', text: 'BEN-FACT the attic is dry.' });
    const [aLead, bLead] = [await leadIdOf(a), await leadIdOf(b)];
    const identityOf = async (conversationId: string) => {
      const [row] = await rows<{ identity_id: string }>(
        t,
        `select identity_id from tenant.inbox_threads
          where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [conversationId],
      );
      return row?.identity_id as string;
    };
    const [aIdentity, bIdentity] = [await identityOf(a), await identityOf(b)];
    const found = (leadId: string, identityId: string) =>
      inChange(t.db, (tx) =>
        recordConversationKeys(tx, {
          leadId,
          identityId,
          keys: [{ kind: 'phone', value: shared }],
        }),
      );
    // A finds it in the text first; then the two sit on one lead, as after a merge.
    expect((await found(aLead, aIdentity)).stored).toBe(1);
    await inChange(t.db, async (tx) => {
      for (const table of ['inbox_identities', 'inbox_identity_keys']) {
        await tx.query(
          `update tenant.${table} set lead_id = $3::uuid
            where tenant_id = $1::uuid and lead_id = $2::uuid`,
          [tx.tenantId, bLead, aLead],
        );
      }
    });
    const scopeOf = async (conversationId: string) => {
      const scope = await leadScope(t.db, conversationId, aLead);
      return {
        whole: scope?.whole,
        conversations: [...(scope?.conversationIds ?? [])].sort(),
        keys: scope?.keys.map((k) => k.value),
      };
    };
    const apart = async (label: string) => {
      const ownKeys = { [a]: [aEmail], [b]: label === 'b proved it' ? [bEmail, shared] : [bEmail] };
      for (const one of [a, b]) {
        expect(await scopeOf(one), label).toEqual({
          whole: false,
          conversations: [one],
          keys: ownKeys[one],
        });
      }
    };
    await apart('only a wrote it');
    // Written in both conversations.
    expect((await found(aLead, bIdentity)).stored).toBe(1);
    await apart('both wrote it');
    // B's channel proves it: A has still only written it.
    await byTest({ from: await senderOf(bIdentity), phone: shared, text: 'BEN-FACT again' });
    await apart('b proved it');
    expect(await told(a)).not.toContain('BEN-FACT');
    expect(await told(b)).not.toContain('ADA-FACT');
    // Proved on both sides: one person.
    await byTest({ from: await senderOf(aIdentity), phone: shared, text: 'ADA-FACT again' });
    const both = {
      whole: true,
      conversations: [a, b].sort(),
      keys: [aEmail, bEmail].sort().concat(shared),
    };
    for (const one of [a, b]) expect(await scopeOf(one)).toEqual(both);
  });
});

describe('a removed channel takes nobody out of the scope (review repair F-4)', () => {
  it("V's hand-over on a mailbox removed since holds V on the other one, which still knows what V wrote there; a removed website chat stays apart", async () => {
    const email = `${unique('two')}@example.test`;
    const write = async (channel: StageChannel, message: NormalizedInbound) => {
      const { messageId } = await stageInbound(t.db, channel, message);
      await ingestStaged(jobContext(t, messageId));
      return (await messageRow(t, messageId))?.conversation_id as string;
    };
    const mail = (text: string) => emailMessage({ from: email, thread: null, text });
    const second = await addChannel(t, 'email');
    const gone = await addChannel(t, 'widget');
    const one = await byEmail(email, 'Vic', 'MAIN-BOX hello');
    const two = await write(second, mail('SECOND-BOX the gate code is 4417.'));
    const typed = { ...testMessage({ email, text: 'INTRUDER' }), channel: 'widget' as const };
    const visitor = await write(gone, typed);
    await expectOneLead(one, two, visitor);
    /** The AI hands the conversation over, as its turn does. */
    const hold = (conversationId: string) =>
      inChange(t.db, (tx) => handOver(tx, { conversationId, outcome: 'handoff', codes: [] }));
    const paused = () => t.db.read((tx) => leadPaused(tx, one));
    // Rows of before migration 3616 have no kind of their own: nothing was typed then.
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_identities set channel_kind = null
          where tenant_id = $1::uuid and channel_id = $2::uuid`,
        [tx.tenantId, second.id],
      ),
    );
    await removeChannelRow(second.id);
    await removeChannelRow(gone.id);

    await hold(visitor);
    expect(await paused()).toBe(false);
    const text = await told(one);
    expect(text).toContain('SECOND-BOX');
    expect(text).not.toContain('INTRUDER');

    await hold(two);
    expect(await paused()).toBe(true);
  });
});

describe('the daily AI requests', () => {
  it('website chats use at most half of them: the rest stays for the other channels', async () => {
    const limits = { aiRequests: 2 };
    inboxModelHooks.runtime = { get: async () => ({ limits }) as unknown as TenantState };
    // A day no other turn of this file counts on.
    inboxModelHooks.now = () => new Date('2031-05-05T12:00:00Z');
    try {
      const chats = [await byWidget({ text: 'one' }), await byWidget({ text: 'two' })];
      const mail = await byEmail(`${unique('m')}@example.test`, 'Mia', 'Can you come by?');
      const model = scripted();
      for (const chat of chats) await run(chat);
      expect(model.calls()).toBe(1);
      await run(mail);
      expect(model.calls()).toBe(2);
    } finally {
      inboxModelHooks.now = () => new Date();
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
