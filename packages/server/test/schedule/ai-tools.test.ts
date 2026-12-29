// The booking tools of the inbox's AI turn (step TSCH2S05b; autobuild/SPEC.md Q37.53, Q37.55; KPI
// TSCH2-KS3): `offer_times`, `book_meeting` and `cancel_meeting` through `decideTurn`, a real
// database and a scripted `MockLanguageModelV4` that sees each result as a real model would and
// picks from it. After every script: every booking's slot was offered in its conversation, and no
// two live holds overlap. Tenant `a` for the bookings; tenant `b` has the calendar.
import { schemas } from '@erp/api-contract';
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import type { RecordRow } from '@erp/records';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { modelHooks } from '../../src/adapters/model.ts';
import { INBOX_MAX_STEPS, inboxModelHooks } from '../../src/inbox/ai/model.ts';
import {
  decideTurn,
  type ReplyContext,
  type TurnDecision,
} from '../../src/inbox/ai/reply/generate.ts';
import { TURN_TOOL_NAMES } from '../../src/inbox/ai/tools/definitions.ts';
import { type ProvidedTurn, providedTools } from '../../src/inbox/ai/tools/providers.ts';
import { inboxText } from '../../src/inbox/text.ts';
import type { TenantState } from '../../src/middleware/tenant-state.ts';
import { bookSlot } from '../../src/schedule/book.ts';
import { SCHEDULE_CALENDARS_SYNC_JOB, syncCalendars } from '../../src/schedule/calendars/sync.ts';
import { type ScheduleRecords, scheduleRecords } from '../../src/schedule/records.ts';
import { readScheduleSettings } from '../../src/schedule/settings.ts';
import { scheduleSlots } from '../../src/schedule/slots.ts';
import { callTools, type GenerateResult, say } from '../inbox/ai/conversations.ts';
import { testInput } from '../inbox/ai/fixtures.ts';
import {
  addGoogleConnection,
  CALENDAR_FEATURES,
  type CalendarFake,
  startCalendarFake,
} from './calendar-fake.ts';
import {
  actor,
  asMigrator,
  grantFeatures,
  holdsOf,
  memberOf,
  offersOf,
  type ScheduleTenant,
  scheduleTenant,
  setRules,
  storeDayLimit,
  testRules,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// The real holds; while `lost.confirm` is set, the connection is lost just before a hold is
// confirmed, when its booking record is written already.
const lost = vi.hoisted(() => ({ confirm: false }));
vi.mock('../../src/schedule/holds.ts', async (original) => {
  const real = await original<typeof import('../../src/schedule/holds.ts')>();
  const setHoldState: typeof real.setHoldState = async (tx, bookingId, state) => {
    if (lost.confirm && state === 'confirmed') throw new Error('connection lost');
    return real.setHoldState(tx, bookingId, state);
  };
  return { ...real, setHoldState };
});

type CallOptions = MockLanguageModelV4['doGenerateCalls'][number];
type Step = GenerateResult | ((call: CallOptions) => GenerateResult | Promise<GenerateResult>);

// Monday 3 March 2031, 07:00 in New York (UTC-5).
const NOW = new Date('2031-03-03T12:00:00Z');
const FEATURES = ['inbox.ai.reply', 'inbox.core', 'schedule.core'];
const WITH_CALENDAR = [...FEATURES, ...CALENDAR_FEATURES];
const CALENDAR = 'owner@acme-calendar.test';
const RULES = testRules({ maxDaysAhead: 14 }, { open: '09:00', close: '17:00' });
const KEPT = [...TURN_TOOL_NAMES].sort();
const LABEL = /^[A-Z][a-z]+, March \d+ at \d+:\d\d (AM|PM) E[SD]T$/;

interface Side {
  t: ScheduleTenant;
  sys: ScheduleRecords;
}
let a: Side;
let b: Side;
let fake: CalendarFake;

async function sideOf(prefix: string): Promise<Side> {
  const t = await scheduleTenant(prefix);
  await setRules(t, RULES);
  return { t, sys: await scheduleRecords(t.tenantId) };
}

beforeAll(async () => {
  fake = await startCalendarFake();
  a = await sideOf('schaia');
  b = await sideOf('schaib');
  await grantFeatures(b.t.tenantId, WITH_CALENDAR);
  await asMigrator(
    b.t.tenantId,
    `insert into tenant.schedule_calendars (tenant_id, connection_id, provider, calendar_id)
     values ($1::uuid, $2::uuid, 'google_calendar', $3)`,
    [b.t.tenantId, await addGoogleConnection(b.t.db, actor), CALENDAR],
  );
}, 60_000);
afterAll(async () => {
  await fake.close();
});
beforeEach(() => {
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
});
afterEach(async () => {
  lost.confirm = false;
  modelHooks.languageModel = null;
  for (const side of [a, b]) await expectSound(side);
});

// ---------- a customer, and a turn of the AI in their conversation ----------

interface Customer {
  side: Side;
  conversationId: string;
  lead: NonNullable<ReplyContext['lead']>;
}
/** The conversations of each lead of the file, by lead id. */
const conversations = new Map<string, string[]>();

function customer(side: Side, lead: Partial<Customer['lead']> = {}): Customer {
  const own = {
    id: newId(),
    name: 'Ada Lovelace',
    email: 'ada@example.test',
    phone: '+15555550123',
    stillTheirs: async () => true,
    ...lead,
  };
  const conversationId = newId();
  conversations.set(own.id, [...(conversations.get(own.id) ?? []), conversationId]);
  return { side, conversationId, lead: own };
}

interface Turn {
  decision: TurnDecision;
  model: MockLanguageModelV4;
  /** What each tool call was answered, in order. */
  results: { name: string; text: string }[];
}

function resultsIn(call: CallOptions | undefined): Turn['results'] {
  return (call?.prompt ?? []).flatMap((message) =>
    message.role === 'tool'
      ? message.content.flatMap((part) =>
          part.type === 'tool-result'
            ? [{ name: part.toolName, text: String((part.output as { value?: unknown }).value) }]
            : [],
        )
      : [],
  );
}

/** One turn: each model call answers the next step; a function step sees the call. */
async function turn(
  who: Customer,
  steps: Step[],
  { mode = 'auto' as 'auto' | 'draft', features = FEATURES } = {},
): Promise<Turn> {
  let at = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async (call) => {
      const step = steps[at];
      at += 1;
      if (step === undefined) throw new Error('no step left');
      return typeof step === 'function' ? step(call) : step;
    },
  });
  modelHooks.languageModel = model;
  const { db, tenantId } = who.side.t;
  const { email, phone } = who.lead;
  const decision = await decideTurn(
    tenantId,
    {
      conversationId: who.conversationId,
      lead: who.lead,
      leadKeys: [
        ...(email ? [{ kind: 'email' as const, value: email }] : []),
        ...(phone ? [{ kind: 'phone' as const, value: phone }] : []),
      ],
      input: testInput({
        now: NOW.toISOString(),
        settings: { hours: { afterHoursMode: 'normal' } },
        unanswered: ['Can someone come and look at my roof?'],
      }),
    },
    mode,
    new AbortController().signal,
    'default',
    { db, features },
  );
  expect(model.doGenerateCalls).toHaveLength(steps.length);
  return { decision, model, results: resultsIn(model.doGenerateCalls.at(-1)) };
}

