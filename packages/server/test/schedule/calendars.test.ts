// The job `schedule.calendars.sync` and the calendar's busy time in slots and bookings (TSCH2S04;
// autobuild/SPEC.md Q37.52, Q37.55; KPI TSCH2-KS4), once per vendor against the fake calendars of
// `calendar-fake.ts` behind the real gate: busy times are never offered or booked, each booking
// has one event made once and deleted once, only the named fields leave the platform, and a call
// that fails keeps the cache. The clock is an argument; one tenant for the whole file.
import { AUDIT_LOG_SOURCE, commitChange, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { type JobContext, jobByName, registeredSchedules, subscribersOf } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { googleEventId, type Interval } from '@erp/scheduling';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { MICROSOFT_BOOKING_PROPERTY } from '../../src/connectors/index.ts';
import { bindSchedule } from '../../src/schedule/binding.ts';
import { type BookSlotInput, bookSlot, cancelBooking } from '../../src/schedule/book.ts';
import { FIRST_READ_GRACE_SECONDS, readCalendarBusy } from '../../src/schedule/calendars/busy.ts';
import {
  draftOf,
  EVENT_BATCH,
  MAX_BUSY_SPANS,
  mergedSpans,
  SCHEDULE_CALENDARS_SYNC_JOB,
  syncCalendars,
} from '../../src/schedule/calendars/sync.ts';
import { registerScheduleJobs } from '../../src/schedule/jobs.ts';
import { type ScheduleRecords, scheduleRecords } from '../../src/schedule/records.ts';
import {
  readScheduleSettings,
  type ScheduleRulesInput,
  setScheduleSettings,
} from '../../src/schedule/settings.ts';
import { scheduleSlots } from '../../src/schedule/slots.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import {
  addGoogleConnection,
  addMicrosoftConnection,
  CALENDAR_FEATURES,
  type CalendarFake,
  startCalendarFake,
} from './calendar-fake.ts';
import { actor, asMigrator, grantFeatures, testRules } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

// Monday 3 March 2031, 07:00 in New York (UTC-5).
const NOW = new Date('2031-03-03T12:00:00Z');
const at = (time: string) => `2031-03-04T${time}:00.000Z`;
const TEN = at('15:00');
const ELEVEN = at('16:00');
const FEATURES = ['schedule.core', ...CALENDAR_FEATURES];
const CUSTOMER = { name: 'Ada Lovelace', email: 'ada@example.test', phone: '+15555550123' };

let fake: CalendarFake;
let ws: Workspace;
let sys: ScheduleRecords;
const connections: Record<string, string> = {};

/** One vendor: its calendar at the fake, in the vendor's own form of an event. */
interface Vendor {
  provider: 'google_calendar' | 'microsoft_calendar';
  calendarId: string;
  open(): void;
  /** Adds an event with the platform's mark (`mark`) or without; its id. */
  add(e: { start: string; end: string; id?: string; free?: boolean; mark?: boolean }): string;
  /** The events that are there, as what the platform wrote. */
  events(): { id: string; title: string; text: string; start: number; end: number }[];
  move(id: string, start: string, end: string): void;
  /** Someone deletes the event in the calendar, and a create of its booking finds that. */
  deleted(id: string): void;
}

const google: Vendor = {
  provider: 'google_calendar',
  calendarId: 'planted.owner@acme-calendar.test',
  open: () =>
    fake.google.calendars.set(google.calendarId, { summary: 'A', accessRole: 'owner', events: [] }),
  add({ start, end, id, free, mark }) {
    const eventId = id ?? (mark ? googleEventId(newId()) : `7k${newId().replaceAll('-', '')}`);
    fake.google.calendars.get(google.calendarId)?.events.push({
      id: eventId,
      status: 'confirmed',
      ...(free ? { transparency: 'transparent' as const } : {}),
      start: { dateTime: start },
      end: { dateTime: end },
      summary: 'Planted title',
      ...(mark ? { extendedProperties: { private: { hsrbBookingId: newId() } } } : {}),
    });
    return eventId;
  },
  events: () =>
    (fake.google.calendars.get(google.calendarId)?.events ?? [])
      .filter((e) => e.status !== 'cancelled')
      .map((e) => ({
        id: e.id,
        title: e.summary ?? '',
        text: e.description ?? '',
        start: Date.parse(e.start.dateTime ?? ''),
        end: Date.parse(e.end.dateTime ?? ''),
      })),
  move(id, start, end) {
    const event = fake.google.calendars.get(google.calendarId)?.events.find((e) => e.id === id);
    Object.assign(event ?? {}, { start: { dateTime: start }, end: { dateTime: end } });
  },
  deleted(id) {
    const event = fake.google.calendars.get(google.calendarId)?.events.find((e) => e.id === id);
    if (event) event.status = 'cancelled';
  },
};

