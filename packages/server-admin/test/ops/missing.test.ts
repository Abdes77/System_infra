// The staff side on a host whose addresses of `erp_ops` lack, or sign in as another role (T12HS04b):
// nothing refuses to start. The staff API and the staff worker run as their own processes
// (apps/admin/server/{index,worker}.ts), the cron route in this one.
//
// In state A the work of a tenant is done as `erp_admin`, as before; in state B the database is `off`
// here and its job waits, with every attempt it had. Each process says once for each database as which
// role it reaches it and why, health answers 200, and the worker leaves its evidence with
// FLEET_TICKS=off and LIFECYCLE_TICKS=off.
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { openQueue } from '@erp/db/queue';
import { createTestTenant } from '@erp/db/testing';
import { defineJob } from '@erp/jobs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeWorld, WORLD_MS, type World } from '../../../db/test/ops-role/world.ts';
import { workerHostName } from '../../src/ops/look.ts';
import { closeJobsQueues } from '../../src/procedures/jobs.ts';
import { ADMIN_TEST_HOST, adminTestApp } from '../../src/testing.ts';
import { stubStores } from '../lifecycle/delete-support.ts';
import { type Looks, looksOf, newProcess } from './looks.ts';

const root = resolve(__dirname, '../../../..');
const API = resolve(root, 'apps/admin/server/index.ts');
const WORKER = resolve(__dirname, 'fixtures/worker-child.mjs');
const JOB = 'staff.missing_probe';
const SECRET = 'missing-cron-secret';
/** A cold start of a child on a busy runner. */
const START_MS = 60_000;

let world: World;
let t: Looks;
const roles: string[] = [];
const children: ChildProcess[] = [];

beforeAll(async () => {
  world = await makeWorld('A');
  t = looksOf(world);
  stubStores();
  defineJob({
    name: JOB,
    queue: 'staff',
    feature: 'admin.core',
    async handler(ctx) {
      const [row] = await ctx.db.read((tx) =>
        tx.query<{ role: string }>('select current_user::text as role'),
      );
      roles.push(String(row?.role));
    },
  });
}, WORLD_MS);

beforeEach(async () => {
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation(() => {});
  }
  roles.length = 0;
  await t.clear();
});

afterAll(async () => {
  for (const child of children) child.kill('SIGKILL');
  vi.restoreAllMocks();
  await closeJobsQueues();
  await world?.drop();
}, WORLD_MS);

/** This process, and the children it starts, as a host of the kind. */
function be(kind: 'missing' | 'unsafe'): void {
  world.host(false);
  if (kind === 'unsafe') {
    for (const side of ['platform', 'main', 'b'] as const) {
      world.lead('OPS', side, world.address('MIGRATOR', side));
    }
  }
  newProcess();
}

/** Queues the job for a new tenant of `b`; its row. */
async function queued(): Promise<() => Promise<Record<string, unknown> | undefined>> {
  world.prepare();
  const { tenantId } = await createTestTenant({ database: 'b' });
  const queue = await openQueue({ databaseId: 'b' });
  await queue.ensureQueues();
  const id = await queue.send('staff', { v: 1, job: JOB, tenantId, ref: null, n: 0 });
  await queue.close();
  return async () =>
    (
      await world.owner('b', 'select state::text, retry_count from pgboss.job where id = $1', [id])
    )[0];
}

