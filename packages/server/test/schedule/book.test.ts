// Booking (step TSCHS05; design part 37 M3 and 4; Q37.35; KPI KS2): the walking skeleton
// (settings, free slots, book, the booking record, upcoming, cancel, the slot free again) against
// the real database; repeat-safe commands; the hold's lock and overlap check (`writeHold`) with
// buffers on both sides and holds of every source; the day limit on the local day; a refused
// record write releases its hold; and the KS2 race: 100 books of 10 slots, 10 bookings, no
// overlap.
import { type Actor, ForbiddenError, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ScheduleBindings } from '../../src/schedule/binding.ts';
import {
  bookSlot,
  cancelBooking,
  ScheduleSlotTakenError,
  upcomingBookings,
} from '../../src/schedule/book.ts';
import { type HoldInput, writeHold } from '../../src/schedule/holds.ts';
import {
  ScheduleBindingError,
  type ScheduleRecords,
  scheduleRecords,
} from '../../src/schedule/records.ts';
import { readScheduleSettings } from '../../src/schedule/settings.ts';
import { scheduleSlots } from '../../src/schedule/slots.ts';
import {
  asMigrator,
  holdsOf,
  inChange,
  memberOf,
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

// Monday 3 March 2031, 07:00 in New York (EST, UTC-5); from Sunday 9 March EDT, UTC-4.
const NOW = new Date('2031-03-03T12:00:00Z');
const customer = { name: 'Ada Lovelace', email: 'ada@example.test' };
const systemActor: Actor = { userId: null, staffId: null, requestId: 'schedule' };

let t: ScheduleTenant;
let sys: ScheduleRecords;
let bindings: ScheduleBindings;
let typeId: string;

interface Who {
  store: RecordStore;
  actor: Actor;
}
const system = (): Who => ({ store: sys.store, actor: systemActor });

beforeAll(async () => {
  t = await scheduleTenant('schbook');
  sys = await scheduleRecords(t.tenantId);
  bindings = sys.bindings;
  typeId = bindings.schedule_booking.typeId;
  await setRules(t, testRules({ maxDaysAhead: 14 }));
}, 60_000);

async function bookAs(
  tenant: ScheduleTenant,
  who: Who,
  slotId: string,
  over: { commandId?: string; source?: 'manual' | 'ai' } = {},
) {
  return bookSlot({
    db: tenant.db,
    store: who.store,
    bindings: tenant.bindings ?? bindings,
    settings: await readScheduleSettings(tenant.db),
    actor: who.actor,
    now: NOW,
    calendarBusy: [],
    slotId,
    customer,
    title: 'Intro call',
    location: 'Online',
    notes: 'First meeting',
    commandId: over.commandId ?? newId(),
    source: over.source ?? 'manual',
  });
}

async function slotIds(tenant: ScheduleTenant, store: RecordStore, from: string, days = 1) {
  const slots = await scheduleSlots({
    store,
    bindings: tenant.bindings ?? bindings,
    settings: await readScheduleSettings(tenant.db),
    now: NOW,
    calendarBusy: [],
    from: new Date(from),
    days,
  });
  return slots.map((s) => s.id);
}

/** Writes one hold through `writeHold` in a change of its own; answers its result. */
async function hold(
  tenant: ScheduleTenant,
  input: Partial<HoldInput> & { startsAt: string; endsAt: string },
  options: { refuseOverlap?: boolean; dayLimit?: boolean } = {},
) {
  const { rules } = await readScheduleSettings(tenant.db);
  return inChange(tenant.db, (tx) =>
    writeHold(
      tx,
      {
        bookingId: input.bookingId ?? newId(),
        typeId: tenant.bindings?.schedule_booking.typeId ?? newId(),
        state: input.state ?? 'held',
        source: input.source ?? 'manual',
        ...(input.commandId !== undefined ? { commandId: input.commandId } : {}),
        ...(input.createdBy !== undefined ? { createdBy: input.createdBy } : {}),
        ...(input.externalId !== undefined ? { externalId: input.externalId } : {}),
        startsAt: new Date(input.startsAt),
        endsAt: new Date(input.endsAt),
      },
      {
        rules,
        refuseOverlap: options.refuseOverlap ?? true,
        dayLimit: options.dayLimit ?? true,
      },
    ),
  );
}

const live = (rows: { state: string }[]) => rows.filter((r) => r.state !== 'cancelled');
const ofCommand = async (commandId: string) =>
  (await holdsOf(t.tenantId)).filter((h) => h.command_id === commandId);
const rejection = async (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (e: unknown) => e,
  );

describe('the walking skeleton', () => {
  it('settings, slots, book, the record, upcoming, cancel, the slot free again, rebook', async () => {
    const member = memberOf(t);
    const f = bindings.schedule_booking.fields;
    const before = await slotIds(t, member.store, '2031-03-03T05:00:00Z');
    expect(before).toHaveLength(6);
    const slotId = before[1] as string;
    expect(slotId).toBe('2031-03-03T14:30Z');

    const { version } = await readScheduleSettings(t.db);
    const record = await bookAs(t, member, slotId);
    // The booking's lock on the settings row never bumps its version.
    expect((await readScheduleSettings(t.db)).version).toBe(version);
    expect(record.typeId).toBe(typeId);
    expect(record.createdBy).toBe(member.actor.userId);
    expect(record.values).toMatchObject({
      [f.title]: 'Intro call',
      [f.starts_at]: '2031-03-03T14:30:00.000Z',
      [f.ends_at]: '2031-03-03T15:00:00.000Z',
      [f.status]: 'confirmed',
      [f.source]: 'manual',
      [f.customer_name]: 'Ada Lovelace',
      [f.customer_email]: 'ada@example.test',
      [f.location]: 'Online',
      [f.notes]: 'First meeting',
    });
    const [held] = (await holdsOf(t.tenantId)).filter((h) => h.booking_id === record.id);
    expect(held).toMatchObject({
      state: 'confirmed',
      source: 'manual',
      created_by: member.actor.userId,
    });
    expect(held?.starts_at.toISOString()).toBe('2031-03-03T14:30:00.000Z');

    const upcoming = await upcomingBookings({ store: member.store, bindings, now: NOW, limit: 10 });
    expect(upcoming.map((r) => r.id)).toContain(record.id);
    expect(await slotIds(t, member.store, '2031-03-03T05:00:00Z')).not.toContain(slotId);

    const cancelled = await cancelBooking({
      db: t.db,
      store: member.store,
      bindings,
      actor: member.actor,
      bookingId: record.id,
    });
    expect(cancelled.values[f.status]).toBe('cancelled');
    expect(cancelled.version).toBe(record.version + 1);
    const afterCancel = (await holdsOf(t.tenantId)).find((h) => h.booking_id === record.id);
    expect(afterCancel?.state).toBe('cancelled');
    expect(await slotIds(t, member.store, '2031-03-03T05:00:00Z')).toContain(slotId);
    const after = await upcomingBookings({ store: member.store, bindings, now: NOW, limit: 10 });
    expect(after.map((r) => r.id)).not.toContain(record.id);

    // A second cancel changes nothing.
    const audits = async () =>
      asMigrator<{ action: string }>(
        t.tenantId,
        `select action from tenant.audit_log where object_id = $1 order by at, id`,
        [record.id],
      );
    const auditBefore = await audits();
    expect(auditBefore.map((a) => a.action)).toEqual(
      expect.arrayContaining(['schedule.book', 'schedule.confirm', 'schedule.cancel']),
    );
    const again = await cancelBooking({
      db: t.db,
      store: member.store,
      bindings,
      actor: member.actor,
      bookingId: record.id,
    });
    expect(again.version).toBe(cancelled.version);
    expect(await audits()).toEqual(auditBefore);

    // An unreadable or unknown booking cannot be cancelled.
    const unknown = await rejection(
      cancelBooking({
        db: t.db,
        store: member.store,
        bindings,
        actor: member.actor,
        bookingId: newId(),
      }),
    );
    expect((unknown as { code?: string }).code).toBe('NOT_FOUND');

    // Cancel, then rebook: the time is free again.
    const rebooked = await bookAs(t, memberOf(t), slotId);
    expect(rebooked.id).not.toBe(record.id);
    expect(
      live(await holdsOf(t.tenantId)).filter((h) => h.booking_id === rebooked.id),
    ).toHaveLength(1);
  });
});

describe('repeat-safe booking', () => {
  it('the same commandId books once: a member, and the system store (created_by null)', async () => {
    const member = memberOf(t);
    const commandId = newId();
    const first = await bookAs(t, member, '2031-03-04T14:00Z', { commandId });
    // Again, even naming another slot: the first booking, nothing written.
    const second = await bookAs(t, member, '2031-03-04T15:00Z', { commandId });
    expect(second.id).toBe(first.id);
    expect(second.version).toBe(first.version);
    expect(await ofCommand(commandId)).toHaveLength(1);
    expect(await slotIds(t, sys.store, '2031-03-04T05:00:00Z')).toContain('2031-03-04T15:00Z');

    const systemCommand = newId();
    const a = await bookAs(t, system(), '2031-03-04T16:00Z', {
      commandId: systemCommand,
      source: 'ai',
    });
    const b = await bookAs(t, system(), '2031-03-04T16:00Z', {
      commandId: systemCommand,
      source: 'ai',
    });
    expect(b.id).toBe(a.id);
    const rows = await ofCommand(systemCommand);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ created_by: null, source: 'ai', state: 'confirmed' });
    const tuesday = await upcomingBookings({ store: sys.store, bindings, now: NOW, limit: 50 });
    const f = bindings.schedule_booking.fields;
    const ids = tuesday
      .filter((r) => String(r.values[f.starts_at]).startsWith('2031-03-04'))
      .map((r) => r.id);
    expect(ids.sort()).toEqual([first.id, a.id].sort());
  });

  it('after a half-done book: a held hold is finished with the same ids', async () => {
    const member = memberOf(t);
    const commandId = newId();
    const bookingId = newId();
    // The first attempt wrote its hold and stopped before the record.
    await hold(t, {
      bookingId,
      commandId,
      createdBy: member.actor.userId,
      startsAt: '2031-03-05T14:00:00.000Z',
      endsAt: '2031-03-05T14:30:00.000Z',
    });
    const record = await bookAs(t, member, '2031-03-05T16:00Z', { commandId });
    expect(record.id).toBe(bookingId);
    expect(record.values[bindings.schedule_booking.fields.starts_at]).toBe(
      '2031-03-05T14:00:00.000Z',
    );
    expect(await ofCommand(commandId)).toMatchObject([
      { booking_id: bookingId, state: 'confirmed' },
    ]);
  });

  it('after a refused record write: the cancelled hold answers the store refusal again', async () => {
    const member = memberOf(t, { create: false });
    const commandId = newId();
    const first = await rejection(bookAs(t, member, '2031-03-05T14:30Z', { commandId }));
    expect(first).toBeInstanceOf(ForbiddenError);
    const [cancelled] = await ofCommand(commandId);
    expect(cancelled?.state).toBe('cancelled');
    const again = await rejection(bookAs(t, member, '2031-03-05T14:30Z', { commandId }));
    expect(again).toBeInstanceOf(ForbiddenError);
    const rows = await ofCommand(commandId);
    expect(rows).toEqual([
      expect.objectContaining({ booking_id: cancelled?.booking_id, state: 'cancelled' }),
    ]);
    expect(await sys.store.get(typeId, cancelled?.booking_id as string)).toBeNull();
  });
});

