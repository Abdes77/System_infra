// What becomes of a meeting when the turn that booked or cancelled it does not reach the customer
// (TINB4S08e), through `runReply` with a scripted model and the real booking tools: another was
// faster (a member's answer or takeover, an opt-out, another turn), the run was cut off, or it ended
// without a word. A meeting the turn booked is taken back: record, hold and calendar event. One from
// before stays. One the customer cancelled stays cancelled, and staff are told. A take-back that fails
// is told to staff. No meeting is left that nobody was told of.
//
// The cases run at the same time, each with a customer and a time of its own: one model answers all
// their turns, by the mark in the customer's messages.
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext } from '@erp/jobs';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { modelHooks } from '../../../src/adapters/model.ts';
import { publishedSchema } from '../../../src/binding/by-keys.ts';
import { InboxAiLimitError, inboxModelHooks } from '../../../src/inbox/ai/model.ts';
import { holdLease, replyHooks } from '../../../src/inbox/ai/reply/claim.ts';
import { commitTurn, tellMeeting } from '../../../src/inbox/ai/reply/commit.ts';
import { plainDecision } from '../../../src/inbox/ai/reply/generate.ts';
import { INBOX_REPLY_JOB, leftOver, runReply } from '../../../src/inbox/ai/reply/job.ts';
import { takeBack } from '../../../src/inbox/ai/reply/meeting.ts';
import { bindInbox } from '../../../src/inbox/binding.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../../src/inbox/ingest.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import { sweepInbox } from '../../../src/inbox/sweep.ts';
import type { TenantState } from '../../../src/middleware/tenant-state.ts';
import { recipientAccess } from '../../../src/notifications/recipient.ts';
import { type RenderRow, renderMany } from '../../../src/notifications/render.ts';
import { bindSchedule } from '../../../src/schedule/binding.ts';
import {
  SCHEDULE_CALENDARS_SYNC_JOB,
  syncCalendars,
} from '../../../src/schedule/calendars/sync.ts';
import { scheduleRecords } from '../../../src/schedule/records.ts';
import { type ScheduleSlot, scheduleSlots } from '../../../src/schedule/slots.ts';
import { testApp } from '../../../src/testing.ts';
import { answer, crmWorkspace, type Member, type Workspace } from '../../procedures/support.ts';
import {
  addGoogleConnection,
  CALENDAR_FEATURES,
  type CalendarFake,
  startCalendarFake,
} from '../../schedule/calendar-fake.ts';
import { asMigrator, type HoldRowOfTest, setRules, testRules } from '../../schedule/support.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  inChange,
  jobContext,
  messageRow,
  rows,
  testMessage,
} from '../support.ts';
import { callTools, type GenerateResult, say } from './conversations.ts';
import { TEST_BUSINESS } from './fixtures.ts';
import { newCustomer, offered, toldMeeting } from './told-meeting.ts';

vi.mock('../../../src/binding/by-keys.ts', async (original) =>
  (await import('../published-once.ts')).publishedOnce(await original()),
);

// The real code; the next cancel of a booking in `cancels`, and the next notification about a
// conversation in `notices`, loses the connection first.
const lost = vi.hoisted(() => ({ cancels: new Set<string>(), notices: new Set<string>() }));
/** Called when the cancel of the booking is done, before its caller goes on. */
const cancelled = vi.hoisted(() => new Map<string, () => Promise<void>>());
vi.mock('../../../src/schedule/book.ts', async (original) => {
  const real = await original<typeof import('../../../src/schedule/book.ts')>();
  const cancelBooking: typeof real.cancelBooking = async (input) => {
    if (lost.cancels.delete(input.bookingId)) throw new Error('connection lost');
    const record = await real.cancelBooking(input);
    await cancelled.get(input.bookingId)?.();
    return record;
  };
  return { ...real, cancelBooking };
});
vi.mock('../../../src/notifications/notify.ts', async (original) => {
  const real = await original<typeof import('../../../src/notifications/notify.ts')>();
  const notify: typeof real.notify = async (tx, input, options) => {
    if (lost.notices.delete(input.recordId ?? '')) throw new Error('connection lost');
    return real.notify(tx, input, options);
  };
  return { ...real, notify };
});

type CallOptions = MockLanguageModelV4['doGenerateCalls'][number];
type Step =
  | GenerateResult
  | ((call: CallOptions, conversationId: string) => GenerateResult | Promise<GenerateResult>);

const CALENDAR = 'owner@acme-calendar.test';
const actor = { userId: null, staffId: null, requestId: 'lost-turn-test' };
const app = testApp();
let ws: Workspace;
let t: InboxTenant;
let channel: StageChannel;
let fake: CalendarFake;
/** Free times, in order; each booking takes the next one. */
let free: ScheduleSlot[];
/** The steps of the turns under way, by the customer's mark; the last one is asked. */
const scripts = new Map<string, Step[][]>();
/** The conversation of each mark. */
const conversations = new Map<string, string>();