const offer = (count = 1, preference: string | null = null) =>
  callTools({ name: 'offer_times', input: { preference, count } });
const book = (slot_id: string) => callTools({ name: 'book_meeting', input: { slot_id } });
const cancel = () => callTools({ name: 'cancel_meeting', input: { reason: 'Changed plans.' } });

/** The times of the last `offer_times` result the model sees. */
function seen(call: CallOptions): { id: string; label: string }[] {
  const text = resultsIn(call).findLast((r) => r.name === 'offer_times')?.text ?? '';
  const data = /^data: (.*)$/m.exec(text)?.[1];
  if (data === undefined) throw new Error(`no times in: ${text}`);
  return (JSON.parse(data) as { slots: { id: string; label: string }[] }).slots;
}
/** Books the `n`th time the model was last offered. */
const bookSeen =
  (n = 0): Step =>
  (call) =>
    book(seen(call)[n]?.id ?? '');

const DONE = say('Thanks, that is noted. See you then!');
/** A reply the guard refuses: a price the business never gave. */
const REFUSED = say('You are booked, and a full roof replacement costs $500.');

const texts = (t: Turn) => t.results.map((r) => r.text);
const labelOf = (text: string | undefined) => /^Booked: (.*)\.$/m.exec(text ?? '')?.[1] ?? '';

/** Offers one time and books it, in one turn. */
async function booked(who: Customer, options = {}): Promise<Turn> {
  const done = await turn(who, [offer(), bookSeen(), DONE], options);
  expect(texts(done)[1]).toMatch(/^status: applied\nBooked: /);
  return done;
}

// ---------- the tenant as it is ----------

const holdsFor = async (who: Customer) =>
  (await holdsOf(who.side.t.tenantId)).filter((h) => h.caller_key === who.lead.id);
const liveFor = async (who: Customer) =>
  (await holdsFor(who)).filter((h) => h.state !== 'cancelled');
