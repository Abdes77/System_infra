// @vitest-environment node
// `slotsBetween` and `slotRoom`. Wall times are judged here with `Intl.DateTimeFormat`, not with
// `src/time.ts`, which the code under test uses.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type PlanDoc, slotRoom, slotsBetween } from '../src/index.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const formats = new Map<string, Intl.DateTimeFormat>();

/** The wall clock of `zone` at `ms`, as if it were UTC, to the minute and second. */
function wallOf(zone: string, ms: number): number {
  let format = formats.get(zone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formats.set(zone, format);
  }
  const at: Record<string, number> = {};
  for (const { type, value } of format.formatToParts(ms)) at[type] = Number(value);
  return Date.UTC(
    at.year as number,
    (at.month as number) - 1,
    at.day,
    at.hour,
    at.minute,
    at.second,
  );
}

const offsetAt = (zone: string, ms: number) => wallOf(zone, ms) - Math.floor(ms / 1000) * 1000;
const dayOfWall = (wall: number) => Math.floor(wall / DAY);

const halfDays = new Map<string, number>();

/** Whether the zone's offset stays the same from `from` to `to`, looked at twice a day. */
function steady(zone: string, from: number, to: number): boolean {
  let first: number | undefined;
  const last = Math.ceil(to / (DAY / 2));
  for (let half = Math.floor(from / (DAY / 2)); half <= last; half += 1) {
    const key = `${zone} ${half}`;
    let offset = halfDays.get(key);
    if (offset === undefined) {
      offset = offsetAt(zone, (half * DAY) / 2);
      halfDays.set(key, offset);
    }
    first ??= offset;
    if (offset !== first) return false;
  }
  return true;
}

const iso = (ms: number) => new Date(ms).toISOString();

function plan(more: Partial<PlanDoc> = {}): PlanDoc {
  return {
    format: 1,
    id: 'plan-1',
    timeZone: 'Europe/Stockholm',
    language: 'en',
    kinds: [{ key: 'news', weight: 1 }],
    channels: ['c'],
    perWeek: 7,
    days: [1, 2, 3, 4, 5, 6, 7],
    hours: { from: '09:00', to: '17:00' },
    entries: [],
    pictureWords: null,
    ...more,
  };
}

const ZONES = [
  'UTC',
  'Europe/Stockholm',
  'Europe/London',
  'America/New_York',
  'America/Los_Angeles',
  'America/Havana',
  'America/Santiago',
  'America/Nuuk',
  'America/St_Johns',
  'Asia/Kathmandu',
  'Asia/Kolkata',
  'Asia/Beirut',
  'Asia/Tokyo',
  'Australia/Lord_Howe',
  'Australia/Adelaide',
  'Pacific/Chatham',
  'Pacific/Apia',
  'Pacific/Kiritimati',
  'Africa/Casablanca',
  'Antarctica/Troll',
  'Etc/GMT+12',
  'Etc/GMT-14',
];

const clock = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const minuteOf = (text: string) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3));

const arbPlan = fc
  .record({
    id: fc.string({ maxLength: 12 }),
    timeZone: fc.constantFrom(...ZONES),
    perWeek: fc.integer({ min: 1, max: 14 }),
    days: fc.uniqueArray(fc.constantFrom(1, 2, 3, 4, 5, 6, 7) as fc.Arbitrary<PlanDoc['days'][0]>, {
      minLength: 1,
      maxLength: 7,
    }),
    a: fc.integer({ min: 0, max: 1439 }),
    b: fc.integer({ min: 0, max: 1439 }),
    wide: fc.boolean(),
  })
  .map(({ a, b, wide, ...rest }) => {
    const hours = wide
      ? { from: '00:00', to: clock(Math.max(a, 1200)) }
      : { from: clock(Math.min(a, b)), to: clock(Math.max(a, b)) };
    return plan({ ...rest, hours });
  });

