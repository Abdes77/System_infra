// Booking for a caller (step TSCH2S05a2; autobuild/SPEC.md Q37.55, Q37.58; KPI TSCH2-KS5): an
// inbox lead, a website visitor and a signed-in user are offered times, book an offered one and
// cancel, each held to its own rules; then the attacks: another caller's slot, booking, command,
// kind, tenant and token, and many calls at once. The clock is an argument. Every answer and
// error of the file is kept and searched for tokens, hashes and lead ids at the end.
import { createHash } from 'node:crypto';
import { AUDIT_LOG_SOURCE, commitChange, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import type { RecordRow, RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setRecordRoomLimits } from '../../src/limits/record-room.ts';
import { bookSlot } from '../../src/schedule/book.ts';
import {
  type Booked,
  type BookingCaller,
  type BookOfferedInput,
  bookOffered,
  cancelBookings,
  newVisitorToken,
  type Offered,
  type OfferTimesInput,
  offerTimes,
} from '../../src/schedule/booking-callers.ts';
import { SCHEDULE_CALENDARS_SYNC_JOB, syncCalendars } from '../../src/schedule/calendars/sync.ts';
import { writeHold } from '../../src/schedule/holds.ts';
import { EXPIRED_BATCH, OFFER_LIFE_MS } from '../../src/schedule/offers.ts';
import { type ScheduleRecords, scheduleRecords } from '../../src/schedule/records.ts';
import { readScheduleSettings } from '../../src/schedule/settings.ts';
import { scheduleSlots } from '../../src/schedule/slots.ts';
import { formsOf, foundIn } from '../connectors/needles.ts';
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
  inChange,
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

// Monday 3 March 2031, 07:00 in New York (UTC-5).
const NOW = new Date('2031-03-03T12:00:00Z');
const HOUR = 3_600_000;
const FEATURES = ['schedule.core'];
const WITH_CALENDAR = [...FEATURES, ...CALENDAR_FEATURES];
const CALENDAR = 'owner@acme-calendar.test';
const CUSTOMER = { name: 'Ada Lovelace', email: 'ada@example.test', phone: '+15555550123' };
const RULES = testRules({ maxDaysAhead: 14 }, { open: '09:00', close: '17:00' });

const KINDS = ['inbox_lead', 'website_visitor', 'user'] as const;
type Kind = (typeof KINDS)[number];
type CallerOf<K extends Kind> = Extract<BookingCaller, { kind: K }>;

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
  a = await sideOf('schbca');
  b = await sideOf('schbcb');
  // A chosen calendar in tenant a: seen only by callers with the feature.
  await grantFeatures(a.t.tenantId, WITH_CALENDAR);
  await asMigrator(
    a.t.tenantId,
    `insert into tenant.schedule_calendars (tenant_id, connection_id, provider, calendar_id)
     values ($1::uuid, $2::uuid, 'google_calendar', $3)`,
    [a.t.tenantId, await addGoogleConnection(a.t.db, actor), CALENDAR],
  );
}, 60_000);
afterAll(async () => {
  await fake.close();
});

// ---------- callers, and every answer kept ----------

/** What must be nowhere: every token, its hash, and the ids of a lead's caller. */
const tokens: string[] = [];
const hashes: string[] = [];
const leadKeys: string[] = [];
const said: string[] = [];

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

function lead(side: Side, over: Partial<CallerOf<'inbox_lead'>> = {}): CallerOf<'inbox_lead'> {
  const caller: CallerOf<'inbox_lead'> = {
    kind: 'inbox_lead',
    db: side.t.db,
    features: FEATURES,
    leadId: newId(),
    conversationId: newId(),
    ...over,
  };
  leadKeys.push(caller.leadId, caller.conversationId);
  return caller;
}
function visitor(side: Side, visitorToken = newVisitorToken()): CallerOf<'website_visitor'> {
  tokens.push(visitorToken);
  hashes.push(hashOf(visitorToken));
  return { kind: 'website_visitor', db: side.t.db, features: FEATURES, visitorToken };
}
const user = (side: Side, options: Parameters<typeof memberOf>[1] = {}): CallerOf<'user'> => ({
  kind: 'user',
  db: side.t.db,
  features: FEATURES,
  ...memberOf(side.t, options),
});
const callerOf = (side: Side, kind: Kind): BookingCaller =>
  kind === 'inbox_lead' ? lead(side) : kind === 'website_visitor' ? visitor(side) : user(side);
const withFeatures = <T extends BookingCaller>(caller: T, features: string[]): T => ({
  ...caller,
  features,
});

/** Runs a call and keeps its answer, or its error with everything on it. */
async function kept<T>(call: Promise<T>): Promise<T> {
  try {
    const answer = await call;
    said.push(JSON.stringify(answer));
    return answer;
  } catch (error) {
    const e = error as Error;
    said.push(`${e.name} ${e.message} ${e.stack} ${JSON.stringify(e)}`);
    throw error;
  }
}
const offer = (caller: BookingCaller, input: Partial<OfferTimesInput> = {}, now = NOW) =>
  kept(offerTimes(caller, { count: 3, ...input }, now));
const book = (
  caller: BookingCaller,
  slotId: string,
  over: Partial<BookOfferedInput> = {},
  now = NOW,
) => kept(bookOffered(caller, { slotId, customer: CUSTOMER, title: 'Intro call', ...over }, now));
const cancel = (caller: BookingCaller, bookingId?: string, now = NOW) =>
  kept(cancelBookings(caller, bookingId === undefined ? {} : { bookingId }, now));

/** The ids of the times offered to the caller; fails on a refusal. */
async function offered(
  caller: BookingCaller,
  input: Partial<OfferTimesInput> = {},
  now = NOW,
): Promise<string[]> {
  const answer = await offer(caller, input, now);
  expect(answer.status).toBe('offered');
  return (answer as Offered).slots.map((slot) => slot.id);
}
const firstOffered = async (caller: BookingCaller): Promise<string> => {
  const [id] = await offered(caller, { count: 1 });
  if (id === undefined) throw new Error('nothing offered');
  return id;
};
/** Offers one time and books it. */
async function booked(caller: BookingCaller): Promise<Booked> {
  const answer = await book(caller, await firstOffered(caller));
  expect(answer).toMatchObject({ status: 'booked', repeated: false });
  return answer as Booked;
}

