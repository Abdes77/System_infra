// T12HS06: `platform.tenant_config_state` says what a tenant has published, whoever changed it.
// - The job `config.state.report` runs on `config.published` for real, through the real runner, as
//   the client role: after a publish and a rollback in the builder, and with two reports that arrive
//   out of order.
// - What the staff side changes is there without a worker: `provision`, an upgrade by the rollout
//   tick and the rollback of one.
// - What neither can put right, the next health refresh does: a tick that stopped between the upgrade
//   and its report, and a version a client forged.
// - Neither looks at a closed workspace, so its row may be old; it is right again once staff open it
//   (`tenants.reopen`): by the event that waited, and by the health refresh where there is none.
import type { DraftOp } from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  getDraft,
  getPublished,
  publish,
  rollback,
} from '@erp/config/server';
import { getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { type JobContext, jobByName, subscribersOf } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applyUpgrade,
  createTemplate,
  planTenantUpgrade,
  publishTemplateVersion,
  rollbackUpgrade,
  saveTemplateDraft,
} from '../../../server-admin/src/config/index.ts';
import { refreshHealthPage } from '../../../server-admin/src/fleet/health.ts';
import {
  createRollout,
  type RolloutTickOptions,
  runRolloutTick,
  startRollout,
} from '../../../server-admin/src/fleet/rollouts/index.ts';
import { passesEnded } from '../../../server-admin/src/staff-tasks/start.ts';
import { signInStaff, staffApp } from '../../../server-admin/src/testing.ts';
import { addRolloutStaff } from '../../../server-admin/test/rollouts/staff.ts';
import { useOwnDatabase } from '../../../server-admin/test/staff-tasks/beside.ts';
import { registerServerJobs } from '../../src/index.ts';
import { CONFIG_STATE_REPORT_JOB } from '../../src/jobs/config-state-report.ts';
import { provision } from '../../src/provision.ts';
import { ensureCrmTemplate, ensureStandardPlan, startSignup } from '../signup/support.ts';

// The runner of the staff task behind `tenants.reopen` is this file's own.
useOwnDatabase();

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const PREFIX = `t12h_state_${SUFFIX}`;
const NOW = new Date('2026-12-01T09:00:00.000Z');
const PLAN = `t12hstate${SUFFIX}`;
const actor = { userId: null, staffId: newId(), requestId: 't12h-config-state' };
const TYPE = newId();
const CODE = newId();
const FORGED = 2_147_483_647;

const platform = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

const tenants: string[] = [];
let templateId = '';

/** A tenant with version 1, pinned to version 1 of the template; its event waits in the outbox. */
async function tenant(): Promise<TenantDb> {
  const { tenantId } = await createTestTenant({ planKey: PLAN });
  tenants.push(tenantId);
  const db = getTenantDb(tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId, version: 1 }],
    doc: { schemaVersion: 1, objects: [] },
  });
  return db;
}

const rowOf = async (db: TenantDb) => {
  const [row] = await platform<Record<string, unknown>>(
    `select published_version as version, pins, published_at as at, reported_by as by
       from platform.tenant_config_state where tenant_id = $1::uuid`,
    [db.tenantId],
  );
  return row ?? null;
};

/** The row says what the tenant has published, and `by` reported it. */
async function expectRight(db: TenantDb, version: number, by: 'erp_client' | 'erp_admin') {
  const own = await getPublished(db);
  expect(own?.version).toBe(version);
  expect(await rowOf(db)).toEqual({
    version,
    pins: own?.pins,
    at: new Date(own?.createdAt ?? ''),
    by,
  });
}

/** Publishes a field of the tenant's own; the new version. */
async function publishField(db: TenantDb): Promise<number> {
  const draft = await getDraft(db);
  const key = `x_f${newId().slice(-8)}`;
  const body = { typeId: TYPE, name: { en: key }, type: 'text', order: 90 };
  const after = await applyDraftOps(db, actor, {
    expectedRev: draft?.rev ?? 0,
    ops: [{ op: 'add', object: { id: newId(), kind: 'field', key, body } }] as DraftOp[],
  });
  const info = await publish(db, actor, {
    baseVersion: after.baseVersion,
    expectedRev: after.rev,
  });
  return info.version;
}

/** Runs the tenant's jobs; the outcomes of the report's runs. */
const runReports = async (db: TenantDb) =>
  (await runJobsUntilIdle({ tenantIds: [db.tenantId] }))
    .filter((r) => r.job === CONFIG_STATE_REPORT_JOB)
    .map((r) => r.outcome);