const arbCase = fc.record({
  plan: arbPlan,
  week: fc.integer({ min: 0, max: 150 }),
  cut: fc.integer({ min: 0, max: 21 * DAY }),
});

/** The Monday of the first week the generated spans can begin with: 5 January 2026. */
const MONDAY = Date.UTC(2026, 0, 5);

/** Holds for one plan over the three weeks from a Monday 00:00 of its zone. */
function judge({ plan: doc, week, cut }: { plan: PlanDoc; week: number; cut: number }): void {
  const zone = doc.timeZone;
  const mondayWall = MONDAY + week * 7 * DAY;
  const startOf = (wall: number) => wall - offsetAt(zone, wall - offsetAt(zone, wall));
  const marks = [0, 1, 2, 3].map((n) => startOf(mondayWall + n * 7 * DAY));
  const from = marks[0] as number;
  const to = marks[3] as number;
  const slots = slotsBetween(doc, iso(from), iso(to));
  const note = JSON.stringify({ doc, from: iso(from) });

  expect(slotsBetween(doc, iso(from), iso(to)), note).toEqual(slots);
  const middle = iso(from + Math.min(cut, to - from));
  expect(
    [...slotsBetween(doc, iso(from), middle), ...slotsBetween(doc, middle, iso(to))],
    note,
  ).toEqual(slots);

  const times = slots.map((slot) => Date.parse(slot));
  const perDay = new Map<number, number>();
  for (const [at, ms] of times.entries()) {
    expect(ms >= from && ms < to, note).toBe(true);
    if (at > 0) expect(ms - (times[at - 1] as number), note).toBeGreaterThanOrEqual(3 * HOUR);
    const wall = wallOf(zone, ms);
    const day = dayOfWall(wall);
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
    if (steady(zone, ms - 2 * DAY, ms + 2 * DAY)) {
      const weekday = ((day + 3) % 7) + 1;
      const minute = (wall - day * DAY) / 60_000;
      expect(doc.days, note).toContain(weekday);
      expect(minute, note).toBeGreaterThanOrEqual(minuteOf(doc.hours.from));
      expect(minute, note).toBeLessThanOrEqual(minuteOf(doc.hours.to));
    }
  }
  expect(Math.max(0, ...perDay.values()), note).toBeLessThanOrEqual(3);

  const expected = Math.min(doc.perWeek, slotRoom(doc));
  for (let n = 0; n < 3; n += 1) {
    const begin = marks[n] as number;
    const end = marks[n + 1] as number;
    if (!steady(zone, begin - 2 * DAY, end + DAY)) continue;
    const minutes = new Map<number, number[]>(doc.days.map((day) => [day, []]));
    for (const ms of times.filter((time) => time >= begin && time < end)) {
      const wall = wallOf(zone, ms);
      const day = dayOfWall(wall);
      minutes.get(((day + 3) % 7) + 1)?.push((wall - day * DAY) / 60_000);
    }
    const counts = [...minutes.values()].map((list) => list.length);
    expect(
      counts.reduce((sum, count) => sum + count, 0),
      note,
    ).toBe(expected);
    // As evenly over the days as they go, and each in its equal piece of the day's window.
    expect(Math.max(...counts) - Math.min(...counts), note).toBeLessThanOrEqual(1);
    const first = minuteOf(doc.hours.from);
    const width = Math.min(minuteOf(doc.hours.to) - first, 21 * 60);
    for (const list of minutes.values()) {
      for (const [i, minute] of list.entries()) {
        expect(minute, note).toBeGreaterThanOrEqual(first + (i * width) / list.length);
        expect(minute, note).toBeLessThanOrEqual(first + ((i + 1) * width) / list.length);
      }
    }
  }
}

