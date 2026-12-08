// Tests of the KJ1 to KJ3 verdicts of `pnpm kpi:jobs` (tools/kpi/jobs.mjs): one lost event, one
// double effect, a p95 over its target and a measurement with too few samples each fail or
// throw. The measurement itself (worker processes, the queue) is not run here.
import { describe, expect, it } from 'vitest';
import { localDbEnv } from '../../../packages/db/src/env.ts';
import {
  DELAY_EVENTS,
  EVENTS,
  FAIR_EVENTS,
  FLOOD_JOBS,
  jobsDbEnv,
  KILLS,
  kj1Reading,
  kj2Reading,
  kj3Reading,
  PROBE_JOBS,
  p95,
} from '../jobs.mjs';

type Event = { id: string; processed: boolean; effects: Record<string, number> };

const fullEvents = (): Event[] =>
  Array.from({ length: EVENTS }, (_, i) => ({
    id: `e${i}`,
    processed: true,
    effects: Object.fromEntries(PROBE_JOBS.map((j) => [j, 1])),
  }));
const kills = (n = KILLS) =>
  Array.from({ length: n }, (_, i) => ({ pid: 1000 + i, gone: true, effects: 3 }));
const steady = (n: number, ms: number) => Array.from({ length: n }, () => ms);

describe('the jobs target', () => {
  it('jobsDbEnv names the URLs of localDbEnv("jobs")', () => {
    expect(jobsDbEnv()).toEqual(localDbEnv('jobs'));
  });
});

describe('p95', () => {
  it('takes the nearest rank', () => {
    const values = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(p95(values)).toBe(95);
    expect(p95([7])).toBe(7);
    expect(p95([])).toBeNull();
  });
});

describe('KJ1 delivery', () => {
  it('passes with every event done once by both jobs over five kills', () => {
    const r = kj1Reading({ events: fullEvents(), kills: kills() });
    expect(r).toMatchObject({ value: { lost: 0, twice: 0 }, pass: true });
    expect(r.detail).toContain('2000 events');
    expect(r.detail).toContain('5 kills');
    expect(r.detail).toContain('1000 (3 effects)');
  });

  it('fails on one event without processed_at', () => {
    const events = fullEvents();
    (events[17] as Event).processed = false;
    expect(kj1Reading({ events, kills: kills() })).toMatchObject({
      value: { lost: 1, twice: 0 },
      pass: false,
    });
  });

  it('fails on one event a job never recorded', () => {
    const events = fullEvents();
    (events[3] as Event).effects = { [PROBE_JOBS[0] as string]: 1 };
    expect(kj1Reading({ events, kills: kills() })).toMatchObject({
      value: { lost: 1, twice: 0 },
      pass: false,
    });
  });

  it('fails on one database effect twice', () => {
    const events = fullEvents();
    (events[9] as Event).effects[PROBE_JOBS[1] as string] = 2;
    expect(kj1Reading({ events, kills: kills() })).toMatchObject({
      value: { lost: 0, twice: 1 },
      pass: false,
    });
  });

  it('throws on fewer than 2,000 events', () => {
    expect(() => kj1Reading({ events: fullEvents().slice(1), kills: kills() })).toThrow(
      /fewer than 2000/,
    );
  });

  it('throws on fewer than five kills, counting only a gone process that had done work', () => {
    expect(() => kj1Reading({ events: fullEvents(), kills: kills(4) })).toThrow(/fewer than 5/);
    const idle = [...kills(4), { pid: 9, gone: true, effects: 0 }];
    expect(() => kj1Reading({ events: fullEvents(), kills: idle })).toThrow(/fewer than 5/);
    const alive = [...kills(4), { pid: 9, gone: false, effects: 4 }];
    expect(() => kj1Reading({ events: fullEvents(), kills: alive })).toThrow(/fewer than 5/);
  });
});

describe('KJ2 delay', () => {
  it('passes with a p95 of at most 3 s and names it', () => {
    const delays = [...steady(475, 800), ...steady(25, 3000)];
    const r = kj2Reading({ committed: DELAY_EVENTS, delaysMs: delays, waitedMs: 60000 });
    expect(r).toMatchObject({ value: 0.8, pass: true });
    expect(r.detail).toContain('p95 0.8 s');
    expect(r.detail).toContain('500 events');
  });

  it('fails with a p95 over 3 s', () => {
    const delays = [...steady(470, 800), ...steady(30, 3001)];
    expect(
      kj2Reading({ committed: DELAY_EVENTS, delaysMs: delays, waitedMs: 60000 }),
    ).toMatchObject({ value: 3, pass: false });
  });

  it('fails when an event never reached its handler', () => {
    const r = kj2Reading({ committed: DELAY_EVENTS, delaysMs: steady(499, 500), waitedMs: 60000 });
    expect(r.pass).toBe(false);
    expect(r.detail).toContain('1 never started');
  });

  it('throws on fewer than 500 events', () => {
    expect(() => kj2Reading({ committed: 499, delaysMs: steady(499, 500), waitedMs: 1 })).toThrow(
      /fewer than 500/,
    );
  });
});

describe('KJ3 fairness', () => {
  const base = { flood: FLOOD_JOBS, floodLeft: 1500, committed: FAIR_EVENTS, waitedMs: 60000 };

  it('passes with a p95 of at most 5 s beside the queued jobs', () => {
    const r = kj3Reading({ ...base, delaysMs: [...steady(95, 1200), ...steady(5, 9000)] });
    expect(r).toMatchObject({ value: 1.2, pass: true });
    expect(r.detail).toContain('p95 1.2 s');
    expect(r.detail).toContain('2000 automation jobs');
  });

  it('fails with a p95 over 5 s', () => {
    const r = kj3Reading({ ...base, delaysMs: [...steady(94, 1200), ...steady(6, 5001)] });
    expect(r.pass).toBe(false);
  });

  it('fails when a job never started', () => {
    expect(kj3Reading({ ...base, delaysMs: steady(99, 100) }).pass).toBe(false);
  });

  it('throws on too few events, too few queued jobs or no queued job left', () => {
    const delaysMs = steady(100, 100);
    expect(() => kj3Reading({ ...base, committed: 99, delaysMs })).toThrow(/fewer than 100/);
    expect(() => kj3Reading({ ...base, flood: 1999, delaysMs })).toThrow(/fewer than 2000/);
    expect(() => kj3Reading({ ...base, floodLeft: 0, delaysMs })).toThrow(/all started/);
  });
});
