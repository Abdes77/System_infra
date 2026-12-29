// The bookings of a caller (step TSCH2S05a; autobuild/SPEC.md Q37.53, Q37.55, Q37.58): for whom
// the system booked is kept on the hold; a caller has at most one live future booking, checked
// under the booking lock, also when its calls run at the same moment; `callerBookings` lists it,
// re-checked by the store; bookings without a caller, other callers and other tenants are
// untouched; no key reaches an audit row or an event.
import { createHash } from 'node:crypto';
import { type Actor, AUDIT_LOG_SOURCE, OUTBOX_SOURCE, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { RecordRow, RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type BookSlotInput,
  bookSlot,
  callerBookings,
  cancelBooking,
  ScheduleSlotTakenError,
  upcomingBookings,
} from '../../src/schedule/book.ts';
import { type HoldCaller, writeHold } from '../../src/schedule/holds.ts';
import { type ScheduleRecords, scheduleRecords } from '../../src/schedule/records.ts';
import { readScheduleSettings, type ScheduleSettings } from '../../src/schedule/settings.ts';
import { scheduleSlots } from '../../src/schedule/slots.ts';
import {
  asMigrator,
  holdsOf,
  inChange,
  memberOf,
  type ScheduleTenant,
  scheduleTenant,
  setRules,
  testRules,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// Monday 3 March 2031, 07:00 in New York.
const NOW = new Date('2031-03-03T12:00:00Z');
const DAY = 86_400_000;
const systemActor: Actor = { userId: null, staffId: null, requestId: 'schedule' };

interface Side {
  t: ScheduleTenant;
  sys: ScheduleRecords;
  settings: ScheduleSettings;
  /** Free slots nobody took yet; each case takes its own. */
  free: string[];
}
let a: Side;
let b: Side;

async function sideOf(prefix: string): Promise<Side> {
  const t = await scheduleTenant(prefix);
  await setRules(t, testRules({ maxDaysAhead: 14 }));
  const sys = await scheduleRecords(t.tenantId);
  const settings = await readScheduleSettings(t.db);
  const slots = await scheduleSlots({
    store: sys.store,
    bindings: sys.bindings,
    settings,
    now: NOW,
    calendarBusy: [],
  });
  return { t, sys, settings, free: slots.map((s) => s.id) };
}

beforeAll(async () => {
  a = await sideOf('schcalla');
  b = await sideOf('schcallb');
}, 60_000);

const keys: string[] = [];
const kept = (caller: HoldCaller): HoldCaller => {
  keys.push(caller.key);
  return caller;
};
const lead = () => kept({ kind: 'inbox_lead', key: newId() });
const visitor = () =>
  kept({ kind: 'website_visitor', key: createHash('sha256').update(newId()).digest('hex') });

const nextSlot = (side: Side): string => {
  const id = side.free.shift();
  if (id === undefined) throw new Error('no free slot left');
  return id;
};

function book(side: Side, over: Partial<BookSlotInput> = {}): Promise<RecordRow> {
  return bookSlot({
    db: side.t.db,
    store: side.sys.store,
    bindings: side.sys.bindings,
    settings: side.settings,
    actor: systemActor,
    now: NOW,
    calendarBusy: [],
    slotId: over.slotId ?? nextSlot(side),
    customer: { name: 'Ada Lovelace' },
    title: 'Intro call',
    commandId: newId(),
    source: 'ai',
    ...over,
  });
}

const cancel = (side: Side, bookingId: string) =>
  cancelBooking({
    db: side.t.db,
    store: side.sys.store,
    bindings: side.sys.bindings,
    actor: systemActor,
    bookingId,
  });

async function listed(
  side: Side,
  caller: HoldCaller,
  { now = NOW, store = side.sys.store }: { now?: Date; store?: RecordStore } = {},
): Promise<string[]> {
  const rows = await callerBookings({
    db: side.t.db,
    store,
    bindings: side.sys.bindings,
    caller,
    now,
  });
  return rows.map((r) => r.id);
}

const holdsFor = async (side: Side, caller: HoldCaller) =>
  (await holdsOf(side.t.tenantId)).filter(
    (h) => h.caller_kind === caller.kind && h.caller_key === caller.key,
  );
const recordIds = async (side: Side) =>
  (
    await upcomingBookings({
      store: side.sys.store,
      bindings: side.sys.bindings,
      now: NOW,
      limit: 200,
    })
  ).map((r) => r.id);

const callerBooked = {
  code: 'VALIDATION',
  issues: [{ path: 'slotId', code: 'schedule_caller_booked' }],
};
const isCallerBooked = (e: unknown) =>
  e instanceof ValidationError && e.issues[0]?.code === 'schedule_caller_booked';

/**
 * `store` whose first `n` answers of `list` (the slot check of `bookSlot`) are given only when all
 * `n` are read: every one of `n` calls has then passed its slot check before any takes the lock.
 */
function together(store: RecordStore, n: number): RecordStore {
  let read = 0;
  let open = () => {};
  const all = new Promise<void>((resolve) => {
    open = resolve;
  });
  return {
    ...store,
    list: async (q) => {
      const page = await store.list(q);
      read += 1;
      if (read === n) open();
      await all;
      return page;
    },
  };
}

describe('a booking of a caller', () => {
  it('keeps kind and key on the hold, and callerBookings lists it until it is cancelled or past', async () => {
    for (const caller of [lead(), visitor()]) {
      const record = await book(a, { caller });
      expect(await holdsFor(a, caller)).toMatchObject([
        { booking_id: record.id, state: 'confirmed', created_by: null },
      ]);
      const rows = await callerBookings({
        db: a.t.db,
        store: a.sys.store,
        bindings: a.sys.bindings,
        caller,
        now: NOW,
      });
      expect(rows.map((r) => [r.id, r.values])).toEqual([[record.id, record.values]]);

      const [hold] = await holdsFor(a, caller);
      if (!hold) throw new Error('no hold');
      const endsAt = hold.ends_at.getTime();
      expect(await listed(a, caller, { now: new Date(endsAt - 1) })).toEqual([record.id]);
      expect(await listed(a, caller, { now: new Date(endsAt) })).toEqual([]);

      await cancel(a, record.id);
      expect(await listed(a, caller)).toEqual([]);
    }
  });

  it('a second one on another slot is refused and writes nothing; after a cancel the caller books again', async () => {
    const caller = lead();
    const first = await book(a, { caller });
    const holds = await holdsOf(a.t.tenantId);
    const records = await recordIds(a);
    const slotId = nextSlot(a);
    await expect(book(a, { caller, slotId })).rejects.toMatchObject(callerBooked);
    expect(await holdsOf(a.t.tenantId)).toEqual(holds);
    expect(await recordIds(a)).toEqual(records);

    await cancel(a, first.id);
    const second = await book(a, { caller, slotId });
    expect(await listed(a, caller)).toEqual([second.id]);
  });

  it('a past booking does not stop the next one', async () => {
    const caller = visitor();
    const first = await book(a, { caller });
    const [hold] = await holdsFor(a, caller);
    if (!hold) throw new Error('no hold');
    const later = new Date(hold.ends_at.getTime());
    const slotId = a.free.pop() as string;
    const second = await book(a, { caller, slotId, now: later });
    expect(await listed(a, caller, { now: later })).toEqual([second.id]);
    expect(await listed(a, caller)).toEqual([first.id, second.id]);
  });

  it('a repeated commandId answers the first booking, also when both calls run at once', async () => {
    const caller = lead();
    const command = { caller, commandId: newId(), slotId: nextSlot(a) };
    const store = together(a.sys.store, 2);
    const [one, two] = await Promise.all([
      book(a, { ...command, store }),
      book(a, { ...command, store }),
    ]);
    expect(two.id).toBe(one.id);
    expect((await book(a, command)).id).toBe(one.id);
    expect(await holdsFor(a, caller)).toHaveLength(1);
  });

  it('a move through writeHold keeps the caller', async () => {
    const caller = lead();
    const record = await book(a, { caller });
    const startsAt = new Date(NOW.getTime() + 60 * DAY);
    const moved = await inChange(a.t.db, (tx) =>
      writeHold(
        tx,
        {
          bookingId: record.id,
          typeId: a.sys.bindings.schedule_booking.typeId,
          startsAt,
          endsAt: new Date(startsAt.getTime() + 1_800_000),
          state: 'confirmed',
          source: 'ai',
          caller,
        },
        {
          rules: a.settings.rules,
          refuseOverlap: true,
          dayLimit: true,
          callerLimit: { now: NOW },
        },
      ),
    );
    expect(moved).toEqual({ written: true });
    expect(await holdsFor(a, caller)).toMatchObject([
      { booking_id: record.id, starts_at: startsAt },
    ]);
  });

  it('only the system books for a caller: with a user it is a TypeError and writes nothing', async () => {
    const caller = lead();
    const member = memberOf(a.t);
    await expect(
      book(a, { caller, store: member.store, actor: member.actor, source: 'manual' }),
    ).rejects.toThrow(TypeError);
    expect(await holdsFor(a, caller)).toEqual([]);
  });
});

describe('concurrent calls', () => {
  it('10 concurrent books of one caller on 10 free slots give one booking and one hold', async () => {
    const caller = lead();
    const before = new Set(await recordIds(a));
    const store = together(a.sys.store, 10);
    const slots = Array.from({ length: 10 }, () => nextSlot(a));
    expect(new Set(slots).size).toBe(10);
    const results = await Promise.allSettled(
      slots.map((slotId) => book(a, { caller, slotId, store })),
    );
    const booked = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value.id] : []));
    expect(booked).toHaveLength(1);
    for (const r of results) {
      if (r.status === 'rejected' && !isCallerBooked(r.reason)) throw r.reason;
    }
    expect(await holdsFor(a, caller)).toMatchObject([
      { booking_id: booked[0], state: 'confirmed' },
    ]);
    expect((await recordIds(a)).filter((id) => !before.has(id))).toEqual(booked);
    expect(await listed(a, caller)).toEqual(booked);
  });

  it('a lead and a visitor on one slot: one books, the other gets schedule_slot_taken', async () => {
    const callers = [lead(), visitor()];
    const store = together(a.sys.store, 2);
    const slotId = nextSlot(a);
    const results = await Promise.allSettled(
      callers.map((caller) => book(a, { caller, slotId, store })),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const lost = results.findIndex((r) => r.status === 'rejected');
    expect((results[lost] as PromiseRejectedResult).reason).toBeInstanceOf(ScheduleSlotTakenError);
    expect(await holdsFor(a, callers[lost] as HoldCaller)).toEqual([]);
  });
});

