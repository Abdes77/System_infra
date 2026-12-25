// Review G (autobuild/reviews/chain-f/G-concurrency.md), finding G5: `runSchedules` claimed the
// due schedules (which moves `next_run_at` a whole interval on) before it read the tenants from
// the platform; a platform that was away at that moment lost the run, a daily job a whole day.
// The tenants are read first and the claim comes last, so a failed tick leaves the schedule due.
import { newId } from '@erp/db/id';
import {
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

const outage = vi.hoisted(() => ({ on: false }));
vi.mock('@erp/db', async (orig) => {
  const real = await orig<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: (...a: Parameters<typeof real.platformApi>) =>
      new Proxy(real.platformApi(...a), {
        get: (t, k) =>
          outage.on && typeof Reflect.get(t, k) === 'function'
            ? async () => {
                throw Object.assign(new Error('platform down'), { code: 'ECONNREFUSED' });
              }
            : Reflect.get(t, k),
      }),
  };
});

import { defineJob, defineSchedule, runSchedules, syncSchedules } from '../src/index.ts';
import { resetJobs } from '../src/testing.ts';

const suffix = newId().replaceAll('-', '').slice(-12);
const name = `schedout.${suffix}.daily`;
let scratch: ScratchQueue;
let tenant: TestTenant;

beforeAll(async () => {
  resetJobs();
  scratch = await scratchQueue({ retryDelay: 0 });
  const plan = `schedoutplan${suffix}`;
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.plans (key, name) values ($1, $1) on conflict do nothing', [
      plan,
    ]);
    await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')
       on conflict do nothing`,
      [plan],
    );
  });
  tenant = await createTestTenant({ planKey: plan });
}, 30_000);

afterAll(async () => {
  outage.on = false;
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.schedules where name = $1', [name]),
  );
  if (tenant) await purgeTenant(tenant.tenantId);
  await scratch?.drop();
  resetJobs();
}, 30_000);

it('a tick that cannot read the tenants leaves the schedule due: the next tick runs it', async () => {
  const job = defineJob({
    name: `schedout.${suffix}.job`,
    queue: 'interactive',
    feature: 'core',
    async handler() {},
  });
  defineSchedule({ name, job, everySeconds: 86_400 });
  const options = { tenantIds: [tenant.tenantId], scheduleNames: [name] };
  await syncSchedules(scratch.queue, options);
  outage.on = true;
  await expect(runSchedules(scratch.queue, options)).rejects.toMatchObject({
    code: 'ECONNREFUSED',
  });
  outage.on = false;
  expect(await scratch.queue.dueSchedules([name])).toEqual([name]);
  expect(await runSchedules(scratch.queue, options)).toEqual({ claimed: 1, sent: 1, waiting: 0 });
  expect(await scratch.queue.dueSchedules([name])).toEqual([]);
  expect((await runSchedules(scratch.queue, options)).claimed).toBe(0);
}, 60_000);
