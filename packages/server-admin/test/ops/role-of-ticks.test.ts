// As which role each tick opens its databases (T12HS04a): one pass of the fleet tick, the rollout tick,
// the lifecycle tick, the look at the parts and the staff jobs, with every connection of the process
// recorded, over two databases (`packages/db/test/ops-role/world.ts`) that each hold one of every kind
// of work: a deletion, an export, a month to archive, targets of a running rollout (planned, and left
// `applying` by a tick that was cut off), a tenant to plan, a restore run with its job, and an index row
// of a test that the tenant does not have.
//
//   With the addresses of `erp_ops`: every tenant connection is `erp_ops`, in state A and in state B,
//   every platform connection `erp_admin`.
//   State A without those addresses, as every host before it is given them: `erp_admin`, the same work done.
//   State B of the second database without them (`off`): its work, everywhere the oldest that is due, is not
//   taken and keeps its state and its attempts, the first one's is done, each summary names it. A host
//   with the addresses takes it afterwards.
import type { DraftOp } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import {
  commitChange,
  datedPartsStatus,
  getTenantDb,
  type SqlRunner,
  withTickReach,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { openQueue, type Queue } from '@erp/db/queue';
import { createTestTenant, withConn } from '@erp/db/testing';
import { dispatchOnce, drainOnce, enqueueJob } from '@erp/jobs';
import { findOrCreateUser, provisionOrganization } from '@erp/server/auth';
import { seedTenant } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { forgetAsked, openedAs, pools } from '../../../db/test/ops-role/pools.ts';
import { makeWorld, WORLD_MS, type World } from '../../../db/test/ops-role/world.ts';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import {
  createRollout,
  type RolloutTickSummary,
  runRolloutTick,
  startRollout,
} from '../../src/fleet/rollouts/index.ts';
import { type FleetTickSummary, runFleetTick } from '../../src/fleet/tick.ts';
import { registerStaffJobs } from '../../src/jobs/index.ts';
import { setRestoreRuntime, TENANT_RESTORE_JOB } from '../../src/jobs/tenant-restore.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { type PartsTickSummary, partsTick } from '../../src/lifecycle/parts-tick.ts';
import { type LifecycleTickSummary, runLifecycleTick } from '../../src/lifecycle/tick.ts';
import { stubStores } from '../lifecycle/delete-support.ts';
import { type RestoreStaff, restoreKit, restoreStaffOwner } from '../restore/support.ts';
import { addRolloutStaff } from '../rollouts/staff.ts';

vi.mock('postgres', async (original) =>
  (await import('../../../db/test/ops-role/pools.ts')).recorded(await original()),
);

const DATABASES = ['main', 'b'] as const;
type Id = (typeof DATABASES)[number];
const PLAN = 'ticks-test';
const maker = { userId: null, staffId: newId(), requestId: 'role-of-ticks' };

/** The tenants of one database, by what waits for them. */
interface Work {
  delete: string;
  export: string;
  /** Pinned to the template of the rollout that is applied: a target of it. */
  target: string;
  /** Another one, `applying` since a tick that was cut off. */
  cut: string;
  /** Pinned to the template of the rollout that is planned: a candidate of it. */
  candidate: string;
  restore: string;
  /** Has an index row of a test that it does not have. */
  mend: string;
  run: string;
  part: string;
}

interface Pass {
  fleet: FleetTickSummary;
  rollouts: RolloutTickSummary;
  lifecycle: LifecycleTickSummary[];
  parts: PartsTickSummary;
  drains: Awaited<ReturnType<typeof drainOnce>>[];
}

/** One world with its work, and the passes over it. */
function scene(stateOfB: 'A' | 'B', tag: string) {
  let world: World;
  let staff: RestoreStaff;
  const kit = () => restoreKit(tag, world.all);
  const work = {} as Record<Id, Work>;
  const rollout = { running: '', planning: '' };
  const queues: Queue[] = [];
  const sql = (text: string, params: unknown[] = []) => world.owner('main', text, params);

  async function template(key: string): Promise<string> {
    return withConn('admin', 'platform', async (conn: SqlRunner) => {
      const { id } = await createTemplate(conn, maker, { key, name: key });
      const type = newId();
      const add = (objectId: string, kind: string, name: string, body: unknown) =>
        ({ op: 'add', object: { id: objectId, kind, key: name, body } }) as DraftOp;
      await saveTemplateDraft(conn, maker, id, [
        add(type, 'record_type', key, {
          name: { en: key },
          pluralName: { en: key },
          storage: 'json',
        }),
      ]);
      await publishTemplateVersion(conn, maker, id);
      await saveTemplateDraft(conn, maker, id, [
        add(newId(), 'field', 'code', {
          typeId: type,
          name: { en: 'Code' },
          type: 'text',
          order: 10,
        }),
      ]);
      await publishTemplateVersion(conn, maker, id);
      return id;
    });
  }

  /** A tenant of `id` with an organization and an owner, as the check of a restore asks for. */
  async function owned(id: Id): Promise<string> {
    const t = await createTestTenant({ database: id, planKey: PLAN });
    const user = await findOrCreateUser(`owner-${t.subdomain}@example.test`);
    await provisionOrganization(t.tenantId, 'Owned', user, undefined, t.host);
    await sql(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, '{"tenant_restore": true}')`,
      [t.tenantId],
    );
    return t.tenantId;
  }

  async function seed(): Promise<void> {
    world = await makeWorld(stateOfB);
    stubStores();
    registerStaffJobs();
    // The plan with its features, by the helper that knows them.
    await seedTenant({
      subdomain: `p${newId().slice(-10)}`,
      plan: PLAN,
      users: ['p@example.test'],
    });
    staff = await restoreStaffOwner();
    // Nothing is upgraded in the name of somebody who is no staff member.
    await addRolloutStaff(maker.staffId);
    const templates = [await template('running'), await template('planning')] as const;
    for (const id of DATABASES) {
      const tenant = async (status: 'active' | 'closed' = 'active') =>
        (await createTestTenant({ database: id, planKey: PLAN, status })).tenantId;
      work[id] = {
        delete: await tenant('closed'),
        export: await tenant(),
        target: await tenant(),
        cut: await tenant(),
        candidate: await tenant(),
        restore: await owned(id),
        mend: await tenant(),
        run: newId(),
        part: '',
      };
      for (const one of ['target', 'cut', 'candidate'] as const) {
        const templateId = templates[one === 'candidate' ? 1 : 0];
        await commitVersion(getTenantDb(work[id][one], 'client'), maker, {
          source: 'provision',
          expectedVersion: null,
          pins: [{ templateId, version: 1 }],
          doc: { schemaVersion: 1, objects: [] },
        });
      }
      await sql(
        `insert into platform.experiment_index (tenant_id, test_id, kind, state, rev)
         values ($1::uuid, $2::uuid, 'test', 'running', 1)`,
        [work[id].mend, newId()],
      );
    }
    await sql(`update platform.tenants set created_at = now() - interval '10 minutes'`);

    // The rollout that is applied already, and the one that is planned: `b` stands first in both.
    world.host(true);
    for (const [i, name] of (['running', 'planning'] as const).entries()) {
      const pinned = name === 'running' ? (['target', 'cut'] as const) : (['candidate'] as const);
      const made = await createRollout(
        {
          templateId: templates[i] as string,
          version: 2,
          selector: { tenantIds: DATABASES.flatMap((id) => pinned.map((of) => work[id][of])) },
          waveSizes: [4],
        },
        maker,
      );
      rollout[name] = made.id;
      if (name === 'running') {
        await runRolloutTick({ budgetMs: 60_000, rolloutIds: [made.id], cursorPrefix: 'seed' });
        await startRollout(made.id, maker);
        await sql(
          `update platform.rollout_targets set state = 'applying' where tenant_id = any($1::uuid[])`,
          [DATABASES.map((id) => work[id].cut)],
        );
      }
    }

    // What the lifecycle tick claims, the oldest first: that of `b`.
    for (const [age, id, kind] of [
      [40, 'b', 'delete'],
      [30, 'b', 'export'],
      [20, 'main', 'delete'],
      [10, 'main', 'export'],
    ] as const) {
      const op = await createOperation(work[id][kind], kind, { requestedBy: staff.staffId });
      await sql(
        `update platform.tenant_operations
            set created_at = now() - make_interval(mins => $2::int) where id = $1::uuid`,
        [op.id, age],
      );
    }
    for (const id of DATABASES) {
      // The month part of today, as the run of a month long over: the copy goes by the part's name.
      const part = (await datedPartsStatus(id)).find(
        (p) =>
          p.parent === 'tenant.audit_log_v2' &&
          p.lowerAt &&
          p.upperAt &&
          p.lowerAt.getTime() <= Date.now() &&
          Date.now() < p.upperAt.getTime(),
      );
      work[id].part = part?.part ?? '';
      await sql(
        `insert into platform.archive_runs (database_id, part, period_from, period_to, state)
         values ($1, $2, $3::timestamptz, $3::timestamptz + interval '1 month', 'queued')`,
        [id, work[id].part, id === 'b' ? '2020-01-01' : '2021-01-01'],
      );
    }

    // A restore run and its job in each database, `b` first.
    world.prepare();
    const taken = new Date();
    await kit().capture(taken);
    setRestoreRuntime({ source: kit().source });
    world.host(true);
    for (const id of ['b', 'main'] as const) {
      const { restore, run } = work[id];
      await sql(
        `insert into platform.tenant_restore_runs
           (id, tenant_id, at, dry_run, reason, options, requested_by, via)
         values ($1::uuid, $2::uuid, $3::timestamptz, true, 'role of ticks', '{}', $4::uuid, 'api')`,
        [run, restore, new Date(taken.getTime() + 1).toISOString(), staff.staffId],
      );
      const queue = await openQueue({ databaseId: id });
      queues.push(queue);
      await queue.ensureQueues();
      await withTickReach(() =>
        commitChange(getTenantDb(restore), {
          actor: { userId: null, staffId: staff.staffId, requestId: run },
          action: 'tenant.restore.requested',
          object: { kind: 'tenant_restore_run', id: run },
          authorize: async () => {},
          validate: async () => {},
          apply: (tx) => enqueueJob(tx, TENANT_RESTORE_JOB, { runId: run }),
          audit: () => ({ runId: run }),
          events: () => [{ topic: 'tenant.restore.requested', payload: { runId: run } }],
        }),
      );
      await dispatchOnce(queue);
    }
  }

  let passes = 0;
  /** One pass of each tick, the lifecycle tick and the drain as often as they find work. */
  async function pass(): Promise<Pass> {
    const cursorPrefix = `pass${++passes}`;
    forgetAsked();
    // The look at the parts has one name for its cursors, whatever the prefix: each pass has its hour.
    await sql(`delete from platform.job_cursors where name like 'lifecycle.parts:%'`);
    const fleet = await runFleetTick({ budgetMs: 120_000, cursorPrefix });
    const rollouts = await runRolloutTick({
      budgetMs: 120_000,
      cursorPrefix,
      deps: { queueOf: null, alert: { env: {} } },
    });
    const lifecycle: LifecycleTickSummary[] = [];
    do {
      lifecycle.push(await runLifecycleTick({ budgetMs: 60_000, seams: { cursorPrefix } }));
    } while (lifecycle.at(-1)?.operation && lifecycle.length < 20);
    const parts = await partsTick({
      deadline: Date.now() + 60_000,
      report: () => {},
      requestId: 'role-of-ticks',
    });
    const drains: Pass['drains'] = [];
    do {
      drains.push(
        await drainOnce({
          budgetMs: 60_000,
          role: 'admin',
          tenantRole: 'reach',
          kind: 'staff',
          queues: ['staff'],
          dispatch: false,
          workerIds: [],
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 1_100)); // the job asks for a second
    } while ((drains.at(-1)?.jobs ?? 0) > 0 && drains.length < 20);
    return { fleet, rollouts, lifecycle, parts, drains };
  }

  /** The rows of the work of `id`, as the platform holds them. */
  async function rows(id: Id) {
    const w = work[id];
    const operations = await sql(
      `select kind, state, attempts, lease_until, started_at, error_code
         from platform.tenant_operations where tenant_id = any($1::uuid[]) order by kind`,
      [[w.delete, w.export]],
    );
    const targets = await sql(
      `select r.id = $2::uuid as running, t.state, t.error_code from platform.rollout_targets t
         join platform.rollouts r on r.id = t.rollout_id
        where t.tenant_id = any($1::uuid[]) order by 1, t.tenant_id = $3::uuid`,
      [[w.target, w.cut, w.candidate], rollout.running, w.cut],
    );
    const [archive] = await sql(
      `select state, lease_until, error_code from platform.archive_runs where database_id = $1`,
      [id],
    );
    const [run] = await sql(
      `select state, error_code, lease_owner, lease_until from platform.tenant_restore_runs
        where id = $1::uuid`,
      [w.run],
    );
    const jobs = await world.owner(
      id,
      `select state::text, retry_count, (data->>'n')::int as n from pgboss.job
        where name = 'staff' and data->>'tenantId' = $1 order by created_on`,
      [w.restore],
    );
    const [index] = await sql(
      `select count(*)::int as n from platform.experiment_index where tenant_id = $1::uuid`,
      [w.mend],
    );
    return { operations, targets, archive, run, jobs, wrongRows: index?.n };
  }

  async function expectDone(id: Id): Promise<void> {
    const now = await rows(id);
    expect(now.operations.map((o) => [o.kind, o.state, o.error_code])).toEqual([
      ['delete', 'done', null],
      ['export', 'done', null],
    ]);
    expect(now.targets.map((t) => [t.running, t.state, t.error_code])).toEqual([
      [false, 'planned', null],
      [true, 'applied', null],
      [true, 'applied', null],
    ]);
    expect(now.archive).toMatchObject({ state: 'copied', error_code: null });
    expect(now.run).toMatchObject({ state: 'done', error_code: null });
    expect(now.jobs.filter((j) => j.state !== 'completed')).toEqual([]);
    expect(now.wrongRows).toBe(0);
  }

  const stateOf = async (id: string) =>
    (await sql('select state from platform.rollouts where id = $1::uuid', [id]))[0]?.state;

  return {
    seed,
    pass,
    rows,
    expectDone,
    stateOf,
    rollout,
    host: (reaches: boolean) => world.host(reaches),
    names: () => world.names,
    async end() {
      setRestoreRuntime({});
      for (const queue of queues) await queue.close();
      await kit()?.cleanUp();
      await world?.drop();
    },
  };
}

const errorsOf = (p: Pass) => ({
  fleet: p.fleet.errors,
  rollouts: p.rollouts.errors,
  lifecycle: p.lifecycle.flatMap((l) => Object.keys(l.errors)),
  parts: p.parts.failed,
  jobs: p.drains.map((d) => d.failed).filter((n) => n > 0),
});
const NO_ERRORS = { fleet: [], rollouts: [], lifecycle: [], parts: 0, jobs: [] };

beforeAll(() => {
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation(() => {});
  }
});
afterAll(() => {
  vi.restoreAllMocks();
});

describe('the second database in state B', () => {
  const s = scene('B', 'admin-ticks-b');
  beforeAll(s.seed, WORLD_MS);
  afterAll(s.end, WORLD_MS);

  it(
    'off: its work, the oldest everywhere, is left as it is; the other work is done; the summaries name it',
    async () => {
      const before = await s.rows('b');
      expect(before.operations.map((o) => [o.kind, o.state, o.attempts])).toEqual([
        ['delete', 'queued', 0],
        ['export', 'queued', 0],
      ]);
      expect(before.targets.map((t) => [t.running, t.state])).toEqual([
        [true, 'planned'],
        [true, 'applying'],
      ]);
      expect(before.jobs).toEqual([{ state: 'created', retry_count: 0, n: 0 }]);

      s.host(false);
      const p = await s.pass();
      expect(errorsOf(p)).toEqual(NO_ERRORS);
      await s.expectDone('main');
      expect(await s.rows('b')).toEqual(before);
      // Its target holds the wave, and its tenant the planning: neither is said to be over.
      expect(await s.stateOf(s.rollout.running)).toBe('running');
      expect(await s.stateOf(s.rollout.planning)).toBe('planning');

      for (const one of [p.fleet, p.rollouts, ...p.lifecycle, p.parts, ...p.drains]) {
        expect(one.unreached).toEqual(['b']);
      }
      expect(p.parts).toMatchObject({ read: 1, skipped: 1, failed: 0 });

      // `erp_admin` where the state is A. Of `b` only its state was asked.
      expect(await openedAs('tenant')).toEqual(
        [`${s.names().b} erp_admin`, `${s.names().main} erp_admin`].sort(),
      );
      const ofB = pools.filter((one) => one.side === 'tenant' && one.database === s.names().b);
      for (const text of ofB.flatMap((one) => [...one.asked.values()].flat())) {
        expect(text).toMatch(/staff_reach\.state\(\)|select current_user/);
      }
      expect(await openedAs('platform')).toEqual([`${s.names().main} erp_admin`]);
    },
    WORLD_MS,
  );

  it(
    'a host with the addresses of erp_ops takes it: every tenant connection erp_ops, in A and in B',
    async () => {
      s.host(true);
      const p = await s.pass();
      expect(errorsOf(p)).toEqual(NO_ERRORS);
      await s.expectDone('b');
      expect(await s.stateOf(s.rollout.planning)).toBe('ready');
      for (const one of [p.fleet, p.rollouts, ...p.lifecycle, p.parts, ...p.drains]) {
        expect(one).not.toHaveProperty('unreached');
      }
      expect(await openedAs('tenant')).toEqual(
        [`${s.names().b} erp_ops`, `${s.names().main} erp_ops`].sort(),
      );
      expect(await openedAs('platform')).toEqual([`${s.names().main} erp_admin`]);
    },
    WORLD_MS,
  );
});

describe('both databases in state A, a host without the addresses of erp_ops', () => {
  const s = scene('A', 'admin-ticks-a');
  beforeAll(s.seed, WORLD_MS);
  afterAll(s.end, WORLD_MS);

  it(
    'does the same work, every tenant connection erp_admin',
    async () => {
      s.host(false);
      const p = await s.pass();
      expect(errorsOf(p)).toEqual(NO_ERRORS);
      for (const id of DATABASES) await s.expectDone(id);
      expect(await s.stateOf(s.rollout.planning)).toBe('ready');
      for (const one of [p.fleet, p.rollouts, ...p.lifecycle, p.parts, ...p.drains]) {
        expect(one).not.toHaveProperty('unreached');
      }
      expect(await openedAs('tenant')).toEqual(
        [`${s.names().b} erp_admin`, `${s.names().main} erp_admin`].sort(),
      );
      expect(await openedAs('platform')).toEqual([`${s.names().main} erp_admin`]);
    },
    WORLD_MS,
  );
});
