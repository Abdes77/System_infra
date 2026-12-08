// The calendar block's date rules: days without a zone, views and their ranges, the first day of
// the week, entries from records, their placement on days, and moves (daylight saving, leap day).
import type { RecordRow } from '@erp/records/model';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  type CalendarEntry,
  dayOfInstant,
  daysBetween,
  daysOf,
  type EntrySource,
  firstDayOfWeek,
  instantOf,
  isDay,
  minutesOfDay,
  monthBounds,
  moveEntry,
  movePatch,
  placeEntries,
  rangeBounds,
  shiftAnchor,
  startOfMonth,
  startOfWeek,
  toEntry,
  visibleRange,
  weekdayOf,
} from '../../src/blocks/calendar/model.ts';

const BERLIN = 'Europe/Berlin';
const UTC = 'UTC';
const HOUR = 3_600_000;

const row = (id: string, values: RecordRow['values'], version = 1): RecordRow => ({
  id,
  typeId: 'type-1',
  ownerId: null,
  createdAt: '2027-01-01T00:00:00.000Z',
  createdBy: null,
  updatedAt: '2027-01-01T00:00:00.000Z',
  updatedBy: null,
  version,
  values,
});

const source: EntrySource = {
  index: 0,
  typeId: 'type-1',
  startFieldId: 'start',
  endFieldId: 'end',
  titleFieldId: 'title',
  colorFieldId: 'colour',
};
const dateFields = { start: 'date', end: 'date' } as const;
const timeFields = { start: 'dateTime', end: 'dateTime' } as const;

function entry(
  id: string,
  values: RecordRow['values'],
  fields: { start: 'date' | 'dateTime'; end?: 'date' | 'dateTime' },
): CalendarEntry {
  const e = toEntry(row(id, values), source, fields);
  if (!e) throw new Error(`no entry for ${id}`);
  return e;
}

const hoursBetween = (a: string, b: string) =>
  (new Date(b).getTime() - new Date(a).getTime()) / HOUR;

describe('days', () => {
  it('adds days across months, years and the leap day', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2027-12-31', 1)).toBe('2028-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2027-03-28', 0)).toBe('2027-03-28');
  });

  it('adds months clamped to the last day of the month', () => {
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2027-03-31', -1)).toBe('2027-02-28');
    expect(addMonths('2027-11-15', 2)).toBe('2028-01-15');
    expect(addMonths('2027-01-15', -1)).toBe('2026-12-15');
    expect(addMonths('2028-02-29', 12)).toBe('2029-02-28');
  });

  it('names ISO weekdays, counts days and checks the day form', () => {
    expect(weekdayOf('2027-03-22')).toBe(1);
    expect(weekdayOf('2027-03-28')).toBe(7);
    expect(weekdayOf('2028-02-29')).toBe(2);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysBetween('2027-03-29', '2027-03-27')).toBe(-2);
    expect(startOfMonth('2028-02-29')).toBe('2028-02-01');
    expect(startOfWeek('2027-03-28', 1)).toBe('2027-03-22');
    expect(startOfWeek('2027-03-28', 7)).toBe('2027-03-28');
    expect(startOfWeek('2027-03-27', 6)).toBe('2027-03-27');
    expect(daysOf('2028-02-28', '2028-03-02')).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
    expect(isDay('2028-02-29')).toBe(true);
    expect(isDay('2027-02-29')).toBe(false);
    expect(isDay('2027-3-1')).toBe(false);
    expect(isDay(20270301)).toBe(false);
    expect(() => addDays('not a day', 1)).toThrow(RangeError);
  });
});

