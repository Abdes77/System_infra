// A meeting whose message never reached the customer does not stand unseen (TINB4S08i), through the
// real jobs: `inbox.reply` with a scripted model and the real booking tools, `inbox.send` on the test
// transport, and `inbox.sweep`. However a text of the AI that tells of a meeting ends undelivered, the
// members are told of the meeting, once; the booking stays. The sweep finds what no job saw to: a
// status that came later, a draft nobody sent, and a meeting whose run died for good.
//
// The cases run at the same time in one workspace, each with a customer, a channel and a time of its own:
// one model answers all their turns, by the mark in the customer's messages, and a sweep of one case may
// see to what another waits for, which has to come to the same.
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext } from '@erp/jobs';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { modelHooks } from '../../src/adapters/model.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { replyHooks } from '../../src/inbox/ai/reply/claim.ts';
import { INBOX_REPLY_JOB, runReply } from '../../src/inbox/ai/reply/job.ts';
import { bindInbox } from '../../src/inbox/binding.ts';
import { MemoryTestTransport } from '../../src/inbox/channels/test/transport.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../src/inbox/ingest.ts';
import { INBOX_SEND_JOB, runSend, sendHooks } from '../../src/inbox/send/job.ts';
import { applyStatuses } from '../../src/inbox/signals.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import { INBOX_SWEEP_JOB, sweepInbox } from '../../src/inbox/sweep.ts';
import type { TenantState } from '../../src/middleware/tenant-state.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { type RenderRow, renderMany } from '../../src/notifications/render.ts';
import { bindSchedule } from '../../src/schedule/binding.ts';
import { scheduleRecords } from '../../src/schedule/records.ts';
import { type ScheduleSlot, scheduleSlots } from '../../src/schedule/slots.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { holdsOf, setRules, testRules } from '../schedule/support.ts';
import { callTools, type GenerateResult, say } from './ai/conversations.ts';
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
} from './support.ts';

type CallOptions = MockLanguageModelV4['doGenerateCalls'][number];
type Step = GenerateResult | ((call: CallOptions) => GenerateResult | Promise<GenerateResult>);

const FEATURES = ['schedule.core', 'inbox.core', 'inbox.ai.reply', 'notifications.inbox'];
const actor = { userId: null, staffId: null, requestId: 'unsent-meeting-test' };
const app = testApp();
// Of one workspace only so many statements run at once: more cases at a time wait for each other.
vi.setConfig({ maxConcurrency: 3 });
let ws: Workspace;
let t: InboxTenant;
let free: ScheduleSlot[];
/** The steps of the turns under way, by the customer's mark. */
const scripts = new Map<string, Step[]>();
const transport = new MemoryTestTransport();
/** The conversations whose next send fails, and whether trying again may help. */
const failing = new Map<string, boolean>();

beforeAll(async () => {
  ws = await crmWorkspace();
  const { tenantId, db } = ws;
  await grantFeatures(tenantId, FEATURES);
  const schema = await publishedSchema(tenantId);
  t = { tenantId, db, schema, bindings: await bindInbox(db, actor, schema) };
  const bindings = await bindSchedule(db, actor, schema);
  const settings = await setRules(
    { tenantId, db, schema, bindings },
    testRules({ timeZone: 'UTC', maxDaysAhead: 8 }, { open: '08:00', close: '13:00' }),
  );
  const { store } = await scheduleRecords(tenantId);
  const now = new Date(Date.now() + 86_400_000);
  free = await scheduleSlots({ store, bindings, settings, now, calendarBusy: [] });
  const ai = { enabled: true, hours: { afterHoursMode: 'normal' }, business: TEST_BUSINESS };
  await write(
    `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update set ai = excluded.ai`,
    [JSON.stringify(ai)],
  );
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
  // Past the debounce.
  replyHooks.now = () => new Date(Date.now() + 6_000);
  const deliver: MemoryTestTransport['deliver'] = async (delivery) => {
    const retryable = failing.get(delivery.conversationId);
    if (retryable === undefined) return transport.deliver(delivery);
    failing.delete(delivery.conversationId);
    const error = { code: 'provider_down', message: '', retryable, retryAfterSeconds: null };
    return { ok: false, error: { ...error, windowClosed: false } };
  };
  sendHooks.testTransport = {
    deliver,
    signal: (signal) => transport.signal(signal),
    fetchMedia: (mediaId) => transport.fetchMedia(mediaId),
  };
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async (options) => {
      const prompt = JSON.stringify(options.prompt);
      const mark = [...scripts.keys()].find((from) => prompt.includes(from));
      const step = scripts.get(mark ?? '')?.shift();
      if (step === undefined) throw new Error('no step left');
      return typeof step === 'function' ? step(options) : step;
    },
  });
}, 60_000);
afterAll(() => {
  modelHooks.languageModel = null;
  replyHooks.now = () => new Date();
  sendHooks.testTransport = null;
});