// ---------- the tenant as it is ----------

const recordsOf = async (side: Side): Promise<RecordRow[]> => {
  const { typeId } = side.sys.bindings.schedule_booking;
  return (await side.sys.store.list({ typeId, limit: 200 })).rows;
};
const recordOf = async (side: Side, id: string) => {
  const row = await side.sys.store.get(side.sys.bindings.schedule_booking.typeId, id);
  if (!row) throw new Error('no record');
  return row;
};
const statusOf = async (side: Side, id: string) =>
  (await recordOf(side, id)).values[side.sys.bindings.schedule_booking.fields.status];
const holdOf = async (side: Side, id: string) =>
  (await holdsOf(side.t.tenantId)).find((h) => h.booking_id === id);

/** Everything a call could write: holds, offers, records, audit rows and events. One read. */
async function stateOf(side: Side) {
  const [row] = await asMigrator<{
    holds: unknown[];
    offers: unknown[];
    log: { audit: number; events: number };
  }>(
    side.t.tenantId,
    `select (select coalesce(json_agg(h order by h.booking_id), '[]')
               from tenant.schedule_holds h where h.tenant_id = $1::uuid) as holds,
            (select coalesce(json_agg(o order by o.caller_kind, o.caller_key, o.slot_id), '[]')
               from tenant.schedule_offers o where o.tenant_id = $1::uuid) as offers,
            json_build_object(
              'audit', (select count(*) from ${AUDIT_LOG_SOURCE} x),
              'events', (select count(*) from ${OUTBOX_SOURCE} e)) as log`,
    [side.t.tenantId],
  );
  if (!row) throw new Error('no state');
  return { ...row, records: (await recordsOf(side)).map((r) => [r.id, r.version]) };
}

/** A member's own booking, as `schedule.book` makes it. */
async function memberBooks(side: Side, slotId: string): Promise<string> {
  const member = memberOf(side.t);
  const row = await bookSlot({
    db: side.t.db,
    store: member.store,
    actor: member.actor,
    bindings: side.sys.bindings,
    settings: await readScheduleSettings(side.t.db),
    now: NOW,
    calendarBusy: [],
    slotId,
    customer: CUSTOMER,
    title: 'Member meeting',
    commandId: newId(),
    source: 'manual',
  });
  return row.id;
}
/** The hold of a Calendly booking at `slotId`; with its record when `record` is true. */
async function calendlyBooks(side: Side, slotId: string, record = false): Promise<string> {
  const { typeId, fields } = side.sys.bindings.schedule_booking;
  const startsAt = new Date(slotId);
  const endsAt = new Date(startsAt.getTime() + HOUR / 2);
  const bookingId = newId();
  const { rules } = await readScheduleSettings(side.t.db);
  await inChange(side.t.db, (tx) =>
    writeHold(
      tx,
      { bookingId, typeId, startsAt, endsAt, state: 'confirmed', source: 'calendly' },
      { rules, refuseOverlap: false, dayLimit: false },
    ),
  );
  if (record) {
    await side.sys.store.create(typeId, {
      id: bookingId,
      values: {
        [fields.title]: 'Calendly meeting',
        [fields.starts_at]: startsAt.toISOString(),
        [fields.ends_at]: endsAt.toISOString(),
        [fields.status]: 'confirmed',
        [fields.customer_name]: 'Grace Hopper',
        [fields.source]: 'calendly',
      },
    });
  }
  return bookingId;
}
/** The Calendly hold without a record is gone, so its time is free for the next case. */
const forgetHold = (side: Side, bookingId: string) =>
  asMigrator(side.t.tenantId, 'delete from tenant.schedule_holds where booking_id = $1::uuid', [
    bookingId,
  ]);
/** A free time nobody was offered in this call. */
async function freeSlot(side: Side, not: readonly string[] = []): Promise<string> {
  const slots = await scheduleSlots({
    ...side.sys,
    settings: await readScheduleSettings(side.t.db),
    now: NOW,
    calendarBusy: [],
  });
  const slot = slots.findLast((s) => !not.includes(s.id));
  if (!slot) throw new Error('no free slot left');
  return slot.id;
}

const setBusy = (busy: { start: string; end: string }[]) =>
  asMigrator(a.t.tenantId, 'update tenant.schedule_calendars set busy_cache = $1::jsonb', [
    JSON.stringify(busy),
  ]);

const refusal = (code: string) => ({ status: 'refused', code });
const NOT_OFFERED = refusal('schedule_slot_not_offered');
const NOTHING = refusal('schedule_nothing_to_cancel');
const UNAVAILABLE = refusal('schedule_unavailable');
const FORBIDDEN = { name: 'ForbiddenError', code: 'FORBIDDEN' };

