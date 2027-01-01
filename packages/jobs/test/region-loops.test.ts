// The loops over tenants of the job queue (docs/design/part-31.md 2.19, Q31.44): a due schedule and
// a rebuild of the pointers reach only the tenants the deployment's region serves (`APP_REGION`
// unset: `eu`; `na`: `na` and `ca`); as the admin role a rebuild reaches every region, because staff
// code is not split. The file has databases of its own (`twoRegions`: each tenant lies in a database
// of its region), so the walks run as in the product, without the test seam `tenantIds`, and find
// only the tenants planted here.
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue } from '@erp/db/queue';
import { closeConnections, type ScratchQueue, scratchQueue, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRegistryCaches } from '../../db/src/registry.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../db/test/regions/two-regions.ts';
import {
  defineJob,
  defineSchedule,
  rebuildPointers,
  runSchedules,
  syncSchedules,
} from '../src/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const PLAN = 'region-loops';
const suffix = newId().replaceAll('-', '').slice(-12);

let db: TwoRegions;
/** A queue in each tenant database; `queue` is the one of `main`. */
const DATABASES = { main: 'tenant', na1: 'tenant:na1', ca1: 'tenant:ca1' } as const;
const scratches: ScratchQueue[] = [];
let queue: Queue;
/** The database each tenant lies in. */
const databaseOf = new Map<string, string>();
/** The active tenants each deployment serves, in id order. */
let eu: string[];
let na: string[];
/** A closed tenant of each region, whose deletion has not begun. */
let closed: { eu: string; na: string };

/** This process is `region`'s deployment from here on; `undefined`: `APP_REGION` is unset. */
function deploy(region: string | undefined): void {
  const vars = db.stubWithHelpers(region === 'na' ? 'na' : 'eu');
  for (const [name, value] of Object.entries({ ...vars, APP_REGION: region })) {
    vi.stubEnv(name, value);
  }
}

async function tenant(
  region: 'eu' | 'na' | 'ca',
  status: 'active' | 'closed' = 'active',
): Promise<string> {
  const { tenantId, databaseId } = await db.createTenant(region);
  databaseOf.set(tenantId, databaseId);
  await db.sql(
    'platform',
    `update platform.tenants set plan_key = $2, status = $3,
            closed_at = case when $3 = 'closed' then now() end
      where id = $1::uuid`,
    [tenantId, PLAN, status],
  );
  return tenantId;
}

