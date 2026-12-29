// TS6CS05: the worker's lanes (track TS6C) on two tenant databases of a registry platform (track
// TS6A), on target `multi`: `erp_multi_a` is `main`, `erp_multi_b` is `b`. `database_tenants`
// answers each database's own tenants, and one worker whose list names both ids runs an event's
// job and a scheduled job of a tenant in each, in that tenant's own database: every run writes
// through `commitChange`, so `hosting.enter` checks the database it was routed to.
//
// The process has the variables of `multi` while the file runs. The worker takes one schema for
// all its lanes and a scratch queue is made per database, so `openQueue` is the real one with the
// scratch schema of the database asked for. Tenants, plan, job and schedule are the file's own.
// `b`'s registry row and credentials belong to other files and are not touched.
import type { Actor, Change, Json } from '@erp/db';
import { commitChange, getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, type ScratchQueue, scratchQueue, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createMultiTenant, type MultiTenant, multiEnv } from '../../db/test/multi.ts';
import {
  defineJob,
  defineSchedule,
  enqueueJob,
  type JobContext,
  startWorker,
  syncSchedules,
  type WorkerHandle,
} from '../src/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** The scratch schema of each database, once it is made. */
const schemas = vi.hoisted(() => new Map<string, string>());

vi.mock('@erp/db/queue', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db/queue')>();
  return {
    ...real,
    openQueue(options: Parameters<typeof real.openQueue>[0] = {}) {
      const schema = schemas.get(options.databaseId ?? 'main') ?? options.schema;
      return real.openQueue({ ...options, ...(schema === undefined ? {} : { schema }) });
    },
  };
});

const IDS = ['main', 'b'] as const;
type Id = (typeof IDS)[number];
const DATABASE: Record<Id, string> = { main: 'erp_multi_a', b: 'erp_multi_b' };
const target = (id: Id) => (id === 'main' ? 'tenant' : (`tenant:${id}` as const));

const suffix = newId().replaceAll('-', '').slice(-12);
const NAME = `lanesmulti.${suffix}.run`;
const PLAN = `lanesmulti${suffix}`;
const BUILD = `lanes-multi-${suffix}`;

const tenants = {} as Record<Id, MultiTenant>;
const queues: ScratchQueue[] = [];
const runs: { tenantId: string; ref: string | null; database: string }[] = [];
let worker: WorkerHandle | undefined;

const change = <T>(actor: Actor, apply: Change<T>['apply']): Change<T> => ({
  actor,
  action: 'lanesmulti.change',
  object: { kind: 'test', id: newId() },
  authorize: async () => {},
  validate: async () => {},
  apply,
  audit: () => ({}),
  events: () => [{ topic: 'lanesmulti.changed', payload: {} }],
});