describe.each(KINDS)('TSCH2-KS5 %s', (kind) => {
  it('is offered times, books one, repeats, cancels and books again', async () => {
    const caller = callerOf(a, kind);
    const answer = (await offer(caller, { count: 4 })) as Offered;
    expect(answer).toMatchObject({
      status: 'offered',
      timeZone: 'America/New_York',
      matchedPreference: true,
    });
    expect(answer.slots).toHaveLength(4);
    // Spread over days, each with its label.
    expect(new Set(answer.slots.map((s) => s.startsAt.slice(0, 10))).size).toBe(4);
    const [slot, other] = answer.slots;
    if (!slot || !other) throw new Error('no slots');
    expect(slot.label).toMatch(/^[A-Z][a-z]+, March \d+ at \d+:\d\d (AM|PM)$/);

    const command = { commandId: newId(), notes: 'By phone', location: 'Office 2' };
    const first = (await book(caller, slot.id, command)) as Booked;
    expect(first).toEqual({
      status: 'booked',
      repeated: false,
      booking: {
        bookingId: expect.any(String),
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        label: slot.label,
      },
    });
    const { bookingId } = first.booking;
    const { fields } = a.sys.bindings.schedule_booking;
    const source = kind === 'inbox_lead' ? 'ai' : 'manual';
    expect((await recordOf(a, bookingId)).values).toMatchObject({
      [fields.title]: 'Intro call',
      [fields.customer_name]: CUSTOMER.name,
      [fields.customer_email]: CUSTOMER.email,
      [fields.customer_phone]: CUSTOMER.phone,
      [fields.notes]: 'By phone',
      [fields.location]: 'Office 2',
      [fields.source]: source,
    });
    expect(await holdOf(a, bookingId)).toMatchObject({
      state: 'confirmed',
      source,
      created_by: caller.kind === 'user' ? caller.actor.userId : null,
      caller_kind: caller.kind === 'user' ? null : kind,
      caller_key:
        caller.kind === 'inbox_lead'
          ? caller.leadId
          : caller.kind === 'website_visitor'
            ? hashOf(caller.visitorToken)
            : null,
    });

    // The same call again: the same booking, nothing written.
    const before = await stateOf(a);
    expect(await book(caller, slot.id, command)).toEqual({ ...first, repeated: true });
    if (kind !== 'user') {
      expect(await book(caller, slot.id)).toEqual({ ...first, repeated: true });
      const booking = first.booking;
      expect(await book(caller, other.id)).toEqual({
        ...refusal('schedule_caller_booked'),
        booking,
      });
      expect(await offer(caller)).toEqual({ ...refusal('schedule_caller_booked'), booking });
    }
    expect(await stateOf(a)).toEqual(before);

    expect(await cancel(caller, bookingId)).toEqual({
      status: 'cancelled',
      bookings: [first.booking],
    });
    expect(await statusOf(a, bookingId)).toBe('cancelled');
    expect(await holdOf(a, bookingId)).toMatchObject({ state: 'cancelled' });
    if (caller.kind === 'user') {
      // The command of a booking cancelled since is not answered as if it were live, also when
      // the user's store hides the status.
      const { get } = caller.store;
      const store: RecordStore = {
        ...caller.store,
        get: async (typeId, id) => {
          const row = await get(typeId, id);
          if (!row) return row;
          const { [fields.status]: _hidden, ...values } = row.values;
          return { ...row, values };
        },
      };
      for (const c of [caller, { ...caller, store }]) {
        expect(await book(c, slot.id, command)).toEqual(refusal('schedule_slot_unavailable'));
      }
      const second = (await book(caller, other.id)) as Booked;
      const third = (await book(caller, slot.id)) as Booked;
      expect([second.status, third.status]).toEqual(['booked', 'booked']);
    } else {
      expect(await cancel(caller, bookingId)).toEqual(NOTHING);
      const again = (await book(caller, slot.id, command)) as Booked;
      expect(again).toMatchObject({ status: 'booked', repeated: false });
      expect(again.booking.bookingId).not.toBe(bookingId);
      // Without an id: everything the caller has.
      expect(await cancel(caller)).toEqual({ status: 'cancelled', bookings: [again.booking] });
    }
  });

  it('a slot never offered, or no slot id at all, is refused and writes nothing', async () => {
    const caller = callerOf(a, kind);
    const mine = await offered(caller);
    const before = await stateOf(a);
    for (const slotId of [await freeSlot(a, mine), '2031-03-05T03:00Z', 'x', '', `${mine[0]}\0`]) {
      expect(await book(caller, slotId)).toEqual(NOT_OFFERED);
    }
    expect(await stateOf(a)).toEqual(before);
  });

  it('an offer is bookable to the end of its life and not after', async () => {
    const caller = callerOf(a, kind);
    const [slotId = ''] = await offered(caller, { count: 1, from: new Date('2031-03-13T05:00Z') });
    const end = NOW.getTime() + OFFER_LIFE_MS[kind];
    expect(OFFER_LIFE_MS[kind]).toBe((kind === 'inbox_lead' ? 168 : 24) * HOUR);
    const before = await stateOf(a);
    expect(await book(caller, slotId, {}, new Date(end))).toEqual(NOT_OFFERED);
    expect(await stateOf(a)).toEqual(before);
    expect(await book(caller, slotId, {}, new Date(end - 1))).toMatchObject({ status: 'booked' });
  });

  it('an offered slot taken meanwhile is refused, and other times are offered', async () => {
    const caller = callerOf(a, kind);
    const [one = '', two = '', three = ''] = await offered(caller, { count: 3 });
    await memberBooks(a, one);
    expect(await book(caller, one)).toEqual(refusal('schedule_slot_unavailable'));
    // A hold whose record is not there yet: the lock finds it.
    const hold = await calendlyBooks(a, two);
    expect(await book(caller, two)).toEqual(refusal('schedule_slot_taken'));
    await forgetHold(a, hold);
    expect(await offered(caller, { count: 50 })).not.toContain(one);
    expect(await book(caller, three)).toMatchObject({ status: 'booked' });
  });

  it('a time busy in the calendar is never offered, nor booked once it became busy', async () => {
    const caller = withFeatures(callerOf(a, kind), WITH_CALENDAR);
    const day = { count: 50, from: new Date('2031-03-05T05:00:00Z'), days: 1 };
    const free = await offered(caller, day);
    const noon = Date.parse('2031-03-05T17:00:00Z');
    const early = free.filter((id) => Date.parse(id) < noon);
    expect(early.length).toBeGreaterThan(0);
    await setBusy([{ start: '2031-03-05T10:00:00.000Z', end: '2031-03-05T17:00:00.000Z' }]);
    try {
      expect(await offered(caller, day)).toEqual(free.filter((id) => Date.parse(id) >= noon));
      expect(await book(caller, early[0] ?? '')).toEqual(refusal('schedule_slot_unavailable'));
    } finally {
      await setBusy([]);
    }
  });

  it('without the feature or a binding every call is schedule_unavailable and writes nothing', async () => {
    const caller = callerOf(b, kind);
    const mine = await booked(caller);
    const off = withFeatures(caller, ['schedule.calendars']);
    const all = async (c: BookingCaller) => [
      await offer(c),
      await book(c, '2031-03-05T15:00Z'),
      await cancel(c, mine.booking.bookingId),
    ];
    const before = await stateOf(b);
    expect(await all(off)).toEqual([UNAVAILABLE, UNAVAILABLE, UNAVAILABLE]);
    const [stored] = await asMigrator<{ bindings: unknown }>(
      b.t.tenantId,
      'select bindings from tenant.schedule_settings',
    );
    const bind = (bindings: unknown) =>
      asMigrator(b.t.tenantId, 'update tenant.schedule_settings set bindings = $1::jsonb', [
        JSON.stringify(bindings),
      ]);
    await bind({});
    try {
      expect(await all(caller)).toEqual([UNAVAILABLE, UNAVAILABLE, UNAVAILABLE]);
    } finally {
      await bind(stored?.bindings);
    }
    expect(await stateOf(b)).toEqual(before);
    await cancel(caller, mine.booking.bookingId);
  });

  it('a company without room for a booking is schedule_unavailable, without a number or a hold', async () => {
    const caller = callerOf(a, kind);
    const [slotId = ''] = await offered(caller, {
      count: 1,
      from: new Date('2031-03-13T05:00:00Z'),
    });
    const live = async () =>
      (await holdsOf(a.t.tenantId)).filter((hold) => hold.state !== 'cancelled');
    const before = await live();
    setRecordRoomLimits({
      get: async () => ({ limits: { 'records.count': 0, 'limits.enforce_quotas': 1 } }) as never,
    });
    try {
      expect(await book(caller, slotId)).toEqual(UNAVAILABLE);
    } finally {
      setRecordRoomLimits(null);
    }
    expect(await live()).toEqual(before);
    // Its time was given back: with room the same time is booked.
    const done = await book(caller, slotId);
    if (done.status !== 'booked') throw new Error(done.code);
    await cancel(caller, done.booking.bookingId);
  });

  it('the same times again write nothing until half their life is over', async () => {
    const caller = callerOf(a, kind);
    const input = { count: 3, from: new Date('2031-03-12T05:00:00Z') };
    const first = await offered(caller, input);
    const before = await stateOf(a);
    expect(await offered(caller, input)).toEqual(first);
    const half = NOW.getTime() + OFFER_LIFE_MS[kind] / 2;
    expect(await offered(caller, input, new Date(half - 1))).toEqual(first);
    expect(await stateOf(a)).toEqual(before);

    expect(await offered(caller, input, new Date(half))).toEqual(first);
    const after = await stateOf(a);
    expect(after.offers.length).toBeLessThanOrEqual(before.offers.length);
    expect(after.log).toEqual({
      audit: before.log.audit + 1,
      events: before.log.events + 1,
    });
    // One audit row and one event per write: the kind and the count, nothing else.
    const rows = await asMigrator<{ detail: unknown }>(
      a.t.tenantId,
      `select x.detail from ${AUDIT_LOG_SOURCE} x where x.action = 'schedule.offer'
       union all select o.payload from ${OUTBOX_SOURCE} o where o.topic = 'schedule.offer'`,
    );
    for (const { detail } of rows) {
      expect(Object.keys(detail as object).sort()).toEqual(['count', 'kind']);
    }
    expect(rows.map((r) => r.detail)).toContainEqual({ kind, count: 3 });
  });
});