const write = (sql: string, params: unknown[] = []) =>
  inChange(ws.db, (tx) => tx.query(sql, [tx.tenantId, ...params]));

// ---------- a customer and the jobs ----------

interface Customer {
  from: string;
  channel: StageChannel;
  conversationId: string;
}
async function writes(c: Pick<Customer, 'from' | 'channel'>, text: string): Promise<string> {
  const written = text === 'STOP' ? text : `${text} (${c.from})`;
  const message = testMessage({ from: c.from, text: written });
  const { messageId } = await stageInbound(ws.db, c.channel, message);
  await ingestStaged(jobContext(t, messageId));
  return (await messageRow(t, messageId))?.conversation_id as string;
}
async function customer(): Promise<Customer> {
  const c = { from: `u-${newId()}`, channel: await addChannel(t, 'test') };
  await write(
    'update tenant.inbox_channels set ai_mode = $3 where tenant_id = $1::uuid and id = $2::uuid',
    [c.channel.id, 'auto'],
  );
  return { ...c, conversationId: await writes(c, 'Can someone come?') };
}

function context(job: string, payload: Json | null, lastAttempt = false): JobContext {
  const id = newId();
  return {
    job,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt,
    signal: new AbortController().signal,
    db: ws.db,
    actor: { userId: null, staffId: null, requestId: `job:${id}` },
    ...(payload === null
      ? {}
      : { event: { id, topic: INBOX_MESSAGE_STORED, payload, createdAt: new Date() } }),
    idempotencyKey: `${job}:${id}`,
    commit: (change) => commitChange(ws.db, change),
  };
}
/** One attempt of `inbox.reply`; the id of the message it queued or drafted. */
async function reply(c: Customer, script: Step[]): Promise<string> {
  const steps = [...script];
  scripts.set(c.from, steps);
  const { conversationId } = c;
  await runReply(context(INBOX_REPLY_JOB, { conversationId, messageId: newId(), direction: 'in' }));
  expect(steps, 'steps not asked for').toEqual([]);
  const [turn] = await rows<{ id: string }>(
    t,
    `select message_id as id from tenant.inbox_ai_turns
      where tenant_id = $1::uuid and conversation_id = $2::uuid order by created_at desc limit 1`,
    [conversationId],
  );
  return turn?.id as string;
}
const send = (messageId: string, lastAttempt = false) =>
  runSend(context(INBOX_SEND_JOB, { messageId }, lastAttempt));
const sweep = () =>
  sweepInbox(context(INBOX_SWEEP_JOB, null), { featuresOf: async () => FEATURES });

const api = async (path: string, input: unknown) => {
  const as = ws.members.admin;
  const res = await answer<Record<string, unknown>>(app.as(as.session, ws.host).call(path, input));
  expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};

// ---------- what the model does ----------

const DAY = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
const TIME = new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone: 'UTC' });
const DONE = say('Thanks, that is noted.');
const offer = (preference: string | null = null) =>
  callTools({ name: 'offer_times', input: { preference, count: 1 } });
const cancel = () => callTools({ name: 'cancel_meeting', input: { reason: 'Changed plans.' } });
const takeSlot = (): ScheduleSlot => {
  const slot = free.shift();
  if (!slot) throw new Error('no free time left');
  return slot;
};
/** The steps that book the time `slot`. */
function booking(slot: ScheduleSlot, last: Step = DONE): Step[] {
  const at = new Date(slot.startsAt);
  return [
    offer(`${DAY.format(at)} from ${TIME.format(at)}`),
    callTools({ name: 'book_meeting', input: { slot_id: slot.id } }),
    last,
  ];
}
/** What a notice says of a meeting at that time. */
const when = (slot: ScheduleSlot) => {
  const at = new Date(slot.startsAt);
  return `${DAY.format(at)} at ${TIME.format(at)}`;
};
/** A customer who was told of their meeting, and then wrote again. */
async function withMeeting(): Promise<{ c: Customer; slot: ScheduleSlot }> {
  const c = await customer();
  const slot = takeSlot();
  const messageId = await reply(c, booking(slot));
  // It arrived.
  await write(
    `update tenant.inbox_messages set state = 'sent', sent_at = now()
      where tenant_id = $1::uuid and message_id = $2::uuid`,
    [messageId],
  );
  await writes(c, 'One more thing.');
  return { c, slot };
}

