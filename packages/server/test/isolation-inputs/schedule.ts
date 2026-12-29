// Isolation inputs of the schedule's procedures (TSCHS09; docs/design/part-37.md 4 and 5). The
// world binds each tenant's schedule, saves `SCHEDULE_WORLD_RULES` (a free slot every 30 minutes
// of every day), books one meeting of the owner through `schedule.book` (`scheduleBookingId`) and
// adds a `calendly` connection (`scheduleCalendlyConnectionId`, its token sealed, not linked).
//
// `schedule.cancel` swaps in B's booking id: A's store cannot read it, `NOT_FOUND`, nothing of B
// changed. `schedule.calendly.connect` swaps in B's connection id: it is not a connection of A,
// `NOT_FOUND` before any call. The valid calls of the Calendly procedures talk to the fake of
// Calendly's API behind the real gate (`startCalendlyFake`), started by `prepare` for that one
// test and closed when it finishes: `connect` disconnects A first (a link a case made), the valid
// `disconnect` links A first, so it deletes a real subscription. `schedule.book` takes a slot
// `schedule.slots` offers right before the call (`prepare`), with a new `commandId` each call.
// `schedule.settings.set` saves the world's rules again at the version read before every call.
//
// `schedule.calendars.connect` swaps in B's Google connection id (`scheduleCalendarConnectionId`):
// `NOT_FOUND`, nothing linked. `schedule.calendars.choose` swaps in the id of B's calendar, which
// is none of A's. The valid calls of `list`, `choose` and `disconnect` talk to the fake calendars
// behind the real gate, started by `prepare` for that one test: it signs A's connection in, links
// it through `connect`, and lists A's calendar alone at the fake.

import type { schemas } from '@erp/api-contract';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { onTestFinished } from 'vitest';
import { storeTokens } from '../../src/connectors/index.ts';
import { GOOGLE_TOKEN, startCalendarFake } from '../schedule/calendar-fake.ts';
import { startCalendlyFake } from '../schedule/calendly-support.ts';
import type { PrepareCall, ProcedureInputs, TenantIds } from './types.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The meeting rules of the world: 30-minute meetings every 30 minutes, every day, in UTC. */
export const SCHEDULE_WORLD_RULES: schemas.ScheduleRulesInput = {
  timeZone: 'UTC',
  weekly: {
    monday: [{ open: '00:00', close: '23:30' }],
    tuesday: [{ open: '00:00', close: '23:30' }],
    wednesday: [{ open: '00:00', close: '23:30' }],
    thursday: [{ open: '00:00', close: '23:30' }],
    friday: [{ open: '00:00', close: '23:30' }],
    saturday: [{ open: '00:00', close: '23:30' }],
    sunday: [{ open: '00:00', close: '23:30' }],
  },
  meetingMinutes: 30,
  slotStepMinutes: 30,
  bufferBeforeMinutes: 0,
  bufferAfterMinutes: 0,
  minLeadHours: 0,
  // The attacks on the booking callers (isolation/schedule.test.ts) look up to 28 days ahead.
  maxDaysAhead: 30,
  maxPerDay: null,
};

/** Starts the fake of Calendly's API (it takes the gate) and closes it when the test finishes. */
async function calendlyFakeForThisTest(): Promise<void> {
  const fake = await startCalendlyFake();
  onTestFinished(() => fake.close());
}

/**
 * Links the tenant's Google connection through `schedule.calendars.connect` and signs it in, its
 * calendar at the fake for this one test.
 */
async function linkedCalendar(call: PrepareCall, ids: TenantIds): Promise<void> {
  const fake = await startCalendarFake();
  onTestFinished(() => fake.close());
  fake.google.calendars.set(ids.scheduleCalendarId, {
    summary: 'Meetings',
    accessRole: 'owner',
    timeZone: 'UTC',
    events: [],
  });
  const connectionId = ids.scheduleCalendarConnectionId;
  const res = await call('schedule.calendars.connect', { connectionId });
  if (res.status !== 200) throw new Error(`schedule.calendars.connect answered ${res.status}`);
  const actor = { userId: null, staffId: null, requestId: 'k1-schedule-calendars' };
  await storeTokens(getTenantDb(ids.tenantId), actor, {
    connectionId,
    flow: 'code',
    kind: 'connect',
    tokens: {
      accessToken: GOOGLE_TOKEN,
      expiresAt: new Date(Date.now() + 86_400_000),
      scopes: ['calendar'],
    },
  });
}

