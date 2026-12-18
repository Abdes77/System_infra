// Daylight saving cases of the availability engine (KS1): the two changes of a year in
// Europe/Stockholm (last Sunday of March, 02:00 -> 03:00; last Sunday of October, 03:00 -> 02:00)
// and America/New_York (second Sunday of March, 02:00 -> 03:00; first Sunday of November,
// 02:00 -> 01:00), in 2026. Every expected id was worked out by hand from the zone's offsets.
import { describe, expect, it } from 'vitest';

import {
  findSlot,
  freeSlots,
  localMoment,
  parseSlotId,
  type SchedulingValues,
  type Slot,
  type SlotSearch,
  slotIdOf,
  slotRules,
} from '../src/index.ts';
import { DEFAULTS, sameHoursOn } from './defaults.ts';

const STOCKHOLM = 'Europe/Stockholm';
const NEW_YORK = 'America/New_York';
const EVERY_DAY = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

/** A search with meetings every day, no holidays and no buffers. */
function search(
  timeZone: string,
  now: string,
  overrides: Partial<SchedulingValues> = {},
): SlotSearch {
  const values: SchedulingValues = {
    ...DEFAULTS,
    'hours.us_federal_holidays': false,
    'scheduling.buffer_after_minutes': 0,
    ...overrides,
  };
  return {
    rules: slotRules(values, { zip: null }),
    timeZone,
    now: new Date(now),
    busy: [],
    bookingsPerDay: new Map(),
  };
}

/** One 60-minute meeting at 09:00 local every day. */
const nineOClock = (timeZone: string, now: string) =>
  search(timeZone, now, { 'hours.weekly': sameHoursOn(EVERY_DAY, '09:00', '10:00') });

/** 30-minute meetings from `open` to `close` local on every day. */
const halfHours = (timeZone: string, now: string, open: string, close: string) =>
  search(timeZone, now, {
    'scheduling.slot_minutes': 30,
    'hours.weekly': sameHoursOn(EVERY_DAY, open, close),
  });

const idOn = (slots: readonly Slot[], date: string) =>
  slots.filter((slot) => slot.date === date).map((slot) => slot.id);

const onDay = (slots: readonly Slot[], date: string) => slots.filter((slot) => slot.date === date);

describe('09:00 stays 09:00 local across a change', () => {
  it('Europe/Stockholm, spring forward on Sunday 29 March 2026', () => {
    const found = freeSlots(nineOClock(STOCKHOLM, '2026-03-25T12:00:00.000Z'));
    expect(idOn(found, '2026-03-28')).toEqual(['2026-03-28T08:00Z']); // 09:00 CET, UTC+1
    expect(idOn(found, '2026-03-29')).toEqual(['2026-03-29T07:00Z']); // 09:00 CEST, UTC+2
    expect(idOn(found, '2026-03-30')).toEqual(['2026-03-30T07:00Z']); // the day after
    for (const slot of found)
      expect(localMoment(new Date(slot.start), STOCKHOLM).time).toBe('09:00');
  });

  it('Europe/Stockholm, fall back on Sunday 25 October 2026', () => {
    const found = freeSlots(nineOClock(STOCKHOLM, '2026-10-21T12:00:00.000Z'));
    expect(idOn(found, '2026-10-24')).toEqual(['2026-10-24T07:00Z']); // 09:00 CEST, UTC+2
    expect(idOn(found, '2026-10-25')).toEqual(['2026-10-25T08:00Z']); // 09:00 CET, UTC+1
    expect(idOn(found, '2026-10-26')).toEqual(['2026-10-26T08:00Z']); // the day after
    for (const slot of found)
      expect(localMoment(new Date(slot.start), STOCKHOLM).time).toBe('09:00');
  });

  it('America/New_York, spring forward on Sunday 8 March 2026', () => {
    const found = freeSlots(nineOClock(NEW_YORK, '2026-03-04T12:00:00.000Z'));
    expect(idOn(found, '2026-03-07')).toEqual(['2026-03-07T14:00Z']); // 09:00 EST, UTC-5
    expect(idOn(found, '2026-03-08')).toEqual(['2026-03-08T13:00Z']); // 09:00 EDT, UTC-4
    expect(idOn(found, '2026-03-09')).toEqual(['2026-03-09T13:00Z']); // the day after
    for (const slot of found)
      expect(localMoment(new Date(slot.start), NEW_YORK).time).toBe('09:00');
  });

  it('America/New_York, fall back on Sunday 1 November 2026', () => {
    const found = freeSlots(nineOClock(NEW_YORK, '2026-10-28T12:00:00.000Z'));
    expect(idOn(found, '2026-10-31')).toEqual(['2026-10-31T13:00Z']); // 09:00 EDT, UTC-4
    expect(idOn(found, '2026-11-01')).toEqual(['2026-11-01T14:00Z']); // 09:00 EST, UTC-5
    expect(idOn(found, '2026-11-02')).toEqual(['2026-11-02T14:00Z']); // the day after
    for (const slot of found)
      expect(localMoment(new Date(slot.start), NEW_YORK).time).toBe('09:00');
  });
});

