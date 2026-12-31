// TS10B, ninth merge of main: what the reply job does with the meetings, the emergencies and the
// notices of a turn (TINB4) when a record of it is refused because its type is being moved. Nothing of
// it is a failure: staff hear of nothing twice, no meeting stays that nobody was told of, and no
// conversation is handed over for it, also on the last attempt. The move is a real placement row in
// `switching`, so the store and the job read it as they do in a move; it begins while the model writes.
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { modelHooks } from '../../src/adapters/model.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { InboxAiLimitError, inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { replyHooks } from '../../src/inbox/ai/reply/claim.ts';
import {
  INBOX_REPLY_JOB,
  leftOver,
  REPLY_MOVING_WAIT_SECONDS,
  runReply,
} from '../../src/inbox/ai/reply/job.ts';
import { bindInbox } from '../../src/inbox/binding.ts';
import { INBOX_MESSAGE_STORED } from '../../src/inbox/ingest.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import type { StageChannel } from '../../src/inbox/stage.ts';
import { inboxText } from '../../src/inbox/text.ts';
import type { TenantState } from '../../src/middleware/tenant-state.ts';
import { bindSchedule } from '../../src/schedule/binding.ts';
import { scheduleRecords } from '../../src/schedule/records.ts';
import { type ScheduleSlot, scheduleSlots } from '../../src/schedule/slots.ts';
import { callTools, type GenerateResult, say } from '../inbox/ai/conversations.ts';
import { TEST_BUSINESS } from '../inbox/ai/fixtures.ts';
import { newCustomer, offered, toldMeeting } from '../inbox/ai/told-meeting.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  inChange,
  jobContext,
  rows,
} from '../inbox/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { setRules, testRules } from '../schedule/support.ts';

type Step = GenerateResult | (() => GenerateResult | Promise<GenerateResult>);

const AGAIN = { again: { afterSeconds: REPLY_MOVING_WAIT_SECONDS } };
const FEATURES = ['schedule.core', 'inbox.ai.reply'];
const HELLO = 'Hello, how can we help?';

let ws: Workspace;
let t: InboxTenant;
let channel: StageChannel;
let free: ScheduleSlot[];
let bookingType: string;
/** The answers of the model of the turn under way, in order. */
let steps: Step[] = [];
const moving = new Set<string>();

beforeAll(async () => {
  ws = await crmWorkspace();
  const { tenantId, db } = ws;
  const actor = { userId: null, staffId: null, requestId: 'reply-meetings-test' };
  await grantFeatures(tenantId, ['inbox.core', 'notifications.inbox', ...FEATURES]);
  const schema = await publishedSchema(tenantId);
  t = { tenantId, db, schema, bindings: await bindInbox(db, actor, schema) };
  const bindings = await bindSchedule(db, actor, schema);
  bookingType = bindings.schedule_booking.typeId;
  const settings = await setRules(
    { tenantId, db, schema, bindings },
    testRules({ timeZone: 'UTC', maxDaysAhead: 8 }, { open: '08:00', close: '13:00' }),
  );
  const { store } = await scheduleRecords(tenantId);
  const now = new Date(Date.now() + 86_400_000);
  free = await scheduleSlots({ store, bindings, settings, now, calendarBusy: [] });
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
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async () => {
      const step = steps.shift();
      if (step === undefined) throw new Error('no step left');
      return typeof step === 'function' ? step() : step;
    },
  });
}, 60_000);
afterEach(async () => {
  for (const typeId of moving) await moves(typeId, false);
});
afterAll(async () => {
  modelHooks.languageModel = null;
  replyHooks.now = () => new Date();
  if (ws) await purgeTenant(ws.tenantId);
}, 30_000);

/** The type begins to move, as the migrator writes it; or it is over. */
async function moves(typeId: string, begins = true) {
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    await c.query(
      begins
        ? `insert into tenant.record_type_placements (tenant_id, type_id, state)
           values ($1::uuid, $2::uuid, 'switching')`
        : `delete from tenant.record_type_placements where tenant_id = $1::uuid and type_id = $2::uuid`,
      [t.tenantId, typeId],
    );
    await c.query('commit');
  });
  if (begins) moving.add(typeId);
  else moving.delete(typeId);
}
const messageType = () => t.bindings.inbox_message.typeId;

// ---------- a customer, and one attempt of the job ----------

interface Customer {
  conversationId: string;
  leadId: string;
}
const customer = (text = 'Can someone come?'): Promise<Customer> =>
  newCustomer(t, channel, `v-${newId()}`, text, { assignee: ws.members.admin.userId });

