// T11DS06: the whole fleet path the way the product runs it (Q11.41 to Q11.47, design 2.20 to
// 2.22, autobuild/steps/T11D-contract.md). The admin cron route (opened by CRON_SECRET) drains and
// runs the fleet tick; with a staff worker, `startFleetTicks` runs the same tick on real timers.
// Failures planted on a scratch queue make tenant A `bad` (10 open: `tenant_bad`) and reach
// `jobs_failing` (20 open over the file's tenants); a table without forced row security in the
// scratch schema `tenant_selftest` opens `isolation_defect` at the next hourly check; without a
// heartbeat for more than 5 minutes `worker_down` opens. Each critical or warning alert is mailed
// once to each address of `ALERT_EMAILS` (the fake inbox), an info alert never; when the plants are
// removed the next ticks resolve every alert, and `alerts.list` of the staff API shows them so.
//
// A slow test (`*.slow.test.ts`): it runs only with ERP_SLOW_TESTS=1 (vitest.config.ts). Everything
// is the file's own (contract section 8): a cursor prefix per run, three tenants (`tenantIds`), a
// scratch queue (`queueOf`), worker ids (`workerIds`), two addresses through `AlertDeps.env`, an
// info rule of its own code, and a clock in a year no other file uses, moved forward between calls
// (15 minutes for health, an hour for the isolation check). The scratch schema exists only while
// the advisory lock of packages/db/test/isolation-probe.test.ts is held, so that file never sees it.
import { type IsolationReport, probeIsolation } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue } from '@erp/db/queue';
import {
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import { readFakeInboxSince } from '@erp/server/adapters';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAdminApp } from '../../src/app.ts';
import {
  ISOLATION_DEFECT_RULE,
  JOBS_FAILING_RULE,
  rulesPart,
  TENANT_BAD_RULE,
  WORKER_DOWN_RULE,
} from '../../src/fleet/alert-rules.ts';
import { alertLink, defineAlertRule, resolveAlert } from '../../src/fleet/alerts.ts';
import { healthPart } from '../../src/fleet/health.ts';
import { isolationPart } from '../../src/fleet/isolation.ts';
import {
  type FleetPart,
  type FleetTickOptions,
  type FleetTickSummary,
  runFleetTick,
  startFleetTicks,
} from '../../src/fleet/tick.ts';
import { ADMIN_TEST_HOST, adminTestApp } from '../../src/testing.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const PREFIX = `t11d_stack${SUFFIX}`;
// A year of this file only (alert-rules.test.ts uses 2200 to 2899): its alerts, checks and
// heartbeats are the newest of their kind and its alert rows are found by their time.
const YEAR = 2900 + (Number.parseInt(SUFFIX.slice(0, 6), 16) % 90);
const YEAR_START = `${YEAR}-01-01T00:00:00.000Z`;
const YEAR_END = `${YEAR + 1}-01-01T00:00:00.000Z`;
const MINUTE = 60_000;
const SECRET = `t11d-stack-secret-${SUFFIX}`;
const MAILS = [`t11d-stack-${SUFFIX}-a@example.test`, `t11d-stack-${SUFFIX}-b@example.test`];
const ALERT = { env: { ALERT_EMAILS: MAILS.join(', ') } };
const SCHEMA = 'tenant_selftest';
/** The advisory lock of packages/db/test/isolation-probe.test.ts (on the main tenant database). */
const FILE_LOCK = `hashtextextended('packages/db/test/isolation-probe.test.ts', 0)`;
const STAFF_ID = newId();

const databases = tenantDatabases();
// The database isolation-probe.test.ts plants in: the last one of the run.
const planted = ((): ReturnType<typeof tenantDatabases>[number] => {
  const found = databases.at(-1) ?? databases[0];
  if (!found) throw new Error('no tenant database is configured');
  return found;
})();
const DB = planted.id;

const tenants: string[] = [];
let A: string;
let B: string;
let C: string;
let scratch: ScratchQueue;
const queueOf = async (): Promise<Queue> => scratch.queue;
const failures: string[] = [];

// The file's info rule: open while tenant A has open failures. It is never mailed.
const NOTE_CODE = `t11d_${SUFFIX}_note`;
const NOTE_RULE = defineAlertRule({
  code: NOTE_CODE,
  severity: 'info',
  subjectKind: 'tenant',
  everySeconds: 300,
  params: { tenantId: 'uuid' },
  async evaluate(ctx) {
    if (!ctx.tenantIds?.includes(A)) return [];
    const open = (await scratch.queue.failures.openCounts([A])).total;
    return open > 0 ? [{ key: `${NOTE_CODE}:${A}`, subjectId: A, params: { tenantId: A } }] : [];
  },
});

