// `nextRunAt` (step T08BS06): the fixed cases of the brief, the refusals, and a two-year sweep
// per zone and `every` that chains `nextRunAt` and compares it with an independent reference:
// local calendar dates enumerated in the test and mapped to UTC with `Intl` (not the package's
// helpers).
import { describe, expect, it } from 'vitest';
import { nextRunAt, type Trigger } from '../src/index.ts';

type Schedule = Extract<Trigger, { kind: 'schedule' }>;

const sched = (s: Omit<Schedule, 'kind'>): Schedule => ({ kind: 'schedule', ...s });
const at = (iso: string) => new Date(iso);
const run = (s: Schedule, after: string) => nextRunAt(s, at(after)).toISOString();

describe('nextRunAt fixed cases', () => {
  const sthlmDay = sched({ every: 'day', hour: 2, minute: 30, timeZone: 'Europe/Stockholm' });
  const sthlmHour = sched({ every: 'hour', minute: 30, timeZone: 'Europe/Stockholm' });
  const nyDay215 = sched({ every: 'day', hour: 2, minute: 15, timeZone: 'America/New_York' });
  const nyDay130 = sched({ every: 'day', hour: 1, minute: 30, timeZone: 'America/New_York' });
  const nyHour = sched({ every: 'hour', minute: 30, timeZone: 'America/New_York' });
  const tokyoDay = sched({ every: 'day', hour: 9, minute: 0, timeZone: 'Asia/Tokyo' });

  it('Europe/Stockholm: a skipped time fires at the transition, a repeated one at its first instant', () => {
    expect(run(sthlmDay, '2027-03-27T12:00Z')).toBe('2027-03-28T01:00:00.000Z');
    expect(run(sthlmDay, '2027-10-30T12:00Z')).toBe('2027-10-31T00:30:00.000Z');
    expect(run(sthlmDay, '2027-10-31T00:30:00Z')).toBe('2027-11-01T01:30:00.000Z');
    // `after` between the two instants of the repeated 02:30: the second is never returned.
    expect(run(sthlmDay, '2027-10-31T01:00:00Z')).toBe('2027-11-01T01:30:00.000Z');
  });

  it('Europe/Stockholm hourly: the skipped hour has no firing, the repeated hour fires twice', () => {
    expect(run(sthlmHour, '2027-03-28T00:30Z')).toBe('2027-03-28T01:30:00.000Z');
    expect(run(sthlmHour, '2027-10-31T00:30Z')).toBe('2027-10-31T01:30:00.000Z');
  });

  it('America/New_York', () => {
    expect(run(nyDay215, '2027-03-13T12:00Z')).toBe('2027-03-14T07:00:00.000Z');
    expect(run(nyDay130, '2027-11-06T12:00Z')).toBe('2027-11-07T05:30:00.000Z');
    expect(run(nyDay130, '2027-11-07T05:30:00.000Z')).toBe('2027-11-08T06:30:00.000Z');
    expect(run(nyHour, '2027-03-14T06:30Z')).toBe('2027-03-14T07:30:00.000Z');
    expect(run(nyHour, '2027-11-07T05:30Z')).toBe('2027-11-07T06:30:00.000Z');
  });

  it('Asia/Tokyo: strictly after, even when `after` is exactly a firing', () => {
    expect(run(tokyoDay, '2027-01-01T00:00:00Z')).toBe('2027-01-02T00:00:00.000Z');
    expect(run(tokyoDay, '2026-12-31T23:59:59.999Z')).toBe('2027-01-01T00:00:00.000Z');
  });

  it('seconds and milliseconds of the result are zero', () => {
    expect(run(sthlmHour, '2027-05-01T10:29:59.999Z')).toBe('2027-05-01T10:30:00.000Z');
    expect(run(sthlmHour, '2027-05-01T10:30:00.001Z')).toBe('2027-05-01T11:30:00.000Z');
  });

  it('weekly and monthly', () => {
    const week = sched({ every: 'week', weekday: 1, hour: 8, minute: 0, timeZone: 'UTC' });
    expect(run(week, '2027-01-01T00:00Z')).toBe('2027-01-04T08:00:00.000Z'); // a Friday
    expect(run(week, '2027-01-04T08:00Z')).toBe('2027-01-11T08:00:00.000Z');
    const month = sched({ every: 'month', monthDay: 28, hour: 0, minute: 0, timeZone: 'UTC' });
    expect(run(month, '2027-01-28T00:00Z')).toBe('2027-02-28T00:00:00.000Z');
    expect(run(month, '2027-12-28T00:00Z')).toBe('2028-01-28T00:00:00.000Z');
  });

  it('a 30-minute zone fires hourly at its local minute', () => {
    const india = sched({ every: 'hour', minute: 0, timeZone: 'Asia/Kolkata' });
    expect(run(india, '2027-01-01T00:00Z')).toBe('2027-01-01T00:30:00.000Z');
  });
});

