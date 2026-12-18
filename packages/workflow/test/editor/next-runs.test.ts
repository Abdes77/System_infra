// Next run times (step T08DS02, docs/design/part-08.md 4.2a, Q8.41): literal UTC instants across
// changes of clocks, strictly after `after`, weekly and monthly, and the count's bounds.
import { describe, expect, it } from 'vitest';
import { workflowScheduleNextRuns } from '../../src/editor/index.ts';
import type { Trigger } from '../../src/index.ts';

type Schedule = Extract<Trigger, { kind: 'schedule' }>;

const sched = (s: Omit<Schedule, 'kind'>): Schedule => ({ kind: 'schedule', ...s });
const runs = (s: Schedule, after: string, count?: number) =>
  workflowScheduleNextRuns(s, new Date(after), count).map((d) => d.toISOString());

describe('workflowScheduleNextRuns', () => {
  it('daily 02:30 Europe/Berlin across the spring change: the skipped time fires at the transition', () => {
    const s = sched({ every: 'day', hour: 2, minute: 30, timeZone: 'Europe/Berlin' });
    expect(runs(s, '2026-03-27T12:00:00Z')).toEqual([
      '2026-03-28T01:30:00.000Z',
      '2026-03-29T01:00:00.000Z',
      '2026-03-30T00:30:00.000Z',
      '2026-03-31T00:30:00.000Z',
      '2026-04-01T00:30:00.000Z',
    ]);
  });

  it('hourly at :30 America/New_York across the autumn change: the repeated 01:30 fires twice', () => {
    const s = sched({ every: 'hour', minute: 30, timeZone: 'America/New_York' });
    expect(runs(s, '2026-11-01T04:00:00Z')).toEqual([
      '2026-11-01T04:30:00.000Z',
      '2026-11-01T05:30:00.000Z',
      '2026-11-01T06:30:00.000Z',
      '2026-11-01T07:30:00.000Z',
      '2026-11-01T08:30:00.000Z',
    ]);
  });

  it('daily 09:00 UTC: strictly after a run time', () => {
    const s = sched({ every: 'day', hour: 9, minute: 0, timeZone: 'UTC' });
    expect(runs(s, '2026-12-18T09:00:00Z', 3)).toEqual([
      '2026-12-19T09:00:00.000Z',
      '2026-12-20T09:00:00.000Z',
      '2026-12-21T09:00:00.000Z',
    ]);
  });

  it('weekly on Monday 08:00 Europe/Berlin', () => {
    const s = sched({ every: 'week', weekday: 1, hour: 8, minute: 0, timeZone: 'Europe/Berlin' });
    expect(runs(s, '2026-12-18T00:00:00Z', 3)).toEqual([
      '2026-12-21T07:00:00.000Z',
      '2026-12-28T07:00:00.000Z',
      '2027-01-04T07:00:00.000Z',
    ]);
  });

  it('monthly on the 28th at 10:00 America/New_York, across the spring change', () => {
    const s = sched({
      every: 'month',
      monthDay: 28,
      hour: 10,
      minute: 0,
      timeZone: 'America/New_York',
    });
    expect(runs(s, '2026-12-18T00:00:00Z')).toEqual([
      '2026-12-28T15:00:00.000Z',
      '2027-01-28T15:00:00.000Z',
      '2027-02-28T15:00:00.000Z',
      '2027-03-28T14:00:00.000Z',
      '2027-04-28T14:00:00.000Z',
    ]);
  });

  it('gives five by default and 1 to 20 on request', () => {
    const s = sched({ every: 'hour', minute: 0, timeZone: 'UTC' });
    expect(runs(s, '2026-12-18T00:00:00Z')).toHaveLength(5);
    expect(runs(s, '2026-12-18T00:00:00Z', 1)).toEqual(['2026-12-18T01:00:00.000Z']);
    const twenty = runs(s, '2026-12-18T00:00:00Z', 20);
    expect(twenty).toHaveLength(20);
    expect(twenty[19]).toBe('2026-12-18T20:00:00.000Z');
  });

  it('throws a RangeError for a count out of range and for an invalid trigger or date', () => {
    const s = sched({ every: 'day', hour: 9, minute: 0, timeZone: 'UTC' });
    for (const count of [0, 21, -1, 1.5, Number.NaN]) {
      expect(() => runs(s, '2026-12-18T00:00:00Z', count)).toThrow(RangeError);
    }
    const bad = { ...s, timeZone: 'Mars/Olympus_Mons' };
    expect(() => runs(bad, '2026-12-18T00:00:00Z')).toThrow(RangeError);
    const hourly = { ...s, every: 'hour' as const };
    expect(() => runs(hourly, '2026-12-18T00:00:00Z')).toThrow(RangeError);
    expect(() => workflowScheduleNextRuns(s, new Date(Number.NaN))).toThrow(RangeError);
  });
});
