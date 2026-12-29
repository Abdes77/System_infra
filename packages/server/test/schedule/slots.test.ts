// Free slots (step TSCHS05; design part 37 M3 and 4; Q37.35): `scheduleSlots` follows the
// tenant's meeting rules and time zone, a held or confirmed booking blocks its span and its
// buffers while a cancelled one does not, and `days` bounds the answer.
import { schemas } from '@erp/api-contract';
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ScheduleBindings } from '../../src/schedule/binding.ts';
import { type ScheduleRecords, scheduleRecords } from '../../src/schedule/records.ts';
import { readScheduleSettings } from '../../src/schedule/settings.ts';
import { scheduleRulesOf, scheduleSlots } from '../../src/schedule/slots.ts';
import { type ScheduleTenant, scheduleTenant, setRules, testRules } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let t: ScheduleTenant;
let sys: ScheduleRecords;
let bindings: ScheduleBindings;

// Monday 3 March 2031, 07:00 in New York (EST, UTC-5); the clocks go forward on Sunday 9 March.
const NOW = new Date('2031-03-03T12:00:00Z');
const ids = (slots: { id: string }[]) => slots.map((s) => s.id);

beforeAll(async () => {
  t = await scheduleTenant('schslot');
  sys = await scheduleRecords(t.tenantId);
  bindings = sys.bindings;
}, 60_000);

async function slots(input: { from?: Date; days?: number; now?: Date } = {}) {
  const settings = await readScheduleSettings(t.db);
  return scheduleSlots({
    store: sys.store,
    bindings,
    settings,
    now: input.now ?? NOW,
    calendarBusy: [],
    ...(input.from ? { from: input.from } : {}),
    ...(input.days !== undefined ? { days: input.days } : {}),
  });
}

async function booking(startsAt: string, endsAt: string, status: string) {
  const f = bindings.schedule_booking.fields;
  return sys.store.create(bindings.schedule_booking.typeId, {
    id: newId(),
    values: {
      [f.title]: 'Intro call',
      [f.starts_at]: startsAt,
      [f.ends_at]: endsAt,
      [f.status]: status,
      [f.customer_name]: 'Ada',
      [f.source]: 'manual',
    },
  });
}

describe('scheduleRulesOf', () => {
  it('maps the settings onto the rules of @erp/scheduling, without holidays, travel or window', () => {
    const rules = scheduleRulesOf({
      rules: schemas.scheduleRulesSchema.parse(
        testRules({ bufferBeforeMinutes: 5, bufferAfterMinutes: 15, maxPerDay: 3 }),
      ),
    });
    expect(rules).toMatchObject({
      meetingMinutes: 30,
      occupiedMinutes: 30,
      stepMinutes: 30,
      bufferBeforeMinutes: 5,
      bufferAfterMinutes: 15,
      minLeadHours: 0,
      maxDaysAhead: 7,
      maxPerDay: 3,
      arrivalWindowMinutes: null,
      travel: null,
    });
    expect(rules.meetingHours('2031-03-03')).toEqual([{ open: '09:00', close: '12:00' }]);
    expect(rules.meetingHours('2031-03-08')).toEqual([]);
    // 4 July is a US federal holiday: no holiday applies here.
    expect(rules.meetingHours('2031-07-04')).toEqual([{ open: '09:00', close: '12:00' }]);
  });
});

