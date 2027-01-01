// When the model cannot give the answer a customer is owed (TINB4S06d): the daily AI limit is used
// up, or the call still fails on the job's last attempt. The writer gets one fixed safety notice an
// hour, staff are told why the message stands unanswered, and a later run still answers it. Through
// the real reply job (and the send job, where the notice may be withheld) with a scripted model, as
// in `emergency.test.ts`.
import { AsyncLocalStorage } from 'node:async_hooks';
import { commitChange, type Json, TenantMovingError } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { setUserRoles } from '@erp/permissions/server';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { modelHooks } from '../../../src/adapters/model.ts';
import { countDailyKey } from '../../../src/ai-limit.ts';
import { addOrganizationMember, findOrCreateUser } from '../../../src/auth/index.ts';
import { approveDraft } from '../../../src/inbox/ai/drafts.ts';
import { inboxModelHooks } from '../../../src/inbox/ai/model.ts';
import { readGate, replyHooks } from '../../../src/inbox/ai/reply/claim.ts';
import { INBOX_REPLY_JOB, runReply } from '../../../src/inbox/ai/reply/job.ts';
import { MemoryTestTransport } from '../../../src/inbox/channels/test/transport.ts';
import { pauseLead, releaseLead } from '../../../src/inbox/handoff/locks.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../../src/inbox/ingest.ts';
import { MAX_OUTBOUND_PER_CHANNEL_PER_DAY, WIDGET_AI_SHARE } from '../../../src/inbox/limits.ts';
import { INBOX_SEND_JOB, outboundHooks } from '../../../src/inbox/outbound.ts';
import { type InboxRecords, inboxRecords } from '../../../src/inbox/records.ts';
import { runSend, sendHooks } from '../../../src/inbox/send/job.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import { sweepInbox } from '../../../src/inbox/sweep.ts';
import type { TenantState } from '../../../src/middleware/tenant-state.ts';
import { recipientAccess } from '../../../src/notifications/recipient.ts';
import { renderWithAccess } from '../../../src/notifications/render.ts';
import {
  addChannel,
  fieldValue,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  messageRow,
  rows,
  testMessage,
  unique,
} from '../support.ts';
import { sameHoursOn, TEST_BUSINESS } from './fixtures.ts';

type GenerateResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
type Cause = 'limit' | 'unreachable';
type Mode = 'silent' | 'auto_reply' | 'normal';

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

/** The model answers `text`, after a handover of an emergency when `urgent`. */
function answers(text: string, urgent = false): MockLanguageModelV4 {
  const steps = [step([{ type: 'text', text }], 'stop')];
  if (urgent) {
    const input = JSON.stringify({ reason: 'Gas smell.', urgency: 'high' });
    const call = { toolCallId: newId(), toolName: 'handoff_to_human', input };
    steps.unshift(step([{ type: 'tool-call', ...call }], 'tool-calls'));
  }
  const model = new MockLanguageModelV4({
    doGenerate: async () => (steps.length > 1 ? steps.shift() : steps[0]) as GenerateResult,
  });
  modelHooks.languageModel = model;
  return model;
}

/** The model cannot be reached; `during` runs while the first call is under way. */
function unreachable(during?: () => Promise<unknown>): void {
  let first = during;
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async () => {
      const act = first;
      first = undefined;
      await act?.();
      throw new Error('the provider is down');
    },
  });
}

const GAS = 'I smell gas in my kitchen!!';
const DISCLOSURE = "I'm Alex, the virtual assistant for Summit Roofing Co.";
const CLOSING = 'The office is closed right now';
const LOCAL = 'your local emergency number';
const safety = (number = LOCAL) => `If anyone is in danger right now, call ${number}.`;
const notice = (number = LOCAL) =>
  `Thanks for your message. Our team will answer as soon as they can. ${safety(number)}`;

/** The CRM template's role `admin`: reads and updates every conversation. */
const ADMIN_ROLE = '0190f200-0000-7000-8000-000000002001';
/** A zone in which it is no less than an hour from midnight now, whatever the time. */
const DAYTIME = new Date().getUTCHours() < 12 ? 'Africa/Lagos' : 'Pacific/Honolulu';
const DAYTIME_OFFSET = DAYTIME === 'Africa/Lagos' ? 1 : -10;
const EVERY_DAY = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

let t: InboxTenant;
let channel: StageChannel;
let member: string;
let store: InboxRecords['store'];
let transport: MemoryTestTransport;
let limit: number | undefined;
type Begun = { from: string; conversationId: string; via: StageChannel };
let begun: { chat: Begun; stopped: Begun; left: Begun; full: Begun[]; two: Begun[] };