const keysOf = () => ({
  tenantBad: `tenant_bad:${A}`,
  jobsFailing: 'jobs_failing',
  isolation: `isolation_defect:${DB}`,
  workerDown: `worker_down:${DB}:staff`,
  note: `${NOTE_CODE}:${A}`,
});
const allKeys = () => Object.values(keysOf());

/** The real probe, keeping only the defects of the planted schema (not leftover `role_*` ones). */
const probe: typeof probeIsolation = async (opts) => {
  const report = await probeIsolation(opts);
  const kept: IsolationReport['databases'] = report.databases.map((d) => ({
    ...d,
    defects: d.defects.filter((x) => x.relation?.startsWith(`${SCHEMA}.`) === true),
  }));
  return { ...report, ok: kept.every((d) => d.defects.length === 0), databases: kept };
};

// ---- the plants ----

const addFailures = async (tenantId: string, n: number): Promise<void> => {
  for (let i = 0; i < n; i++) {
    const id = newId();
    failures.push(id);
    await scratch.queue.failures.add({
      id,
      queue: 'bulk',
      job: `t11d.stack${SUFFIX}`,
      tenantId,
      attempts: 3,
      code: 'internal',
      message: 'it failed',
    });
  }
};

const discardFailures = async (): Promise<void> => {
  for (const id of failures.splice(0)) {
    await scratch.queue.failures.resolve(id, 'discarded', STAFF_ID);
  }
};

/** The connection holding FILE_LOCK while the scratch schema exists. */
let lock: { release(): Promise<void> } | null = null;

async function takeFileLock(): Promise<{ release(): Promise<void> }> {
  let release!: () => void;
  const released = new Promise<void>((r) => {
    release = r;
  });
  let taken!: () => void;
  const got = new Promise<void>((r) => {
    taken = r;
  });
  const holding = withConn('migrator', 'tenant', async (c) => {
    await c.query(`select pg_advisory_lock(${FILE_LOCK})`);
    taken();
    await released;
    await c.query(`select pg_advisory_unlock(${FILE_LOCK})`);
  });
  await Promise.race([got, holding]);
  return {
    async release() {
      release();
      await holding;
    },
  };
}

const dropSchema = () =>
  withConn('migrator', planted.target, (c) => c.query(`drop schema if exists ${SCHEMA} cascade`));

/** Plants a table with the right policy and row security enabled but not forced. */
async function plantDefect(): Promise<void> {
  lock = await takeFileLock();
  await dropSchema();
  const policy = `tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid`;
  await withConn('migrator', planted.target, async (c) => {
    for (const statement of [
      `create schema ${SCHEMA}`,
      `create table ${SCHEMA}.not_forced (tenant_id uuid not null, id uuid not null,
         primary key (tenant_id, id))`,
      `create policy tenant_isolation on ${SCHEMA}.not_forced for all to public
         using (${policy}) with check (${policy})`,
      `alter table ${SCHEMA}.not_forced enable row level security`,
    ]) {
      await c.query(statement);
    }
  });
}

async function removeDefect(): Promise<void> {
  if (!lock) return;
  try {
    await dropSchema();
  } finally {
    await lock.release();
    lock = null;
  }
}

// ---- the path ----

interface Run {
  prefix: string;
  now: Date;
  workerIds: string[];
  parts: FleetPart[];
  ticks: number;
  summaries: FleetTickSummary[];
}

function newRun(label: string, start: Date): Run {
  const workerIds = [newId()];
  return {
    prefix: `${PREFIX}_${label}`,
    now: start,
    workerIds,
    parts: [
      isolationPart({ probe, databaseIds: [DB], alert: ALERT }),
      rulesPart(
        [TENANT_BAD_RULE, WORKER_DOWN_RULE, JOBS_FAILING_RULE, ISOLATION_DEFECT_RULE, NOTE_RULE],
        {
          queueOf,
          databaseIds: [DB],
          workerIds,
          includePlatform: true,
          alert: ALERT,
        },
      ),
      healthPart({ queueOf }),
    ],
    ticks: 0,
    summaries: [],
  };
}

