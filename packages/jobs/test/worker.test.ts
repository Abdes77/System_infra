// T02AS09: the worker processes (docs/design/part-02.md sections 2.5 to 2.7 and 4, "Processes").
// On a scratch queue with a short expiry: a worker killed with SIGKILL in the middle of a job
// leaves it to the next worker after the expiry, and its effect exists once; SIGTERM lets the
// running job end, takes no further job and exits 0 within the grace; a job that throws on every
// attempt under `queue.work` ends as one `jobs.failures` row with nothing of the error's data;
// the heartbeat is written at once and moves, and a worker without dispatch claims no pointer.
// The second review of T02AS17 adds: a rejection that a job did not wait for, and an exception
// thrown outside its run, reach the worker process's output without the text of the error.
import { type ChildProcess, spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Actor, Change, Json } from '@erp/db';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue } from '@erp/db/queue';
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
import {
  BEAT_MS,
  enqueueJob,
  type StartWorkerOptions,
  startWorker,
  type WorkerHandle,
} from '../src/index.ts';
import {
  defineWorkerTestJobs,
  EFFECT_TOPIC,
  type WorkerTestJobs,
} from './fixtures/worker-child.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const root = fileURLToPath(new URL('../../..', import.meta.url));
const childFile = fileURLToPath(new URL('./fixtures/worker-child.ts', import.meta.url));
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const ATTEMPTS = 3;
const EXPIRE_SECONDS = 4;
const CHILD_GRACE_MS = 8_000;

const actor = (): Actor => ({ userId: null, staffId: newId(), requestId: newId() });

function writing(apply: Change<string>['apply'], topic = 'workertest.queued'): Change<string> {
  return {
    actor: actor(),
    action: 'workertest.queue',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic, payload: {} }],
  };
}

/** A worker child process with its output lines. */
interface Child {
  proc: ChildProcess;
  lines: string[];
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  waitFor(pattern: RegExp, ms?: number): Promise<RegExpMatchArray>;
}

const children: Child[] = [];