describe('first day of the week', () => {
  const proto = Intl.Locale.prototype as unknown as Record<string, unknown>;
  let saved: { getWeekInfo?: PropertyDescriptor; weekInfo?: PropertyDescriptor };

  beforeEach(() => {
    saved = {
      getWeekInfo: Object.getOwnPropertyDescriptor(proto, 'getWeekInfo'),
      weekInfo: Object.getOwnPropertyDescriptor(proto, 'weekInfo'),
    };
  });
  afterEach(() => {
    for (const name of ['getWeekInfo', 'weekInfo'] as const) {
      const d = saved[name];
      if (d) Object.defineProperty(proto, name, d);
      else delete proto[name];
    }
  });

  const stubMethod = (firstDay: unknown) =>
    Object.defineProperty(proto, 'getWeekInfo', {
      configurable: true,
      writable: true,
      value: () => ({ firstDay }),
    });
  const stubGetter = (firstDay: unknown) =>
    Object.defineProperty(proto, 'weekInfo', {
      configurable: true,
      get: () => ({ firstDay }),
    });
  const removeBoth = () => {
    delete proto.getWeekInfo;
    delete proto.weekInfo;
  };

  it('takes Monday and Sunday from the setting', () => {
    removeBoth();
    expect(firstDayOfWeek('monday', 'en-US')).toBe(1);
    expect(firstDayOfWeek('sunday', 'de-DE')).toBe(7);
  });

  it('takes the locale from getWeekInfo where it exists, before the getter', () => {
    stubMethod(6);
    stubGetter(7);
    expect(firstDayOfWeek('locale', 'ar-EG')).toBe(6);
  });

  it('takes the locale from the weekInfo getter without getWeekInfo', () => {
    delete proto.getWeekInfo;
    stubGetter(7);
    expect(firstDayOfWeek('locale', 'en-US')).toBe(7);
  });

  it('falls back to Monday without either', () => {
    removeBoth();
    expect(firstDayOfWeek('locale', 'en-US')).toBe(1);
  });

  it('falls back to Monday for a refused locale or an answer that is not 1 to 7', () => {
    stubMethod(7);
    expect(firstDayOfWeek('locale', 'not a locale!')).toBe(1);
    stubMethod(0);
    expect(firstDayOfWeek('locale', 'en-US')).toBe(1);
    stubMethod(8);
    expect(firstDayOfWeek('locale', 'en-US')).toBe(1);
    stubMethod('7');
    expect(firstDayOfWeek('locale', 'en-US')).toBe(1);
    Object.defineProperty(proto, 'getWeekInfo', {
      configurable: true,
      writable: true,
      value: () => undefined,
    });
    expect(firstDayOfWeek('locale', 'en-US')).toBe(1);
  });

  it('reads the real answer of this runtime for a known locale', () => {
    // Node 22 has the getter only; the answer is the locale's own.
    expect(firstDayOfWeek('locale', 'de-DE')).toBe(1);
    expect(firstDayOfWeek('locale', 'en-US')).toBe(7);
  });
});