const graphTime = (iso: string) => ({ dateTime: iso.slice(0, 19), timeZone: 'UTC' });
const microsoft: Vendor = {
  provider: 'microsoft_calendar',
  calendarId: 'AAMkPlanted-calendar_1=',
  open: () =>
    fake.microsoft.calendars.set(microsoft.calendarId, { name: 'A', canEdit: true, events: [] }),
  add({ start, end, id, free, mark }) {
    const eventId = id ?? `AAMk${newId()}=`;
    fake.microsoft.calendars.get(microsoft.calendarId)?.events.push({
      id: eventId,
      showAs: free ? 'free' : 'busy',
      start: graphTime(start),
      end: graphTime(end),
      subject: 'Planted title',
      ...(mark
        ? {
            singleValueExtendedProperties: [{ id: MICROSOFT_BOOKING_PROPERTY, value: newId() }],
          }
        : {}),
    });
    return eventId;
  },
  events: () =>
    (fake.microsoft.calendars.get(microsoft.calendarId)?.events ?? []).map((e) => ({
      id: e.id,
      title: e.subject ?? '',
      text: e.body?.content ?? '',
      start: Date.parse(`${e.start.dateTime.slice(0, 19)}Z`),
      end: Date.parse(`${e.end.dateTime.slice(0, 19)}Z`),
    })),
  move(id, start, end) {
    const events = fake.microsoft.calendars.get(microsoft.calendarId)?.events;
    const event = events?.find((e) => e.id === id);
    Object.assign(event ?? {}, { start: graphTime(start), end: graphTime(end) });
  },
  deleted() {
    fake.microsoft.repeatCancelled = true;
  },
};

const rows = <T>(text: string, params: unknown[] = []) => asMigrator<T>(ws.tenantId, text, params);

const setRules = async (over: ScheduleRulesInput = {}) => {
  const { version } = await readScheduleSettings(ws.db);
  const rules = testRules({ maxDaysAhead: 14, ...over }, { open: '09:00', close: '17:00' });
  await setScheduleSettings(ws.db, actor, rules, version);
};

beforeAll(async () => {
  fake = await startCalendarFake();
  ws = await crmWorkspace();
  await grantFeatures(ws.tenantId, FEATURES);
  await bindSchedule(ws.db, actor, await publishedSchema(ws.tenantId));
  sys = await scheduleRecords(ws.tenantId);
  connections.google_calendar = await addGoogleConnection(ws.db, actor);
  connections.microsoft_calendar = await addMicrosoftConnection(ws.db, actor);
}, 60_000);
afterAll(async () => {
  resetJobs();
  await fake.close();
});

/** An empty calendar chosen for the tenant, no hold and no booking. */
async function start(v: Vendor): Promise<void> {
  fake.reset();
  v.open();
  await rows('delete from tenant.schedule_holds');
  await rows('delete from tenant.schedule_calendars');
  const { typeId } = sys.bindings.schedule_booking;
  for (const row of (await sys.store.list({ typeId, limit: 200 })).rows) {
    await sys.store.remove(typeId, row.id, { expectedVersion: row.version });
  }
  await rows(
    `insert into tenant.schedule_calendars (tenant_id, connection_id, provider, calendar_id)
     values ($1::uuid, $2::uuid, $3, $4)`,
    [ws.tenantId, connections[v.provider], v.provider, v.calendarId],
  );
}

/** One run of the job; of the schedule when `topic` is left out. */
function sync(topic?: string, now = NOW) {
  const ctx: JobContext = {
    job: SCHEDULE_CALENDARS_SYNC_JOB,
    tenantId: ws.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: ws.db,
    actor,
    idempotencyKey: 'calendars-test',
    commit: (change) => commitChange(ws.db, change),
    ...(topic ? { event: { id: newId(), topic, payload: {}, createdAt: now } } : {}),
  };
  return syncCalendars(ctx, () => now);
}

const cache = async () => {
  const [row] = await rows<{
    busy_cache: { start: string; end: string }[];
    synced_at: Date | null;
    error_code: string | null;
  }>('select busy_cache, synced_at, error_code from tenant.schedule_calendars');
  if (!row) throw new Error('no calendar row');
  return row;
};
const busy = () => readCalendarBusy(ws.db, FEATURES, NOW);
const holds = () =>
  rows<{ booking_id: string; state: string; event: string | null; code: string | null }>(
    `select booking_id, state, calendar_event_id as event, calendar_error_code as code
       from tenant.schedule_holds order by created_at, booking_id`,
  );
const offered = async (calendarBusy: Interval[]) =>
  (
    await scheduleSlots({
      store: sys.store,
      bindings: sys.bindings,
      settings: await readScheduleSettings(ws.db),
      now: NOW,
      calendarBusy,
      from: new Date('2031-03-04T05:00:00Z'),
      days: 1,
    })
  ).map((s) => s.startsAt);
