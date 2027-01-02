// Two hosts with different reach share the ticks (T12HS04c). `first` has no address of the second
// database (`b`) and none in the registry either, `second` reaches both, and `first` is the first in every
// slot. Both have one set of cursors, as two processes of one platform have.
//
//   Together, within the hour, everything is done in both databases: probed, rules evaluated, archive runs
//   made, health walked, the automatic deletion made and announced once, sign-in rules counted.
//   `first` alone says nothing about `b`: its alerts, its health rows and its tenants stay as they are, no
//   alert opens for it, and the summary names it.
//   What needs no tenant database runs on any host, once in all, and an hour is not taken by a host that
//   lacks what the part needs.
//
// The databases, the reach and the platform's rows are the real ones (`packages/db/test/ops-role`).
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { readFakeInboxSince } from '@erp/server/adapters';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startNeonMock } from '../../../../tools/neon-mock/server.mjs';
import { makeWorld, WORLD_MS, type World } from '../../../db/test/ops-role/world.ts';
import { experimentsPart, type PlatformTickStep } from '../../src/experiments/tick.ts';
import { walkTenants } from '../../src/experiments/walk.ts';
import { ISOLATION_DEFECT_RULE, rulesPart } from '../../src/fleet/alert-rules.ts';
import { raiseAlert } from '../../src/fleet/alerts.ts';
import { readCursors, takeLease } from '../../src/fleet/cursors.ts';
import { HEALTH_EVERY_SECONDS, healthPart, refreshHealthPage } from '../../src/fleet/health.ts';
import { isolationPart } from '../../src/fleet/isolation.ts';
import { signinRuleUnmetRule } from '../../src/fleet/signin-rules.ts';
import { creditsPart, type FleetPart, runFleetTick, sweepPart } from '../../src/fleet/tick.ts';
import { DEFAULT_ROWS_RULE, PARTITIONS_SHORT_RULE } from '../../src/lifecycle/alert-rules.ts';
import { createArchiveRuns, createRetainedExpiry } from '../../src/lifecycle/archive.ts';
import { createAutoDeletions } from '../../src/lifecycle/auto.ts';
import { createExportBranchSweep, EXPORT_BRANCH_PREFIX } from '../../src/lifecycle/branch.ts';
import { createExportExpiry } from '../../src/lifecycle/export.ts';
import { createOperation, type LifecyclePartRun } from '../../src/lifecycle/operations.ts';
import { hourOf, partsCursor, partsTick } from '../../src/lifecycle/parts-tick.ts';
import { runLifecycleTick, runLifecycleWorkerTick } from '../../src/lifecycle/tick.ts';
import { STAFF_RIGHTS_HELD_LATE_RULE, STAFF_RIGHTS_HELD_RULE } from '../../src/ops/alert-rules.ts';
import { adminTestApp } from '../../src/testing.ts';
import {
  giveBillingUser,
  setAutoDelete,
  stubStores,
  useFakeInbox,
} from '../lifecycle/delete-support.ts';
import { type Looks, looksOf, MINUTE } from './looks.ts';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const NO_MAIL = { env: {} };
const root = resolve(__dirname, '../../../..');

let world: World;
let t: Looks;
let prefix = '';
const children: ChildProcess[] = [];
const sql = (text: string, params: unknown[] = []) => world.owner('main', text, params);

type Host = 'first' | 'second' | 'nothing';
/** The process as `host`, its looks and what it knew forgotten. */
async function be(host: Host, now = new Date()): Promise<void> {
  await t.pass(host === 'second' ? true : 'main alone', host, now.getTime());
  // Its one address of a tenant database leads to another one, so only the platform is left.
  if (host === 'nothing') world.lead('ADMIN', 'main', world.address('ADMIN', 'b'));
}
async function fleet(host: Host, now: Date, parts: FleetPart[]) {
  await be(host, now);
  return runFleetTick({ budgetMs: 60_000, now, cursorPrefix: prefix, parts });
}
async function lifecycle(host: Host, now: Date, hourly: Record<string, LifecyclePartRun>) {
  await be(host);
  return runLifecycleTick({
    budgetMs: 60_000,
    now,
    seams: { cursorPrefix: prefix, runners: {}, perTick: [], hourly, databaseNow: async () => now },
  });
}