async function reply(c: Customer, given: Step[], { lastAttempt = true, agoSeconds = 0 } = {}) {
  steps = [...given];
  const id = newId();
  const context: JobContext = {
    job: INBOX_REPLY_JOB,
    tenantId: t.tenantId,
    attempt: lastAttempt && agoSeconds === 0 ? 5 : 1,
    lastAttempt,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db: ws.db,
    actor: { userId: null, staffId: null, requestId: `job:${id}` },
    event: {
      id,
      topic: INBOX_MESSAGE_STORED,
      payload: { conversationId: c.conversationId, direction: 'in' } as Json,
      createdAt: new Date(Date.now() - agoSeconds * 1000),
    },
    idempotencyKey: `${INBOX_REPLY_JOB}:${id}`,
    commit: (change) => commitChange(ws.db, change),
  };
  const result = await runReply(context);
  expect(steps, 'steps not asked for').toEqual([]);
  return result;
}

/** Books a free time that was offered in the conversation, then goes on with `last`. */
function booking(c: Customer, ...last: Step[]): Step[] {
  const slot = free.shift();
  if (!slot) throw new Error('no free time left');
  return [
    async () => {
      await offered(t, c.conversationId, slot.id);
      return callTools({ name: 'book_meeting', input: { slot_id: slot.id } });
    },
    ...last,
  ];
}
const cancel = () => callTools({ name: 'cancel_meeting', input: { reason: 'Changed plans.' } });
const emergency = () =>
  callTools({
    name: 'handoff_to_human',
    input: { reason: 'Gas smell in the house.', urgency: 'high' },
  });
const cut = () => {
  throw new Error('cut off');
};
const atLimit = () => {
  throw new InboxAiLimitError(t.tenantId, 0);
};
/** `step`, once `typeId` has begun to move. */
const whileMoving = (typeId: () => string, step: Step) => async () => {
  await moves(typeId());
  return typeof step === 'function' ? step() : step;
};

// ---------- what is there after a run ----------

const bookings = async (c: Customer) =>
  (
    await rows<{ state: string }>(
      t,
      `select state from tenant.schedule_holds where tenant_id = $1::uuid and caller_key = $2
        order by created_at, booking_id`,
      [c.leadId],
    )
  ).map((row) => row.state);
/** What staff were told of the conversation: the kind and what the notice says beside its ids. */
const told = async (c: Customer) =>
  (
    await rows<{ kind: string; subject: Record<string, unknown> }>(
      t,
      `select kind, subject from tenant.notifications
        where tenant_id = $1::uuid and record_id = $2::uuid and kind <> 'inbox.message.received'
        order by created_at, id`,
      [c.conversationId],
    )
  ).map(({ kind, subject }) => {
    if (subject.meeting) return `${kind} meeting ${subject.meeting}`;
    if (subject.cause) return `${kind} ${subject.cause}`;
    return 'emergencySeq' in subject ? `${kind} emergency` : kind;
  });
const turns = async (c: Customer) =>
  (
    await rows<{ outcome: string }>(
      t,
      `select outcome from tenant.inbox_ai_turns
        where tenant_id = $1::uuid and conversation_id = $2::uuid order by created_at`,
      [c.conversationId],
    )
  ).map((row) => row.outcome);
const thread = async (c: Customer) =>
  (
    await rows(
      t,
      `select handled_through_seq as handled, reply_lease_until as lease,
              ai_paused_until is not null as paused
         from tenant.inbox_threads where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [c.conversationId],
    )
  )[0];
const WAITS = { handled: 0, lease: null, paused: false };
/** The texts to the customer, as their records hold them. */
async function said(c: Customer): Promise<string[]> {
  const sent = await rows<{ id: string }>(
    t,
    `select message_id as id from tenant.inbox_messages
      where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'`,
    [c.conversationId],
  );
  const { store, bindings } = await inboxRecords(t.tenantId);
  const { typeId, fields } = bindings.inbox_message;
  const found = await store.getMany(
    typeId,
    sent.map((row) => row.id),
  );
  return found.map((record) => String(record.values[fields.body]));
}
const replyJobs = async (c: Customer) =>
  (
    await rows(
      t,
      `select 1 from tenant.outbox where tenant_id = $1::uuid and topic = 'job.inbox.reply'
          and payload->>'conversationId' = $2`,
      [c.conversationId],
    )
  ).length;

