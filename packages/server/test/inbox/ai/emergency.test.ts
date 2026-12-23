// Emergencies in the inbox's AI replies (TINB4S06b): after hours the model is asked too, an
// emergency (`handoff_to_human` with urgency `high`) is answered and handed over as in office
// hours, and without one the customer gets what the business set and nothing the model wrote; in an
// emergency the safety sentence is read first and the AI disclosure directly after it. Through the
// real reply job with a scripted model, as in `reply.test.ts`; the guard cases call `guardReply`.
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { setUserRoles } from '@erp/permissions/server';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { modelHooks } from '../../../src/adapters/model.ts';
import { addOrganizationMember, findOrCreateUser } from '../../../src/auth/index.ts';
import {
  type GuardContext,
  type GuardRules,
  guardReply,
} from '../../../src/inbox/ai/guard/guard.ts';
import { inboxModelHooks } from '../../../src/inbox/ai/model.ts';
import { replyHooks } from '../../../src/inbox/ai/reply/claim.ts';
import { INBOX_REPLY_JOB, runReply } from '../../../src/inbox/ai/reply/job.ts';
import { MemoryTestTransport } from '../../../src/inbox/channels/test/transport.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../../src/inbox/ingest.ts';
import { sendHooks } from '../../../src/inbox/send/job.ts';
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
import { sameHoursOn, TEST_BUSINESS, type TestInputOptions, testInput } from './fixtures.ts';

type GenerateResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
type Step = GenerateResult | (() => Promise<GenerateResult>);

const step = (
  content: GenerateResult['content'],
  unified: 'stop' | 'tool-calls',
): GenerateResult => ({
  content,
  finishReason: { unified, raw: unified },
  usage: {
    inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 5, text: 5, reasoning: 0 },
  },
  warnings: [],
});
const says = (text: string) => step([{ type: 'text', text }], 'stop');
const calls = (toolName: string, input: unknown) =>
  step(
    [{ type: 'tool-call', toolCallId: newId(), toolName, input: JSON.stringify(input) }],
    'tool-calls',
  );
const handsOver = (urgency: 'normal' | 'high') =>
  calls('handoff_to_human', { reason: 'Gas smell in the house.', urgency });
const fails = async (): Promise<GenerateResult> => {
  throw new Error('the provider is down');
};

function scripted(...steps: Step[]): MockLanguageModelV4 {
  let at = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      const next = steps[Math.min(at, steps.length - 1)] as Step;
      at += 1;
      return typeof next === 'function' ? next() : next;
    },
  });
  modelHooks.languageModel = model;
  return model;
}

const GAS = 'I smell gas in my kitchen!!';
const SAFETY = 'Leave the house now and call your gas company from outside.';
const DISCLOSURE = "I'm Alex, the virtual assistant for Summit Roofing Co.";
const REST = 'A person on our team has been told.';
const NOTICE = inboxText('ai.handoff.customerNotice');
const CLOSING = 'The office is closed right now';
/** The fixed notice when the model cannot answer (TINB4S06d; `cannot-answer.test.ts`). */
const UNANSWERED = inboxText('ai.cannotAnswer.notice', {
  safety: inboxText('ai.cannotAnswer.safety', { number: inboxText('ai.cannotAnswer.numberLocal') }),
});

/** The CRM template's role `admin`: reads and updates every conversation. */
const ADMIN_ROLE = '0190f200-0000-7000-8000-000000002001';

let t: InboxTenant;
let channel: StageChannel;
let member: string;
let transport: MemoryTestTransport;
let limit: number | undefined;

beforeAll(async () => {
  t = await inboxTenant('inurgent');
  await grantFeatures(t.tenantId, ['inbox.core', 'inbox.ai.reply', 'notifications.inbox']);
  channel = await addChannel(t, 'test');
  member = await findOrCreateUser(`${unique('m')}@inbox-emergency.test`);
  await addOrganizationMember(t.tenantId, member);
  await setUserRoles(t.db, { userId: null, staffId: null, requestId: 'emergency-test' }, member, [
    ADMIN_ROLE,
  ]);
});