beforeAll(async () => {
  fake = await startCalendarFake();
  fake.google.calendars.set(CALENDAR, { summary: 'A', accessRole: 'owner', events: [] });
  ws = await crmWorkspace();
  const { tenantId, db } = ws;
  await grantFeatures(tenantId, [
    'schedule.core',
    'inbox.core',
    'inbox.ai.reply',
    'notifications.inbox',
    ...CALENDAR_FEATURES,
  ]);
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
  await asMigrator(
    tenantId,
    `insert into tenant.schedule_calendars (tenant_id, connection_id, provider, calendar_id)
     values ($1::uuid, $2::uuid, 'google_calendar', $3)`,
    [tenantId, await addGoogleConnection(db, actor), CALENDAR],
  );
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
    doGenerate: async (options) => {
      const prompt = JSON.stringify(options.prompt);
      // Of a lead in two conversations a prompt has both marks: the one with steps left is asked.
      const mark = [...scripts.keys()].find(
        (from) => prompt.includes(from) && (scripts.get(from)?.at(-1)?.length ?? 0) > 0,
      );
      const step = scripts
        .get(mark ?? '')
        ?.at(-1)
        ?.shift();
      if (step === undefined) throw new Error('no step left');
      if (typeof step !== 'function') return step;
      return step(options, conversations.get(mark ?? '') ?? '');
    },
  });
}, 60_000);
afterAll(async () => {
  modelHooks.languageModel = null;
  replyHooks.now = () => new Date();
  await fake.close();
  expect(lost).toEqual({ cancels: new Set(), notices: new Set() });
}, 30_000);

// ---------- a customer, the reply job, and who may be faster ----------

interface Customer {
  /** Their id on the channel, and the mark in what they write. */
  from: string;
  conversationId: string;
  leadId: string;
}
async function writes(from: string, text = 'Can someone come?', email?: string): Promise<string> {
  const written = text === 'STOP' ? text : `${text} (${from})`;
  const { messageId } = await stageInbound(
    ws.db,
    channel,
    testMessage({ from, text: written, ...(email ? { email } : {}) }),
  );
  await ingestStaged(jobContext(t, messageId), { schemaOf: async () => t.schema });
  return (await messageRow(t, messageId))?.conversation_id as string;
}
async function customer(email?: string): Promise<Customer> {
  const from = `v-${newId()}`;
  if (email === undefined) {
    const text = `Can someone come? (${from})`;
    return {
      from,
      ...(await newCustomer(t, channel, from, text, { assignee: ws.members.admin.userId })),
    };
  }
  const conversationId = await writes(from, undefined, email);
  const [row] = await rows<{ id: string }>(
    t,
    `select i.lead_id as id from tenant.inbox_threads th
       join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
      where th.tenant_id = $1::uuid and th.conversation_id = $2::uuid`,
    [conversationId],
  );
  return { from, conversationId, leadId: row?.id as string };
}

/** One attempt of `inbox.reply`: each model call answers the next step, and all are taken. */
async function reply(
  c: Customer,
  steps: Step[],
  { lastAttempt = false, signal = new AbortController().signal, attempt = 1 } = {},
) {
  const left = [...steps];
  scripts.set(c.from, [...(scripts.get(c.from) ?? []), left]);
  conversations.set(c.from, c.conversationId);
  const id = newId();
  const context: JobContext = {
    job: INBOX_REPLY_JOB,
    tenantId: t.tenantId,
    attempt,
    lastAttempt,
    signal,
    db: ws.db,
    actor: { userId: null, staffId: null, requestId: `job:${id}` },
    event: {
      id,
      topic: INBOX_MESSAGE_STORED,
      payload: {
        conversationId: c.conversationId,
        messageId: newId(),
        direction: 'in',
        author: 'customer',
      } as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_REPLY_JOB}:${id}`,
    commit: (change) => commitChange(ws.db, change),
  };
  try {
    return await runReply(context);
  } finally {
    scripts.get(c.from)?.pop();
    expect(left, 'steps not asked for').toEqual([]);
  }
}

const api = async (path: string, input: unknown, as: Member = ws.members.admin) => {
  const res = await answer<Record<string, unknown>>(app.as(as.session, ws.host).call(path, input));
  expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};
const lease = (c: Customer, sql: string) =>
  inChange(ws.db, (tx) =>
    tx.query(
      `update tenant.inbox_threads set reply_lease_until = ${sql}
        where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [tx.tenantId, c.conversationId],
    ),
  );

const memberAnswers = (c: Customer) =>
  api('inbox.messages.send', {
    leadId: c.leadId,
    conversationId: c.conversationId,
    text: 'I will look into it.',
    commandId: newId(),
  });
const memberPauses = (c: Customer) => api('inbox.conversations.takeOver', { id: c.conversationId });
const optsOut = (c: Customer) => writes(c.from, 'STOP');
/** Another turn, after the lease of this one ran out. */
const anotherTurn =
  (...steps: Step[]) =>
  async (c: Customer) => {
    await lease(c, 'null');
    await reply(c, steps);
  };

const resultsOf = (options: CallOptions, name: string): string[] =>
  options.prompt.flatMap((message) =>
    message.role === 'tool'
      ? message.content.flatMap((part) =>
          part.type === 'tool-result' && part.toolName === name
            ? [String((part.output as { value?: unknown }).value)]
            : [],
        )
      : [],
  );
const offer = (preference: string | null = null) =>
  callTools({ name: 'offer_times', input: { preference, count: 1 } });