function spawnChild(config: Record<string, unknown>): Child {
  const proc = spawn(process.execPath, ['--import', 'tsx', childFile, JSON.stringify(config)], {
    cwd: root,
    env: { ...process.env, TSX_TSCONFIG_PATH: join(root, 'tools/dev/tsconfig.json') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const lines: string[] = [];
  const listeners = new Set<() => void>();
  const take = (chunk: Buffer) => {
    lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
    for (const l of listeners) l();
  };
  proc.stdout?.on('data', take);
  proc.stderr?.on('data', take);
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
    proc.once('exit', (code, signal) => resolve({ code, signal })),
  );
  const child: Child = {
    proc,
    lines,
    exited,
    waitFor(pattern, ms = 15_000) {
      return new Promise((resolve, reject) => {
        const check = () => {
          for (const line of lines) {
            const m = line.match(pattern);
            if (m) {
              done();
              resolve(m);
              return;
            }
          }
        };
        const timer = setTimeout(() => {
          done();
          reject(new Error(`no line ${pattern} within ${ms} ms:\n${lines.join('\n')}`));
        }, ms);
        const done = () => {
          clearTimeout(timer);
          listeners.delete(check);
        };
        listeners.add(check);
        check();
      });
    },
  };
  children.push(child);
  return child;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function until<T>(what: string, probe: () => Promise<T | null>, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await probe();
    if (v !== null) return v;
    if (Date.now() > end) throw new Error(`${what}: not within ${ms} ms`);
    await sleep(100);
  }
}

describe('startWorker', () => {
  const suffix = newId().replaceAll('-', '').slice(-12);
  let scratch: ScratchQueue;
  let queue: Queue;
  let plan: string;
  let t: TestTenant;
  let jobs: WorkerTestJobs;
  const workers: WorkerHandle[] = [];

  const start = async (options: Partial<StartWorkerOptions> = {}): Promise<WorkerHandle> => {
    const w = await startWorker({
      role: 'client',
      kind: 'worker',
      queues: ['interactive'],
      dispatch: false,
      schema: scratch.schema,
      databaseIds: ['main'],
      tenantIds: [t.tenantId],
      superviseIntervalSeconds: 1,
      stopGraceMs: 3_000,
      ...options,
    });
    workers.push(w);
    return w;
  };

  /** Queues the test job `job` in the tenant; resolves to its outbox id. */
  const enqueue = (job: { name: string }, payload: Json = {}) =>
    commitChange(
      getTenantDb(t.tenantId),
      writing((tx) => enqueueJob(tx, job.name, payload)),
    );

  /** The effects committed for event `ref`: the process ids that wrote them. */
  const effects = (ref: string) =>
    withConn('admin', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const rows = await c.query<{ pid: number }>(
        `select (payload->>'pid')::int as pid from tenant.outbox
          where tenant_id = $1::uuid and topic = $2 and payload->>'ref' = $3`,
        [t.tenantId, EFFECT_TOPIC, ref],
      );
      await c.query('rollback');
      return rows.map((r) => r.pid);
    });

  /** The queue job of event `ref` in the scratch schema. */
  const queueJob = async (name: string, ref: string) => {
    const rows = await withConn('dispatch', 'tenant', (c) =>
      c.query<{ id: string; state: string; retry_count: number }>(
        `select id::text, state::text, retry_count from ${scratch.schema}.job
          where name = $1 and data->>'ref' = $2 order by created_on`,
        [name, ref],
      ),
    );
    return rows;
  };

  beforeAll(async () => {
    scratch = await scratchQueue({
      retryDelay: 0,
      retryLimit: ATTEMPTS - 1,
      expireInSeconds: EXPIRE_SECONDS,
    });
    queue = scratch.queue;
    plan = `workertestplan${newId().replaceAll('-', '').slice(-12)}`;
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
    for (const c of children) if (c.proc.exitCode === null) c.proc.kill('SIGKILL');
    await Promise.allSettled(workers.map((w) => w.stop()));
    if (t) {
      await withConn('dispatch', 'tenant', async (c) => {
        await c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
        await c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]);
        await c.query('delete from jobs.workers where id = any($1::uuid[])', [
          workers.map((w) => w.id),
        ]);
      });
      await purgeTenant(t.tenantId);
    }
    await scratch?.drop();
  }, 30_000);

  it('writes its heartbeat at once and every 10 seconds; without dispatch it claims no pointer', async () => {
    const build = `workertest-${suffix}`;
    const w = await start({ role: 'admin', kind: 'staff', queues: ['staff'], build });
    const row = async () =>
      (
        await withConn('dispatch', 'tenant', (c) =>
          c.query<{ kind: string; queues: string[]; build: string; seen_at: Date }>(
            'select kind, queues, build, seen_at from jobs.workers where id = $1::uuid',
            [w.id],
          ),
        )
      )[0] ?? null;
    const first = await row();
    expect(first).toMatchObject({ kind: 'staff', queues: ['staff'], build });

    // One event, so one pointer of topic `workertest.idle` in this tenant.
    await commitChange(
      getTenantDb(t.tenantId),
      writing(async () => 'idle', 'workertest.idle'),
    );
    const pointer = async () => {
      const rows = await withConn('dispatch', 'tenant', (c) =>
        c.query<{ tries: number; run_at: Date }>(
          `select tries, run_at from jobs.due where tenant_id = $1::uuid and topic = 'workertest.idle'`,
          [t.tenantId],
        ),
      );
      expect(rows).toHaveLength(1);
      return rows[0];
    };
    const before = await pointer();
    expect(before?.tries).toBe(0);

    const moved = await until(
      'the heartbeat moves',
      async () => {
        const r = await row();
        return r && new Date(r.seen_at) > new Date(first?.seen_at as Date) ? r : null;
      },
      BEAT_MS + 5_000,
    );
    expect(moved).toMatchObject({ kind: 'staff', queues: ['staff'], build });
    const after = await pointer();
    expect(after?.tries).toBe(0);
    expect(new Date(after?.run_at as Date).getTime()).toBe(
      new Date(before?.run_at as Date).getTime(),
    );
    await w.stop();
  }, 30_000);

  it('SIGKILL in the middle of a job: the next worker finishes it after the expiry, the effect exists once', async () => {
    const ref = await enqueue(jobs.pid);
    const child = spawnChild({
      suffix,
      schema: scratch.schema,
      tenantId: t.tenantId,
      stopGraceMs: CHILD_GRACE_MS,
    });
    await child.waitFor(new RegExp(`^committed ${ref} `));
    const [pid] = await effects(ref);
    expect(pid).toBe(child.proc.pid);
    process.kill(pid as number, 'SIGKILL');
    expect(await child.exited).toEqual({ code: null, signal: 'SIGKILL' });
    expect(alive(pid as number)).toBe(false);
    const killed = await queueJob('interactive', ref);
    expect(killed.map((j) => j.state)).toEqual(['active']);

    // The expiry passes: the job's start moves back EXPIRE_SECONDS + 1 s (instead of waiting).
    await scratch.age(killed[0]?.id as string, EXPIRE_SECONDS + 1);
    await start({ queues: ['interactive'] });
    const [job] = await until(
      'the job is finished',
      async () => {
        const rows = await queueJob('interactive', ref);
        return rows[0]?.state === 'completed' ? rows : null;
      },
      EXPIRE_SECONDS * 1000 + 10_000,
    );
    expect(job?.retry_count).toBeGreaterThanOrEqual(1);
    expect(await effects(ref)).toEqual([pid]);
  }, 40_000);

  it('SIGTERM during a job lets it finish, takes no further job, exits 0 within the grace; the next worker runs the waiting job', async () => {
    const first = await enqueue(jobs.slow);
    const child = spawnChild({
      suffix,
      schema: scratch.schema,
      tenantId: t.tenantId,
      stopGraceMs: CHILD_GRACE_MS,
    });
    await child.waitFor(new RegExp(`^started ${first}$`));
    const signalled = Date.now();
    child.proc.kill('SIGTERM');
    await child.waitFor(/^worker\.stopping /);
    // A job that waits while the first one still runs.
    const second = await enqueue(jobs.slow);
    await queue.send('automation', {
      v: 1,
      job: jobs.slow.name,
      tenantId: t.tenantId,
      ref: second,
      n: 0,
    });

    expect(await child.exited).toEqual({ code: 0, signal: null });
    expect(Date.now() - signalled).toBeLessThan(CHILD_GRACE_MS);
    expect(child.lines).toContain(`finished ${first}`);
    expect(child.lines.some((l) => l.includes(second))).toBe(false);
    expect(await effects(first)).toEqual([child.proc.pid]);
    expect(await effects(second)).toEqual([]);
    expect((await queueJob('automation', second)).map((j) => j.state)).toEqual(['created']);

    const next = await start({ queues: ['automation'] });
    expect(
      await until('the waiting job runs', async () => {
        const pids = await effects(second);
        return pids.length > 0 ? pids : null;
      }),
    ).toEqual([process.pid]);
    await next.stop();
    expect((await queueJob('automation', second)).map((j) => j.state)).toEqual(['completed']);
  }, 40_000);

  it('a job that throws on every attempt under queue.work ends as one failure row without the data of its error', async () => {
    const email = `leak.${newId().slice(0, 8)}@example.com`;
    const value = `FieldValue${newId().replaceAll('-', '')}`;
    const ref = await enqueue(jobs.fails, { email, value });
    const w = await start({ queues: ['interactive'], dispatch: true });
    const rows = await until(
      'the failure row',
      async () => {
        const page = await queue.failures.list({ tenantId: t.tenantId, limit: 100 });
        const mine = page.rows.filter((r) => r.outboxId === ref);
        return mine.length > 0 ? mine : null;
      },
      20_000,
    );
    // The dead consumer has had another pass: still one row.
    await sleep(2_500);
    await w.stop();
    const page = await queue.failures.list({ tenantId: t.tenantId, limit: 100 });
    expect(page.rows.filter((r) => r.outboxId === ref)).toHaveLength(1);
    const [job] = await queueJob('interactive', ref);
    expect(rows[0]).toMatchObject({
      id: job?.id,
      queue: 'interactive',
      job: jobs.fails.name,
      tenantId: t.tenantId,
      outboxId: ref,
      attempts: ATTEMPTS,
      code: 'workertest_failed',
      message: 'error message withheld',
      state: 'open',
    });

    const kept = await withConn('dispatch', 'tenant', async (c) => {
      const tables = await c.query<{ name: string }>(
        `select table_name as name from information_schema.tables
          where table_schema = $1 and table_type = 'BASE TABLE'`,
        [scratch.schema],
      );
      const out: string[] = [];
      for (const { name } of tables) {
        const r = await c.query<{ row: string }>(
          `select r::text as row from ${scratch.schema}."${name}" r`,
        );
        out.push(...r.map((x) => x.row));
      }
      const f = await c.query<{ row: string }>(
        'select f::text as row from jobs.failures f where tenant_id = $1::uuid',
        [t.tenantId],
      );
      out.push(...f.map((x) => x.row));
      return out.join('\n');
    });
    expect(kept).toContain(ref);
    expect(kept).not.toContain(email);
    expect(kept).not.toContain(value);
  }, 40_000);

  it('a rejection that a job did not wait for is logged without the data of its error, and the worker goes on', async () => {
    // No worker of this process may take the job: the rejection belongs in the child.
    await Promise.allSettled(workers.map((w) => w.stop()));
    const email = `leak.${newId().slice(0, 8)}@example.com`;
    const value = `FieldValue${newId().replaceAll('-', '')}`;
    const ref = await enqueue(jobs.floats, { email, value });
    const child = spawnChild({
      suffix,
      schema: scratch.schema,
      tenantId: t.tenantId,
      stopGraceMs: CHILD_GRACE_MS,
    });
    const closed = new Promise<void>((resolve) => child.proc.once('close', () => resolve()));
    await child.waitFor(new RegExp(`^floated ${ref}$`));
    const unhandled = () =>
      child.lines
        .filter((l) => l.startsWith('worker.error ') && l.includes('"step":"unhandled"'))
        .map((l) => JSON.parse(l.slice('worker.error '.length)) as unknown);
    await until('the line of the rejection', async () => (unhandled().length >= 1 ? true : null));
    // The process is still a worker: the next job runs in it.
    const next = await enqueue(jobs.floats, { email, value });
    await child.waitFor(new RegExp(`^floated ${next}$`));
    await until('the line of the next one', async () => (unhandled().length >= 2 ? true : null));
    child.proc.kill('SIGTERM');
    expect(await child.exited).toEqual({ code: 0, signal: null });
    await closed;
    // The step, the error's code and a message that holds no text of the error.
    const line = {
      step: 'unhandled',
      code: 'workertest_floating',
      message: 'error message withheld',
    };
    expect(unhandled()).toEqual([line, line]);
    const all = child.lines.join('\n');
    expect(all).not.toContain(email);
    expect(all).not.toContain(value);
    expect(all).not.toContain(email.split('@')[0]);
  }, 40_000);

  it("an exception thrown outside a job's run ends the worker with exit code 1 and its own line, without the data of the error", async () => {
    await Promise.allSettled(workers.map((w) => w.stop()));
    const email = `leak.${newId().slice(0, 8)}@example.com`;
    const value = `FieldValue${newId().replaceAll('-', '')}`;
    const ref = await enqueue(jobs.leaves, { email, value });
    const child = spawnChild({
      suffix,
      schema: scratch.schema,
      tenantId: t.tenantId,
      stopGraceMs: CHILD_GRACE_MS,
    });
    const closed = new Promise<void>((resolve) => child.proc.once('close', () => resolve()));
    try {
      await child.waitFor(new RegExp(`^left ${ref}$`));
      // As Node ends a process on an uncaught exception: exit code 1.
      expect(await child.exited).toEqual({ code: 1, signal: null });
      await closed;
      const lines = child.lines.filter((l) => l.startsWith('worker.error '));
      expect(lines.map((l) => JSON.parse(l.slice('worker.error '.length)))).toEqual([
        { step: 'uncaught', code: 'workertest_uncaught', message: 'error message withheld' },
      ]);
      // Everything the process wrote, Node's own print of an uncaught error included.
      const all = child.lines.join('\n');
      expect(all).not.toContain(email);
      expect(all).not.toContain(value);
      expect(all).not.toContain(email.split('@')[0]);
    } finally {
      // The run may have been cut off before it was settled: no later worker takes it again.
      await withConn('dispatch', 'tenant', (c) =>
        c.query(`delete from ${scratch.schema}.job where data->>'ref' = $1`, [ref]),
      );
    }
  }, 40_000);

  it('opens only the tenant databases it is given, and refuses one without a dispatch URL', async () => {
    const lines: string[] = [];
    const keep = (...args: unknown[]) => {
      lines.push(args.map(String).join(' '));
    };
    const log = vi.spyOn(console, 'log').mockImplementation(keep);
    const error = vi.spyOn(console, 'error').mockImplementation(keep);
    try {
      // Under `pnpm test:split` the dispatch URLs name `main` and `b`; the scratch schema is in
      // `main` only, so a lane for `b` would fail and be tried again every 5 seconds.
      const w = await start({ queues: ['bulk'] });
      await w.stop();
    } finally {
      log.mockRestore();
      error.mockRestore();
    }
    expect(lines.filter((l) => l.startsWith('worker.error'))).toEqual([]);
    const started = lines.find((l) => l.startsWith('worker.started '));
    expect(JSON.parse(String(started).slice('worker.started '.length)).databases).toEqual(['main']);
    await expect(start({ databaseIds: ['nope'] })).rejects.toThrow(TypeError);
  });
});