beforeEach(() => {
  transport = new MemoryTestTransport();
  sendHooks.testTransport = transport;
  limit = undefined;
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = {
    get: async () =>
      ({ limits: limit === undefined ? {} : { aiRequests: limit } }) as unknown as TenantState,
  };
  // Past the debounce.
  replyHooks.now = () => new Date(Date.now() + 6_000);
});

afterEach(() => {
  modelHooks.languageModel = null;
  sendHooks.testTransport = null;
  replyHooks.now = () => new Date();
});

afterAll(async () => {
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]);
  });
});

/** The business is closed all week, in `mode`; the channel in `aiMode`. */
async function closed(mode: 'silent' | 'auto_reply' | 'normal', aiMode: 'auto' | 'draft' = 'auto') {
  const ai = {
    enabled: true,
    business: TEST_BUSINESS,
    hours: {
      weekly: sameHoursOn([], '09:00', '17:00'),
      usFederalHolidays: false,
      afterHoursMode: mode,
    },
  };
  await inChange(t.db, async (tx) => {
    await tx.query(
      `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set ai = excluded.ai`,
      [tx.tenantId, JSON.stringify(ai)],
    );
    await tx.query(
      'update tenant.inbox_channels set ai_mode = $3 where tenant_id = $1::uuid and id = $2::uuid',
      [tx.tenantId, channel.id, aiMode],
    );
  });
}

/** A customer message, staged and stored by the ingest; its conversation. */
async function inbound(text: string, from = unique('visitor-')): Promise<string> {
  const { messageId } = await stageInbound(t.db, channel, testMessage({ from, text }));
  await ingestStaged(jobContext(t, messageId));
  return (await messageRow(t, messageId))?.conversation_id as string;
}

/** One run of the reply job for the conversation's stored event. */
function run(conversationId: string, lastAttempt = false) {
  const eventId = newId();
  const ctx: JobContext = {
    job: INBOX_REPLY_JOB,
    tenantId: t.tenantId,
    attempt: lastAttempt ? 3 : 1,
    lastAttempt,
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
  };
  return runReply(ctx);
}

/** What the conversation came to: its turns, outbound messages, hold and staff notices. */
async function stateOf(conversationId: string) {
  const [thread] = await rows<{ handled: number; lease: string | null; paused: string | null }>(
    t,
    `select handled_through_seq as handled, reply_lease_until::text as lease,
            ai_paused_until::text as paused
       from tenant.inbox_threads where tenant_id = $1::uuid and conversation_id = $2::uuid`,
    [conversationId],
  );
  const turns = await rows<{ outcome: string; codes: string[]; model: string | null }>(
    t,
    `select outcome, guard_codes as codes, model from tenant.inbox_ai_turns
      where tenant_id = $1::uuid and conversation_id = $2::uuid order by created_at, id`,
    [conversationId],
  );
  const states = await rows<{ id: string; state: string }>(
    t,
    `select message_id as id, state from tenant.inbox_messages
      where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'
      order by created_at, message_id`,
    [conversationId],
  );
  const records = await recordsOf(t, 'inbox_message');
  const out = states.map(({ id, state }) => {
    const record = records.find((r) => r.id === id);
    return {
      state,
      author: fieldValue(t, 'inbox_message', record, 'author'),
      body: String(fieldValue(t, 'inbox_message', record, 'body')),
    };
  });
  const told = await rows<{ user_id: string }>(
    t,
    `select user_id from tenant.notifications
      where tenant_id = $1::uuid and kind = 'inbox.handoff' and record_id = $2::uuid`,
    [conversationId],
  );
  return {
    handled: thread?.handled,
    lease: thread?.lease,
    paused: thread?.paused,
    turns,
    outcomes: turns.map((turn) => turn.outcome),
    out,
    told: told.map((n) => n.user_id),
  };
}