describe('views', () => {
  it('shows February 2028 (29 days) in whole weeks from Monday', () => {
    const r = visibleRange('month', '2028-02-15', 1);
    expect(r).toMatchObject({ view: 'month', start: '2028-01-31', end: '2028-03-06' });
    expect(r.weeks).toHaveLength(5);
    expect(r.weeks.every((w) => w.length === 7)).toBe(true);
    expect(r.weeks.flat()).toContain('2028-02-29');
    expect(r.weeks[0]?.[0]).toBe('2028-01-31');
    expect(r.weeks[4]?.[6]).toBe('2028-03-05');
  });

  it('shows February 2028 from Sunday', () => {
    const r = visibleRange('month', '2028-02-29', 7);
    expect(r.start).toBe('2028-01-30');
    expect(r.end).toBe('2028-03-05');
    expect(r.weeks).toHaveLength(5);
    expect(r.weeks.map((w) => weekdayOf(w[0] ?? ''))).toEqual([7, 7, 7, 7, 7]);
  });

  it('shows a month needing six rows and one needing four', () => {
    const may = visibleRange('month', '2027-05-01', 1);
    expect(may.start).toBe('2027-04-26');
    expect(may.end).toBe('2027-06-07');
    expect(may.weeks).toHaveLength(6);
    const feb = visibleRange('month', '2026-02-10', 7);
    expect(feb.start).toBe('2026-02-01');
    expect(feb.end).toBe('2026-03-01');
    expect(feb.weeks).toHaveLength(4);
  });

  it('shows the week holding the anchor from Monday, Sunday or Saturday', () => {
    const mon = visibleRange('week', '2027-03-28', 1);
    expect(mon).toMatchObject({ start: '2027-03-22', end: '2027-03-29' });
    expect(mon.weeks).toEqual([daysOf('2027-03-22', '2027-03-29')]);
    expect(visibleRange('week', '2027-03-28', 7)).toMatchObject({
      start: '2027-03-28',
      end: '2027-04-04',
    });
    expect(visibleRange('week', '2027-03-26', 6)).toMatchObject({
      start: '2027-03-20',
      end: '2027-03-27',
    });
  });

  it('shows the anchor month in the agenda, without rows', () => {
    expect(visibleRange('agenda', '2028-02-17', 1)).toEqual({
      view: 'agenda',
      start: '2028-02-01',
      end: '2028-03-01',
      weeks: [],
    });
  });

  it('shifts the anchor by a month or a week', () => {
    expect(shiftAnchor('month', '2028-01-31', 1)).toBe('2028-02-29');
    expect(shiftAnchor('agenda', '2028-03-15', -1)).toBe('2028-02-15');
    expect(shiftAnchor('week', '2027-03-28', 1)).toBe('2027-04-04');
    expect(shiftAnchor('week', '2027-03-01', -1)).toBe('2027-02-22');
  });

  it('gives the month of today', () => {
    expect(monthBounds('2028-02-29')).toEqual({ start: '2028-02-01', end: '2028-03-01' });
    expect(monthBounds('2027-12-05')).toEqual({ start: '2027-12-01', end: '2028-01-01' });
  });
});

describe('range bounds', () => {
  it('gives the days for a date field', () => {
    expect(rangeBounds({ start: '2027-03-22', end: '2027-03-29' }, 'date', BERLIN)).toEqual({
      start: '2027-03-22',
      end: '2027-03-29',
    });
  });

  it('gives local midnights for a date-time field: 167 hours over the spring change', () => {
    const b = rangeBounds({ start: '2027-03-22', end: '2027-03-29' }, 'dateTime', BERLIN);
    expect(b).toEqual({ start: '2027-03-21T23:00:00.000Z', end: '2027-03-28T22:00:00.000Z' });
    expect(hoursBetween(b.start, b.end)).toBe(167);
  });

  it('covers 169 hours over the autumn change and 168 in UTC', () => {
    const b = rangeBounds({ start: '2027-10-25', end: '2027-11-01' }, 'dateTime', BERLIN);
    expect(hoursBetween(b.start, b.end)).toBe(169);
    const u = rangeBounds({ start: '2027-10-25', end: '2027-11-01' }, 'dateTime', UTC);
    expect(u).toEqual({ start: '2027-10-25T00:00:00.000Z', end: '2027-11-01T00:00:00.000Z' });
  });
});

