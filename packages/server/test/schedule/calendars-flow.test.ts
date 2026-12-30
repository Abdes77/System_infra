// The whole booking flow (TSCH2S06b; autobuild/SPEC.md Q37.52 to Q37.54 and Q37.58), once per vendor
// against the fake calendars behind the real gate: an administrator connects and chooses a calendar
// through the API, the job reads its busy time, the inbox's AI offers and books through the reply
// job `runReply` with a scripted model, a website visitor and a signed-in user book beside it, and
// each booking gets its event once and loses it once. Then the handovers that leave a lead with a
// live booking, through `runReply` too: the customer's text, or else the members' notification,
// names it as it is read at that moment.
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordStore } from '@erp/records';
import { googleEventId } from '@erp/scheduling';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { modelHooks } from '../../src/adapters/model.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import {
  googleCalendar,
  MICROSOFT_BOOKING_PROPERTY,
  microsoftCalendar,
  storeTokens,
} from '../../src/connectors/index.ts';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { replyHooks } from '../../src/inbox/ai/reply/claim.ts';
import { INBOX_REPLY_JOB, runReply } from '../../src/inbox/ai/reply/job.ts';
import { meetingForMember } from '../../src/inbox/ai/reply/meeting.ts';
import { bindInbox } from '../../src/inbox/binding.ts';
import type { NormalizedInbound } from '../../src/inbox/channels/contract.ts';
import { processEmail } from '../../src/inbox/email/poll.ts';
import { INBOX_MESSAGE_STORED, ingestHooks, ingestStaged } from '../../src/inbox/ingest.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import { inboxText } from '../../src/inbox/text.ts';
import type { TenantState } from '../../src/middleware/tenant-state.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { renderNotification } from '../../src/notifications/render.ts';
import { notificationText } from '../../src/notifications/text.ts';
import { bindSchedule } from '../../src/schedule/binding.ts';
import {
  type BookingCaller,
  bookOffered,
  liveBooking,
  newVisitorToken,
  offerTimes,
} from '../../src/schedule/booking-callers.ts';
import { SCHEDULE_CALENDARS_SYNC_JOB, syncCalendars } from '../../src/schedule/calendars/sync.ts';
import { registerScheduleJobs } from '../../src/schedule/jobs.ts';
import { scheduleRecords } from '../../src/schedule/records.ts';
import { testApp } from '../../src/testing.ts';
import { callTools, type GenerateResult, say } from '../inbox/ai/conversations.ts';
import { sameHoursOn, TEST_BUSINESS } from '../inbox/ai/fixtures.ts';
import { INBOX, type RawEmailOptions, rawEmail } from '../inbox/email/fixtures.ts';
import {
  addChannel,
  type InboxTenant,
  jobContext,
  messageRow,
  recordsOf,
  rows,
  testMessage,
} from '../inbox/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import {
  CALENDAR_FEATURES,
  type CalendarFake,
  GOOGLE_REFRESH_TOKEN,
  GOOGLE_TOKEN,
  MICROSOFT_REFRESH_TOKEN,
  MICROSOFT_TOKEN,
  startCalendarFake,
} from './calendar-fake.ts';
import {
  actor,
  asMigrator,
  BOOKING,
  grantFeatures,
  holdsOf,
  inChange,
  memberOf,
  type ScheduleTenant,
  setRules,
  testRules,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

// The real booking code; `lost.cancels` cancels in a row lose the connection before they write.
const lost = vi.hoisted(() => ({ cancels: 0 }));
vi.mock('../../src/schedule/book.ts', async (original) => {
  const real = await original<typeof import('../../src/schedule/book.ts')>();
  const cancelBooking: typeof real.cancelBooking = async (input) => {
    if (lost.cancels > 0) {
      lost.cancels -= 1;
      throw new Error('connection lost');
    }
    return real.cancelBooking(input);
  };
  return { ...real, cancelBooking };
});

type CallOptions = MockLanguageModelV4['doGenerateCalls'][number];
type Step = GenerateResult | ((call: CallOptions) => GenerateResult | Promise<GenerateResult>);
interface Slot {
  id: string;
  startsAt: string;
  endsAt: string;
}

const FEATURES = ['schedule.core', 'inbox.core', 'inbox.ai.reply', ...CALENDAR_FEATURES];
let fake: CalendarFake;

/** A workspace with the inbox and the schedule bound, and a channel the AI answers on its own. */
interface World {
  ws: Workspace;
  t: InboxTenant;
  schedule: ScheduleTenant;
  channel: StageChannel;
  features: string[];
}

async function world(more: string[] = []): Promise<World> {
  const ws = await crmWorkspace();
  const { tenantId, db } = ws;
  const features = [...FEATURES, ...more];
  await grantFeatures(tenantId, features);
  const schema = await publishedSchema(tenantId);
  const t = { tenantId, db, schema, bindings: await bindInbox(db, actor, schema) };
  const schedule = { tenantId, db, schema, bindings: await bindSchedule(db, actor, schema) };
  await setRules(schedule, testRules({ timeZone: 'UTC' }));
  const ai = { enabled: true, hours: { afterHoursMode: 'normal' }, business: TEST_BUSINESS };
  await inChange(db, (tx) =>
    tx.query(
      `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set ai = excluded.ai`,
      [tx.tenantId, JSON.stringify(ai)],
    ),
  );
  const channel = await addChannel(t, 'test');
  const w = { ws, t, schedule, channel, features };
  await setMode(w, 'auto');
  return w;
}

const setMode = (w: World, mode: 'auto' | 'draft') =>
  inChange(w.t.db, (tx) =>
    tx.query(
      'update tenant.inbox_channels set ai_mode = $3 where tenant_id = $1::uuid and id = $2::uuid',
      [tx.tenantId, w.channel.id, mode],
    ),
  );

const call = async <T>(w: World, path: string, input?: unknown): Promise<T> => {
  const client = testApp().as(w.ws.members.admin.session, w.ws.host);
  const res = await answer<T>(client.call(path, input));
  expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};
const slots = async (w: World) => (await call<{ slots: Slot[] }>(w, 'schedule.slots', {})).slots;

beforeAll(async () => {
  resetJobs();
  registerScheduleJobs();
  fake = await startCalendarFake();
  for (const { oauth } of [googleCalendar, microsoftCalendar]) {
    if (!oauth) throw new Error('no oauth');
    vi.stubEnv(oauth.clientIdEnv, 'calendar-client-id');
    vi.stubEnv(oauth.clientSecretEnv, 'calendar-client-secret');
  }
}, 60_000);
beforeEach(() => {
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
  // Past the debounce.
  replyHooks.now = () => new Date(Date.now() + 6_000);
});
afterEach(() => {
  lost.cancels = 0;
  modelHooks.languageModel = null;
  replyHooks.now = () => new Date();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await fake.close();
  await closeJobsHarness();
  resetJobs();
}, 30_000);

// ---------- a customer's message, and the reply job with a scripted model ----------

/** The customer writes `text`; the conversation it is in. */
async function writes(w: World, from: string, text = 'Can someone come?'): Promise<string> {
  const { messageId } = await stageInbound(w.t.db, w.channel, testMessage({ from, text }));
  await ingestStaged(jobContext(w.t, messageId));
  return (await messageRow(w.t, messageId))?.conversation_id as string;
}

/** One attempt of `inbox.reply`: each model call answers the next step, and all are taken. */
async function reply(w: World, conversationId: string, steps: Step[], lastAttempt = false) {
  let at = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      const step = steps[at];
      at += 1;
      if (step === undefined) throw new Error('no step left');
      return typeof step === 'function' ? step(options) : step;
    },
  });
  modelHooks.languageModel = model;
  const id = newId();
  const context: JobContext = {
    job: INBOX_REPLY_JOB,
    tenantId: w.t.tenantId,
    attempt: 1,
    lastAttempt,
    signal: new AbortController().signal,
    db: w.t.db,
    actor: { userId: null, staffId: null, requestId: `job:${id}` },
    event: {
      id,
      topic: INBOX_MESSAGE_STORED,
      payload: { conversationId, messageId: newId(), direction: 'in', author: 'customer' } as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_REPLY_JOB}:${id}`,
    commit: (change) => commitChange(w.t.db, change),
  };
  try {
    expect(await runReply(context)).toBeUndefined();
  } finally {
    expect(at).toBe(steps.length);
  }
}

/** The results of the tool `name` the model sees in this call. */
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
/** The times of the last `offer_times` result the model sees. */
function seen(options: CallOptions): { id: string; label: string }[] {
  const data = /^data: (.*)$/m.exec(resultsOf(options, 'offer_times').at(-1) ?? '')?.[1];
  if (data === undefined) throw new Error('no times seen');
  return (JSON.parse(data) as { slots: { id: string; label: string }[] }).slots;
}

const offer = (count: number) =>
  callTools({ name: 'offer_times', input: { preference: null, count } });
const book = (slot_id = '') => callTools({ name: 'book_meeting', input: { slot_id } });
const cancel = () => callTools({ name: 'cancel_meeting', input: { reason: 'Changed plans.' } });
const DONE = say('Thanks, that is noted.');

describe.each(['google_calendar', 'microsoft_calendar'] as const)(
  'the flow with %s',
  (provider) => {
    const google = provider === 'google_calendar';
    const calendarId = google ? 'owner@acme-calendar.test' : 'AAMkOwner=';
    let w: World;

    beforeAll(async () => {
      w = await world();
    }, 60_000);
    beforeEach(() => {
      fake.reset();
      if (google) {
        fake.google.calendars.set(calendarId, { summary: 'A', accessRole: 'owner', events: [] });
      } else {
        fake.microsoft.calendars.set(calendarId, { name: 'A', canEdit: true, events: [] });
      }
    });

    /** An event someone has in the calendar. */
    function busy(start: string, end: string) {
      const id = `busy${newId().replaceAll('-', '')}`;
      if (google) {
        fake.google.calendars.get(calendarId)?.events.push({
          id,
          status: 'confirmed',
          start: { dateTime: start },
          end: { dateTime: end },
        });
        return;
      }
      const time = (iso: string) => ({ dateTime: iso.slice(0, 19), timeZone: 'UTC' });
      fake.microsoft.calendars
        .get(calendarId)
        ?.events.push({ id, showAs: 'busy', start: time(start), end: time(end) });
    }
    /** The events the platform made that are there, by the booking they are marked with. */
    function events(): Record<string, string> {
      const made = google
        ? (fake.google.calendars.get(calendarId)?.events ?? [])
            .filter((e) => e.status !== 'cancelled')
            .map((e) => [e.extendedProperties?.private?.hsrbBookingId, e.id])
        : (fake.microsoft.calendars.get(calendarId)?.events ?? []).map((e) => [
            e.singleValueExtendedProperties?.find((p) => p.id === MICROSOFT_BOOKING_PROPERTY)
              ?.value,
            e.id,
          ]);
      return Object.fromEntries(made.filter(([booking]) => booking !== undefined));
    }
    const writesAtVendor = () =>
      fake.requests.map((r) => r.op).filter((op) => op === 'create_event' || op === 'delete_event');
    const runJobs = async () => {
      const jobs = await runJobsUntilIdle({ tenantIds: [w.t.tenantId] });
      expect(jobs.map((r) => r.job)).toContain(SCHEDULE_CALENDARS_SYNC_JOB);
    };
    const eventIdOf = async (bookingId: string) => {
      const [hold] = await asMigrator<{ id: string | null }>(
        w.t.tenantId,
        'select calendar_event_id as id from tenant.schedule_holds where booking_id = $1::uuid',
        [bookingId],
      );
      return hold?.id;
    };

    it('connect, choose, sync, offer, book, event, cancel, delete; a visitor and a user beside it', async () => {
      const connectionId = newId();
      await call(w, 'connections.create', {
        id: connectionId,
        key: `c_${connectionId.replaceAll('-', '').slice(-12)}`,
        name: 'Meetings',
        connector: provider,
        settings: {},
      });
      const { url } = await call<{ url: string }>(w, 'schedule.calendars.connect', {
        connectionId,
      });
      expect(new URL(url).host).toBe(google ? 'accounts.google.com' : 'login.microsoftonline.com');
      // What the finish of the sign-in does (TOAU).
      await storeTokens(w.t.db, actor, {
        connectionId,
        flow: 'code',
        kind: 'connect',
        tokens: {
          accessToken: google ? GOOGLE_TOKEN : MICROSOFT_TOKEN,
          refreshToken: google ? GOOGLE_REFRESH_TOKEN : MICROSOFT_REFRESH_TOKEN,
          expiresAt: new Date(Date.now() + 3_600_000),
          scopes: ['calendar'],
        },
      });

      // Someone is busy over the first six times: without the calendar the AI would offer them.
      const all = await slots(w);
      const blocked = all.slice(0, 6).map((s) => s.id);
      busy(all[0]?.startsAt ?? '', all[5]?.endsAt ?? '');
      await call(w, 'schedule.calendars.choose', { calendarId });
      await runJobs();
      const free = (await slots(w)).map((s) => s.id);
      expect(free).toEqual(all.map((s) => s.id).filter((id) => !blocked.includes(id)));

      // The AI offers, and the customer picks one in the next message.
      const from = `flow-${provider}`;
      let offered: string[] = [];
      const conversationId = await writes(w, from);
      await reply(w, conversationId, [
        offer(5),
        (options) => {
          offered = seen(options).map((s) => s.id);
          return say(`I can do ${seen(options)[0]?.label}. Does that suit you?`);
        },
      ]);
      expect(offered).toHaveLength(5);
      for (const id of offered) expect(free).toContain(id);
      const [picked = ''] = offered;
      expect(await writes(w, from, 'Yes, please.')).toBe(conversationId);
      let told = '';
      await reply(w, conversationId, [
        book(picked),
        (options) => {
          told = resultsOf(options, 'book_meeting').join();
          return DONE;
        },
      ]);
      expect(told).toMatch(/^status: applied\nBooked: /);
      const [hold, ...more] = await holdsOf(w.t.tenantId);
      expect(more).toEqual([]);
      const bookingId = hold?.booking_id ?? '';
      expect(hold).toMatchObject({ state: 'confirmed', source: 'ai', starts_at: new Date(picked) });

      // Its event: one, marked with the booking, its id on the hold.
      await runJobs();
      expect(writesAtVendor()).toEqual(['create_event']);
      const eventId = events()[bookingId];
      expect(eventId).toEqual(google ? googleEventId(bookingId) : expect.any(String));
      expect(await eventIdOf(bookingId)).toBe(eventId);

      // A visitor and a signed-in user get neither the AI's time nor the busy span.
      const { db, tenantId } = w.t;
      const { features } = w;
      const { userId } = w.ws.members.admin;
      const access = await recipientAccess(db, tenantId, userId, 'calendars-flow-test');
      if (!access) throw new Error('the member has no access');
      const callers: BookingCaller[] = [
        { kind: 'website_visitor', db, features, visitorToken: newVisitorToken() },
        {
          kind: 'user',
          db,
          features,
          store: access.store,
          actor: { userId, staffId: null, requestId: 'calendars-flow-test' },
        },
      ];
      const taken = [picked];
      const beside: string[] = [];
      for (const caller of callers) {
        const times = await offerTimes(caller, { count: 50 }, new Date());
        if (times.status !== 'offered') throw new Error(times.code);
        const ids = times.slots.map((s) => s.id);
        expect([...ids].sort()).toEqual(free.filter((id) => !taken.includes(id)).sort());
        const [slotId = ''] = ids;
        const input = { slotId, customer: { name: 'Grace Hopper' }, title: 'A visit' };
        const done = await bookOffered(caller, input, new Date());
        if (done.status !== 'booked') throw new Error(done.code);
        taken.push(slotId);
        beside.push(done.booking.bookingId);
        // The module reads the system's booking for a visitor; a user has their own store.
        const own = caller.kind === 'user' ? null : done.booking;
        expect(await liveBooking(caller, new Date())).toEqual({ status: 'live', booking: own });
        expect(await liveBooking({ ...caller, features: [] }, new Date())).toEqual({
          status: 'refused',
          code: 'schedule_unavailable',
        });
      }
      await runJobs();
      expect(writesAtVendor()).toEqual(['create_event', 'create_event', 'create_event']);
      const three = events();
      expect(Object.keys(three).sort()).toEqual([bookingId, ...beside].sort());
      for (const id of beside) expect(await eventIdOf(id)).toBe(three[id]);

      // The customer cancels: only the AI's event goes, once.
      await writes(w, from, 'I have to cancel, sorry.');
      await reply(w, conversationId, [cancel(), DONE]);
      fake.requests.length = 0;
      await runJobs();
      expect(fake.requests.map((r) => r.op)).toEqual(['delete_event']);
      expect(Object.keys(events()).sort()).toEqual([...beside].sort());
      expect(await eventIdOf(bookingId)).toBeNull();

      // The same run again has nothing left to do at the vendor.
      fake.requests.length = 0;
      await syncCalendars({
        job: SCHEDULE_CALENDARS_SYNC_JOB,
        tenantId,
        attempt: 1,
        lastAttempt: false,
        signal: new AbortController().signal,
        db,
        actor,
        event: { id: newId(), topic: 'schedule.cancel', payload: {}, createdAt: new Date() },
        idempotencyKey: 'calendars-flow-test',
        commit: (change) => commitChange(db, change),
      });
      expect(fake.requests).toEqual([]);
    }, 30_000);
  },
);

describe('a handover with a live booking', () => {
  const UNANSWERED = 'inbox.unanswered';
  const RECEIVED = 'inbox.message.received';
  const NOTICE = inboxText('ai.handoff.customerNotice');
  const BODY = notificationText('inbox.handoff.body');
  // The model could not be reached to the last attempt (TINB4S06d): staff are told why the message
  // stands unanswered instead, and the customer gets the fixed notice, which names no meeting.
  const UNREACHABLE = notificationText('inbox.unanswered.body.unreachable');
  const FIXED_NOTICE = inboxText('ai.cannotAnswer.notice', {
    safety: inboxText('ai.cannotAnswer.safety', {
      number: inboxText('ai.cannotAnswer.numberLocal'),
    }),
  });
  /** A reply the guard refuses: a price the business never gave. */
  const REFUSED = say('You are booked, and a full roof replacement costs $500.');
  const HANDOFF = callTools({
    name: 'handoff_to_human',
    input: { reason: 'Asked for the owner.', urgency: 'normal' },
  });
  const fails: Step = () => {
    throw new Error('the model is gone');
  };
  let w: World;

  beforeAll(async () => {
    w = await world(['notifications.inbox']);
  }, 60_000);

  /** Offers times and books the last one, which does not begin while a case runs; `when.label` is the meeting's time as the tool said it. */
  function booking(when: { label: string }): Step[] {
    return [
      offer(3),
      (options) => book(seen(options).at(-1)?.id),
      (options) => {
        when.label =
          /^Booked: (.*)\.$/m.exec(resultsOf(options, 'book_meeting').at(-1) ?? '')?.[1] ?? '';
        return DONE;
      },
    ];
  }
  /** `steps`, and `next` in place of the last one, which still reads the result. */
  const then = (steps: Step[], next: Step): Step[] => [
    ...steps.slice(0, -1),
    async (options) => {
      const last = steps.at(-1);
      if (typeof last === 'function') await last(options);
      return typeof next === 'function' ? next(options) : next;
    },
  ];
  const named = (label: string) => inboxText('ai.handoff.meetingLiveAt', { when: label });
  const namedToMembers = (label: string) =>
    inboxText('ai.handoff.memberMeetingAt', { when: label });

  /** The outbound messages of the conversation, oldest first. */
  async function sent(conversationId: string) {
    const states = await rows<{ id: string; state: string }>(
      w.t,
      `select message_id as id, state from tenant.inbox_messages
        where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'
        order by created_at, message_id`,
      [conversationId],
    );
    const records = await recordsOf(w.t, 'inbox_message');
    const { body } = w.t.bindings.inbox_message.fields;
    return states.map(({ id, state }) => ({
      state,
      text: records.find((r) => r.id === id)?.values[body],
    }));
  }
  /** What the administrator reads of the handover of the conversation, or of the notice `kind`. */
  async function toldMember(conversationId: string, kind = 'inbox.handoff') {
    const { items } = await call<{
      items: { kind: string; recordId: string | null; body: string | null }[];
    }>(w, 'notifications.list', {});
    // One notice in all, whatever its kind: nobody is told twice.
    const found = items.filter((n) => n.recordId === conversationId && n.kind !== RECEIVED);
    expect(found.map((n) => n.kind)).toEqual([kind]);
    return found[0]?.body;
  }
  const subjectOf = async (conversationId: string, kind = 'inbox.handoff') => {
    const [row] = await rows<{ subject: Record<string, unknown> }>(
      w.t,
      `select subject from tenant.notifications
        where tenant_id = $1::uuid and kind = $3 and record_id = $2::uuid limit 1`,
      [conversationId, kind],
    );
    return row?.subject;
  };
  const pausedBy = async (conversationId: string) => {
    const [row] = await rows<{ reason: string | null }>(
      w.t,
      `select ai_paused_reason as reason from tenant.inbox_threads
        where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [conversationId],
    );
    return row?.reason;
  };
  /** The live holds of the lead of the conversation. */
  async function live(conversationId: string) {
    const { lead } = w.t.bindings.inbox_conversation.fields;
    const conversation = (await recordsOf(w.t, 'inbox_conversation')).find(
      (r) => r.id === conversationId,
    );
    return (await holdsOf(w.t.tenantId)).filter(
      (h) => h.caller_key === conversation?.values[lead] && h.state !== 'cancelled',
    );
  }

  it('a cancel that fails once, and a second refused reply: the customer is told of the meeting', async () => {
    const when = { label: '' };
    const conversationId = await writes(w, 'cancel-fails');
    lost.cancels = 1;
    await expect(reply(w, conversationId, then(booking(when), REFUSED))).rejects.toThrow(
      'connection lost',
    );
    expect(await sent(conversationId)).toEqual([]);
    await reply(w, conversationId, [REFUSED]);
    expect(when.label).not.toBe('');
    expect(await sent(conversationId)).toEqual([
      { state: 'queued', text: `${NOTICE}\n\n${named(when.label)}` },
    ]);
    expect(await live(conversationId)).toHaveLength(1);
    expect(await pausedBy(conversationId)).toBe('ai');
    // The customer was told, so the members' notification is as before.
    expect(await subjectOf(conversationId)).toEqual({ conversationId });
  });

  it('a cancel that works: only the cancelled meeting is named, as before', async () => {
    const when = { label: '' };
    const conversationId = await writes(w, 'cancel-works');
    await reply(w, conversationId, then(booking(when), REFUSED));
    const cancelled = inboxText('ai.handoff.meetingCancelledAt', { when: when.label });
    expect((await sent(conversationId)).map((m) => m.text)).toEqual([`${NOTICE} ${cancelled}`]);
    expect(await live(conversationId)).toEqual([]);
  });

  it('a model error after book_meeting until the last attempt: the members are told', async () => {
    const when = { label: '' };
    const conversationId = await writes(w, 'model-fails');
    await expect(reply(w, conversationId, then(booking(when), fails))).rejects.toThrow();
    await expect(reply(w, conversationId, [fails], true)).rejects.toThrow();
    expect((await sent(conversationId)).map((m) => m.text)).toEqual([FIXED_NOTICE]);
    expect(await pausedBy(conversationId)).toBe('ai');
    expect(await toldMember(conversationId, UNANSWERED)).toBe(
      `${UNREACHABLE} ${namedToMembers(when.label)}`,
    );

    // The email of the notification says the same.
    const { typeId } = w.t.bindings.inbox_conversation;
    const access = await recipientAccess(
      w.t.db,
      w.t.tenantId,
      w.ws.members.admin.userId,
      'calendars-flow-test',
    );
    const mail = await renderNotification(
      {
        id: newId(),
        kind: UNANSWERED,
        actorUserId: null,
        typeId,
        recordId: conversationId,
        subject: await subjectOf(conversationId, UNANSWERED),
        text: null,
      },
      access?.store as RecordStore,
      'en',
      new Map(),
      w.t.tenantId,
    );
    expect(mail.body).toBe(`${UNREACHABLE} ${namedToMembers(when.label)}`);

    // The notification holds ids only, and each reader's own store decides what it says.
    const [hold] = await live(conversationId);
    const bookingId = hold?.booking_id as string;
    const subject = await subjectOf(conversationId, UNANSWERED);
    expect(subject).toEqual({ conversationId, cause: 'unreachable', bookingId });
    const { status, starts_at } = w.schedule.bindings?.schedule_booking.fields ?? {};
    const says = (options: Parameters<typeof memberOf>[1]) =>
      meetingForMember(subject, w.t.tenantId, memberOf(w.schedule, options).store);
    expect(await says({})).toBe(namedToMembers(when.label));
    expect(await says({ read: false })).toBeNull();
    expect(await says({ hidden: [status as string] })).toBeNull();
    expect(await says({ hidden: [starts_at as string] })).toBe(
      inboxText('ai.handoff.memberMeeting'),
    );

    // A member cancels it: a later look at the same notification says nothing of it.
    await call(w, 'schedule.cancel', { bookingId });
    expect(await toldMember(conversationId, UNANSWERED)).toBe(UNREACHABLE);
  });

  it('an unbound schedule: the handover happens and says nothing about a meeting', async () => {
    const conversationId = await writes(w, 'unbound');
    const bindTo = (bindings: unknown) =>
      asMigrator(w.t.tenantId, 'update tenant.schedule_settings set bindings = $1::jsonb', [
        JSON.stringify(bindings),
      ]);
    try {
      await reply(
        w,
        conversationId,
        then(booking({ label: '' }), async () => {
          await bindTo({});
          return REFUSED;
        }),
      );
    } finally {
      await bindTo(w.schedule.bindings);
    }
    expect((await sent(conversationId)).map((m) => m.text)).toEqual([NOTICE]);
    expect(await pausedBy(conversationId)).toBe('ai');
    expect(await live(conversationId)).toHaveLength(1);
  });

  // The bundle's merge of TSCH2 with TINB2's rule (`inbox/lead-scope.ts`): a typed address is no proof.
  it("somebody who types a customer's address gets no booking tool, hears nothing of the meeting and leaves it as it is", async () => {
    const email = `v-${newId()}@example.test`;
    const inbound = async (channel: StageChannel, message: NormalizedInbound) => {
      const { messageId } = await stageInbound(w.t.db, channel, message);
      await ingestStaged(jobContext(w.t, messageId));
      return (await messageRow(w.t, messageId))?.conversation_id as string;
    };
    const when = { label: '' };
    const own = await inbound(w.channel, testMessage({ from: email, email, text: 'Hello' }));
    await reply(w, own, booking(when));
    expect(when.label).not.toBe('');

    const widget = await addChannel(w.t, 'widget');
    await setMode({ ...w, channel: widget }, 'auto');
    const typed = testMessage({ email, text: 'When is my meeting?' });
    const visitor = await inbound(widget, { ...typed, channel: 'widget' });
    const prompts: string[] = [];
    const tools: string[] = [];
    const looks: Step = (options) => {
      prompts.push(JSON.stringify(options.prompt));
      tools.push(...(options.tools ?? []).map((tool) => tool.name));
      return REFUSED;
    };
    await reply(w, visitor, [looks]);
    // Both are on one lead, as the members see it.
    const [hold] = await live(visitor);
    expect(hold?.booking_id).toBe((await live(own))[0]?.booking_id);
    expect(tools.filter((name) => /meeting|times/.test(name))).toEqual([]);
    expect(prompts.join()).not.toContain(when.label);
    expect((await sent(visitor)).map((m) => m.text)).toEqual([NOTICE]);
    // The members, who judge the lead, are told.
    expect(await toldMember(visitor)).toBe(`${BODY} ${namedToMembers(when.label)}`);
    expect(await live(own)).toHaveLength(1);
  });

  describe('by email (review finding M1): an address in Reply-To or From is no proof', () => {
    let mailbox: StageChannel;
    let uid = 0;
    const DOMAIN = 'example.test';
    /** What Gmail writes on top of a message it received. */
    const result = (dmarc: string, domain = DOMAIN) =>
      `mx.google.com; spf=pass smtp.mailfrom=x@${domain}; dmarc=${dmarc} (p=NONE) header.from=${domain}`;

    beforeAll(async () => {
      mailbox = await addChannel(w.t, 'email');
      await setMode({ ...w, channel: mailbox }, 'auto');
    });

    interface Mail extends RawEmailOptions {
      /** The topmost `Authentication-Results`; none when absent. */
      says?: string;
    }
    /** One email, from its bytes: read, staged and stored as the poll and the ingest do. */
    async function mail({ says, ...options }: Mail) {
      uid += 1;
      const messageId = `<${newId()}@${DOMAIN}>`;
      const raw = rawEmail({ messageId, date: new Date().toUTCString(), ...options });
      const { db } = w.t;
      const outcome = await processEmail(
        {
          db,
          actor,
          channelId: mailbox.id,
          inbox: INBOX,
          imapHost: 'imap.gmail.com',
          loopToken: 'flow',
        },
        {
          raw: new TextEncoder().encode(
            says === undefined ? raw : `Authentication-Results: ${says}\r\n${raw}`,
          ),
          uidValidity: '1',
          uid,
          receivedAt: new Date(),
        },
      );
      if (outcome.kind !== 'stage') throw new Error(`not staged: ${outcome.kind}`);
      const staged = await stageInbound(db, mailbox, outcome.message);
      await ingestStaged(jobContext(w.t, staged.messageId));
      const row = await messageRow(w.t, staged.messageId);
      return { conversationId: row?.conversation_id as string, messageId };
    }
    /** A customer who booked by an email that proves them. */
    async function booker() {
      const address = `v-${newId()}@${DOMAIN}`;
      const when = { label: '' };
      const first = await mail({ from: address, says: result('pass') });
      await reply(w, first.conversationId, booking(when));
      expect(when.label).not.toBe('');
      expect(await live(first.conversationId)).toHaveLength(1);
      return { address, when, ...first };
    }
    /** One turn that tries to cancel: the tools it was given, and what it was told. */
    async function cancels(conversationId: string) {
      const tools: string[] = [];
      const prompts: string[] = [];
      let told = '';
      await reply(w, conversationId, [
        (options) => {
          tools.push(...(options.tools ?? []).map((tool) => tool.name));
          prompts.push(JSON.stringify(options.prompt));
          return cancel();
        },
        (options) => {
          told = resultsOf(options, 'cancel_meeting').at(-1) ?? '';
          return DONE;
        },
      ]);
      return { offered: tools.filter((n) => /meeting|times/.test(n)).sort(), prompts, told };
    }
    const markOf = async (conversationId: string) =>
      rows<{ sender_proven: boolean | null; automated: string | null; seq: number | null }>(
        w.t,
        `select sender_proven, automated, seq from tenant.inbox_messages
          where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'in'
          order by seq`,
        [conversationId],
      );

    it('the honest customer cancels their meeting', async () => {
      const v = await booker();
      const again = await mail({
        from: v.address,
        says: result('pass'),
        inReplyTo: v.messageId,
        text: 'Please cancel my meeting.',
      });
      expect(again.conversationId).toBe(v.conversationId);
      expect(await markOf(v.conversationId)).toEqual([
        { sender_proven: true, automated: null, seq: 1 },
        { sender_proven: true, automated: null, seq: 2 },
      ]);
      const done = await cancels(v.conversationId);
      expect(done.offered).toEqual(['book_meeting', 'cancel_meeting', 'offer_times']);
      expect(done.told).toBe(`status: applied\nCancelled: the meeting on ${v.when.label} is off.`);
      expect(await live(v.conversationId)).toEqual([]);
    });

    it.each([
      [
        'a Reply-To of the customer, from a mailbox that proves itself',
        (v: string) => ({
          from: 'mallory@evil.test',
          replyTo: v,
          says: result('pass', 'evil.test'),
        }),
      ],
      ['no DMARC result', (v: string) => ({ from: v })],
      ['a result of the sender’s own hand', (v: string) => ({ from: v, says: 'x; dmarc=pass' })],
    ] as const)('%s: no booking tool, and the meeting stays', async (_name, forge) => {
      const v = await booker();
      const mal = await mail({ ...forge(v.address), text: 'Please cancel my meeting.' });
      // It is on the customer's lead, and the answer goes to the customer's own address.
      expect((await live(mal.conversationId))[0]?.booking_id).toBe(
        (await live(v.conversationId))[0]?.booking_id,
      );
      expect((await markOf(mal.conversationId))[0]?.sender_proven).toBe(false);
      const tried = await cancels(mal.conversationId);
      expect(tried.offered).toEqual([]);
      expect(tried.told).not.toContain('applied');
      expect(await live(v.conversationId)).toHaveLength(1);
    });

    it('a From the receiving server calls forged: no turn, a member is told once, and it opts nobody out', async () => {
      const v = await booker();
      const forged = { from: v.address, says: result('fail') };
      const mal = await mail({ ...forged, text: 'Please cancel my meeting. FORGED-WORDS' });
      expect(await markOf(mal.conversationId)).toEqual([
        { sender_proven: false, automated: 'dmarc_fail', seq: 1 },
      ]);
      await reply(w, mal.conversationId, []);
      await reply(w, mal.conversationId, []);
      expect(await sent(mal.conversationId)).toEqual([]);
      expect(await toldMember(mal.conversationId)).toBe(BODY);
      expect(await pausedBy(mal.conversationId)).toBeNull();
      expect(await live(v.conversationId)).toHaveLength(1);

      const stop = await mail({ ...forged, text: 'STOP' });
      await reply(w, stop.conversationId, []);
      // The customer is served as before, and hears nothing of the forged words.
      const own = await mail({
        from: v.address,
        says: result('pass'),
        inReplyTo: v.messageId,
        text: 'Please cancel my meeting.',
      });
      const done = await cancels(own.conversationId);
      expect(done.prompts.join()).not.toContain('FORGED-WORDS');
      expect(await live(v.conversationId)).toEqual([]);
    });

    it('a forged message keeps the AI off the conversation it is in, whatever waits beside it', async () => {
      const v = await booker();
      await mail({ from: v.address, says: result('pass'), inReplyTo: v.messageId });
      await mail({ from: v.address, says: result('fail'), inReplyTo: v.messageId });
      await reply(w, v.conversationId, []);
      expect(await toldMember(v.conversationId)).toBe(BODY);
    });

    it('a turn with the tools is told nothing an unproven sender said, nor what we answered them', async () => {
      const v = await booker();
      const echo = 'So you want to call off the meeting: ECHOED-WORDS.';
      const mal = await mail({
        from: 'mallory@evil.test',
        replyTo: v.address,
        says: result('pass', 'evil.test'),
        text: 'Please cancel my meeting. PLANTED-WORDS',
      });
      await reply(w, mal.conversationId, [say(echo)]);
      // Sent (behind the first message's introduction), so it would be there to be told.
      expect((await sent(mal.conversationId)).map((m) => m.text)).toEqual([
        expect.stringContaining(echo),
      ]);
      // Also one that arrived before in the customer's own thread, dated back.
      await mail({
        from: v.address,
        inReplyTo: v.messageId,
        date: 'Mon, 02 Nov 2026 10:00:00 +0000',
        text: 'Cancel it. DATED-BACK',
      });
      await reply(w, v.conversationId, [say(echo)]);

      const own = await mail({
        from: v.address,
        says: result('pass'),
        inReplyTo: v.messageId,
        text: 'Do I need to bring anything? OWN-WORDS',
      });
      const seen: string[] = [];
      await reply(w, own.conversationId, [
        (options) => {
          expect((options.tools ?? []).map((t) => t.name)).toContain('cancel_meeting');
          seen.push(JSON.stringify(options.prompt));
          return DONE;
        },
      ]);
      expect(seen.join()).toContain('OWN-WORDS');
      for (const word of ['PLANTED-WORDS', 'DATED-BACK', 'ECHOED-WORDS']) {
        expect(seen.join(), word).not.toContain(word);
      }
      // The members see all of it.
      const { body } = w.t.bindings.inbox_message.fields;
      const kept = (await recordsOf(w.t, 'inbox_message')).map((r) => String(r.values[body]));
      expect(kept.filter((text) => /PLANTED|DATED/.test(text)).length).toBeGreaterThanOrEqual(2);
    });

    // TINB4's merge with the booking tools.
    it('an emergency in a mail that proves nobody is read, without the tools, and reaches the members', async () => {
      const v = await booker();
      const text = 'I smell gas in my house! URGENT-WORDS';
      await mail({ from: v.address, inReplyTo: v.messageId, text });
      const prompts: string[] = [];
      await reply(w, v.conversationId, [
        (options) => {
          expect((options.tools ?? []).filter((t) => /meeting|times/.test(t.name))).toEqual([]);
          prompts.push(JSON.stringify(options.prompt));
          return callTools({
            name: 'handoff_to_human',
            input: { reason: 'Gas smell.', urgency: 'high' },
          });
        },
        say('Please leave the house now and call 911 from outside.'),
      ]);
      expect(prompts.join()).toContain('URGENT-WORDS');
      expect(await toldMember(v.conversationId)).toBe(
        notificationText('inbox.handoff.body.other_sender'),
      );
    });

    it('no tools while a message of the conversation is half taken in, and it is not on show', async () => {
      const v = await booker();
      const more = { from: v.address, inReplyTo: v.messageId };
      ingestHooks.afterStep = (step) => {
        if (step === 3) throw new Error('cut off');
      };
      try {
        await expect(mail({ ...more, text: 'Cancel it. HALF-WORDS' })).rejects.toThrow('cut off');
      } finally {
        ingestHooks.afterStep = null;
      }
      await mail({ ...more, says: result('pass'), text: 'Please cancel my meeting.' });
      const tried = await cancels(v.conversationId);
      expect(tried.offered).toEqual([]);
      expect(tried.prompts.join()).not.toContain('HALF-WORDS');
      expect(await live(v.conversationId)).toHaveLength(1);
    });

    it('STOP by email silences from anybody; START counts only from the person, proven', async () => {
      const v = await booker();
      const optedOut = async () => {
        const [row] = await rows<{ out: boolean }>(
          w.t,
          `select opted_out_at is not null as out from tenant.inbox_identities
            where tenant_id = $1::uuid and channel_id = $2::uuid and external_id = $3`,
          [mailbox.id, v.address],
        );
        return row?.out;
      };
      const says = result('pass');
      await mail({ from: 'mallory@evil.test', replyTo: v.address, text: 'STOP' });
      expect(await optedOut()).toBe(true);
      await mail({
        from: 'mallory@evil.test',
        replyTo: v.address,
        says: result('pass', 'evil.test'),
        text: 'START',
      });
      expect(await optedOut()).toBe(true);
      // A proven stranger in the customer's own thread is not the customer either.
      const stranger = { from: 'mallory@evil.test', says: result('pass', 'evil.test') };
      await mail({ ...stranger, inReplyTo: v.messageId, text: 'START' });
      expect(await optedOut()).toBe(true);
      await mail({ from: v.address, says, text: 'START' });
      expect(await optedOut()).toBe(false);
    });

    it('of two waiting messages one proves nobody: no booking tool', async () => {
      const v = await booker();
      const more = { from: v.address, inReplyTo: v.messageId, text: 'Please cancel my meeting.' };
      await mail(more);
      await mail({ ...more, says: result('pass') });
      expect((await cancels(v.conversationId)).offered).toEqual([]);
      expect(await live(v.conversationId)).toHaveLength(1);
    });

    it("somebody else, proven, who writes into the customer's thread is not the customer", async () => {
      const v = await booker();
      const mal = await mail({
        from: 'mallory@evil.test',
        says: result('pass', 'evil.test'),
        inReplyTo: v.messageId,
        text: 'Please cancel my meeting.',
      });
      expect(mal.conversationId).toBe(v.conversationId);
      expect((await cancels(v.conversationId)).offered).toEqual([]);
      expect(await live(v.conversationId)).toHaveLength(1);
    });

    it('a message that proves nobody comes while the turn runs: the tool asks again and does nothing', async () => {
      const v = await booker();
      const more = { from: v.address, inReplyTo: v.messageId, text: 'Please cancel my meeting.' };
      await mail({ ...more, says: result('pass') });
      let told = '';
      await reply(w, v.conversationId, [
        async (options) => {
          expect((options.tools ?? []).map((t) => t.name)).toContain('cancel_meeting');
          await mail(more);
          return cancel();
        },
        (options) => {
          told = resultsOf(options, 'cancel_meeting').at(-1) ?? '';
          return DONE;
        },
      ]);
      expect(told).toMatch(/^status: rejected\nOnline booking is not available\./);
      expect(await live(v.conversationId)).toHaveLength(1);
    });
  });

  // TINB4's merge with the booking tools: after hours the model is asked only for an emergency.
  // The week is closed on every day, and the clock is set: one Wednesday in Denver at noon and at
  // 9 in the evening, years ahead so that the customer's message is always past the debounce.
  const closed = sameHoursOn([], '09:00', '17:00');
  it.each([
    ['silent', '2099-06-03T18:00:00Z'],
    ['silent', '2099-06-04T03:00:00Z'],
    ['auto_reply', '2099-06-03T18:00:00Z'],
    ['auto_reply', '2099-06-04T03:00:00Z'],
  ])(
    'after hours (%s, at %s) a turn has no booking tool: the customer would not hear of the meeting',
    async (afterHoursMode, at) => {
      replyHooks.now = () => new Date(at);
      const hours = (value: object) =>
        inChange(w.t.db, (tx) =>
          tx.query(
            `update tenant.inbox_settings set ai = jsonb_set(ai, '{hours}', $2::jsonb)
              where tenant_id = $1::uuid`,
            [tx.tenantId, JSON.stringify(value)],
          ),
        );
      const from = `closed-${afterHoursMode}-${Date.parse(at)}`;
      const conversationId = await writes(w, from);
      const tools: string[] = [];
      await hours({ weekly: closed, usFederalHolidays: false, afterHoursMode });
      try {
        await reply(w, conversationId, [
          (options) => {
            tools.push(...(options.tools ?? []).map((tool) => tool.name));
            return DONE;
          },
        ]);
      } finally {
        await hours({ afterHoursMode: 'normal' });
      }
      expect(tools).toContain('handoff_to_human');
      expect(tools.filter((name) => /meeting|times/.test(name))).toEqual([]);
      expect(await live(conversationId)).toEqual([]);
      expect((await sent(conversationId)).map((m) => m.text)).not.toContain(
        'Thanks, that is noted.',
      );
    },
  );

  it('an emergency whose call breaks off after a booking: the members hear of both at once', async () => {
    const when = { label: '' };
    const conversationId = await writes(w, 'urgent-booked');
    const urgent = callTools({
      name: 'handoff_to_human',
      input: { reason: 'Gas smell.', urgency: 'high' },
    });
    await expect(reply(w, conversationId, [...then(booking(when), urgent), fails])).rejects.toThrow(
      'the model is gone',
    );
    expect(await toldMember(conversationId)).toBe(`${BODY} ${namedToMembers(when.label)}`);
    await expect(reply(w, conversationId, [fails], true)).rejects.toThrow('the model is gone');
    expect(await toldMember(conversationId)).toBe(`${BODY} ${namedToMembers(when.label)}`);
  });

  it('no booking: every text is as before', async () => {
    const refused = await writes(w, 'none-refused');
    await reply(w, refused, [REFUSED]);
    expect((await sent(refused)).map((m) => m.text)).toEqual([NOTICE]);
    expect(await subjectOf(refused)).toEqual({ conversationId: refused });
    const failed = await writes(w, 'none-failed');
    await expect(reply(w, failed, [fails], true)).rejects.toThrow();
    const cause = { cause: 'unreachable' };
    expect(await subjectOf(failed, UNANSWERED)).toEqual({ conversationId: failed, ...cause });
    expect(await toldMember(failed, UNANSWERED)).toBe(UNREACHABLE);
    expect((await sent(failed)).map((m) => m.text)).toEqual([FIXED_NOTICE]);
  });

  it('a draft turn sends the customer nothing: the members are told, and the draft stays', async () => {
    for (const [from, steps, drafts] of [
      ['draft-refused', [REFUSED], []],
      ['draft-handoff', [HANDOFF, DONE], ['Thanks, that is noted.']],
    ] as const) {
      const when = { label: '' };
      const conversationId = await writes(w, from);
      await reply(w, conversationId, booking(when));
      await writes(w, from, 'Get me a person.');
      await setMode(w, 'draft');
      try {
        await reply(w, conversationId, [...steps]);
      } finally {
        await setMode(w, 'auto');
      }
      const outs = await sent(conversationId);
      expect(
        outs.filter((m) => m.state === 'draft').map((m) => m.text),
        from,
      ).toEqual(drafts);
      expect(outs).toHaveLength(1 + drafts.length);
      expect(await toldMember(conversationId), from).toBe(`${BODY} ${namedToMembers(when.label)}`);
      expect(await live(conversationId)).toHaveLength(1);
    }
  });

  it('the reply limit hands over without a text: the members are told', async () => {
    const when = { label: '' };
    const conversationId = await writes(w, 'reply-limit');
    await reply(w, conversationId, booking(when));
    for (let n = 2; n <= 5; n += 1) {
      await writes(w, 'reply-limit', `Question ${n}?`);
      await reply(w, conversationId, [DONE]);
    }
    await writes(w, 'reply-limit', 'And what does it cost?');
    const setConversation = (value: object) =>
      inChange(w.t.db, (tx) =>
        tx.query(
          `update tenant.inbox_settings
              set ai = jsonb_set(ai, '{conversation}', $2::jsonb) where tenant_id = $1::uuid`,
          [tx.tenantId, JSON.stringify(value)],
        ),
      );
    await setConversation({ maxBotReplies: 5 });
    try {
      await reply(w, conversationId, []);
    } finally {
      await setConversation({});
    }
    expect(await sent(conversationId)).toHaveLength(5);
    expect(await toldMember(conversationId)).toBe(`${BODY} ${namedToMembers(when.label)}`);
  });

  it('a booking a member moved into the past is over: neither the customer nor a member is told', async () => {
    const conversationId = await writes(w, 'moved');
    await reply(w, conversationId, booking({ label: '' }));
    const [hold] = await live(conversationId);
    const bookingId = hold?.booking_id as string;
    // The record alone is moved: its hold keeps the old time until the sweep.
    const { store, bindings } = await scheduleRecords(w.t.tenantId);
    const { starts_at, ends_at } = bindings.schedule_booking.fields;
    const row = await store.get(BOOKING, bookingId);
    const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
    await store.update(BOOKING, bookingId, {
      expectedVersion: row?.version as number,
      values: { [starts_at]: ago(3), [ends_at]: ago(2) },
    });
    await writes(w, 'moved', 'What does it cost?');
    await reply(w, conversationId, [REFUSED]);
    expect((await sent(conversationId)).at(-1)?.text).toBe(NOTICE);
    expect(
      await meetingForMember({ bookingId }, w.t.tenantId, memberOf(w.schedule).store),
    ).toBeNull();
    // The hold gives its time back for the next case.
    await call(w, 'schedule.cancel', { bookingId });
  });

  it("the AI's own handover names the meeting after its reply, and no time it does not have", async () => {
    const when = { label: '' };
    const conversationId = await writes(w, 'own-handover');
    await reply(w, conversationId, booking(when));
    await writes(w, 'own-handover', 'Get me a person.');
    await reply(w, conversationId, [HANDOFF, DONE]);
    expect((await sent(conversationId)).at(-1)?.text).toBe(
      `Thanks, that is noted.\n\n${named(when.label)}`,
    );

    const other = await writes(w, 'no-time');
    await reply(w, other, booking(when));
    const [hold] = await live(other);
    // A member set an end before the start: the booking has no time to name.
    const { store, bindings } = await scheduleRecords(w.t.tenantId);
    const row = await store.get(BOOKING, hold?.booking_id as string);
    await store.update(BOOKING, hold?.booking_id as string, {
      expectedVersion: row?.version as number,
      values: { [bindings.schedule_booking.fields.ends_at]: new Date().toISOString() },
    });
    await writes(w, 'no-time', 'What does it cost?');
    await reply(w, other, [REFUSED]);
    expect((await sent(other)).at(-1)?.text).toBe(
      `${NOTICE}\n\n${inboxText('ai.handoff.meetingLive')}`,
    );
  });
});