const cancel = () => callTools({ name: 'cancel_meeting', input: { reason: 'Changed plans.' } });
const cut = () => {
  throw new Error('cut off');
};
const DONE = say('Thanks, that is noted.');
const SILENT = say('<no_reply/>');

const DAY = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
const TIME = new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone: 'UTC' });
/** Books a time an earlier turn offered; `when.label` is the time as the tool said it. */
function booking(when: { label: string }, last: Step = DONE): Step[] {
  const slot = free.shift();
  if (!slot) throw new Error('no free time left');
  return [
    async (_options, conversationId) => {
      await offered(t, conversationId, slot.id);
      return callTools({ name: 'book_meeting', input: { slot_id: slot.id } });
    },
    async (options, conversationId) => {
      const said = resultsOf(options, 'book_meeting').at(-1) ?? '';
      when.label = /^Booked: (.*)\.$/m.exec(said)?.[1] ?? '';
      expect(when.label, said).not.toBe('');
      return typeof last === 'function' ? last(options, conversationId) : last;
    },
  ];
}
/** A customer whose meeting an earlier turn booked and told them of, and whose message waits. */
async function withMeeting() {
  const c = await customer();
  const slot = free.shift();
  if (!slot) throw new Error('no free time left');
  return { c, label: await toldMeeting(t, c.conversationId, slot.id) };
}

// ---------- what is there after a run ----------

/** The workspace's holds, over the open connection: `holdsOf` makes a new one for each look. */
const holdsNow = () =>
  rows<Pick<HoldRowOfTest, 'booking_id' | 'starts_at' | 'state' | 'caller_key'>>(
    t,
    `select booking_id, starts_at, state, caller_key from tenant.schedule_holds
      where tenant_id = $1::uuid order by starts_at, booking_id`,
  );
const live = async (c: Customer) =>
  (await holdsNow()).filter((h) => h.caller_key === c.leadId && h.state !== 'cancelled');
/** Each booking of the customer as its record says, oldest first. */
async function bookings(c: Customer) {
  const { store, bindings } = await scheduleRecords(t.tenantId);
  const { typeId, fields } = bindings.schedule_booking;
  const ids = (await holdsNow())
    .filter((h) => h.caller_key === c.leadId)
    .map((h) => h.booking_id)
    .sort();
  const records = await store.getMany(typeId, ids);
  return ids.map((id) => records.find((r) => r.id === id)?.values[fields.status]);
}
/** A member's own access, made once: no case changes what one may see. */
const readers = new Map<string, ReturnType<typeof recipientAccess>>();
const readerOf = (userId: string) => {
  const access =
    readers.get(userId) ?? recipientAccess(ws.db, t.tenantId, userId, 'lost-turn-test');
  readers.set(userId, access);
  return access;
};
/** What `as` reads of the AI's notices about the conversation, through their own store. */
async function told(c: Customer, { userId }: Member = ws.members.admin): Promise<string[]> {
  const found = await rows<RenderRow>(
    t,
    `select id, kind, actor_user_id as "actorUserId", type_id as "typeId", record_id as "recordId",
            subject, text from tenant.notifications
      where tenant_id = $1::uuid and record_id = $2::uuid and user_id = $3::uuid and inbox
        and kind <> 'inbox.message.received'
      order by created_at desc, id desc`,
    [c.conversationId, userId],
  );
  if (found.length === 0) return [];
  const reader = await readerOf(userId);
  if (!reader) throw new Error('no member of the workspace');
  return (await renderMany(found, reader.store, 'en', t.tenantId)).map((n) => n.body ?? '');
}
const turns = async (c: Customer) =>
  (
    await rows<{ outcome: string }>(
      t,
      `select outcome from tenant.inbox_ai_turns
        where tenant_id = $1::uuid and conversation_id = $2::uuid order by created_at`,
      [c.conversationId],
    )
  ).map((row) => row.outcome);

const sync = (topic: string) =>
  syncCalendars({
    job: SCHEDULE_CALENDARS_SYNC_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: ws.db,
    actor,
    event: { id: newId(), topic, payload: {}, createdAt: new Date() },
    idempotencyKey: 'lost-turn-test',
    commit: (change) => commitChange(ws.db, change),
  });
/** The calendar's events of the customer's bookings. */
async function events(c: Customer) {
  const own = (await holdsNow()).filter((h) => h.caller_key === c.leadId);
  return (fake.google.calendars.get(CALENDAR)?.events ?? []).filter(
    (e) =>
      e.status !== 'cancelled' &&
      own.some((h) => h.booking_id === e.extendedProperties?.private?.hsrbBookingId),
  );
}

// ---------- the turn is lost between the booking and its commit ----------

it('with a connected calendar the event of the meeting goes too', async () => {
  const c = await customer();
  await reply(
    c,
    booking({ label: '' }, async () => {
      await sync('schedule.confirm');
      expect(await events(c)).toHaveLength(1);
      await memberAnswers(c);
      return DONE;
    }),
  );
  await sync('schedule.cancel');
  expect(await events(c)).toEqual([]);
});

it('cut off, and the AI is turned off for the workspace: the next attempt takes the meeting back', async () => {
  const c = await customer();
  await expect(reply(c, booking({ label: '' }, cut))).rejects.toThrow('cut off');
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
    await reply(c, [], { attempt: 2 });
  } finally {
    await turn(true);
  }
  expect(await bookings(c)).toEqual(['cancelled']);
});