/**
 * What the suite asks `schedule.slots` for: the free slots of one day, 7 to 13 days ahead, another
 * day at every call. Never today's: the first slot offered from now on may start (at the next :00
 * or :30) while the file still runs, and a meeting that has started is no longer upcoming, nor its
 * slot free. Days 3 to 6 are those of the cases of isolation/schedule.test.ts. Another day each
 * time because of the self-test's `policy` leak: every tenant then sees the meetings of all, and
 * with all of them on one day there was no slot left, the world failed, and the cases of its file
 * were skipped instead of naming the leak. From midnight: a search of one day ends with the day of
 * its `from`, so one from this time of day found hardly a slot in the evening.
 */
export function slotsAhead(now = Date.now()): { from: string; days: number } {
  const day = Math.floor(now / DAY_MS) + 7 + Math.floor(Math.random() * 7);
  return { from: new Date(day * DAY_MS).toISOString(), days: 1 };
}

/** One of the slots offered and the one after it, picked at random for the same reason. */
export function pickSlots<S>(slots: readonly S[]): [S | undefined, S | undefined] {
  const at = Math.floor(Math.random() * Math.max(1, slots.length - 1));
  return [slots[at], slots[at + 1]];
}

/** A slot `schedule.slots` offers the caller (`slotsAhead`). */
async function freeSlot(call: PrepareCall): Promise<string> {
  const res = (await call('schedule.slots', slotsAhead())) as { status: number; data?: unknown };
  const [slot] = pickSlots((res.data as { slots?: { id: string }[] } | undefined)?.slots ?? []);
  if (res.status !== 200 || !slot) {
    throw new Error(`schedule.slots answered ${res.status} without a free slot`);
  }
  return slot.id;
}

export const procedures: ProcedureInputs = {
  'schedule.settings.get': { input: () => undefined, swap: {} },
  'schedule.settings.set': {
    input: (t) => ({ rules: SCHEDULE_WORLD_RULES, expectedVersion: t.scheduleSettingsVersion }),
    swap: {},
  },
  // Binds A's schedule again to its published booking type.
  'schedule.settings.bind': { input: () => undefined, swap: {} },
  'schedule.calendly.connect': {
    input: (t) => ({ connectionId: t.scheduleCalendlyConnectionId }),
    swap: { scheduleCalendlyConnectionId: 'scheduleCalendlyConnectionId' },
    prepare: async (call) => {
      await calendlyFakeForThisTest();
      const res = await call('schedule.calendly.disconnect');
      if (res.status !== 200)
        throw new Error(`schedule.calendly.disconnect answered ${res.status}`);
    },
  },
  'schedule.calendly.disconnect': {
    input: () => undefined,
    swap: {},
    prepare: async (call, ids) => {
      await calendlyFakeForThisTest();
      const res = await call('schedule.calendly.connect', {
        connectionId: ids.scheduleCalendlyConnectionId,
      });
      // 409: A is linked already (a case before linked it).
      if (res.status !== 200 && res.status !== 409) {
        throw new Error(`schedule.calendly.connect answered ${res.status}`);
      }
    },
  },
  'schedule.calendars.list': { input: () => undefined, swap: {}, prepare: linkedCalendar },
  'schedule.calendars.connect': {
    input: (t) => ({ connectionId: t.scheduleCalendarConnectionId }),
    swap: { scheduleCalendarConnectionId: 'scheduleCalendarConnectionId' },
  },
  'schedule.calendars.choose': {
    input: (t) => ({ calendarId: t.scheduleCalendarId }),
    swap: { scheduleCalendarId: 'scheduleCalendarId' },
    prepare: linkedCalendar,
  },
  'schedule.calendars.disconnect': { input: () => undefined, swap: {}, prepare: linkedCalendar },
  'schedule.slots': { input: () => ({ days: 7 }), swap: {} },
  'schedule.book': {
    input: (t) => ({
      slotId: t.scheduleSlotId,
      title: 'A meeting from the isolation suite',
      customer: { name: 'Isolation customer', email: 'customer@example.test' },
      commandId: newId(),
    }),
    swap: {},
    prepare: async (call, ids) => {
      ids.scheduleSlotId = await freeSlot(call);
    },
  },
  'schedule.cancel': {
    input: (t) => ({ bookingId: t.scheduleBookingId }),
    swap: { scheduleBookingId: 'scheduleBookingId' },
  },
  'schedule.bookings.upcoming': { input: () => ({ limit: 10 }), swap: {} },
};
