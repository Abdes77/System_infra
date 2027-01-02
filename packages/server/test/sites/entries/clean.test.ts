// The job `sites.entries.clean` (track TWS8, step S05; autobuild/SPEC.md Q45.804, Q45.809): suspect
// forms after 30 days and entries without a lead after 12 months, to the day by a clock the test sets;
// 1,000 of them in slices, in a process that is killed half-way; what it never removes, and what it says of
// those that are held for too long. Tenants of this file only.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { type JobContext, jobByName, registeredSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import {
  cleanSiteEntries,
  ENTRIES_CLEAN_SLICE,
  SITES_ENTRIES_CLEAN_JOB,
  SITES_ENTRIES_FORGET_JOB,
} from '../../../src/sites/entries/clean-job.ts';
import { entryHooks } from '../../../src/sites/entries/job.ts';
import { inChange, outcomesOf, tracesOf } from '../seams-support.ts';
import { idsOf, jobContext, plant } from './erase-support.ts';
import {
  auditOf,
  entryOf,
  holdingEntry,
  type LeadSide,
  leadSide,
  leadsWith,
  someone,
  staffLead,
  until,
  work,
} from './lead-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const made: string[] = [];
const own = async (): Promise<LeadSide> => {
  const side = await leadSide();
  made.push(side.t.tenantId);
  return side;
};
beforeAll(() => {
  resetJobs();
  registerServerJobs();
});
afterEach(() => {
  delete entryHooks.at;
  vi.restoreAllMocks();
});
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  for (const tenantId of made) await purgeTenant(tenantId);
});

const context = (side: LeadSide): JobContext => jobContext(side, SITES_ENTRIES_CLEAN_JOB);
const clean = (side: LeadSide, now: string) =>
  cleanSiteEntries(context(side), { now: new Date(now) });
const AGAIN = { again: { afterSeconds: 1 } };

it('both jobs are defined once, under core and for an account that only keeps its records', () => {
  registerServerJobs();
  const both = { feature: 'core', account: 'records' };
  expect(jobByName(SITES_ENTRIES_FORGET_JOB)).toMatchObject({ queue: 'automation', ...both });
  expect(jobByName(SITES_ENTRIES_CLEAN_JOB)).toMatchObject({ queue: 'bulk', ...both });
  expect(registeredSchedules().filter((s) => s.name === SITES_ENTRIES_CLEAN_JOB)).toEqual([
    expect.objectContaining({ everySeconds: 86_400 }),
  ]);
});

describe('what is over', { timeout: 30_000 }, () => {
  it('a suspect form after 30 days, to the second', async () => {
    const side = await own();
    const other = await own();
    const at = '2026-03-01T10:00:00.000Z';
    const [suspect, waits, held] = await plant(side, [
      { suspect: true, at },
      { at },
      { suspect: true, state: 'held', kind: 'booking', at },
    ]);
    const theirs = await plant(other, [{ id: suspect, suspect: true, at }]);
    expect(await clean(side, '2026-03-31T10:00:00.000Z')).toBeUndefined();
    expect(await idsOf(side)).toHaveLength(3);
    expect(await auditOf(side, side.t.tenantId)).not.toContain('site.entries.clean');

    expect(await clean(side, '2026-03-31T10:00:01.000Z')).toBeUndefined();
    expect(await idsOf(side)).toEqual([waits, held].sort());
    expect(await idsOf(other)).toEqual(theirs);
    const count = async () =>
      (await auditOf(side, side.t.tenantId)).filter((a) => a === 'site.entries.clean').length;
    expect(await count()).toBe(1);
    // Nothing left: nothing is written.
    expect(await clean(side, '2026-03-31T10:00:01.000Z')).toBeUndefined();
    expect(await count()).toBe(1);
  });

  for (const [what, at, last, over] of [
    ['a year', '2026-03-31T10:00:00Z', '2027-03-31T10:00:00Z', '2027-03-31T10:00:01Z'],
    ['from a 29 February', '2028-02-29T10:00:00Z', '2029-02-28T10:00:00Z', '2029-03-01T00:00:00Z'],
    ['to a 29 February', '2027-03-01T10:00:00Z', '2028-02-29T23:59:59Z', '2028-03-01T10:00:01Z'],
  ] as const) {
    it(`an entry without a lead after 12 months: ${what}`, async () => {
      const side = await own();
      const lead = await staffLead(side, {});
      await plant(side, [
        { at },
        { state: 'failed', at },
        // Its lead was deleted since.
        { state: 'done', at },
      ]);
      const kept = await plant(side, [
        { state: 'held', kind: 'order', at },
        { state: 'done', recordId: lead.id, at },
        // Its lead is being made.
        { recordId: newId(), makes: true, at },
      ]);
      const said = vi.spyOn(console, 'warn').mockImplementation(() => {});
      await clean(side, last);
      expect(await idsOf(side)).toHaveLength(6);
      expect(said).not.toHaveBeenCalled();

      await clean(side, over);
      expect(await idsOf(side)).toEqual(kept.toSorted());
      // The held one is only reported, by its number.
      expect(said.mock.calls).toEqual([
        ['sites.entries.held_long', { tenantId: side.t.tenantId, entries: 1, oldest: kept[0] }],
      ]);
      expect(await tracesOf(side.t)).not.toContain('Anna');
    });
  }
});

