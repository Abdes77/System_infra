// `stats().due`: `oldestSeconds` is how long the pointer due longest has been due (`run_at`), never
// how old a pointer is; `count` is every pointer. In a database of its own, because the numbers are
// over all of `jobs.due` and other files leave pointers in the shared one.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLAIM_SECONDS, openQueue, type Queue } from '../src/queue.ts';
import { psql } from './dated/scratch.ts';
import { createScratch, dropScratch, envFor, SCRATCH_TIMEOUT_MS } from './registry/scratch.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

let db = '';
let queue: Queue | undefined;

beforeAll(async () => {
  db = await createScratch('erp_ts6a_lag_');
  queue = await openQueue({ env: envFor(db) });
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await queue?.close({ timeoutMs: 1000 });
  dropScratch(db);
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  psql('delete from jobs.due', db);
});

/** One pointer, due at now() + `runAt` and written at now() + `createdAt` (SQL intervals). */
function pointer(runAt: string, createdAt: string): void {
  psql(
    `insert into jobs.due (tenant_id, outbox_id, topic, run_at, created_at)
     values ('${randomUUID()}', '${randomUUID()}', 'job.lag.test',
             now() + interval '${runAt}', now() + interval '${createdAt}')`,
    db,
  );
}

const due = async () => (await (queue as Queue).stats()).due;

describe('stats().due', () => {
  it('no pointer: nothing waits', async () => {
    expect(await due()).toEqual({ count: 0, oldestSeconds: 0 });
  });

  it('a pointer due tomorrow is counted and is no lag, however long ago it was written', async () => {
    pointer('1 day', '-3 days');
    expect(await due()).toEqual({ count: 1, oldestSeconds: 0 });
  });

  it('a due pointer counts from the time it was due, beside older pointers due later', async () => {
    pointer('1 day', '-3 days');
    pointer('-11 minutes', '-2 days');
    pointer('-1 minute', '-1 day');
    const { count, oldestSeconds } = await due();
    expect(count).toBe(3);
    expect(oldestSeconds).toBeGreaterThanOrEqual(660);
    expect(oldestSeconds).toBeLessThan(720);
  });

  it('a pointer written with a past time waits only since it was written', async () => {
    for (const past of ['-6 years', '-126 years']) {
      psql('delete from jobs.due', db);
      pointer(past, '0 seconds');
      const { count, oldestSeconds } = await due();
      expect(count).toBe(1);
      expect(oldestSeconds).toBeLessThan(60);
    }
    // Not taken, it becomes lag from then on.
    psql(`update jobs.due set created_at = now() - interval '11 minutes'`, db);
    const { oldestSeconds } = await due();
    expect(oldestSeconds).toBeGreaterThanOrEqual(660);
    expect(oldestSeconds).toBeLessThan(720);
  });

  it('a pointer planned again for later counts from its new time', async () => {
    pointer('-11 minutes', '-11 minutes');
    expect((await due()).oldestSeconds).toBeGreaterThanOrEqual(660);
    psql(`update jobs.due set run_at = now() + interval '1 hour'`, db);
    expect(await due()).toEqual({ count: 1, oldestSeconds: 0 });
    psql(`update jobs.due set run_at = now() - interval '2 minutes'`, db);
    const { oldestSeconds } = await due();
    expect(oldestSeconds).toBeGreaterThanOrEqual(120);
    expect(oldestSeconds).toBeLessThan(180);
  });

  it('a pointer claimed over and over and never deleted keeps its lag; deleted, it is none', async () => {
    const q = queue as Queue;
    pointer('0 seconds', '0 seconds');
    let seqs: string[] = [];
    for (let n = 1; n <= 12; n++) {
      seqs = (await q.claimDue()).map((p) => p.seq);
      expect(seqs).toHaveLength(1);
      // Just claimed for the nth time: it has waited the n - 1 leases before this one.
      const { oldestSeconds } = await due();
      expect(oldestSeconds).toBeGreaterThanOrEqual((n - 1) * CLAIM_SECONDS);
      expect(oldestSeconds).toBeLessThan(n * CLAIM_SECONDS);
      // The lease ends: the row moves back instead of the clock forward.
      psql(
        `update jobs.due set run_at = run_at - interval '${CLAIM_SECONDS} seconds',
                             created_at = created_at - interval '${CLAIM_SECONDS} seconds'`,
        db,
      );
    }
    expect((await due()).oldestSeconds).toBeGreaterThanOrEqual(12 * CLAIM_SECONDS);
    await q.deleteDue(seqs);
    expect(await due()).toEqual({ count: 0, oldestSeconds: 0 });
  });
});