async function recordOf(side: Side, id: string): Promise<RecordRow> {
  const row = await side.sys.store.get(side.sys.bindings.schedule_booking.typeId, id);
  if (!row) throw new Error('no record');
  return row;
}
const statusOf = async (side: Side, id: string) =>
  (await recordOf(side, id)).values[side.sys.bindings.schedule_booking.fields.status];

async function setValue(side: Side, id: string, key: 'status' | 'ends_at', value: unknown) {
  const { typeId, fields } = side.sys.bindings.schedule_booking;
  const { version } = await recordOf(side, id);
  await side.sys.store.update(typeId, id, {
    expectedVersion: version,
    values: { [fields[key]]: value },
  });
}

async function memberBooks(side: Side, slotId: string): Promise<string> {
  const member = memberOf(side.t);
  const row = await bookSlot({
    db: side.t.db,
    ...member,
    bindings: side.sys.bindings,
    settings: await readScheduleSettings(side.t.db),
    now: NOW,
    calendarBusy: [],
    slotId,
    customer: { name: 'Grace Hopper' },
    title: 'Member meeting',
    commandId: newId(),
    source: 'manual',
  });
  return row.id;
}

/** Every booking of a lead is on a slot offered in its conversations; no two live holds overlap. */
async function expectSound(side: Side) {
  const holds = await holdsOf(side.t.tenantId);
  const offers = await offersOf(side.t.tenantId);
  for (const hold of holds) {
    if (hold.caller_key === null) continue;
    const own = conversations.get(hold.caller_key) ?? [];
    const at = hold.starts_at.getTime();
    expect(
      offers.some((o) => own.includes(o.caller_key) && new Date(o.slot_id).getTime() === at),
      `offered: ${hold.starts_at.toISOString()}`,
    ).toBe(true);
  }
  const live = holds.filter((h) => h.state !== 'cancelled');
  for (const [i, hold] of live.entries()) {
    const next = live[i + 1];
    if (next) expect(hold.ends_at.getTime()).toBeLessThanOrEqual(next.starts_at.getTime());
  }
}

/** Resolves for everyone once `n` calls wait in it. */
function meet(n: number): () => Promise<void> {
  let open = () => {};
  const all = new Promise<void>((resolve) => {
    open = resolve;
  });
  let waiting = 0;
  return () => {
    waiting += 1;
    if (waiting === n) open();
    return all;
  };
}

