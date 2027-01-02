// T02AS14: the cron route of the admin API (docs/design/part-02.md sections 2.7 and 5, T02A). It
// is opened by CRON_SECRET only: 401 without it, with a wrong one, with CRON_SECRET unset and with
// a valid staff session but no secret; it never reads a session. With the secret it drains queue
// `staff` only, each tenant by the reach of its database, while no `staff` heartbeat is younger than 30 seconds. The drain
// runs on a scratch queue with the test's own tenant and heartbeats (`cronDrainSeams`).
import { newId } from '@erp/db/id';
import type { QueueJobData } from '@erp/db/queue';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  withConn,
} from '@erp/db/testing';
import { configureJobs, defineJob, type JobDef } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { CRON_BUDGET_MS } from '@erp/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AdminDeps,
  CRON_ASKED_MS,
  createAdminApp,
  lifecycleCronBudgetMs,
  lifecycleDidWork,
} from '../../src/app.ts';
import type { LifecycleTickSummary } from '../../src/lifecycle/tick.ts';
import {
  ADMIN_TEST_HOST,
  adminTestApp,
  type StaffTestSession,
  signInStaff,
  staffApp,
} from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts), because the
// cron route registers the staff jobs, and with them a replay hook of the restore that stays.
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  resetJobs();
  // the cron route hands the runner a reporter (registerStaffJobs), which resetJobs leaves
  configureJobs({});
  await closeConnections();
  vi.resetModules();
});

const SECRET = 'admin-cron-secret';
const HOUR_AHEAD = new Date(Date.now() + 60 * 60 * 1000);
const PATH = '/api/internal/cron';
// T11AS08: the route's hourly look at the dated parts has its own file (parts.test.ts); here it
// looks at no database.
const NO_PARTS: AdminDeps['cronPartsSeams'] = { databaseIds: async () => [] };

const cronRequest = (headers: Record<string, string> = {}, method = 'POST') =>
  new Request(`https://${ADMIN_TEST_HOST}${PATH}`, { method, headers });

interface Unauthenticated {
  json: { code: string; status: number };
}