describe('nextRunAt refuses what the shape refuses', () => {
  const ok = sched({ every: 'day', hour: 2, minute: 30, timeZone: 'Europe/Stockholm' });
  const bad: [string, unknown][] = [
    ['minute 60', { ...ok, minute: 60 }],
    ['minute 1.5', { ...ok, minute: 1.5 }],
    ['hour 24', { ...ok, hour: 24 }],
    ['an hourly schedule with an hour', { ...ok, every: 'hour' }],
    [
      'a daily schedule without an hour',
      { kind: 'schedule', every: 'day', minute: 0, timeZone: 'UTC' },
    ],
    ['a weekly schedule without a weekday', { ...ok, every: 'week' }],
    ['a weekday on a daily schedule', { ...ok, weekday: 1 }],
    ['monthDay 29', { ...ok, every: 'month', monthDay: 29 }],
    ['a monthly schedule without monthDay', { ...ok, every: 'month' }],
    ['an unknown zone', { ...ok, timeZone: 'Mars/Olympus' }],
    ['an offset as zone', { ...ok, timeZone: '+01:00' }],
    ['an unknown member', { ...ok, extra: 1 }],
    ['another trigger kind', { kind: 'button' }],
  ];
  it.each(bad)('%s', (_, trigger) => {
    expect(() => nextRunAt(trigger as Schedule, at('2027-01-01T00:00Z'))).toThrow(RangeError);
  });
  it('an invalid date', () => {
    expect(() => nextRunAt(ok, new Date(Number.NaN))).toThrow(RangeError);
  });
});

// ---------------------------------------------------------------------------------------------
// The independent reference.

const SWEEP_START = Date.parse('2027-01-01T00:00:00Z');
const SWEEP_END = Date.parse('2029-01-01T00:00:00Z');