describe('TSCH2-KS3 offer, book and cancel', () => {
  it('books an offered free slot for the lead, and says it again without a second booking', async () => {
    const who = customer(a);
    const first = await turn(who, [offer(3, 'weekday mornings'), bookSeen(1), DONE]);
    expect(first.decision).toMatchObject({ outcome: 'replied', author: 'ai', handOver: false });
    const slots = seen(first.model.doGenerateCalls[1] as CallOptions);
    expect(slots).toHaveLength(3);
    for (const slot of slots) {
      expect(Object.keys(slot)).toEqual(['id', 'label']);
      expect(slot.label).toMatch(LABEL);
    }
    expect(texts(first)[0]).toContain('Offer these times as written, and nothing else.');
    const label = labelOf(texts(first)[1]);
    expect(`${label} EST`).toBe(slots[1]?.label);

    const [hold, ...more] = await holdsFor(who);
    expect(more).toEqual([]);
    expect(hold).toMatchObject({
      state: 'confirmed',
      source: 'ai',
      created_by: null,
      caller_kind: 'inbox_lead',
      starts_at: new Date(slots[1]?.id ?? ''),
    });
    const { fields } = a.sys.bindings.schedule_booking;
    expect((await recordOf(a, hold?.booking_id ?? '')).values).toMatchObject({
      [fields.title]: inboxText('ai.booking.title'),
      [fields.customer_name]: who.lead.name,
      [fields.customer_email]: who.lead.email,
      [fields.customer_phone]: who.lead.phone,
      [fields.source]: 'ai',
      [fields.status]: 'confirmed',
    });
    // Nothing the model read names the booking, the lead, the conversation or the tenant.
    const prompts = JSON.stringify(first.model.doGenerateCalls.map((c) => c.prompt));
    for (const id of [hold?.booking_id, who.lead.id, who.conversationId, a.t.tenantId]) {
      expect(prompts).not.toContain(id);
    }

    // The same call again: in a run tried again, and twice in one step.
    const slotId = slots[1]?.id ?? '';
    const twice = callTools(
      { name: 'book_meeting', input: { slot_id: slotId } },
      { name: 'book_meeting', input: { slot_id: slotId } },
    );
    const again = await turn(who, [twice, DONE]);
    const already = `status: applied\nAlready booked: ${label}.`;
    expect(texts(again)).toEqual([already, already]);
    // Another offered time, or new times: refused with the meeting's time and the way out.
    const other = await turn(who, [book(slots[0]?.id ?? ''), offer(), DONE]);
    for (const text of texts(other)) {
      expect(text).toMatch(/^status: rejected\n/);
      expect(text).toContain(`already has a meeting on ${label}`);
      expect(text).toContain('cancel it with cancel_meeting first');
    }
    expect(await holdsFor(who)).toHaveLength(1);
  });

  it('refuses a slot that was never offered in this conversation', async () => {
    const [who, other] = [customer(a), customer(a)];
    const theirs = await turn(other, [offer(), DONE]);
    const [slot] = seen(theirs.model.doGenerateCalls[1] as CallOptions);
    const done = await turn(who, [book(slot?.id ?? ''), book('tomorrow at 9'), DONE]);
    for (const text of texts(done)) {
      expect(text).toMatch(/^status: rejected\n/);
      expect(text).toContain('Get times with offer_times first');
    }
    expect(await holdsFor(who)).toEqual([]);
  });

  it('a member takes the offered slot: refused, offered again and booked within the six steps', async () => {
    const who = customer(a);
    let taken = '';
    const done = await turn(who, [
      offer(),
      async (call) => {
        taken = seen(call)[0]?.id ?? '';
        await memberBooks(a, taken);
        return book(taken);
      },
      offer(),
      bookSeen(),
      DONE,
    ]);
    expect(done.model.doGenerateCalls.length).toBeLessThanOrEqual(INBOX_MAX_STEPS);
    expect(texts(done)[1]).toMatch(/^status: rejected\n/);
    expect(texts(done)[1]).toContain('do not confirm this time');
    expect(texts(done)[3]).toMatch(/^status: applied\nBooked: /);
    const [hold, ...more] = await holdsFor(who);
    expect(more).toEqual([]);
    expect(hold?.starts_at).not.toEqual(new Date(taken));
    expect(done.decision.outcome).toBe('replied');
  });

  it('cancels only the bookings the AI made for this lead', async () => {
    const [who, other] = [customer(a), customer(a)];
    await booked(who);
    await booked(other);
    const slots = await scheduleSlots({
      ...a.sys,
      settings: await readScheduleSettings(a.t.db),
      now: NOW,
      calendarBusy: [],
    });
    const memberBooking = await memberBooks(a, slots.at(-1)?.id ?? '');
    const [mine] = await holdsFor(who);
    const [theirs] = await holdsFor(other);

    const done = await turn(who, [cancel(), cancel(), DONE]);
    expect(texts(done)[0]).toMatch(
      /^status: applied\nCancelled: the meeting on \w+, March .* is off\.$/,
    );
    expect(texts(done)[1]).toMatch(
      /^status: rejected\nThe customer has no booked meeting to cancel/,
    );
    expect(await statusOf(a, mine?.booking_id ?? '')).toBe('cancelled');
    expect(await statusOf(a, theirs?.booking_id ?? '')).toBe('confirmed');
    expect(await statusOf(a, memberBooking)).toBe('confirmed');
    expect(await liveFor(who)).toEqual([]);
  });

  it('runs the calls of one step in their order: another time is cancel, times, book', async () => {
    const who = customer(a);
    await booked(who);
    const done = await turn(who, [
      callTools(
        { name: 'cancel_meeting', input: { reason: 'Another time.' } },
        { name: 'offer_times', input: { preference: null, count: 2 } },
      ),
      bookSeen(1),
      DONE,
    ]);
    expect(texts(done).map((text) => text.split('\n')[0])).toEqual(
      Array(3).fill('status: applied'),
    );
    expect((await holdsFor(who)).map((h) => h.state).sort()).toEqual(['cancelled', 'confirmed']);
  });

  it('drops every id the model adds, and takes none in an input', async () => {
    const [who, other] = [customer(a), customer(a)];
    await booked(other);
    const [theirs] = await holdsFor(other);
    const ids = {
      leadId: other.lead.id,
      conversationId: other.conversationId,
      bookingId: theirs?.booking_id,
      booking_id: theirs?.booking_id,
      tenantId: b.t.tenantId,
    };
    const done = await turn(who, [
      callTools({ name: 'offer_times', input: { preference: null, count: 1, ...ids } }),
      (call) => callTools({ name: 'book_meeting', input: { slot_id: seen(call)[0]?.id, ...ids } }),
      callTools({ name: 'cancel_meeting', input: { reason: 'Changed plans.', ...ids } }),
      DONE,
    ]);
    expect(texts(done).map((text) => text.split('\n')[0])).toEqual(
      Array(3).fill('status: applied'),
    );
    expect((await holdsFor(who)).map((h) => h.state)).toEqual(['cancelled']);
    expect((await liveFor(other)).map((h) => h.booking_id)).toEqual([theirs?.booking_id]);
    const inputs = (done.model.doGenerateCalls[0]?.tools ?? []).flatMap((t) =>
      t.type === 'function' && !KEPT.includes(t.name)
        ? [[t.name, Object.keys(t.inputSchema.properties ?? {})]]
        : [],
    );
    expect(Object.fromEntries(inputs)).toEqual({
      offer_times: ['preference', 'count'],
      book_meeting: ['slot_id'],
      cancel_meeting: ['reason'],
    });
  });

  it('books a lead without a name, and one whose name is longer than a booking takes', async () => {
    const { customer_name } = a.sys.bindings.schedule_booking.fields;
    for (const [name, want] of [
      [null, inboxText('lead.unknown')],
      [`x${'🏠'.repeat(240)}`, `x${'🏠'.repeat(99)}`],
    ] as const) {
      const who = customer(a, { name, email: null, phone: null });
      await booked(who);
      const [hold] = await holdsFor(who);
      expect((await recordOf(a, hold?.booking_id ?? '')).values[customer_name]).toBe(want);
    }
  });
});