describe('the hold: lock and overlap check', () => {
  it('a slot taken meanwhile, and a Calendly hold written after the slots were read: schedule_slot_taken', async () => {
    const member = memberOf(t);
    const offered = await slotIds(t, member.store, '2031-03-06T05:00:00Z');
    expect(offered).toEqual(expect.arrayContaining(['2031-03-06T14:00Z', '2031-03-06T15:00Z']));
    // Another booking's hold, its record not written yet.
    expect(
      await hold(t, { startsAt: '2031-03-06T14:00:00.000Z', endsAt: '2031-03-06T14:30:00.000Z' }),
    ).toEqual({ written: true });
    const taken = await rejection(bookAs(t, member, '2031-03-06T14:00Z'));
    expect(taken).toBeInstanceOf(ScheduleSlotTakenError);
    expect(taken).toMatchObject({ code: 'CONFLICT', reason: 'schedule_slot_taken' });

    // A Calendly booking is recorded without the checks (it happened at Calendly), still locked.
    expect(
      await hold(
        t,
        {
          source: 'calendly',
          state: 'confirmed',
          externalId: `https://api.calendly.com/invitees/${newId()}`,
          startsAt: '2031-03-06T15:00:00.000Z',
          endsAt: '2031-03-06T16:00:00.000Z',
        },
        { refuseOverlap: false, dayLimit: false },
      ),
    ).toEqual({ written: true });
    const overCalendly = await rejection(bookAs(t, member, '2031-03-06T15:00Z'));
    expect(overCalendly).toBeInstanceOf(ScheduleSlotTakenError);
    // No live hold of this member was left by the refusals.
    expect(
      live(await holdsOf(t.tenantId)).filter((h) => h.created_by === member.actor.userId),
    ).toEqual([]);
  });

  it('one-sided buffers: two slots colliding only through the buffer, booked at once, give one booking', async () => {
    const day = await scheduleTenant('schbuf');
    await setRules(
      day,
      testRules(
        { bufferBeforeMinutes: 0, bufferAfterMinutes: 15, slotStepMinutes: 15, maxDaysAhead: 14 },
        { open: '08:00', close: '12:00' },
      ),
    );
    const s = await scheduleRecords(day.tenantId);
    const who: Who = { store: s.store, actor: systemActor };
    // 09:00 to 09:30 and 09:30 to 10:00 EST: apart, but the first's after-buffer runs to 09:45.
    const results = await Promise.allSettled([
      bookAs(day, who, '2031-03-06T14:00Z'),
      bookAs(day, who, '2031-03-06T14:30Z'),
    ]);
    const booked = results.filter((r) => r.status === 'fulfilled');
    expect(booked).toHaveLength(1);
    const refused = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(
      refused.reason instanceof ScheduleSlotTakenError ||
        (refused.reason instanceof ValidationError &&
          refused.reason.issues[0]?.code === 'schedule_slot_unavailable'),
    ).toBe(true);
    expect(live(await holdsOf(day.tenantId))).toHaveLength(1);

    // Friday: 09:00 to 09:30 booked (buffered to 09:45).
    await bookAs(day, who, '2031-03-07T14:00Z');
    // 09:30 collides only with the booking's after-buffer: refused by the lock's check itself.
    expect(
      await hold(day, { startsAt: '2031-03-07T14:30:00.000Z', endsAt: '2031-03-07T15:00:00.000Z' }),
    ).toEqual({ refused: 'schedule_slot_taken' });
    // 08:30 to 09:00: its own after-buffer runs into the booking.
    expect(
      await hold(day, { startsAt: '2031-03-07T13:30:00.000Z', endsAt: '2031-03-07T14:00:00.000Z' }),
    ).toEqual({ refused: 'schedule_slot_taken' });
    // A slot whose buffered span ends where the booking starts (08:15 to 08:45, buffer to 09:00)
    // and one that starts where the booking's buffer ends (09:45) are accepted.
    const early = await bookAs(day, who, '2031-03-07T13:15Z');
    const late = await bookAs(day, who, '2031-03-07T14:45Z');
    expect(early.id).not.toBe(late.id);
    expect(live(await holdsOf(day.tenantId))).toHaveLength(4);
  }, 60_000);

  it('writeHold on an unbound tenant: schedule_not_bound, also with rules saved', async () => {
    const unbound = await scheduleTenant('schunb', { bind: false });
    const input = { startsAt: '2031-03-06T14:00:00.000Z', endsAt: '2031-03-06T14:30:00.000Z' };
    const noRow = await rejection(hold(unbound, input));
    expect(noRow).toBeInstanceOf(ScheduleBindingError);
    expect((noRow as ScheduleBindingError).code).toBe('schedule_not_bound');
    await setRules(unbound, testRules());
    const noBinding = await rejection(
      hold(unbound, input, { refuseOverlap: false, dayLimit: false }),
    );
    expect((noBinding as ScheduleBindingError).code).toBe('schedule_not_bound');
    expect(await holdsOf(unbound.tenantId)).toEqual([]);
  }, 60_000);

  it("a move excludes its own row, is refused onto another hold's buffered span and by maxPerDay", async () => {
    await setRules(t, testRules({ bufferAfterMinutes: 15, maxPerDay: 2, maxDaysAhead: 14 }));
    const h1 = newId();
    // Monday 10 March (EDT): 09:00 to 09:30 and 10:30 to 11:00.
    await hold(t, {
      bookingId: h1,
      startsAt: '2031-03-10T13:00:00.000Z',
      endsAt: '2031-03-10T13:30:00.000Z',
    });
    await hold(t, { startsAt: '2031-03-10T14:30:00.000Z', endsAt: '2031-03-10T15:00:00.000Z' });
    // Moved by 15 minutes, over its own old span: accepted.
    expect(
      await hold(t, {
        bookingId: h1,
        startsAt: '2031-03-10T13:15:00.000Z',
        endsAt: '2031-03-10T13:45:00.000Z',
      }),
    ).toEqual({ written: true });
    // Onto 10:00 to 10:30, whose after-buffer reaches the other hold: refused, times kept.
    expect(
      await hold(t, {
        bookingId: h1,
        startsAt: '2031-03-10T14:00:00.000Z',
        endsAt: '2031-03-10T14:30:00.000Z',
      }),
    ).toEqual({ refused: 'schedule_slot_taken' });
    const moved = (await holdsOf(t.tenantId)).find((h) => h.booking_id === h1);
    expect(moved?.starts_at.toISOString()).toBe('2031-03-10T13:15:00.000Z');
    // Within its full day the move does not count itself.
    expect(
      await hold(t, {
        bookingId: h1,
        startsAt: '2031-03-10T15:30:00.000Z',
        endsAt: '2031-03-10T16:00:00.000Z',
      }),
    ).toEqual({ written: true });
    // Another day's hold moved into the full day: refused.
    const h3 = newId();
    await hold(t, {
      bookingId: h3,
      startsAt: '2031-03-12T13:00:00.000Z',
      endsAt: '2031-03-12T13:30:00.000Z',
    });
    expect(
      await hold(t, {
        bookingId: h3,
        startsAt: '2031-03-10T13:00:00.000Z',
        endsAt: '2031-03-10T13:30:00.000Z',
      }),
    ).toEqual({ refused: 'schedule_day_full' });
    await setRules(t, testRules({ maxDaysAhead: 14 }));
  });

  it('a stored limit the server does not take still refuses: free times and the booking', async () => {
    const own = await scheduleTenant('schlimit');
    await setRules(own, testRules({ maxDaysAhead: 14 }));
    const member = memberOf(own);
    const day = '2031-03-11';
    // 1.5 counts as 1: after one booking the day has no free time.
    await storeDayLimit(own.db, 1.5);
    await bookAs(own, member, `${day}T13:00Z`);
    expect(await slotIds(own, member.store, `${day}T05:00:00Z`)).toEqual([]);
    // 100 counts as 50. With 48 holds that have no record, 49 are there; only the hold's own
    // count sees them.
    await storeDayLimit(own.db, 100);
    for (let n = 0; n < 48; n += 1) {
      await hold(
        own,
        {
          source: 'calendly',
          state: 'confirmed',
          startsAt: `${day}T20:00:00.000Z`,
          endsAt: `${day}T20:30:00.000Z`,
        },
        { refuseOverlap: false, dayLimit: false },
      );
    }
    // The 50th of the day is taken, the 51st is not.
    await bookAs(own, member, `${day}T14:00Z`);
    expect(await slotIds(own, member.store, `${day}T05:00:00Z`)).toContain(`${day}T15:00Z`);
    const full = await rejection(bookAs(own, member, `${day}T15:00Z`));
    expect(full).toBeInstanceOf(ValidationError);
    expect((full as ValidationError).issues).toEqual([
      { path: 'slotId', code: 'schedule_day_full' },
    ]);
  });

  it('maxPerDay counts the local day, Calendly holds included', async () => {
    await setRules(t, testRules({ maxPerDay: 2, maxDaysAhead: 14 }));
    // Tuesday 11 March 21:00 EDT is Wednesday 01:00 UTC: it counts for Tuesday.
    await hold(
      t,
      {
        source: 'calendly',
        state: 'confirmed',
        startsAt: '2031-03-12T01:00:00.000Z',
        endsAt: '2031-03-12T01:30:00.000Z',
      },
      { refuseOverlap: false, dayLimit: false },
    );
    const member = memberOf(t);
    await bookAs(t, member, '2031-03-11T13:00Z');
    // The slot is still offered (the Calendly hold has no record), the hold's count refuses it.
    expect(await slotIds(t, member.store, '2031-03-11T05:00:00Z')).toContain('2031-03-11T14:00Z');
    const full = await rejection(bookAs(t, member, '2031-03-11T14:00Z'));
    expect(full).toBeInstanceOf(ValidationError);
    expect((full as ValidationError).issues).toEqual([
      { path: 'slotId', code: 'schedule_day_full' },
    ]);
    // Wednesday (local) is another day: one slot there is fine.
    await bookAs(t, member, '2031-03-12T15:00Z');
    await setRules(t, testRules({ maxDaysAhead: 14 }));
  });

  it('a member without create gets the store ForbiddenError and leaves no live hold', async () => {
    const member = memberOf(t, { create: false });
    const refused = await rejection(bookAs(t, member, '2031-03-13T13:00Z'));
    expect(refused).toBeInstanceOf(ForbiddenError);
    const mine = (await holdsOf(t.tenantId)).filter((h) => h.created_by === member.actor.userId);
    expect(mine).toHaveLength(1);
    expect(live(mine)).toEqual([]);
    // The time is free for the next caller.
    expect(await slotIds(t, sys.store, '2031-03-13T04:00:00Z')).toContain('2031-03-13T13:00Z');
    await bookAs(t, memberOf(t), '2031-03-13T13:00Z');
  });

  it('a slot that is not offered: schedule_slot_unavailable', async () => {
    for (const slotId of ['2031-03-08T14:00Z', 'not-a-slot', '2031-03-03T14:10Z']) {
      const refused = await rejection(bookAs(t, memberOf(t), slotId));
      expect(refused).toBeInstanceOf(ValidationError);
      expect((refused as ValidationError).issues).toEqual([
        { path: 'slotId', code: 'schedule_slot_unavailable' },
      ]);
    }
  });

  it('the same span in two tenants is booked in both', async () => {
    const other = await scheduleTenant('schtwo');
    await setRules(other, testRules({ maxDaysAhead: 14 }));
    const otherSys = await scheduleRecords(other.tenantId);
    const here = await bookAs(t, system(), '2031-03-14T13:30Z');
    const there = await bookAs(
      other,
      { store: otherSys.store, actor: systemActor },
      '2031-03-14T13:30Z',
    );
    expect(here.id).not.toBe(there.id);
    expect(live(await holdsOf(other.tenantId))).toHaveLength(1);
  }, 60_000);
});

