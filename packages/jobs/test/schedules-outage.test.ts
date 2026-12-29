// Review G (autobuild/reviews/chain-f/G-concurrency.md), finding G5: `runSchedules` claimed the
// due schedules (which moves `next_run_at` a whole interval on) before it read the tenants from
// the platform; a platform that was away at that moment lost the run, a daily job a whole day.
// The tenants are read first and the claim comes last, so a failed tick leaves the schedule due.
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
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

const outage = vi.hoisted(() => ({ on: false, gone: '', away: '' }));
vi.mock('@erp/db', async (orig) => {
  const real = await orig<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: (...a: Parameters<typeof real.platformApi>) =>
      new Proxy(real.platformApi(...a), {
        get: (t, k) => {
          if (outage.on && typeof Reflect.get(t, k) === 'function') {
            return async () => {
              throw Object.assign(new Error('platform down'), { code: 'ECONNREFUSED' });
            };
          }
          // A tenant deleted after `tenant_runtime` answered for it.
          if (outage.gone && k === 'billing_state') {
            return async (id: string) => {
              if (id === outage.gone) throw new real.PlatformApiError('TENANT_NOT_FOUND');
              return t.billing_state(id);
            };
          }
          // The platform fails for one tenant only, with another error than "not found".
          if (outage.away && k === 'billing_state') {
            return async (id: string) => {
              if (id === outage.away) {
                throw Object.assign(new Error('connection lost'), { code: 'ECONNRESET' });
              }
              return t.billing_state(id);
            };
          }
          return Reflect.get(t, k);
        },
      }),
  };
});

import { defineJob, defineSchedule, runSchedules, syncSchedules } from '../src/index.ts';
import { resetJobs } from '../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const suffix = newId().replaceAll('-', '').slice(-12);
const name = `schedout.${suffix}.daily`;
let scratch: ScratchQueue;
let tenant: TestTenant;
let other: TestTenant;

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
  other = await createTestTenant({ planKey: plan });
}, 30_000);

afterAll(async () => {
  outage.on = false;
  outage.gone = '';
  outage.away = '';
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.schedules where name like $1', [`schedout.${suffix}.%`]),
  );
  if (tenant) await purgeTenant(tenant.tenantId);
  if (other) await purgeTenant(other.tenantId);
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

it('a tenant deleted between the two reads is passed by alone: the round goes on for the others (review R5, SHOULD 1)', async () => {
  const job = defineJob({
    name: `schedout.${suffix}.job2`,
    queue: 'interactive',
    feature: 'core',
    async handler() {},
  });
  const second = `schedout.${suffix}.hourly`;
  defineSchedule({ name: second, job, everySeconds: 3_600 });
  const options = { tenantIds: [tenant.tenantId, other.tenantId], scheduleNames: [second] };
  await syncSchedules(scratch.queue, options);
  outage.gone = other.tenantId;
  try {
    expect(await runSchedules(scratch.queue, options)).toEqual({ claimed: 1, sent: 1, waiting: 0 });
  } finally {
    outage.gone = '';
  }
}, 60_000);

it('any other error of the billing state passes no tenant by: the round ends, the schedule stays due and the next tick sends to all', async () => {
  const job = defineJob({
    name: `schedout.${suffix}.job3`,
    queue: 'interactive',
    feature: 'core',
    async handler() {},
  });
  const third = `schedout.${suffix}.third`;
  defineSchedule({ name: third, job, everySeconds: 86_400 });
  const options = { tenantIds: [tenant.tenantId, other.tenantId], scheduleNames: [third] };
  await syncSchedules(scratch.queue, options);
  outage.away = other.tenantId;
  try {
    await expect(runSchedules(scratch.queue, options)).rejects.toMatchObject({
      code: 'ECONNRESET',
    });
  } finally {
    outage.away = '';
  }
  expect(await scratch.queue.dueSchedules([third])).toEqual([third]);
  expect(await runSchedules(scratch.queue, options)).toEqual({ claimed: 1, sent: 2, waiting: 0 });
}, 60_000);