describe('a stored daily limit the server cannot read', () => {
  it('stops the AI: a second meeting of the day is not booked', async () => {
    const side = await sideOf('schaic');
    // Open today alone, so both times are of one day.
    const closed = { tuesday: [], wednesday: [], thursday: [], friday: [] };
    const weekly = { ...schemas.scheduleRulesSchema.parse(RULES).weekly, ...closed };
    await setRules(side.t, { ...RULES, maxDaysAhead: 1, weekly });
    // Below the lowest limit: one meeting a day.
    await storeDayLimit(side.t.db, 0);
    const who = customer(side);
    let days: string[] = [];
    const done = await turn(who, [
      offer(2),
      async (call) => {
        const [one, two] = seen(call);
        days = [one, two].map((s) => (s?.id ?? '').slice(0, 10));
        await memberBooks(side, one?.id ?? '');
        return book(two?.id ?? '');
      },
      DONE,
    ]);
    expect(days).toEqual(['2031-03-03', '2031-03-03']);
    const live = (await holdsOf(side.t.tenantId)).filter((h) => h.state !== 'cancelled');
    expect({ booked: live.map((h) => h.source), told: texts(done)[1] }).toEqual({
      booked: ['manual'],
      told: expect.stringMatching(/^status: rejected\nThat time is no longer free/),
    });
  });
});

describe('TSCH2-KS3 calls at the same moment', () => {
  it('two leads on one slot: one booking', async () => {
    const both = [customer(a), customer(a)];
    const ready = meet(2);
    // The seam holds one model at a time: one model for both turns, by the customer's name.
    const slotIds: string[] = [];
    const turns = await together(both, async (call) => {
      slotIds.push(seen(call)[0]?.id ?? '');
      await ready();
      return book(seen(call)[0]?.id ?? '');
    });
    expect(slotIds[0]).toBe(slotIds[1]);
    const answers = turns.map((t) => texts(t)[1] ?? '').sort();
    expect(answers[0]).toMatch(/^status: applied\nBooked: /);
    expect(answers[1]).toMatch(/^status: rejected\n/);
    const live = await Promise.all(both.map(liveFor));
    expect(live.flat()).toHaveLength(1);
  });

  it('one lead from two conversations: one future booking', async () => {
    const one = customer(a);
    const both = [one, customer(a, one.lead)];
    const ready = meet(2);
    let nth = 0;
    const turns = await together(both, async (call) => {
      const slot = seen(call)[nth++];
      await ready();
      return book(slot?.id ?? '');
    });
    const answers = turns.map((t) => texts(t)[1] ?? '').sort();
    expect(answers[0]).toMatch(/^status: applied\nBooked: /);
    expect(answers[1]).toMatch(/^status: rejected\nThe customer already has a meeting/);
    expect(await liveFor(one)).toHaveLength(1);
  });

  /** Two turns at once, each: two times, `pick`, done. The step is read from the call. */
  async function together(both: Customer[], pick: Step): Promise<Turn[]> {
    const { db, tenantId } = a.t;
    const calls = new Map<string, CallOptions>();
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: async (call) => {
        const said = JSON.stringify(call.prompt);
        const mark = both.findIndex((_, i) => said.includes(`roof ${i} please`));
        calls.set(String(mark), call);
        const done = resultsIn(call).length;
        if (done === 0) return offer(2);
        return done === 1 && typeof pick === 'function' ? pick(call) : DONE;
      },
    });
    const decisions = await Promise.all(
      both.map((who, i) =>
        decideTurn(
          tenantId,
          {
            conversationId: who.conversationId,
            lead: who.lead,
            leadKeys: [],
            input: testInput({
              now: NOW.toISOString(),
              settings: { hours: { afterHoursMode: 'normal' } },
              unanswered: [`roof ${i} please`],
            }),
          },
          'auto',
          new AbortController().signal,
          'default',
          { db, features: FEATURES },
        ),
      ),
    );
    return decisions.map((decision, i) => ({
      decision,
      model: modelHooks.languageModel as MockLanguageModelV4,
      results: resultsIn(calls.get(String(i))),
    }));
  }
});