const alertsAbout = (subject: string | null, open = true) =>
  sql(
    `select rule, key, params, last_seen_at, resolved_at from platform.alerts
      where subject_id is not distinct from $1 and (resolved_at is null) = $2 order by key`,
    [subject, open],
  );
const openRules = async (subject: string | null) =>
  (await alertsAbout(subject)).map((alert) => alert.rule);
const checks = async () =>
  (await sql('select databases from platform.isolation_checks order by checked_at, id')).map(
    (row) => (row.databases as { id: string }[]).map((d) => d.id),
  );
const healthOf = async (tenantId: string) =>
  (
    await sql(
      `select refreshed_at, state, config_version from platform.tenant_health where tenant_id = $1::uuid`,
      [tenantId],
    )
  )[0];
const deletionsOf = (tenantId: string) =>
  sql(
    `select state, notice_sent_at is not null as told from platform.tenant_operations
      where tenant_id = $1::uuid and kind = 'delete'`,
    [tenantId],
  );
const slots = async (work: string) =>
  [
    ...(await readCursors([`${prefix}.${work}`, `${prefix}.${work}:main`, `${prefix}.${work}:b`])),
  ].map(([name]) => name.slice(prefix.length + 1));
const lastCheck = async () => {
  const app = adminTestApp({
    session: { staffId: newId(), roleKey: 'owner', secondFactor: true },
  });
  const res = await app.call('fleet.overview');
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { lastIsolationCheck: { checkedAt: string; ok: boolean } | null })
    .lastIsolationCheck;
};

/** A tenant of `id` whose people cannot sign in with a password alone. */
async function strict(id: 'main' | 'b'): Promise<string> {
  const { tenantId } = await createTestTenant({ database: id });
  await world.owner(
    id,
    `insert into tenant.signin_policy (tenant_id, methods, second_factor, idle_minutes,
       remember_idle_days, absolute_hours) values ($1::uuid, '{passkey}', 'optional', 60, 1, 48)`,
    [tenantId],
    tenantId,
  );
  return tenantId;
}
/** A closed tenant of `id` whose deletion is due, and who hears of it. */
async function dueTenant(id: 'main' | 'b', now: Date): Promise<{ tenantId: string; mail: string }> {
  const { tenantId } = await createTestTenant({ database: id, status: 'closed' });
  await sql('update platform.tenants set closed_at = $2 where id = $1::uuid', [
    tenantId,
    new Date(now.getTime() - 100 * DAY),
  ]);
  await setAutoDelete(tenantId);
  return { tenantId, mail: await giveBillingUser(tenantId) };
}

const signin = () =>
  signinRuleUnmetRule({ deployed: async () => ['password'], cursor: `${prefix}.look` });
/** Everything of the fleet tick that has a claim per database, and `isolation_defect` beside it. */
const fleetParts = (): FleetPart[] => [
  isolationPart({ alert: NO_MAIL }),
  rulesPart(
    [STAFF_RIGHTS_HELD_RULE, STAFF_RIGHTS_HELD_LATE_RULE, ISOLATION_DEFECT_RULE, signin()],
    { alert: NO_MAIL },
  ),
  healthPart(),
];

beforeAll(async () => {
  useFakeInbox();
  world = await makeWorld('A');
  t = looksOf(world);
  stubStores();
}, WORLD_MS);