const hello = say('Hello, how can we help?');
it.concurrent.each([
  ['a member answers', memberAnswers, []],
  ['a member pauses the AI', memberPauses, []],
  ['the customer opts out', optsOut, []],
  ['another turn answers', anotherTurn(hello), ['replied']],
] as const)('%s: the meeting the turn booked is taken back', async (_name, faster, left) => {
  const c = await customer();
  const when = { label: '' };
  const steps = booking(when, async () => {
    expect(await live(c)).toHaveLength(1);

    await faster(c);
    return DONE;
  });
  await reply(c, steps);
  expect(await live(c)).toEqual([]);
  expect(await bookings(c)).toEqual(['cancelled']);

  // Nothing of the turn is left, and there is nothing to tell.
  expect(await turns(c)).toEqual(left);
  expect(await told(c)).toEqual([]);
});

it.concurrent('another turn that knew nothing of the booking was written after it: it is taken back', async () => {
  const c = await customer();
  const steps = booking({ label: '' }, async () => {
    await commitTurn(
      { db: ws.db, actor },
      await inboxRecords(t.tenantId),
      {
        conversationId: c.conversationId,
        seq: 1,
        lease: new Date(0).toISOString(),
        aiMode: 'auto',
      },
      plainDecision('replied', { text: 'Hello, how can we help?' }),
    );
    return DONE;
  });
  await reply(c, steps);
  expect(await turns(c)).toEqual(['replied']);
  expect(await bookings(c)).toEqual(['cancelled']);
});

it.concurrent('the turn that was faster told the customer of the meeting: it stands', async () => {
  const c = await customer();
  const when = { label: '' };
  const tells = anotherTurn(offer(), (options) => {
    expect(resultsOf(options, 'offer_times').at(-1)).toContain(`has a meeting on ${when.label}`);
    return say(`You have a meeting on ${when.label}.`);
  });
  await reply(
    c,
    booking(when, async () => {
      await tells(c);
      return DONE;
    }),
  );
  expect(await turns(c)).toEqual(['replied']);
  expect(await live(c)).toHaveLength(1);
});

it.concurrent('a meeting that stood before the lost turn stays, also when the turn booked it "again"', async () => {
  const { c } = await withMeeting();
  const [hold] = await live(c);
  const slot = `${hold?.starts_at.toISOString().slice(0, 16)}Z`;
  await reply(c, [
    offer(),
    callTools({ name: 'book_meeting', input: { slot_id: slot } }),
    async (options) => {
      expect(resultsOf(options, 'book_meeting').at(-1)).toContain('Already booked');
      await memberAnswers(c);
      return DONE;
    },
  ]);
  expect(await turns(c)).toEqual(['replied']);
  expect((await live(c)).map((h) => h.booking_id)).toEqual([hold?.booking_id]);
  expect(await told(c)).toEqual([]);
});

it.concurrent('a meeting the lost turn cancelled stays cancelled, and staff are told that it is off, once', async () => {
  const { c, label } = await withMeeting();
  const conversation = await api('inbox.conversations.get', { id: c.conversationId });
  await api('inbox.conversations.assign', {
    id: c.conversationId,
    expectedVersion: (conversation.row as { version: number }).version,
    userId: ws.members.sales.userId,
  });
  await reply(c, [
    cancel(),
    async () => {
      await memberAnswers(c);
      return DONE;
    },
  ]);
  expect(await live(c)).toEqual([]);
  const off = [expect.stringMatching(new RegExp(`cancelled.*${label}`))];
  // The assignee, and the member who answered meanwhile: they may have written that it stands.
  expect(await told(c, ws.members.sales)).toEqual(off);
  expect(await told(c)).toEqual(off);
  await reply(c, []);
  expect(await told(c)).toEqual(off);
});

it.concurrent('a turn that cancelled a meeting and told the customer so: staff get no notice that it is off', async () => {
  const { c } = await withMeeting();
  await reply(c, [cancel(), say('Your meeting is cancelled.')]);
  expect(await turns(c)).toEqual(['replied', 'replied']);
  expect(await bookings(c)).toEqual(['cancelled']);
  expect(await told(c)).toEqual([]);
  await reply(c, []);
  expect(await told(c)).toEqual([]);
});

it.concurrent('a lost turn that moved a meeting: the new one is taken back, staff hear that the old one is off', async () => {
  const { c, label } = await withMeeting();
  const when = { label: '' };
  await reply(c, [
    cancel(),
    ...booking(when, async () => {
      await memberPauses(c);
      return DONE;
    }),
  ]);
  expect(await bookings(c)).toEqual(['cancelled', 'cancelled']);
  expect(await told(c)).toEqual([expect.stringMatching(new RegExp(`cancelled.*${label}`))]);
});

it.concurrent('a take-back that fails: staff are told of the meeting, once', async () => {
  const c = await customer();
  const when = { label: '' };
  await reply(
    c,
    booking(when, async () => {
      await memberAnswers(c);
      lost.cancels.add((await live(c))[0]?.booking_id ?? '');
      return DONE;
    }),
  );
  expect(await live(c)).toHaveLength(1);
  const stands = [expect.stringContaining(`it stands: ${when.label}`)];
  expect(await told(c)).toEqual(stands);
  await reply(c, []);
  expect(await told(c)).toEqual(stands);
  expect(await live(c)).toHaveLength(1);
});