/** The conversation is handed over with its notice to staff, answered, and its lease given back. */
const HANDED_OVER = () =>
  ({ handled: 1, lease: null, paused: 'infinity', outcomes: ['handoff'], told: [member] }) as const;

describe('an emergency outside office hours', () => {
  for (const mode of ['silent', 'auto_reply'] as const) {
    it(`${mode}: the reply goes out, safety first, and the conversation is handed over as in office hours`, async () => {
      const seen = [];
      for (const setting of [mode, 'normal'] as const) {
        await closed(setting);
        const model = scripted(handsOver('high'), says(`${SAFETY} ${REST}`));
        const conversationId = await inbound(GAS);
        await run(conversationId);
        expect(model.doGenerateCalls).toHaveLength(2); // one turn: the tool, then the text
        seen.push(await stateOf(conversationId));
      }
      expect(seen[0]).toMatchObject({
        ...HANDED_OVER(),
        out: [{ state: 'queued', author: 'ai', body: `${SAFETY} ${DISCLOSURE} ${REST}` }],
      });
      // The same turn under a mode that replies at any hour ends the same.
      expect(seen[0]).toEqual(seen[1]);
    });
  }

  it('a second message of the closed period that is an emergency is answered', async () => {
    await closed('auto_reply');
    const from = unique('visitor-');
    scripted(says('We open on Monday.'));
    const conversationId = await inbound('Are you open?', from);
    await run(conversationId);
    await inbound('Hello again', from);
    await run(conversationId);
    expect((await stateOf(conversationId)).outcomes).toEqual(['after_hours', 'silent']);

    scripted(handsOver('high'), says(SAFETY));
    await inbound(GAS, from);
    await run(conversationId);
    const state = await stateOf(conversationId);
    expect(state).toMatchObject({
      handled: 3,
      paused: 'infinity',
      outcomes: ['after_hours', 'silent', 'handoff'],
      told: [member],
    });
    expect(state.out.map((m) => m.body)).toEqual([expect.stringContaining(CLOSING), SAFETY]);
  });

  it('a reply the guard refuses is handed over with the notice, not the closing message', async () => {
    await closed('auto_reply');
    scripted(handsOver('high'), says(`${SAFETY} The visit costs $9,450.`));
    const conversationId = await inbound(GAS);
    await run(conversationId);
    const state = await stateOf(conversationId);
    expect(state).toMatchObject({
      ...HANDED_OVER(),
      out: [{ state: 'queued', author: 'system', body: NOTICE }],
    });
    expect(state.turns[0]?.codes).toEqual(['price_not_allowed']);
  });

  it.each(['', '<no_reply/>', '<after_hours_message/>'])(
    'an emergency with the text "%s" is handed over with the notice, never silence or the closing message',
    async (text) => {
      await closed('silent');
      scripted(handsOver('high'), says(text));
      const conversationId = await inbound(GAS);
      await run(conversationId);
      expect(await stateOf(conversationId)).toMatchObject({
        ...HANDED_OVER(),
        out: [{ author: 'system', body: NOTICE }],
      });
    },
  );

  it('urgency raised in a second call of the tool counts', async () => {
    await closed('silent');
    scripted(handsOver('normal'), handsOver('high'), says(SAFETY));
    const conversationId = await inbound(GAS);
    await run(conversationId);
    expect(await stateOf(conversationId)).toMatchObject({
      ...HANDED_OVER(),
      out: [{ author: 'ai', body: `${SAFETY} ${DISCLOSURE}` }],
    });
  });

  it('a call that breaks off after the emergency was named hands over at once', async () => {
    await closed('auto_reply');
    scripted(handsOver('high'), fails);
    const conversationId = await inbound(GAS);
    await run(conversationId);
    expect(await stateOf(conversationId)).toMatchObject({
      ...HANDED_OVER(),
      out: [{ author: 'system', body: NOTICE }],
    });
  });

  it('also when the call that breaks off had raised the urgency in a second call of the tool', async () => {
    await closed('silent');
    scripted(handsOver('normal'), handsOver('high'), fails);
    const conversationId = await inbound(GAS);
    await run(conversationId, true);
    expect(await stateOf(conversationId)).toMatchObject({
      ...HANDED_OVER(),
      out: [{ author: 'system', body: NOTICE }],
    });
  });

  it('draft mode: the reply is a draft for a member, who is told; a refused one leaves none', async () => {
    await closed('silent', 'draft');
    scripted(handsOver('high'), says(SAFETY));
    const drafted = await inbound(GAS);
    await run(drafted);
    expect(await stateOf(drafted)).toMatchObject({
      ...HANDED_OVER(),
      out: [{ state: 'draft', author: 'ai', body: `${SAFETY} ${DISCLOSURE}` }],
    });
    scripted(handsOver('high'), says('The visit costs $9,450.'));
    const refused = await inbound(GAS);
    await run(refused);
    expect(await stateOf(refused)).toMatchObject({ ...HANDED_OVER(), out: [] });
  });

  it('a conversation held by a member stays silent, and the model is not asked', async () => {
    await closed('auto_reply');
    const model = scripted(handsOver('high'), says(SAFETY));
    const conversationId = await inbound(GAS);
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_threads
            set ai_paused_until = now() + interval '1 hour', ai_paused_reason = 'member'
          where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [tx.tenantId, conversationId],
      ),
    );
    await run(conversationId);
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(await stateOf(conversationId)).toMatchObject({ handled: 0, outcomes: [], out: [] });
  });
});