beforeEach(async () => {
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation(() => {});
  }
  prefix = `two.${newId()}`;
  await world.bInState('A');
  await t.clear();
  await sql(
    `truncate platform.tenants, platform.experiment_index, platform.tenant_operations, platform.isolation_checks,
              platform.archive_runs cascade`,
  );
  await sql(`delete from platform.job_cursors where name like 'lifecycle.parts:%'`);
  world.prepare();
});

afterAll(async () => {
  for (const child of children) child.kill('SIGKILL');
  vi.restoreAllMocks();
  await world?.drop();
}, WORLD_MS);

describe('two hosts in one hour, the one that reaches less first', () => {
  it('both databases are probed, judged and walked, each once', async () => {
    const [one, two] = [await strict('main'), await strict('b')];
    await world.owner(
      'b',
      `create table tenant.zz_open
         (tenant_id uuid not null, id uuid not null, primary key (tenant_id, id))`,
    );
    const now = new Date();
    try {
      const early = await fleet('first', now, fleetParts());
      expect(early).toMatchObject({ errors: [], unreached: ['b'] });
      expect(await checks()).toEqual([['main']]);
      expect(await openRules('b')).toEqual([]);
      expect(await openRules(null)).toEqual(['signin_rule_unmet']);
      expect((await alertsAbout(null))[0]?.params).toEqual({ count: 1 });
      expect(await healthOf(one)).toMatchObject({ state: 'ok' });
      expect(await healthOf(two)).toBeUndefined();
      expect(await lastCheck()).toMatchObject({ ok: false });

      const late = await fleet('second', now, fleetParts());
      expect(late).toMatchObject({ errors: [] });
      expect(late).not.toHaveProperty('unreached');
      expect(await checks()).toEqual([['main'], ['b']]);
      expect(await openRules('b')).toEqual(['isolation_defect', 'staff_rights_held']);
      expect(await openRules('main')).toEqual(['staff_rights_held']);
      // The one alert counts the workspaces of both.
      expect((await alertsAbout(null)).map((a) => a.params)).toEqual([{ count: 2 }]);
      expect(await healthOf(two)).toMatchObject({ state: 'ok' });
      expect(await lastCheck()).toMatchObject({ ok: false });

      // The hour is done, for both.
      for (const host of ['first', 'second'] as const) {
        const again = await fleet(host, now, fleetParts());
        expect(again).not.toHaveProperty('unreached');
        for (const part of ['isolation', 'rules', 'health']) {
          expect(again.parts[part], `${host} ${part}`).toMatchObject({ ran: false, units: 0 });
        }
      }
    } finally {
      await world.owner('b', 'drop table tenant.zz_open');
    }

    // The state alert closes after the flip, by the host that sees it.
    await world.bInState('B');
    const flipped = new Date(now.getTime() + MINUTE);
    const held = [rulesPart([STAFF_RIGHTS_HELD_RULE], { alert: NO_MAIL })];
    await fleet('first', flipped, held);
    expect(await openRules('b')).toEqual(['isolation_defect', 'staff_rights_held']);
    await fleet('second', flipped, held);
    expect(await openRules('b')).toEqual(['isolation_defect']);
    expect(await openRules('main')).toEqual(['staff_rights_held']);

    // The next hour finds the defect gone: both databases have a clean newest entry.
    const next = new Date(now.getTime() + HOUR);
    for (const host of ['first', 'second'] as const) {
      await fleet(host, next, [isolationPart({ alert: NO_MAIL })]);
    }
    expect(await openRules('b')).toEqual([]);
    expect(await lastCheck()).toEqual({ checkedAt: next.toISOString(), ok: true });
  }, 60_000);

  it('the parts of both databases are judged', async () => {
    // Two years on, the last part of either database ends too soon.
    const now = new Date(Date.now() + 730 * DAY);
    const rules = () => [rulesPart([PARTITIONS_SHORT_RULE, DEFAULT_ROWS_RULE], { alert: NO_MAIL })];
    expect((await fleet('first', now, rules())).parts.rules).toMatchObject({ units: 2 });
    const short = ['partitions_short', 'partitions_short'];
    expect([await openRules('main'), await openRules('b')]).toEqual([short, []]);
    expect((await fleet('second', now, rules())).parts.rules).toMatchObject({ units: 2 });
    expect([await openRules('main'), await openRules('b')]).toEqual([short, short]);
  });

  it('both have their archive runs, and each closed tenant its deletion and its notice, once', async () => {
    const now = new Date(Date.now() + 730 * DAY);
    const since = Date.now();
    const [one, two] = [await dueTenant('main', now), await dueTenant('b', now)];
    const hourly = { archiveRuns: createArchiveRuns(), autoDeletions: createAutoDeletions() };
    const databases = async () =>
      (await sql('select distinct database_id as id from platform.archive_runs order by id')).map(
        (row) => row.id,
      );
    const told = [{ state: 'queued', told: true }];

    const early = await lifecycle('first', now, hourly);
    expect(early).toMatchObject({ errors: {}, unreached: ['b'] });
    expect(early.hourly.autoDeletions?.detail).toMatchObject({ created: 1, noticesSent: 1 });
    expect(await databases()).toEqual(['main']);
    expect([await deletionsOf(one.tenantId), await deletionsOf(two.tenantId)]).toEqual([told, []]);

    const late = await lifecycle('second', now, hourly);
    expect(late.errors).toEqual({});
    expect(late.hourly.archiveRuns).toMatchObject({ ran: true });
    expect(late.hourly.autoDeletions?.detail).toMatchObject({ created: 1, noticesSent: 1 });
    expect(await databases()).toEqual(['b', 'main']);

    for (const host of ['first', 'second'] as const) {
      expect(await lifecycle(host, now, hourly)).toMatchObject({
        hourly: { archiveRuns: { ran: false }, autoDeletions: { ran: false } },
      });
      await lifecycle(host, new Date(now.getTime() + HOUR), hourly);
    }
    for (const { tenantId, mail } of [one, two]) {
      expect(await deletionsOf(tenantId)).toEqual(told);
      expect(await readFakeInboxSince(mail, since)).toHaveLength(1);
    }
  }, 60_000);
});