beforeAll(async () => {
  db = await twoRegions();
  deploy(undefined);
  await db.sql('platform', 'insert into platform.plans (key, name) values ($1, $1)', [PLAN]);
  await db.sql(
    'platform',
    `insert into platform.features (key) values ('core') on conflict do nothing`,
  );
  await db.sql(
    'platform',
    `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
    [PLAN],
  );
  eu = [await tenant('eu'), await tenant('eu')].sort();
  na = [await tenant('na'), await tenant('ca')].sort();
  closed = { eu: await tenant('eu', 'closed'), na: await tenant('na', 'closed') };
  deploy(undefined);
  for (const databaseId of Object.keys(DATABASES))
    scratches.push(await scratchQueue({ databaseId }));
  queue = (scratches[0] as ScratchQueue).queue;
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  if (db) deploy(undefined);
  for (const scratch of scratches) await scratch.drop();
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
    for (const q of scratches) await syncSchedules(q.queue, options);
    for (const [region, served, databases] of [
      [undefined, eu, ['main']],
      ['na', na, ['na1', 'ca1']],
      ['eu', eu, ['main']],
    ] as const) {
      deploy(region);
      const queued: string[] = [];
      for (const { queue: own } of scratches) {
        const target = DATABASES[own.databaseId as keyof typeof DATABASES];
        await withConn('migrator', target, (c) =>
          c.query(
            `update jobs.schedules set next_run_at = now() - interval '1 second' where name = $1`,
            [name],
          ),
        );
        const here = served.filter((id) => databaseOf.get(id) === own.databaseId);
        // In the queue of another region's database nothing is claimed either: the turn stays its own.
        expect(await runSchedules(own, options)).toEqual({
          claimed: databases.some((id) => id === own.databaseId) ? 1 : 0,
          sent: here.length,
          waiting: 0,
        });
        const jobs = await own.fetch('interactive', { batchSize: 50 });
        const ids = jobs.map((j) => (j.data as { tenantId: string }).tenantId).sort();
        expect(ids).toEqual(here);
        queued.push(...ids);
        for (const j of jobs) await own.complete('interactive', j.id);
      }
      expect(queued.sort()).toEqual(served);
    }
  });

  it('a closed tenant that settles gets its schedule from the deployment of its region and from no other', async () => {
    const job = defineJob({
      name: `regionloops.${suffix}.settles`,
      queue: 'interactive',
      feature: 'core',
      account: 'settles',
      handler: async () => {},
    });
    const name = `regionloops.${suffix}.settles-every`;
    defineSchedule({ name, job, everySeconds: 60 });
    const options = { scheduleNames: [name] };
    for (const q of scratches) await syncSchedules(q.queue, options);
    for (const [region, active, own] of [
      [undefined, eu, closed.eu],
      ['na', na, closed.na],
    ] as const) {
      deploy(region);
      const queued: string[] = [];
      for (const { queue: at } of scratches) {
        await withConn('migrator', DATABASES[at.databaseId as keyof typeof DATABASES], (c) =>
          c.query(
            `update jobs.schedules set next_run_at = now() - interval '1 second' where name = $1`,
            [name],
          ),
        );
        await runSchedules(at, options);
        for (const j of await at.fetch('interactive', { batchSize: 50 })) {
          const { tenantId } = j.data as { tenantId: string };
          expect(databaseOf.get(tenantId)).toBe(at.databaseId);
          queued.push(tenantId);
          await at.complete('interactive', j.id);
        }
      }
      expect(queued.sort()).toEqual([...active, own].sort());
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
      'platform',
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

describe('schedules while the list of the databases cannot be read', () => {
  it('a database not known to be served is not claimed: it stays due until the list answers, and runs once', async () => {
    const job = defineJob({
      name: `regionloops.${suffix}.unlisted`,
      queue: 'interactive',
      feature: 'core',
      handler: async () => {},
    });
    const name = `regionloops.${suffix}.unlisted-every`;
    defineSchedule({ name, job, everySeconds: 86_400 });
    const options = { scheduleNames: [name] };
    const own = scratches.find((s) => s.queue.databaseId === 'na1')?.queue as Queue;
    await syncSchedules(own, options);
    const nextRun = () =>
      withConn('migrator', DATABASES.na1, (c) =>
        c.query('select next_run_at::text as at from jobs.schedules where name = $1', [name]),
      );
    const due = await nextRun();
    expect(due).toHaveLength(1);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const list = 'platform_api.databases_list';
    await db.sql('platform', `alter function ${list}() rename to databases_list_later`);
    try {
      await db.sql(
        'platform',
        `create function ${list}() returns table (id text) language plpgsql as $$
         begin raise exception 'the database is starting up' using errcode = '57P03'; end $$`,
      );
      await db.sql('platform', `grant execute on function ${list}() to erp_client`);
      deploy('na');
      // A process that never read the list.
      resetRegistryCaches();
      await expect(runSchedules(own, options)).rejects.toMatchObject({ code: '57P03' });
      expect(await nextRun()).toEqual(due);
    } finally {
      log.mockRestore();
      await db.sql('platform', `drop function if exists ${list}()`);
      await db.sql('platform', `alter function ${list}_later() rename to databases_list`);
      resetRegistryCaches();
    }
    const here = na.filter((id) => databaseOf.get(id) === 'na1');
    expect(here).toHaveLength(1);
    expect(await runSchedules(own, options)).toEqual({ claimed: 1, sent: 1, waiting: 0 });
    expect((await runSchedules(own, options)).claimed).toBe(0);
    for (const j of await own.fetch('interactive', { batchSize: 50 })) {
      await own.complete('interactive', j.id);
    }
  });
});

describe('rebuildPointers', () => {
  /**
   * The pointers are the dispatcher's: row-level security hides them from the migrator. One
   * statement in each tenant database, the rows of all of them.
   */
  const asDispatch = async <R extends Record<string, unknown>>(text: string): Promise<R[]> => {
    const rows: R[] = [];
    for (const target of Object.values(DATABASES)) {
      rows.push(...(await withConn('dispatch', target, (c) => c.query<R>(text))));
    }
    return rows;
  };
  /** Writes one event of `topic` for every tenant, and loses all pointers. */
  async function loseQueue(topic: string, role: 'client' | 'admin') {
    for (const id of [...eu, ...na]) {
      // Each in the deployment that serves it: the client writes in no other.
      deploy(na.includes(id) ? 'na' : undefined);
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
    return rows.map((r) => r.id).sort();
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