// ---------- what is there after it ----------

/** What the administrator reads of the AI's notices about the conversation, through their own store. */
async function told(c: Customer): Promise<string[]> {
  const { userId } = ws.members.admin;
  const found = await rows<RenderRow>(
    t,
    `select id, kind, actor_user_id as "actorUserId", type_id as "typeId", record_id as "recordId",
            subject, text from tenant.notifications
      where tenant_id = $1::uuid and record_id = $2::uuid and user_id = $3::uuid and inbox
        and kind <> 'inbox.message.received'
      order by created_at, id`,
    [c.conversationId, userId],
  );
  if (found.length === 0) return [];
  const reader = await recipientAccess(ws.db, t.tenantId, userId, 'unsent-meeting-test');
  if (!reader) throw new Error('the administrator is no member');
  return (await renderMany(found, reader.store, 'en', t.tenantId)).map((n) => n.body ?? '');
}
const stateOf = async (messageId: string) => (await messageRow(t, messageId))?.state;
/** The states of the holds at that time. */
const hold = async (slot: ScheduleSlot) =>
  (await holdsOf(t.tenantId))
    .filter((h) => h.starts_at.toISOString() === new Date(slot.startsAt).toISOString())
    .map((h) => h.state);
const bookingAt = async (slot: ScheduleSlot) =>
  (await holdsOf(t.tenantId)).find(
    (h) => h.starts_at.toISOString() === new Date(slot.startsAt).toISOString(),
  )?.booking_id as string;
const HOUR = 3_600_000;
const stands = (slot: ScheduleSlot) =>
  expect.stringMatching(new RegExp(`not sent.*it stands: .*${when(slot)}`));
const isOff = (slot: ScheduleSlot) =>
  expect.stringMatching(new RegExp(`not sent.*cancelled meeting was on .*${when(slot)}`));

// ---------- the ways a message ends without reaching the customer ----------

const toChannel = (sql: string) => (c: Customer) =>
  write(`${sql} where tenant_id = $1::uuid and id = $2::uuid`, [c.channel.id]);
const ways: [string, string, (c: Customer) => Promise<unknown>][] = [
  [
    'a member took over',
    'skipped',
    (c) => api('inbox.conversations.takeOver', { id: c.conversationId }),
  ],
  ['the customer opted out', 'skipped', (c) => writes(c, 'STOP')],
  ['the last attempt failed', 'failed', async (c) => failing.set(c.conversationId, true)],
  [
    'the channel is off',
    'failed',
    toChannel(`update tenant.inbox_channels set status = 'disabled'`),
  ],
  ['the channel is gone', 'failed', toChannel('delete from tenant.inbox_channels')],
];

it.concurrent.each(ways)(
  '%s: staff are told of the meeting the message told of, once',
  async (_way, state, happens) => {
    const c = await customer();
    const slot = takeSlot();
    const messageId = await reply(c, booking(slot));
    expect(await told(c)).toEqual([]);
    await happens(c);
    await send(messageId, true);
    expect(await stateOf(messageId)).toBe(state);
    expect(await told(c)).toEqual([stands(slot)]);
    await send(messageId, true);
    await sweep();
    expect(await told(c)).toHaveLength(1);
    expect(await hold(slot)).toEqual(['confirmed']);
  },
);

it.concurrent.each(ways)(
  '%s: staff are told of the meeting the message said is cancelled',
  async (_way, state, happens) => {
    const { c, slot } = await withMeeting();
    const messageId = await reply(c, [cancel(), say('Your meeting is cancelled.')]);
    await happens(c);
    await send(messageId, true);
    expect(await stateOf(messageId)).toBe(state);
    expect(await told(c)).toEqual([isOff(slot)]);
  },
);

it.concurrent('a meeting that was moved: one notice with both', async () => {
  const { c, slot } = await withMeeting();
  const next = takeSlot();
  const messageId = await reply(c, [cancel(), ...booking(next)]);
  failing.set(c.conversationId, false);
  await send(messageId);
  const all = await told(c);
  expect(all).toEqual([stands(next)]);
  expect(all).toEqual([expect.stringContaining(`cancelled meeting was on`)]);
  expect(all[0]).toContain(when(slot));
  await sweep();
  expect(await told(c)).toHaveLength(1);
});