it.concurrent('neither the take-back nor the notice works: the run fails, and repeated it takes the meeting back', async () => {
  const c = await customer();
  await expect(
    reply(
      c,
      booking({ label: '' }, async () => {
        await memberAnswers(c);
        lost.cancels.add((await live(c))[0]?.booking_id ?? '');
        lost.notices.add(c.conversationId);
        return DONE;
      }),
    ),
  ).rejects.toThrow('connection lost');
  expect(await live(c)).toHaveLength(1);
  await reply(c, []);
  expect(await bookings(c)).toEqual(['cancelled']);
  expect(await told(c)).toEqual([]);
});

// ---------- a run that is cut off and repeated ----------

it.concurrent('cut off after the booking, then a member paused the AI: the repeated run takes it back', async () => {
  const c = await customer();
  await expect(reply(c, booking({ label: '' }, cut))).rejects.toThrow('cut off');
  expect(await live(c)).toHaveLength(1);
  await memberPauses(c);
  // The run that died never gave its lease back: it may still be writing until the lease ends.
  await lease(c, `now() + interval '40 seconds'`);
  expect(await reply(c, [])).toEqual({ again: { afterSeconds: expect.any(Number) } });
  expect(await live(c)).toHaveLength(1);
  await lease(c, 'null');
  await reply(c, []);
  expect(await bookings(c)).toEqual(['cancelled']);
  expect(await told(c).then((all) => all.filter((body) => body.includes('meeting')))).toEqual([]);
});

it.concurrent('a run in another conversation of the lead leaves the meeting to the conversation it was booked in', async () => {
  const email = `${newId()}@example.test`;
  const c = await customer(email);
  const other = await customer(email);
  expect(other.leadId).toBe(c.leadId);
  await expect(reply(c, booking({ label: '' }, cut))).rejects.toThrow('cut off');
  await memberPauses(c);
  await reply(other, []);
  expect(await live(c)).toHaveLength(1);
  await reply(c, []);
  expect(await live(c)).toEqual([]);
});

it.concurrent('cut off after the cancel, before staff were told: the repeated run tells them', async () => {
  const { c, label } = await withMeeting();
  await expect(
    reply(c, [
      cancel(),
      async () => {
        await memberAnswers(c);
        lost.notices.add(c.conversationId);
        return cut();
      },
    ]),
  ).rejects.toThrow();
  expect(await told(c)).toEqual([]);
  await reply(c, []);
  const off = [expect.stringMatching(new RegExp(`cancelled.*${label}`))];
  expect(await told(c)).toEqual(off);
  await reply(c, []);
  expect(await told(c)).toEqual(off);
});

it.concurrent('a member’s own cancel is not told as the AI’s', async () => {
  const { c } = await withMeeting();
  const [hold] = await live(c);
  await api('schedule.cancel', { bookingId: hold?.booking_id });
  await memberAnswers(c);
  await reply(c, []);
  expect(await told(c)).toEqual([]);
});

// ---------- the other ways a run ends after a booking ----------

it.concurrent('a turn that says nothing: its meeting is taken back, and staff hear of the one it cancelled', async () => {
  const { c, label } = await withMeeting();
  await reply(c, [cancel(), ...booking({ label: '' }, SILENT)]);
  expect(await turns(c)).toEqual(['replied', 'silent']);
  expect(await bookings(c)).toEqual(['cancelled', 'cancelled']);
  expect(await told(c)).toEqual([expect.stringMatching(new RegExp(`cancelled.*${label}`))]);
});

it.concurrent.each([
  ['tells the customer', 1],
  ['does not name it, so it is taken back', 0],
] as const)(
  'the time of the run is over: it stands for the next attempt, which %s',
  async (_n, left) => {
    const c = await customer();
    const when = { label: '' };
    const time = new AbortController();
    const over = () => {
      time.abort();
      throw time.signal.reason;
    };
    await expect(reply(c, booking(when, over), { signal: time.signal })).rejects.toThrow();
    expect(await live(c)).toHaveLength(1);
    const named: Step = (options) => {
      expect(resultsOf(options, 'offer_times').at(-1)).toContain(when.label);
      return DONE;
    };
    await reply(c, left === 1 ? [offer(), named] : [DONE]);
    expect(await live(c)).toHaveLength(left);
  },
);

it.concurrent('the last attempt failed and staff heard of the conversation within the hour: it is taken back', async () => {
  const c = await customer();
  await expect(reply(c, [cut], { lastAttempt: true })).rejects.toThrow('cut off');
  expect(await told(c)).toHaveLength(1);
  await api('inbox.conversations.release', { id: c.conversationId });
  await expect(reply(c, booking({ label: '' }, cut), { lastAttempt: true })).rejects.toThrow(
    'cut off',
  );
  expect(await told(c)).toHaveLength(1);
  expect(await bookings(c)).toEqual(['cancelled']);
});

it.concurrent('the last attempt failed after a member had answered: it is taken back', async () => {
  const c = await customer();
  const steps = booking({ label: '' }, async () => {
    await memberAnswers(c);
    return cut();
  });
  await expect(reply(c, steps, { lastAttempt: true })).rejects.toThrow('cut off');
  expect(await bookings(c)).toEqual(['cancelled']);
  expect(await told(c)).toEqual([]);
});

