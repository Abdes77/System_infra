// One minute of the scheduled call in each deployment (docs/design/part-31.md 2.19, Q31.44; TS7BS13):
// the whole cron route with its own jobs and the drain on, over `main` (region `eu`) and `na1`
// (region `na`) behind one platform database. `postgres` is recorded, and so is `openQueue`, the one
// door of the dispatcher: "nothing" means no client was made for the other region's database and
// nothing was asked of one made before. Each deployment's environment names the dispatch URL of both
// databases (`stubWithHelpers`), so only the registry tells whose they are.
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { defineJob, type JobDef, jobEvent } from '@erp/jobs';
import { resetDrainLists } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRegistryCaches } from '../../../db/src/registry.ts';
import { recorded, resetRecorded } from '../../../db/test/regions/recording.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../db/test/regions/two-regions.ts';
import { gatherReadinessFacts } from '../../src/health/facts.ts';
import { NOTHING, runCron, touched } from './cron-run.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

vi.mock('postgres', async (importOriginal) =>
  (await import('../../../db/test/regions/recording.ts')).recordPostgres(
    await importOriginal<{ default: unknown }>(),
  ),
);
vi.mock('@erp/db/queue', async (importOriginal) =>
  (await import('../../../db/test/regions/recording.ts')).recordQueues(
    await importOriginal<typeof import('@erp/db/queue')>(),
  ),
);

type Region = 'eu' | 'na';
const PLAN = 'database-loops';
const suffix = newId().replaceAll('-', '').slice(-12);

let db: TwoRegions;
const tenants: Record<Region, string[]> = { eu: [], na: [] };
/** The tenants the queued jobs ran for, and the job on the queue `webhooks` with its queue. */
const ran: string[] = [];
let jobs: JobDef[];
/** A call drains its database twice: once for the other queues, once for `webhooks` (T09ES01b). */
const PASSES = 2;
let lines: string[];

type Vars = Record<string, string | undefined>;
function deploy(region: Region, vars: Vars = db.stubWithHelpers(region)): void {
  for (const [name, value] of Object.entries(vars)) {
    vi.stubEnv(name, value);
  }
}