async function until(what: string, probe: () => boolean): Promise<void> {
  const end = Date.now() + 4_000;
  while (!probe()) {
    if (Date.now() > end) throw new Error(`${what}: not in time\n${JSON.stringify(runs)}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const runsOf = (id: Id, scheduled: boolean) =>
  runs
    .filter((r) => r.tenantId === tenants[id].tenantId && (r.ref === null) === scheduled)
    .map((r) => r.database);

/** Every tenant `database_tenants` names for the database, page by page. */
async function tenantsOf(id: string): Promise<string[]> {
  const found: string[] = [];
  for (;;) {
    const page = await platformApi().database_tenants(id, found.at(-1) ?? null, 500);
    found.push(...page);
    if (page.length < 500) return found;
  }
}

beforeAll(async () => {
  const env = await multiEnv();
  for (const [key, value] of Object.entries(process.env)) {
    if (/^postgres(ql)?:\/\//.test(value ?? '')) vi.stubEnv(key, undefined);
  }
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);

  for (const id of IDS) {
    tenants[id] = await createMultiTenant(env, id);
    // The global setup drops what a killed run left in the databases of `test` only.
    await withConn('migrator', target(id), (c) =>
      c.query(`do $$ declare s text; begin
        for s in select nspname from pg_namespace
                  where nspname ~ '^pgboss_t_[0-9]+_[0-9a-f]+$'
                    and split_part(nspname, '_', 3)::bigint < extract(epoch from now()) - 900
        loop execute format('drop schema %I cascade', s); end loop; end $$`),
    );
    const scratch = await scratchQueue({ databaseId: id });
    queues.push(scratch);
    schemas.set(id, scratch.schema);
  }
  await withConn('migrator', 'platform', async (c) => {
    await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
    await c.query('insert into platform.plans (key, name) values ($1, $1)', [PLAN]);
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
      [PLAN],
    );
    await c.query('update platform.tenants set plan_key = $1 where id = any($2::uuid[])', [
      PLAN,
      IDS.map((id) => tenants[id].tenantId),
    ]);
  });

  const job = defineJob({
    name: NAME,
    queue: 'interactive',
    feature: 'core',
    async handler(ctx: JobContext) {
      const database = await ctx.commit(
        change(ctx.actor, async (tx) => {
          const [row] = await tx.query<{ name: string }>('select current_database()::text as name');
          return String(row?.name);
        }),
      );
      runs.push({ tenantId: ctx.tenantId, ref: ctx.event?.id ?? null, database });
    },
  });
  defineSchedule({ name: NAME, job, everySeconds: 3_600 });
}, 30_000);

afterAll(async () => {
  await worker?.stop();
  for (const id of IDS) {
    await withConn('dispatch', target(id), async (c) => {
      await c.query('delete from jobs.schedules where name = $1', [NAME]);
      if (worker) await c.query('delete from jobs.workers where id = $1::uuid', [worker.id]);
    });
  }
  for (const scratch of queues) await scratch.drop();
  for (const id of IDS) await tenants[id]?.remove();
  await withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.plan_features where plan_key = $1', [PLAN]);
    await c.query('delete from platform.plans where key = $1', [PLAN]);
  });
  vi.unstubAllEnvs();
}, 30_000);

describe('the lanes of one worker on two databases of the registry', () => {
  it('database_tenants names each tenant for its own database only', async () => {
    const own = IDS.map((id) => tenants[id].tenantId);
    const named = async (id: string) => (await tenantsOf(id)).filter((t) => own.includes(t));
    expect(await named('main')).toEqual([tenants.main.tenantId]);
    expect(await named('b')).toEqual([tenants.b.tenantId]);
  });

  it('a worker whose list names both ids runs the jobs of a tenant in each database, there', async () => {
    const refs = {} as Record<Id, string>;
    for (const id of IDS) {
      const actor: Actor = { userId: null, staffId: newId(), requestId: newId() };
      refs[id] = await commitChange(
        getTenantDb(tenants[id].tenantId),
        change(actor, (tx) => enqueueJob(tx, NAME, {} as Json)),
      );
    }
    // The schedule is due before the worker starts, so its first pass claims it.
    for (const { queue } of queues) await syncSchedules(queue, { scheduleNames: [NAME] });
    for (const id of IDS) {
      await withConn('dispatch', target(id), (c) =>
        c.query('update jobs.schedules set next_run_at = now() where name = $1', [NAME]),
      );
    }

    worker = await startWorker({
      role: 'client',
      kind: 'worker',
      queues: ['interactive'],
      dispatch: true,
      build: BUILD,
      databases: async () => [...IDS],
      tenantIds: IDS.map((id) => tenants[id].tenantId),
      scheduleNames: [NAME],
      stopGraceMs: 2_000,
    });
    await until('both jobs of both tenants', () =>
      IDS.every((id) => runsOf(id, false).length > 0 && runsOf(id, true).length > 0),
    );
    for (const id of IDS) {
      const beats = await withConn('dispatch', target(id), (c) =>
        c.query('select build from jobs.workers where id = $1::uuid', [worker?.id]),
      );
      expect(beats, id).toEqual([{ build: BUILD }]);
    }
    await worker.stop();

    // Each ran once, in the database of its tenant.
    for (const id of IDS) {
      expect(runsOf(id, false), id).toEqual([DATABASE[id]]);
      expect(runsOf(id, true), id).toEqual([DATABASE[id]]);
    }
    expect(
      runs
        .map((r) => r.ref)
        .filter((ref) => ref !== null)
        .sort(),
    ).toEqual(Object.values(refs).sort());
    // A write makes the tenant's hosting row (TS6A): it stands in its own database, in no other.
    for (const id of IDS) {
      for (const at of IDS) {
        const rows = await withConn('migrator', target(at), async (c) => {
          await c.query('begin');
          await c.query(`select set_config('app.tenant_id', $1, true)`, [tenants[id].tenantId]);
          return c.query('select state from hosting.tenants where tenant_id = $1::uuid', [
            tenants[id].tenantId,
          ]);
        });
        expect(rows, `${id} in ${at}`).toEqual(at === id ? [{ state: 'active' }] : []);
      }
    }
  });
});