describe('the host that reaches the first database, alone', () => {
  it('leaves everything of the second one as it is, and names it', async () => {
    const now = new Date();
    const old = new Date(now.getTime() - 5 * HOUR);
    const { tenantId: quiet } = await createTestTenant({ database: 'b' });
    await createTestTenant({ database: 'main' });
    const closing = await dueTenant('b', now);
    // What a host that is gone now has left: a snapshot, and alerts of each kind.
    world.host(true);
    await refreshHealthPage([quiet], { now: old });
    const snapshot = await healthOf(quiet);
    expect(snapshot).toMatchObject({ state: 'ok' });
    const about = { subjectId: 'b' };
    const table = 'outbox_v2';
    for (const [rule, condition] of [
      [STAFF_RIGHTS_HELD_RULE, { params: { databaseId: 'b', role: 'erp_ops', reason: 'none' } }],
      [PARTITIONS_SHORT_RULE, { params: { databaseId: 'b', table } }],
      [DEFAULT_ROWS_RULE, { params: { databaseId: 'b', table, rows: 3 } }],
    ] as const) {
      const key = `${rule.code}:b`;
      await raiseAlert(rule, { ...about, ...condition, key }, { now: old });
    }
    await raiseAlert(
      signin(),
      { key: 'signin_rule_unmet', subjectId: null, params: { count: 1 } },
      { now: old },
    );
    const [open, unmet] = [await alertsAbout('b'), await alertsAbout(null)];
    expect([open.length, unmet.length]).toEqual([3, 1]);

    const parts = () => [
      ...fleetParts(),
      rulesPart([PARTITIONS_SHORT_RULE, DEFAULT_ROWS_RULE], { alert: NO_MAIL }),
    ];
    const hourly = { archiveRuns: createArchiveRuns(), autoDeletions: createAutoDeletions() };
    for (let hour = 0; hour < 3; hour++) {
      const at = new Date(now.getTime() + hour * HOUR);
      expect(await fleet('first', at, parts())).toMatchObject({ errors: [], unreached: ['b'] });
      expect(await lifecycle('first', at, hourly)).toMatchObject({ errors: {}, unreached: ['b'] });
    }
    expect(await alertsAbout('b')).toEqual(open);
    expect(await alertsAbout(null)).toEqual(unmet);
    expect(await healthOf(quiet)).toEqual(snapshot);
    expect(new Set((await checks()).flat())).toEqual(new Set(['main']));
    // The newest check is a clean one, but of one database only.
    expect(await lastCheck()).toEqual({
      checkedAt: new Date(now.getTime() + 2 * HOUR).toISOString(),
      ok: false,
    });
    expect(await deletionsOf(closing.tenantId)).toEqual([]);
    expect(await readFakeInboxSince(closing.mail, now.getTime() - MINUTE)).toEqual([]);
    // Nothing of the second database is claimed: whoever reaches it finds every hour due.
    const works = ['isolation', 'health', 'rule.staff_rights_held', 'rule.partitions_short'];
    for (const work of [...works, 'rule.signin_rule_unmet', 'hourly.archiveRuns']) {
      expect(await slots(work), work).toEqual([`${work}:main`]);
    }
    expect(await slots('hourly.autoDeletions')).toEqual(['hourly.autoDeletions']);
  }, 60_000);

  it('has a walk of its own for each database: one that was never reached is due at once, the other when its pass is', async () => {
    const { tenantId: one } = await createTestTenant({ database: 'main' });
    const { tenantId: two } = await createTestTenant({ database: 'b' });
    const now = new Date();
    await fleet('first', now, [healthPart()]);
    const at = new Date(now.getTime() + 5 * MINUTE);
    // The pass of `main` is not due yet; that of `b` always was.
    expect((await fleet('second', at, [healthPart()])).parts.health).toMatchObject({ units: 1 });
    expect((await healthOf(one))?.refreshed_at).toEqual(now);
    expect((await healthOf(two))?.refreshed_at).toEqual(at);
    const due = new Date(now.getTime() + HEALTH_EVERY_SECONDS * 1000);
    expect((await fleet('second', due, [healthPart()])).parts.health).toMatchObject({ units: 1 });
    expect((await healthOf(one))?.refreshed_at).toEqual(due);
    expect((await healthOf(two))?.refreshed_at).toEqual(at);
  });
});