describe('TSCH2-KS5 offers and inputs', () => {
  it('reads the preference in the business time zone and says when nothing matched', async () => {
    const caller = visitor(a);
    const tuesday = (await offer(caller, { count: 5, preference: 'Tuesday after 3' })) as Offered;
    expect(tuesday.matchedPreference).toBe(true);
    for (const slot of tuesday.slots) expect(slot.label).toMatch(/^Tuesday, .* at [34]:\d\d PM$/);
    const sunday = (await offer(caller, { count: 2, preference: 'on Sunday' })) as Offered;
    expect(sunday).toMatchObject({ status: 'offered', matchedPreference: false });
    expect(sunday.slots).toHaveLength(2);
  });

  it('no free time is schedule_no_times and keeps nothing', async () => {
    const caller = visitor(a);
    const before = await stateOf(a);
    const from = new Date('2031-03-08T05:00:00Z');
    expect(await offer(caller, { from, days: 1 })).toEqual(refusal('schedule_no_times'));
    expect(await stateOf(a)).toEqual(before);
  });

  it('a full day is schedule_day_full, also under the lock', async () => {
    await setRules(b.t, { ...RULES, maxPerDay: 1 });
    try {
      const day = { count: 2, from: new Date('2031-03-11T04:00:00Z'), days: 1 };
      const caller = lead(b);
      const [one = '', two = ''] = await offered(caller, day);
      const hold = await calendlyBooks(b, one);
      expect(await book(caller, two)).toEqual(refusal('schedule_day_full'));
      await forgetHold(b, hold);
    } finally {
      await setRules(b.t, RULES);
    }
  });

  it('a stored limit the server does not take is no open door for the AI: schedule_day_full', async () => {
    // Below the lowest limit: one meeting a day.
    await storeDayLimit(b.t.db, 0);
    try {
      const day = { count: 2, from: new Date('2031-03-11T04:00:00Z'), days: 1 };
      const caller = lead(b);
      const [one = '', two = ''] = await offered(caller, day);
      const hold = await calendlyBooks(b, one);
      expect(await book(caller, two)).toEqual(refusal('schedule_day_full'));
      await forgetHold(b, hold);
    } finally {
      await storeDayLimit(b.t.db, null);
    }
  });

  it('inputs over their bounds are a ValidationError and write nothing', async () => {
    const caller = visitor(a);
    const slotId = await firstOffered(caller);
    const before = await stateOf(a);
    const issue = (path: string, code: string) => ({
      code: 'VALIDATION',
      issues: [{ path, code }],
    });
    for (const count of [0, 51]) {
      await expect(offer(caller, { count })).rejects.toMatchObject({ code: 'VALIDATION' });
    }
    await expect(offer(caller, { preference: 'x'.repeat(201) })).rejects.toMatchObject(
      issue('preference', 'too_big'),
    );
    const bad: [Partial<BookOfferedInput>, string, string][] = [
      [{ customer: { name: '' } }, 'customer.name', 'too_small'],
      [{ customer: { name: 'x'.repeat(201) } }, 'customer.name', 'too_big'],
      [{ customer: { name: 'A', email: 'x'.repeat(321) } }, 'customer.email', 'too_big'],
      [{ customer: { name: 'A', phone: '1'.repeat(41) } }, 'customer.phone', 'too_big'],
      [{ title: '' }, 'title', 'too_small'],
      [{ title: 'x'.repeat(201) }, 'title', 'too_big'],
      [{ location: 'x'.repeat(301) }, 'location', 'too_big'],
      [{ notes: 'x'.repeat(2001) }, 'notes', 'too_big'],
      [{ notes: 'a\0b' }, 'notes', 'invalid_format'],
      [{ customer: { name: 'a\ud800' } }, 'customer.name', 'invalid_format'],
    ];
    for (const [over, path, code] of bad) {
      await expect(book(caller, slotId, over)).rejects.toMatchObject(issue(path, code));
    }
    expect(await stateOf(a)).toEqual(before);
    // A value the type refuses: the store's own error, the hold released, the slot free again.
    await expect(
      book(caller, slotId, { customer: { name: 'Ada', email: 'no address' } }),
    ).rejects.toMatchObject({ name: 'ValidationError' });
    expect(await book(caller, slotId)).toMatchObject({ status: 'booked', repeated: false });
  });

  it('a write deletes up to 200 expired offers of the tenant; writes at once do not block', async () => {
    const old = newId();
    await asMigrator(
      b.t.tenantId,
      `insert into tenant.schedule_offers (tenant_id, caller_kind, caller_key, slot_id, expires_at)
       select $1::uuid, 'user', $2,
              to_char(timestamp '2030-01-01' + n * interval '30 minutes', 'YYYY-MM-DD"T"HH24:MI"Z"'),
              $3::timestamptz
         from generate_series(1, $4::int) n`,
      [b.t.tenantId, old, new Date(NOW.getTime()).toISOString(), EXPIRED_BATCH + 5],
    );
    const left = async () =>
      (await offersOf(b.t.tenantId)).filter((o) => o.caller_key === old).length;
    await firstOffered(visitor(b));
    expect(await left()).toBe(5);
    const caller = visitor(b);
    const all = await Promise.all([1, 2, 3, 4, 5].map((n) => offered(caller, { count: n * 10 })));
    expect(all.map((ids) => ids.length)).toEqual([10, 20, 30, 40, 50]);
    expect(await left()).toBe(0);
    const keys = (await offersOf(b.t.tenantId)).filter(
      (o) => o.caller_key === hashOf(caller.visitorToken),
    );
    expect(keys.map((o) => o.slot_id).sort()).toEqual([...new Set(all.flat())].sort());
  });
});

