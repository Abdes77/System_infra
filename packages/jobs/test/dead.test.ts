// T02AS07: final failures (docs/design/part-02.md sections 2.5 and 2.11). On a scratch queue with
// short delays, a job is fetched and failed for real until it is dead, or abandoned until it
// expires for good; `consumeDead` turns each into exactly one row of `jobs.failures`, and nothing
// of the error but its code and the scrubbed message is kept anywhere.
import type { Actor, Change, Json } from '@erp/db';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue, QueueJob, QueueJobData, QueueName } from '@erp/db/queue';
import {
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureJobs, consumeDead, defineJob, enqueueJob, runJob } from '../src/index.ts';
import { resetJobs } from '../src/testing.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
  vi.restoreAllMocks();
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const jobName = () => `jobtest.${newId().replaceAll('-', '')}`;
const ATTEMPTS = 3;

const actor = (): Actor => ({ userId: null, staffId: newId(), requestId: newId() });

function queueing(name: string, payload: Json): Change<string> {
  return {
    actor: actor(),
    action: 'jobtest.queue',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => enqueueJob(tx, name, payload),
    audit: () => ({}),
    events: () => [{ topic: 'jobtest.queued', payload: {} }],
  };
}

describe('consumeDead', () => {
  let scratch: ScratchQueue;
  let queue: Queue;
  let plan: string;
  let t: TestTenant;
  let logged: string[];

  const dataOf = (job: string, ref: string): QueueJobData => ({
    v: 1,
    job,
    tenantId: t.tenantId,
    ref,
    n: 0,
  });

  async function fetchWithin(name: QueueName, ms = 5_000): Promise<QueueJob[]> {
    const until = Date.now() + ms;
    for (;;) {
      const jobs = await queue.fetch(name);
      if (jobs.length > 0 || Date.now() > until) return jobs;
      await sleep(100);
    }
  }

  async function outboxAttempts(ref: string): Promise<number | undefined> {
    return withConn('admin', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const rows = await c.query<{ attempts: number }>(
        'select attempts from tenant.outbox where id = $1::uuid',
        [ref],
      );
      await c.query('rollback');
      return rows[0]?.attempts;
    });
  }

  /** The failure rows of this file's tenant for one outbox id. */
  async function failuresOf(ref: string) {
    const page = await queue.failures.list({ tenantId: t.tenantId, limit: 100 });
    return page.rows.filter((r) => r.outboxId === ref);
  }

  /** Every row of every table of the scratch schema, as text. */
  async function scratchRowsText(): Promise<string> {
    return withConn('dispatch', 'tenant', async (c) => {
      const tables = await c.query<{ name: string }>(
        `select table_name as name from information_schema.tables
          where table_schema = $1 and table_type = 'BASE TABLE'`,
        [scratch.schema],
      );
      const out: string[] = [];
      for (const { name } of tables) {
        const rows = await c.query<{ row: string }>(
          `select r::text as row from ${scratch.schema}."${name}" r`,
        );
        out.push(...rows.map((r) => r.row));
      }
      // The job rows themselves, with `data` and `output` as text.
      const jobs = await c.query<{ row: string }>(
        `select concat_ws(' ', id, name, data::text, output::text) as row from ${scratch.schema}.job`,
      );
      out.push(...jobs.map((r) => r.row));
      return out.join('\n');
    });
  }

  beforeAll(async () => {
    scratch = await scratchQueue({
      retryDelay: 0,
      retryLimit: ATTEMPTS - 1,
      expireInSeconds: 2,
    });
    queue = scratch.queue;
    // The random end of the id: its first 12 characters are the millisecond, which two test
    // files that start together share (the plan key then collided).
    plan = `jobtestplan${newId().replaceAll('-', '').slice(-12)}`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
        [plan],
      );
    });
    t = await createTestTenant({ planKey: plan });
  }, 30_000);
  afterAll(async () => {
    if (t) {
      await withConn('dispatch', 'tenant', (c) =>
        c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]),
      );
      await purgeTenant(t.tenantId);
    }
    await scratch?.drop();
  }, 30_000);
  beforeEach(() => {
    logged = [];
    for (const level of ['error', 'warn', 'log', 'info'] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        logged.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
      });
    }
  });
  afterEach(() => {
    vi.restoreAllMocks();
    resetJobs();
    configureJobs({});
  });

  it('a handler that throws on every attempt gives one row with the failed job id; nothing of the error but code and scrubbed message is kept', async () => {
    const email = `leak.${newId().slice(0, 8)}@example.com`;
    const value = `FieldValue${newId().replaceAll('-', '')}`;
    const job = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      async handler() {
        throw Object.assign(new Error(`could not save ${email}: amount ${value}`), {
          code: 'jobtest_failed',
          detail: `${email} ${value}`,
          cause: new Error(value),
        });
      },
    });
    const ref = await commitChange(getTenantDb(t.tenantId), queueing(job.name, { email, value }));
    const id = await queue.send('interactive', dataOf(job.name, ref));
    for (let run = 1; run <= ATTEMPTS; run++) {
      const [fetched] = await fetchWithin('interactive');
      expect([fetched?.id, fetched?.attempt, fetched?.lastAttempt]).toEqual([
        id,
        run,
        run === ATTEMPTS,
      ]);
      expect(await runJob(fetched as QueueJob, { queue, role: 'client' })).toBe('failed');
    }
    expect(await queue.fetch('interactive')).toEqual([]);

    expect(await consumeDead(queue)).toBe(1);
    expect(await consumeDead(queue)).toBe(0);
    const rows = await failuresOf(ref);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id,
      queue: 'interactive',
      job: job.name,
      tenantId: t.tenantId,
      outboxId: ref,
      attempts: ATTEMPTS,
      code: 'jobtest_failed',
      message: 'error message withheld',
      state: 'open',
    });
    // failEvent has run: a rebuild does not start the event again.
    expect(await outboxAttempts(ref)).toBe(10);

    const kept = await scratchRowsText();
    expect(kept).toContain(id);
    expect(kept).not.toContain(email);
    expect(kept).not.toContain(value);
    const failureText = await withConn('dispatch', 'tenant', (c) =>
      c.query<{ row: string }>('select f::text as row from jobs.failures f where id = $1::uuid', [
        id,
      ]),
    );
    expect(failureText).toHaveLength(1);
    expect(failureText[0]?.row).not.toContain(email);
    expect(failureText[0]?.row).not.toContain(value);

    const lines = logged.filter((l) => l.startsWith('job.failed '));
    expect(lines).toHaveLength(ATTEMPTS);
    for (const line of lines) {
      expect(Object.keys(JSON.parse(line.slice('job.failed '.length)))).toEqual([
        'job',
        'queue',
        'tenantId',
        'code',
        'attempt',
      ]);
    }
    const all = logged.join('\n');
    expect(all).not.toContain(email);
    expect(all).not.toContain(value);
  }, 30_000);

  it('a job the runner failed for good has had its failed called: the consumer of dead does not call it again', async () => {
    const hooks: string[] = [];
    const job = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      async handler() {
        throw Object.assign(new Error('no'), { code: 'jobtest_no' });
      },
      async failed(ctx) {
        hooks.push(ctx.code);
      },
    });
    const ref = await commitChange(getTenantDb(t.tenantId), queueing(job.name, {}));
    await queue.send('interactive', dataOf(job.name, ref));
    for (let run = 1; run <= ATTEMPTS; run++) {
      const [fetched] = await fetchWithin('interactive');
      expect(await runJob(fetched as QueueJob, { queue, role: 'client' })).toBe('failed');
    }
    expect(hooks).toEqual(['jobtest_no']);
    expect(await consumeDead(queue)).toBe(1);
    expect(hooks).toEqual(['jobtest_no']);
  }, 30_000);

  it('a dead job whose data is not queue data still gives its row, and the pass goes on', async () => {
    const job = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      async handler() {},
    });
    // Two jobs whose rows are changed in the queue's table after `send` checked them: one keeps
    // its ids beside an extra key, one holds nothing usable.
    const ref = await commitChange(getTenantDb(t.tenantId), queueing(job.name, {}));
    const extraKey = (await queue.send('interactive', dataOf(job.name, ref))) as string;
    const garbage = (await queue.send('automation', dataOf(job.name, newId()))) as string;
    await withConn('dispatch', 'tenant', async (c) => {
      await c.query(
        `update ${scratch.schema}.job set data = data || '{"extra": 1}'::jsonb where id = $1`,
        [extraKey],
      );
      await c.query(
        `update ${scratch.schema}.job set data = '{"job": "not a name!", "tenantId": 7}'::jsonb
          where id = $1`,
        [garbage],
      );
    });
    try {
      for (const name of ['interactive', 'automation'] as const) {
        for (let run = 1; run <= ATTEMPTS; run++) {
          const [fetched] = await fetchWithin(name);
          expect(fetched?.attempt).toBe(run);
          expect(await runJob(fetched as QueueJob, { queue, role: 'client' })).toBe('failed');
        }
      }
      expect(await consumeDead(queue)).toBe(2);
      expect(await consumeDead(queue)).toBe(0);
      expect(await queue.failures.get(extraKey)).toMatchObject({
        id: extraKey,
        queue: 'interactive',
        job: job.name,
        tenantId: t.tenantId,
        outboxId: ref,
        attempts: ATTEMPTS,
        code: 'bad_data',
        state: 'open',
      });
      expect(await queue.failures.get(garbage)).toMatchObject({
        id: garbage,
        queue: 'automation',
        job: '@unknown',
        tenantId: null,
        outboxId: null,
        attempts: ATTEMPTS,
        code: 'bad_data',
        state: 'open',
      });
      // The data was refused, so nothing of the tenant was touched.
      expect(await outboxAttempts(ref)).toBe(0);
    } finally {
      await withConn('dispatch', 'tenant', (c) =>
        c.query('delete from jobs.failures where id = any($1::uuid[])', [[extraKey, garbage]]),
      );
    }
  }, 30_000);

  it('a job fetched and abandoned expires, is retried, and after its last expiry gives one row with code expired; its failed is called', async () => {
    let calls = 0;
    const hooks: { tenantId: string; eventId: string | undefined; code: string }[] = [];
    const job = defineJob({
      name: jobName(),
      queue: 'bulk',
      feature: 'core',
      async handler() {
        calls++;
      },
      async failed(ctx) {
        hooks.push({ tenantId: ctx.tenantId, eventId: ctx.event?.id, code: ctx.code });
      },
    });
    const ref = await commitChange(getTenantDb(t.tenantId), queueing(job.name, {}));
    const id = await queue.send('bulk', dataOf(job.name, ref));
    for (let run = 1; run <= ATTEMPTS; run++) {
      const [fetched] = await fetchWithin('bulk');
      expect([fetched?.id, fetched?.attempt]).toEqual([id, run]);
      // Abandoned: no runner answers. After the expiry the supervise pass fails it (the job's
      // start moved back 2.5 s, past the scratch expiry of 2 s, instead of waiting for it).
      await scratch.age(id, 2.5);
      await queue.supervise();
    }
    expect(await queue.fetch('bulk')).toEqual([]);
    expect(await consumeDead(queue)).toBe(1);
    const rows = await failuresOf(ref);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id,
      queue: 'bulk',
      job: job.name,
      tenantId: t.tenantId,
      outboxId: ref,
      attempts: ATTEMPTS,
      code: 'expired',
      state: 'open',
    });
    expect(await outboxAttempts(ref)).toBe(10);
    expect(calls).toBe(0);
    // No runner ever saw the job: the consumer of `dead` called the job's own "failed for good".
    expect(hooks).toEqual([{ tenantId: t.tenantId, eventId: ref, code: 'expired' }]);
  }, 30_000);
});