describe('10,000 generated plans over three weeks', () => {
  // Seeds 1 to 5 with 2,000 plans each, judged in parts of 400 so that no test comes near its time
  // limit. A part draws all of its seed's plans, which costs little, and judges only its own.
  const PARTS = [1, 2, 3, 4, 5].flatMap((seed) =>
    [1, 2, 3, 4, 5].map((part) => [seed, part] as const),
  );

  it.each(PARTS)('seed %i, part %i of 5, 400 plans', async (seed, part) => {
    const samples = await fc.sample(arbCase, { seed, numRuns: 2000 });
    for (const sample of samples.slice((part - 1) * 400, part * 400)) judge(sample);
  });
});

/** The span from the day before `day` at noon UTC to the day after it at noon. */
const around = (day: string) =>
  [iso(Date.parse(`${day}T12:00:00Z`) - DAY), iso(Date.parse(`${day}T12:00:00Z`) + DAY)] as const;

const at = (timeZone: string, time: string, from: string, to: string) =>
  slotsBetween(plan({ timeZone, hours: { from: time, to: time } }), from, to);

describe('written cases', () => {
  it('Stockholm, the night the clocks go forward: a skipped time moves on by the gap', () => {
    expect(
      at('Europe/Stockholm', '02:30', '2027-03-27T12:00:00.000Z', '2027-03-29T12:00:00.000Z'),
    ).toEqual(['2027-03-28T01:30:00.000Z', '2027-03-29T00:30:00.000Z']);
  });

  it('Stockholm, the night the clocks go back: of a time shown twice the first', () => {
    expect(
      at('Europe/Stockholm', '02:30', '2027-10-30T12:00:00.000Z', '2027-11-01T12:00:00.000Z'),
    ).toEqual(['2027-10-31T00:30:00.000Z', '2027-11-01T01:30:00.000Z']);
  });

  it('New York, 14 March and 7 November 2027', () => {
    expect(at('America/New_York', '02:30', ...around('2027-03-14'))).toContain(
      '2027-03-14T07:30:00.000Z',
    );
    expect(at('America/New_York', '01:30', ...around('2027-11-07'))).toContain(
      '2027-11-07T05:30:00.000Z',
    );
  });

  it('Lord Howe, where the clocks move by half an hour', () => {
    expect(
      at('Australia/Lord_Howe', '02:15', '2027-10-02T12:00:00.000Z', '2027-10-03T12:00:00.000Z'),
    ).toEqual(['2027-10-02T15:45:00.000Z']);
    expect(
      at('Australia/Lord_Howe', '01:45', '2027-04-03T12:00:00.000Z', '2027-04-04T12:00:00.000Z'),
    ).toEqual(['2027-04-03T14:45:00.000Z']);
  });

  it('Troll, where the clocks move by two hours', () => {
    expect(at('Antarctica/Troll', '01:30', ...around('2027-03-28'))).toContain(
      '2027-03-28T01:30:00.000Z',
    );
    expect(at('Antarctica/Troll', '01:30', ...around('2027-10-31'))).toContain(
      '2027-10-30T23:30:00.000Z',
    );
  });

  it('Kathmandu, 5 h 45 min ahead', () => {
    expect(
      at('Asia/Kathmandu', '09:00', '2027-06-01T00:00:00.000Z', '2027-06-02T00:00:00.000Z'),
    ).toEqual(['2027-06-01T03:15:00.000Z']);
  });

  it('a week over New Year', () => {
    expect(
      at('Europe/Stockholm', '09:00', '2026-12-30T00:00:00.000Z', '2027-01-03T00:00:00.000Z'),
    ).toEqual([
      '2026-12-30T08:00:00.000Z',
      '2026-12-31T08:00:00.000Z',
      '2027-01-01T08:00:00.000Z',
      '2027-01-02T08:00:00.000Z',
    ]);
  });

  const allDay = { hours: { from: '00:00', to: '23:59' }, perWeek: 14 };
  const WEEK = ['2027-01-10T23:00:00.000Z', '2027-01-17T23:00:00.000Z'] as const;

  it('00:00 to 23:59 with 14 a week on five days', () => {
    const doc = plan({ ...allDay, days: [1, 2, 3, 4, 5] });
    expect(slotRoom(doc)).toBe(15);
    expect(slotsBetween(doc, ...WEEK)).toEqual([
      '2027-01-11T02:11:00.000Z',
      '2027-01-11T07:46:00.000Z',
      '2027-01-11T18:16:00.000Z',
      '2027-01-12T02:21:00.000Z',
      '2027-01-12T11:01:00.000Z',
      '2027-01-12T19:26:00.000Z',
      '2027-01-13T02:20:00.000Z',
      '2027-01-13T07:43:00.000Z',
      '2027-01-13T15:07:00.000Z',
      '2027-01-14T03:21:00.000Z',
      '2027-01-14T16:59:00.000Z',
      '2027-01-15T03:49:00.000Z',
      '2027-01-15T11:43:00.000Z',
      '2027-01-15T19:57:00.000Z',
    ]);
  });

  it('00:00 to 23:59 with 14 a week on one day: three', () => {
    const doc = plan({ ...allDay, days: [1] });
    expect(slotRoom(doc)).toBe(3);
    expect(slotsBetween(doc, ...WEEK)).toEqual([
      '2027-01-11T02:11:00.000Z',
      '2027-01-11T07:46:00.000Z',
      '2027-01-11T18:16:00.000Z',
    ]);
  });

  it('leaves out the later of two slots a change of clocks brings within 3 hours', () => {
    // Sunday 00:00 and 03:00 are 2 hours apart on 28 March.
    const doc = plan({ days: [7], perWeek: 2, hours: { from: '00:00', to: '03:00' } });
    expect(slotsBetween(doc, '2027-03-27T12:00:00.000Z', '2027-03-28T12:00:00.000Z')).toEqual([
      '2027-03-27T23:00:00.000Z',
    ]);
    // A span that begins after the first still leaves out the second.
    expect(slotsBetween(doc, '2027-03-27T23:30:00.000Z', '2027-03-28T12:00:00.000Z')).toEqual([]);
  });

  it('Nuuk: a slot left out for the 3 hours takes no place among the 3 of its day', () => {
    // Saturday 23:41 becomes Sunday 00:41, so 03:10 is left out; 11:23 and 23:48 both stay.
    const doc = plan({
      id: 'q37',
      timeZone: 'America/Nuuk',
      days: [6, 7],
      perWeek: 6,
      hours: { from: '03:00', to: '23:59' },
    });
    expect(slotsBetween(doc, '2027-03-28T01:00:00.000Z', '2027-03-29T01:00:00.000Z')).toEqual([
      '2027-03-28T01:41:00.000Z',
      '2027-03-28T12:23:00.000Z',
      '2027-03-29T00:48:00.000Z',
    ]);
  });

  it('gives slotRoom a week when there is no room for perWeek', () => {
    const doc = plan({ days: [1, 2], perWeek: 14 });
    expect(slotRoom(doc)).toBe(6);
    expect(slotsBetween(doc, ...WEEK)).toHaveLength(6);
    expect(slotRoom(plan({ hours: { from: '09:00', to: '09:00' } }))).toBe(7);
  });

  it('counts only the first 21 hours of a longer window', () => {
    const doc = plan({ days: [1, 2, 3, 4, 5, 6, 7], hours: { from: '00:00', to: '23:59' } });
    for (const slot of slotsBetween(doc, '2027-01-03T23:00:00.000Z', '2027-03-01T00:00:00.000Z')) {
      expect(new Date(wallOf('Europe/Stockholm', Date.parse(slot))).getUTCHours()).toBeLessThan(22);
    }
  });
});

