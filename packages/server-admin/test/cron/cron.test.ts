// T02AS14: the cron route of the admin API (docs/design/part-02.md sections 2.7 and 5, T02A). It
// is opened by CRON_SECRET only: 401 without it, with a wrong one, with CRON_SECRET unset and with
// a valid staff session but no secret; it never reads a session. With the secret it drains queue
// `staff` only, as `erp_admin`, while no `staff` heartbeat is younger than 30 seconds. The drain
// runs on a scratch queue with the test's own tenant and heartbeats (`cronDrainSeams`).
import { newId } from '@erp/db/id';
import type { QueueJobData } from '@erp/db/queue';
import {
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  withConn,
} from '@erp/db/testing';
import { defineJob, type JobDef } from '@erp/jobs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type AdminDeps, createAdminApp } from '../../src/app.ts';
import {
  ADMIN_TEST_HOST,
  adminTestApp,
  type StaffTestSession,
  signInStaff,
  staffApp,
} from '../../src/testing.ts';

const SECRET = 'admin-cron-secret';
const HOUR_AHEAD = new Date(Date.now() + 60 * 60 * 1000);
const PATH = '/api/internal/cron';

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
    };

    it('no secret, a wrong secret, a wrong bearer', async () => {
      const app = adminTestApp({ session: null, cronDrainSeams: seams() });
      await expect401(await app.fetch(cronRequest()));
      await expect401(await app.fetch(cronRequest({}, 'GET')));
      await expect401(await app.fetch(cronRequest({ 'x-cron-secret': 'wrong' })));
      await expect401(await app.fetch(cronRequest({ 'x-cron-secret': `${SECRET}x` })));
      await expect401(await app.fetch(cronRequest({ authorization: 'Bearer wrong' }, 'GET')));
    });

    it('an unset or empty CRON_SECRET refuses everyone', async () => {
      const app = adminTestApp({ session: null, cronDrainSeams: seams() });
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
      const staff = staffApp({ cronDrainSeams: seams() });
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
      const app = createAdminApp({ getStaffSession: reader, cronDrainSeams: seams() });
      await expect401(await app.fetch(cronRequest({ cookie: owner.cookie })));
      expect(reader).not.toHaveBeenCalled();
    });
  });

  it('with the secret it drains queue staff only, as the admin role', async () => {
    const staffId = await send(staffJob);
    await send(clientJob);
    const reader = vi.fn(async () => null);
    const app = createAdminApp({ getStaffSession: reader, cronDrainSeams: seams() });
    const res = await app.fetch(cronRequest({ authorization: `Bearer ${SECRET}` }, 'GET'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ drain: { ran: true, jobs: 1, failed: 0 } });
    expect(ran).toEqual([`staff:${t.tenantId}`]);
    // The run read its tenant as the admin role.
    expect(roles).toEqual(['erp_admin']);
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
    const live = await adminTestApp({ session: null, cronDrainSeams: seams([staffBeat]) }).fetch(
      cronRequest({ 'x-cron-secret': SECRET }),
    );
    expect(live.status).toBe(200);
    expect(await live.json()).toEqual({ drain: { ran: false, jobs: 0, failed: 0 } });
    expect(ran).toEqual([]);

    const workerBeat = await beat('worker');
    const res = await adminTestApp({ session: null, cronDrainSeams: seams([workerBeat]) }).fetch(
      cronRequest({ 'x-cron-secret': SECRET }),
    );
    expect(await res.json()).toEqual({ drain: { ran: true, jobs: 1, failed: 0 } });
    expect(ran).toEqual([`staff:${t.tenantId}`]);
  }, 30_000);
});
