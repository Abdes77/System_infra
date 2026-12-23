// T02AS11: a worker's tenant transactions have the worker's limit of 30 s (design part-02 2.10):
// a job run by a worker process (the fixture, started as the product starts one) sees
// `idle_in_transaction_session_timeout` of 32 s inside `ctx.db.read`, and the statement timeout
// of 10 s, the smaller value. Both worker entries and the fixture set the limit before they start
// the worker.
import { type ChildProcess, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Actor } from '@erp/db';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { enqueueJob } from '../src/index.ts';
import { defineWorkerTestJobs, type WorkerTestJobs } from './fixtures/worker-child.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const root = fileURLToPath(new URL('../../..', import.meta.url));
const childFile = fileURLToPath(new URL('./fixtures/worker-child.ts', import.meta.url));

/** The files that start a worker, each of which must set the worker's limit first. */
const WORKER_ENTRIES = [
  'apps/worker/src/main.ts',
  'apps/admin/server/worker.ts',
  'packages/jobs/test/fixtures/worker-child.ts',
];

const actor = (): Actor => ({ userId: null, staffId: newId(), requestId: newId() });

describe('the transaction limit of a worker', () => {
  const suffix = newId().replaceAll('-', '').slice(-12);
  let scratch: ScratchQueue;
  let t: TestTenant;
  let jobs: WorkerTestJobs;
  let child: ChildProcess | null = null;

  beforeAll(async () => {
    scratch = await scratchQueue({ retryDelay: 0, retryLimit: 1 });
    const plan = `workerlimitplan${newId().replaceAll('-', '').slice(-12)}`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
        [plan],
      );
    });
    t = await createTestTenant({ planKey: plan });
    jobs = defineWorkerTestJobs(suffix);
  }, 30_000);

  afterAll(async () => {
    if (child && child.exitCode === null) {
      const exited = new Promise((resolve) => child?.once('exit', resolve));
      child.kill('SIGTERM');
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 10_000))]);
      if (child.exitCode === null) child.kill('SIGKILL');
    }
    if (t) {
      await withConn('dispatch', 'tenant', async (c) => {
        await c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
        await c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]);
      });
      await purgeTenant(t.tenantId);
    }
    await scratch?.drop();
  }, 30_000);

  it.each(WORKER_ENTRIES)('%s calls setTransactionLimitMs(30000) before startWorker', (file) => {
    const text = readFileSync(join(root, file), 'utf8');
    const limit = text.indexOf('setTransactionLimitMs(30000);');
    const start = text.search(/=\s*await startWorker\(/);
    expect(limit).toBeGreaterThan(-1);
    expect(start).toBeGreaterThan(-1);
    expect(limit).toBeLessThan(start);
    // The fixture sets it only when it runs as the worker: importing it sets nothing.
    if (file.includes('fixtures')) {
      expect(text.indexOf('import.meta.url === pathToFileURL')).toBeLessThan(limit);
    }
  });

  it('a job run by the worker sees idle_in_transaction_session_timeout of 32 s inside ctx.db.read', async () => {
    const ref = await commitChange(getTenantDb(t.tenantId), {
      actor: actor(),
      action: 'workertest.queue',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => enqueueJob(tx, jobs.limit.name, {}),
      audit: () => ({}),
      events: () => [{ topic: 'workertest.queued', payload: {} }],
    });
    // The worker's own limit decides, not the one of the test processes.
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      TSX_TSCONFIG_PATH: join(root, 'tools/dev/tsconfig.json'),
    };
    delete env.TENANT_TX_LIMIT_MS;
    const config = { suffix, schema: scratch.schema, tenantId: t.tenantId, stopGraceMs: 3_000 };
    const proc = spawn(process.execPath, ['--import', 'tsx', childFile, JSON.stringify(config)], {
      cwd: root,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child = proc;
    const lines: string[] = [];
    const line = await new Promise<string>((resolve, reject) => {
      const pattern = new RegExp(`^limit ${ref} `);
      const timer = setTimeout(
        () => reject(new Error(`no line "limit ${ref}" within 20 s:\n${lines.join('\n')}`)),
        20_000,
      );
      const take = (chunk: Buffer) => {
        lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
        const found = lines.find((l) => pattern.test(l));
        if (found) {
          clearTimeout(timer);
          resolve(found);
        }
      };
      proc.stdout?.on('data', take);
      proc.stderr?.on('data', take);
    });
    expect(line).toBe(`limit ${ref} 32s 10s`);
    const exited = new Promise((resolve) => proc.once('exit', resolve));
    proc.kill('SIGTERM');
    await exited;
    expect(proc.exitCode).toBe(0);
  }, 40_000);
});