describe('a walk of the experiments', () => {
  it('goes through each database on a host that reaches it, and through who is gone on any', async () => {
    const ids = {
      main: (await createTestTenant({ database: 'main' })).tenantId,
      b: (await createTestTenant({ database: 'b' })).tenantId,
      gone: newId(),
    };
    await sql(
      `insert into platform.experiment_index (tenant_id, test_id, kind, state, rev)
       select id, gen_random_uuid(), 'standin.tenant', 'running', 1 from unnest($1::uuid[]) id`,
      [Object.values(ids)],
    );
    const now = new Date();
    const visited: string[] = [];
    const walker: PlatformTickStep = {
      name: 'walker',
      run: (ctx) =>
        walkTenants(ctx, {
          name: 'walker',
          everySeconds: 300,
          openOnly: true,
          visit: async (tenantId) => {
            visited.push(tenantId);
            return { units: 1 };
          },
        }),
    };
    const walk = async (host: Host) => {
      visited.length = 0;
      const { unreached } = await fleet(host, now, [experimentsPart({ steps: [walker] })]);
      return { visited: [...visited], unreached };
    };
    expect(await walk('nothing')).toEqual({ visited: [ids.gone], unreached: ['b', 'main'] });
    expect(await walk('first')).toEqual({ visited: [ids.main], unreached: ['b'] });
    expect(await slots('experiments.walker')).not.toContain('experiments.walker:b');
    expect(await walk('second')).toEqual({ visited: [ids.b], unreached: undefined });
    expect(await walk('second')).toEqual({ visited: [], unreached: undefined });
  });
});