describe('instants in a zone', () => {
  it('gives the local day and minutes of an instant', () => {
    expect(dayOfInstant('2027-03-28T12:00:00.000Z', 'Pacific/Kiritimati')).toBe('2027-03-29');
    expect(minutesOfDay('2027-03-28T12:00:00.000Z', 'Pacific/Kiritimati')).toBe(120);
    expect(dayOfInstant('2027-03-28T12:00:00.000Z', 'Pacific/Pago_Pago')).toBe('2027-03-28');
    expect(minutesOfDay('2027-03-28T12:00:00.000Z', 'Pacific/Pago_Pago')).toBe(60);
    expect(dayOfInstant('2027-03-27T23:30:00.000Z', BERLIN)).toBe('2027-03-28');
    expect(minutesOfDay('2027-03-28T01:30:00.000Z', BERLIN)).toBe(3 * 60 + 30);
    expect(() => dayOfInstant('yesterday', BERLIN)).toThrow(RangeError);
  });

  it('turns a local wall time into its instant', () => {
    expect(instantOf('2027-03-27', 600, BERLIN)).toBe('2027-03-27T09:00:00.000Z');
    expect(instantOf('2027-03-28', 600, BERLIN)).toBe('2027-03-28T08:00:00.000Z');
    expect(instantOf('2027-03-28', 0, 'Pacific/Kiritimati')).toBe('2027-03-27T10:00:00.000Z');
    expect(instantOf('2027-03-28', 0, 'Pacific/Pago_Pago')).toBe('2027-03-28T11:00:00.000Z');
    expect(instantOf('2028-02-29', 0, UTC)).toBe('2028-02-29T00:00:00.000Z');
  });

  it('moves a wall time in the missing hour forward by the gap', () => {
    // 28 March 2027 in Berlin: 02:00 becomes 03:00; 02:30 does not exist.
    expect(instantOf('2027-03-28', 150, BERLIN)).toBe('2027-03-28T01:30:00.000Z');
    expect(minutesOfDay('2027-03-28T01:30:00.000Z', BERLIN)).toBe(210);
    expect(instantOf('2027-03-28', 120, BERLIN)).toBe('2027-03-28T01:00:00.000Z');
    expect(instantOf('2027-03-28', 180, BERLIN)).toBe('2027-03-28T01:00:00.000Z');
  });

  it('takes the earlier instant of a wall time that happens twice', () => {
    // 31 October 2027 in Berlin: 03:00 becomes 02:00; 02:30 happens twice.
    expect(instantOf('2027-10-31', 150, BERLIN)).toBe('2027-10-31T00:30:00.000Z');
    expect(instantOf('2027-10-31', 180, BERLIN)).toBe('2027-10-31T02:00:00.000Z');
  });
});

describe('entries from records', () => {
  it('reads a date entry with an inclusive end, title and colour', () => {
    const e = toEntry(
      row('r1', { start: '2027-03-01', end: '2027-03-03', title: 'Trip', colour: 'blue' }, 4),
      { ...source, index: 2 },
      { ...dateFields, colorOptions: ['red', 'blue'] },
    );
    expect(e).toEqual({
      key: '2:r1',
      source: 2,
      typeId: 'type-1',
      id: 'r1',
      version: 4,
      kind: 'date',
      start: '2027-03-01',
      end: '2027-03-04',
      hasEnd: true,
      title: 'Trip',
      color: 1,
    });
  });

  it('reads a date-time entry with an exclusive end', () => {
    const e = entry(
      'r2',
      { start: '2027-03-01T09:00:00Z', end: '2027-03-01T10:30:00Z' },
      timeFields,
    );
    expect(e).toMatchObject({
      kind: 'dateTime',
      start: '2027-03-01T09:00:00.000Z',
      end: '2027-03-01T10:30:00.000Z',
      hasEnd: true,
      title: '',
      color: null,
    });
  });

  it('gives the default lengths: one day and one hour', () => {
    const d = entry('d', { start: '2028-02-29' }, dateFields);
    expect(d).toMatchObject({ start: '2028-02-29', end: '2028-03-01', hasEnd: false });
    const t = entry('t', { start: '2027-03-01T23:30:00.000Z' }, timeFields);
    expect(t).toMatchObject({ end: '2027-03-02T00:30:00.000Z', hasEnd: false });
    // An end not after the start gives the default length too.
    const before = entry('b', { start: '2027-03-05', end: '2027-03-04' }, dateFields);
    expect(before).toMatchObject({ end: '2027-03-06', hasEnd: false });
    const same = entry(
      's',
      { start: '2027-03-05T10:00:00Z', end: '2027-03-05T10:00:00Z' },
      timeFields,
    );
    expect(same).toMatchObject({ end: '2027-03-05T11:00:00.000Z', hasEnd: false });
    // A one-day date entry with its end on the same day is one day, with an end.
    const oneDay = entry('o', { start: '2027-03-05', end: '2027-03-05' }, dateFields);
    expect(oneDay).toMatchObject({ end: '2027-03-06', hasEnd: true });
  });

  it('counts the end field only when its type equals the start field', () => {
    const e = entry(
      'm',
      { start: '2027-03-05', end: '2027-03-07T10:00:00Z' },
      {
        start: 'date',
        end: 'dateTime',
      },
    );
    expect(e).toMatchObject({ end: '2027-03-06', hasEnd: false });
    const noEndType = entry('n', { start: '2027-03-05', end: '2027-03-07' }, { start: 'date' });
    expect(noEndType.hasEnd).toBe(false);
    const invalidEnd = entry('i', { start: '2027-03-05', end: '2027-02-30' }, dateFields);
    expect(invalidEnd.hasEnd).toBe(false);
  });

  it('gives null for a missing or invalid start', () => {
    expect(toEntry(row('x', {}), source, dateFields)).toBeNull();
    expect(toEntry(row('x', { start: '2027-02-30' }), source, dateFields)).toBeNull();
    expect(toEntry(row('x', { start: 'soon' }), source, timeFields)).toBeNull();
    expect(toEntry(row('x', { start: '2027-03-01' }), source, timeFields)).toBeNull();
    expect(toEntry(row('x', { start: 20270301 }), source, dateFields)).toBeNull();
  });

  it('writes a number title as text and finds no colour outside the options', () => {
    const e = toEntry(row('n', { start: '2027-03-01', title: 42, colour: 'green' }), source, {
      ...dateFields,
      colorOptions: ['red'],
    });
    expect(e).toMatchObject({ title: '42', color: null });
    const noOptions = toEntry(row('n', { start: '2027-03-01', colour: 'red' }), source, dateFields);
    expect(noOptions?.color).toBeNull();
    const bool = toEntry(row('n', { start: '2027-03-01', title: true }), source, dateFields);
    expect(bool?.title).toBe('');
  });
});