describe('TSCH2-KS5 attacks', () => {
  const pairs = KINDS.flatMap((from) => KINDS.map((to) => [from, to] as const));
  it.each(pairs)('a slot offered to %s is not offered to another %s', async (from, to) => {
    const slotId = await firstOffered(callerOf(a, from));
    const attacker = callerOf(a, to);
    const before = await stateOf(a);
    expect(await book(attacker, slotId)).toEqual(NOT_OFFERED);
    expect(await stateOf(a)).toEqual(before);
  });

  it('the same key under another kind is another caller', async () => {
    const member = user(a);
    const slotId = await firstOffered(member);
    // Not `lead(a, …)`: a user's id is the actor of their own audit rows.
    const same = { ...lead(a), conversationId: member.actor.userId ?? '' };
    expect(await book(same, slotId)).toEqual(NOT_OFFERED);
    // A lead's offers are the conversation's: the same lead in another one was offered nothing.
    const one = lead(a);
    const other = lead(a, { leadId: one.leadId });
    const theirs = await firstOffered(one);
    expect(await book(other, theirs)).toEqual(NOT_OFFERED);
    // Its booking is the lead's, from every conversation.
    const { booking } = await booked(one);
    expect(await offer(other)).toEqual({ ...refusal('schedule_caller_booked'), booking });
    expect(await cancel(other)).toEqual({ status: 'cancelled', bookings: [booking] });
  });

  it('a lead or visitor cancels nothing that is not theirs, and cannot tell it from nothing', async () => {
    const owners = [lead(a), visitor(a), user(a)];
    const theirs: string[] = [];
    for (const owner of owners) theirs.push((await booked(owner)).booking.bookingId);
    theirs.push(await memberBooks(a, await freeSlot(a)));
    theirs.push(await calendlyBooks(a, await freeSlot(a), true));
    const before = await stateOf(a);
    for (const attacker of [lead(a), visitor(a)]) {
      for (const id of [...theirs, newId(), 'x', '']) {
        expect(await cancel(attacker, id)).toEqual(NOTHING);
      }
      expect(await cancel(attacker)).toEqual(NOTHING);
    }
    // One with a booking of its own does not reach further with another's id.
    const [first, second] = owners as [BookingCaller, BookingCaller];
    expect(await cancel(first, theirs[1])).toEqual(NOTHING);
    expect(await cancel(second, theirs[0])).toEqual(NOTHING);
    expect(await stateOf(a)).toEqual(before);
  });

  it('the same visitor, lead and user in another tenant have nothing of this one', async () => {
    const guest = visitor(a);
    const person = lead(a);
    const member = user(a);
    const twins: [BookingCaller, BookingCaller][] = [
      [guest, visitor(b, guest.visitorToken)],
      [person, { ...person, db: b.t.db }],
      [member, user(b, { userId: member.actor.userId ?? '' })],
    ];
    for (const [here, there] of twins) {
      const [mine = '', next = ''] = await offered(here, { count: 2 });
      const { booking } = (await book(here, mine)) as Booked;
      const [inA, inB] = [await stateOf(a), await stateOf(b)];
      expect(await book(there, next)).toEqual(NOT_OFFERED);
      if (there.kind === 'user') {
        await expect(cancel(there, booking.bookingId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      } else {
        expect(await cancel(there, booking.bookingId)).toEqual(NOTHING);
        expect(await cancel(there)).toEqual(NOTHING);
      }
      expect(await stateOf(a)).toEqual(inA);
      expect(await stateOf(b)).toEqual(inB);
      expect(await offer(there)).toMatchObject({ status: 'offered' });
    }
  });

  it('a malformed token, the stored hash as a token, and a caller without an id are forbidden', async () => {
    const guest = visitor(a);
    const slotId = await firstOffered(guest);
    const { booking } = (await book(guest, slotId)) as Booked;
    const hash = hashOf(guest.visitorToken);
    const member = user(a);
    const nobody = { ...member.actor, userId: null };
    const before = await stateOf(a);
    const bad: BookingCaller[] = [
      ...[
        '',
        'x',
        hash,
        hash.slice(0, 42),
        `${guest.visitorToken}=`,
        `${guest.visitorToken}\n`,
      ].map((visitorToken) => ({ ...guest, visitorToken })),
      { ...guest, visitorToken: undefined as unknown as string },
      { ...member, actor: nobody },
      { ...member, actor: { ...nobody, userId: 'x' } },
      { ...lead(a), leadId: '' },
      { ...lead(a), conversationId: 'x' },
      { ...guest, kind: 'other' as 'website_visitor' },
    ];
    for (const caller of bad) {
      await expect(offer(caller)).rejects.toMatchObject(FORBIDDEN);
      await expect(book(caller, slotId)).rejects.toMatchObject(FORBIDDEN);
      await expect(cancel(caller, booking.bookingId)).rejects.toMatchObject(FORBIDDEN);
    }
    // 43 characters of the hash have a token's form: a visitor nobody knows.
    const cut = visitor(a, hash.slice(0, 43));
    expect(await book(cut, slotId)).toEqual(NOT_OFFERED);
    expect(await cancel(cut)).toEqual(NOTHING);
    expect(await stateOf(a)).toEqual(before);
  });

  it('a user gets no more than their own store: no create, no read, not their booking', async () => {
    const reader = user(a, { create: false });
    const slotId = await firstOffered(reader);
    const records = await recordsOf(a);
    await expect(book(reader, slotId)).rejects.toMatchObject(FORBIDDEN);
    expect(await recordsOf(a)).toEqual(records);
    const live = (await holdsOf(a.t.tenantId)).filter((h) => h.state !== 'cancelled');
    expect(live.some((h) => h.created_by === reader.actor.userId)).toBe(false);

    const { booking } = await booked(lead(a));
    const before = await stateOf(a);
    const blind = user(a, { read: false });
    await expect(cancel(blind, booking.bookingId)).rejects.toMatchObject(FORBIDDEN);
    await expect(offer(blind)).rejects.toMatchObject(FORBIDDEN);
    // A store that reads bookings, but not this one.
    const some = user(a);
    const partial = { ...some, store: { ...some.store, get: async () => null } };
    const notFound = { name: 'NotFoundError', code: 'NOT_FOUND' };
    await expect(cancel(partial, booking.bookingId)).rejects.toMatchObject(notFound);
    await expect(cancel(some, newId())).rejects.toMatchObject(notFound);
    await expect(cancel(some)).rejects.toMatchObject({
      issues: [{ path: 'bookingId', code: 'required' }],
    });
    expect(await stateOf(a)).toEqual(before);
    // A member who may read and update it cancels it, as `schedule.cancel` does.
    expect(await cancel(some, booking.bookingId)).toEqual({
      status: 'cancelled',
      bookings: [booking],
    });
  });

  it('a user who may not write or see the status cancels nothing: the booking and hold stay', async () => {
    const owner = lead(a);
    const { bookingId } = (await booked(owner)).booking;
    const { status } = a.sys.bindings.schedule_booking.fields;
    for (const member of [user(a, { readonly: [status] }), user(a, { hidden: [status] })]) {
      const { log } = await stateOf(a);
      await expect(cancel(member, bookingId)).rejects.toMatchObject(FORBIDDEN);
      expect(await statusOf(a, bookingId)).toBe('confirmed');
      expect(await holdOf(a, bookingId)).toMatchObject({ state: 'confirmed' });
      // The store's own update, with the status dropped; no `schedule.cancel`.
      expect((await stateOf(a)).log.audit - log.audit).toBeLessThanOrEqual(1);
    }
    expect(await cancel(owner)).toMatchObject({ status: 'cancelled' });
  });

  it("the commandId of another caller's booking never answers that booking", async () => {
    for (const owner of KINDS) {
      const theirs = (await booked(callerOf(a, owner))).booking.bookingId;
      const commandId = (await holdOf(a, theirs))?.command_id ?? '';
      expect(commandId).not.toBe('');
      const before = await recordOf(a, theirs);
      for (const kind of KINDS) {
        const attacker = callerOf(a, kind);
        const slotId = await firstOffered(attacker);
        if (attacker.kind === 'user') {
          // The record store knows the id as another actor's; the hold is released.
          await expect(book(attacker, slotId, { commandId })).rejects.toMatchObject({
            issues: [{ path: 'commandId', code: 'key_reused' }],
          });
          const { userId } = attacker.actor;
          const holds = (await holdsOf(a.t.tenantId)).filter((h) => h.created_by === userId);
          expect(holds.map((h) => h.state)).toEqual(['cancelled']);
          continue;
        }
        const answer = (await book(attacker, slotId, { commandId })) as Booked;
        expect(answer).toMatchObject({ status: 'booked', repeated: false });
        expect(answer.booking.bookingId).not.toBe(theirs);
      }
      expect(await recordOf(a, theirs)).toEqual(before);
    }
    // Only a user's is read at all.
    const guest = visitor(a);
    const slotId = await firstOffered(guest);
    expect(await book(guest, slotId, { commandId: 'x' })).toMatchObject({ status: 'booked' });
    const member = user(a);
    const own = await firstOffered(member);
    await expect(book(member, own, { commandId: 'x' })).rejects.toMatchObject({
      issues: [{ path: 'commandId', code: 'invalid_format' }],
    });
  });

  describe('the command of a website visitor, which the server gives', () => {
    it('finds the booking it made: also when the offer is over, the booking was moved or is over', async () => {
      const guest = { ...visitor(a), command: newId() };
      const slotId = await firstOffered(guest);
      const first = (await book(guest, slotId)) as Booked;
      expect(first).toMatchObject({ status: 'booked', repeated: false });
      const { bookingId } = first.booking;
      expect((await holdOf(a, bookingId))?.command_id).toBe(guest.command);
      expect(await book(guest, slotId)).toEqual({ ...first, repeated: true });
      const late = new Date(NOW.getTime() + OFFER_LIFE_MS.website_visitor + HOUR);
      expect(await book(guest, slotId, {}, late)).toMatchObject({ booking: { bookingId } });

      const { typeId, fields } = a.sys.bindings.schedule_booking;
      const at = (hours: number) =>
        new Date(Date.parse(first.booking.startsAt ?? '') + hours * HOUR).toISOString();
      for (const hours of [3, -24 * 30]) {
        await a.sys.store.update(typeId, bookingId, {
          expectedVersion: (await recordOf(a, bookingId)).version,
          values: { [fields.starts_at]: at(hours), [fields.ends_at]: at(hours + 1) },
        });
        expect(await book(guest, slotId)).toMatchObject({
          ...{ status: 'booked', repeated: true },
          booking: { bookingId, startsAt: at(hours) },
        });
      }
      expect(
        (await holdsOf(a.t.tenantId)).filter((h) => h.command_id === guest.command),
      ).toHaveLength(1);
      await forgetHold(a, bookingId);
    });

    it('never makes again what was cancelled, and never answers it as live', async () => {
      for (const how of ['the visitor', 'a member, in the record alone']) {
        const guest = { ...visitor(a), command: newId() };
        const slotId = await firstOffered(guest);
        const { bookingId } = ((await book(guest, slotId)) as Booked).booking;
        if (how === 'the visitor') await cancel(guest);
        else {
          const { typeId, fields } = a.sys.bindings.schedule_booking;
          await a.sys.store.update(typeId, bookingId, {
            expectedVersion: (await recordOf(a, bookingId)).version,
            values: { [fields.status]: 'cancelled' },
          });
        }
        const before = (await holdsOf(a.t.tenantId)).length;
        for (let i = 0; i < 2; i += 1) {
          expect(await book(guest, slotId), how).toEqual({
            ...refusal('schedule_slot_unavailable'),
            cancelledId: bookingId,
          });
        }
        expect(await holdsOf(a.t.tenantId)).toHaveLength(before);
        await cancel(user(a), bookingId);
        // Without it the same visitor books the same time anew.
        const { command: _, ...plain } = guest;
        const again = (await book(plain, slotId)) as Booked;
        expect(again).toMatchObject({ status: 'booked', repeated: false });
        await cancel(plain, again.booking.bookingId);
      }
    });

    it('whose time was given back before its record was written books nothing more', async () => {
      // As the sweep leaves what a process that died held.
      const guest = { ...visitor(a), command: newId() };
      const slotId = await firstOffered(guest);
      const start = new Date(`${slotId.slice(0, -1)}:00Z`);
      await asMigrator(
        a.t.tenantId,
        `insert into tenant.schedule_holds (tenant_id, booking_id, type_id, starts_at, ends_at, state,
           source, command_id, caller_kind, caller_key)
         values ($1::uuid, $2::uuid, $3::uuid, $4::timestamptz, $5::timestamptz, 'cancelled', 'manual',
           $6::uuid, 'website_visitor', $7)`,
        [
          ...[a.t.tenantId, newId(), a.sys.bindings.schedule_booking.typeId],
          ...[start.toISOString(), new Date(start.getTime() + HOUR / 2).toISOString()],
          ...[guest.command, createHash('sha256').update(guest.visitorToken).digest('hex')],
        ],
      );
      const before = await holdsOf(a.t.tenantId);
      for (let i = 0; i < 2; i += 1) {
        expect(await book(guest, slotId)).toEqual(refusal('schedule_slot_unavailable'));
      }
      expect(await holdsOf(a.t.tenantId)).toEqual(before);
    });

    it('many times at once makes one booking', async () => {
      const guest = { ...visitor(a), command: newId() };
      const slotId = await firstOffered(guest);
      const all = await Promise.all(Array.from({ length: 10 }, () => book(guest, slotId)));
      const ids = all.map((one) => (one as Booked).booking?.bookingId);
      expect(all.map(({ status }) => status)).toEqual(all.map(() => 'booked'));
      expect(new Set(ids).size).toBe(1);
      await cancel(guest);
    });

    it('is the caller’s: an id in the input is not read', async () => {
      const guest = { ...visitor(a), command: newId() };
      const sent = newId();
      const answer = (await book(guest, await firstOffered(guest), { commandId: sent })) as Booked;
      expect((await holdOf(a, answer.booking.bookingId))?.command_id).toBe(guest.command);
      await cancel(guest);
    });
  });

  it('a booking whose record alone was cancelled is not live; its hold still stops the next', async () => {
    const caller = lead(a);
    const [mine = '', other = ''] = await offered(caller, { count: 2 });
    const { bookingId } = ((await book(caller, mine)) as Booked).booking;
    const { typeId, fields } = a.sys.bindings.schedule_booking;
    await a.sys.store.update(typeId, bookingId, {
      expectedVersion: (await recordOf(a, bookingId)).version,
      values: { [fields.status]: 'cancelled' },
    });
    for (const slotId of [mine, other]) {
      expect(await book(caller, slotId)).toEqual(refusal('schedule_caller_booked'));
    }
    expect(await cancel(caller)).toEqual(NOTHING);
    // A member's cancel ends the hold as well, and the lead books again.
    await cancel(user(a), bookingId);
    expect(await book(caller, other)).toMatchObject({ status: 'booked', repeated: false });
  });

  it('a booking that stopped half way is refused at once, not waited for', async () => {
    const caller = lead(a);
    const slotId = await firstOffered(caller);
    const bookingId = await calendlyBooks(a, slotId);
    await asMigrator(
      a.t.tenantId,
      `update tenant.schedule_holds set state = 'held', source = 'ai', caller_kind = 'inbox_lead',
              caller_key = $2, updated_at = now() - interval '1 minute'
        where booking_id = $1::uuid`,
      [bookingId, caller.leadId],
    );
    const started = Date.now();
    expect(await book(caller, slotId)).toEqual(refusal('schedule_caller_booked'));
    expect(Date.now() - started).toBeLessThan(4000);
    await forgetHold(a, bookingId);
  });
});

describe('TSCH2-KS5 calls at once', () => {
  const liveOf = async (side: Side, key: string) =>
    (await holdsOf(side.t.tenantId)).filter((h) => h.caller_key === key && h.state !== 'cancelled');

  it('10 calls of one visitor on 10 offered slots: one booking', async () => {
    const caller = visitor(a);
    const slots = await offered(caller, { count: 10 });
    expect(new Set(slots).size).toBe(10);
    const records = (await recordsOf(a)).length;
    const answers = await Promise.all(slots.map((slotId) => book(caller, slotId)));
    expect(answers.filter((x) => x.status === 'booked')).toHaveLength(1);
    for (const answer of answers) {
      if (answer.status === 'refused') expect(answer.code).toBe('schedule_caller_booked');
    }
    expect(await liveOf(a, hashOf(caller.visitorToken))).toHaveLength(1);
    expect(await recordsOf(a)).toHaveLength(records + 1);
  });

  it.each(['inbox_lead', 'website_visitor'] as const)(
    '5 calls of one %s on one slot all answer the one booking',
    async (kind) => {
      const caller = callerOf(a, kind);
      const slotId = await firstOffered(caller);
      const records = (await recordsOf(a)).length;
      const answers = await Promise.all([1, 2, 3, 4, 5].map(() => book(caller, slotId)));
      const made = answers.map((x) => (x.status === 'booked' ? x.booking.bookingId : x.code));
      expect(new Set(made).size).toBe(1);
      expect(answers.filter((x) => x.status === 'booked' && !x.repeated)).toHaveLength(1);
      expect(await recordsOf(a)).toHaveLength(records + 1);
      // Cancels at once: one cancelled booking, whoever came first.
      const cancels = await Promise.all([1, 2, 3].map(() => cancel(caller)));
      expect(cancels.filter((x) => x.status === 'cancelled').length).toBeGreaterThan(0);
      expect(await statusOf(a, made[0] ?? '')).toBe('cancelled');
      expect(await holdOf(a, made[0] ?? '')).toMatchObject({ state: 'cancelled' });
    },
  );

  it('a lead, a visitor and a user on one slot: one booking', async () => {
    const callers = KINDS.map((kind) => callerOf(a, kind));
    const slots = await Promise.all(callers.map(firstOffered));
    expect(new Set(slots).size).toBe(1);
    const slotId = slots[0] ?? '';
    const answers = await Promise.all(callers.map((caller) => book(caller, slotId)));
    expect(answers.filter((x) => x.status === 'booked')).toHaveLength(1);
    for (const answer of answers) {
      if (answer.status === 'booked') continue;
      expect(['schedule_slot_taken', 'schedule_slot_unavailable']).toContain(answer.code);
      expect(answer.booking).toBeUndefined();
    }
    const at = new Date(slotId).getTime();
    const holds = (await holdsOf(a.t.tenantId)).filter((h) => h.starts_at.getTime() === at);
    expect(holds.filter((h) => h.state !== 'cancelled')).toHaveLength(1);
  });
});

it("TSCH2-KS5 a visitor's booking makes one calendar event, and its cancel deletes it", async () => {
  // Only this visitor's hold is left for the job.
  await asMigrator(a.t.tenantId, `delete from tenant.schedule_holds`);
  fake.reset();
  fake.google.calendars.set(CALENDAR, { summary: 'A', accessRole: 'owner', events: [] });
  const sync = (topic: string) => {
    const ctx: JobContext = {
      job: SCHEDULE_CALENDARS_SYNC_JOB,
      tenantId: a.t.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: a.t.db,
      actor,
      idempotencyKey: 'booking-callers-test',
      commit: (change) => commitChange(a.t.db, change),
      event: { id: newId(), topic, payload: {}, createdAt: NOW },
    };
    return syncCalendars(ctx, () => NOW);
  };
  const ops = () => fake.requests.map((r) => r.op);
  const caller = withFeatures(visitor(a), WITH_CALENDAR);
  await booked(caller);
  await sync('schedule.confirm');
  expect(ops()).toEqual(['create_event']);
  const [event] = fake.google.calendars.get(CALENDAR)?.events ?? [];
  expect(event?.summary).toBe('Intro call');
  expect(event?.description).toContain('Booked by the customer on the website.');
  said.push(...fake.requests.map((r) => JSON.stringify(r)));
  await cancel(caller);
  await sync('schedule.cancel');
  expect(ops()).toEqual(['create_event', 'delete_event']);
});

it('TSCH2-KS5 no token anywhere; a hash only in caller_key; no caller in an answer, audit row or event', async () => {
  const secret = tokens.flatMap((token) => formsOf('token', token));
  const keys = [...hashes, ...leadKeys].flatMap((key) => formsOf('key', key));
  expect(said.length).toBeGreaterThan(100);
  expect(foundIn(said.join('\n'), [...secret, ...keys])).toEqual([]);

  let inCallerKey = 0;
  for (const side of [a, b]) {
    const log = await asMigrator<{ t: string }>(
      side.t.tenantId,
      `select row_to_json(x)::text as t from ${AUDIT_LOG_SOURCE} x
       union all select row_to_json(o)::text from ${OUTBOX_SOURCE} o`,
    );
    expect(log.length).toBeGreaterThan(50);
    expect(foundIn(log.map((r) => r.t).join('\n'), [...secret, ...keys])).toEqual([]);

    // Every table of the tenant, its rows without `caller_key`.
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [side.t.tenantId]);
      const tables = (await c.query(
        `select k.relname as name from pg_class k join pg_attribute t on t.attrelid = k.oid
          where k.relnamespace = 'tenant'::regnamespace and k.relkind in ('r', 'p')
            and not k.relispartition and t.attname = 'tenant_id' and not t.attisdropped`,
      )) as { name: string }[];
      expect(tables.map((t) => t.name)).toEqual(
        expect.arrayContaining(['schedule_holds', 'schedule_offers', 'record_versions']),
      );
      for (const { name } of tables) {
        const rows = (await c.query(
          `select (to_jsonb(x) - 'caller_key')::text as t, to_jsonb(x) ->> 'caller_key' as key
             from tenant."${name}" x where tenant_id = $1::uuid`,
          [side.t.tenantId],
        )) as { t: string; key: string | null }[];
        const text = rows.map((r) => r.t).join('\n');
        expect(
          foundIn(text, [...secret, ...hashes.flatMap((h) => formsOf('hash', h))]),
          name,
        ).toEqual([]);
        inCallerKey += rows.filter((r) => r.key !== null && hashes.includes(r.key)).length;
      }
      await c.query('commit');
    });
  }
  // The search does find what is there.
  expect(inCallerKey).toBeGreaterThan(0);
});