it.concurrent('a message that names no meeting gives no notice, also when the customer has one', async () => {
  const c = await customer();
  const plain = await reply(c, [say('Hello, how can we help?')]);
  failing.set(c.conversationId, false);
  await send(plain);
  const has = await withMeeting();
  const later = await reply(has.c, [say('You are welcome.')]);
  failing.set(has.c.conversationId, false);
  await send(later);
  await sweep();
  expect([await stateOf(plain), await stateOf(later)]).toEqual(['failed', 'failed']);
  expect([await told(c), await told(has.c)]).toEqual([[], []]);
});

it.concurrent('a send that is tried again and arrives gives no notice', async () => {
  const c = await customer();
  const messageId = await reply(c, booking(takeSlot()));
  failing.set(c.conversationId, true);
  await expect(send(messageId)).rejects.toThrow();
  await sweep();
  await send(messageId, true);
  expect(await stateOf(messageId)).toBe('sent');
  await sweep();
  expect(await told(c)).toEqual([]);
});

it.concurrent('a meeting that a member cancelled since, or that is over, is told to nobody', async () => {
  const [c, late] = [await customer(), await customer()];
  const [slot, over] = [takeSlot(), takeSlot()];
  const messageId = await reply(c, booking(slot));
  const second = await reply(late, booking(over));
  await api('schedule.cancel', { bookingId: await bookingAt(slot) });
  await write(
    `update tenant.schedule_holds set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour'
      where tenant_id = $1::uuid and starts_at = $2::timestamptz`,
    [over.startsAt],
  );
  for (const one of [c, late]) failing.set(one.conversationId, false);
  await send(messageId);
  await send(second);
  await sweep();
  expect([await told(c), await told(late)]).toEqual([[], []]);
});

it.concurrent('another message told the customer of the meeting: that one is lost gives no notice', async () => {
  const { c } = await withMeeting();
  const again = await reply(c, [offer(), say('Yes, it is still on.')]);
  failing.set(c.conversationId, false);
  await send(again);
  await sweep();
  expect(await told(c)).toEqual([]);
});

// ---------- what no send job sees ----------

it.concurrent('the provider says later that it did not deliver the message, or the send job died before the notice: the sweep tells staff', async () => {
  const c = await customer();
  const slot = takeSlot();
  const messageId = await reply(c, booking(slot));
  await send(messageId);
  const [sent] = await rows<{ id: string }>(
    t,
    `select external_id as id from tenant.inbox_messages
      where tenant_id = $1::uuid and message_id = $2::uuid`,
    [messageId],
  );
  await applyStatuses(ws.db, c.channel.id, [
    {
      channel: 'test',
      externalAccountId: 'account',
      externalMessageId: sent?.id as string,
      status: 'failed',
      occurredAt: new Date().toISOString(),
      error: { code: 'undeliverable', message: '' },
    },
  ]);
  expect(await stateOf(messageId)).toBe('failed');
  await sweep();
  expect(await told(c)).toEqual([stands(slot)]);
});