describe('placement', () => {
  it('keeps a date entry on its day in every zone', () => {
    const e = entry('d', { start: '2027-03-28' }, dateFields);
    for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', BERLIN, UTC]) {
      const placed = placeEntries([e], { start: '2027-03-27', end: '2027-03-30' }, zone);
      expect(placed.get('2027-03-27')).toEqual([]);
      expect(placed.get('2027-03-28')).toEqual([
        {
          entry: e,
          day: '2027-03-28',
          first: true,
          last: true,
          allDay: true,
          startMinutes: 0,
          endMinutes: 1440,
        },
      ]);
      expect(placed.get('2027-03-29')).toEqual([]);
    }
  });

  it('shows a date-time entry on its day in the given zone', () => {
    const e = entry('t', { start: '2027-03-28T12:00:00Z' }, timeFields);
    const range = { start: '2027-03-27', end: '2027-03-30' };
    expect(placeEntries([e], range, 'Pacific/Kiritimati').get('2027-03-29')).toHaveLength(1);
    expect(placeEntries([e], range, 'Pacific/Pago_Pago').get('2027-03-28')).toHaveLength(1);
  });

  it('places a multi-day date entry with an inclusive end on each of its days', () => {
    const e = entry('m', { start: '2027-03-01', end: '2027-03-03' }, dateFields);
    const placed = placeEntries([e], { start: '2027-02-28', end: '2027-03-07' }, BERLIN);
    const days = [...placed].filter(([, list]) => list.length > 0).map(([day]) => day);
    expect(days).toEqual(['2027-03-01', '2027-03-02', '2027-03-03']);
    expect(placed.get('2027-03-01')?.[0]).toMatchObject({ first: true, last: false });
    expect(placed.get('2027-03-02')?.[0]).toMatchObject({ first: false, last: false });
    expect(placed.get('2027-03-03')?.[0]).toMatchObject({ first: false, last: true });
  });

  it('places a date-time entry crossing midnight on two days', () => {
    const e = entry(
      'n',
      { start: '2027-03-01T22:00:00Z', end: '2027-03-02T01:30:00Z' },
      timeFields,
    );
    const placed = placeEntries([e], { start: '2027-03-01', end: '2027-03-03' }, UTC);
    expect(placed.get('2027-03-01')).toEqual([
      {
        entry: e,
        day: '2027-03-01',
        first: true,
        last: false,
        allDay: false,
        startMinutes: 1320,
        endMinutes: 1440,
      },
    ]);
    expect(placed.get('2027-03-02')).toEqual([
      {
        entry: e,
        day: '2027-03-02',
        first: false,
        last: true,
        allDay: false,
        startMinutes: 0,
        endMinutes: 90,
      },
    ]);
  });

  it('ends an entry that ends at local midnight on the day before', () => {
    const e = entry(
      'z',
      { start: '2027-03-01T22:00:00Z', end: '2027-03-02T00:00:00Z' },
      timeFields,
    );
    const placed = placeEntries([e], { start: '2027-03-01', end: '2027-03-03' }, UTC);
    expect(placed.get('2027-03-01')?.[0]).toMatchObject({ last: true, endMinutes: 1440 });
    expect(placed.get('2027-03-02')).toEqual([]);
  });

  it('places an entry starting before the range only on the range days it covers', () => {
    const d = entry('d', { start: '2027-02-25', end: '2027-03-02' }, dateFields);
    const t = entry(
      't',
      { start: '2027-02-27T10:00:00Z', end: '2027-03-01T10:00:00Z' },
      timeFields,
    );
    const old = entry('o', { start: '2027-02-20', end: '2027-02-21' }, dateFields);
    const placed = placeEntries([d, t, old], { start: '2027-03-01', end: '2027-03-08' }, UTC);
    expect([...placed.keys()]).toEqual(daysOf('2027-03-01', '2027-03-08'));
    expect(placed.get('2027-03-01')?.map((p) => [p.entry.id, p.first, p.last])).toEqual([
      ['d', false, false],
      ['t', false, true],
    ]);
    expect(placed.get('2027-03-01')?.[1]).toMatchObject({ startMinutes: 0, endMinutes: 600 });
    expect(placed.get('2027-03-02')?.map((p) => [p.entry.id, p.last])).toEqual([['d', true]]);
    expect([...placed.values()].flat().some((p) => p.entry.id === 'o')).toBe(false);
  });

  it('places nothing after the range', () => {
    const e = entry('late', { start: '2027-04-01' }, dateFields);
    const placed = placeEntries([e], { start: '2027-03-01', end: '2027-04-01' }, UTC);
    expect([...placed.values()].flat()).toEqual([]);
  });

  it('orders a day: all-day first, then by start, title and id', () => {
    const day = '2027-03-01';
    const es = [
      entry('t2', { start: '2027-03-01T09:00:00Z', title: 'B' }, timeFields),
      entry('t1', { start: '2027-03-01T09:00:00Z', title: 'A' }, timeFields),
      entry('t0', { start: '2027-03-01T08:00:00Z', title: 'Z' }, timeFields),
      entry('t4', { start: '2027-03-01T09:00:00Z', title: 'B' }, timeFields),
      entry('d2', { start: '2027-03-01', title: 'A' }, dateFields),
      entry('d1', { start: '2027-02-28', end: '2027-03-01', title: 'Z' }, dateFields),
    ];
    const placed = placeEntries(es, { start: day, end: '2027-03-02' }, UTC);
    expect(placed.get(day)?.map((p) => p.entry.id)).toEqual(['d1', 'd2', 't0', 't1', 't2', 't4']);
  });

  it('places by Berlin days over the daylight-saving change', () => {
    // 01:00 to 04:00 local on 28 March 2027 is two hours long.
    const e = entry(
      'x',
      { start: '2027-03-28T00:00:00Z', end: '2027-03-28T02:00:00Z' },
      timeFields,
    );
    const placed = placeEntries([e], { start: '2027-03-28', end: '2027-03-29' }, BERLIN);
    expect(placed.get('2027-03-28')?.[0]).toMatchObject({ startMinutes: 60, endMinutes: 240 });
  });

  it('never ends before it starts in the hour repeated by the autumn change', () => {
    // 02:30 CEST to 02:15 CET on 31 October 2027 in Berlin: 45 minutes, wall time going back.
    const e = entry(
      'r',
      { start: '2027-10-31T00:30:00Z', end: '2027-10-31T01:15:00Z' },
      timeFields,
    );
    const placed = placeEntries([e], { start: '2027-10-31', end: '2027-11-01' }, BERLIN);
    expect(placed.get('2027-10-31')?.[0]).toMatchObject({ startMinutes: 150, endMinutes: 150 });
  });
});

