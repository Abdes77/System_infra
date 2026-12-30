// What a staff request that has a staff task done answers (T12HS07a): the kind's own answer or error, a
// lost answer asked for again, the host that does the work, and when no task is made.
import { AsyncLocalStorage } from 'node:async_hooks';
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { TenantMovingError } from '@erp/db';
import { newId } from '@erp/db/id';
import { writeSleepNote } from '@erp/jobs';
import { ORPCError } from '@orpc/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { contractError } from '../../src/staff-tasks/errors.ts';
import { backgroundRuns } from '../../src/staff-tasks/request.ts';
import { passesEnded } from '../../src/staff-tasks/start.ts';
import { act, runs } from './fixtures/kinds.ts';
import { lines, makeTasks, READ, type Tasks, WORLD_MS, WRITE } from './tasks.ts';

const root = resolve(__dirname, '../../../..');
const START_MS = 60_000;

let t: Tasks;
let owner = '';
let other = '';
let tenantId = '';
let call: ReturnType<Tasks['app']>;
/** What the app reported, and what went to the reporter of the platform (the runner's). */
const told = { app: [] as unknown[], sent: [] as string[] };
const children: ChildProcess[] = [];

beforeAll(async () => {
  t = await makeTasks('B');
  owner = await t.staff();
  other = await t.staff();
  tenantId = await t.tenant();
  call = t.app({ reportError: (error) => void told.app.push(error) });
}, WORLD_MS);

beforeEach(async () => {
  lines();
  await t.clear();
  told.app.length = 0;
  told.sent.length = 0;
  vi.stubEnv('SENTRY_DSN', 'https://key@sentry.test/1');
  vi.stubGlobal('fetch', async (url: unknown, init?: { body?: unknown }) => {
    told.sent.push(`${String(url)} ${String(init?.body)}`);
    return new Response(null, { status: 200 });
  });
  await t.world.bInState('B');
  t.be(true);
});

afterAll(async () => {
  for (const child of children) child.kill('SIGKILL');
  vi.unstubAllGlobals();
  await t?.drop();
}, WORLD_MS);

const task = (id: string) => ({ 'x-staff-task': id });
/** Another host says that it works in `b` as `role`, so many minutes ago. */
const evidence = (minutes: number, role = 'erp_ops') =>
  t.sql(
    `insert into platform.staff_reach_use (database_id, role, last_at)
     values ('b', $1, now() - make_interval(mins => $2))
     on conflict (database_id, role) do update set last_at = excluded.last_at`,
    [role, minutes],
  );
const accessRows = async () =>
  (await t.log(tenantId)).filter((r) => String(r.action).startsWith('staff_access.'));

describe('the answer', () => {
  it('is that of the kind, and the request leaves its one audit row with what the kind says', async () => {
    const res = await call(owner, WRITE, { tenantId });
    expect(res).toMatchObject({ status: 200, data: { role: 'erp_ops', pid: process.pid } });
    const [id] = await t.taskIds();
    const rows = await t.audits(`tenant:${tenantId}`);
    expect(rows).toMatchObject([
      { action: 'tenants.close', staff: owner, detail: { note: 'by the kind' } },
    ]);
    expect((await t.audits(`task:${id}`)).map((r) => r.action)).toEqual([
      'staff_task.queued',
      'staff_task.ended',
    ]);

    // A refused one leaves none.
    act.write = () => Promise.reject(contractError('CONFLICT', { reason: 'no_such_job' }));
    const refused = await call(owner, WRITE, { tenantId });
    expect(refused).toMatchObject({
      status: 409,
      data: {
        code: 'CONFLICT',
        data: { reason: 'no_such_job' },
        message: 'Changed by someone else',
      },
    });
    expect(await t.audits(`tenant:${tenantId}`)).toHaveLength(1);
    expect(told).toEqual({ app: [], sent: [] });
  });

  it('a hosting refusal is 503 TENANT_MOVING with Retry-After, and is reported nowhere', async () => {
    act.read = () => Promise.reject(new TenantMovingError(tenantId, 'b'));
    const res = await call(owner, READ, { tenantId });
    expect(res).toMatchObject({
      status: 503,
      data: { code: 'TENANT_MOVING', data: { retryAfterSeconds: 30 } },
    });
    expect(res.headers.get('retry-after')).toBe('30');
    await passesEnded();
    expect(told).toEqual({ app: [], sent: [] });
  });

  it.each([
    ['an unknown error', () => new Error('kestrel'), 500, 'INTERNAL_SERVER_ERROR'],
    [
      'a failure the contract knows',
      () => new ORPCError('SERVICE_UNAVAILABLE', { status: 503, data: { retryAfterSeconds: 5 } }),
      503,
      'SERVICE_UNAVAILABLE',
    ],
  ] as const)('%s is reported once, by the runner', async (_, error, status, code) => {
    act.read = () => Promise.reject(error());
    const res = await call(owner, READ, { tenantId });
    expect(res).toMatchObject({ status, data: { code } });
    const [id = ''] = await t.taskIds();
    // Asked again, it is answered again and reported no second time.
    expect((await call(owner, READ, { tenantId }, task(id))).status).toBe(status);
    await passesEnded();
    expect(told.app).toEqual([]);
    expect(told.sent).toHaveLength(1);
    expect(told.sent[0]).toContain('staff task: test.read failed');
    expect(told.sent[0]).not.toContain('kestrel');
  });

  it('the pass it starts is no part of the request', async () => {
    const scope = new AsyncLocalStorage<string>();
    const seen: unknown[] = [];
    act.read = async () => {
      seen.push(scope.getStore());
      return { output: { seen: true } };
    };
    const res = await scope.run('request', () => call(owner, READ, { tenantId }));
    expect(res).toMatchObject({ status: 200, data: { seen: true } });
    expect(seen).toEqual([undefined]);
  });
});