describe('the cron route of the admin API', () => {
  const suffix = newId().replaceAll('-', '').slice(-12);
  let scratch: ScratchQueue;
  let t: Awaited<ReturnType<typeof createTestTenant>>;
  let owner: StaffTestSession;
  let staffJob: JobDef;
  let clientJob: JobDef;
  const ran: string[] = [];
  // The database role each staff run read its tenant with.
  const roles: string[] = [];
  const heartbeats: string[] = [];
  // T11DS01: the fleet tick runs after the drain; a fake here, which notes what had run by then.
  const FLEET = { parts: {}, stoppedEarly: false, elapsedMs: 0, errors: [] };
  const ranBeforeTick: string[][] = [];
  const fleetTick = vi.fn(async (_budgetMs: number) => {
    ranBeforeTick.push([...ran]);
    return FLEET;
  });

  const seams = (workerIds: string[] = []): AdminDeps['cronDrainSeams'] => ({
    now: HOUR_AHEAD,
    workerIds,
    schema: scratch.schema,
    databaseIds: ['main'],
    tenantIds: [t.tenantId],
    superviseIntervalSeconds: 1,
  });

  /** Sends a job straight to the scratch queue; resolves to its mark (the tenant id is real). */
  const send = async (job: JobDef): Promise<string> => {
    const data: QueueJobData = { v: 1, job: job.name, tenantId: t.tenantId, ref: null, n: 0 };
    const id = await scratch.queue.send(job.queue as 'staff' | 'interactive', data);
    if (!id) throw new Error('the job was not queued');
    return id;
  };

  const beat = async (kind: 'worker' | 'staff'): Promise<string> => {
    const id = newId();
    heartbeats.push(id);
    await scratch.queue.beat(
      { id, kind, queues: [kind === 'staff' ? 'staff' : 'interactive'], build: null },
      { at: new Date(HOUR_AHEAD.getTime() - 5_000) },
    );
    return id;
  };

  beforeAll(async () => {
    vi.stubEnv('CRON_SECRET', SECRET);
    scratch = await scratchQueue({ retryDelay: 0 });
    t = await createTestTenant();
    owner = await signInStaff('owner');
    staffJob = defineJob({
      name: `staff.crontest${suffix}`,
      queue: 'staff',
      feature: 'admin.core',
      async handler(ctx) {
        ran.push(`staff:${ctx.tenantId}`);
        const [row] = await ctx.db.read((tx) =>
          tx.query<{ role: string }>('select current_user::text as role'),
        );
        roles.push(String(row?.role));
      },
    });
    clientJob = defineJob({
      name: `crontest.client${suffix}`,
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        ran.push(`client:${ctx.tenantId}`);
      },
    });
  }, 60_000);

  afterAll(async () => {
    vi.unstubAllEnvs();
    if (t) {
      await withConn('dispatch', 'tenant', async (c) => {
        await c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
        await c.query('delete from jobs.workers where id = any($1::uuid[])', [heartbeats]);
        await c.query(`delete from jobs.workers where kind = 'drain' and queues = '{staff}'`);
      });
      await purgeTenant(t.tenantId);
    }
    await scratch?.drop();
  }, 30_000);

  describe('without the secret it answers 401 and nothing else', () => {
    const expect401 = async (res: Response) => {
      expect(res.status).toBe(401);
      const body = (await res.json()) as Unauthenticated & { drain?: unknown };
      expect(body.json.code).toBe('UNAUTHENTICATED');
      expect(body.drain).toBeUndefined();
      expect(fleetTick).not.toHaveBeenCalled();
    };

    it('no secret, a wrong secret, a wrong bearer', async () => {
      const app = adminTestApp({
        session: null,
        fleetTick,
        lifecycleTick: false,
        staffTasks: false,
        rolloutTick: false,
        cronPartsSeams: NO_PARTS,
        cronDrainSeams: seams(),
      });
      await expect401(await app.fetch(cronRequest()));
      await expect401(await app.fetch(cronRequest({}, 'GET')));
      await expect401(await app.fetch(cronRequest({ 'x-cron-secret': 'wrong' })));
      await expect401(await app.fetch(cronRequest({ 'x-cron-secret': `${SECRET}x` })));
      await expect401(await app.fetch(cronRequest({ authorization: 'Bearer wrong' }, 'GET')));
    });

    it('an unset or empty CRON_SECRET refuses everyone', async () => {
      const app = adminTestApp({
        session: null,
        fleetTick,
        lifecycleTick: false,
        staffTasks: false,
        rolloutTick: false,
        cronPartsSeams: NO_PARTS,
        cronDrainSeams: seams(),
      });
      try {
        vi.stubEnv('CRON_SECRET', '');
        await expect401(await app.fetch(cronRequest({ 'x-cron-secret': '' })));
        await expect401(await app.fetch(cronRequest({ authorization: 'Bearer ' }, 'GET')));
        vi.stubEnv('CRON_SECRET', undefined);
        await expect401(await app.fetch(cronRequest({ 'x-cron-secret': '' })));
        await expect401(await app.fetch(cronRequest({ 'x-cron-secret': 'undefined' })));
        await expect401(await app.fetch(cronRequest()));
      } finally {
        vi.stubEnv('CRON_SECRET', SECRET);
      }
    });

    it('a valid staff session without the secret is refused, and no session is read', async () => {
      const staff = staffApp({
        fleetTick,
        lifecycleTick: false,
        staffTasks: false,
        rolloutTick: false,
        cronPartsSeams: NO_PARTS,
        cronDrainSeams: seams(),
      });
      // The cookie is a valid owner session.
      expect((await staff.call('staff.me', undefined, owner.cookie)).status).toBe(200);
      await expect401(await staff.fetch(cronRequest({ cookie: owner.cookie }, 'GET')));
      await expect401(await staff.fetch(cronRequest({ cookie: owner.cookie })));
      // A session the app is handed is not asked for at all.
      const reader = vi.fn(async () => ({
        staffId: owner.staffId,
        roleKey: 'owner',
        secondFactor: true as const,
      }));
      const app = createAdminApp({
        getStaffSession: reader,
        fleetTick,
        lifecycleTick: false,
        staffTasks: false,
        rolloutTick: false,
        cronPartsSeams: NO_PARTS,
        cronDrainSeams: seams(),
      });
      await expect401(await app.fetch(cronRequest({ cookie: owner.cookie })));
      expect(reader).not.toHaveBeenCalled();
    });
  });

  it('with the secret it drains queue staff only, each tenant by the reach of its database', async () => {
    const staffId = await send(staffJob);
    await send(clientJob);
    const reader = vi.fn(async () => null);
    const app = createAdminApp({
      getStaffSession: reader,
      fleetTick,
      lifecycleTick: false,
      staffTasks: false,
      rolloutTick: false,
      cronPartsSeams: NO_PARTS,
      cronDrainSeams: seams(),
    });
    const res = await app.fetch(cronRequest({ authorization: `Bearer ${SECRET}` }, 'GET'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      drain: { ran: true, jobs: 1, failed: 0 },
      fleet: FLEET,
      rollouts: null,
      reach: expect.any(Object),
    });
    expect(ran).toEqual([`staff:${t.tenantId}`]);
    // The fleet tick ran once, after the drain, within the cron route's share.
    expect(ranBeforeTick.at(-1)).toEqual([`staff:${t.tenantId}`]);
    expect(fleetTick.mock.calls.at(-1)?.[0]).toBeLessThanOrEqual(12_000);
    // The run read its tenant as the role of the ticks.
    expect(roles).toEqual(['erp_ops']);
    expect(reader).not.toHaveBeenCalled();
    // The client job still waits: the admin drain does not touch the client's queues.
    const [waiting] = await scratch.queue.fetch('interactive', { batchSize: 1 });
    expect((waiting?.data as QueueJobData | undefined)?.job).toBe(clientJob.name);
    if (waiting) await scratch.queue.complete('interactive', waiting.id);
    // The staff job is completed.
    const rows = await withConn('dispatch', 'tenant', (c) =>
      c.query<{ state: string }>(`select state::text from ${scratch.schema}.job where id = $1`, [
        staffId,
      ]),
    );
    expect(rows).toEqual([{ state: 'completed' }]);
  }, 30_000);

  it('a staff heartbeat younger than 30 seconds keeps it away; a worker heartbeat does not', async () => {
    ran.length = 0;
    await send(staffJob);
    const staffBeat = await beat('staff');
    const live = await adminTestApp({
      session: null,
      fleetTick,
      lifecycleTick: false,
      staffTasks: false,
      rolloutTick: false,
      cronPartsSeams: NO_PARTS,
      cronDrainSeams: seams([staffBeat]),
    }).fetch(cronRequest({ 'x-cron-secret': SECRET }));
    expect(live.status).toBe(200);
    expect(await live.json()).toEqual({
      drain: { ran: false, jobs: 0, failed: 0 },
      fleet: FLEET,
      rollouts: null,
      reach: expect.any(Object),
    });
    expect(ran).toEqual([]);

    const workerBeat = await beat('worker');
    const res = await adminTestApp({
      session: null,
      fleetTick,
      lifecycleTick: false,
      staffTasks: false,
      rolloutTick: false,
      cronPartsSeams: NO_PARTS,
      cronDrainSeams: seams([workerBeat]),
    }).fetch(cronRequest({ 'x-cron-secret': SECRET }));
    expect(await res.json()).toEqual({
      drain: { ran: true, jobs: 1, failed: 0 },
      fleet: FLEET,
      rollouts: null,
      reach: expect.any(Object),
    });
    expect(ran).toEqual([`staff:${t.tenantId}`]);
  }, 30_000);

  // T02AS14 (second look): the route is no way around the gate. The secret is taken on this one
  // path with GET and POST; on every other path it is no sign-in, and nothing is drained.
  it('the secret opens this one path only: other methods and paths answer 404, the gate still asks for a session', async () => {
    ran.length = 0;
    const waitingId = await send(staffJob);
    const reader = vi.fn(async () => null);
    const app = createAdminApp({
      getStaffSession: reader,
      fleetTick,
      lifecycleTick: false,
      staffTasks: false,
      rolloutTick: false,
      cronPartsSeams: NO_PARTS,
      cronDrainSeams: seams(),
    });
    const secret = { 'x-cron-secret': SECRET, authorization: `Bearer ${SECRET}` };
    const answer = async (method: string, path: string) => {
      const res = await app.fetch(
        new Request(`https://${ADMIN_TEST_HOST}${path}`, { method, headers: secret }),
      );
      const body = (await res.json()) as Unauthenticated & { drain?: unknown };
      return { status: res.status, code: body.json?.code, drain: body.drain };
    };

    for (const [method, path] of [
      ['PUT', PATH],
      ['PATCH', PATH],
      ['DELETE', PATH],
      ['OPTIONS', PATH],
      ['GET', `${PATH}/`],
      ['POST', `${PATH}/`],
      ['GET', `${PATH}/x`],
      ['POST', `${PATH}/rpc/staff/me`],
      ['GET', '/api/internal'],
      ['GET', '/api/internal/'],
      ['GET', '/api/internal/CRON'],
      ['GET', '/api/internal%2Fcron'],
      ['GET', `/${PATH}`],
    ] as const) {
      expect(await answer(method, path), `${method} ${path}`).toEqual({
        status: 404,
        code: 'NOT_FOUND',
        drain: undefined,
      });
    }
    // None of those asked for a session either.
    expect(reader).not.toHaveBeenCalled();

    // Procedures: the gate reads the staff session, finds none and refuses, secret or not.
    const procedures = ['staff/me', 'jobs/overview', 'jobs/retry', 'tenants/list'];
    for (const procedure of procedures) {
      expect(await answer('POST', `/api/rpc/${procedure}`), procedure).toEqual({
        status: 401,
        code: 'UNAUTHENTICATED',
        drain: undefined,
      });
    }
    expect(reader).toHaveBeenCalledTimes(procedures.length);

    // Nothing was drained by any of them: the staff job still waits.
    expect(ran).toEqual([]);
    const state = () =>
      withConn('dispatch', 'tenant', (c) =>
        c.query<{ state: string }>(`select state::text from ${scratch.schema}.job where id = $1`, [
          waitingId,
        ]),
      );
    expect(await state()).toEqual([{ state: 'created' }]);

    // Control: the same headers on the path itself run it.
    const res = await app.fetch(cronRequest(secret, 'GET'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      drain: { ran: true, jobs: 1, failed: 0 },
      fleet: FLEET,
      rollouts: null,
      reach: expect.any(Object),
    });
    expect(ran).toEqual([`staff:${t.tenantId}`]);
    expect(await state()).toEqual([{ state: 'completed' }]);
  }, 30_000);

  // T11FS04: the lifecycle tick runs after the fleet and the rollout tick, with what is left of the cron budget.
  describe('the lifecycle tick', () => {
    const ROLLOUTS = { rollouts: {}, stoppedEarly: false, elapsedMs: 0, errors: [] };
    const LIFECYCLE: LifecycleTickSummary = {
      cleanup: null,
      operation: { kind: 'export', outcome: 'more' },
      perTick: {},
      hourly: {},
      stoppedEarly: false,
      elapsedMs: 3,
      errors: {},
    };

    it('runs after the fleet and the rollout tick with the time left of the cron budget and answers its summary', async () => {
      const order: string[] = [];
      const fleet = vi.fn(async (_budgetMs: number) => {
        order.push('fleet');
        return FLEET;
      });
      const rolloutTick = vi.fn(async (_budgetMs: number) => {
        order.push('rollouts');
        return ROLLOUTS;
      });
      const lifecycleTick = vi.fn(async (_budgetMs: number) => {
        order.push('lifecycle');
        return LIFECYCLE;
      });
      const started = Date.now();
      const res = await createAdminApp({
        getStaffSession: async () => null,
        fleetTick: fleet,
        rolloutTick,
        lifecycleTick,
        staffTasks: false,
        cronPartsSeams: NO_PARTS,
        cronDrainSeams: seams(),
      }).fetch(cronRequest({ 'x-cron-secret': SECRET }));
      const spent = Date.now() - started;
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.fleet).toEqual(FLEET);
      expect(body.rollouts).toEqual(ROLLOUTS);
      expect(body.lifecycle).toEqual(LIFECYCLE);
      expect(order).toEqual(['fleet', 'rollouts', 'lifecycle']);
      expect(lifecycleTick).toHaveBeenCalledTimes(1);
      const budget = lifecycleTick.mock.calls[0]?.[0] ?? -1;
      expect(budget).toBeLessThanOrEqual(CRON_BUDGET_MS);
      expect(budget).toBeGreaterThanOrEqual(Math.max(0, CRON_BUDGET_MS - spent));
    }, 30_000);

    it('leaves the ticks their time: in the whole route the work staff asked for has a share, alone all of it', async () => {
      const staffTasks = vi.fn(async (_budgetMs: number, _askedMs?: number) => ({
        tasks: {},
        errors: {},
      }));
      const app = createAdminApp({
        getStaffSession: async () => null,
        fleetTick: false,
        rolloutTick: false,
        lifecycleTick: false,
        staffTasks,
        cronPartsSeams: NO_PARTS,
        cronDrainSeams: seams(),
      });
      const given = { 'x-cron-secret': SECRET };
      expect((await app.fetch(cronRequest(given))).status).toBe(200);
      const whole = cronRequest(given);
      const alone = new Request(`${whole.url}?only=staff-tasks`, {
        method: 'POST',
        headers: given,
      });
      expect((await app.fetch(alone)).status).toBe(200);
      expect(staffTasks.mock.calls.map(([, askedMs]) => askedMs)).toEqual([
        CRON_ASKED_MS,
        undefined,
      ]);
    }, 30_000);

    it('the budget is what is left of the cron budget, never below 0; an idle tick adds no key', () => {
      expect(lifecycleCronBudgetMs(1_000, 1_000)).toBe(CRON_BUDGET_MS);
      expect(lifecycleCronBudgetMs(1_000, 6_000)).toBe(CRON_BUDGET_MS - 5_000);
      expect(lifecycleCronBudgetMs(1_000, 1_000 + CRON_BUDGET_MS + 5_000)).toBe(0);
      expect(lifecycleDidWork(LIFECYCLE)).toBe(true);
      expect(lifecycleDidWork({ ...LIFECYCLE, operation: null })).toBe(false);
      expect(lifecycleDidWork({ ...LIFECYCLE, operation: null, errors: { claim: 1 } })).toBe(true);
      expect(lifecycleDidWork({ ...LIFECYCLE, operation: null, cleanup: { kind: 'export' } })).toBe(
        true,
      );
    });

    it('with lifecycleTick false none runs and the answer has no lifecycle', async () => {
      const app = createAdminApp({
        getStaffSession: async () => null,
        fleetTick,
        rolloutTick: false,
        lifecycleTick: false,
        staffTasks: false,
        cronPartsSeams: NO_PARTS,
        cronDrainSeams: seams(),
      });
      const res = await app.fetch(cronRequest({ 'x-cron-secret': SECRET }));
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.fleet).toEqual(FLEET);
      expect('lifecycle' in body).toBe(false);
    }, 30_000);
  });
});