beforeAll(async () => {
  db = await twoRegions();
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
  jobs = [
    defineJob({
      name: `databaseloops.${suffix}`,
      queue: 'interactive',
      feature: 'core',
      handler: async (ctx) => void ran.push(ctx.tenantId),
    }),
    defineJob({
      name: `databaseloops.webhooks.${suffix}`,
      queue: 'webhooks',
      feature: 'core',
      handler: async (ctx) => void ran.push(`webhooks ${ctx.tenantId}`),
    }),
  ];
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await db?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  resetRegistryCaches();
  ran.length = 0;
  lines = [];
  for (const level of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void lines.push(args.join(' ')));
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function tenant(region: Region | 'ca'): Promise<string> {
  const { tenantId } = await db.createTenant(region);
  await db.sql('platform', 'update platform.tenants set plan_key = $2 where id = $1::uuid', [
    tenantId,
    PLAN,
  ]);
  return tenantId;
}

/** Queues both jobs for `tenantId`, in the deployment that serves it. */
async function queueJobs(region: Region, tenantId: string): Promise<void> {
  deploy(region);
  await commitChange(getTenantDb(tenantId), {
    actor: { userId: null, staffId: null, requestId: 'database-loops' },
    action: 'databaseloops.queue',
    object: { kind: 'test', id: tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => jobs.map((job) => jobEvent(job, {})),
  });
}

/** One call of the scheduled route in `region`'s deployment. */
function cron(region: Region, vars?: Vars) {
  deploy(region, vars);
  return runCron();
}
/** The databases whose feed the last run expired. */
const expired = () =>
  recorded.asked.filter((s) => s.text === 'select feed.expire()').map((s) => s.database);
/** The databases whose sealed credential the last run asked for. */
const credentials = () =>
  recorded.asked.filter((s) => s.text.includes('database_endpoint')).map((s) => s.params[0]);
const lineOf = (event: string) => lines.filter((l) => l.startsWith(event));

/** The cursors by name; a job's own (`usage.sweep:<tenant>`) by its prefix are left out. */
async function cursors(): Promise<Record<string, string>> {
  const rows = await db.sql<{ name: string; cursor: string }>(
    'platform',
    `select name, cursor from platform.job_cursors where name !~ ':' order by name`,
  );
  return Object.fromEntries(rows.map((r) => [r.name, r.cursor]));
}

/** The next run is not held back by the ten minutes of an earlier one. */
const forgetCursors = () => db.sql('platform', 'delete from platform.job_cursors');

describe('a region without a database yet', () => {
  it('the na run answers without one, drains nothing and expires nothing', async () => {
    const state = (value: string) =>
      db.sql('platform', `update platform.databases set state = $1 where id = 'na1'`, [value]);
    await state('retired');
    try {
      const vars = db.stub('na');
      for (const name of Object.keys(vars))
        if (name.startsWith('DISPATCH_')) vars[name] = undefined;
      const run = await cron('na', vars);
      expect(run).toEqual({
        done: true,
        tenants: 0,
        failures: 0,
        drain: { ran: false, jobs: 0, failed: 0 },
        visits: [],
      });
      expect([touched(db, 'eu'), touched(db, 'na')]).toEqual([NOTHING, NOTHING]);
      expect(lineOf('regions.')).toEqual([]);
    } finally {
      await state('active');
      await forgetCursors();
    }
  });
});

describe('the scheduled call of each region', () => {
  beforeAll(async () => {
    tenants.eu = [await tenant('eu'), await tenant('eu')].sort();
    tenants.na = [await tenant('na'), await tenant('na')].sort();
  }, SCRATCH_TIMEOUT_MS);

  beforeEach(async () => {
    await forgetCursors();
  });

  it('the eu run touches nothing of na1, the na run nothing of main; each does its own work', async () => {
    const [euTenant, naTenant] = [String(tenants.eu[0]), String(tenants.na[0])];
    await queueJobs('eu', euTenant);
    await queueJobs('na', naTenant);

    const eu = await cron('eu');
    expect(eu).toMatchObject({ done: true, failures: 0, visits: tenants.eu });
    expect(eu.drain).toMatchObject({ ran: true, failed: 0 });
    expect(ran).toEqual([euTenant, `webhooks ${euTenant}`]);
    expect(touched(db, 'na')).toEqual(NOTHING);
    expect(touched(db, 'eu')).toMatchObject({ queues: PASSES });
    // The recorder knows a tenant pool of `eu`: without this, `NOTHING` of `eu` would prove nothing.
    expect(touched(db, 'eu').asked).toBeGreaterThan(0);
    expect(expired()).toEqual([db.euDatabase]);
    expect(credentials()).toEqual([]);
    const own = await cursors();
    expect(Object.keys(own).filter((name) => name.endsWith('.na'))).toEqual([]);
    expect(own).toMatchObject({ 'cron.sweep': '', 'feed.expire': expect.any(String) });

    ran.length = 0;
    const na = await cron('na');
    expect(na).toMatchObject({ done: true, failures: 0, visits: tenants.na });
    expect(na.drain).toMatchObject({ ran: true, failed: 0 });
    expect(ran, 'its own drain runs the job: it has no worker').toEqual([
      naTenant,
      `webhooks ${naTenant}`,
    ]);
    expect(touched(db, 'eu')).toEqual(NOTHING);
    expect(touched(db, 'na')).toMatchObject({ queues: PASSES });
    expect(touched(db, 'na').asked).toBeGreaterThan(0);
    expect(expired()).toEqual([db.naDatabase]);
    const both = await cursors();
    expect(both).toMatchObject({ 'cron.sweep.na': '', 'feed.expire.na': expect.any(String) });
    expect(both, 'the cursors of the eu run stay').toMatchObject(own);

    // Again with the pool to `na1` this process holds by now: nothing is asked of it either.
    await forgetCursors();
    expect((await cron('eu')).visits).toEqual(tenants.eu);
    expect(touched(db, 'na')).toEqual(NOTHING);
    expect(lineOf('regions.')).toEqual([]);
  });

  it('the readiness facts read the queues of its region only', async () => {
    for (const [region, database] of [
      ['eu', () => db.euDatabase],
      ['na', () => db.naDatabase],
    ] as const) {
      deploy(region);
      resetRecorded();
      const facts = await gatherReadinessFacts();
      expect(facts).toMatchObject({ database: 'ok', queueLagSeconds: expect.any(Number) });
      // Read as `erp_client`, never through the dispatcher (TS6BS14c).
      expect(recorded.queues).toEqual([]);
      const read = recorded.asked.filter((s) => s.tenant && s.text === 'begin');
      expect(read.map((s) => [s.database, s.login])).toEqual([[database(), 'erp_client']]);
      expect(touched(db, region === 'eu' ? 'na' : 'eu')).toEqual(NOTHING);
    }
  });

  it('a list that cannot be read is logged: the eu run works on main, the na run opens nothing', async () => {
    const now = 'databases_list';
    const later = 'databases_list_later';
    const rename = (from: string, to: string) =>
      db.sql('platform', `alter function platform_api.${from}() rename to ${to}`);
    // Processes that never read a list: a drain goes on with the last one it read (TS6CS08).
    resetDrainLists();
    await rename(now, later);
    try {
      const eu = await cron('eu', db.stub('eu'));
      expect(eu.done).toBe(true);
      expect(eu.drain.ran).toBe(true);
      expect(expired()).toEqual([db.euDatabase]);
      expect(touched(db, 'na')).toEqual(NOTHING);
      expect(lineOf('regions.list_failed')).toEqual([
        expect.stringMatching(/^regions\.list_failed \{"role":"client","code":"42883",/),
      ]);

      // Nothing tells a North American process whose the database is that its environment names for
      // the dispatcher: no queue is drained and no feed is expired until the list is back.
      lines.length = 0;
      resetDrainLists();
      const na = await cron('na', db.stub('na'));
      expect(na.drain.ran).toBe(false);
      expect(recorded.queues).toEqual([]);
      expect(expired()).toEqual([]);
      expect(touched(db, 'eu')).toEqual(NOTHING);
      // One line of the sweeps, and the drain's own (TS6C); its pass for `webhooks` is left out.
      expect(lineOf('regions.list_failed')).toHaveLength(1);
      expect(lineOf('drain.error')).toEqual([
        expect.stringContaining('"step":"databases","code":"42883"'),
      ]);
    } finally {
      await rename(later, now);
    }
    // The drain asks at each call: the next one works.
    expect((await cron('na', db.stub('na'))).drain.ran).toBe(true);
    expect(recorded.queues).toEqual(Array(PASSES).fill('na1'));
    // From here on it knows its own: a list that fails later stops neither, and adds no other.
    resetRegistryCaches();
    await rename(now, later);
    try {
      expect((await cron('na', db.stub('na'))).drain.ran).toBe(true);
      expect(recorded.queues).toEqual(Array(PASSES).fill('na1'));
      expect(touched(db, 'eu')).toEqual(NOTHING);
    } finally {
      await rename(later, now);
    }
  });

  it('a credential of na1 that does not open leaves the eu run whole, and is a line of the na run', async () => {
    const [kept] = await db.sql<{ sealed: string }>(
      'platform',
      `select sealed from platform.database_credentials where database_id = 'na1' and role = 'client'`,
    );
    const store = (sealed: string) =>
      db.sql(
        'platform',
        `update platform.database_credentials set sealed = $1
          where database_id = 'na1' and role = 'client'`,
        [sealed],
      );
    // The admin's sealed value: it opens under no other role.
    await db.sql(
      'platform',
      `update platform.database_credentials c set sealed = a.sealed
         from platform.database_credentials a
        where c.database_id = 'na1' and c.role = 'client'
          and a.database_id = 'na1' and a.role = 'admin'`,
    );
    try {
      const eu = await cron('eu');
      expect(eu).toMatchObject({ done: true, failures: 0, visits: tenants.eu });
      expect(eu.drain.ran).toBe(true);
      expect(expired()).toEqual([db.euDatabase]);
      expect(credentials()).toEqual([]);
      expect(touched(db, 'na')).toEqual(NOTHING);
      expect(lineOf('regions.')).toEqual([]);

      const na = await cron('na');
      expect(na.done).toBe(true);
      expect(expired()).toEqual([]);
      expect(touched(db, 'eu')).toEqual(NOTHING);
      expect(lineOf('regions.')).toEqual([
        'regions.credential_unopened {"id":"na1","role":"client"}',
      ]);
      expect(lines.join('\n')).not.toContain(String(kept?.sealed));
    } finally {
      await store(String(kept?.sealed));
    }
  });
});

describe('a region with two databases', () => {
  it('a credential of ca1 that does not open costs ca1 alone: the feed of na1 is expired', async () => {
    // The last case: from here on `na` serves two databases, and one of them stays broken.
    await tenant('ca');
    await forgetCursors();
    await db.sql(
      'platform',
      `update platform.database_credentials c set sealed = a.sealed
         from platform.database_credentials a
        where c.database_id = 'ca1' and c.role = 'client'
          and a.database_id = 'ca1' and a.role = 'admin'`,
    );
    const na = await cron('na');
    expect(na.done).toBe(true);
    expect(expired()).toEqual([db.naDatabase]);
    expect(touched(db, 'eu')).toEqual(NOTHING);
    expect(lineOf('regions.')).toEqual([
      'regions.credential_unopened {"id":"ca1","role":"client"}',
    ]);
  });
});