describe('outside the rule', () => {
  it('bookings without a caller are not limited and are never listed', async () => {
    const caller = lead();
    const member = memberOf(a.t);
    const own = { store: member.store, actor: member.actor, source: 'manual' as const };
    const made = [await book(a, own), await book(a, own), await book(a), await book(a)];
    const holds = (await holdsOf(a.t.tenantId)).filter((h) =>
      made.some((r) => r.id === h.booking_id),
    );
    expect(holds.map((h) => [h.state, h.caller_kind, h.caller_key])).toEqual(
      made.map(() => ['confirmed', null, null]),
    );
    // The lead has only manual bookings.
    expect(await listed(a, caller)).toEqual([]);
    const booked = await book(a, { caller });
    expect(await listed(a, caller)).toEqual([booked.id]);
  });

  it('another caller and another tenant are unaffected, and neither sees the booking', async () => {
    const caller = lead();
    const inA = await book(a, { caller });
    expect(await listed(b, caller)).toEqual([]);
    // The other tenant's store with this tenant's holds reads nothing either.
    expect(await listed(a, caller, { store: b.sys.store })).toEqual([]);
    const inB = await book(b, { caller });
    expect(await listed(a, caller)).toEqual([inA.id]);
    expect(await listed(b, caller)).toEqual([inB.id]);

    const other = lead();
    expect(await listed(a, other)).toEqual([]);
    const ofOther = await book(a, { caller: other });
    expect(await listed(a, other)).toEqual([ofOther.id]);
    // Kind and key are matched together.
    expect(await listed(a, { kind: 'website_visitor', key: caller.key })).toEqual([]);
  });

  it('a record the store cannot read, or whose status is cancelled, is left out', async () => {
    const caller = visitor();
    const record = await book(a, { caller });
    const blind = memberOf(a.t, { read: false });
    expect(await listed(a, caller, { store: blind.store })).toEqual([]);
    // Cancelled in the record alone: the hold is still live until the sweep.
    const b1 = a.sys.bindings.schedule_booking;
    await a.sys.store.update(b1.typeId, record.id, {
      expectedVersion: record.version,
      values: { [b1.fields.status]: 'cancelled' },
    });
    expect(await holdsFor(a, caller)).toMatchObject([{ state: 'confirmed' }]);
    expect(await listed(a, caller)).toEqual([]);
  });
});

it('the audit of schedule.book names the kind; no audit row or event holds a key', async () => {
  const leadCaller = lead();
  const visitorCaller = visitor();
  const byKind = [
    ['inbox_lead', (await book(a, { caller: leadCaller })).id],
    ['website_visitor', (await book(a, { caller: visitorCaller })).id],
    [null, (await book(a)).id],
  ] as const;
  for (const side of [a, b]) {
    const rows = await asMigrator<{ t: string }>(
      side.t.tenantId,
      `select row_to_json(x)::text as t from ${AUDIT_LOG_SOURCE} x
       union all select row_to_json(o)::text from ${OUTBOX_SOURCE} o`,
    );
    expect(rows.length).toBeGreaterThan(0);
    const text = rows.map((r) => r.t).join('\n');
    expect(keys.filter((key) => text.includes(key))).toEqual([]);
  }
  for (const [kind, id] of byKind) {
    const rows = await asMigrator<{ detail: Record<string, unknown> }>(
      a.t.tenantId,
      `select x.detail from ${AUDIT_LOG_SOURCE} x
        where x.action = 'schedule.book' and x.object_id = $1`,
      [id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.detail.callerKind ?? null).toBe(kind);
  }
});
