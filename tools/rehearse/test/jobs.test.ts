// The job counts of the upgrade rehearsal (T02AS19) without the rehearsal: the build a worker
// writes into its heartbeat, and how `lost` and `twice` are made from the counts the database
// returns.

import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { jobCountsSql, jobsOf, TOPICS } from '../upgrade.mjs';
import { buildOf } from '../worker.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

describe('the rehearsal worker', () => {
  it('takes its build from BUILD_ID, trimmed, and null when empty', () => {
    expect(buildOf(' 20261208T100000Z-abc ')).toBe('20261208T100000Z-abc');
    expect(buildOf('')).toBeNull();
    expect(buildOf('   ')).toBeNull();
    expect(buildOf(undefined)).toBeNull();
  });
});

describe('the job counts', () => {
  const counts = {
    events: 100,
    updatedWithoutProbe: 0,
    createdWithoutProbeB: 0,
    unprocessed: 0,
    twice: 0,
    createdAfterBeatB: 12,
    createdBothAlive: 5,
    reachedBothAlive: 5,
  };

  it('adds the three kinds of lost event', () => {
    expect(jobsOf(counts)).toMatchObject({ events: 100, lost: 0, twice: 0 });
    const lost = jobsOf({
      ...counts,
      updatedWithoutProbe: 1,
      createdWithoutProbeB: 2,
      unprocessed: 4,
      twice: 1,
    });
    expect(lost).toMatchObject({ lost: 7, twice: 1 });
    expect(lost.created).toEqual({ afterBeatB: 12, bothAlive: 5, bothAliveReachedB: 5 });
  });

  it('counts the two topics of the load from its start, with the times quoted', () => {
    expect(TOPICS).toEqual(['record.created', 'record.updated']);
    const sql = jobCountsSql({
      since: '2026-12-08 10:00:00+00',
      beatB: "2026-12-08 10:01:00+00'",
      stopA: '2026-12-08 10:02:00+00',
    });
    expect(sql).toContain(`o.topic in ('record.created', 'record.updated')`);
    expect(sql).toContain(`o.created_at >= '2026-12-08 10:00:00+00'::timestamptz`);
    expect(sql).toContain(`'2026-12-08 10:01:00+00'''::timestamptz`);
    expect(sql).toContain(`d.job = 'rehearsal.probe.b'`);
    expect(sql).toContain(`action = 'rehearsal.probe'`);
  });
});