const cut = () => {
  throw new Error('cut off');
};
it.concurrent.each<[string, (c: Customer, messageId: string) => Promise<unknown>]>([
  [
    'lies for more than an hour',
    (_c, id) =>
      write(
        `update tenant.inbox_messages set created_at = now() - interval '61 minutes'
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [id],
      ),
  ],
  ['is discarded', (_c, messageId) => api('inbox.messages.discardDraft', { messageId })],
  [
    'is approved and fails',
    async (c, messageId) => {
      await api('inbox.messages.approveDraft', { messageId });
      failing.set(c.conversationId, false);
      await send(messageId);
    },
  ],
])('a draft that tells of a meeting %s: staff are told of the meeting, once', async (_n, ends) => {
  const c = await customer();
  const slot = takeSlot();
  await expect(reply(c, booking(slot, cut))).rejects.toThrow('cut off');
  await toChannel(`update tenant.inbox_channels set ai_mode = 'draft'`)(c);
  const messageId = await reply(c, [offer(), say('Your meeting is booked.')]);
  expect(await stateOf(messageId)).toBe('draft');
  await sweep();
  expect(await told(c)).toEqual([]);
  await ends(c, messageId);
  await sweep();
  await sweep();
  expect(await told(c)).toEqual([stands(slot)]);
  expect(await hold(slot)).toEqual(['confirmed']);
});

it.concurrent('a handover names the meeting an earlier attempt booked, and its message is lost: staff are told', async () => {
  const c = await customer();
  const slot = takeSlot();
  await expect(reply(c, booking(slot, cut))).rejects.toThrow('cut off');
  const handoff = { reason: 'Asked for a person.', urgency: 'normal' };
  const messageId = await reply(c, [
    callTools({ name: 'handoff_to_human', input: handoff }),
    say('A colleague will take over.'),
  ]);
  failing.set(c.conversationId, false);
  await send(messageId);
  expect((await told(c)).sort()).toEqual([
    stands(slot),
    expect.stringContaining('stopped answering'),
  ]);
});

it.concurrent('a channel that stays paused: after an hour staff are told; resumed, it sends the message', async () => {
  const c = await customer();
  const slot = takeSlot();
  const messageId = await reply(c, booking(slot));
  const status = (to: string) => toChannel(`update tenant.inbox_channels set status = '${to}'`)(c);
  await status('paused');
  expect(await send(messageId)).toEqual({ again: { afterSeconds: expect.any(Number) } });
  await sweep();
  expect(await told(c)).toEqual([]);
  await write(
    `update tenant.inbox_messages set queued_at = now() - interval '61 minutes'
      where tenant_id = $1::uuid and message_id = $2::uuid`,
    [messageId],
  );
  await sweep();
  expect(await told(c)).toEqual([stands(slot)]);
  await status('active');
  await send(messageId);
  expect(await stateOf(messageId)).toBe('sent');
  await sweep();
  expect(await told(c)).toHaveLength(1);
});

// ---------- a run that died for good ----------

/** Moves what became of the time's hold into the past, as if the run had been over for so long. */
const longAgo = (slot: ScheduleSlot, minutes = 11) =>
  write(
    `update tenant.schedule_holds
        set created_at = created_at - make_interval(mins => $3),
            updated_at = updated_at - make_interval(mins => $3)
      where tenant_id = $1::uuid and starts_at = $2::timestamptz`,
    [slot.startsAt, minutes],
  );
/** The lease a run that died left behind, or that of one at work. */
const lease = (c: Customer, seconds: number) =>
  write(
    `update tenant.inbox_threads set reply_lease_until = now() + make_interval(secs => $3)
      where tenant_id = $1::uuid and conversation_id = $2::uuid`,
    [c.conversationId, seconds],
  );

it.concurrent('a run died after the booking and none follows: the sweep takes the meeting back, not before that run is over', async () => {
  const c = await customer();
  const slot = takeSlot();
  await expect(reply(c, booking(slot, cut))).rejects.toThrow('cut off');
  // Its next attempt may still come.
  await sweep();
  expect(await hold(slot)).toEqual(['confirmed']);
  await longAgo(slot);
  // A turn is under way.
  await lease(c, 40);
  await sweep();
  expect(await hold(slot)).toEqual(['confirmed']);
  await lease(c, -1);
  await sweep();
  // Another case's sweep may be at it just now.
  await vi.waitFor(async () => expect(await hold(slot)).toEqual(['cancelled']));
  expect(await told(c)).toEqual([]);
  // The conversation is free for the next turn, and there is nothing left to do.
  const thread =
    'select reply_lease_until as until from tenant.inbox_threads where tenant_id = $1::uuid and conversation_id = $2::uuid';
  await vi.waitFor(async () =>
    expect(await rows(t, thread, [c.conversationId])).toEqual([{ until: null }]),
  );
  await sweep();
  expect(await told(c)).toEqual([]);
});

it.concurrent('a run died after the cancel and none follows: the sweep tells staff that the meeting is off, once', async () => {
  const { c, slot } = await withMeeting();
  await expect(reply(c, [cancel(), cut])).rejects.toThrow('cut off');
  // As if that attempt had died before it told them.
  await write(
    `delete from tenant.notifications where tenant_id = $1::uuid and record_id = $2::uuid
        and kind = 'inbox.handoff'`,
    [c.conversationId],
  );
  await write(
    "update tenant.inbox_ai_turns set created_at = created_at - interval '20 minutes' where tenant_id = $1::uuid and conversation_id = $2::uuid",
    [c.conversationId],
  );
  await longAgo(slot);
  await sweep();
  await vi.waitFor(async () => expect(await told(c)).toEqual([isOff(slot)]));
  await sweep();
  expect(await told(c)).toHaveLength(1);
});

it('the provider says while the message is being sent that it does not deliver it: staff are told at once', async () => {
  const c = await customer();
  const slot = takeSlot();
  const messageId = await reply(c, booking(slot));
  sendHooks.afterPart = () =>
    write(
      `update tenant.inbox_message_parts set state = 'failed', error_code = 'undeliverable'
        where tenant_id = $1::uuid and message_id = $2::uuid`,
      [messageId],
    );
  try {
    await send(messageId);
  } finally {
    sendHooks.afterPart = null;
  }
  expect(await stateOf(messageId)).toBe('failed');
  expect(await told(c)).toEqual([stands(slot)]);
});

// These alone: what a sweep of another case does in between would hide what they ask.
it('a meeting of a run that died, which a member changed since, stays', async () => {
  const c = await customer();
  const slot = takeSlot();
  await expect(reply(c, booking(slot, cut))).rejects.toThrow('cut off');
  const { bindings } = await scheduleRecords(t.tenantId);
  const { typeId, fields } = bindings.schedule_booking;
  const id = await bookingAt(slot);
  const { version } = (await api('records.get', { typeId, id })) as { version: number };
  await api('records.update', {
    typeId,
    id,
    expectedVersion: version,
    values: { [fields.title]: 'Roof check' },
  });
  await longAgo(slot);
  await sweep();
  expect(await hold(slot)).toEqual(['confirmed']);
});

it('200 conversations of the day with a meeting do not hold up the sweep, nor what waits behind them', async () => {
  const now = Date.now();
  // One of eight is cancelled by a member, and is looked at each time; of the others a turn told.
  await write(
    `with made as (
       select gen_random_uuid() as lead, gen_random_uuid() as identity, gen_random_uuid() as conversation,
              gen_random_uuid() as message, gen_random_uuid() as booking, n % 8 = 0 as off,
              date_trunc('minute', now()) + make_interval(hours => 500 + n) as starts_at
         from generate_series(1, 200) n),
     identities as (
       insert into tenant.inbox_identities (tenant_id, id, channel_id, external_id, lead_id, lead_type_id)
       select $1::uuid, identity, $2::uuid, 'many-' || identity, lead, $3::uuid from made),
     threads as (
       insert into tenant.inbox_threads (tenant_id, conversation_id, type_id, channel_id, identity_id)
       select $1::uuid, conversation, $3::uuid, $2::uuid, identity from made),
     messages as (
       insert into tenant.inbox_messages (tenant_id, message_id, type_id, conversation_id, channel_id,
              direction, state, command_id, names_bookings, names_cancelled)
       select $1::uuid, message, $3::uuid, conversation, $2::uuid, 'out', 'sent', gen_random_uuid(),
              array[booking], '{}' from made),
     turns as (
       insert into tenant.inbox_ai_turns (tenant_id, id, conversation_id, seq, task, outcome, message_id,
              created_at)
       select $1::uuid, gen_random_uuid(), conversation, 1, 'inbox.reply', 'replied', message,
              now() - interval '59 minutes' from made),
     offers as (
       insert into tenant.schedule_offers (tenant_id, caller_kind, caller_key, slot_id, expires_at)
       select $1::uuid, 'inbox_lead', conversation::text,
              to_char(starts_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI"Z"'), now() + interval '1 day'
         from made)
     insert into tenant.schedule_holds (tenant_id, booking_id, type_id, starts_at, ends_at, state, source,
            caller_kind, caller_key, created_at, updated_at)
     select $1::uuid, booking, $3::uuid, starts_at, starts_at + interval '30 minutes',
            case when off then 'cancelled' else 'confirmed' end, 'ai', 'inbox_lead', lead::text,
            now() - interval '1 hour', now() - make_interval(mins => case when off then 30 else 60 end)
       from made`,
    [(await addChannel(t, 'test')).id, t.bindings.lead.typeId],
  );
  const c = await customer();
  const slot = takeSlot();
  await expect(reply(c, booking(slot, cut))).rejects.toThrow('cut off');
  await longAgo(slot);
  const started = performance.now();
  // 26 wait for 25 places, which are drawn anew each time.
  let runs = 0;
  while ((await hold(slot)).includes('confirmed') && runs < 20) {
    await sweep();
    runs += 1;
  }
  const each = (performance.now() - started) / runs;
  process.stdout.write(`a sweep with 200 conversations of the day: ${Math.round(each)} ms\n`);
  expect(await hold(slot)).toEqual(['cancelled']);
  // Those the customers were told of are left alone.
  const told = (await holdsOf(t.tenantId)).filter((h) => h.starts_at.getTime() > now + 499 * HOUR);
  expect(told.filter((h) => h.state === 'confirmed')).toHaveLength(175);
  expect(each).toBeLessThan(2_000);
});
