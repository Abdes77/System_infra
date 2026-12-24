// TFX2S01: a worker deletes the failures older than 90 days of each database it opens, but a
// worker scoped to `tenantIds` (a test worker) does not: `jobs.failures` is shared by the test
// files, and queue-tables.test.ts plants such a row and deletes it itself. The queue the worker
// opens is the real one on a scratch schema; only its `failures.deleteOlderThan` is replaced by a
// counter, so no row of the shared table is deleted here.
import { randomUUID } from 'node:crypto';
import { closeConnections, type ScratchQueue, scratchQueue, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startWorker, type WorkerHandle } from '../src/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const cleaned = vi.hoisted(() => ({ days: [] as number[] }));

vi.mock('@erp/db/queue', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db/queue')>();
  return {
    ...real,
    async openQueue(...args: Parameters<typeof real.openQueue>) {
      const queue = await real.openQueue(...args);
      const failures = {
        ...queue.failures,
        async deleteOlderThan(days: number) {
          cleaned.days.push(days);
          return 0;
        },
      };
      return { ...queue, failures };
    },
  };
});

let scratch: ScratchQueue;
const workers: WorkerHandle[] = [];

const start = async (tenantIds?: string[]): Promise<WorkerHandle> => {
  const worker = await startWorker({
    role: 'client',
    kind: 'worker',
    queues: ['interactive'],
    dispatch: false,
    schema: scratch.schema,
    databaseIds: ['main'],
    superviseIntervalSeconds: 1,
    stopGraceMs: 1_000,
    ...(tenantIds ? { tenantIds } : {}),
  });
  workers.push(worker);
  return worker;
};

beforeAll(async () => {
  scratch = await scratchQueue();
});

afterAll(async () => {
  await Promise.allSettled(workers.map((w) => w.stop()));
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.workers where id = any($1::uuid[])', [workers.map((w) => w.id)]),
  );
  await scratch?.drop();
});

describe('the cleanup of jobs.failures', () => {
  it('a worker deletes the failures older than 90 days when it opens a database; one scoped to tenantIds does not', async () => {
    const scoped = await start([randomUUID()]);
    await scoped.stop();
    expect(cleaned.days).toEqual([]);
    const unscoped = await start();
    await unscoped.stop();
    expect(cleaned.days).toEqual([90]);
  });
});