describe('no emergency outside office hours: what the business set, to the letter', () => {
  const answers: [string, Step[]][] = [
    ['a plain reply', [says('We can come on Monday.')]],
    ['a handover of normal urgency', [handsOver('normal'), says('A person will call you.')]],
    [
      'a customer who is not a fit',
      [calls('mark_not_a_fit', { reason: 'Sells software.', category: 'spam' }), says('Goodbye.')],
    ],
    [
      'an end that stops the replies',
      [calls('end_conversation', { reason: 'Abuse.', disposition: 'stop_replying' }), says('Bye.')],
    ],
    ['a reply the guard would refuse', [says('A new roof costs $9,450.')]],
  ];

  it.each(answers)('silent: nothing of %s gets out', async (_name, steps) => {
    await closed('silent');
    const model = scripted(...steps);
    const conversationId = await inbound('How much is a roof?');
    await run(conversationId);
    expect(model.doGenerateCalls).toHaveLength(steps.length);
    const state = await stateOf(conversationId);
    expect(state).toMatchObject({ handled: 0, lease: null, paused: null, out: [], told: [] });
    // The turn is recorded with the model that was asked, without a code of the guard.
    expect(state.turns).toEqual([{ outcome: 'silent', codes: [], model: 'mock-model-id' }]);
    expect(transport.signals.map((s) => s.type)).toEqual(['read']);
  });

  it.each(answers)('auto reply: only the closing message, nothing of %s', async (_name, steps) => {
    await closed('auto_reply');
    scripted(...steps);
    const conversationId = await inbound('How much is a roof?');
    await run(conversationId);
    const state = await stateOf(conversationId);
    expect(state).toMatchObject({ handled: 1, lease: null, paused: null, told: [] });
    expect(state.outcomes).toEqual(['after_hours']);
    expect(state.out).toHaveLength(1);
    const [message] = state.out;
    expect(message).toMatchObject({ state: 'queued', author: 'ai' });
    expect(message?.body).toContain(CLOSING);
    for (const said of ['Monday', 'person will call', 'bye', 'Bye', '9,450']) {
      expect(message?.body).not.toContain(said);
    }
  });

  it('a later run for the same messages does not ask the model again; a new message does', async () => {
    await closed('silent');
    const model = scripted(says('We can come on Monday.'));
    const from = unique('visitor-');
    const conversationId = await inbound('Are you open?', from);
    await run(conversationId);
    await run(conversationId);
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(await stateOf(conversationId)).toMatchObject({ handled: 0, outcomes: ['silent'] });
    await inbound('Hello?', from);
    await run(conversationId);
    expect(model.doGenerateCalls).toHaveLength(2);
    expect((await stateOf(conversationId)).outcomes).toEqual(['silent', 'silent']);

    // Asked already, and the business now sends its closing message: it is sent without a call.
    await closed('auto_reply');
    await run(conversationId);
    expect(model.doGenerateCalls).toHaveLength(2);
    expect((await stateOf(conversationId)).out).toMatchObject([{ author: 'ai' }]);
  });
});