beforeAll(async () => {
  t = await inboxTenant('incannot');
  await grantFeatures(t.tenantId, ['inbox.core', 'inbox.ai.reply', 'notifications.inbox']);
  channel = await addChannel(t, 'test');
  store = (await inboxRecords(t.tenantId)).store;
  member = await findOrCreateUser(`${unique('m')}@inbox-cannot.test`);
  await addOrganizationMember(t.tenantId, member);
  await setUserRoles(t.db, { userId: null, staffId: null, requestId: 'cannot-test' }, member, [
    ADMIN_ROLE,
  ]);
  let made = 0;
  const make = async () => {
    while (made < WRITERS) {
      made += 1;
      const from = unique('visitor-');
      writers.push({ from, conversationId: await inbound(GAS, from) });
    }
  };
  await Promise.all(Array.from({ length: 8 }, make));
  // The cases that start with more than one message, or on a channel of their own.
  const started = async (texts: string[], via = channel) => {
    const from = unique('visitor-');
    let conversationId = '';
    for (const text of texts) conversationId = await inbound(text, from, via);
    return { from, conversationId, via };
  };
  const [widget, ...full] = await Promise.all([
    addChannel(t, 'widget'),
    addChannel(t, 'test'),
    addChannel(t, 'test'),
  ]);
  const [chat, stopped, left, ...others] = await Promise.all([
    started([GAS], widget),
    started(['STOP']),
    started([GAS, 'STOP']),
    ...full.map((via) => started([GAS], via)),
    started([GAS, 'Hello?']),
    started([GAS, 'Hello?']),
  ]);
  begun = { chat, stopped, left, full: others.slice(0, 2), two: others.slice(2) };
}, 60_000);

beforeEach(() => {
  transport = new MemoryTestTransport();
  sendHooks.testTransport = transport;
  limit = undefined;
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = {
    get: async () => {
      const most = failing.getStore() === 'limit' ? 0 : limit;
      return { limits: most === undefined ? {} : { aiRequests: most } } as unknown as TenantState;
    },
  };
  // Past the debounce.
  replyHooks.now = () => new Date(Date.now() + 6_000);
});

afterEach(() => {
  modelHooks.languageModel = null;
  sendHooks.testTransport = null;
  outboundHooks.afterStep = null;
  replyHooks.now = () => new Date();
});

afterAll(async () => {
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]);
  });
});

/** Open around the clock, closed all week, or open until `closes` (a local time), in `mode`. */
async function office(
  state: 'open' | 'closed' | { closes: string },
  mode: Mode = 'normal',
  options: { aiMode?: 'auto' | 'draft' | 'off'; enabled?: boolean } = {},
) {
  const until = typeof state === 'object' ? state.closes : '23:59';
  const ai = {
    enabled: options.enabled ?? true,
    business: { ...TEST_BUSINESS, timeZone: DAYTIME },
    hours: {
      weekly: sameHoursOn(state === 'closed' ? [] : EVERY_DAY, '00:00', until),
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
    await tx.query('update tenant.inbox_channels set ai_mode = $2 where tenant_id = $1::uuid', [
      tx.tenantId,
      options.aiMode ?? 'auto',
    ]);
  });
}

/**
 * New writers whose first message (`GAS`) is stored, made side by side before the tests: an ingest
 * takes most of a case's time.
 */
const writers: { conversationId: string; from: string }[] = [];
function writer(): { conversationId: string; from: string } {
  const next = writers.pop();
  if (!next) throw new Error('raise WRITERS');
  return next;
}
const WRITERS = 61;

/** A customer message, staged and stored by the ingest; its conversation. */
async function inbound(text: string, from = unique('visitor-'), via = channel): Promise<string> {
  const message = { ...testMessage({ from, text }), channel: via.kind };
  const { messageId } = await stageInbound(t.db, via, message as ReturnType<typeof testMessage>);
  await ingestStaged(jobContext(t, messageId));
  return (await messageRow(t, messageId))?.conversation_id as string;
}

