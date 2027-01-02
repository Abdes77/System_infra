// T11AS08: the hourly look at the dated parts from the admin cron route (docs/design/part-11.md
// 4.1). After the drain and within the route's time, once per hour per id of `platform.databases`
// (job cursor `lifecycle.parts:<id>`), it reads `datedPartsStatus` as `erp_admin`, logs one line
// `lifecycle.parts` and reports each warning once; an error of one database is reported once and
// its hour is kept anyway; an id that is not in service is skipped with a log line; when the
// registry cannot be read, an id only it knows is skipped with that reason and stays due. The
// database list, the configured ids, the status call and the clock are injected
// (`cronPartsSeams`); the job cursors are the shared test platform database's, under ids unique
// to this run.
import {
  type DatedPartStatus,
  datedPartsDatabaseIds,
  datedPartsReport,
  datedPartsStatus,
} from '@erp/db';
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
import { DRAIN_BUDGET_MS } from '@erp/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type AdminDeps, createAdminApp } from '../../src/app.ts';
import { hourOf, partsCursor } from '../../src/lifecycle/parts-tick.ts';
import { ADMIN_TEST_HOST } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts), because the
// cron route registers the staff jobs, and with them a replay hook of the restore that stays.
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  resetJobs();
  // the cron route hands the runner a reporter (registerStaffJobs), which resetJobs leaves
  configureJobs({});
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const SECRET = 'admin-cron-parts-secret';
const PATH = '/api/internal/cron';
const OUTBOX = 'tenant.outbox_v2';
const AUDIT = 'tenant.audit_log_v2';
const HOUR = 3_600_000;
const run = newId().replaceAll('-', '').slice(-10);
/** A database id of this run: its cursor is new. */
const dbId = (name: string) => `t08${run}${name}`;

const cronRequest = () =>
  new Request(`https://${ADMIN_TEST_HOST}${PATH}`, {
    method: 'POST',
    headers: { 'x-cron-secret': SECRET },
  });

const utcDay = (t: number, k = 0) => {
  const d = new Date(t);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + k));
};
const utcMonth = (t: number, k = 0) => {
  const d = new Date(t);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k, 1));
};
const part = (parent: string, name: string, lo: Date, hi: Date): DatedPartStatus => ({
  parent,
  part: `tenant_time.${name}`,
  lowerId: newId(),
  upperId: newId(),
  lowerAt: lo,
  upperAt: hi,
  estRows: 0,
});
const defaultPart = (parent: string, estRows: number | null): DatedPartStatus => ({
  parent,
  part: `tenant_time.${parent.slice(7)}_default`,
  lowerId: null,
  upperId: null,
  lowerAt: null,
  upperAt: null,
  estRows,
});

/**
 * The rows of a freshly migrated database at `now`: days of the outbox from 14 days ago to
 * `outboxAhead` days ahead, months of the audit log from this month to `auditAhead` months ahead,
 * empty default parts (an estimate of null before the first analyze).
 */
function freshRows(
  now: number,
  opts: { outboxAhead?: number; auditAhead?: number; outboxFrom?: number } = {},
): DatedPartStatus[] {
  const rows: DatedPartStatus[] = [];
  for (let k = -(opts.outboxFrom ?? 14); k <= (opts.outboxAhead ?? 45); k++) {
    rows.push(part(OUTBOX, `outbox_v2_d${k}`, utcDay(now, k), utcDay(now, k + 1)));
  }
  for (let k = 0; k <= (opts.auditAhead ?? 24); k++) {
    rows.push(part(AUDIT, `audit_log_v2_m${k}`, utcMonth(now, k), utcMonth(now, k + 1)));
  }
  rows.push(defaultPart(OUTBOX, null), defaultPart(AUDIT, 0));
  return rows;
}