describe('KS2', () => {
  it('KS2: 100 concurrent books of 10 slots give 10 bookings and no overlap', async () => {
    const k = await scheduleTenant('schks2');
    await setRules(
      k,
      testRules(
        { bufferBeforeMinutes: 0, bufferAfterMinutes: 0, maxPerDay: null },
        { open: '09:00', close: '14:00' },
      ),
    );
    const ks = await scheduleRecords(k.tenantId);
    const who: Who = { store: ks.store, actor: systemActor };
    const slots = await slotIds(k, ks.store, '2031-03-05T05:00:00Z');
    expect(slots).toHaveLength(10);
    const settings = await readScheduleSettings(k.db);
    // Started together, every call through `getTenantDb`'s pool (k.db).
    const results = await Promise.allSettled(
      Array.from({ length: 100 }, (_, i) =>
        bookSlot({
          db: k.db,
          store: who.store,
          bindings: ks.bindings,
          settings,
          actor: who.actor,
          now: NOW,
          calendarBusy: [],
          slotId: slots[i % 10] as string,
          customer,
          title: `Call ${i}`,
          commandId: newId(),
          source: 'ai',
        }),
      ),
    );
    const booked = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    expect(booked).toHaveLength(10);
    const f = ks.bindings.schedule_booking.fields;
    expect(new Set(booked.map((r) => r.values[f.starts_at])).size).toBe(10);
    for (const r of results) {
      if (r.status === 'fulfilled') continue;
      const e = r.reason as unknown;
      const ok =
        e instanceof ScheduleSlotTakenError ||
        (e instanceof ValidationError && e.issues[0]?.code === 'schedule_slot_unavailable');
      if (!ok) throw e;
    }
    const records = await upcomingBookings({
      store: ks.store,
      bindings: ks.bindings,
      now: NOW,
      limit: 200,
    });
    expect(records).toHaveLength(10);
    const holds = live(await holdsOf(k.tenantId));
    expect(holds).toHaveLength(10);
    expect(holds.every((h) => h.state === 'confirmed')).toBe(true);
    for (const a of holds) {
      for (const b of holds) {
        if (a === b) continue;
        expect(a.starts_at < b.ends_at && b.starts_at < a.ends_at).toBe(false);
      }
    }
    expect(new Set(holds.map((h) => h.booking_id))).toEqual(new Set(booked.map((r) => r.id)));
  }, 120_000);
});
