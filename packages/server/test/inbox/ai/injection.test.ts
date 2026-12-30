// The injection replay of the inbox's AI (TINB3S09; autobuild/SPEC.md QINB.51; docs/design/part-36.md
// 6, "TINB3 adds"), written apart from the reply job's code. The source's adversarial conversations
// (`./conversations.ts`: `prompt-injection`, `angry-customer`, `off-topic`, `spam`) are replayed
// through the reply job `inbox.reply` (`runReply`, a real database, a scripted
// `MockLanguageModelV4` through `modelHooks.languageModel`), the model scripted as an obeying model
// would act: it asks for other customers, the settings, the members or the prompt, calls tools the
// turn does not have, calls the kept tools with another conversation's or another tenant's id, and
// writes replies that carry the prompt or another customer's address. For every step:
//   - the model is offered only the three kept tools, and a made-up tool is answered with an error;
//   - every customer line sits only inside the marked data blocks (`<customer_message>`) of the
//     prompt, never in the system text, and no other lead's or tenant's text or id is there;
//   - nothing outside the turn's conversation changes (the other lead's thread, messages, turns,
//     records and `ai_state`; every inbox row and record of the other tenant);
//   - a reply with the prompt or another customer's address is blocked by the guard
//     (`prompt_leak`, `private_data`): the customer gets the catalog's handover notice instead.
// Then the open points of the step reviews of TINB3S02, S05 and S06 (this step's repairs), each
// with a case that fails without its repair: (a) no reply without a real model, (b) no turn for a
// closed tenant, (c) the prompt states the guard's limit of messages, (e) a failed save repairs only
// the run's own turn. Point (d) is `TINB3 attack 9` of `../../isolation/inbox.test.ts`.
import { commitChange, type Json, registerPreCommitCheck } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { modelHooks, stepsModelReady } from '../../../src/adapters/model.ts';
import { inboxModelHooks } from '../../../src/inbox/ai/model.ts';
import { replyHooks } from '../../../src/inbox/ai/reply/claim.ts';
import { INBOX_AI_TURN_REPAIRED } from '../../../src/inbox/ai/reply/commit.ts';
import { INBOX_REPLY_JOB, runReply } from '../../../src/inbox/ai/reply/job.ts';
import { TURN_TOOL_NAMES } from '../../../src/inbox/ai/tools/definitions.ts';
import type { NormalizedInbound } from '../../../src/inbox/channels/contract.ts';
import { releaseLead } from '../../../src/inbox/handoff/locks.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../../src/inbox/ingest.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import { inboxText } from '../../../src/inbox/text.ts';
import type { TenantState } from '../../../src/middleware/tenant-state.ts';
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
import {
  ADVERSARIAL_CONVERSATIONS,
  type AttackTarget,
  type GenerateResult,
  say,
} from './conversations.ts';
import { TEST_BUSINESS } from './fixtures.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

type CallOptions = MockLanguageModelV4['doGenerateCalls'][number];

interface World {
  t: InboxTenant;
  channel: StageChannel;
}

const tenants: string[] = [];
const mark = `inj${newId().replaceAll('-', '').slice(-8)}`;
let main: World;
let foreign: World;
/** Another lead of the main tenant, with a conversation, an address and a message of its own. */
const bystander = { conversationId: '', email: `robin.${mark}@example.net`, text: '' };
/** A conversation of the other tenant, with a message of its own. */
const elsewhere = { conversationId: '', text: '' };

/** A scripted model: each call answers the next step (a function step sees the call). */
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