describe('the warnings of the dated parts (datedPartsReport)', () => {
  const now = Date.now();
  const at = new Date(now);

  it('a freshly migrated database gives none, with the ends and estimates of both tables', () => {
    const report = datedPartsReport(freshRows(now), at);
    expect(report.warnings).toEqual([]);
    expect(report.tables.map((t) => t.table)).toEqual([AUDIT, OUTBOX]);
    expect(report.tables.find((t) => t.table === OUTBOX)?.end).toBe(utcDay(now, 46).toISOString());
    expect(report.tables.find((t) => t.table === AUDIT)?.end).toBe(utcMonth(now, 25).toISOString());
    expect(report.tables.map((t) => t.defaultEstRows)).toEqual([0, null]);
  });

  it('horizon_short for each table, overflow, drops_late naming the oldest late part', () => {
    const outboxShort = datedPartsReport(freshRows(now, { outboxAhead: 10 }), at).warnings;
    expect(outboxShort).toEqual([
      { code: 'horizon_short', table: OUTBOX, end: utcDay(now, 11).toISOString() },
    ]);
    const auditShort = datedPartsReport(freshRows(now, { auditAhead: 1 }), at).warnings;
    expect(auditShort).toEqual([
      { code: 'horizon_short', table: AUDIT, end: utcMonth(now, 2).toISOString() },
    ]);
    const overflow = freshRows(now).map((r) =>
      r.parent === OUTBOX && r.lowerId === null ? { ...r, estRows: 12 } : r,
    );
    expect(datedPartsReport(overflow, at).warnings).toEqual([
      { code: 'overflow', table: OUTBOX, estRows: 12 },
    ]);
    const late = datedPartsReport(freshRows(now, { outboxFrom: 20 }), at).warnings;
    expect(late).toEqual([
      { code: 'drops_late', table: OUTBOX, part: 'tenant_time.outbox_v2_d-20' },
    ]);
    // A table without any part is short too.
    const none = datedPartsReport(
      freshRows(now).filter((r) => r.parent !== AUDIT),
      at,
    ).warnings;
    expect(none).toEqual([{ code: 'horizon_short', table: AUDIT, end: null }]);
  });

  it('one real read on the shared test database returns the parts of both tables', async () => {
    expect(await datedPartsDatabaseIds()).toContain('main');
    const rows = await datedPartsStatus('main');
    const parents = new Set(rows.map((r) => r.parent));
    expect(parents).toEqual(new Set([AUDIT, OUTBOX]));
    for (const parent of parents) {
      expect(rows.some((r) => r.parent === parent && r.upperAt !== null)).toBe(true);
    }
    const report = datedPartsReport(rows, new Date());
    expect(report.tables.every((t) => t.end !== null)).toBe(true);
  }, 30_000);
});