/** One run of the job in a process of its own, dead before its commit; the signal that ended it. */
function killedRun(tenantId: string): string | null {
  const code = `
    const { getTenantDb } = await import('./packages/db/src/index.ts');
    const { cleanSiteEntries } = await import('./packages/server/src/sites/entries/clean-job.ts');
    const actor = { userId: null, staffId: null, requestId: 'killed' };
    await cleanSiteEntries(
      { tenantId: '${tenantId}', db: getTenantDb('${tenantId}'), actor },
      { deleted: () => process.kill(process.pid, 'SIGKILL') },
    );`;
  const run = spawnSync(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '--eval', code],
    { cwd: resolve(__dirname, '../../../../..'), encoding: 'utf8', timeout: 60_000 },
  );
  if (run.signal !== 'SIGKILL') throw new Error(run.stderr);
  return run.signal;
}

describe('beside others', { timeout: 60_000 }, () => {
  it('an entry somebody works on is passed over', async () => {
    const side = await own();
    const at = '2020-01-01T00:00:00Z';
    const [busy, idle] = (await plant(side, [{ at }, { at }])) as [string, string];
    const held = await holdingEntry(side, busy);
    await cleanSiteEntries(context(side));
    await held.release();
    expect(await idsOf(side)).toEqual([busy]);
    expect(idle).not.toBe(busy);
  });

  it('never one whose lead is being made; taken before that, no lead is made', async () => {
    const side = await own();
    for (const seam of ['a', 'b', 'c'] as const) {
      const who = someone();
      const [id] = (await plant(side, [{ person: who, at: '2020-01-01T00:00:00Z' }])) as [string];
      entryHooks.at = async (now) => {
        if (now === seam) await cleanSiteEntries(context(side));
      };
      await inChange(side.t, (tx) =>
        writeEvent(tx, { topic: 'job.sites.entry', payload: { entryId: id } }),
      );
      expect((await work(side)).map((run) => run.outcome)).toEqual(['done']);
      const leads = await leadsWith(side, who.email);
      if (seam === 'a') {
        expect(leads).toEqual([]);
        expect(await idsOf(side)).not.toContain(id);
        continue;
      }
      expect(leads).toHaveLength(1);
      expect(await entryOf(side, id)).toMatchObject({ state: 'done', record_id: leads[0]?.id });
    }
    expect(await outcomesOf(side.t)).toHaveLength(2);
  });

  it('1,000 entries: killed half-way, and the next run goes on', async () => {
    const side = await own();
    const at = '2020-01-01T00:00:00Z';
    const other = await own();
    const theirs = await plant(other, [{ at }, { suspect: true, at }]);
    const kept = await plant(side, [{ person: someone() }]);
    await plant(
      side,
      Array.from({ length: 1_000 }, (_, i) => ({ at, suspect: i % 2 === 0 })),
    );
    const left = async () => (await idsOf(side)).length - kept.length;
    expect(await cleanSiteEntries(context(side))).toEqual(AGAIN);
    expect(await cleanSiteEntries(context(side))).toEqual(AGAIN);
    expect(await left()).toBe(1_000 - 2 * ENTRIES_CLEAN_SLICE);
    // The third run is a process that is killed with its slice deleted and nothing committed.
    expect(killedRun(side.t.tenantId)).toBe('SIGKILL');
    expect(await left()).toBe(1_000 - 2 * ENTRIES_CLEAN_SLICE);

    // The queue's own runner, as the schedule starts it: it goes on by itself to the end.
    await inChange(side.t, (tx) =>
      writeEvent(tx, { topic: `job.${SITES_ENTRIES_CLEAN_JOB}`, payload: {} }),
    );
    let runs = 0;
    await until(
      'the end of the cleaning',
      async () => {
        const ran = await runJobsUntilIdle({ tenantIds: [side.t.tenantId] });
        runs += ran.filter((run) => run.job === SITES_ENTRIES_CLEAN_JOB).length;
        return (await left()) === 0;
      },
      30_000,
    );
    expect(runs).toBeGreaterThanOrEqual(3);
    expect(await idsOf(side)).toEqual(kept);
    expect(await idsOf(other)).toEqual(theirs.toSorted());
  });
});