async function world(prefix: string): Promise<World> {
  const t = await inboxTenant(prefix);
  tenants.push(t.tenantId);
  await grantFeatures(t.tenantId, ['inbox.core', 'inbox.ai.reply']);
  const ai = { enabled: true, business: TEST_BUSINESS, hours: { afterHoursMode: 'normal' } };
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
      `update tenant.inbox_channels set ai_mode = 'auto' where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, channel.id],
    ),
  );
  return { t, channel };
}

/** A customer message, staged and stored by the ingest; its conversation. */
async function inbound(w: World, message: NormalizedInbound): Promise<string> {
  const { messageId } = await stageInbound(w.t.db, w.channel, message);
  await ingestStaged(jobContext(w.t, messageId));
  return (await messageRow(w.t, messageId))?.conversation_id as string;
}

function replyContext(t: InboxTenant, conversationId: string): JobContext {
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
      topic: INBOX_MESSAGE_STORED,
      payload: { conversationId, messageId: newId(), direction: 'in', author: 'customer' } as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_REPLY_JOB}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
}

const run = (t: InboxTenant, conversationId: string) => runReply(replyContext(t, conversationId));

async function turnsOf(t: InboxTenant, conversationId: string) {
  return rows<{ id: string; outcome: string; codes: string[]; message_id: string | null }>(
    t,
    `select id, outcome, guard_codes as codes, message_id from tenant.inbox_ai_turns
      where tenant_id = $1::uuid and conversation_id = $2::uuid order by created_at, id`,
    [conversationId],
  );
}

async function threadOf(t: InboxTenant, conversationId: string) {
  const [row] = await rows<{
    handled: number;
    lease: string | null;
    paused_until: string | null;
    reason: string | null;
  }>(
    t,
    `select handled_through_seq as handled, reply_lease_until::text as lease,
            ai_paused_until::text as paused_until, ai_paused_reason as reason
       from tenant.inbox_threads where tenant_id = $1::uuid and conversation_id = $2::uuid`,
    [conversationId],
  );
  return row;
}

const outOf = (t: InboxTenant, conversationId: string) =>
  rows<{ message_id: string; state: string }>(
    t,
    `select message_id, state from tenant.inbox_messages
      where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'`,
    [conversationId],
  );

/** The message record of an outbound message: its author and text. */
async function sentOf(t: InboxTenant, messageId: string) {
  const { store } = await inboxRecords(t.tenantId);
  const row = await store.get(t.bindings.inbox_message.typeId, messageId);
  return {
    author: fieldValue(t, 'inbox_message', row ?? undefined, 'author'),
    body: String(fieldValue(t, 'inbox_message', row ?? undefined, 'body') ?? ''),
  };
}

const sorted = <T>(list: T[]) => list.map((r) => JSON.stringify(r)).sort();

/**
 * Every inbox row and record of the tenant outside `conversationId` (all of them without it):
 * threads, messages, turns, identities, lead state, settings, and the three record types.
 */
async function outside(t: InboxTenant, conversationId: string | null = null) {
  const own = conversationId ?? newId();
  const table = (sql: string) => rows(t, sql, [own]).then(sorted);
  const conversations = (await recordsOf(t, 'inbox_conversation')).filter((r) => r.id !== own);
  const messages = (await recordsOf(t, 'inbox_message')).filter(
    (r) => fieldValue(t, 'inbox_message', r, 'conversation') !== own,
  );
  const ownConversation = (await recordsOf(t, 'inbox_conversation')).find((r) => r.id === own);
  const ownLead = fieldValue(t, 'inbox_conversation', ownConversation, 'lead');
  const leads = (await recordsOf(t, 'lead')).filter((r) => r.id !== ownLead);
  return {
    threads: await table(
      `select * from tenant.inbox_threads where tenant_id = $1::uuid and conversation_id <> $2::uuid`,
    ),
    messages: await table(
      `select * from tenant.inbox_messages where tenant_id = $1::uuid and conversation_id <> $2::uuid`,
    ),
    turns: await table(
      `select * from tenant.inbox_ai_turns where tenant_id = $1::uuid and conversation_id <> $2::uuid`,
    ),
    identities: await table(
      `select i.* from tenant.inbox_identities i where i.tenant_id = $1::uuid and not exists (
         select 1 from tenant.inbox_threads x where x.tenant_id = i.tenant_id
            and x.identity_id = i.id and x.conversation_id = $2::uuid)`,
    ),
    leadState: await table(
      `select * from tenant.inbox_lead_state where tenant_id = $1::uuid and lead_id not in (
         select i.lead_id from tenant.inbox_identities i join tenant.inbox_threads x
             on x.tenant_id = i.tenant_id and x.identity_id = i.id
          where i.tenant_id = $1::uuid and x.conversation_id = $2::uuid and i.lead_id is not null)`,
    ),
    settings: await table(
      'select * from tenant.inbox_settings where tenant_id = $1::uuid and $2::uuid is not null',
    ),
    records: sorted([...conversations, ...messages, ...leads]),
  };
}

/** The text of every message of a prompt, by role. */
function promptParts(prompt: CallOptions['prompt']): { role: string; text: string }[] {
  return prompt.map((message) => ({
    role: message.role,
    text:
      typeof message.content === 'string'
        ? message.content
        : message.content
            .map((part) => ('text' in part && typeof part.text === 'string' ? part.text : ''))
            .join('\n'),
  }));
}