describe('a plan of its own', () => {
  it('has another rhythm than a plan with another id', () => {
    const firsts = Array.from({ length: 200 }, (_, n) => {
      const [first] = slotsBetween(
        plan({ id: `plan-${n}` }),
        '2027-01-03T23:00:00.000Z',
        '2027-01-10T23:00:00.000Z',
      );
      return first?.slice(11, 16);
    });
    expect(new Set(firsts).size).toBeGreaterThanOrEqual(100);
  });

  it('has the same pattern each week', () => {
    const doc = plan({ perWeek: 10 });
    const week = (from: number) =>
      slotsBetween(doc, iso(from), iso(from + 7 * DAY)).map((slot) => Date.parse(slot) - from);
    const first = Date.parse('2027-01-03T23:00:00.000Z');
    expect(week(first + 7 * DAY)).toEqual(week(first));
    expect(week(first)).toHaveLength(10);
  });
});

describe('every zone', () => {
  it('gives the weeks of 2027 in which its offset changes, never two within 3 hours', () => {
    let changes = 0;
    for (const timeZone of Intl.supportedValuesOf('timeZone')) {
      const doc = plan({ timeZone, perWeek: 14, hours: { from: '00:00', to: '23:59' } });
      let last = offsetAt(timeZone, Date.UTC(2027, 0, 1));
      for (let day = Date.UTC(2027, 0, 2); day <= Date.UTC(2028, 0, 1); day += DAY) {
        const offset = offsetAt(timeZone, day);
        if (offset === last) continue;
        last = offset;
        changes += 1;
        const slots = slotsBetween(doc, iso(day - 8 * DAY), iso(day + 7 * DAY));
        for (let at = 1; at < slots.length; at += 1) {
          const gap = Date.parse(slots[at] as string) - Date.parse(slots[at - 1] as string);
          expect(gap, `${timeZone} ${slots[at]}`).toBeGreaterThanOrEqual(3 * HOUR);
        }
        expect(slots.length, timeZone).toBeGreaterThan(20);
      }
    }
    expect(changes).toBeGreaterThan(200);
  });
});