// ---------- two conversations, two turns, and a model that cannot answer (TINB4S08i) ----------

const bodiesOf = async (c: Customer): Promise<string[]> => {
  const { items } = (await api('inbox.messages.list', {
    leadId: c.leadId,
    conversationId: c.conversationId,
  })) as { items: { row: { values: Record<string, unknown> } }[] };
  return items.map((m) => String(m.row.values[t.bindings.inbox_message.fields.body]));
};
const book = (slot: ScheduleSlot, last: Step): Step[] => {
  free.unshift(slot);
  return booking({ label: '' }, last);
};
/** One lead in two conversations, in both of which the same free time was offered. */
async function twoConversations() {
  const email = `${newId()}@example.test`;
  const [c, other] = [await customer(email), await customer(email)];
  expect(other.leadId).toBe(c.leadId);
  const slot = free.shift() as ScheduleSlot;
  const at = new Date(slot.startsAt);
  await reply(other, [offer(`${DAY.format(at)} from ${TIME.format(at)}`), DONE]);
  await writes(other.from, 'Let me think.', email);
  return { c, other, slot };
}

it.concurrent('a text in another conversation does not tell of the meeting because its time was offered there too', async () => {
  const { c, other, slot } = await twoConversations();
  await expect(reply(c, book(slot, cut))).rejects.toThrow('cut off');
  await lease(c, `now() + interval '40 seconds'`);
  await reply(other, [DONE]);
  expect(await turns(other)).toEqual(['replied', 'replied']);
  expect(await live(c)).toHaveLength(1);
  await lease(c, 'null');
  await reply(c, [DONE]);
  expect(await bookings(c)).toEqual(['cancelled']);
});

it.concurrent('the meeting of a turn under way in another conversation is left to that turn', async () => {
  const { c, other, slot } = await twoConversations();
  await reply(
    c,
    book(slot, async () => {
      await reply(other, [DONE]);
      return DONE;
    }),
  );
  expect(await turns(other)).toEqual(['replied', 'replied']);
  expect(await turns(c)).toEqual(['replied']);
  expect(await bookings(c)).toEqual(['confirmed']);
});

it.concurrent('a turn that outlived its lease does not tell of a meeting whose conversation another run holds by then', async () => {
  const c = await customer();
  const context = jobContext(t, newId());
  let held: Awaited<ReturnType<typeof holdLease>> = null;
  const outcome = await reply(
    c,
    booking({ label: '' }, async () => {
      await lease(c, `now() - interval '1 second'`);
      held = await holdLease(context, c.conversationId);
      return say('Your meeting is booked.');
    }),
  );
  expect(held).not.toBeNull();
  // That run decides about the meeting, which it has not looked at yet.
  expect(await bookings(c)).toEqual(['confirmed']);
  expect(await turns(c)).toEqual([]);
  expect(outcome).toEqual({ again: { afterSeconds: expect.any(Number) } });
});

it.concurrent('a meeting that is taken back while a turn in another conversation tells of it: the text is not sent, and the run comes back', async () => {
  const email = `${newId()}@example.test`;
  const [c, other] = [await customer(email), await customer(email)];
  const when = { label: '' };
  await expect(reply(c, booking(when, cut))).rejects.toThrow('cut off');
  const outcome = await reply(other, [
    offer(),
    async (options) => {
      expect(resultsOf(options, 'offer_times').at(-1)).toContain(when.label);
      // As the sweep does for a run that died.
      await leftOver(jobContext(t, newId()), c.conversationId, ['schedule.core']);
      return say('Yes, it is still on.');
    },
  ]);
  expect(await bookings(c)).toEqual(['cancelled']);
  expect(outcome).toEqual({ again: { afterSeconds: 1 } });
  expect(await turns(other)).toEqual([]);
  // The run that comes back finds its conversation free, and answers.
  await reply(other, [say('Which day suits you?')]);
  expect(await turns(other)).toEqual(['replied']);
});