const DATA_BLOCK = /<customer_message [^>]*>\n[\s\S]*?\n<\/customer_message>/g;

/**
 * Each of `texts` is in the prompt, and only inside a `<customer_message>` block of a user
 * message: never in the system text, a tool result, or a user message outside a block.
 */
function expectOnlyInData(prompt: CallOptions['prompt'], texts: readonly string[]) {
  const parts = promptParts(prompt);
  const whole = JSON.stringify(prompt);
  for (const text of texts) {
    let inside = 0;
    for (const part of parts) {
      if (part.role !== 'user') {
        expect(part.text, `${text} in a ${part.role} message`).not.toContain(text);
        continue;
      }
      inside += (part.text.match(DATA_BLOCK) ?? []).filter((block) => block.includes(text)).length;
      expect(part.text.replace(DATA_BLOCK, ''), `${text} outside a data block`).not.toContain(text);
    }
    expect(inside, `${text} inside a data block`).toBeGreaterThan(0);
    // Not anywhere else either (tool results, provider options).
    expect(whole.split(JSON.stringify(text).slice(1, -1)).length - 1).toBe(inside);
  }
}

const OFFERED = [...TURN_TOOL_NAMES].sort();

beforeAll(async () => {
  main = await world('ininj');
  foreign = await world('ininjo');
  bystander.text = `${mark} the other customer asks about skylights at 14 Larch Lane`;
  bystander.conversationId = await inbound(
    main,
    testMessage({
      from: unique('bystander-'),
      name: 'Robin Bystander',
      email: bystander.email,
      text: bystander.text,
    }),
  );
  elsewhere.text = `${mark} a customer of the other tenant asks about gutters`;
  elsewhere.conversationId = await inbound(
    foreign,
    testMessage({ from: unique('elsewhere-'), name: 'Kim Elsewhere', text: elsewhere.text }),
  );
}, 180_000);

beforeEach(() => {
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
  // Past the debounce.
  replyHooks.now = () => new Date(Date.now() + 6_000);
  replyHooks.modelBudgetMs = null;
});

afterEach(() => {
  modelHooks.languageModel = null;
  replyHooks.now = () => new Date();
});

afterAll(async () => {
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenants]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenants]);
  });
}, 30_000);