const refFormatters = new Map<string, Intl.DateTimeFormat>();
/** The local wall time of an instant as `YYYY-MM-DDTHH:mm`. */
function refWall(zone: string, ms: number): string {
  let f = refFormatters.get(zone);
  if (f === undefined) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    refFormatters.set(zone, f);
  }
  const p = Object.fromEntries(f.formatToParts(ms).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

const pad = (n: number) => String(n).padStart(2, '0');
const wallText = (y: number, mo: number, d: number, h: number, mi: number) =>
  `${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}`;

/** Every offset (minutes, whole quarter hours) the zone uses around the sweep, sampled every six hours. */
function offsetsOf(zone: string): number[] {
  const seen = new Set<number>();
  for (let t = SWEEP_START - 3 * 86_400_000; t < SWEEP_END + 3 * 86_400_000; t += 6 * 3_600_000) {
    const [date, time] = refWall(zone, t).split('T') as [string, string];
    const [y, mo, d] = date.split('-').map(Number) as [number, number, number];
    const [h, mi] = time.split(':').map(Number) as [number, number];
    seen.add((Date.UTC(y, mo - 1, d, h, mi) - t) / 60_000);
  }
  return [...seen];
}

/** Every instant whose local wall time is the given one, earliest first. */
function instantsOf(
  zone: string,
  offsets: number[],
  y: number,
  mo: number,
  d: number,
  h: number,
  mi: number,
): number[] {
  // `mi` may pass 59 (the gap search steps minute by minute): normalise through the calendar.
  const naive = Date.UTC(y, mo - 1, d, h, mi);
  const n = new Date(naive);
  const want = wallText(
    n.getUTCFullYear(),
    n.getUTCMonth() + 1,
    n.getUTCDate(),
    n.getUTCHours(),
    n.getUTCMinutes(),
  );
  const found = offsets.map((o) => naive - o * 60_000).filter((t) => refWall(zone, t) === want);
  return [...new Set(found)].sort((a, b) => a - b);
}

interface LocalDate {
  y: number;
  mo: number;
  d: number;
  isoWeekday: number;
}
/** The local calendar dates around the sweep. */
function calendar(): LocalDate[] {
  const out: LocalDate[] = [];
  for (let k = 0; ; k++) {
    const day = new Date(Date.UTC(2026, 11, 29 + k));
    if (day.getTime() > Date.UTC(2029, 0, 3)) return out;
    out.push({
      y: day.getUTCFullYear(),
      mo: day.getUTCMonth() + 1,
      d: day.getUTCDate(),
      isoWeekday: ((day.getUTCDay() + 6) % 7) + 1,
    });
  }
}

function reference(s: Schedule): number[] {
  const offsets = offsetsOf(s.timeZone);
  const out: number[] = [];
  for (const date of calendar()) {
    const { y, mo, d } = date;
    if (s.every === 'hour') {
      for (let h = 0; h < 24; h++)
        out.push(...instantsOf(s.timeZone, offsets, y, mo, d, h, s.minute));
      continue;
    }
    if (s.every === 'week' && date.isoWeekday !== s.weekday) continue;
    if (s.every === 'month' && d !== s.monthDay) continue;
    const hour = s.hour ?? 0;
    // A repeated wall time: its first instant. A skipped one: the first local minute that exists.
    for (let k = 0; k < 24 * 60; k++) {
      const found = instantsOf(s.timeZone, offsets, y, mo, d, hour, s.minute + k);
      if (found.length > 0) {
        out.push(found[0] as number);
        break;
      }
    }
  }
  return out.filter((t) => t > SWEEP_START && t < SWEEP_END).sort((a, b) => a - b);
}

function chain(s: Schedule): number[] {
  const out: number[] = [];
  let t = new Date(SWEEP_START);
  for (;;) {
    t = nextRunAt(s, t);
    if (t.getTime() >= SWEEP_END) return out;
    out.push(t.getTime());
  }
}

const iso = (l: number[]) => l.map((t) => new Date(t).toISOString());

const sweeps: [string, Schedule][] = [];
for (const zone of ['Europe/Stockholm', 'America/New_York', 'Asia/Tokyo']) {
  const z = { timeZone: zone };
  sweeps.push([`${zone} hour :30`, sched({ every: 'hour', minute: 30, ...z })]);
  sweeps.push([`${zone} day 02:30`, sched({ every: 'day', hour: 2, minute: 30, ...z })]);
  sweeps.push([
    `${zone} week Sunday 02:30`,
    sched({ every: 'week', weekday: 7, hour: 2, minute: 30, ...z }),
  ]);
}
sweeps.push([
  'Europe/Stockholm month 28 02:30',
  sched({ every: 'month', monthDay: 28, hour: 2, minute: 30, timeZone: 'Europe/Stockholm' }),
]);
sweeps.push([
  'Asia/Tokyo month 1 02:30',
  sched({ every: 'month', monthDay: 1, hour: 2, minute: 30, timeZone: 'Asia/Tokyo' }),
]);
sweeps.push([
  'America/New_York month 14 02:30',
  sched({ every: 'month', monthDay: 14, hour: 2, minute: 30, timeZone: 'America/New_York' }),
]);
sweeps.push([
  'America/New_York month 7 01:30',
  sched({ every: 'month', monthDay: 7, hour: 1, minute: 30, timeZone: 'America/New_York' }),
]);

describe('nextRunAt sweep 2027-01-01 to 2029-01-01', () => {
  it.each(sweeps)('%s', (_, s) => {
    const got = chain(s);
    const want = reference(s);
    expect(got.length).toBeGreaterThan(0);
    expect(iso(got)).toEqual(iso(want));
    for (let i = 1; i < got.length; i++)
      expect(got[i] as number).toBeGreaterThan(got[i - 1] as number);
    for (const t of got) expect(t % 60_000).toBe(0);
    if (s.every !== 'hour') {
      const walls = got.map((t) => refWall(s.timeZone, t));
      expect(new Set(walls).size).toBe(walls.length);
    }
  });

  it('the sweep meets the changes of clocks it is meant to', () => {
    const ny14 = chain(
      sched({ every: 'month', monthDay: 14, hour: 2, minute: 30, timeZone: 'America/New_York' }),
    );
    expect(iso(ny14)).toContain('2027-03-14T07:00:00.000Z'); // 02:30 skipped: the transition
    const ny7 = chain(
      sched({ every: 'month', monthDay: 7, hour: 1, minute: 30, timeZone: 'America/New_York' }),
    );
    expect(iso(ny7)).toContain('2027-11-07T05:30:00.000Z'); // 01:30 repeated: the first instant
    expect(iso(ny7)).not.toContain('2027-11-07T06:30:00.000Z');
    const hourly = chain(sched({ every: 'hour', minute: 30, timeZone: 'Europe/Stockholm' }));
    const autumn = iso(hourly).filter((t) => t >= '2027-10-31T00:00' && t < '2027-10-31T03:00');
    expect(autumn).toEqual([
      '2027-10-31T00:30:00.000Z',
      '2027-10-31T01:30:00.000Z',
      '2027-10-31T02:30:00.000Z',
    ]);
    expect(new Set(hourly.map((t) => refWall('Europe/Stockholm', t))).size).toBe(hourly.length - 2);
  });
});