function contextOf(job: string, payload: Json, lastAttempt = false): JobContext {
  const eventId = newId();
  return {
    job,
    tenantId: t.tenantId,
    attempt: lastAttempt ? 3 : 1,
    lastAttempt,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
    event: { id: eventId, topic: INBOX_MESSAGE_STORED, payload, createdAt: new Date() },
    idempotencyKey: `${job}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
}

/** One run of the reply job for the conversation's stored event. */
const run = (conversationId: string, lastAttempt = false) =>
  runReply(
    contextOf(
      INBOX_REPLY_JOB,
      { conversationId, messageId: newId(), direction: 'in', author: 'customer' },
      lastAttempt,
    ),
  );

const CAUSES = ['limit', 'unreachable'] as const;
/** The cause of the run under way, so that runs of both causes can go side by side. */
const failing = new AsyncLocalStorage<Cause>();
/** A run the model cannot answer; the queue's failure of an office-hours run is expected. */
async function fails(cause: Cause, conversationId: string): Promise<void> {
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async () => {
      if (failing.getStore() === 'unreachable') throw new Error('the provider is down');
      return step([{ type: 'text', text: 'never asked' }], 'stop');
    },
  });
  await failing.run(cause, () => lastRun(conversationId));
}
function cannotAnswer(cause: Cause) {
  if (cause === 'unreachable') {
    unreachable();
    return;
  }
  limit = 0;
  answers('never asked');
}
const lastRun = (conversationId: string) =>
  run(conversationId, true).catch((error: Error) => {
    if (error.message !== 'the provider is down') throw error;
  });

/** Runs the send job for the conversation's messages still on their way. */
async function sendAll(conversationId: string): Promise<void> {
  const pending = await rows<{ id: string }>(
    t,
    `select message_id as id from tenant.inbox_messages
      where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'
        and state in ('queued', 'sending') order by created_at, message_id`,
    [conversationId],
  );
  for (const { id } of pending) await runSend(contextOf(INBOX_SEND_JOB, { messageId: id }));
}

/** Everything of the conversation that keeps the hour happened `minutes` earlier. */
async function earlier(conversationId: string, minutes: number): Promise<void> {
  await inChange(t.db, async (tx) => {
    for (const change of [
      'inbox_ai_turns set created_at = created_at - make_interval(mins => $3) where conversation_id',
      'inbox_messages set sent_at = sent_at - make_interval(mins => $3) where conversation_id',
      'notifications set created_at = created_at - make_interval(mins => $3) where record_id',
    ]) {
      await tx.query(`update tenant.${change} = $2::uuid and tenant_id = $1::uuid`, [
        tx.tenantId,
        conversationId,
        minutes,
      ]);
    }
  });
}

/** What the conversation came to: its turns, outbound messages, hold and staff notices. */
async function stateOf(conversationId: string) {
  const threads = rows<{ handled: number; lease: string | null; paused: string | null }>(
    t,
    `select handled_through_seq as handled, reply_lease_until::text as lease,
            ai_paused_until::text as paused
       from tenant.inbox_threads where tenant_id = $1::uuid and conversation_id = $2::uuid`,
    [conversationId],
  );
  const turned = rows<{ outcome: string }>(
    t,
    `select outcome from tenant.inbox_ai_turns
      where tenant_id = $1::uuid and conversation_id = $2::uuid order by created_at, id`,
    [conversationId],
  );
  const sent = rows<{ id: string; state: string }>(
    t,
    `select message_id as id, state from tenant.inbox_messages
      where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'
      order by created_at, message_id`,
    [conversationId],
  );
  const notices = rows<{ user_id: string; kind: string; subject: { cause?: string } }>(
    t,
    `select user_id, kind, subject from tenant.notifications
      where tenant_id = $1::uuid and record_id = $2::uuid and kind <> 'inbox.message.received'
      order by created_at, id`,
    [conversationId],
  );
  const [[thread], turns, states, told] = await Promise.all([threads, turned, sent, notices]);
  // Only this conversation's records: the tenant holds those of every case.
  const { typeId } = t.bindings.inbox_message;
  const records =
    states.length === 0
      ? []
      : await store.getMany(
          typeId,
          states.map((s) => s.id),
        );
  return {
    ...thread,
    outcomes: turns.map((turn) => turn.outcome),
    out: states.map(({ id, state }) => {
      const record = records.find((r) => r.id === id);
      return {
        state,
        author: fieldValue(t, 'inbox_message', record, 'author'),
        body: String(fieldValue(t, 'inbox_message', record, 'body')),
      };
    }),
    // The one member with the right: `kind:cause` of each notice.
    told: told.map((n) => {
      expect(n.user_id).toBe(member);
      return `${n.kind}:${n.subject.cause}`;
    }),
  };
}

const TOLD = (cause: string) => `inbox.unanswered:${cause}`;
const SAID = (number?: string) => [{ state: 'queued', author: 'system', body: notice(number) }];

/** A member takes the lead over. */
const takeOver = (conversationId: string) =>
  inChange(t.db, (tx) => pauseLead(tx, { conversationId, reason: 'member', by: member }));

describe('the writer gets one safety notice, staff are told why, the message stays unanswered', () => {
  for (const hours of ['open', 'closed'] as const) {
    for (const mode of ['normal', 'auto_reply', 'silent'] as const) {
      it(`limit and unreachable, office ${hours}, ${mode}`, async () => {
        await office(hours, mode);
        const check = async (cause: Cause) => {
          const { conversationId } = writer();
          await fails(cause, conversationId);
          const state = await stateOf(conversationId);

          expect(state, cause).toMatchObject({ handled: 0, lease: null, told: [TOLD(cause)] });
          const closing = hours === 'closed' && mode === 'auto_reply';
          if (closing) {
            // One message: the closing message as the business wrote it, then the safety sentence.
            expect(state.out, cause).toHaveLength(1);
            expect(state.out[0]).toMatchObject({ state: 'queued', author: 'system' });
            expect(state.out[0]?.body).toMatch(/^Thanks for reaching out to Summit Roofing Co\.!/);
            expect(state.out[0]?.body).toContain(CLOSING);
            expect(state.out[0]?.body.endsWith(`\n\n${safety()}`)).toBe(true);
          } else {
            expect(state.out, cause).toEqual(SAID());
          }
          // As in office hours before: a failure is handed over, the limit is not.
          const fixed = hours === 'closed' && mode !== 'normal';
          const handedOver = cause === 'unreachable' && !fixed;
          expect(state.paused, cause).toBe(handedOver ? 'infinity' : null);
          expect(state.outcomes, cause).toEqual([
            closing ? 'after_hours' : fixed ? 'silent' : handedOver ? 'failed' : 'limit',
          ]);
        };
        await Promise.all(CAUSES.map(check));
      });
    }
  }

  it("the website chats' share of the limit is used up: the same", async () => {
    await office('open');
    limit = 100;
    for (let i = 0; i < 100 * WIDGET_AI_SHARE; i += 1) {
      await countDailyKey(`inbox-widget-ai:${t.tenantId}`, 100 * WIDGET_AI_SHARE);
    }
    const model = answers('We can come on Monday.');
    const { conversationId } = begun.chat;
    await run(conversationId);
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(await stateOf(conversationId)).toMatchObject({
      handled: 0,
      out: SAID(),
      told: [TOLD('limit')],
    });
  });

  it.each(['restricted', 'shut'])(
    'an account that is %s: the model is not asked, the writer hears nothing, a person is told',
    async (stage) => {
      const { get } = inboxModelHooks.runtime;
      inboxModelHooks.runtime = {
        get: async (id) =>
          ({ ...(await get(id)), billing: { state: 'active', stage } }) as unknown as TenantState,
      };
      const written: unknown[] = [];
      inboxModelHooks.writeUsage = async (batch) => {
        written.push(batch);
      };
      for (const [hours, mode, outcome] of [
        ['open', 'normal', 'limit'],
        ['closed', 'auto_reply', 'silent'],
      ] as const) {
        await office(hours, mode);
        const model = answers('We can come on Monday.');
        const { conversationId } = writer();
        await run(conversationId);
        expect(model.doGenerateCalls).toHaveLength(0);
        expect(await stateOf(conversationId)).toMatchObject({
          handled: 0,
          lease: null,
          paused: null,
          outcomes: [outcome],
          out: [],
          told: [TOLD('account')],
        });
      }
      expect(written).toEqual([]);
    },
  );

  it('an earlier failed attempt says nothing yet', async () => {
    await office('open');
    unreachable();
    const { conversationId } = writer();
    await expect(run(conversationId)).rejects.toThrow('the provider is down');
    expect(await stateOf(conversationId)).toMatchObject({ outcomes: [], out: [], told: [] });
  });

  it('a last attempt the database lets wait is no model out of reach: nothing is said, the run comes again', async () => {
    await office('closed', 'silent');
    const { conversationId } = writer();
    const moving = new TenantMovingError(t.tenantId, 'main');
    unreachable(() => Promise.reject(moving));
    await expect(run(conversationId, true)).rejects.toBe(moving);
    expect(await stateOf(conversationId)).toMatchObject({
      ...{ handled: 0, lease: null, paused: null },
      ...{ outcomes: [], out: [], told: [] },
    });
  });

  it('a tenant without a ready model: nothing changes', async () => {
    await office('open');
    const { conversationId } = writer();
    modelHooks.languageModel = null;
    limit = 0;
    await run(conversationId, true);
    expect(await stateOf(conversationId)).toMatchObject({ outcomes: [], out: [], told: [] });
  });

  it('staff read why; the notification holds ids and the cause only', async () => {
    await office('closed', 'silent');
    const { conversationId } = writer();
    await fails('limit', conversationId);
    const [stored] = await rows<Record<string, unknown>>(
      t,
      `select subject, text from tenant.notifications
        where tenant_id = $1::uuid and record_id = $2::uuid and kind = 'inbox.unanswered'`,
      [conversationId],
    );
    expect(stored).toEqual({ subject: { conversationId, cause: 'limit' }, text: null });
    const body = (cause: string) =>
      renderWithAccess(
        {
          id: newId(),
          kind: 'inbox.unanswered',
          actorUserId: null,
          typeId: newId(),
          recordId: conversationId,
          subject: { conversationId, cause },
          text: null,
        },
        { readable: true, label: 'Pat' },
        'en',
        new Map(),
      );
    expect(body('limit').title).toBe('A customer is waiting for an answer in Pat');
    expect(body('limit').body).toMatch(/AI limit.*is used up/);
    expect(body('unreachable').body).toMatch(/could not be reached/);
    expect(body('account').body).toMatch(/read-only or closed/);
    expect(body('opted_out').body).toMatch(/no more automatic messages/);
    expect(body('__proto__').body).toBe(
      "The AI did not answer this customer's message. Please reply yourself.",
    );
  });
});

describe('at most once an hour per conversation', () => {
  for (const [cause, mode] of [
    ['limit', 'auto_reply'],
    ['unreachable', 'silent'],
  ] as const) {
    it(`${cause}, ${mode}: a second and a third message, then one after an hour`, async () => {
      await office('closed', mode);
      const { conversationId, from } = writer();
      await fails(cause, conversationId);
      await sendAll(conversationId);
      for (const text of ['Hello?', 'Anyone?']) {
        await inbound(text, from);
        await fails(cause, conversationId);
      }
      expect(await stateOf(conversationId)).toMatchObject({ handled: 0, told: [TOLD(cause)] });
      expect((await stateOf(conversationId)).out).toHaveLength(1);

      if (cause === 'limit') {
        await earlier(conversationId, 59);
        await inbound('Still here.', from);
        await fails(cause, conversationId);
        expect((await stateOf(conversationId)).out).toHaveLength(1);
      }
      await earlier(conversationId, cause === 'limit' ? 2 : 61);
      await inbound('It smells worse.', from);
      await fails(cause, conversationId);
      const state = await stateOf(conversationId);
      expect(state.told).toEqual([TOLD(cause), TOLD(cause)]);
      expect(state.out).toHaveLength(2);
      expect(state.out[1]).toEqual(SAID()[0]); // never a second closing message
      expect(transport.deliveries).toHaveLength(1);
    });
  }

  it('a later event for the same message says and tells nothing more, also after the hour', async () => {
    await office('open');
    const { conversationId } = writer();
    await fails('limit', conversationId);
    await sendAll(conversationId);
    await earlier(conversationId, 90);
    await fails('limit', conversationId);
    expect(await stateOf(conversationId)).toMatchObject({
      outcomes: ['limit'],
      out: [{ state: 'sent' }],
      told: [TOLD('limit')],
    });
  });

  it('the hour runs from the sending, and a notice still on its way counts', async () => {
    await office('open');
    const { conversationId, from } = writer();
    await fails('limit', conversationId);
    await earlier(conversationId, 90);
    await inbound('Hello?', from);
    await fails('limit', conversationId);
    expect((await stateOf(conversationId)).out).toHaveLength(1);
    await sendAll(conversationId); // 90 minutes late
    await inbound('Anyone?', from);
    await fails('limit', conversationId);
    expect((await stateOf(conversationId)).out).toHaveLength(1);
  });

  it('another cause within the hour: staff hear it, the writer nothing more', async () => {
    await office('closed', 'silent');
    const { conversationId, from } = writer();
    await fails('limit', conversationId);
    await inbound('Hello?', from);
    await fails('unreachable', conversationId);
    expect(await stateOf(conversationId)).toMatchObject({
      out: SAID(),
      told: [TOLD('limit'), TOLD('unreachable')],
    });
  });

  it('the closing message falls due within the hour of a notice: it goes alone', async () => {
    const at = Date.now();
    const local = (ms: number) =>
      new Date(ms + DAYTIME_OFFSET * 3_600_000).toISOString().slice(11, 16);
    await office({ closes: local(at + 10 * 60_000) }, 'auto_reply');
    const { conversationId, from } = writer();
    await fails('limit', conversationId);
    replyHooks.now = () => new Date(at + 30 * 60_000);
    await inbound('Hello?', from);
    await fails('limit', conversationId);
    const state = await stateOf(conversationId);
    expect(state).toMatchObject({ handled: 0, outcomes: ['limit', 'after_hours'] });
    expect(state.out[0]?.body).toBe(notice());
    expect(state.out[1]?.body).toContain(CLOSING);
    expect(state.out[1]?.body).not.toContain('danger');
    // It is withheld as the notice is.
    await takeOver(conversationId);
    await sendAll(conversationId);
    expect((await stateOf(conversationId)).out.map((m) => m.state)).toEqual(['skipped', 'skipped']);
  });

  for (const [cause, mode] of [
    ['limit', 'auto_reply'],
    ['unreachable', 'normal'],
  ] as const) {
    it(`${cause}, ${mode}: two messages and two runs at once give one notice to each side`, async () => {
      await office('closed', mode);
      const { conversationId } = begun.two.pop() as Begun;
      cannotAnswer(cause);
      const untilDone = async () => {
        // A run that meets the other's lease is asked to come back.
        for (;;) {
          const result = await lastRun(conversationId);
          if (!result) return;
          await new Promise((done) => setTimeout(done, 20));
        }
      };
      await Promise.all([untilDone(), untilDone()]);
      const state = await stateOf(conversationId);
      expect(state).toMatchObject({ handled: 0, told: [TOLD(cause)] });
      expect(state.out).toHaveLength(1);
      expect(state.out[0]?.body).toContain(safety());
    });

    it(`${cause}, ${mode}: a run whose lease ran out while another wrote the notice writes no second`, async () => {
      await office('closed', mode);
      const { conversationId, from } = writer();
      const other = async () => {
        await inbound('Hello?', from);
        await inChange(t.db, (tx) =>
          tx.query(
            `update tenant.inbox_threads set reply_lease_until = now() - interval '1 second'
                where tenant_id = $1::uuid and conversation_id = $2::uuid`,
            [tx.tenantId, conversationId],
          ),
        );
        await lastRun(conversationId);
      };
      if (cause === 'limit') {
        let first = true;
        inboxModelHooks.runtime = {
          get: async () => {
            if (first) {
              first = false;
              await other();
            }
            return { limits: { aiRequests: 0 } } as unknown as TenantState;
          },
        };
      } else unreachable(other);
      if (cause === 'limit') answers('never asked');
      await lastRun(conversationId);
      const state = await stateOf(conversationId);
      expect(state.out).toHaveLength(1);
      expect(state.told).toEqual([TOLD(cause)]);
    });
  }
});

describe('the number: 911 only in the US and Canada', () => {
  it('no entity, a US entity that is not the default, no country, DE, US and CA', async () => {
    await office('closed', 'silent');
    const said = async () => {
      const { conversationId } = writer();
      await fails('limit', conversationId);
      return (await stateOf(conversationId)).out.map((m) => m.body);
    };
    const entity = (code: string, isDefault: boolean, country: string | null) =>
      inChange(t.db, (tx) =>
        tx.query(
          `insert into tenant.legal_entities (tenant_id, id, code, base_currency, is_default, country)
           values ($1::uuid, $2::uuid, $3, 'USD', $4, $5)
           on conflict (tenant_id, code) do update set country = excluded.country`,
          [tx.tenantId, newId(), code, isDefault, country],
        ),
      );
    expect(await said()).toEqual([notice(LOCAL)]);
    await entity('US2', false, 'US');
    expect(await said()).toEqual([notice(LOCAL)]);
    for (const [country, number] of [
      [null, LOCAL],
      ['DE', LOCAL],
      ['US', '911'],
      ['CA', '911'],
    ] as const) {
      await entity('MAIN', true, country);
      expect(await said(), String(country)).toEqual([notice(number)]);
    }
    await entity('MAIN', true, null); // as the other cases expect it
  });
});

describe('who gets no notice', () => {
  it('a notice queued before the writer opted out, or a member took over, is withheld', async () => {
    await office('closed', 'silent');
    const { conversationId: left, from } = writer();
    await fails('limit', left);
    const { conversationId: held } = writer();
    await fails('unreachable', held);
    await Promise.all([inbound('STOP', from), takeOver(held)]);
    await Promise.all([sendAll(left), sendAll(held)]);
    expect((await stateOf(left)).out).toMatchObject([{ state: 'skipped' }]);
    expect((await stateOf(held)).out).toMatchObject([{ state: 'skipped' }]);
    expect(transport.deliveries).toEqual([]);

    // Withheld is not heard: when the member gives it back, the writer hears it.
    await inChange(t.db, (tx) => releaseLead(tx, [held]));
    await fails('unreachable', held);
    expect(await stateOf(held)).toMatchObject({
      out: [{ state: 'skipped' }, { state: 'queued' }],
      told: [TOLD('unreachable')],
    });
  });

  it('a writer who had opted out, whatever the model does: staff only, once an hour, never for a stop word', async () => {
    await office('open');
    const { conversationId, from } = begun.stopped;
    await fails('limit', conversationId);
    // The word itself is no message to answer.
    expect((await stateOf(conversationId)).told).toEqual([]);
    // Each message with its own stored event, as the queue runs it.
    const writes = async (text: string, cause: Cause | null) => {
      await inbound(text, from);
      const [last] = await rows<{ id: string }>(
        t,
        `select message_id as id from tenant.inbox_messages
          where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'in'
          order by coalesce(received_at, created_at) desc, message_id desc limit 1`,
        [conversationId],
      );
      if (cause) cannotAnswer(cause);
      else answers('never asked');
      const payload = { conversationId, messageId: last?.id as string, direction: 'in' };
      await runReply(contextOf(INBOX_REPLY_JOB, payload, true));
      limit = undefined;
      return (await stateOf(conversationId)).told;
    };
    expect(await writes('Please stop!', null)).toEqual([]);
    expect(await writes(GAS, 'unreachable')).toEqual([TOLD('opted_out')]);
    expect(await writes(GAS, 'limit')).toEqual([TOLD('opted_out')]);
    await earlier(conversationId, 61);
    // Whatever else waits, a repeated stop word tells nobody.
    expect(await writes('STOP', null)).toEqual([TOLD('opted_out')]);
    expect(await writes('Is anyone there?', null)).toEqual([TOLD('opted_out'), TOLD('opted_out')]);
    expect(await stateOf(conversationId)).toMatchObject({ paused: null, outcomes: [], out: [] });
  });

  /** Runs the reply job for the conversation's opt-out changes, as the queue would. */
  const runWords = async (conversationId: string) => {
    const events = await rows<{ payload: Json }>(
      t,
      `select payload from tenant.outbox
        where tenant_id = $1::uuid and topic = 'job.inbox.reply' and payload ? 'optOut'
          and payload->>'conversationId' = $2 order by created_at`,
      [conversationId],
    );
    for (const { payload } of events) await runReply(contextOf(INBOX_REPLY_JOB, payload));
  };

  it('a message still unanswered when its writer opts out: staff are told, also when the AI works', async () => {
    await office('open');
    const model = answers('We can come on Monday.');
    const { conversationId } = begun.left;
    await run(conversationId);
    await runWords(conversationId);
    expect(model.doGenerateCalls).toHaveLength(0);
    const state = await stateOf(conversationId);
    expect(state).toMatchObject({ handled: 2, outcomes: ['opted_out'], told: [TOLD('opted_out')] });
    expect(state.out).toHaveLength(1); // the confirmation

    // Not when the message was answered, a member holds it, or staff were told already.
    const { conversationId: answered, from: a } = writer();
    const { conversationId: held, from: b } = writer();
    const { conversationId: told, from: c } = writer();
    await Promise.all([run(answered), takeOver(held)]);
    await fails('limit', told);
    const stops = async ([id, who]: [string, string]) => {
      await inbound('STOP', who);
      await runWords(id);
    };
    answers('never asked');
    await Promise.all([stops([answered, a]), stops([held, b]), stops([told, c])]);
    expect((await stateOf(answered)).told).toEqual([]);
    expect((await stateOf(held)).told).toEqual([]);
    expect((await stateOf(told)).told).toEqual([TOLD('limit')]);
  });

  for (const cause of ['limit', 'unreachable'] as const) {
    /** A run that the model cannot answer, with `act` while it is asked. */
    const failsDuring = async (conversationId: string, act: () => Promise<unknown>) => {
      if (cause === 'unreachable') unreachable(act);
      else {
        answers('never asked');
        inboxModelHooks.runtime = {
          get: async () => {
            await act();
            return { limits: { aiRequests: 0 } } as unknown as TenantState;
          },
        };
      }
      await lastRun(conversationId);
    };

    it(`${cause}: a writer who opts out meanwhile: staff only`, async () => {
      await office('open');
      const { conversationId, from } = writer();
      await failsDuring(conversationId, () => inbound('STOP', from));
      expect(await stateOf(conversationId)).toMatchObject({
        paused: null,
        out: [],
        told: [TOLD(cause)],
      });
    });

    it(`${cause}: a conversation a member holds, or took over meanwhile`, async () => {
      await office('open');
      const { conversationId: held } = writer();
      await takeOver(held);
      await fails(cause, held);
      expect(await stateOf(held)).toMatchObject({ outcomes: [], out: [], told: [] });

      const { conversationId: taken } = writer();
      await failsDuring(taken, () => takeOver(taken));
      expect((await stateOf(taken)).out).toEqual([]);
    });

    it(`${cause}: a message answered meanwhile, or the AI turned off meanwhile`, async () => {
      await office('open');
      const { conversationId: answered } = writer();
      await failsDuring(answered, () =>
        inChange(t.db, (tx) =>
          tx.query(
            `update tenant.inbox_threads set handled_through_seq = message_seq
              where tenant_id = $1::uuid and conversation_id = $2::uuid`,
            [tx.tenantId, answered],
          ),
        ),
      );
      expect(await stateOf(answered)).toMatchObject({ outcomes: [], out: [], told: [] });

      const off = cause === 'limit' ? { enabled: false } : { aiMode: 'off' as const };
      const { conversationId } = writer();
      await failsDuring(conversationId, () => office('open', 'normal', off));
      expect(await stateOf(conversationId)).toMatchObject({ out: [], told: [TOLD(cause)] });
    });
  }
});

describe('draft mode', () => {
  it('limit and unreachable: the notice is one draft beside an older one, and staff are told', async () => {
    await office('closed', 'normal', { aiMode: 'draft' });
    const cases = CAUSES.map((cause) => ({ cause, ...writer() }));
    const each = (act: (c: (typeof cases)[number]) => Promise<unknown>) =>
      Promise.all(cases.map(act));
    answers('We can come on Monday.');
    await each((c) => run(c.conversationId));
    await each((c) => inbound('It smells worse.', c.from));
    await each((c) => fails(c.cause, c.conversationId));
    await each(async ({ cause, conversationId }) => {
      const state = await stateOf(conversationId);
      expect(state, cause).toMatchObject({ handled: 1, told: [TOLD(cause)] });
      expect(state.out, cause).toMatchObject([
        { state: 'draft', author: 'ai' },
        { ...SAID()[0], state: 'draft' },
      ]);
    });

    const release = (id: string) => inChange(t.db, (tx) => releaseLead(tx, [id]));
    await each(async (c) => {
      await release(c.conversationId);
      await inbound('Hello?', c.from);
    });
    await each((c) => fails(c.cause, c.conversationId));
    await each(async ({ cause, conversationId }) => {
      expect((await stateOf(conversationId)).out, cause).toHaveLength(2);
      await release(conversationId);
    });

    // The draft of a later turn that has an answer replaces both.
    answers('We are on our way.');
    await each((c) => run(c.conversationId));
    await each(async ({ cause, conversationId }) => {
      const later = await stateOf(conversationId);
      expect(later.handled, cause).toBe(3);
      expect(later.out.map((m) => m.state)).toEqual(['skipped', 'skipped', 'draft']);
    });
  });
});

describe('a drafted notice that waits', () => {
  it('gets one closing message beside it, and keeps nothing from being sent in `auto` mode', async () => {
    await office('open', 'auto_reply', { aiMode: 'draft' });
    const { conversationId, from } = writer();
    await fails('limit', conversationId);
    await office('closed', 'auto_reply', { aiMode: 'draft' });
    for (const text of ['Hello?', 'Anyone?']) {
      await inbound(text, from);
      await fails('limit', conversationId);
    }
    const drafts = [
      { ...SAID()[0], state: 'draft' },
      { state: 'draft', author: 'system', body: expect.stringContaining(CLOSING) },
    ];
    expect((await stateOf(conversationId)).out).toEqual(drafts);

    // The channel answers by itself now: a draft nobody approved was not heard.
    await office('open', 'normal', { aiMode: 'auto' });
    await inbound('It smells worse.', from);
    await fails('limit', conversationId);
    expect((await stateOf(conversationId)).out).toEqual([...drafts, ...SAID()]);
  });

  it('approved as it is, it is no answer: the next working run answers; edited, it is one', async () => {
    await office('open', 'normal', { aiMode: 'draft' });
    const recipient = await recipientAccess(t.db, t.tenantId, member, newId());
    if (!recipient) throw new Error('no member');
    const { store: own, schema, policy } = recipient.access;
    const actor = { userId: member, staffId: null, requestId: newId() };
    const approve = async (conversationId: string, text?: string) => {
      const [draft] = await rows<{ id: string }>(
        t,
        `select message_id as id from tenant.inbox_messages
          where tenant_id = $1::uuid and conversation_id = $2::uuid and state = 'draft'`,
        [conversationId],
      );
      const input = { messageId: draft?.id as string, text };
      await approveDraft({ db: t.db, actor, store: own, schema, policy }, t.bindings, input);
    };
    const { conversationId } = writer();
    const { conversationId: edited } = writer();
    await Promise.all([fails('limit', conversationId), fails('limit', edited)]);
    await approve(edited, 'Leave the house, we are on our way.');
    expect(await stateOf(edited)).toMatchObject({ handled: 1, out: [{ author: 'member' }] });
    await approve(conversationId);
    expect(await stateOf(conversationId)).toMatchObject({ handled: 0, out: SAID() });
    answers('Leave the house now.');
    await run(conversationId);
    const state = await stateOf(conversationId);
    expect(state).toMatchObject({ handled: 1, outcomes: ['limit', 'drafted'] });
    expect(state.out[1]?.body).toContain(DISCLOSURE);
  });
});

describe('the notice is no answer', () => {
  it('limit: the next message is answered together with the first, with the disclosure', async () => {
    await office('open');
    const { conversationId, from } = writer();
    await fails('limit', conversationId);
    // Nor does it count as a reply of the AI (`conversation.maxBotReplies`).
    expect((await readGate(t.db, conversationId))?.botReplies).toBe(0);
    const model = answers('Leave the house now.');
    await inbound('Hello?', from);
    await run(conversationId);
    const [call] = model.doGenerateCalls;
    const asked = JSON.stringify(call?.prompt);
    expect(asked).toContain(GAS);
    expect(asked).toContain('Hello?');
    const state = await stateOf(conversationId);
    expect(state).toMatchObject({ handled: 2, outcomes: ['limit', 'replied'] });
    expect(state.out[1]).toMatchObject({ author: 'ai' });
    expect(state.out[1]?.body).toContain(DISCLOSURE);
  });

  it("unreachable: a member's release answers the same message, with the disclosure", async () => {
    await office('open');
    const { conversationId } = writer();
    await fails('unreachable', conversationId);
    await inChange(t.db, (tx) => releaseLead(tx, [conversationId]));
    answers('Leave the house now.');
    await run(conversationId);
    const state = await stateOf(conversationId);
    expect(state).toMatchObject({ handled: 1, outcomes: ['failed', 'replied'] });
    expect(state.out[1]?.body).toContain(DISCLOSURE);
  });

  for (const mode of ['auto_reply', 'silent'] as const) {
    it(`after hours, ${mode}: the next run that reaches the model finds the emergency`, async () => {
      await office('closed', mode);
      const { conversationId } = writer();
      await fails('limit', conversationId);
      answers('Leave the house now.', true);
      await run(conversationId);
      const state = await stateOf(conversationId);
      expect(state).toMatchObject({ handled: 1, paused: 'infinity' });
      expect(state.out).toHaveLength(2);
      expect(state.out[1]).toEqual({
        state: 'queued',
        author: 'ai',
        body: `Leave the house now. ${DISCLOSURE}`,
      });
      expect(state.told).toEqual([TOLD('limit'), 'inbox.handoff:undefined']);
    });
  }

  it('after hours: the closing message counts as sent for the closed period', async () => {
    await office('closed', 'auto_reply');
    const { conversationId, from } = writer();
    await fails('unreachable', conversationId);
    answers('We open on Monday.');
    await inbound('Hello?', from);
    await run(conversationId);
    expect(await stateOf(conversationId)).toMatchObject({
      handled: 0,
      outcomes: ['after_hours', 'silent'],
      out: [{ body: expect.stringContaining(CLOSING) }],
    });
  });
});

describe('a run cut off between the queueing and the commit', () => {
  const sweep = () => sweepInbox({ ...contextOf('inbox.sweep', {}), event: undefined } as never);
  const age = (conversationId: string) =>
    inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_messages set updated_at = now() - interval '400 seconds'
          where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'`,
        [tx.tenantId, conversationId],
      ),
    );

  for (const [cause, cut, hours, outcome] of [
    ['limit', 1, 'closed', 'silent'],
    ['unreachable', 2, 'open', 'failed'],
  ] as const) {
    it(`${cause}, office ${hours}, cut after step ${cut}: the retry repeats nothing, the sweeper finishes it`, async () => {
      await office(hours, 'silent');
      const { conversationId } = writer();
      let cuts = 0;
      outboundHooks.afterStep = (at) => {
        if (at !== cut) return;
        cuts += 1;
        throw new Error('cut off');
      };
      await fails(cause, conversationId).catch((error: Error) =>
        expect(error.message).toBe('cut off'),
      );
      expect(cuts).toBe(1);
      outboundHooks.afterStep = null;
      await fails(cause, conversationId);
      expect(await stateOf(conversationId)).toMatchObject({
        paused: outcome === 'failed' ? 'infinity' : null,
        outcomes: [outcome],
        out: [{ state: 'queued' }],
        told: [TOLD(cause)],
      });

      await age(conversationId);
      await sweep();
      await fails(cause, conversationId);
      await sendAll(conversationId);
      const state = await stateOf(conversationId);
      expect(state.out).toEqual([{ ...SAID()[0], state: 'sent' }]);
      expect(state.told).toEqual([TOLD(cause)]);
      expect(transport.deliveries).toHaveLength(1);
    });
  }

  it('limit and unreachable: a notice the channel takes no more today keeps no one from being told', async () => {
    await office('open');
    const check = async (cause: Cause) => {
      const { conversationId, via: full } = begun.full.pop() as Begun;
      await inChange(t.db, (tx) =>
        tx.query(
          `insert into tenant.inbox_messages
             (tenant_id, message_id, type_id, conversation_id, channel_id, direction, state, command_id)
           select $1::uuid, gen_random_uuid(), $2::uuid, gen_random_uuid(), $3::uuid, 'out', 'sent',
                  gen_random_uuid()
             from generate_series(1, $4::int)`,
          [tx.tenantId, t.bindings.inbox_message.typeId, full.id, MAX_OUTBOUND_PER_CHANNEL_PER_DAY],
        ),
      );
      await fails(cause, conversationId).catch(() => undefined);
      expect(await stateOf(conversationId), cause).toMatchObject({
        handled: 0,
        paused: 'infinity',
        outcomes: ['failed'],
        out: [],
        told: [TOLD(cause)],
      });
    };
    await Promise.all(CAUSES.map(check));
  });
});
