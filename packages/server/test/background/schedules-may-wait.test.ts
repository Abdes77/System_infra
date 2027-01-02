// TS6CS03: which of the product's schedules carry `mayWait` (docs/HOWTO.md "Add a schedule"): a
// sleeping dedicated database never wakes for these, so each stands here only because its handler
// does nothing, or a repair that may come late, unless somebody wrote to the tenant's
// data. Whoever adds one reads the handler first and names it here.

import { closeConnections } from '@erp/db/testing';
import { registeredSchedules } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

it('may-wait: exactly the schedules whose handler was read for it, and none that looks outside or at the calendar', () => {
  resetJobs();
  registerServerJobs();
  const all = registeredSchedules();
  expect(
    all
      .filter((s) => s.mayWait)
      .map((s) => s.name)
      .sort(),
  ).toEqual([
    'inbox.sweep',
    'limits.measure',
    'records.counts',
    'records.index.fill',
    'schedule.holds.sweep',
    'sites.states',
    // Folds page views, which are rows written to the tenant's own data (TWS3S09).
    'sites.visits',
    // Deletes by age, and reckons with a pass that comes two hours after the last (TWS3S11).
    'sites.visits-clean',
  ]);
  const waking = all.filter((s) => !s.mayWait).map((s) => s.name);
  for (const name of ['inbox.email.poll', 'connections.oauth.refresh', 'notifications.digest']) {
    expect(waking).toContain(name);
  }
});