const refresh = (db: TenantDb) => refreshHealthPage([db.tenantId], { now: new Date() });

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  await platform('insert into platform.plans (key, name) values ($1, $1)', [PLAN]);
  await platform("insert into platform.features (key) values ('core') on conflict do nothing");
  await platform("insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')", [
    PLAN,
  ]);
  await withConn('admin', 'platform', async (conn) => {
    templateId = (await createTemplate(conn, actor, { key: PREFIX, name: 'State' })).id;
    await saveTemplateDraft(conn, actor, templateId, [
      {
        op: 'add',
        object: {
          id: TYPE,
          kind: 'record_type',
          key: 'thing',
          body: { name: { en: 'Thing' }, pluralName: { en: 'Things' }, storage: 'json' },
        },
      },
    ] as DraftOp[]);
    await publishTemplateVersion(conn, actor, templateId);
    const body = { typeId: TYPE, name: { en: 'Code' }, type: 'text', order: 10 };
    await saveTemplateDraft(conn, actor, templateId, [
      { op: 'add', object: { id: CODE, kind: 'field', key: 'code', body } },
    ] as DraftOp[]);
    await publishTemplateVersion(conn, actor, templateId);
  });
}, 60_000);

afterAll(async () => {
  await closeJobsHarness();
  await platform(
    `delete from platform.rollout_targets where rollout_id in
       (select id from platform.rollouts where template_id = $1::uuid)`,
    [templateId],
  );
  await platform('delete from platform.rollouts where template_id = $1::uuid', [templateId]);
  await platform('delete from platform.job_cursors where name like $1', [`${PREFIX}%`]);
  for (const id of tenants) await purgeTenant(id);
  resetJobs();
  await closeConnections();
  vi.resetModules();
}, 60_000);

describe('config.state.report', () => {
  it('runs on a publish, for every tenant and in every stage of its account', () => {
    const job = jobByName(CONFIG_STATE_REPORT_JOB);
    expect(job).toMatchObject({ feature: 'core', account: 'records' });
    expect(subscribersOf('config.published')).toContain(job);
  });

  it('reports a publish and a rollback in the builder', async () => {
    const db = await tenant();
    expect(await rowOf(db)).toBeNull();
    expect(await runReports(db)).toEqual(['done']);
    await expectRight(db, 1, 'erp_client');

    expect(await publishField(db)).toBe(2);
    await expect(rowOf(db)).resolves.toMatchObject({ version: 1 });
    expect(await runReports(db)).toEqual(['done']);
    await expectRight(db, 2, 'erp_client');

    await rollback(db, actor, { toVersion: 1 });
    expect(await runReports(db)).toEqual(['done']);
    await expectRight(db, 3, 'erp_client');
  }, 60_000);

  it('an old event reports the newest version, and a report that arrives late changes nothing', async () => {
    const db = await tenant();
    const job = jobByName(CONFIG_STATE_REPORT_JOB);
    const run = (over: Partial<JobContext> = {}) =>
      job?.handler({
        job: CONFIG_STATE_REPORT_JOB,
        tenantId: db.tenantId,
        db,
        event: {
          id: newId(),
          topic: 'config.published',
          payload: { version: 1, source: 'provision' },
          createdAt: new Date(),
        },
        ...over,
      } as JobContext);
    // The late run reads version 1 and reports it only once the other has reported version 2.
    let read = () => {};
    const hasRead = new Promise<void>((resolve) => {
      read = resolve;
    });
    let go = () => {};
    const released = new Promise<void>((resolve) => {
      go = resolve;
    });
    const slow: TenantDb = {
      ...db,
      async read(fn) {
        const result = await db.read(fn);
        read();
        await released;
        return result;
      },
    };
    const late = run({ db: slow });
    await hasRead;
    await publishField(db);
    await run();
    await expectRight(db, 2, 'erp_client');
    go();
    await late;
    await expectRight(db, 2, 'erp_client');
  }, 60_000);
});

describe('a change of the staff side reports itself, without a worker', () => {
  it('provision reports version 1 before it answers, as the sign-up runs it', async () => {
    await ensureStandardPlan();
    await ensureCrmTemplate();
    const signup = await startSignup();
    const { tenantId } = await provision(signup.id);
    const db = getTenantDb(tenantId);
    await expectRight(db, 1, 'erp_client');
    // A run again for the same sign-up, long after, tells nothing older than what is there.
    const first = await getPublished(db);
    await commitVersion(db, actor, {
      source: 'upgrade',
      expectedVersion: 1,
      pins: first?.pins ?? [],
      doc: { schemaVersion: 1, objects: [] },
    });
    await runReports(db);
    await provision(signup.id);
    await expectRight(db, 2, 'erp_client');
  }, 60_000);

  it('applyUpgrade and rollbackUpgrade report the version they wrote, over a forged one too', async () => {
    const db = await tenant();
    await platformApi('client').tenant_config_report(db.tenantId, FORGED, [], null);
    const [outcome] = await applyUpgrade([db.tenantId], { templateId, version: 2 }, actor);
    expect(outcome).toMatchObject({ ok: true, version: 2 });
    await expectRight(db, 2, 'erp_admin');
    await rollbackUpgrade(db.tenantId, actor);
    await expectRight(db, 3, 'erp_admin');
    // The events of the two changes reach the job later: it finds the row right.
    expect(new Set(await runReports(db))).toEqual(new Set(['done']));
    await expectRight(db, 3, 'erp_admin');
  }, 60_000);
});