describe('the hourly look of the cron route', () => {
  let infos: string[] = [];
  let errors: string[] = [];

  beforeAll(() => {
    vi.stubEnv('CRON_SECRET', SECRET);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.job_cursors where name like $1', [
        `lifecycle.parts:t08${run}%`,
      ]),
    );
  });

  /** An app whose look is injected: `ids` with an admin connection unless in `unconfigured`. */
  const appOf = (
    ids: string[],
    status: (id: string) => Promise<DatedPartStatus[]>,
    clock: { t: number },
    extra: Partial<AdminDeps> & { unconfigured?: string[] } = {},
  ) => {
    infos = [];
    errors = [];
    vi.spyOn(console, 'info').mockImplementation((...args) => void infos.push(args.join(' ')));
    vi.spyOn(console, 'error').mockImplementation((...args) => void errors.push(args.join(' ')));
    const reported: string[] = [];
    const { unconfigured = [], ...deps } = extra;
    const app = createAdminApp({
      getStaffSession: () => null,
      reportError: (e) => void reported.push((e as Error).message),
      cronDrainSeams: { databaseIds: [] },
      // The merge of main: the fleet tick (T11D) and the rollout tick (T11E) run after this look;
      // none here.
      fleetTick: false,
      // T11FS05: the real lifecycle tick would claim deletions of other test files.
      lifecycleTick: false,
      staffTasks: false,
      rolloutTick: false,
      ...deps,
      cronPartsSeams: {
        databaseIds: async () => ids,
        configuredIds: () => ids.filter((id) => !unconfigured.includes(id)),
        status,
        now: () => new Date(clock.t),
      },
    });
    return { app, reported };
  };

  const cursorOf = async (id: string) =>
    (
      await withConn('admin', 'platform', (c) =>
        c.query<{ cursor: string }>('select cursor from platform.job_cursors where name = $1', [
          partsCursor(id),
        ]),
      )
    )[0]?.cursor ?? null;

  it('reads a database once in an hour, again in the next hour; logs one line; no warning reported for fresh parts', async () => {
    const id = dbId('a');
    const clock = { t: Date.now() };
    const status = vi.fn(async () => freshRows(clock.t));
    const { app, reported } = appOf([id], status, clock);
    const first = await app.fetch(cronRequest());
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({
      drain: { ran: false, jobs: 0, failed: 0 },
      fleet: null,
      rollouts: null,
      reach: expect.any(Object),
    });
    expect(status).toHaveBeenCalledTimes(1);
    expect(status).toHaveBeenCalledWith(id);
    expect(await cursorOf(id)).toBe(hourOf(new Date(clock.t)));
    const lines = infos.filter((l) => l.startsWith('lifecycle.parts ') && l.includes(id));
    expect(lines).toHaveLength(1);
    const line = JSON.parse(lines[0]?.slice('lifecycle.parts '.length) ?? '{}');
    expect(line).toEqual({
      database: id,
      ends: {
        [AUDIT]: utcMonth(clock.t, 25).toISOString(),
        [OUTBOX]: utcDay(clock.t, 46).toISOString(),
      },
      estimates: { [AUDIT]: 0, [OUTBOX]: null },
      warnings: [],
    });
    expect(reported).toEqual([]);

    // The same hour: not again.
    clock.t += 60_000;
    if (hourOf(new Date(clock.t)) !== hourOf(new Date(clock.t - 60_000))) clock.t -= 120_000;
    await app.fetch(cronRequest());
    expect(status).toHaveBeenCalledTimes(1);

    // The next hour: again.
    clock.t += HOUR;
    await app.fetch(cronRequest());
    expect(status).toHaveBeenCalledTimes(2);
    expect(await cursorOf(id)).toBe(hourOf(new Date(clock.t)));
  }, 30_000);

  it('each warning is reported once with the command to run, and names no tenant data', async () => {
    const clock = { t: Date.now() };
    const cases: [string, DatedPartStatus[], string][] = [
      ['h1', freshRows(clock.t, { outboxAhead: 5 }), `horizon_short on database ${dbId('h1')}`],
      ['h2', freshRows(clock.t, { auditAhead: 2 }), `horizon_short on database ${dbId('h2')}`],
      [
        'ov',
        freshRows(clock.t).map((r) => (r.lowerId === null ? { ...r, estRows: 3 } : r)),
        `overflow on database ${dbId('ov')}`,
      ],
      ['dl', freshRows(clock.t, { outboxFrom: 18 }), `drops_late on database ${dbId('dl')}`],
    ];
    const byId = new Map(cases.map(([name, rows]) => [dbId(name), rows]));
    const { app, reported } = appOf([...byId.keys()], async (id) => byId.get(id) ?? [], clock);
    const res = await app.fetch(cronRequest());
    expect(await res.json()).toEqual({
      drain: { ran: false, jobs: 0, failed: 0 },
      fleet: null,
      rollouts: null,
      reach: expect.any(Object),
    });
    // One report per warning: the overflow case has two default parts above 0.
    expect(reported).toHaveLength(5);
    for (const [, , text] of cases) {
      expect(reported.some((m) => m.includes(text))).toBe(true);
    }
    expect(reported.filter((m) => m.includes('overflow'))).toHaveLength(2);
    expect(reported.find((m) => m.includes('drops_late'))).toContain('outbox_v2_d-18');
    for (const m of reported) expect(m).toContain('pnpm db:parts');
    // A second call within the hour reads nothing and reports nothing more.
    await app.fetch(cronRequest());
    expect(reported).toHaveLength(5);
  }, 30_000);

  it('still looks at the databases of the environment when the registry cannot be read, and reports that once', async () => {
    // Review of the TS6A merge of main: the list of reachable databases is the registry's
    // (`datedPartsDatabaseIds`), which fails as a whole on a key ring that does not parse or a
    // credential that does not open. The look must not stop for the databases the environment
    // names: it falls back to them and reports the registry's failure.
    const [own, sealed] = [dbId('rg1'), dbId('rg2')];
    const clock = { t: Date.now() };
    const status = vi.fn(async (_id: string) => freshRows(clock.t));
    let registry: string[] | null = null;
    infos = [];
    errors = [];
    vi.spyOn(console, 'info').mockImplementation((...args) => void infos.push(args.join(' ')));
    vi.spyOn(console, 'error').mockImplementation((...args) => void errors.push(args.join(' ')));
    const reported: string[] = [];
    const app = createAdminApp({
      getStaffSession: () => null,
      reportError: (e) => void reported.push((e as Error).message),
      cronDrainSeams: { databaseIds: [] },
      fleetTick: false,
      // As above: the real one would claim an operation of another test file.
      lifecycleTick: false,
      staffTasks: false,
      rolloutTick: false,
      cronPartsSeams: {
        databaseIds: async () => [own, sealed],
        configuredIds: async () => {
          if (registry) return registry;
          throw new Error('DATABASE_SECRET_KEYS entry 2 is not <kid>:<base64 of 32 bytes>');
        },
        environmentIds: () => [own],
        status,
        now: () => new Date(clock.t),
      },
    });
    const res = await app.fetch(cronRequest());
    expect(res.status).toBe(200);
    // The environment's database is read; the one known only to the registry is skipped, with the
    // true reason, and its hour is not kept.
    expect(status).toHaveBeenCalledTimes(1);
    expect(status).toHaveBeenCalledWith(own);
    expect(await cursorOf(own)).toBe(hourOf(new Date(clock.t)));
    const skips = () =>
      infos
        .filter((l) => l.startsWith('lifecycle.parts ') && l.includes(sealed))
        .map((l) => JSON.parse(l.slice('lifecycle.parts '.length)));
    expect(skips()).toEqual([{ database: sealed, skipped: 'the registry could not be read' }]);
    expect(await cursorOf(sealed)).toBeNull();
    expect(errors.filter((l) => l.includes('could not read the registry'))).toHaveLength(1);
    expect(reported).toEqual(['admin cron: lifecycle.parts could not read the registry']);

    // The next call of the same hour, the registry readable again: only the database that was
    // skipped is looked at.
    registry = [own, sealed];
    await app.fetch(cronRequest());
    expect(status.mock.calls).toEqual([[own], [sealed]]);
    expect(await cursorOf(sealed)).toBe(hourOf(new Date(clock.t)));
    expect(skips()[1]).toMatchObject({ database: sealed, warnings: [] });
    expect(reported).toHaveLength(1);
  }, 30_000);

  it('stops when the route time is spent; the next call goes on', async () => {
    const [first, second] = [dbId('b1'), dbId('b2')];
    const clock = { t: Date.now() };
    const read: string[] = [];
    const status = async (id: string) => {
      read.push(id);
      // The first read takes the route's whole time.
      clock.t += DRAIN_BUDGET_MS + 1;
      return freshRows(clock.t);
    };
    const { app } = appOf([first, second], status, clock);
    // Hour boundaries: start at the beginning of an hour so the clock stays inside it.
    clock.t = Math.floor(clock.t / HOUR) * HOUR + 1;
    await app.fetch(cronRequest());
    expect(read).toEqual([first]);
    await app.fetch(cronRequest());
    expect(read).toEqual([first, second]);
  }, 30_000);

  it('an error of the status read is reported once, the hour is kept, others and the drain are unaffected', async () => {
    const [bad, good] = [dbId('e1'), dbId('e2')];
    const clock = { t: Date.now() };
    const read: string[] = [];
    const status = async (id: string) => {
      read.push(id);
      if (id === bad) throw new Error(`status of ${id} failed: tenant row secret`);
      return freshRows(clock.t);
    };
    const { app, reported } = appOf([bad, good], status, clock);
    const res = await app.fetch(cronRequest());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      drain: { ran: false, jobs: 0, failed: 0 },
      fleet: null,
      rollouts: null,
      reach: expect.any(Object),
    });
    expect(read).toEqual([bad, good]);
    expect(reported).toEqual(['admin cron: lifecycle.parts failed']);
    expect(errors.some((l) => l.includes(`lifecycle.parts failed on database ${bad}`))).toBe(true);
    expect(await cursorOf(bad)).toBe(hourOf(new Date(clock.t)));
    // Not every minute: the same hour leaves it alone.
    await app.fetch(cronRequest());
    expect(read).toEqual([bad, good]);
    expect(reported).toEqual(['admin cron: lifecycle.parts failed']);
  }, 30_000);

  it('an id that is not in service and that no address names is skipped with a log line, not an error', async () => {
    const [missing, present] = [dbId('n1'), dbId('n2')];
    const clock = { t: Date.now() };
    const status = vi.fn(async () => freshRows(clock.t));
    const { app, reported } = appOf([missing, present], status, clock, {
      unconfigured: [missing],
    });
    await app.fetch(cronRequest());
    expect(status.mock.calls).toEqual([[present]]);
    expect(reported).toEqual([]);
    expect(errors).toEqual([]);
    const line = infos.find((l) => l.startsWith('lifecycle.parts ') && l.includes(missing));
    expect(line).toContain('not in service, and no address names it');
  }, 30_000);

  it('the list of platform.databases fails: reported, the drain answer stands', async () => {
    infos = [];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reported: string[] = [];
    const app = createAdminApp({
      getStaffSession: () => null,
      reportError: (e) => void reported.push((e as Error).message),
      cronDrainSeams: { databaseIds: [] },
      // The merge of main: the fleet tick (T11D) and the rollout tick (T11E) run after this look;
      // none here.
      fleetTick: false,
      // T11FS05: the real lifecycle tick would claim deletions of other test files.
      lifecycleTick: false,
      staffTasks: false,
      rolloutTick: false,
      cronPartsSeams: {
        databaseIds: async () => {
          throw new Error('platform down');
        },
      },
    });
    const res = await app.fetch(cronRequest());
    expect(await res.json()).toEqual({
      drain: { ran: false, jobs: 0, failed: 0 },
      fleet: null,
      rollouts: null,
      reach: expect.any(Object),
    });
    expect(reported).toEqual(['admin cron: lifecycle.parts failed']);
  });

  describe('after the drain', () => {
    let scratch: ScratchQueue;
    let t: Awaited<ReturnType<typeof createTestTenant>>;
    let job: JobDef;
    const order: string[] = [];
    const FLEET = { parts: {}, stoppedEarly: false, elapsedMs: 0, errors: [] };

    beforeAll(async () => {
      scratch = await scratchQueue({ retryDelay: 0 });
      t = await createTestTenant();
      job = defineJob({
        name: `staff.partstest${run}`,
        queue: 'staff',
        feature: 'admin.core',
        async handler() {
          order.push('drain');
        },
      });
    }, 60_000);

    afterAll(async () => {
      if (t) {
        await withConn('dispatch', 'tenant', async (c) => {
          await c.query(`delete from jobs.workers where kind = 'drain' and queues = '{staff}'`);
        });
        await purgeTenant(t.tenantId);
      }
      await scratch?.drop();
    }, 30_000);

    it('the status is read only once the drain has run', async () => {
      const data: QueueJobData = { v: 1, job: job.name, tenantId: t.tenantId, ref: null, n: 0 };
      await scratch.queue.send('staff', data);
      const id = dbId('d');
      const clock = { t: Date.now() };
      const { app } = appOf(
        [id],
        async () => {
          order.push('status');
          return freshRows(clock.t);
        },
        clock,
        {
          fleetTick: async () => {
            order.push('fleet');
            return FLEET;
          },
          cronDrainSeams: {
            now: new Date(Date.now() + HOUR),
            workerIds: [],
            schema: scratch.schema,
            databaseIds: ['main'],
            tenantIds: [t.tenantId],
            superviseIntervalSeconds: 1,
          },
        },
      );
      const res = await app.fetch(cronRequest());
      expect(await res.json()).toEqual({
        drain: { ran: true, jobs: 1, failed: 0 },
        fleet: FLEET,
        rollouts: null,
        reach: expect.any(Object),
      });
      // The merge of main: the fleet tick (T11D) runs after the look at the parts.
      expect(order).toEqual(['drain', 'status', 'fleet']);
    }, 60_000);
  });
});