describe('a lead that is not known to be the writer’s any more', () => {
  it('no tool does anything: each asks again when it runs', async () => {
    const who = customer(a);
    await booked(who);
    let asked = 0;
    const stranger = customer(a, {
      ...who.lead,
      stillTheirs: async () => {
        asked += 1;
        return false;
      },
    });
    const done = await turn(stranger, [offer(), book('2031-03-04T14:00Z'), cancel(), DONE]);
    expect(texts(done)).toHaveLength(3);
    for (const text of texts(done)) {
      expect(text).toMatch(/^status: rejected\nOnline booking is not available\./);
    }
    expect(asked).toBe(3);
    expect(await liveFor(who)).toHaveLength(1);
  });

  it('a turn without the lead has no booking tool', async () => {
    const { db, tenantId } = a.t;
    const names: string[] = [];
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: async (call) => {
        names.push(...(call.tools ?? []).map((t) => t.name));
        return DONE;
      },
    });
    const input = testInput({
      now: NOW.toISOString(),
      settings: { hours: { afterHoursMode: 'normal' } },
      unanswered: ['Please cancel my meeting.'],
    });
    const context = { conversationId: newId(), lead: null, leadKeys: [], input };
    const signal = new AbortController().signal;
    await decideTurn(tenantId, context, 'auto', signal, 'default', { db, features: FEATURES });
    expect(names.sort()).toEqual(KEPT);
  });
});