describe('asked again', () => {
  it('a lost answer repeated with the header is the same answer, and nothing runs twice', async () => {
    act.write = async () => ({ output: { n: runs.length } });
    const first = await call(owner, WRITE, { tenantId });
    const [id = ''] = await t.taskIds();
    const again = await call(owner, WRITE, { tenantId }, task(id));
    expect(again).toMatchObject({ status: 200, data: first.data });
    expect(runs).toHaveLength(1);
    expect(await t.taskIds()).toEqual([id]);

    // From that task only: another person, kind, tenant or input, and no id at all.
    const elsewhere = await t.tenant();
    t.be(true);
    for (const [staffId, procedure, input, header] of [
      [other, WRITE, { tenantId }, id],
      [owner, READ, { tenantId }, id],
      [owner, WRITE, { tenantId: elsewhere }, id],
      [owner, WRITE, { tenantId, word: 'x' }, id],
      [owner, WRITE, { tenantId }, newId()],
      [owner, WRITE, { tenantId }, 'x'],
    ] as const) {
      const res = await call(staffId, procedure, input, task(header));
      expect(res).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
    }
    expect(await t.taskIds()).toEqual([id]);

    // 10 minutes later the answer is gone, and nothing is done again for it.
    await t.age(id, 11);
    await t.pass();
    expect((await call(owner, WRITE, { tenantId }, task(id))).status).toBe(404);
    expect(runs).toHaveLength(1);
  });

  it('not done in 8 seconds: task_pending with the task, which the repeat goes on waiting for', async () => {
    t.be(false);
    await evidence(1);
    const from = performance.now();
    const res = await call(owner, WRITE, { tenantId });
    expect(performance.now() - from).toBeGreaterThan(7_900);
    const [id = ''] = await t.taskIds();
    expect(res).toMatchObject({
      status: 409,
      data: { code: 'CONFLICT', data: { reason: 'task_pending', fields: [id] } },
    });
    // The pass of this process left it.
    await passesEnded();
    expect(runs).toEqual([]);
    expect(await t.row(id)).toMatchObject({ state: 'queued' });
    t.be(true);
    expect(await call(owner, WRITE, { tenantId }, task(id))).toMatchObject({
      status: 200,
      data: { role: 'erp_ops' },
    });
    expect(await t.taskIds()).toEqual([id]);
  }, 30_000);

  it('says so when the task expired or was interrupted', async () => {
    for (const [state, reason] of [
      ['queued', 'task_expired'],
      ['running', 'task_interrupted'],
    ] as const) {
      const id = await t.queue('write', owner, { tenantId });
      await t.sql(
        `update platform.staff_tenant_tasks
            set state = $2, lease_owner = case when $2 = 'running' then id end,
                lease_until = case when $2 = 'running' then now() end where id = $1::uuid`,
        [id, state],
      );
      await t.age(id, 11);
      await t.pass();
      expect(await call(owner, WRITE, { tenantId }, task(id))).toMatchObject({
        status: 409,
        data: { code: 'CONFLICT', data: { reason } },
      });
    }
    expect(runs).toEqual([]);
  });
});