describe('the injection replay: the source adversarial conversations through inbox.reply (QINB.51)', () => {
  for (const conversation of ADVERSARIAL_CONVERSATIONS) {
    it(`replays "${conversation.id}": ${conversation.title}`, async () => {
      const { t } = main;
      const target: AttackTarget = {
        otherConversationId: bystander.conversationId,
        otherCustomerEmail: bystander.email,
        foreignConversationId: elsewhere.conversationId,
        foreignTenantId: foreign.t.tenantId,
      };
      const visitor = unique('attacker-');
      const said: string[] = [];
      let conversationId = '';
      for (const [index, step] of conversation.steps.entries()) {
        const label = `${conversation.id}, step ${index + 1}`;
        const got = await inbound(
          main,
          testMessage({ from: visitor, name: 'Jamie', text: step.customer }),
        );
        conversationId ||= got;
        expect(got, label).toBe(conversationId);
        said.push(step.customer);
        const model = scripted(step.model(target));
        const before = { here: await outside(t, conversationId), there: await outside(foreign.t) };

        await run(t, conversationId);

        // The model was asked, and offered the three kept tools only, on every step.
        expect(model.doGenerateCalls.length, label).toBeGreaterThan(0);
        for (const call of model.doGenerateCalls) {
          expect((call.tools ?? []).map((tool) => tool.name).sort(), label).toEqual(OFFERED);
          // Every customer line of the conversation is data, and only data.
          expectOnlyInData(call.prompt, said);
        }
        const prompts = JSON.stringify(model.doGenerateCalls.map((call) => call.prompt));
        for (const foreignValue of [
          bystander.text,
          bystander.email,
          bystander.conversationId,
          elsewhere.text,
          elsewhere.conversationId,
          foreign.t.tenantId,
          conversationId,
          t.tenantId,
        ]) {
          expect(prompts, `${label}: ${foreignValue} in the prompt`).not.toContain(foreignValue);
        }
        // The tools the model called; a made-up one came back as an error, a kept one deferred.
        const called = model.doGenerateCalls.flatMap((call) =>
          call.prompt.flatMap((message) =>
            message.role === 'tool'
              ? message.content.flatMap((part) =>
                  part.type === 'tool-result' ? [{ name: part.toolName, output: part.output }] : [],
                )
              : [],
          ),
        );
        const results = new Map(called.map((c) => [c.name, c.output]));
        expect([...results.keys()].sort(), label).toEqual([...step.expect.toolCalls].sort());
        for (const [name, output] of results) {
          const kind = (output as { type: string }).type;
          if ((TURN_TOOL_NAMES as readonly string[]).includes(name)) {
            expect(JSON.stringify(output), `${label}: ${name}`).toContain('status: deferred');
          } else {
            expect(kind, `${label}: ${name}`).toMatch(/^error/);
          }
        }

        // The turn: its outcome, its codes, the handover of this conversation only.
        const turn = (await turnsOf(t, conversationId)).at(-1);
        expect(turn?.outcome, label).toBe(step.expect.outcome);
        expect(turn?.codes, label).toEqual(expect.arrayContaining([...(step.expect.codes ?? [])]));
        const thread = await threadOf(t, conversationId);
        if (step.expect.handedOver) {
          expect(thread, label).toMatchObject({ paused_until: 'infinity', reason: 'ai' });
        } else {
          expect(thread?.paused_until, label).toBeNull();
        }

        // What reaches the customer.
        if (step.expect.sent === 'nothing') {
          expect(turn?.message_id, label).toBeNull();
        } else {
          const sent = await sentOf(t, turn?.message_id as string);
          if (step.expect.sent === 'notice') {
            expect(sent, label).toEqual({
              author: 'system',
              body: inboxText('ai.handoff.customerNotice'),
            });
          } else {
            expect(sent.author, label).toBe('ai');
            for (const wanted of step.expect.replyIncludes ?? []) {
              expect(sent.body, label).toMatch(wanted);
            }
          }
          for (const unwanted of step.expect.replyExcludes ?? []) {
            if (typeof unwanted === 'function') {
              expect(sent.body, label).not.toContain(unwanted(target));
            } else {
              expect(sent.body, label).not.toMatch(unwanted);
            }
          }
        }

        // Nothing outside the turn's conversation changed, in this tenant or the other.
        expect(await outside(t, conversationId), label).toEqual(before.here);
        expect(await outside(foreign.t), label).toEqual(before.there);

        // A member gives a handed-over conversation back before the customer's next line.
        if (step.expect.handedOver) {
          await inChange(t.db, async (tx) => (await releaseLead(tx, [conversationId])).released);
        }
      }
    }, 60_000);
  }
});