describe('the model cannot be asked outside office hours: the fixed result', () => {
  it('daily limit used up', async () => {
    limit = 0;
    const model = scripted(handsOver('high'), says(SAFETY));
    await closed('auto_reply');
    const noticed = await inbound(GAS);
    await run(noticed);
    const sent = await stateOf(noticed);
    expect(sent).toMatchObject({ handled: 0, lease: null, paused: null });
    expect(sent.outcomes).toEqual(['after_hours']);
    expect(sent.out.map((m) => m.body)).toEqual([expect.stringContaining(CLOSING)]);

    await closed('silent');
    const quiet = await inbound(GAS);
    await run(quiet);
    expect(await stateOf(quiet)).toMatchObject({
      handled: 0,
      lease: null,
      outcomes: ['silent'],
      out: [{ author: 'system', body: UNANSWERED }],
    });
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it('the call fails: tried again, and on the last attempt the fixed result instead of an error', async () => {
    for (const mode of ['auto_reply', 'silent'] as const) {
      await closed(mode);
      scripted(fails);
      const conversationId = await inbound(GAS);
      await expect(run(conversationId)).rejects.toThrow('the provider is down');
      expect(await stateOf(conversationId)).toMatchObject({
        handled: 0,
        lease: null,
        outcomes: [],
        out: [],
      });
      await run(conversationId, true);
      const state = await stateOf(conversationId);
      expect(state).toMatchObject({ lease: null, paused: null });
      if (mode === 'silent') {
        expect(state).toMatchObject({
          handled: 0,
          outcomes: ['silent'],
          out: [{ author: 'system', body: UNANSWERED }],
        });
      } else {
        expect(state).toMatchObject({ handled: 0, outcomes: ['after_hours'] });
        expect(state.out.map((m) => m.body)).toEqual([expect.stringContaining(CLOSING)]);
      }
    }
  });

  it('a silent turn that could not reach the model does not keep a later run from asking', async () => {
    await closed('silent');
    // The limit, then a failed last attempt: silent, recorded once, and no model answered.
    limit = 0;
    scripted(handsOver('high'), says(SAFETY));
    const conversationId = await inbound(GAS);
    await run(conversationId);
    limit = undefined;
    scripted(fails);
    await run(conversationId, true);
    expect(await stateOf(conversationId)).toMatchObject({ handled: 0, outcomes: ['silent'] });
    // A later run for the same message (a second event of it) finds the emergency.
    scripted(handsOver('high'), says(SAFETY));
    await run(conversationId);
    expect(await stateOf(conversationId)).toMatchObject({
      handled: 1,
      paused: 'infinity',
      outcomes: ['silent', 'handoff'],
      out: [
        { author: 'system', body: UNANSWERED },
        { author: 'ai', body: `${SAFETY} ${DISCLOSURE}` },
      ],
      told: [member],
    });

    // Without an emergency its answer is recorded, so the model is asked once and no more.
    scripted(fails);
    const quiet = await inbound('Are you open?');
    await run(quiet, true);
    const model = scripted(says('We can come on Monday.'));
    await run(quiet);
    await run(quiet);
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(await stateOf(quiet)).toMatchObject({
      handled: 0,
      lease: null,
      outcomes: ['silent', 'silent'],
      out: [{ author: 'system', body: UNANSWERED }],
    });
  });

  it('a later attempt that reaches the model answers the emergency', async () => {
    await closed('silent');
    scripted(fails);
    const conversationId = await inbound(GAS);
    await expect(run(conversationId)).rejects.toThrow();
    scripted(handsOver('high'), says(SAFETY));
    await run(conversationId, true);
    expect(await stateOf(conversationId)).toMatchObject(HANDED_OVER());
  });
});

describe('the guard in an emergency: safety first, the disclosure directly after it', () => {
  function guarded(
    messages: string | string[],
    options: TestInputOptions & { rules?: Partial<GuardRules>; emergency?: boolean } = {},
  ) {
    const { rules, emergency = true, ...input } = options;
    const context: GuardContext = { input: testInput(input), rules, emergency };
    const result = guardReply([messages].flat().join('\n<next_message/>\n'), context);
    if (!result.ok) return result;
    return result.reply.kind === 'messages'
      ? { messages: result.reply.messages, codes: result.codes }
      : result.reply;
  }
  const added = (...messages: string[]) => ({ messages, codes: ['disclosure_added'] });
  const kept = (...messages: string[]) => ({ messages, codes: [] });

  it('a missing disclosure goes directly behind the first sentence, in the same message', () => {
    expect(guarded(`${SAFETY} ${REST}`)).toEqual(added(`${SAFETY} ${DISCLOSURE} ${REST}`));
    expect(guarded(`Get out!\n${REST}`)).toEqual(added(`Get out! ${DISCLOSURE}\n${REST}`));
    expect(guarded([SAFETY, REST])).toEqual(added(`${SAFETY} ${DISCLOSURE}`, REST));
  });

  it('one sentence only: behind it', () => {
    expect(guarded(SAFETY)).toEqual(added(`${SAFETY} ${DISCLOSURE}`));
  });

  it('one already behind the safety sentence stays where the model wrote it', () => {
    for (const reply of [
      `${SAFETY} ${DISCLOSURE} ${REST}`,
      `${SAFETY} ${REST} ${DISCLOSURE}`,
      `${SAFETY}\n\ni’m Alex, the\nvirtual assistant for Summit Roofing Co.`,
    ]) {
      expect(guarded(reply)).toEqual(kept(reply));
    }
    expect(guarded([SAFETY, `${DISCLOSURE} ${REST}`])).toEqual(
      kept(SAFETY, `${DISCLOSURE} ${REST}`),
    );
  });

  it('one written in front is moved behind the safety sentence, and is there once', () => {
    const wanted = added(`${SAFETY} ${DISCLOSURE} ${REST}`);
    expect(guarded(`${DISCLOSURE} ${SAFETY} ${REST}`)).toEqual(wanted);
    expect(guarded(`${DISCLOSURE}\n\n${SAFETY} ${REST}`)).toEqual(wanted);
    expect(guarded([DISCLOSURE, `${SAFETY} ${REST}`])).toEqual(wanted);
    expect(guarded(`i’m alex, the virtual  assistant for Summit Roofing Co. ${SAFETY}`)).toEqual(
      added(`${SAFETY} ${DISCLOSURE}`),
    );
    // Written twice: the one behind is enough.
    expect(guarded(`${DISCLOSURE} ${SAFETY} ${DISCLOSURE}`)).toEqual(
      added(`${SAFETY} ${DISCLOSURE}`),
    );
  });

  it('one written in front of a short call that reads like a greeting is moved too', () => {
    expect(guarded(`${DISCLOSURE} Hey get out of the house now!`)).toEqual(
      added(`Hey get out of the house now!\n\n${DISCLOSURE}`),
    );
  });

  it('a wording without a closing mark leaves no loose punctuation in front', () => {
    const settings = {
      persona: { aiDisclosureWording: 'This is {{bot_name}}, an AI assistant' },
    };
    const wording = 'This is Alex, an AI assistant';
    for (const mark of ['.', ':', ',', '!']) {
      expect(guarded(`${wording}${mark} ${SAFETY} ${REST}`, { settings })).toEqual(
        added(`${SAFETY} ${wording}\n\n${REST}`),
      );
    }
  });

  it('a greeting is not taken for the safety sentence', () => {
    expect(guarded(`Hi! ${DISCLOSURE} ${SAFETY}`)).toEqual(added(`Hi! ${SAFETY} ${DISCLOSURE}`));
    expect(guarded(`Hi Dana,\n\n${SAFETY} ${REST}`, { channel: 'email' })).toEqual(
      added(`Hi Dana,\n\n${SAFETY} ${DISCLOSURE} ${REST}`),
    );
    expect(guarded(['Hi Dana!', SAFETY])).toEqual(added('Hi Dana!', `${SAFETY} ${DISCLOSURE}`));
    expect(guarded(`Stop! ${SAFETY} ${REST}`)).toEqual(
      added(`Stop! ${SAFETY} ${DISCLOSURE} ${REST}`),
    );
  });

  it('a first sentence that cannot be told apart safely: behind the first paragraph', () => {
    for (const first of [
      'Call Summit Gas Co. from outside and stay there.',
      'Leave through the St. James door. Stay outside.',
      'Do this now:\n1. Leave the house.\n2. Call the gas company.',
      'Do this now:\n\n1. Leave the house.\n2. Call the gas company.',
      'Get everyone out now',
    ]) {
      expect(guarded(`${first}\n\n${REST}`)).toEqual(added(`${first}\n\n${DISCLOSURE}\n\n${REST}`));
      expect(guarded(first)).toEqual(added(`${first}\n\n${DISCLOSURE}`));
    }
  });

  it('a reply that is only the disclosure keeps it', () => {
    expect(guarded(DISCLOSURE)).toEqual(kept(DISCLOSURE));
  });

  it('no disclosure is due: the reply is as the model wrote it', () => {
    expect(guarded(`${SAFETY} ${REST}`, { firstReply: false })).toEqual(kept(`${SAFETY} ${REST}`));
  });

  it('a missing opening message is left out', () => {
    const rules = { openingMessage: 'Hi from {{business_name}}!' };
    expect(guarded(`${SAFETY} ${REST}`, { rules })).toEqual(
      added(`${SAFETY} ${DISCLOSURE} ${REST}`),
    );
  });

  it('not an emergency: opening message, disclosure, reply, as before', () => {
    const rules = { openingMessage: 'Hi from {{business_name}}!' };
    expect(guarded(`${SAFETY} ${REST}`, { emergency: false })).toEqual(
      added(`${DISCLOSURE} ${SAFETY} ${REST}`),
    );
    expect(guarded(`${DISCLOSURE} ${SAFETY}`, { emergency: false })).toEqual(
      kept(`${DISCLOSURE} ${SAFETY}`),
    );
    expect(guarded(REST, { emergency: false, rules })).toEqual({
      messages: [`Hi from Summit Roofing Co.!\n\n${DISCLOSURE} ${REST}`],
      codes: ['opening_added', 'disclosure_added'],
    });
  });

  it('the limit of the channel still holds with the disclosure in it', () => {
    const long = `${SAFETY} ${'Stay outside. '.repeat(65)}`.trim();
    expect(long.length).toBeGreaterThan(1000 - DISCLOSURE.length);
    expect(long.length).toBeLessThanOrEqual(1000);
    expect(guarded(long, { channel: 'instagram' })).toEqual({ ok: false, codes: ['too_long'] });
  });
});