describe('moving', () => {
  it('keeps a one-hour entry one hour across the spring change', () => {
    const e = entry(
      'h',
      { start: '2027-03-27T09:00:00Z', end: '2027-03-27T10:00:00Z' },
      timeFields,
    );
    const moved = moveEntry(e, { day: '2027-03-28' }, BERLIN);
    expect(moved).toEqual({ start: '2027-03-28T08:00:00.000Z', end: '2027-03-28T09:00:00.000Z' });
    expect(minutesOfDay(moved.start, BERLIN)).toBe(600);
    expect(hoursBetween(moved.start, moved.end ?? '')).toBe(1);
  });

  it('keeps a one-hour entry one hour across the autumn change, at its local time', () => {
    const e = entry(
      'h',
      { start: '2027-10-30T07:00:00Z', end: '2027-10-30T08:00:00Z' },
      timeFields,
    );
    const moved = moveEntry(e, { day: '2027-10-31' }, BERLIN);
    expect(moved).toEqual({ start: '2027-10-31T08:00:00.000Z', end: '2027-10-31T09:00:00.000Z' });
    expect(minutesOfDay(moved.start, BERLIN)).toBe(minutesOfDay(e.start, BERLIN));
  });

  it('moves a date-time entry to a time slot, and into the missing hour forward', () => {
    const e = entry(
      's',
      { start: '2027-03-27T09:00:00Z', end: '2027-03-27T09:30:00Z' },
      timeFields,
    );
    expect(moveEntry(e, { day: '2027-03-29', minutes: 13 * 60 }, BERLIN)).toEqual({
      start: '2027-03-29T11:00:00.000Z',
      end: '2027-03-29T11:30:00.000Z',
    });
    expect(moveEntry(e, { day: '2027-03-28', minutes: 150 }, BERLIN)).toEqual({
      start: '2027-03-28T01:30:00.000Z',
      end: '2027-03-28T02:00:00.000Z',
    });
  });

  it('gives no end for a date-time entry without one', () => {
    const e = entry('n', { start: '2027-03-27T09:00:00Z' }, timeFields);
    expect(moveEntry(e, { day: '2027-03-30' }, BERLIN)).toEqual({
      start: '2027-03-30T08:00:00.000Z',
      end: null,
    });
  });

  it('moves a leap-day date entry a day on with its length', () => {
    const e = entry('leap', { start: '2028-02-29', end: '2028-03-01' }, dateFields);
    const moved = moveEntry(e, { day: '2028-03-01', minutes: 600 }, BERLIN);
    expect(moved).toEqual({ start: '2028-03-01', end: '2028-03-02' });
    const after = entry('leap', { start: moved.start, end: moved.end ?? '' }, dateFields);
    expect(daysBetween(after.start, after.end)).toBe(daysBetween(e.start, e.end));
    const back = moveEntry(e, { day: '2028-02-28' }, 'Pacific/Kiritimati');
    expect(back).toEqual({ start: '2028-02-28', end: '2028-02-29' });
  });

  it('moves a date entry the same in every zone and gives no end without one', () => {
    const e = entry('d', { start: '2027-03-28' }, dateFields);
    for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
      expect(moveEntry(e, { day: '2027-03-31' }, zone)).toEqual({ start: '2027-03-31', end: null });
    }
  });

  it('builds the patch updateRecord receives', () => {
    const e = entry('p', { start: '2027-03-01', end: '2027-03-02' }, dateFields);
    expect(movePatch(e, { start: '2027-03-05', end: '2027-03-06' }, source)).toEqual({
      start: '2027-03-05',
      end: '2027-03-06',
    });
    expect(movePatch(e, { start: '2027-03-05', end: null }, source)).toEqual({
      start: '2027-03-05',
    });
    const noEndField: EntrySource = { index: 1, typeId: 'type-1', startFieldId: 'when' };
    expect(movePatch(e, { start: '2027-03-05', end: null }, noEndField)).toEqual({
      when: '2027-03-05',
    });
  });
});