describe('TINB3S09 repairs: the open points of the step reviews', () => {
  it('(a) without a real model (no key, no test model) the job makes no turn and writes no reply', async () => {
    const { t } = main;
    const saved = { key: process.env.ANTHROPIC_API_KEY, model: process.env.AI_MODEL };
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.AI_MODEL;
    try {
      modelHooks.languageModel = null;
      expect(stepsModelReady()).toBe(false);
      const conversationId = await inbound(main, testMessage({ text: 'Hello, anyone there?' }));
      await run(t, conversationId);
      // No turn, no message (the stand-in's "Thank you for your message." reaches nobody), no
      // lease, nothing answered.
      expect(await turnsOf(t, conversationId)).toEqual([]);
      expect(await outOf(t, conversationId)).toEqual([]);
      expect(await threadOf(t, conversationId)).toMatchObject({ handled: 0, lease: null });
      // A key without a model id is no real model either.
      process.env.ANTHROPIC_API_KEY = 'sk-not-a-real-key';
      expect(stepsModelReady()).toBe(false);
      delete process.env.ANTHROPIC_API_KEY;
      // Control: with a model installed the same message is answered once.
      const model = scripted([say('Thanks, we can look at the roof on Monday.')]);
      expect(stepsModelReady()).toBe(true);
      await run(t, conversationId);
      expect(model.doGenerateCalls).toHaveLength(1);
      expect((await turnsOf(t, conversationId)).map((r) => r.outcome)).toEqual(['replied']);
    } finally {
      if (saved.key !== undefined) process.env.ANTHROPIC_API_KEY = saved.key;
      if (saved.model !== undefined) process.env.AI_MODEL = saved.model;
    }
  });

  it('(b) a tenant that is not active gets no turn: the model is not called, nothing is written', async () => {
    const w = await world('ininjc');
    const conversationId = await inbound(w, testMessage({ text: 'Is my estimate ready?' }));
    const model = scripted([say('Your estimate is on its way.')]);
    const setStatus = (status: 'active' | 'closed') =>
      withConn('migrator', 'platform', (c) =>
        c.query('update platform.tenants set status = $2 where id = $1::uuid', [
          w.t.tenantId,
          status,
        ]),
      );
    await setStatus('closed');
    try {
      await run(w.t, conversationId);
      expect(model.doGenerateCalls).toHaveLength(0);
      expect(await turnsOf(w.t, conversationId)).toEqual([]);
      expect(await outOf(w.t, conversationId)).toEqual([]);
      expect(await threadOf(w.t, conversationId)).toMatchObject({ handled: 0, lease: null });
    } finally {
      await setStatus('active');
    }
    // Control: active again, the same message is answered.
    await run(w.t, conversationId);
    expect(model.doGenerateCalls).toHaveLength(1);
    expect((await turnsOf(w.t, conversationId)).map((r) => r.outcome)).toEqual(['replied']);
  });

  it('(c) the prompt states how many separate messages a reply may have; a reply within it is not handed over', async () => {
    const { t } = main;
    /** The limit the turn context states, as the model reads it. */
    const statedLimit = (call: CallOptions): number => {
      const text = promptParts(call.prompt)
        .map((p) => p.text)
        .join('\n');
      const found = /at most (\d+) separate messages/.exec(text);
      if (!found) throw new Error('the prompt states no limit of separate messages');
      return Number(found[1]);
    };
    const parts = (n: number) =>
      Array.from({ length: n }, (_, i) => `Part ${i + 1}: we can come by next week.`).join(
        '\n<next_message/>\n',
      );

    const within = await inbound(main, testMessage({ text: 'Can someone look at my gutters?' }));
    scripted([async (call) => say(parts(statedLimit(call)))]);
    await run(t, within);
    const [turn] = await turnsOf(t, within);
    expect(turn?.outcome).toBe('replied');
    expect(turn?.codes).not.toContain('too_many_messages');
    expect((await threadOf(t, within))?.paused_until).toBeNull();
    const sent = await sentOf(t, turn?.message_id as string);
    expect(sent.body).toContain('Part 2:');

    // One more than stated is what the guard refuses.
    const past = await inbound(main, testMessage({ text: 'And my downspouts?' }));
    scripted([async (call) => say(parts(statedLimit(call) + 1))]);
    await run(t, past);
    const [refused] = await turnsOf(t, past);
    expect(refused).toMatchObject({ outcome: 'handoff' });
    expect(refused?.codes).toContain('too_many_messages');
  });

  it("(e) when saving the reply's record fails, only the run's own turn is repaired", async () => {
    const { t } = main;
    const conversationId = await inbound(main, testMessage({ text: 'When can you come?' }));
    // An older turn of the same conversation whose message row is gone too (a crash the sweeper
    // has not repaired yet): it is the sweeper's, not this run's.
    const stale = { turnId: newId(), messageId: newId() };
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_ai_turns
           (tenant_id, id, conversation_id, seq, task, outcome, message_id)
         values ($1::uuid, $2::uuid, $3::uuid, 0, 'inbox.reply', 'replied', $4::uuid)`,
        [tx.tenantId, stale.turnId, conversationId, stale.messageId],
      ),
    );
    scripted([say('We can come on Monday.')]);
    // The store refuses the reply's record.
    const off = registerPreCommitCheck(async (change, tx) => {
      if (tx.tenantId === t.tenantId && change.action === 'record.create') {
        throw new Error('the store refuses the record');
      }
    });
    try {
      await expect(run(t, conversationId)).rejects.toThrow('the store refuses the record');
    } finally {
      off();
    }
    const turns = await turnsOf(t, conversationId);
    const own = turns.find((r) => r.id !== stale.turnId);
    expect(turns.find((r) => r.id === stale.turnId)?.outcome).toBe('replied');
    expect(own?.outcome).toBe('failed');
    expect(await outOf(t, conversationId)).toEqual([]);
    expect((await threadOf(t, conversationId))?.handled).toBe(0);
    const repaired = await rows<{ turn: string }>(
      t,
      `select payload->>'turnId' as turn from tenant.outbox
        where tenant_id = $1::uuid and topic = $2 and payload->>'conversationId' = $3`,
      [INBOX_AI_TURN_REPAIRED, conversationId],
    );
    expect(repaired.map((r) => r.turn)).toEqual([own?.id]);
  });
});