describe('scheduleSlots', () => {
  it('follows the settings and the time zone, across the change to daylight saving time', async () => {
    await setRules(t, testRules());
    const all = await slots();
    // Monday 09:00 to 12:00 EST is 14:00 to 17:00 UTC: six 30-minute slots.
    expect(ids(all).filter((id) => id.startsWith('2031-03-03'))).toEqual([
      '2031-03-03T14:00Z',
      '2031-03-03T14:30Z',
      '2031-03-03T15:00Z',
      '2031-03-03T15:30Z',
      '2031-03-03T16:00Z',
      '2031-03-03T16:30Z',
    ]);
    expect(all[0]).toEqual({
      id: '2031-03-03T14:00Z',
      startsAt: '2031-03-03T14:00:00.000Z',
      endsAt: '2031-03-03T14:30:00.000Z',
    });
    // No slot on the weekend; after the change (EDT, UTC-4) 09:00 is 13:00 UTC.
    expect(ids(all).some((id) => id.startsWith('2031-03-08') || id.startsWith('2031-03-09'))).toBe(
      false,
    );
    expect(ids(all).filter((id) => id.startsWith('2031-03-10'))[0]).toBe('2031-03-10T13:00Z');
    // Five weekdays of the first week and the Monday a week later (maxDaysAhead 7): 36 slots.
    expect(all).toHaveLength(36);

    // Other rules, another zone: 60 minutes every 60 minutes, 10:00 to 12:00 in Berlin (CET),
    // asked at 06:00 there.
    const early = new Date('2031-03-03T05:00:00Z');
    await setRules(
      t,
      testRules(
        { timeZone: 'Europe/Berlin', meetingMinutes: 60, slotStepMinutes: 60 },
        { open: '10:00', close: '12:00' },
      ),
    );
    expect(ids(await slots({ now: early, days: 2 }))).toEqual([
      '2031-03-03T09:00Z',
      '2031-03-03T10:00Z',
      '2031-03-04T09:00Z',
      '2031-03-04T10:00Z',
    ]);
    // The lead time: 5 hours from 05:00 UTC leaves Monday's 11:00 (10:00 UTC) only.
    await setRules(
      t,
      testRules(
        { timeZone: 'Europe/Berlin', meetingMinutes: 60, slotStepMinutes: 60, minLeadHours: 5 },
        { open: '10:00', close: '12:00' },
      ),
    );
    expect(ids(await slots({ now: early, days: 1 }))).toEqual(['2031-03-03T10:00Z']);
  });

  it('a confirmed or held booking blocks its span and buffers, a cancelled one does not', async () => {
    await setRules(t, testRules({ bufferAfterMinutes: 30 }));
    const day = { from: new Date('2031-03-05T05:00:00Z'), days: 1 };
    expect(await slots(day)).toHaveLength(6);
    // Wednesday 10:00 to 10:30 EST: busy 15:00 to 16:00 UTC with its after-buffer. A slot is free
    // when its own buffered span (its end plus 30) stays clear of it.
    const b = await booking('2031-03-05T15:00:00.000Z', '2031-03-05T15:30:00.000Z', 'confirmed');
    expect(ids(await slots(day))).toEqual([
      '2031-03-05T14:00Z',
      '2031-03-05T16:00Z',
      '2031-03-05T16:30Z',
    ]);
    const f = bindings.schedule_booking.fields;
    const typeId = bindings.schedule_booking.typeId;
    await sys.store.update(typeId, b.id, {
      expectedVersion: b.version,
      values: { [f.status]: 'cancelled' },
    });
    expect(await slots(day)).toHaveLength(6);
    // A held booking holds time too; the before-buffer widens it on the other side.
    await setRules(t, testRules({ bufferBeforeMinutes: 30 }));
    await booking('2031-03-05T15:00:00.000Z', '2031-03-05T15:30:00.000Z', 'held');
    expect(ids(await slots(day))).toEqual([
      '2031-03-05T14:00Z',
      '2031-03-05T16:00Z',
      '2031-03-05T16:30Z',
    ]);
  });

  it('days bounds the answer, from the local date of from', async () => {
    await setRules(t, testRules());
    const one = await slots({ from: new Date('2031-03-06T00:00:00Z'), days: 1 });
    // From midnight UTC, which is Wednesday evening in New York: Wednesday's local slots are
    // before `from`, so the one local day is Wednesday's rest (none).
    expect(one).toEqual([]);
    const thursday = await slots({ from: new Date('2031-03-06T05:00:00Z'), days: 1 });
    expect(ids(thursday)).toHaveLength(6);
    expect(ids(thursday).every((id) => id.startsWith('2031-03-06'))).toBe(true);
    const two = await slots({ from: new Date('2031-03-06T05:00:00Z'), days: 2 });
    expect(ids(two)).toHaveLength(12);
    expect(ids(two).at(-1)).toBe('2031-03-07T16:30Z');
    // A later `from` within a day starts at it.
    const later = await slots({ from: new Date('2031-03-06T16:00:00Z'), days: 1 });
    expect(ids(later)).toEqual(['2031-03-06T16:00Z', '2031-03-06T16:30Z']);
    const refused = await slots({ days: 0 }).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as ValidationError).issues).toEqual([{ path: 'days', code: 'too_small' }]);
  });
});