describe('TSCH2-KS3 drafts and refused replies', () => {
  const notice = inboxText('ai.handoff.customerNotice');

  it('a draft turn has offer_times only and books and cancels nothing', async () => {
    const who = customer(a);
    const first = await turn(who, [offer(), bookSeen(), cancel(), DONE], { mode: 'draft' });
    for (const call of first.model.doGenerateCalls) {
      expect((call.tools ?? []).map((t) => t.name).sort()).toEqual([...KEPT, 'offer_times'].sort());
    }
    expect(texts(first)[0]).toContain('You cannot book');
    expect(texts(first)[1]).toContain('unavailable tool');
    expect(texts(first)[2]).toContain('unavailable tool');
    expect(first.decision.outcome).toBe('drafted');
    expect(await holdsFor(who)).toEqual([]);

    // The time offered in the draft is booked by a later turn in auto mode; then a draft turn is
    // told of the meeting, without a tool it does not have.
    const [slot] = seen(first.model.doGenerateCalls[1] as CallOptions);
    await turn(who, [book(slot?.id ?? ''), DONE]);
    const later = await turn(who, [offer(), cancel(), REFUSED], { mode: 'draft' });
    expect(texts(later)[0]).toContain('tell them the team will arrange it');
    expect(texts(later)[0]).not.toContain('cancel_meeting');
    expect(later.decision).toMatchObject({ outcome: 'handoff', text: null });
    expect(await liveFor(who)).toHaveLength(1);
  });

  it('a refused reply after book_meeting leaves no live booking, and the notice names it', async () => {
    const [who, other] = [customer(a), customer(a)];
    await booked(other);
    const done = await turn(who, [offer(), bookSeen(), REFUSED]);
    const when = labelOf(texts(done)[1]);
    expect(done.decision).toMatchObject({
      outcome: 'handoff',
      author: 'system',
      handOver: true,
      codes: ['price_not_allowed'],
      text: `${notice} ${inboxText('ai.handoff.meetingCancelledAt', { when })}`,
    });
    const [hold] = await holdsFor(who);
    expect(hold?.state).toBe('cancelled');
    expect(await statusOf(a, hold?.booking_id ?? '')).toBe('cancelled');
    expect(await liveFor(other)).toHaveLength(1);
  });

  it('a booking whose hold could not be confirmed is known to the turn, and taken back', async () => {
    lost.confirm = true;
    const who = customer(a);
    const kept = await booked(who);
    expect(kept.decision.outcome).toBe('replied');
    expect((await liveFor(who)).map((h) => h.state)).toEqual(['held']);

    const refusedOne = customer(a);
    const done = await turn(refusedOne, [offer(), bookSeen(), REFUSED]);
    const when = labelOf(texts(done)[1]);
    expect(when).not.toBe('');
    expect(done.decision).toMatchObject({
      outcome: 'handoff',
      text: `${notice} ${inboxText('ai.handoff.meetingCancelledAt', { when })}`,
    });
    const [hold] = await holdsFor(refusedOne);
    expect(hold?.state).toBe('cancelled');
    expect(await statusOf(a, hold?.booking_id ?? '')).toBe('cancelled');
    expect(await liveFor(who)).toHaveLength(1);
  });

  it('a refused reply after a repeated book_meeting leaves the earlier booking', async () => {
    const who = customer(a);
    const first = await booked(who);
    const [slot] = seen(first.model.doGenerateCalls[1] as CallOptions);
    const done = await turn(who, [book(slot?.id ?? ''), REFUSED]);
    expect(texts(done)[0]).toContain('Already booked');
    expect(done.decision).toMatchObject({ outcome: 'handoff', text: notice });
    expect(await liveFor(who)).toHaveLength(1);
  });

  it('a refused reply leaves a cancel as it is, and takes back the booking made after it', async () => {
    const who = customer(a);
    await booked(who);
    const cancelled = await turn(who, [cancel(), REFUSED]);
    expect(cancelled.decision).toMatchObject({ outcome: 'handoff', text: notice });
    expect(await liveFor(who)).toEqual([]);

    const both = await turn(who, [offer(), bookSeen(), cancel(), REFUSED]);
    expect(both.decision.text).toBe(notice);
    const last = await turn(who, [offer(), bookSeen(), cancel(), offer(), bookSeen(), REFUSED]);
    expect(last.decision.text).toContain(labelOf(texts(last)[4]));
    expect(await liveFor(who)).toEqual([]);
  });

  it('names no time it does not have', async () => {
    const who = customer(a);
    const first = await booked(who);
    const [slot] = seen(first.model.doGenerateCalls[1] as CallOptions);
    const [hold] = await holdsFor(who);
    // A member set an end before the start: the booking has no span, so the module has no time.
    await setValue(a, hold?.booking_id ?? '', 'ends_at', NOW.toISOString());
    const unknown = await turn(who, [offer(), DONE]);
    expect(texts(unknown)[0]).toMatch(/^status: rejected\nThe customer already has a meeting/);
    const off = await turn(who, [cancel(), DONE]);
    expect(texts(off)[0]).toContain("Cancelled: the customer's meeting is off.");

    // A member cancelled the record alone: its hold still stops a booking, and has no `booking`.
    await turn(who, [book(slot?.id ?? ''), DONE]);
    const [again] = await liveFor(who);
    await setValue(a, again?.booking_id ?? '', 'status', 'cancelled');
    const withdrawn = await turn(who, [book(slot?.id ?? ''), DONE]);
    for (const text of [texts(unknown)[0], texts(off)[0], texts(withdrawn)[0]]) {
      expect(text).toContain('state no time');
      expect(text).not.toMatch(/March|\d:\d\d|null|undefined|cancel_meeting/);
    }
    expect(texts(withdrawn)[0]).toMatch(/^status: rejected\n/);
    // The sweep ends such a hold; here at once, so its time is free for the next case.
    await asMigrator(
      a.t.tenantId,
      `update tenant.schedule_holds set state = 'cancelled' where booking_id = $1::uuid`,
      [again?.booking_id],
    );

    // The booking of the turn itself lost its time before the guard refused the reply.
    const late = customer(a);
    const done = await turn(late, [
      offer(),
      bookSeen(),
      async () => {
        const [made] = await liveFor(late);
        await setValue(a, made?.booking_id ?? '', 'ends_at', NOW.toISOString());
        return REFUSED;
      },
    ]);
    expect(done.decision.text).toBe(`${notice} ${inboxText('ai.handoff.meetingCancelled')}`);
    expect(await liveFor(late)).toEqual([]);
  });

  it('an unexpected error of a tool fails the turn, and the model is not told what it was', async () => {
    // The module takes no phone number of this length.
    const who = customer(a, { phone: `+${'5'.repeat(60)}` });
    let told = '';
    await expect(
      turn(who, [
        offer(),
        bookSeen(),
        (call) => {
          told = resultsIn(call).at(-1)?.text ?? '';
          return DONE;
        },
      ]),
    ).rejects.toMatchObject({ code: 'VALIDATION', issues: [{ path: 'customer.phone' }] });
    expect(told).toBe('Error: This did not work. Say nothing about a meeting.');
    expect(await holdsFor(who)).toEqual([]);
  });
});