describe('an hour is taken by a host that can do its work', () => {
  it('without the key of Neon it is left: the other host sweeps the branches', async () => {
    const mock = await startNeonMock({ port: 0 });
    const project = 'export-project-1234';
    const branches = async () =>
      (
        (await (await fetch(`${mock.url}/_mock/branches`)).json()) as {
          branches: { name: string }[];
        }
      ).branches.filter(({ name }) => name.startsWith(EXPORT_BRANCH_PREFIX));
    try {
      await fetch(`${mock.url}/_mock/branches`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project,
          name: `${EXPORT_BRANCH_PREFIX}${newId()}`,
          created_at: new Date(Date.now() - 2 * DAY).toISOString().replace(/\.\d{3}Z$/, 'Z'),
        }),
      });
      const sweep = (key: string, projectId = project) => ({
        exportBranches: createExportBranchSweep({
          env: () => ({
            NEON_API_KEY: key,
            NEON_API_URL: mock.apiUrl,
            NEON_PROJECT_ID: projectId,
          }),
        }),
      });
      const now = new Date();
      const swept = async (host: Host, hourly: Record<string, LifecyclePartRun>) =>
        (await lifecycle(host, now, hourly)).hourly.exportBranches;
      const without = (skipped: string) => ({ ran: false, units: 0, detail: { skipped } });
      expect(await swept('first', sweep(''))).toEqual(without('no_key'));
      expect(await swept('first', sweep('key', ''))).toEqual(without('no_project'));
      expect(await slots('hourly.exportBranches')).toEqual([]);
      expect(await branches()).toHaveLength(1);
      expect(await swept('second', sweep('key'))).toEqual({ ran: true, units: 1 });
      expect(await branches()).toEqual([]);
      // And once in the hour.
      expect(await swept('second', sweep('key'))).toEqual({ ran: false, units: 0 });
    } finally {
      await mock.close();
    }
  });

  it('without a store no expiry and no database of the deletions is taken', async () => {
    const now = new Date();
    const { tenantId } = await dueTenant('main', now);
    const store = () => null;
    const without = {
      exportExpiry: createExportExpiry({ store }),
      retainedExpiry: createRetainedExpiry({ store }),
      autoDeletions: createAutoDeletions({ store }),
    };
    const early = await lifecycle('first', now, without);
    const skipped = { detail: { skipped: 'no_store' } };
    expect(early.hourly).toMatchObject({
      exportExpiry: { ran: false, ...skipped },
      retainedExpiry: { ran: false, ...skipped },
      autoDeletions: { ran: true, ...skipped },
    });
    expect(await deletionsOf(tenantId)).toEqual([]);
    const late = await lifecycle('second', now, {
      exportExpiry: createExportExpiry(),
      retainedExpiry: createRetainedExpiry(),
      autoDeletions: createAutoDeletions(),
    });
    expect(late.hourly).toMatchObject({
      exportExpiry: { ran: true },
      retainedExpiry: { ran: true },
      autoDeletions: { ran: true, detail: { created: 1, noticesSent: 1 } },
    });
    // Once a host looks after them, one without a store no longer says that they wait.
    vi.mocked(console.error).mockClear();
    await sql('update platform.tenant_operations set notice_sent_at = null');
    await lifecycle('first', new Date(now.getTime() + HOUR), without);
    expect(vi.mocked(console.error).mock.calls.flat().join()).not.toContain(
      'auto_deletion.skipped',
    );
    await lifecycle('first', new Date(now.getTime() + 2 * HOUR), without);
    expect(vi.mocked(console.error).mock.calls.flat().join()).toContain(
      'auto_deletion.skipped no_store',
    );
  });

  it('without time left after the question about the reach no hour of the deletions is taken', async () => {
    const now = new Date();
    const { tenantId } = await dueTenant('main', now);
    await be('second');
    let clock = 0;
    const run = (asks: number) =>
      runLifecycleTick({
        budgetMs: 10_000,
        now,
        clock: () => clock,
        seams: {
          cursorPrefix: prefix,
          runners: {},
          perTick: [],
          databaseNow: async () => now,
          hourly: {
            autoDeletions: createAutoDeletions({
              reachOf: async () => {
                clock += asks;
                return { role: 'ops' };
              },
            }),
          },
        },
      });
    const stopped = { detail: { stopped: 'budget' } };
    // The first has the platform's hour as well, the second only comes for the database.
    expect((await run(9_500)).hourly.autoDeletions).toMatchObject({ ran: true, ...stopped });
    expect((await run(9_500)).hourly.autoDeletions).toMatchObject({ ran: false, ...stopped });
    expect(await slots('hourly.autoDeletions')).toEqual(['hourly.autoDeletions']);
    expect((await run(0)).hourly.autoDeletions?.detail).toMatchObject({ created: 1 });
    expect(await deletionsOf(tenantId)).toEqual([{ state: 'queued', told: true }]);
  });

  it('while another check holds the lease no hour of the isolation check goes', async () => {
    const now = new Date();
    const lease = `${prefix}.isolation.running`;
    expect(await takeLease(lease, newId(), { now, seconds: 60 })).toBe(true);
    const parts = () => [isolationPart({ alert: NO_MAIL })];
    expect((await fleet('second', now, parts())).parts.isolation).toEqual({
      ran: false,
      units: 0,
      detail: { skipped: 'isolation_running' },
    });
    expect(await slots('isolation')).toEqual([]);
    expect(await checks()).toEqual([]);
    // Free again: the same hour is probed.
    await fleet('second', new Date(now.getTime() + 2 * MINUTE), parts());
    expect(await checks()).toEqual([['b', 'main']]);
  });

  it('what needs no tenant database runs on a host that reaches none, once in all', async () => {
    const now = new Date();
    // A deletion whose tenant was opened again.
    const { tenantId } = await createTestTenant({ database: 'b', status: 'closed' });
    const { id } = await createOperation(tenantId, 'delete', { reason: 'automatic' });
    await sql(`update platform.tenants set status = 'active', closed_at = null`);
    await sql(
      `insert into platform.isolation_checks (id, checked_at, ok, duration_ms, databases)
       values ($1::uuid, now() - interval '91 days', true, 1, '[]')`,
      [newId()],
    );
    const credits = vi.fn(async () => ({
      computed: 0,
      applied: 0,
      failed: [],
      done: true,
      resume: null,
    }));
    const parts = () => [...fleetParts(), creditsPart({ run: credits as never }), sweepPart()];
    const hourly = {
      archiveRuns: createArchiveRuns(),
      autoDeletions: createAutoDeletions(),
      exportExpiry: createExportExpiry(),
      retainedExpiry: createRetainedExpiry(),
    };
    const ran = (reports: Record<string, { ran: boolean }>) =>
      Object.keys(reports).filter((name) => reports[name]?.ran);
    const alone = await fleet('nothing', now, parts());
    expect(alone).toMatchObject({ errors: [], unreached: ['b', 'main'] });
    expect(ran(alone.parts)).toEqual(['rules', 'credits', 'sweep']);
    expect(alone.parts.rules?.units).toBe(1); // `isolation_defect` reads the platform
    expect(await checks()).toEqual([]);
    const lonely = await lifecycle('nothing', now, hourly);
    expect(ran(lonely.hourly)).toEqual(['autoDeletions', 'exportExpiry', 'retainedExpiry']);
    expect(lonely.hourly.autoDeletions?.detail).toMatchObject({ cancelled: 1 });
    expect(
      await sql('select state, error_code from platform.tenant_operations where id = $1::uuid', [
        id,
      ]),
    ).toEqual([{ state: 'cancelled', error_code: 'not_closed' }]);

    // The one active tenant is in `b`.
    for (const [host, walks] of [
      ['first', []],
      ['second', ['health']],
    ] as const) {
      const more = await fleet(host, now, parts());
      expect(ran(more.parts)).toEqual(['isolation', 'rules', ...walks]);
      expect(ran((await lifecycle(host, now, hourly)).hourly)).toEqual(['archiveRuns']);
    }
    expect(credits).toHaveBeenCalledTimes(1);
  }, 60_000);
});