describe('a wall time in the skipped hour is never offered', () => {
  it('Europe/Stockholm: 02:00 and 02:30 do not exist on 29 March 2026', () => {
    const found = freeSlots(halfHours(STOCKHOLM, '2026-03-25T12:00:00.000Z', '01:00', '04:00'));
    const sunday = onDay(found, '2026-03-29');
    expect(sunday.map((slot) => slot.minutes / 60)).toEqual([1, 1.5, 3, 3.5]);
    expect(sunday.map((slot) => slot.id)).toEqual([
      '2026-03-29T00:00Z', // 01:00 CET
      '2026-03-29T00:30Z', // 01:30 CET
      '2026-03-29T01:00Z', // 03:00 CEST
      '2026-03-29T01:30Z', // 03:30 CEST
    ]);
    // The day before has the whole grid.
    expect(onDay(found, '2026-03-28').map((slot) => slot.minutes / 60)).toEqual([
      1, 1.5, 2, 2.5, 3, 3.5,
    ]);
  });

  it('America/New_York: 02:00 and 02:30 do not exist on 8 March 2026', () => {
    const found = freeSlots(halfHours(NEW_YORK, '2026-03-04T12:00:00.000Z', '01:00', '04:00'));
    const sunday = onDay(found, '2026-03-08');
    expect(sunday.map((slot) => slot.minutes / 60)).toEqual([1, 1.5, 3, 3.5]);
    expect(sunday.map((slot) => slot.id)).toEqual([
      '2026-03-08T06:00Z', // 01:00 EST
      '2026-03-08T06:30Z', // 01:30 EST
      '2026-03-08T07:00Z', // 03:00 EDT
      '2026-03-08T07:30Z', // 03:30 EDT
    ]);
    const s = halfHours(NEW_YORK, '2026-03-04T12:00:00.000Z', '01:00', '04:00');
    // 02:30 read as an instant is 03:30 EDT: it is the 03:30 slot, never a 02:30 one.
    expect(findSlot(s, new Date('2026-03-08T07:30:00.000Z'))?.minutes).toBe(3.5 * 60);
  });
});

describe('the repeated hour is offered once', () => {
  it('Europe/Stockholm: 02:00 to 03:00 happens twice on 25 October 2026', () => {
    const found = freeSlots(halfHours(STOCKHOLM, '2026-10-21T12:00:00.000Z', '01:00', '04:00'));
    const sunday = onDay(found, '2026-10-25');
    expect(sunday.map((slot) => slot.minutes / 60)).toEqual([1, 1.5, 2, 2.5, 3, 3.5]);
    expect(sunday.map((slot) => slot.id)).toEqual([
      '2026-10-24T23:00Z', // 01:00 CEST
      '2026-10-24T23:30Z', // 01:30 CEST
      '2026-10-25T00:00Z', // 02:00 CEST, the first of the two
      '2026-10-25T00:30Z', // 02:30 CEST, the first of the two
      '2026-10-25T02:00Z', // 03:00 CET
      '2026-10-25T02:30Z', // 03:30 CET
    ]);
    expect(new Set(sunday.map((slot) => slot.id)).size).toBe(sunday.length);
    // The second 02:00 (CET, 01:00 UTC) is not a slot.
    const s = halfHours(STOCKHOLM, '2026-10-21T12:00:00.000Z', '01:00', '04:00');
    expect(findSlot(s, new Date('2026-10-25T01:00:00.000Z'))).toBeNull();
  });

  it('America/New_York: 01:00 to 02:00 happens twice on 1 November 2026', () => {
    const found = freeSlots(halfHours(NEW_YORK, '2026-10-28T12:00:00.000Z', '00:00', '03:00'));
    const sunday = onDay(found, '2026-11-01');
    expect(sunday.map((slot) => slot.minutes / 60)).toEqual([0, 0.5, 1, 1.5, 2, 2.5]);
    expect(sunday.map((slot) => slot.id)).toEqual([
      '2026-11-01T04:00Z', // 00:00 EDT
      '2026-11-01T04:30Z', // 00:30 EDT
      '2026-11-01T05:00Z', // 01:00 EDT, the first of the two
      '2026-11-01T05:30Z', // 01:30 EDT, the first of the two
      '2026-11-01T07:00Z', // 02:00 EST
      '2026-11-01T07:30Z', // 02:30 EST
    ]);
    expect(new Set(sunday.map((slot) => slot.id)).size).toBe(sunday.length);
    // The second 01:00 (EST, 06:00 UTC) is not a slot.
    const s = halfHours(NEW_YORK, '2026-10-28T12:00:00.000Z', '00:00', '03:00');
    expect(findSlot(s, new Date('2026-11-01T06:00:00.000Z'))).toBeNull();
  });
});

describe('a slot id round-trips across a change', () => {
  const cases = [
    [STOCKHOLM, '2026-03-25T12:00:00.000Z', '2026-03-27', '2026-03-30'],
    [STOCKHOLM, '2026-10-21T12:00:00.000Z', '2026-10-23', '2026-10-26'],
    [NEW_YORK, '2026-03-04T12:00:00.000Z', '2026-03-06', '2026-03-09'],
    [NEW_YORK, '2026-10-28T12:00:00.000Z', '2026-10-30', '2026-11-02'],
  ] as const;

  for (const [zone, now, before, after] of cases) {
    it(`${zone}: from ${before} to ${after}`, () => {
      const s = nineOClock(zone, now);
      const found = freeSlots(s);
      const pair = [...onDay(found, before), ...onDay(found, after)];
      expect(pair).toHaveLength(2);
      // The two 09:00 slots are a whole number of days apart plus or minus the hour moved.
      const [first, second] = pair as [Slot, Slot];
      expect(Math.abs(Date.parse(second.start) - Date.parse(first.start)) % 86_400_000).not.toBe(0);
      for (const slot of pair) {
        const parsed = parseSlotId(slot.id);
        expect(parsed?.toISOString()).toBe(slot.start);
        expect(slotIdOf(parsed as Date)).toBe(slot.id);
        expect(localMoment(parsed as Date, zone)).toMatchObject({ date: slot.date, time: '09:00' });
        expect(findSlot(s, parsed as Date)).toEqual(slot);
      }
    });
  }
});