/** The fleet tick of a run, as `startFleetTicks` and the cron route call it. */
const tickOf =
  (run: Run) =>
  async (options: FleetTickOptions): Promise<FleetTickSummary> => {
    const summary = await runFleetTick({
      ...options,
      now: run.now,
      cursorPrefix: run.prefix,
      tenantIds: tenants,
      parts: run.parts,
    });
    run.summaries.push(summary);
    run.ticks++;
    return summary;
  };

/** One call of the admin cron route with the secret; resolves its answer. */
async function cron(run: Run): Promise<{ drain: { ran: boolean }; fleet: FleetTickSummary }> {
  const tick = tickOf(run);
  const app = createAdminApp({
    getStaffSession: async () => null,
    fleetTick: (budgetMs) => tick({ budgetMs }),
    // T11FS05: the real lifecycle tick would claim deletions of other test files.
    lifecycleTick: false,
    rolloutTick: false,
    cronDrainSeams: {
      now: run.now,
      workerIds: run.workerIds,
      schema: scratch.schema,
      databaseIds: [DB],
      tenantIds: tenants,
      superviseIntervalSeconds: 1,
    },
  });
  const res = await app.fetch(
    new Request(`https://${ADMIN_TEST_HOST}/api/internal/cron`, {
      method: 'POST',
      headers: { authorization: `Bearer ${SECRET}` },
    }),
  );
  expect(res.status).toBe(200);
  return (await res.json()) as { drain: { ran: boolean }; fleet: FleetTickSummary };
}

const beat = (run: Run) =>
  scratch.queue.beat(
    { id: run.workerIds[0] ?? '', kind: 'staff', queues: ['staff'], build: null },
    { at: run.now },
  );

/** Moves the run's clock; with ticks running, waits for a whole tick that started after it. */
async function advance(run: Run, minutes: number, ticking: boolean): Promise<void> {
  run.now = new Date(run.now.getTime() + minutes * MINUTE);
  if (ticking) await settle(run);
}

async function settle(run: Run): Promise<void> {
  const target = run.ticks + 2;
  const until = Date.now() + 30_000;
  while (run.ticks < target) {
    if (Date.now() > until) throw new Error('the fleet ticks did not run');
    await new Promise((r) => setTimeout(r, 20));
  }
}

type AlertRow = {
  id: string;
  key: string;
  severity: string;
  resolved_at: Date | null;
};

/** The file's alert rows of `run` (first seen at or after `from`), by key. */
async function alertsSince(from: Date): Promise<Map<string, AlertRow[]>> {
  const rows = await withConn('admin', 'platform', (c) =>
    c.query<AlertRow>(
      `select id::text as id, key, severity, resolved_at from platform.alerts
        where key = any($1::text[]) and first_seen_at >= $2::timestamptz
          and first_seen_at < $3::timestamptz
        order by first_seen_at, id`,
      [allKeys(), from.toISOString(), YEAR_END],
    ),
  );
  const out = new Map<string, AlertRow[]>();
  for (const row of rows) out.set(row.key, [...(out.get(row.key) ?? []), row]);
  return out;
}

/** The open keys of the run. */
async function openKeys(from: Date): Promise<string[]> {
  const out: string[] = [];
  for (const [key, rows] of await alertsSince(from)) {
    if (rows.some((r) => r.resolved_at === null)) out.push(key);
  }
  return out.sort();
}

const staff = adminTestApp({
  session: { staffId: STAFF_ID, roleKey: 'support', secondFactor: true },
  audit: async () => {},
});

/** The alerts of `ids` as `alerts.list` of the staff API answers them (all states, paged). */
async function listed(ids: string[]): Promise<Map<string, { resolvedAt: string | null }>> {
  const found = new Map<string, { resolvedAt: string | null }>();
  let cursor: string | null = null;
  for (let page = 0; page < 200 && found.size < ids.length; page++) {
    const res = await staff.call('alerts.list', {
      state: 'all',
      limit: 100,
      ...(cursor ? { cursor } : {}),
    });
    expect(res.status).toBe(200);
    const data = res.data as {
      items: { id: string; resolvedAt: string | null }[];
      nextCursor: string | null;
    };
    for (const item of data.items) {
      if (ids.includes(item.id)) found.set(item.id, { resolvedAt: item.resolvedAt });
    }
    cursor = data.nextCursor;
    if (!cursor) break;
  }
  return found;
}