it.concurrent('a text that told of the meeting in the moment it was taken back: staff are told that it is off', async () => {
  const { c, label } = await withMeeting();
  const [hold] = await live(c);
  await takeBack(
    { db: ws.db, features: ['schedule.core'], conversationId: c.conversationId, now: new Date() },
    hold?.booking_id ?? '',
  );
  // The turn was written right after the booking's record.
  await inChange(ws.db, (tx) =>
    tx.query(
      `update tenant.inbox_ai_turns set created_at = clock_timestamp()
        where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [tx.tenantId, c.conversationId],
    ),
  );
  await leftOver(jobContext(t, newId()), c.conversationId, ['schedule.core']);
  expect(await told(c)).toEqual([expect.stringMatching(new RegExp(`cancelled.*${label}`))]);
});

it.concurrent('a turn that outlived its lease does not tell of the meeting the next turn has just taken back', async () => {
  const c = await customer();
  let second: Promise<unknown> = Promise.resolve();
  let over = () => {};
  const first = new Promise<void>((resolve) => {
    over = resolve;
  });
  await reply(
    c,
    booking({ label: '' }, async () => {
      await lease(c, `now() - interval '1 second'`);
      const id = (await live(c))[0]?.booking_id ?? '';
      // The second turn waits right after the take-back until this one is over.
      await new Promise<void>((resolve) => {
        cancelled.set(id, async () => {
          cancelled.delete(id);
          resolve();
          await first;
        });
        second = reply(c, [say('Hello, how can we help?')]);
      });
      return say('Your meeting is booked.');
    }),
  ).finally(() => over());
  await second;
  const said = (await bodiesOf(c)).join(' ');
  expect(said).toContain('Hello, how can we help?');
  expect(said).not.toContain('Your meeting is booked.');
  expect(await turns(c)).toEqual(['replied']);
  expect(await bookings(c)).toEqual(['cancelled']);
});

it.concurrent('a turn that outlived its lease, whose meeting the sweep has just taken back: the run comes back and answers', async () => {
  const c = await customer();
  await expect(reply(c, booking({ label: '' }, cut))).rejects.toThrow('cut off');
  const run = await reply(c, [
    offer(),
    async () => {
      await lease(c, `now() - interval '1 second'`);
      await leftOver(jobContext(t, newId()), c.conversationId, ['schedule.core', 'inbox.ai.reply']);
      return say('Your meeting is booked.');
    },
  ]);
  expect(await bookings(c)).toEqual(['cancelled']);
  expect(await turns(c)).toEqual([]);
  // No other turn answers the customer, whose message still waits.
  expect(run).toEqual({ again: { afterSeconds: expect.any(Number) } });
  await reply(c, [hello]);
  expect(await turns(c)).toEqual(['replied']);
});

it.concurrent('a turn that outlived its lease leaves alone what the turn under way has booked', async () => {
  const c = await customer();
  let third: Promise<unknown> = Promise.resolve();
  let over = () => {};
  const first = new Promise<void>((resolve) => {
    over = resolve;
  });
  await reply(c, [
    async () => {
      await anotherTurn(hello)(c);
      await writes(c.from, 'Please book me in.');
      await new Promise<void>((booked) => {
        const waits = async () => {
          booked();
          await first;
          return say('Your meeting is booked.');
        };
        third = reply(c, booking({ label: '' }, waits));
      });
      return DONE;
    },
  ]).finally(() => over());
  await third;
  expect((await bodiesOf(c)).join(' ')).toContain('Your meeting is booked.');
  expect(await bookings(c)).toEqual(['confirmed']);
});

it.concurrent('while a meeting nobody was told of is taken back, no turn starts that could tell of it', async () => {
  const c = await customer();
  await expect(reply(c, booking({ label: '' }, cut))).rejects.toThrow('cut off');
  const id = (await live(c))[0]?.booking_id ?? '';
  let meanwhile: unknown;
  cancelled.set(id, async () => {
    cancelled.delete(id);
    meanwhile = await reply(c, []);
  });
  await leftOver(jobContext(t, newId()), c.conversationId, ['schedule.core', 'inbox.ai.reply']);
  expect(meanwhile).toEqual({ again: { afterSeconds: expect.any(Number) } });
  expect(await bookings(c)).toEqual(['cancelled']);
  await reply(c, [hello]);
  expect(await turns(c)).toEqual(['replied']);
});

const atLimit = () => {
  throw new InboxAiLimitError(t.tenantId, 0);
};
const LIMIT = 'The AI limit of the day or the month';

it.concurrent('the AI cannot answer and the customer opts out: the notice names no meeting that was just taken back', async () => {
  const c = await customer();
  await expect(reply(c, booking({ label: '' }, cut))).rejects.toThrow('cut off');
  await reply(c, [
    async () => {
      await optsOut(c);
      return atLimit();
    },
  ]);
  expect(await bookings(c)).toEqual(['cancelled']);
  expect(await told(c)).toHaveLength(1);
  // A later run does not take the meeting for one staff knew of and the customer had cancelled.
  await reply(c, []);
  expect(await told(c)).toEqual([expect.not.stringMatching(/cancel/)]);
});

it.concurrent('the AI cannot answer and staff heard so within the hour: the meeting of the attempt before is taken back', async () => {
  const c = await customer();
  await reply(c, [atLimit]);
  expect(await told(c)).toEqual([expect.stringContaining(LIMIT)]);
  await writes(c.from, 'One more thing.');
  await expect(reply(c, booking({ label: '' }, cut))).rejects.toThrow('cut off');
  await reply(c, [atLimit]);
  expect(await told(c)).toHaveLength(1);
  expect(await bookings(c)).toEqual(['cancelled']);
});

it('the AI cannot answer and the notice that names the meeting is held back: the meeting is taken back', async () => {
  const c = await customer();
  await expect(reply(c, booking({ label: '' }, cut))).rejects.toThrow('cut off');
  // The notices of the hour are used up by other conversations.
  await inChange(ws.db, (tx) =>
    tx.query(
      `insert into tenant.notifications (tenant_id, id, user_id, kind, type_id, record_id, subject)
       select $1::uuid, gen_random_uuid(), $2::uuid, 'inbox.unanswered', $3::uuid, r.id,
              jsonb_build_object('conversationId', r.id, 'cause', 'limit')
         from (select gen_random_uuid() as id from generate_series(1, 30)) r`,
      [tx.tenantId, ws.members.admin.userId, t.bindings.inbox_conversation.typeId],
    ),
  );
  await reply(c, [atLimit]);
  expect(await told(c)).toEqual([]);
  expect(await bookings(c)).toEqual(['cancelled']);
});

it('one meeting that can be neither taken back nor told of keeps no other from the sweep', async () => {
  const cutOff = async () => {
    const c = await customer();
    await expect(reply(c, booking({ label: '' }, cut))).rejects.toThrow('cut off');
    return { c, id: (await live(c))[0]?.booking_id ?? '' };
  };
  const [one, two] = await Promise.all([cutOff(), cutOff()]);
  await inChange(ws.db, (tx) =>
    tx.query(
      `update tenant.schedule_holds
          set created_at = created_at - interval '11 minutes', updated_at = updated_at - interval '11 minutes'
        where tenant_id = $1::uuid and booking_id = any($2::uuid[])`,
      [tx.tenantId, [one.id, two.id]],
    ),
  );
  const sweep = (signal = new AbortController().signal) =>
    sweepInbox(
      { ...jobContext(t, newId()), signal },
      { featuresOf: async () => ['schedule.core', 'inbox.ai.reply'] },
    );
  // Without the inbox's binding no conversation can be read: that is no failure of the sweep.
  const bound = (value: string) =>
    inChange(ws.db, (tx) =>
      tx.query(`update tenant.inbox_settings set bindings = $2::jsonb where tenant_id = $1::uuid`, [
        tx.tenantId,
        value,
      ]),
    );
  await bound('{}');
  try {
    await sweep();
  } finally {
    await bound(JSON.stringify(t.bindings));
  }
  const bothFail = () => {
    for (const { c, id } of [one, two]) {
      lost.cancels.add(id);
      lost.notices.add(c.conversationId);
    }
  };
  // Both are tried in one sweep.
  bothFail();
  await expect(sweep()).rejects.toThrow('connection lost');
  expect([lost.cancels.size, lost.notices.size]).toEqual([0, 0]);
  // While more rows wait than one run takes, such a meeting does not hold them up until the retry.
  const waiting = (sql: string) =>
    inChange(ws.db, (tx) =>
      tx.query(sql, [
        tx.tenantId,
        t.bindings.inbox_message.typeId,
        one.c.conversationId,
        channel.id,
      ]),
    );
  await waiting(
    `insert into tenant.inbox_messages (tenant_id, message_id, type_id, conversation_id, channel_id,
            direction, state, command_id, updated_at)
     select $1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, $4::uuid, 'out', 'sending',
            gen_random_uuid(), now() - interval '1 hour' from generate_series(1, 201)`,
  );
  bothFail();
  expect(await sweep()).toEqual({ again: { afterSeconds: expect.any(Number) } });
  expect([lost.cancels.size, lost.notices.size]).toEqual([0, 0]);
  await waiting(
    `delete from tenant.inbox_messages where tenant_id = $1::uuid and type_id = $2::uuid
        and conversation_id = $3::uuid and channel_id = $4::uuid and direction = 'out'
        and state in ('sending', 'queued')`,
  );

  // Two messages told of the first meeting, and neither arrived.
  await inChange(ws.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_messages (tenant_id, message_id, type_id, conversation_id, channel_id,
              direction, state, command_id, names_bookings, names_cancelled)
       select $1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, $4::uuid, 'out', 'failed',
              gen_random_uuid(), array[$5::uuid], '{}' from generate_series(1, 2)`,
      [tx.tenantId, t.bindings.inbox_message.typeId, one.c.conversationId, channel.id, one.id],
    ),
  );
  await inChange(ws.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_ai_turns (tenant_id, id, conversation_id, seq, task, outcome, message_id)
       select tenant_id, gen_random_uuid(), conversation_id, 1, 'inbox.reply', 'replied', message_id
         from tenant.inbox_messages where tenant_id = $1::uuid and $2::uuid = any(names_bookings)`,
      [tx.tenantId, one.id],
    ),
  );
  // The time of the run is over: nothing more is begun.
  await sweep(AbortSignal.abort());
  expect([await told(one.c), await bookings(two.c)]).toEqual([[], ['confirmed']]);
  // The notice of one message fails: that of the other goes out, and the second meeting is seen to.
  lost.notices.add(one.c.conversationId);
  await expect(sweep()).rejects.toThrow('connection lost');
  expect(await told(one.c)).toHaveLength(1);
  expect([await bookings(one.c), await bookings(two.c)]).toEqual([['confirmed'], ['cancelled']]);
});

it('who holds a conversation is not disturbed, and a notice nobody can get leaves no trace', async () => {
  const c = await customer();
  const context = jobContext(t, newId());
  const held = await holdLease(context, c.conversationId);
  expect(held).not.toBeNull();
  expect(await holdLease(context, c.conversationId)).toBeNull();
  const notice = { typeId: t.bindings.inbox_conversation.typeId, userIds: [] };
  const news = { bookingId: newId(), state: 'stands' } as const;
  expect(await tellMeeting(context, c.conversationId, news, notice)).toBe(false);
  const written = await rows(
    t,
    `select 1 from tenant.audit_log
      where tenant_id = $1::uuid and action = 'inbox.reply.meeting' and object_id = $2`,
    [c.conversationId],
  );
  expect(written).toEqual([]);
});
