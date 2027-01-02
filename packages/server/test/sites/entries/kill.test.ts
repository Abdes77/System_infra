// The job `sites.entry` killed with SIGKILL at every seam, in a process of its own (track TWS8, step
// S03), and run again by the queue's runner: one lead, one outcome, and the entry is done. A dead
// process takes its queue with it; `rebuildPointers` queues again what is not recorded as done, as
// after the loss of any queue. Tenants of this file only.
import { writeEvent } from '@erp/db';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { rebuildPointers } from '@erp/jobs';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import { entryHooks } from '../../../src/sites/entries/job.ts';
import { inChange, outcomesOf } from '../seams-support.ts';
import { EntryRunner } from './entry-runner.ts';
import {
  auditOf,
  bind,
  entryOf,
  holding,
  type LeadSide,
  leadSide,
  leadsWith,
  send,
  someone,
  until,
  waitingBehind,
  work,
} from './lead-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const made: string[] = [];
const runners: EntryRunner[] = [];
const start = async (): Promise<EntryRunner> => {
  const runner = await EntryRunner.start();
  runners.push(runner);
  return runner;
};
const own = async (opts: { bound?: boolean } = {}): Promise<LeadSide> => {
  const side = await leadSide(opts);
  made.push(side.t.tenantId);
  return side;
};
let side: LeadSide;

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  side = await own();
}, 60_000);
afterEach(() => {
  delete entryHooks.at;
});
afterAll(async () => {
  for (const runner of runners) await runner.kill();
  resetJobs();
  await closeJobsHarness();
  for (const tenantId of made) await purgeTenant(tenantId);
});

/** Queues again what the dead process had taken, and runs it. */
const again = async (of: LeadSide) => {
  await rebuildPointers({ tenantId: of.t.tenantId });
  return work(of);
};
/** One lead of this person, one outcome of this entry. */
async function expectOne(of: LeadSide, entryId: string, email: string): Promise<string> {
  const [lead, ...more] = await leadsWith(of, email);
  expect(more).toEqual([]);
  expect(await entryOf(of, entryId)).toMatchObject({
    state: 'done',
    error_code: null,
    record_id: lead?.id,
  });
  const outcomes = (await outcomesOf(of.t)).filter((o) => o.source_id === entryId);
  expect(outcomes.map((o) => o.record_id)).toEqual([lead?.id]);
  return lead?.id as string;
}

describe('killed at a seam', { timeout: 60_000 }, () => {
  // What is there when the process is dead.
  const seams = {
    a: { fixed: false, leads: 0 },
    b: { fixed: true, leads: 0 },
    c: { fixed: true, leads: 1 },
    d: { fixed: true, leads: 1 },
  } as const;
  for (const seam of ['a', 'b', 'c', 'd'] as const) {
    it(`after ${seam === 'd' ? 'the last statement of d, before its commit' : seam}`, async () => {
      const who = someone();
      const entryId = await send(side, { person: who });
      await (await start()).dieAt(side, seam);
      const dead = await entryOf(side, entryId);
      expect(dead.state).toBe('received');
      expect(dead.record_id !== null).toBe(seams[seam].fixed);
      expect(await leadsWith(side, who.email)).toHaveLength(seams[seam].leads);
      expect((await outcomesOf(side.t)).filter((o) => o.source_id === entryId)).toEqual([]);

      expect((await again(side)).map((run) => run.outcome)).toEqual(['done']);
      const leadId = await expectOne(side, entryId, who.email);
      if (seams[seam].fixed) expect(leadId).toBe(dead.record_id);
      // Nothing is left to do.
      expect(await again(side)).toEqual([]);
      expect((await auditOf(side, entryId)).filter((a) => a === 'site.entry.done')).toHaveLength(1);
    });
  }

  it('right after a code was written: it is tried again', async () => {
    const unbound = await own({ bound: false });
    const who = someone();
    const entryId = await send(unbound, { person: who });
    // The runner locks the event to record it as done: not before this is let go.
    const held = await holding(unbound, async (c) => {
      for (const table of ['outbox', 'outbox_v2']) {
        await c.query(
          `select 1 from tenant.${table}
            where tenant_id = $1::uuid and topic = 'job.sites.entry' for update`,
          [unbound.t.tenantId],
        );
      }
    });
    const runner = await start();
    const lost = runner.run(unbound).catch((error: unknown) => error);
    await until(
      'the code',
      async () => (await entryOf(unbound, entryId)).error_code === 'no_binding',
    );
    await until('the record of the run', async () => (await waitingBehind(unbound, held.pid)) > 0);
    await runner.kill();
    expect(await lost).toBeInstanceOf(Error);
    await held.release();

    expect((await again(unbound)).map((run) => run.outcome)).toEqual(['done']);
    expect(await entryOf(unbound, entryId)).toMatchObject({
      state: 'received',
      error_code: 'no_binding',
    });
    await bind(unbound, unbound.ids);
    await work(unbound);
    await expectOne(unbound, entryId, who.email);
  });
});

it('the entry that makes the lead is done before the other one of this person gets to c', async () => {
  const who = someone();
  const first = await send(side, { person: who });
  // Its lead is fixed and not made, and nobody works on it.
  await (await start()).dieAt(side, 'b');
  const fixed = await entryOf(side, first);
  expect(fixed.lead_command_id).not.toBeNull();

  const other = await start();
  const second = await send(side, { person: who });
  let stood = false;
  entryHooks.at = async (seam, entryId) => {
    if (seam !== 'b' || entryId !== second) return;
    stood = true;
    expect(await entryOf(side, second)).toMatchObject({
      record_id: fixed.record_id,
      lead_command_id: null,
    });
    await inChange(side.t, async (tx) => {
      await writeEvent(tx, { topic: 'job.sites.entry', payload: { entryId: first } });
    });
    await other.run(side);
    expect((await entryOf(side, first)).state).toBe('done');
  };
  await work(side);
  expect(stood).toBe(true);
  expect(await expectOne(side, first, who.email)).toBe(fixed.record_id);
  expect(await expectOne(side, second, who.email)).toBe(fixed.record_id);
}, 60_000);