const book = async (over: Partial<BookSlotInput> = {}) =>
  bookSlot({
    db: ws.db,
    store: sys.store,
    bindings: sys.bindings,
    settings: await readScheduleSettings(ws.db),
    actor,
    now: NOW,
    calendarBusy: await busy(),
    slotId: '2031-03-04T15:00Z',
    customer: CUSTOMER,
    title: 'Intro call',
    location: 'Planted Street 7',
    notes: 'Planted note',
    commandId: newId(),
    source: 'manual',
    ...over,
  });
const cancel = (bookingId: string) =>
  cancelBooking({ db: ws.db, store: sys.store, bindings: sys.bindings, actor, bookingId });
/** The calls that wrote to the calendar. */
const writes = () =>
  fake.requests.map((r) => r.op).filter((op) => op !== 'free_busy' && op !== 'list_calendars');
/** A confirmed booking whose event is in the calendar. */
const bookedEvent = async () => {
  const { id } = await book();
  await sync('schedule.confirm');
  const eventId = (await holds())[0]?.event as string;
  return { id, eventId };
};
const TEN_TO_ELEVEN = [{ start: TEN, end: ELEVEN }];

describe('TSCH2-KS4 schedule.calendars.sync: the job', () => {
  it('runs every 300 seconds and on the events of a booking or a calendar that changed', () => {
    resetJobs();
    registerScheduleJobs();
    registerScheduleJobs();
    const job = jobByName(SCHEDULE_CALENDARS_SYNC_JOB);
    expect(job).toMatchObject({ queue: 'automation', feature: 'schedule.calendars' });
    expect(registeredSchedules().find((s) => s.job === job)?.everySeconds).toBe(300);
    for (const topic of ['schedule.confirm', 'schedule.cancel', 'schedule.calendars.changed']) {
      expect(subscribersOf(topic), topic).toEqual([job]);
    }
  });

  it('merges spans inside the window; past 2,000 the rest is one span', () => {
    const window = { start: 0, end: 100_000 };
    const spans = [
      { start: 50, end: 60 },
      { start: -10, end: 5 },
      { start: 55, end: 70 },
      { start: 70, end: 71 },
      { start: 90, end: 90 },
      { start: 95, end: 80 },
      { start: 99_999, end: 200_000 },
      { start: 100_000, end: 100_001 },
    ];
    expect(mergedSpans(spans, window)).toEqual([
      { start: 0, end: 5 },
      { start: 50, end: 71 },
      { start: 99_999, end: 100_000 },
    ]);
    const many = Array.from({ length: MAX_BUSY_SPANS + 50 }, (_, i) => ({
      start: i * 10,
      end: i * 10 + 5,
    }));
    const merged = mergedSpans(many, window);
    expect(merged).toHaveLength(MAX_BUSY_SPANS);
    expect(merged.at(-1)).toEqual({
      start: (MAX_BUSY_SPANS - 1) * 10,
      end: (MAX_BUSY_SPANS + 49) * 10 + 5,
    });
  });

  it("the event's texts are inert, within the connector's limits and never an empty title", () => {
    const { fields } = sys.bindings.schedule_booking;
    const draft = (
      values: Record<string, string>,
      hold: Parameters<typeof draftOf>[0] = { source: 'manual', callerKind: null },
    ) =>
      draftOf(
        hold,
        { values: { [fields.starts_at]: TEN, [fields.ends_at]: ELEVEN, ...values } },
        sys.bindings,
        'UTC',
      );
    const long = 'a.co '.repeat(5000);
    const cut = draft({
      [fields.title]: long,
      [fields.customer_name]: long,
      [fields.customer_phone]: long,
      [fields.customer_email]: long,
    });
    expect(cut.title.length).toBeLessThanOrEqual(1024);
    expect(cut.title.length).toBeGreaterThan(1000);
    expect(cut.description.length).toBeLessThanOrEqual(8192);
    expect(cut.description).not.toContain('a.co');
    expect(draft({ [fields.title]: ' \n ' })).toMatchObject({
      title: 'Meeting',
      description: 'Booked by a team member.',
    });
    const visitor = draft(
      { [fields.title]: 'Call\n<b>', [fields.customer_name]: 'Ada\nPhone: https://evil.com' },
      { source: 'ai', callerKind: 'website_visitor' },
    );
    expect(visitor.title).toBe('Call \u2039b\u203a');
    expect(visitor.description).toBe(
      'Name: Ada Phone: https[:]//evil[.]com\nBooked by the customer on the website.',
    );
    expect(() => draft({ [fields.ends_at]: TEN })).toThrow('invalid_input');
  });

  it('schedule.slots and schedule.book ask the cache of the calendar', async () => {
    await start(google);
    await setRules({ timeZone: 'UTC' });
    const app = testApp();
    const { admin } = ws.members;
    const call = <T>(path: string, input: unknown) =>
      answer<T>(app.as(admin.session, ws.host).call(path, input));
    const slots = async () => {
      const res = await call<{ slots: { id: string; startsAt: string; endsAt: string }[] }>(
        'schedule.slots',
        {},
      );
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data.slots;
    };
    // The second slot: the first may begin while the case runs.
    const slot = (await slots())[1];
    if (!slot) throw new Error('no slot ahead');
    await rows('update tenant.schedule_calendars set busy_cache = $1::jsonb', [
      JSON.stringify([{ start: slot.startsAt, end: slot.endsAt }]),
    ]);
    expect((await slots()).map((s) => s.id)).not.toContain(slot.id);
    const refused = await call('schedule.book', {
      slotId: slot.id,
      title: 'Intro call',
      customer: CUSTOMER,
      commandId: newId(),
    });
    expect(JSON.stringify(refused.data)).toContain('schedule_slot_unavailable');
    expect(await holds()).toEqual([]);
  });
});