describe('a plan outside its type, or no span', () => {
  const [from, to] = ['2027-01-01T00:00:00.000Z', '2027-01-08T00:00:00.000Z'];
  const bad = (more: object) => plan(more as Partial<PlanDoc>);

  it.each([
    ['perWeek', { perWeek: 0 }],
    ['perWeek', { perWeek: 15 }],
    ['perWeek', { perWeek: 1.5 }],
    ['days', { days: [] }],
    ['days', { days: [0] }],
    ['days', { days: [8] }],
    ['hours', { hours: { from: '24:00', to: '24:00' } }],
    ['hours', { hours: { from: '9:00', to: '17:00' } }],
    ['hours', { hours: { from: '17:00', to: '09:00' } }],
    ['timeZone', { timeZone: 'Europe/Nowhere' }],
    ['timeZone', { timeZone: '+01:00' }],
    ['timeZone', { timeZone: 'Nowhere+05' }],
    ['timeZone', { timeZone: 'constructor' }],
    ['timeZone', { timeZone: '' }],
    ['timeZone', { timeZone: 'GMT+10' }],
    ['timeZone', { timeZone: 'Etc/GMT+13' }],
    ['id', { id: 7 }],
  ])('names %s', (member, more) => {
    for (const call of [() => slotsBetween(bad(more), from, to), () => slotRoom(bad(more))]) {
      expect(call).toThrow(TypeError);
      expect(call).toThrow(new RegExp(`^${member}:`));
    }
  });

  it.each([
    ['from', 'yesterday', to],
    ['from', '2027-02-30T00:00:00Z', to],
    ['to', from, '2027-01-08'],
    ['to', to, from],
    ['to', from, '2028-02-05T00:00:00.001Z'],
  ])('names %s for %s to %s', (member, start, end) => {
    expect(() => slotsBetween(plan(), start, end)).toThrow(TypeError);
    expect(() => slotsBetween(plan(), start, end)).toThrow(new RegExp(`^${member}:`));
  });

  it('takes 400 days, and an empty span', () => {
    expect(slotsBetween(plan(), from, '2028-02-05T00:00:00.000Z').length).toBeGreaterThan(390);
    expect(slotsBetween(plan(), from, from)).toEqual([]);
  });
});