describe('the rollout tick', () => {
  // Nothing is upgraded in the name of somebody who is no staff member.
  beforeAll(() => addRolloutStaff(actor.staffId));

  const tick = (id: string, apply?: typeof applyUpgrade) =>
    runRolloutTick({
      budgetMs: 60_000,
      now: NOW,
      clock: () => 0,
      cursorPrefix: PREFIX,
      rolloutIds: [id],
      deps: { alert: { env: {} }, queueOf: null, ...(apply ? { apply } : {}) },
    } as RolloutTickOptions);
  async function started(db: TenantDb): Promise<string> {
    const { id } = await createRollout(
      { templateId, version: 2, selector: { tenantIds: [db.tenantId] }, observeMinutes: 0 },
      actor,
    );
    expect((await tick(id)).rollouts[id]?.state).toBe('ready');
    await startRollout(id, actor, { now: NOW });
    return id;
  }
  const targetOf = async (id: string) =>
    (
      await platform(
        'select state, config_version from platform.rollout_targets where rollout_id = $1::uuid',
        [id],
      )
    )[0];

  it('reports the upgrade it applied', async () => {
    const db = await tenant();
    const id = await started(db);
    await tick(id);
    expect(await targetOf(id)).toMatchObject({ state: 'applied', config_version: 2 });
    await expectRight(db, 2, 'erp_admin');
  }, 60_000);

  it('killed between the upgrade and its report: the next health refresh puts the row right', async () => {
    const db = await tenant();
    await refresh(db);
    const id = await started(db);
    // What `applyUpgrade` does up to the commit of the tenant's transaction, and no more.
    const killed: typeof applyUpgrade = async (_ids, aim) => {
      const doc = await platformApi('admin').template_version(aim.templateId, aim.version);
      if (!doc) throw new Error('no template version');
      const { version, plan } = await planTenantUpgrade(db.tenantId, doc as never);
      await commitVersion(db, actor, {
        source: 'upgrade',
        expectedVersion: version,
        pins: plan.pins,
        doc: plan.doc,
      });
      throw new Error('killed');
    };
    await tick(id, killed).catch(() => {});
    expect((await getPublished(db))?.version).toBe(2);
    expect(await rowOf(db)).toMatchObject({ version: 1 });
    // The next tick finds the upgrade written and does not write it again.
    await tick(id);
    expect(await targetOf(id)).toMatchObject({ state: 'applied', config_version: 2 });
    expect(await rowOf(db)).toMatchObject({ version: 1 });

    await refresh(db);
    await expectRight(db, 2, 'erp_admin');
  }, 60_000);
});

describe('the health refresh', () => {
  it('puts a version right that a client forged, which no report of the job does', async () => {
    const db = await tenant();
    await platformApi('client').tenant_config_report(
      db.tenantId,
      FORGED,
      [{ templateId: newId(), version: 9 }],
      null,
    );
    await publishField(db);
    await runReports(db);
    expect(await rowOf(db)).toMatchObject({ version: FORGED, by: 'erp_client' });
    await refresh(db);
    await expectRight(db, 2, 'erp_admin');
  }, 60_000);
});

describe('a workspace that staff closed and open again', () => {
  const staff = staffApp();
  /** Closes the workspace; resolves to what opens it again, as the staff page does both. */
  async function closed({ tenantId }: TenantDb): Promise<() => Promise<void>> {
    const { cookie } = await signInStaff('owner');
    const call = async <T>(name: string, input: unknown): Promise<T> => {
      const answer = await staff.call(name, input, cookie);
      expect(answer.status, `${name}: ${JSON.stringify(answer.data)}`).toBe(200);
      return answer.data as T;
    };
    await call('tenants.close', { tenantId });
    const seen = await call<{ closedAt: string }>('tenants.get', { tenantId });
    return async () => {
      await call('tenants.reopen', {
        tenantId,
        expectedClosedAt: seen.closedAt,
        reason: 'They asked us to go on',
      });
      // A staff task sends what waited; the answer does not wait for it.
      await passesEnded();
    };
  }

  it('the publish whose event waited is reported once it is open again', async () => {
    const db = await tenant();
    await runReports(db);
    await publishField(db);
    const open = await closed(db);
    // The queue takes the pointer and passes the closed workspace over.
    expect(await runReports(db)).toEqual(['skipped']);
    expect(await rowOf(db)).toMatchObject({ version: 1 });
    await open();
    expect(await runReports(db)).toEqual(['done']);
    await expectRight(db, 2, 'erp_client');
  }, 60_000);

  it('an old row that no event puts right is refreshed with the next health refresh', async () => {
    const db = await tenant();
    await publishField(db);
    await runReports(db);
    await expectRight(db, 2, 'erp_client');
    await platform(
      `update platform.tenant_config_state set published_version = 1, pins = '[]'
        where tenant_id = $1::uuid`,
      [db.tenantId],
    );
    const open = await closed(db);
    expect(await refresh(db)).toEqual({ refreshed: 0, unreadable: 0 });
    expect(await rowOf(db)).toMatchObject({ version: 1, pins: [] });
    await open();
    expect(await runReports(db)).toEqual([]);
    expect(await refresh(db)).toEqual({ refreshed: 1, unreadable: 0 });
    await expectRight(db, 2, 'erp_admin');
  }, 60_000);
});