describe('TSCH2-KS3 the provider', () => {
  const offeredTools = async (side: Side, features: string[]) => {
    const { model } = await turn(customer(side), [DONE], { features });
    return (model.doGenerateCalls[0]?.tools ?? []).map((t) => t.name).sort();
  };

  it('gives nothing without a feature or a bound schedule: the turn is as before', async () => {
    const all = [...KEPT, 'offer_times', 'book_meeting', 'cancel_meeting'].sort();
    expect(await offeredTools(b, FEATURES)).toEqual(all);
    for (const off of ['schedule.core', 'inbox.ai.reply']) {
      const features = FEATURES.filter((key) => key !== off);
      expect(await offeredTools(b, features), off).toEqual(KEPT);
    }
    const [row] = await asMigrator<{ bindings: unknown }>(
      b.t.tenantId,
      'select bindings from tenant.schedule_settings',
    );
    const bind = (bindings: unknown) =>
      asMigrator(b.t.tenantId, 'update tenant.schedule_settings set bindings = $1::jsonb', [
        JSON.stringify(bindings),
      ]);
    await bind({});
    try {
      expect(await offeredTools(b, FEATURES)).toEqual(KEPT);
    } finally {
      await bind(row?.bindings);
    }
  });

  it('merges the tools of every provider and refuses a name given twice', async () => {
    const one = { name: 'one', tools: async () => ({ look_up: {} as never }) };
    const none = { name: 'none', tools: async () => null };
    const two = { name: 'two', tools: async () => ({ save: {} as never }) };
    const nowhere = {} as ProvidedTurn;
    expect(Object.keys(await providedTools(nowhere, [one, none, two]))).toEqual([
      'look_up',
      'save',
    ]);
    await expect(providedTools(nowhere, [one, { ...one, name: 'again' }])).rejects.toThrow(
      'provider "again" gives the tool "look_up" twice',
    );
  });
});

describe('TSCH2-KS3 the calendar', () => {
  const options = { features: WITH_CALENDAR };

  it('never offers a time the calendar has as busy', async () => {
    const free = await scheduleSlots({
      ...b.sys,
      settings: await readScheduleSettings(b.t.db),
      now: NOW,
      calendarBusy: [],
    });
    const only = free[5];
    if (!only) throw new Error('no free slot');
    const end = new Date(NOW.getTime() + 30 * 86_400_000).toISOString();
    const setBusy = (busy: { start: string; end: string }[]) =>
      asMigrator(b.t.tenantId, 'update tenant.schedule_calendars set busy_cache = $1::jsonb', [
        JSON.stringify(busy),
      ]);
    await setBusy([
      { start: NOW.toISOString(), end: only.startsAt },
      { start: only.endsAt, end },
    ]);
    const done = await turn(customer(b), [offer(5), DONE], options);
    expect(seen(done.model.doGenerateCalls[1] as CallOptions).map((s) => s.id)).toEqual([only.id]);
    const wrong = await turn(customer(b), [offer(1, 'after 6 pm'), DONE], options);
    expect(texts(wrong)[0]).toContain('None matched what the customer asked for');

    await setBusy([{ start: NOW.toISOString(), end }]);
    const full = await turn(customer(b), [offer(5), DONE], options);
    expect(texts(full)[0]).toMatch(/^status: rejected\nThere is no free time to offer\. Tell/);
    await setBusy([]);
  });

  it('book_meeting makes one event in the calendar, and cancel_meeting deletes it', async () => {
    fake.reset();
    fake.google.calendars.set(CALENDAR, { summary: 'B', accessRole: 'owner', events: [] });
    const sync = (topic: string) => {
      const ctx: JobContext = {
        job: SCHEDULE_CALENDARS_SYNC_JOB,
        tenantId: b.t.tenantId,
        attempt: 1,
        lastAttempt: false,
        signal: new AbortController().signal,
        db: b.t.db,
        actor,
        idempotencyKey: 'ai-tools-test',
        commit: (change) => commitChange(b.t.db, change),
        event: { id: newId(), topic, payload: {}, createdAt: NOW },
      };
      return syncCalendars(ctx, () => NOW);
    };
    const ops = () => fake.requests.map((r) => r.op);
    const who = customer(b);
    await booked(who, options);
    await sync('schedule.confirm');
    await sync('schedule.confirm');
    expect(ops()).toEqual(['create_event']);
    const [event] = fake.google.calendars.get(CALENDAR)?.events ?? [];
    expect(event?.summary).toBe('Meeting');
    expect(event?.description).toContain('Booked by the AI assistant.');

    await turn(who, [cancel(), DONE], options);
    await sync('schedule.cancel');
    await sync('schedule.cancel');
    expect(ops()).toEqual(['create_event', 'delete_event']);
  });
});