/** Each critical or warning alert of the run mailed once per address with its link; info never. */
async function expectMail(since: number, from: Date, expected: string[]): Promise<void> {
  const rows = await alertsSince(from);
  const mailed = [...rows.values()].flat().filter((r) => r.severity !== 'info');
  expect(mailed.map((r) => r.key).sort()).toEqual([...expected].sort());
  const info = rows.get(keysOf().note) ?? [];
  expect(info.length).toBeGreaterThan(0);
  for (const address of MAILS) {
    const inbox = await readFakeInboxSince(address, since);
    expect(inbox).toHaveLength(mailed.length);
    for (const alert of mailed) {
      const link = alertLink(alert.id);
      expect(
        inbox.filter((m) => m.text.includes(link)),
        alert.key,
      ).toHaveLength(1);
    }
    for (const alert of info) {
      expect(
        inbox.some((m) => m.text.includes(alertLink(alert.id)) || m.html.includes(alert.id)),
      ).toBe(false);
    }
    expect(inbox.every((m) => m.tenantId === null)).toBe(true);
  }
}

/** Every alert of the run resolved, in the table and through `alerts.list`. */
async function expectAllResolved(from: Date): Promise<void> {
  const rows = [...(await alertsSince(from)).values()].flat();
  expect(rows.filter((r) => r.resolved_at === null).map((r) => r.key)).toEqual([]);
  const seen = await listed(rows.map((r) => r.id));
  expect(seen.size).toBe(rows.length);
  for (const row of rows) expect(seen.get(row.id)?.resolvedAt, row.key).not.toBeNull();
}

beforeAll(async () => {
  vi.stubEnv('CRON_SECRET', SECRET);
  for (let i = 0; i < 3; i++) tenants.push((await createTestTenant()).tenantId);
  [A, B, C] = tenants as [string, string, string];
  scratch = await scratchQueue({ retryDelay: 0 });
  // Leftovers of other runs never decide this file: the keys it asserts start resolved.
  for (const key of allKeys()) await resolveAlert(key, { now: new Date() });
}, 60_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await removeDefect();
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `delete from platform.alerts where key = any($1::text[])
          and first_seen_at >= $2::timestamptz and first_seen_at < $3::timestamptz`,
      [allKeys(), YEAR_START, YEAR_END],
    );
    await c.query(
      `delete from platform.isolation_checks c
        where c.checked_at >= $1::timestamptz and c.checked_at < $2::timestamptz
          and exists (select from jsonb_array_elements(c.databases) d where d.value->>'id' = $3)`,
      [YEAR_START, YEAR_END, DB],
    );
    await c.query('delete from platform.tenant_health where tenant_id = any($1::uuid[])', [
      tenants,
    ]);
    await c.query('delete from platform.job_cursors where name like $1', [`${PREFIX}\\_%`]);
  });
  await scratch?.drop();
  for (const id of tenants) await purgeTenant(id);
  // Nothing of the file is left: no alert, check or cursor of its year and prefix, no queue.
  const left = await withConn('admin', 'platform', (c) =>
    c.query<{ alerts: number; checks: number; cursors: number; health: number }>(
      `select (select count(*)::int from platform.alerts
                where first_seen_at >= $1::timestamptz and first_seen_at < $2::timestamptz) as alerts,
              (select count(*)::int from platform.isolation_checks
                where checked_at >= $1::timestamptz and checked_at < $2::timestamptz) as checks,
              (select count(*)::int from platform.job_cursors where name like $3) as cursors,
              (select count(*)::int from platform.tenant_health
                where tenant_id = any($4::uuid[])) as health`,
      [YEAR_START, YEAR_END, `${PREFIX}%`, tenants],
    ),
  );
  expect(left).toEqual([{ alerts: 0, checks: 0, cursors: 0, health: 0 }]);
  const queues = await withConn('dispatch', 'tenant', (c) =>
    c.query('select 1 from pg_namespace where nspname = $1', [scratch.schema]),
  );
  expect(queues).toEqual([]);
}, 60_000);