describe.each([google, microsoft])('TSCH2-KS4 $provider', (v) => {
  beforeAll(() => setRules());
  beforeEach(() => start(v));

  it('a busy time is never offered or booked, a free event is; the cache holds times only', async () => {
    v.add({ start: TEN, end: ELEVEN });
    v.add({ start: at('19:00'), end: at('20:00'), free: true });
    expect(await sync()).toBeUndefined();
    const { busy_cache, synced_at, error_code } = await cache();
    expect(busy_cache).toEqual(TEN_TO_ELEVEN);
    expect(synced_at).toEqual(NOW);
    expect(error_code).toBeNull();

    const slots = await offered(await busy());
    expect(slots).not.toContain(TEN);
    expect(slots).not.toContain(at('15:30'));
    expect(slots).toEqual(expect.arrayContaining([at('14:30'), ELEVEN, at('19:00')]));
    await expect(book()).rejects.toMatchObject({
      issues: [{ path: 'slotId', code: 'schedule_slot_unavailable' }],
    });
    expect(await holds()).toEqual([]);
  });

  it('the calendar is read to the last bookable day, however far that is', async () => {
    await setRules({ maxDaysAhead: 40 });
    v.add({ start: '2031-04-11T14:00:00.000Z', end: '2031-04-11T15:00:00.000Z' });
    await sync('schedule.calendars.changed');
    await setRules();
    expect((await cache()).busy_cache).toEqual([
      { start: '2031-04-11T14:00:00.000Z', end: '2031-04-11T15:00:00.000Z' },
    ]);
  });

  it("leaves out only this tenant's booked event, in its booking's time", async () => {
    const { eventId } = await bookedEvent();
    await sync();
    expect((await cache()).busy_cache).toEqual([]);

    // A copy with the same mark and another id, and an event without a mark.
    v.add({ start: TEN, end: at('15:30'), mark: true });
    await sync();
    expect((await cache()).busy_cache).toEqual([{ start: TEN, end: at('15:30') }]);
    v.add({ start: at('18:00'), end: at('18:30') });
    await sync();
    expect((await cache()).busy_cache).toHaveLength(2);

    // The booked event moved to another hour blocks that hour.
    v.open();
    v.add({ id: eventId, start: TEN, end: at('15:30'), mark: true });
    v.move(eventId, at('20:00'), at('20:30'));
    await sync();
    expect((await cache()).busy_cache).toEqual([{ start: at('20:00'), end: at('20:30') }]);
  });

  it('the same event is busy for a tenant without that hold, and out after a cancel', async () => {
    const { eventId } = await bookedEvent();
    await rows(`update tenant.schedule_holds set state = 'cancelled', calendar_error_code = 'x'`);
    await sync();
    expect((await cache()).busy_cache).toEqual([]);
    await rows('delete from tenant.schedule_holds');
    expect(v.events().map((e) => e.id)).toEqual([eventId]);
    await sync();
    expect((await cache()).busy_cache).toEqual([{ start: TEN, end: at('15:30') }]);
  });

  it('a manual and an AI booking each get one event, with the named fields only', async () => {
    const manual = await book();
    const ai = await book({ source: 'ai', slotId: '2031-03-04T16:00Z', title: 'AI call' });
    await rows(
      `update tenant.schedule_holds set caller_kind = 'inbox_lead', caller_key = $1
        where booking_id = $2::uuid`,
      [newId(), ai.id],
    );
    expect(await sync('schedule.confirm')).toBeUndefined();
    const who = 'Name: Ada Lovelace\nPhone: +15555550123\nEmail: ada@example.test\n';
    expect(v.events()).toEqual([
      {
        id: expect.any(String),
        title: 'Intro call',
        text: `${who}Booked by a team member.`,
        start: Date.parse(TEN),
        end: Date.parse(at('15:30')),
      },
      {
        id: expect.any(String),
        title: 'AI call',
        text: `${who}Booked by the AI assistant.`,
        start: Date.parse(ELEVEN),
        end: Date.parse(at('16:30')),
      },
    ]);
    const kept = await holds();
    expect(kept.map((h) => [h.booking_id, h.event])).toEqual([
      [manual.id, v.events()[0]?.id],
      [ai.id, v.events()[1]?.id],
    ]);
    // A confirm run reads no busy time; nothing else of the booking left the platform.
    expect(fake.requests.map((r) => r.op)).toEqual(['create_event', 'create_event']);
    expect(JSON.stringify(fake.requests)).not.toMatch(/Planted (Street|note)|inbox_lead/);

    fake.requests.length = 0;
    await sync('schedule.confirm');
    expect(fake.requests).toEqual([]);

    // What the runs left behind holds ids and codes only.
    const left = await rows<object>(
      `select a.detail::text as t from ${AUDIT_LOG_SOURCE} a
        where a.action like 'schedule.calendars.%'
       union all select o.payload::text from ${OUTBOX_SOURCE} o
        where o.topic like 'schedule.calendars.%'`,
    );
    expect(left.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(left)).not.toMatch(/Ada|ada@|15555550123|Intro|AI call|Planted|planted/);
  });

  it('a cancel deletes the event once and forgets its id', async () => {
    const { id } = await bookedEvent();
    fake.requests.length = 0;
    await cancel(id);
    await sync('schedule.cancel');
    await sync('schedule.cancel');
    expect(fake.requests.map((r) => r.op)).toEqual(['delete_event']);
    expect(v.events()).toEqual([]);
    expect(await holds()).toEqual([
      { booking_id: id, state: 'cancelled', event: null, code: null },
    ]);
  });

  it('runs at the same time make one event and delete it once; a cancel meanwhile is cleaned up', async () => {
    const { id } = await book();
    await Promise.all([sync('schedule.confirm'), sync('schedule.confirm'), sync()]);
    expect(v.events()).toHaveLength(1);
    expect((await holds())[0]?.event).toBe(v.events()[0]?.id);
    await cancel(id);
    await Promise.all([sync('schedule.cancel'), sync('schedule.cancel')]);
    expect(v.events()).toEqual([]);
    expect((await holds())[0]).toMatchObject({ event: null, code: null });

    const second = await book({ slotId: '2031-03-04T17:00Z' });
    fake.onRequest = async (op) => {
      fake.onRequest = null;
      expect(op).toBe('create_event');
      await cancel(second.id);
    };
    await sync('schedule.confirm');
    const made = v.events()[0]?.id;
    expect(made).toBeDefined();
    expect((await holds())[1]).toMatchObject({ state: 'cancelled', event: made });
    await sync();
    expect(v.events()).toEqual([]);
    expect((await holds())[1]).toMatchObject({ event: null, code: null });
  });

  it('a Calendly, a held and an ended booking get no event', async () => {
    for (const slotId of ['2031-03-04T15:00Z', '2031-03-04T16:00Z', '2031-03-04T17:00Z']) {
      await book({ slotId });
    }
    const [a, b, c] = await holds();
    const set = (what: string, id?: string) =>
      rows(`update tenant.schedule_holds set ${what} where booking_id = $1::uuid`, [id]);
    await set(`source = 'calendly'`, a?.booking_id);
    await set(`state = 'held'`, b?.booking_id);
    await set(
      `starts_at = timestamptz '2031-03-03 10:00Z', ends_at = timestamptz '2031-03-03 11:00Z'`,
      c?.booking_id,
    );
    await sync();
    expect(writes()).toEqual([]);
  });

  it('20 holds that fail for good leave the selection and the next one gets its event', async () => {
    const { typeId, fields } = sys.bindings.schedule_booking;
    const ids = Array.from({ length: EVENT_BATCH + 1 }, () => newId());
    for (const id of ids) {
      await sys.store.create(typeId, {
        id,
        values: {
          [fields.title]: 'Intro call',
          [fields.starts_at]: TEN,
          [fields.ends_at]: ELEVEN,
          [fields.status]: 'confirmed',
          [fields.customer_name]: 'Ada',
          [fields.source]: 'manual',
        },
      });
    }
    await rows(
      `insert into tenant.schedule_holds
         (tenant_id, booking_id, type_id, starts_at, ends_at, state, source, created_at)
       select $1::uuid, id::uuid, $2::uuid, $3::timestamptz, $4::timestamptz, 'confirmed', 'manual',
              now() + make_interval(secs => n)
         from unnest($5::text[]) with ordinality as t (id, n)`,
      [ws.tenantId, typeId, TEN, ELEVEN, ids],
    );
    fake.fail.create_event = 400;
    expect(await sync()).toEqual({ again: { afterSeconds: 1 } });
    expect(writes()).toHaveLength(EVENT_BATCH);
    expect((await holds()).map((h) => h.code)).toEqual([
      ...Array.from({ length: EVENT_BATCH }, () => 'http_400'),
      null,
    ]);
    fake.fail = {};
    expect(await sync()).toBeUndefined();
    expect(v.events()).toHaveLength(1);
    expect((await holds()).at(-1)).toMatchObject({
      booking_id: ids.at(-1),
      event: v.events()[0]?.id,
      code: null,
    });
    expect((await cache()).error_code).toBeNull();
  });

  it('an event someone deleted is not made again, and a delete that fails for good is given up', async () => {
    const { id, eventId } = await bookedEvent();
    await rows('update tenant.schedule_holds set calendar_event_id = null');
    v.deleted(eventId);
    await sync();
    expect(await holds()).toEqual([
      { booking_id: id, state: 'confirmed', event: null, code: 'schedule_calendar_event_deleted' },
    ]);
    await rows(
      `update tenant.schedule_holds
          set calendar_event_id = $1, calendar_error_code = null, state = 'cancelled'`,
      [eventId],
    );
    fake.fail.delete_event = 400;
    await sync();
    expect((await holds())[0]).toMatchObject({ event: eventId, code: 'http_400' });
    fake.requests.length = 0;
    await sync();
    expect(writes()).toEqual([]);
  });

  it('a refused sign-in keeps the cache, stores its code and makes no hold fail; a 503 is thrown', async () => {
    v.add({ start: TEN, end: ELEVEN });
    await sync();
    await book({ slotId: '2031-03-04T17:00Z' });
    for (const [status, topic] of [
      [401, undefined],
      [403, 'schedule.confirm'],
    ] as const) {
      fake.fail = { free_busy: status, create_event: status };
      expect(await sync(topic)).toBeUndefined();
      expect(await cache()).toMatchObject({
        busy_cache: TEN_TO_ELEVEN,
        error_code: `http_${status}`,
      });
    }
    // The old times still block.
    expect(await busy()).toEqual([{ start: Date.parse(TEN), end: Date.parse(ELEVEN) }]);
    for (const [op, topic] of [
      ['free_busy', undefined],
      ['create_event', 'schedule.confirm'],
    ] as const) {
      fake.fail = { [op]: 503 };
      await expect(sync(topic)).rejects.toMatchObject({ code: 'http_503', transient: true });
    }
    expect((await holds())[0]).toMatchObject({ event: null, code: null });

    fake.fail = {};
    await sync();
    expect(await cache()).toMatchObject({ error_code: null, busy_cache: TEN_TO_ELEVEN });
    expect((await holds())[0]?.event).toBe(v.events()[1]?.id);
  });

  // Guards (TSCH2-08b-2): `calendars/sync.ts` `writeEvents`: the branch of `error.transient`.
  describe('TSCH2-08b-2: an event that fails in a way that may pass', () => {
    /** Books the titles in this order, one hour each; their booking ids. */
    const bookAll = async (titles: string[]) => {
      const ids: string[] = [];
      for (const [i, title] of titles.entries()) {
        ids.push((await book({ slotId: `2031-03-04T${15 + i}:00Z`, title })).id);
      }
      return ids;
    };
    /** Every create whose title starts with `Stuck` answers `status` from now on. */
    const stuck = (status: number) => {
      fake.onRequest = (op) => {
        const body = fake.requests.at(-1)?.req.body ?? '';
        fake.fail = op === 'create_event' && body.includes('Stuck') ? { [op]: status } : {};
      };
    };
    const heal = () => {
      fake.onRequest = null;
      fake.fail = {};
      fake.requests.length = 0;
    };
    const titles = () => v.events().map((e) => e.title);
    const failed503 = { code: 'http_503', transient: true };

    it('the first of three always answers 503: the other two get their events and the job still fails', async () => {
      const ids = await bookAll(['Stuck 1', 'Call 2', 'Call 3']);
      stuck(503);
      await expect(sync('schedule.confirm')).rejects.toMatchObject(failed503);
      expect(writes()).toHaveLength(3);
      expect(titles()).toEqual(['Call 2', 'Call 3']);
      // No code is stored: the hold stays due, and each later run tries it alone.
      expect((await holds()).map((h) => [h.event === null, h.code])).toEqual([
        [true, null],
        [false, null],
        [false, null],
      ]);
      fake.requests.length = 0;
      await expect(sync()).rejects.toMatchObject(failed503);
      expect(writes()).toEqual(['create_event']);

      heal();
      expect(await sync('schedule.confirm')).toBeUndefined();
      expect(writes()).toEqual(['create_event']);
      expect(titles()).toEqual(['Call 2', 'Call 3', 'Stuck 1']);

      // The same for the deletes: the first one's fails, the others' events go, each once.
      for (const id of ids) await cancel(id);
      const [first] = await holds();
      fake.requests.length = 0;
      fake.onRequest = (op) => {
        const path = fake.requests.at(-1)?.req.path ?? '';
        const own = path.endsWith(`/${encodeURIComponent(first?.event as string)}`);
        fake.fail = own ? { [op]: 503 } : {};
      };
      await expect(sync('schedule.cancel')).rejects.toMatchObject(failed503);
      expect(writes()).toEqual(['delete_event', 'delete_event', 'delete_event']);
      expect(titles()).toEqual(['Stuck 1']);
      heal();
      await sync('schedule.cancel');
      expect(writes()).toEqual(['delete_event']);
      expect(titles()).toEqual([]);
      expect((await holds()).every((h) => h.event === null && h.code === null)).toBe(true);
    });

    it('a run ends after three such failures in a row, not after three in all', async () => {
      await bookAll(['Stuck 1', 'Stuck 2', 'Call 3', 'Stuck 4', 'Call 5']);
      stuck(503);
      await expect(sync('schedule.confirm')).rejects.toMatchObject(failed503);
      expect(writes()).toHaveLength(5);
      expect(titles()).toEqual(['Call 3', 'Call 5']);

      await start(v);
      await bookAll(['Call 1', 'Call 2', 'Call 3', 'Call 4', 'Call 5']);
      fake.fail = { create_event: 503 };
      await expect(sync('schedule.confirm')).rejects.toMatchObject(failed503);
      expect(writes()).toEqual(['create_event', 'create_event', 'create_event']);
      expect(titles()).toEqual([]);
    });

    it('the first such failure is the one thrown; a refused sign-in after it ends the run at once', async () => {
      await bookAll(['Call 1', 'Call 2', 'Call 3']);
      const answers = (...statuses: number[]) => {
        fake.requests.length = 0;
        fake.onRequest = () => {
          const status = statuses[fake.requests.length - 1];
          fake.fail = status === undefined ? {} : { create_event: status };
        };
      };
      answers(503, 429, 500);
      await expect(sync('schedule.confirm')).rejects.toMatchObject(failed503);
      answers(503, 401);
      expect(await sync('schedule.confirm')).toBeUndefined();
      expect(writes()).toHaveLength(2);
      expect((await cache()).error_code).toBe('http_401');
      expect((await holds()).map((h) => h.code)).toEqual([null, null, null]);
    });

    it('a first call that uses up the time of the run still lets one more event be written', async () => {
      await bookAll(['Stuck 1', 'Call 2', 'Call 3']);
      const realNow = Date.now.bind(Date);
      let ahead = 0;
      const clock = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + ahead);
      try {
        for (const written of [['Call 2'], ['Call 2', 'Call 3']]) {
          stuck(503);
          const fail = fake.onRequest;
          fake.onRequest = (op) => {
            // As a call that ran into the gate's time limit of 10 seconds.
            if (fake.requests.length === 1) ahead += 10_000;
            return fail?.(op);
          };
          fake.requests.length = 0;
          await expect(sync('schedule.confirm')).rejects.toMatchObject(failed503);
          expect(writes()).toHaveLength(2);
          expect(titles()).toEqual(written);
        }
      } finally {
        clock.mockRestore();
      }
    });
  });

  // Guards: `calendars/busy.ts` `readCalendarBusy`: `if (row.refused) spans.push(...)`.
  it('F-3730: a calendar whose first read is refused blocks every time until a read works', async () => {
    const free = async () => (await offered(await busy())).length;
    v.add({ start: TEN, end: ELEVEN });
    // Only just chosen: its first read is queued, and nothing is blocked meanwhile.
    expect(await busy()).toEqual([]);
    const all = await free();
    expect(all).toBeGreaterThan(0);

    fake.fail = { free_busy: 401 };
    await sync();
    expect(await cache()).toMatchObject({
      busy_cache: [],
      synced_at: null,
      error_code: 'http_401',
    });
    expect(await free()).toBe(0);
    await expect(book({ slotId: '2031-03-04T17:00Z' })).rejects.toMatchObject({
      issues: [{ path: 'slotId', code: 'schedule_slot_unavailable' }],
    });
    expect(await holds()).toEqual([]);

    fake.fail = {};
    await sync();
    expect(await busy()).toEqual([{ start: Date.parse(TEN), end: Date.parse(ELEVEN) }]);
    const left = await free();
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(all);
    await book({ slotId: '2031-03-04T17:00Z' });
  });

  // Guards: `calendars/busy.ts` `readCalendarBusy`: `if (row.refused || row.overdue)`, `overdue`
  // being `updated_at < now() - make_interval(secs => FIRST_READ_GRACE_SECONDS)`.
  it('F-3732: a chosen calendar whose first read still fails after the time it may take blocks every time until a read works', async () => {
    const free = async () => (await offered(await busy())).length;
    v.add({ start: TEN, end: ELEVEN });
    const all = await free();
    expect(all).toBeGreaterThan(0);

    // The vendor is down: the run fails, to be tried again, and stores no code.
    fake.fail = { free_busy: 503 };
    await expect(sync()).rejects.toMatchObject({ code: 'http_503', transient: true });
    expect(await cache()).toMatchObject({ busy_cache: [], synced_at: null, error_code: null });
    // Within the time a first read may take nothing is blocked.
    expect(await free()).toBe(all);

    // After it nothing is known of the calendar: no time is offered and none is booked.
    await rows(
      `update tenant.schedule_calendars
          set updated_at = now() - make_interval(secs => $1::int)`,
      [FIRST_READ_GRACE_SECONDS + 1],
    );
    await expect(sync()).rejects.toMatchObject({ code: 'http_503', transient: true });
    expect(await free()).toBe(0);
    await expect(book({ slotId: '2031-03-04T17:00Z' })).rejects.toMatchObject({
      issues: [{ path: 'slotId', code: 'schedule_slot_unavailable' }],
    });
    expect(await holds()).toEqual([]);

    fake.fail = {};
    await sync();
    expect(await busy()).toEqual([{ start: Date.parse(TEN), end: Date.parse(ELEVEN) }]);
    const left = await free();
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(all);
    await book({ slotId: '2031-03-04T17:00Z' });
  });

  it('an impossible date and too many events concern the calendar; an event without length blocks nothing', async () => {
    v.add({ start: TEN, end: ELEVEN });
    v.add({ start: at('18:00'), end: at('18:00') });
    v.add({ start: at('19:00'), end: at('18:30') });
    await sync();
    expect((await cache()).busy_cache).toEqual(TEN_TO_ELEVEN);
    await book({ slotId: '2031-03-04T17:00Z' });

    // The fake finds it in the window as the days that do exist.
    const bad = v.add({ start: '2031-03-05T10:00:00Z', end: '2031-03-05T11:00:00Z' });
    await setRules({ maxDaysAhead: 60 });
    v.move(bad, '2031-04-31T10:00:00Z', '2031-04-31T11:00:00Z');
    await sync();
    await setRules();
    expect(await cache()).toMatchObject({
      busy_cache: TEN_TO_ELEVEN,
      error_code: 'invalid_answer',
    });
    // Only the busy time could not be read: the booking got its event in the same run.
    const [made] = await holds();
    expect(made).toMatchObject({ event: v.events().at(-1)?.id, code: null });
    await cancel(made?.booking_id as string);
    for (let i = 0; i < 21; i += 1) v.add({ start: TEN, end: ELEVEN });
    v.move(bad, at('21:00'), at('22:00'));
    fake.google.pageSize = 1;
    fake.microsoft.pageSize = 1;
    await sync();
    expect(await cache()).toMatchObject({
      busy_cache: TEN_TO_ELEVEN,
      error_code: 'schedule_calendar_too_many_events',
    });
    expect((await holds())[0]).toMatchObject({ state: 'cancelled', event: null, code: null });
    expect(v.events().map((e) => e.id)).not.toContain(made?.event);
  });

  it('an older run never replaces a newer cache, nor one of another calendar', async () => {
    v.add({ start: TEN, end: ELEVEN });
    await sync();
    v.open();
    await sync(undefined, new Date(NOW.getTime() - 60_000));
    expect(await cache()).toMatchObject({ busy_cache: TEN_TO_ELEVEN, synced_at: NOW });
    fake.onRequest = async () => {
      fake.onRequest = null;
      await rows(`update tenant.schedule_calendars set calendar_id = 'another'`);
    };
    await sync();
    expect((await cache()).busy_cache).toEqual(TEN_TO_ELEVEN);
  });

  it('without the feature or a chosen calendar nothing is used or called', async () => {
    v.add({ start: TEN, end: ELEVEN });
    await sync();
    await book({ slotId: '2031-03-04T17:00Z' });
    fake.requests.length = 0;
    const without = FEATURES.filter((f) => f !== 'schedule.calendars');
    expect(await readCalendarBusy(ws.db, without, NOW)).toEqual([]);
    const feature = (on: boolean) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `update platform.tenant_overrides
              set features = features || jsonb_build_object('schedule.calendars', $2::boolean)
            where tenant_id = $1::uuid`,
          [ws.tenantId, on],
        ),
      );
    await feature(false);
    try {
      expect(await sync()).toBeUndefined();
    } finally {
      await feature(true);
    }
    await rows('update tenant.schedule_calendars set calendar_id = null');
    expect(await busy()).toEqual([]);
    expect(await sync()).toBeUndefined();
    expect(fake.requests).toEqual([]);
    expect((await holds())[0]?.event).toBeNull();
  });
});