// ---------- the cases ----------

it('a booking that is refused for the move hands nobody over, also when the guard refuses what the model made of it', async () => {
  for (const text of ['We will get back to you.', 'You get it for $9,999.']) {
    const c = await customer();
    const given = booking(c, say(text));
    given[0] = whileMoving(() => bookingType, given[0] as Step);
    expect(await reply(c, given)).toEqual(AGAIN);
    expect([await turns(c), await told(c), await said(c)]).toEqual([[], [], []]);
    expect(await thread(c)).toEqual(WAITS);
    await moves(bookingType, false);
    await reply(c, [say(HELLO)]);
    expect(await turns(c)).toEqual(['replied']);
  }
});

it('an emergency in a turn whose text is refused for the move is told at once, and once', async () => {
  const c = await customer('It smells of gas here.');
  const text = say('Leave the house now. A person will call you.');
  expect(await reply(c, [emergency(), whileMoving(messageType, text)])).toEqual(AGAIN);
  expect(await told(c)).toEqual(['inbox.handoff emergency']);
  expect([await turns(c), await thread(c)]).toEqual([[], WAITS]);
  // While the messages move, no model is asked and nobody is told anything.
  expect(await reply(c, [])).toEqual(AGAIN);
  await moves(messageType(), false);
  expect(await reply(c, [emergency(), text])).toBeUndefined();
  expect(await told(c)).toEqual(['inbox.handoff emergency']);
  expect(await turns(c)).toEqual(['handoff']);
  expect(await said(c)).toEqual([expect.stringContaining('Leave the house now.')]);
});

it('a handover whose text is refused for the move is not written before its text can be', async () => {
  const c = await customer('Can I talk to a person?');
  const hand = callTools({
    name: 'handoff_to_human',
    input: { reason: 'They ask for a person.', urgency: 'normal' },
  });
  const text = say('A person will call you.');
  expect(await reply(c, [hand, whileMoving(messageType, text)])).toEqual(AGAIN);
  expect([await turns(c), await told(c), await thread(c)]).toEqual([[], [], WAITS]);
  await moves(messageType(), false);
  await reply(c, [hand, text]);
  expect([await turns(c), await told(c)]).toEqual([['handoff'], ['inbox.handoff']]);
  expect(await said(c)).toEqual([expect.stringContaining('A person will call you.')]);
});

it('a meeting the turn cancelled before its text was refused is told to staff once', async () => {
  const c = await customer();
  await toldMeeting(t, c.conversationId, (free.shift() as ScheduleSlot).id);
  const text = say('Your meeting is cancelled.');
  expect(await reply(c, [cancel(), whileMoving(messageType, text)])).toEqual(AGAIN);
  expect(await bookings(c)).toEqual(['cancelled']);
  expect(await told(c)).toEqual(['inbox.handoff meeting cancelled']);
  expect(await thread(c)).toEqual(WAITS);
  await moves(messageType(), false);
  await reply(c, [say(HELLO)]);
  expect(await told(c)).toEqual(['inbox.handoff meeting cancelled']);
  expect(await turns(c)).toEqual(['replied', 'replied']);
});

it('a meeting the turn booked before its text was refused is told by the next run, or taken back', async () => {
  for (const names of [true, false]) {
    const c = await customer();
    const text = say('Your meeting is booked.');
    expect(await reply(c, booking(c, whileMoving(messageType, text)))).toEqual(AGAIN);
    expect([await bookings(c), await told(c), await turns(c)]).toEqual([['confirmed'], [], []]);
    await moves(messageType(), false);
    const offer = callTools({ name: 'offer_times', input: { preference: null, count: 1 } });
    await reply(c, names ? [offer, text] : [say(HELLO)]);
    expect(await bookings(c)).toEqual([names ? 'confirmed' : 'cancelled']);
    expect([await told(c), await turns(c)]).toEqual([[], ['replied']]);
  }
});

it('the AI is turned off while the run waits for the move: the run that comes back takes the meeting back', async () => {
  const c = await customer();
  const text = say('Your meeting is booked.');
  expect(await reply(c, booking(c, whileMoving(messageType, text)))).toEqual(AGAIN);
  await moves(messageType(), false);
  const turn = (enabled: boolean) =>
    inChange(ws.db, (tx) =>
      tx.query(
        `update tenant.inbox_settings set ai = jsonb_set(ai, '{enabled}', $2::jsonb)
          where tenant_id = $1::uuid`,
        [tx.tenantId, JSON.stringify(enabled)],
      ),
    );
  await turn(false);
  try {
    // A run that comes back is a first attempt again.
    await reply(c, [], { agoSeconds: REPLY_MOVING_WAIT_SECONDS });
  } finally {
    await turn(true);
  }
  expect([await bookings(c), await told(c)]).toEqual([['cancelled'], []]);
});