interface Child {
  lines(): string[];
  stop(): Promise<void>;
}
function start(file: string, env: Record<string, string>): Child {
  let text = '';
  const child = spawn(process.execPath, ['--import', 'tsx', file], {
    cwd: root,
    env: { ...process.env, TENANT_SECRETS_KEYS: '', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);
  child.stdout.on('data', (d) => {
    text += String(d);
  });
  child.stderr.on('data', (d) => {
    text += String(d);
  });
  return {
    lines: () => text.split('\n'),
    async stop() {
      if (child.exitCode !== null) return;
      child.kill('SIGKILL');
      await once(child, 'exit');
    },
  };
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as { port: number };
  await new Promise((done) => server.close(done));
  return port;
}

const reachLines = (child: Child): string[] =>
  child
    .lines()
    .filter((line) => line.startsWith('staff.reach '))
    .sort();

describe.each([
  ['missing', 'no credential'],
  ['unsafe', 'unsafe'],
] as const)('a host whose OPS_* are %s', (kind, why) => {
  const line = (databaseId: string, role: string, state: string) =>
    `staff.reach ${JSON.stringify({ databaseId, role, why, state })}`;

  it.each(['A', 'B'] as const)(
    'starts and answers with the second database in state %s',
    async (state) => {
      await world.bInState(state);
      const role = state === 'A' ? 'admin' : 'off';
      const said = [line('b', role, state), line('main', 'admin', 'A')];
      const waiting = { state: 'created', retry_count: 0 };

      // The cron route.
      const first = await queued();
      be(kind);
      vi.stubEnv('CRON_SECRET', SECRET);
      const app = adminTestApp({ session: null, cronDrainSeams: { workerIds: [] } });
      const health = () => app.get('/api/health');
      expect((await health()).status).toBe(200);
      const res = await app.fetch(
        new Request(`https://${ADMIN_TEST_HOST}/api/internal/cron`, {
          headers: { 'x-cron-secret': SECRET },
        }),
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.reach).toEqual({
        main: { role: 'admin', state: 'A' },
        b: { role, state },
      });
      const after = await health();
      expect(after.status).toBe(200);
      expect(await after.json()).toEqual({
        ok: true,
        staffReach: state === 'A' ? { A: 2, B: 0, unknown: 0 } : { A: 1, B: 1, unknown: 0 },
      });
      if (state === 'A') {
        // Those that waited in state B, of the case before, are done as well.
        expect(new Set(roles)).toEqual(new Set(['erp_admin']));
        expect(await first()).toMatchObject({ state: 'completed' });
      } else {
        expect(roles).toEqual([]);
        expect(await first()).toEqual(waiting);
      }
      expect(await t.uses('b')).toEqual(state === 'A' ? ['erp_admin'] : []);
      await t.clear();

      // The two processes.
      const second = await queued();
      be(kind);
      const port = await freePort();
      const api = start(API, { PORT: String(port) });
      const worker = start(WORKER, { FLEET_TICKS: 'off', LIFECYCLE_TICKS: 'off' });
      try {
        await vi.waitFor(
          () => {
            expect(reachLines(api), api.lines().join('\n')).toEqual(said);
            expect(reachLines(worker), worker.lines().join('\n')).toEqual(said);
          },
          { timeout: START_MS, interval: 100 },
        );
        const answer = await fetch(`http://127.0.0.1:${port}/api/health`);
        expect(answer.status).toBe(200);
        expect(await answer.json()).toMatchObject({ ok: true });
        if (state === 'A') {
          await vi.waitFor(
            async () => {
              expect(worker.lines()).toContain('PROBE erp_admin');
              expect((await second())?.state).toBe('completed');
            },
            { timeout: START_MS, interval: 200 },
          );
        } else {
          // The worker has opened its other database by then, and polled it a few times.
          await vi.waitFor(
            () => expect(worker.lines().join('\n')).toMatch(/worker\.(started|database_opened)/),
            { timeout: START_MS, interval: 100 },
          );
          await new Promise((done) => setTimeout(done, 3_000));
          expect(worker.lines().join('\n')).not.toContain('PROBE');
          expect(await second()).toEqual(waiting);
          expect(await first()).toEqual(waiting);
        }
        expect(await t.uses('main')).toEqual(['erp_admin']);
        expect(await t.uses('b')).toEqual(state === 'A' ? ['erp_admin'] : []);
        const kept = await t.hosts();
        expect(Object.keys(kept).sort()).toEqual(['api', workerHostName()].sort());
        for (const { databases } of Object.values(kept)) {
          expect(databases.b).toMatchObject({ role, why, state });
        }
      } finally {
        await Promise.all([api.stop(), worker.stop()]);
      }
    },
    3 * START_MS,
  );
});