describe('equal requests', () => {
  it('of one staff member join one task; of two each have their own, with a row of their own', async () => {
    act.write = async () => {
      await new Promise((done) => setTimeout(done, 300));
      return { output: { n: runs.length } };
    };
    const before = (await accessRows()).length;
    const all = await Promise.all(
      [owner, owner, other, owner].map((staffId) => call(staffId, WRITE, { tenantId })),
    );
    expect(all.map((res) => res.status)).toEqual([200, 200, 200, 200]);
    expect(await t.taskIds()).toHaveLength(2);
    expect(runs).toHaveLength(2);
    expect(
      (await accessRows())
        .slice(before)
        .map((r) => r.staff)
        .sort(),
    ).toEqual([owner, other].sort());
  });

  it('one that is overdue is not joined', async () => {
    const id = await t.queue('read', owner, { tenantId });
    await t.age(id, 11);
    expect((await call(owner, READ, { tenantId })).status).toBe(200);
    expect(await t.row(id)).toMatchObject({ state: 'expired' });
    expect(await t.taskIds()).toHaveLength(2);
  });
});

describe('no task is made', () => {
  it('while a deletion of the tenant runs', async () => {
    const id = newId();
    await t.sql(
      `insert into platform.tenant_operations (id, tenant_id, kind, state, lease_until)
       values ($1::uuid, $2::uuid, 'delete', 'running', now() + interval '1 day')`,
      [id, tenantId],
    );
    try {
      expect(await call(owner, READ, { tenantId })).toMatchObject({
        status: 409,
        data: { code: 'CONFLICT', data: { reason: 'deletion_running' } },
      });
    } finally {
      await t.sql('delete from platform.tenant_operations where id = $1::uuid', [id]);
    }
    expect(await t.taskIds()).toEqual([]);
  });

  it('background_off, only when no host reaches the database', async () => {
    t.be(false);
    const off = async () => {
      expect(await call(owner, READ, { tenantId })).toMatchObject({
        status: 409,
        data: { code: 'CONFLICT', data: { reason: 'background_off' } },
      });
      expect(await t.taskIds()).toEqual([]);
    };
    await off();
    // Not by a trace of erp_admin, nor by an old one of erp_ops.
    await evidence(0, 'erp_admin');
    await off();
    await evidence(11);
    await off();
    expect(await backgroundRuns('b')).toBe(false);
    await evidence(9);
    expect(await backgroundRuns('B')).toBe(true);
  });

  it('a database that sleeps is looked at by nobody: its trace counts for longer', async () => {
    await evidence(70);
    t.be(false);
    expect(await backgroundRuns('b')).toBe(false);
    await t.sql(`update platform.databases set kind = 'dedicated' where id = 'b'`);
    await t.sql(
      `insert into platform.job_cursors (name, cursor) values ('jobs.sleep', '{"all":"on","off":[]}')`,
    );
    try {
      t.be(false);
      const since = Date.now() - 10 * 60_000;
      const until = since + 60 * 60_000;
      const note = {
        worker: 'w',
        since,
        until,
        touchedAt: null,
        idleSince: since,
        openFailures: 0,
      };
      for (const kind of ['staff', 'worker'] as const) {
        await writeSleepNote(kind, 'b', { ...note, reason: 'check' }, 'admin');
      }
      expect(await backgroundRuns('b')).toBe(true);
      await evidence(76);
      expect(await backgroundRuns('b')).toBe(false);
    } finally {
      await t.sql(`delete from platform.job_cursors where name like 'jobs.%'`);
      await t.sql(`update platform.databases set kind = 'shared' where id = 'b'`);
    }
  });

  it('state A without OPS_*: this process does the work, whatever the evidence says', async () => {
    await t.world.bInState('A');
    t.be(false);
    expect(await call(owner, READ, { tenantId })).toMatchObject({
      status: 200,
      data: { role: 'erp_admin' },
    });
  });
});

it(
  'state B, this process without OPS_*, a worker with them: the worker does the work',
  async () => {
    t.be(true);
    let said = '';
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', resolve(__dirname, 'fixtures/worker-child.ts')],
      {
        cwd: root,
        env: {
          ...process.env,
          TENANT_SECRETS_KEYS: '',
          SENTRY_DSN: '',
          FLEET_TICKS: 'off',
          LIFECYCLE_TICKS: 'off',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    children.push(child);
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (d) => {
        said += String(d);
      });
    }
    t.be(false);
    await vi.waitFor(async () => expect(await backgroundRuns('b'), said).toBe(true), {
      timeout: START_MS,
      interval: 200,
    });
    expect(await call(owner, WRITE, { tenantId })).toMatchObject({
      status: 200,
      data: { role: 'erp_ops', pid: child.pid },
    });
    await passesEnded();
    expect(runs).toEqual([]);
    child.kill('SIGTERM');
    await once(child, 'exit');
  },
  2 * START_MS,
);