it('a meeting that cannot be taken back while the bookings move keeps no answer back, is not told as one that stands, and goes after the move', async () => {
  const c = await customer();
  await expect(reply(c, booking(c, cut), { lastAttempt: false })).rejects.toThrow('cut off');
  await moves(bookingType);
  expect(await reply(c, [say(HELLO)])).toEqual(AGAIN);
  expect([await turns(c), await said(c)]).toEqual([['replied'], [expect.stringContaining(HELLO)]]);
  // The run that comes back asks no model, and answers `again` until the move is over.
  expect(await reply(c, [])).toEqual(AGAIN);
  expect([await bookings(c), await told(c)]).toEqual([['confirmed'], []]);
  expect(await thread(c)).toEqual({ handled: 1, lease: null, paused: false });
  await moves(bookingType, false);
  expect(await reply(c, [])).toBeUndefined();
  expect([await bookings(c), await told(c)]).toEqual([['cancelled'], []]);
});

it('a lost turn whose meeting cannot be taken back while the bookings move comes back for it', async () => {
  const c = await customer();
  const lost = async () => {
    await moves(bookingType);
    // Another turn answered.
    await inChange(ws.db, (tx) =>
      tx.query(
        `update tenant.inbox_threads set handled_through_seq = message_seq
          where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [tx.tenantId, c.conversationId],
      ),
    );
    return say('Your meeting is booked.');
  };
  expect(await reply(c, booking(c, lost))).toEqual(AGAIN);
  expect([await bookings(c), await told(c), await turns(c)]).toEqual([['confirmed'], [], []]);
  await moves(bookingType, false);
  await reply(c, []);
  expect([await bookings(c), await told(c)]).toEqual([['cancelled'], []]);
});

it('the sweep leaves such a meeting alone while the bookings move, and queues the customer no run each time', async () => {
  const c = await customer();
  await expect(reply(c, booking(c, cut), { lastAttempt: false })).rejects.toThrow('cut off');
  const before = await replyJobs(c);
  const sweeps = () =>
    leftOver(jobContext(t, newId()), c.conversationId, FEATURES, { answer: true });
  await moves(bookingType);
  for (let n = 0; n < 2; n += 1) expect(await sweeps()).toEqual(AGAIN);
  expect([await bookings(c), await told(c), await thread(c)]).toEqual([['confirmed'], [], WAITS]);
  expect(await replyJobs(c)).toBe(before);
  await moves(bookingType, false);
  await sweeps();
  expect([await bookings(c), await told(c)]).toEqual([['cancelled'], []]);
  expect(await replyJobs(c)).toBe(before + 1);
});

const SAFETY = inboxText('ai.cannotAnswer.notice', { safety: '' }).trim().slice(0, 30);

it('the last attempt reaches no model and the notice to the writer is refused for the move: the failure waits with it', async () => {
  const c = await customer('Water comes through the ceiling.');
  expect(await reply(c, [whileMoving(messageType, cut)])).toEqual(AGAIN);
  expect([await turns(c), await told(c), await thread(c)]).toEqual([[], [], WAITS]);
  await moves(messageType(), false);
  await expect(reply(c, [cut])).rejects.toThrow('cut off');
  expect(await turns(c)).toEqual(['failed']);
  expect(await told(c)).toEqual(['inbox.unanswered unreachable']);
  expect(await said(c)).toEqual([expect.stringContaining(SAFETY)]);
  expect(await thread(c)).toEqual({ handled: 0, lease: null, paused: true });
});

it('at the AI limit the notice that is refused for the move goes out after it, and staff are told once', async () => {
  const c = await customer('Water comes through the ceiling.');
  expect(await reply(c, [whileMoving(messageType, atLimit)])).toEqual(AGAIN);
  expect([await turns(c), await told(c), await thread(c)]).toEqual([[], [], WAITS]);
  await moves(messageType(), false);
  await reply(c, [atLimit]);
  await reply(c, [atLimit]);
  expect(await turns(c)).toEqual(['limit']);
  expect(await told(c)).toEqual(['inbox.unanswered limit']);
  expect(await said(c)).toEqual([expect.stringContaining(SAFETY)]);
});
