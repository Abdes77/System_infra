// The loops over tenants of the job queue (docs/design/part-31.md 2.19, Q31.44): a due schedule and
// a rebuild of the pointers reach only the tenants the deployment's region serves (`APP_REGION`
// unset: `eu`; `na`: `na` and `ca`); as the admin role a rebuild reaches every region, because staff
// code is not split. The file has a database of its own (`regionScratch`), so the walks run as in
// the product, without the test seam `tenantIds`, and find only the tenants planted here.
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue } from '@erp/db/queue';
import { createTestTenant, type ScratchQueue, scratchQueue, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type RegionScratch,
  regionScratch,
  SCRATCH_TIMEOUT_MS,
} from '../../db/test/regions/scratch.ts';
import {
  defineJob,
  defineSchedule,
  rebuildPointers,
  runSchedules,
  syncSchedules,
} from '../src/index.ts';

const PLAN = 'region-loops';
const suffix = newId().replaceAll('-', '').slice(-12);

let db: RegionScratch;
let scratch: ScratchQueue | undefined;
let queue: Queue;
/** The active tenants each deployment serves, in id order. */
let eu: string[];
let na: string[];

/** This process is `region`'s deployment from here on; `undefined`: `APP_REGION` is unset. */
const deploy = (region: string | undefined) => vi.stubEnv('APP_REGION', region);

async function tenant(region: string, status: 'active' | 'closed' = 'active'): Promise<string> {
  const { tenantId } = await createTestTenant({ planKey: PLAN, status });
  await db.sql('update platform.tenants set region = $2 where id = $1::uuid', [tenantId, region]);
  return tenantId;
}

beforeAll(async () => {
  db = await regionScratch();
  for (const [name, value] of Object.entries(db.stub)) vi.stubEnv(name, value);
  await db.sql('insert into platform.plans (key, name) values ($1, $1)', [PLAN]);
  await db.sql(`insert into platform.features (key) values ('core') on conflict do nothing`);
  await db.sql(`insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`, [
    PLAN,
  ]);
  eu = [await tenant('eu'), await tenant('eu')].sort();
  na = [await tenant('na'), await tenant('ca')].sort();
  await tenant('eu', 'closed');
  await tenant('na', 'closed');
  scratch = await scratchQueue();
  queue = scratch.queue;
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await scratch?.drop();
  vi.unstubAllEnvs();
  await db?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  deploy(undefined);
});

describe('schedules', () => {
  it('a due schedule queues a job for each tenant of the deployment’s region and no other', async () => {
    const job = defineJob({
      name: `regionloops.${suffix}.job`,
      queue: 'interactive',
      feature: 'core',
      handler: async () => {},
    });
    const name = `regionloops.${suffix}.every`;
    defineSchedule({ name, job, everySeconds: 60 });
    const options = { scheduleNames: [name] };
    await syncSchedules(queue, options);
    for (const [region, served] of [
      [undefined, eu],
      ['na', na],
      ['eu', eu],
    ] as const) {
      deploy(region);
      await db.sql(
        `update jobs.schedules set next_run_at = now() - interval '1 second' where name = $1`,
        [name],
      );
      expect(await runSchedules(queue, options)).toEqual({
        claimed: 1,
        sent: served.length,
        waiting: 0,
      });
      const jobs = await queue.fetch('interactive', { batchSize: 50 });
      expect(jobs.map((j) => (j.data as { tenantId: string }).tenantId).sort()).toEqual(served);
      for (const j of jobs) await queue.complete('interactive', j.id);
    }
  });

  it('a process whose APP_REGION is unfit claims no schedule: it stays due for a fit one', async () => {
    const job = defineJob({
      name: `regionloops.${suffix}.unfit`,
      queue: 'interactive',
      feature: 'core',
      handler: async () => {},
    });
    const name = `regionloops.${suffix}.unfit-every`;
    defineSchedule({ name, job, everySeconds: 60 });
    const options = { scheduleNames: [name] };
    await syncSchedules(queue, options);
    await db.sql(
      `update jobs.schedules set next_run_at = now() - interval '1 second' where name = $1`,
      [name],
    );
    for (const value of ['ca', 'postgres://u:secret@h/db']) {
      deploy(value);
      const error = await runSchedules(queue, options).then(
        () => null,
        (e: Error) => e,
      );
      expect(error?.message).toMatch(/^APP_REGION is no region/);
      expect(error?.message).not.toContain('secret');
    }
    deploy(undefined);
    expect(await runSchedules(queue, options)).toEqual({ claimed: 1, sent: eu.length, waiting: 0 });
    for (const j of await queue.fetch('interactive', { batchSize: 50 })) {
      await queue.complete('interactive', j.id);
    }
  });
});

describe('rebuildPointers', () => {
  /** The pointers are the dispatcher's: row-level security hides them from the migrator. */
  const asDispatch = <R extends Record<string, unknown>>(text: string): Promise<R[]> =>
    withConn('dispatch', 'tenant', (c) => c.query<R>(text));
  /** Writes one event of `topic` for every tenant, and loses all pointers. */
  async function loseQueue(topic: string, role: 'client' | 'admin') {
    for (const id of [...eu, ...na]) {
      await commitChange(getTenantDb(id, role), {
        actor: { userId: null, staffId: null, requestId: 'region-loops' },
        action: 'regionloops.write',
        object: { kind: 'test', id },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => null,
        audit: () => ({}),
        events: () => [{ topic, payload: {} }],
      });
    }
    await asDispatch('delete from jobs.due');
    expect(await pointed()).toEqual([]);
  }
  /** The tenants that have a pointer. */
  const pointed = async () => {
    const rows = await asDispatch<{ id: string }>(
      'select distinct tenant_id::text as id from jobs.due order by 1',
    );
    return rows.map((r) => r.id);
  };

  it('as the client role writes the pointers of its deployment’s region only', async () => {
    for (const [region, served] of [
      [undefined, eu],
      ['na', na],
    ] as const) {
      await loseQueue(`regionloops.${suffix}.made`, 'client');
      deploy(region);
      const visited: string[] = [];
      const result = await rebuildPointers({ onTenant: (id) => void visited.push(id) });
      expect(result.tenants).toBe(served.length);
      expect(visited).toEqual(served);
      expect(await pointed()).toEqual(served);
    }
  });

  it('as the admin role writes the staff pointers of every region, in any deployment', async () => {
    const all = [...eu, ...na].sort();
    for (const region of [undefined, 'na']) {
      await loseQueue(`job.staff.regionloops.${suffix}`, 'admin');
      deploy(region);
      expect((await rebuildPointers({ role: 'admin' })).tenants).toBe(all.length);
      expect(await pointed()).toEqual(all);
    }
  });
});