describe('the look at the dated parts', () => {
  const report = () => {};
  const look = () => partsTick({ deadline: Date.now() + 60_000, report, requestId: 'two-hosts' });
  const hours = async () =>
    Object.fromEntries(
      (
        await sql(
          `select name, cursor from platform.job_cursors where name like 'lifecycle.parts:%'`,
        )
      ).map((row) => [String(row.name).slice(partsCursor('').length), row.cursor]),
    );

  it('of a database that is off leaves its hour, and each is read once by the worker and the route', async () => {
    const hour = hourOf(new Date());
    await be('first');
    // The loop of the worker: a tick, then the look.
    const seams = { cursorPrefix: prefix, runners: {}, perTick: [], hourly: {} };
    await runLifecycleWorkerTick({ budgetMs: 1_000, seams }, { report });
    expect(await hours()).toEqual({ main: hour });
    // However often this host comes by.
    expect(await look()).toMatchObject({ read: 0, skipped: 1, unreached: ['b'] });
    expect(await hours()).toEqual({ main: hour });

    await be('second');
    expect(await look()).toEqual({ read: 1, skipped: 0, failed: 0, warnings: 0 });
    expect(await hours()).toEqual({ main: hour, b: hour });

    // Both at the same moment, in an hour that is new to both.
    await sql(`delete from platform.job_cursors where name like 'lifecycle.parts:%'`);
    const both = await Promise.all([look(), look(), look()]);
    expect(both.reduce((n, { read }) => n + read, 0)).toBe(2);
    expect(await look()).toMatchObject({ read: 0, skipped: 0 });
  });

  it('is what the staff worker does by itself, and not with LIFECYCLE_TICKS=off', async () => {
    await be('second');
    const start = (lifecycleTicks: string) => {
      const child = spawn(
        process.execPath,
        ['--import', 'tsx', resolve(root, 'apps/admin/server/worker.ts')],
        {
          cwd: root,
          env: {
            ...process.env,
            TENANT_SECRETS_KEYS: '',
            FLEET_TICKS: 'off',
            LIFECYCLE_TICKS: lifecycleTicks,
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      children.push(child);
      const said = { text: '' };
      for (const stream of [child.stdout, child.stderr]) {
        stream.on('data', (data) => {
          said.text += String(data);
        });
      }
      return {
        said,
        stop: async () => {
          if (child.exitCode !== null) return;
          child.kill('SIGKILL');
          await once(child, 'exit');
        },
      };
    };
    const looks = (text: string) =>
      text
        .split('\n')
        .filter((line) => line.startsWith('lifecycle.parts '))
        .map((line) => JSON.parse(line.slice('lifecycle.parts '.length)).database)
        .sort();
    const [silent, worker] = [start('off'), start('')];
    try {
      await vi.waitFor(
        () => expect(looks(worker.said.text), worker.said.text).toEqual(['b', 'main']),
        {
          timeout: 100_000,
          interval: 250,
        },
      );
      expect(Object.keys(await hours()).sort()).toEqual(['b', 'main']);
      expect(looks(silent.said.text)).toEqual([]);
    } finally {
      await Promise.all([silent.stop(), worker.stop()]);
    }
  }, 120_000);
});