describe('the fleet path end to end', () => {
  it('without a worker: the cron route drains and ticks; alerts open, mail and resolve', async () => {
    const start = new Date(`${YEAR}-03-01T00:00:00.000Z`);
    const run = newRun('cron', start);
    const since = Date.now();
    const k = keysOf();

    await addFailures(A, 10);
    await plantDefect();
    // The first call: the hour's isolation check finds the planted table, health makes A bad.
    let answer = await cron(run);
    expect(answer.drain.ran).toBe(true);
    expect(answer.fleet.errors).toEqual([]);
    expect(answer.fleet.parts.isolation).toMatchObject({ ran: true, detail: { defects: 1 } });
    expect(await openKeys(start)).toEqual([k.isolation, k.note].sort());

    // 15 minutes on: the rule reads A's bad snapshot.
    await advance(run, 15, false);
    answer = await cron(run);
    expect(answer.fleet.errors).toEqual([]);
    expect(await openKeys(start)).toEqual([k.isolation, k.note, k.tenantBad].sort());

    // 20 open over the file's tenants (B and C stay below `bad`).
    await addFailures(B, 9);
    await addFailures(C, 1);
    await advance(run, 5, false);
    answer = await cron(run);
    expect(answer.fleet.errors).toEqual([]);
    expect(await openKeys(start)).toEqual([k.isolation, k.jobsFailing, k.note, k.tenantBad].sort());
    // No heartbeat at all: worker_down stays quiet.
    expect(await openKeys(start)).not.toContain(k.workerDown);

    await expectMail(since, start, [k.isolation, k.tenantBad, k.jobsFailing]);

    // The plants removed: the next hour's check and the next ticks resolve every alert.
    await discardFailures();
    await removeDefect();
    await advance(run, 55, false);
    expect((await cron(run)).fleet.errors).toEqual([]);
    await advance(run, 15, false);
    expect((await cron(run)).fleet.errors).toEqual([]);
    await expectAllResolved(start);
    expect(await readFakeInboxSince(MAILS[0] ?? '', since)).toHaveLength(3);
  }, 60_000);

  it('with a worker: its ticks raise and resolve them, worker_down too', async () => {
    const start = new Date(`${YEAR}-03-02T00:00:00.000Z`);
    const run = newRun('worker', start);
    const since = Date.now();
    const k = keysOf();

    await beat(run);
    await addFailures(A, 10);
    await plantDefect();
    const ticks = startFleetTicks({ everyMs: 50, tick: tickOf(run) });
    try {
      await settle(run);
      expect(await openKeys(start)).toEqual([k.isolation, k.note].sort());
      // A staff heartbeat seen now keeps the cron route's drain away; its tick still runs.
      const answer = await cron(run);
      expect(answer.drain.ran).toBe(false);
      expect(answer.fleet.errors).toEqual([]);

      await beat({ ...run, now: new Date(run.now.getTime() + 15 * MINUTE) });
      await advance(run, 15, true);
      expect(await openKeys(start)).toEqual([k.isolation, k.note, k.tenantBad].sort());

      await addFailures(B, 9);
      await addFailures(C, 1);
      await beat({ ...run, now: new Date(run.now.getTime() + 5 * MINUTE) });
      await advance(run, 5, true);
      expect(await openKeys(start)).toEqual(
        [k.isolation, k.jobsFailing, k.note, k.tenantBad].sort(),
      );

      // The heartbeat stops for 6 minutes: worker_down opens for this database and kind.
      await advance(run, 6, true);
      expect(await openKeys(start)).toContain(k.workerDown);
      // It beats again: resolved at the next minute.
      await beat({ ...run, now: new Date(run.now.getTime() + MINUTE) });
      await advance(run, 1, true);
      expect(await openKeys(start)).not.toContain(k.workerDown);
      expect((await alertsSince(start)).get(k.workerDown)).toHaveLength(1);

      await expectMail(since, start, [k.isolation, k.tenantBad, k.jobsFailing, k.workerDown]);

      await discardFailures();
      await removeDefect();
      await beat({ ...run, now: new Date(run.now.getTime() + 48 * MINUTE) });
      await advance(run, 48, true);
      await beat({ ...run, now: new Date(run.now.getTime() + 15 * MINUTE) });
      await advance(run, 15, true);
    } finally {
      await ticks.stop();
    }
    expect(run.summaries.flatMap((s) => s.errors)).toEqual([]);
    await expectAllResolved(start);
  }, 90_000);

  it('leaves no scratch schema behind', async () => {
    const rows = await withConn('migrator', planted.target, (c) =>
      c.query('select 1 from pg_namespace where nspname = $1', [SCHEMA]),
    );
    expect(rows).toEqual([]);
  });
});
