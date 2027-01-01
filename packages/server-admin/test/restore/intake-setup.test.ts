// The set-up of an import (`tenant.intake_setup`) after a tenant restore (TIMPCS08;
// docs/design/part-40-settings.md section 3 and P12; autobuild/archive/TIMPC/steps/DIFFERENCES.md D2, D3). Its row goes back
// together with the project, its plan and the configuration, each under a number that was never used. Three
// workspaces, restored to a moment before the proposal, to one between publishing and settling and to one
// after settling; all three had gone on since. Then their person goes on from what stands there: nothing
// is made twice, and the way back says no where it is not known any more. One capture (tag
// `admin-restore-setup`) holds the three moments.
import type { DraftOp } from '@erp/config';
import { commitVersion, getPublished } from '@erp/config/server';
import { getTenantDb, setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature } from '@erp/db/testing';
import { jobEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { signInAs, type TestSession } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IntakePlan } from '../../../intake/src/index.ts';
import { publishedConfig } from '../../../server/src/role-access.ts';
import {
  call,
  okOf,
  type Reply,
  refusalOf,
  sql,
  stageTables,
} from '../../../server/test/intake/support.ts';
import {
  registerTenantRestoreJob,
  setRestoreRuntime,
  TENANT_RESTORE_JOB,
} from '../../src/jobs/tenant-restore.ts';
import {
  type DryRunRequest,
  loadRestoreRun,
  type RealRunRequest,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';

const kit = restoreKit('admin-restore-setup');
const HOOK_MS = 240_000;
const CASE_MS = 120_000;
const TURNS_MS = 45_000;

// ---------- the workspaces ----------

const ID = { site: newId(), phase: newId(), owner: newId() };
const en = (text: string) => ({ en: text });
const YES = { allow: true };
const ALL = { read: YES, create: YES, update: YES, delete: YES };
const object = (id: string, kind: string, key: string, body: object) => ({
  id,
  kind,
  key,
  rev: 1,
  body,
});
const DOC = {
  schemaVersion: 1,
  objects: [
    object(ID.site, 'record_type', 'x_site', {
      name: en('Site'),
      pluralName: en('Sites'),
      storage: 'json',
    }),
    object(ID.phase, 'field', 'x_phase', {
      typeId: ID.site,
      type: 'choice',
      name: en('Phase'),
      order: 10,
      options: [{ id: 'ph_new', label: en('New') }],
    }),
    object(ID.owner, 'role', 'x_owner', {
      name: en('Owner'),
      grants: { customize: true },
      rules: { [ID.site]: ALL },
    }),
  ],
};
const TABLES = {
  boats: { Id: ['1'], Hull: ['1'] },
  sites: { Id: ['1'], Pier: ['1'], Phase: ['1'] },
};
const text = (column: string, key: string): IntakePlan['objects'][number]['fields'][number] => ({
  to: { newField: { key, type: 'text', label: column } },
  from: { column },
  transform: { kind: 'text' },
  onError: 'skip_value',
});
/** A new record type with a field, a new field and a new option. */
const PLAN: IntakePlan = {
  version: 1,
  objects: [
    {
      source: 'boats',
      target: { newType: { key: 'x_boat', label: 'Boat' } },
      match: { by: 'link' },
      fields: [text('Hull', 'x_hull')],
    },
    {
      source: 'sites',
      target: { typeKey: 'x_site' },
      match: { by: 'link' },
      fields: [
        text('Pier', 'x_pier'),
        {
          to: { fieldKey: 'x_phase' },
          from: { column: 'Phase' },
          transform: { kind: 'choice', map: { o: { newOption: 'Odd' } }, other: 'empty' },
          onError: 'skip_value',
        },
      ],
    },
  ],
};

type Moment = 'before the proposal' | 'published, not settled' | 'settled';
interface Case {
  tenant: RestoreTestTenant;
  session: TestSession;
  projectId: string;
}
const cases = {} as Record<Moment, Case>;
let staff: RestoreStaff;
let at: Date;

/** A workspace with the configuration `DOC`, and in it a project of its owner with the plan. */
async function makeCase(): Promise<Case> {
  const tenant = await seedRestoreTenant('s');
  const { tenantId, ownerId, ownerEmail, host } = tenant;
  const db = getTenantDb(tenantId);
  const system = { userId: null, staffId: null, requestId: 'restore-intake-setup' };
  const first = { source: 'provision' as const, expectedVersion: null, pins: [], doc: DOC };
  await commitVersion(db, system, first);
  for (const feature of ['intake.core', 'builder', 'tenant_restore']) {
    await grantTenantFeature(tenantId, feature);
  }
  await setUserRoles(db, system, ownerId, [ID.owner]);
  const session = await signInAs(ownerEmail, host);
  const made = await call(tenant, session, 'intake.projects.create', { name: 'Old system' });
  const { projectId } = okOf(made);
  await stageTables(tenant, projectId, TABLES);
  const plan = { projectId, expectedVersion: 0, plan: PLAN };
  okOf(await call(tenant, session, 'intake.plan.save', plan));
  return { tenant, session, projectId };
}

// ---------- the client ----------

/** The client's process: its role. */
async function asClient<T>(fn: () => Promise<T>): Promise<T> {
  setDbRole('client');
  try {
    return await fn();
  } finally {
    setDbRole('admin');
  }
}

/** The person's call; one of `intake.*` is on the project of the case. */
const ask = ({ tenant, session, projectId }: Case, path: string, input: object = {}) =>
  call(tenant, session, path, path.startsWith('intake.') ? { projectId, ...input } : input);
/** The set-up, or null: an answer of null comes in its envelope. */
const viewOf = async (one: Case): Promise<Reply['data']> => {
  const view = okOf(await ask(one, 'intake.setup.get'));
  return view.json === null ? null : view;
};
const planOf = async (one: Case): Promise<Reply['data']> => okOf(await ask(one, 'intake.plan.get'));

/** Proposes for the plan of now and publishes what is lacking; how many versions that made. */
async function publish(one: Case): Promise<number> {
  const { planVersion } = await planOf(one);
  const { revision } = okOf(await ask(one, 'intake.setup.propose', { planVersion }));
  const ops = okOf(await ask(one, 'intake.setup.ops', { expectedRevision: revision }));
  if (ops.state === 'nothing') return 0;
  expect(ops.state).toBe('ready');
  let { expectedRev } = ops;
  for (const batch of ops.batches as DraftOp[][]) {
    const applied = await ask(one, 'builder.draftApply', { expectedRev, ops: batch });
    expectedRev = okOf(applied).rev;
  }
  okOf(await ask(one, 'builder.publish', { baseVersion: ops.baseVersion, expectedRev }));
  return 1;
}
async function settle(one: Case): Promise<void> {
  const { revision } = await viewOf(one);
  okOf(await ask(one, 'intake.setup.settle', { expectedRevision: revision }));
  expect((await planOf(one)).needs).toEqual({ types: 0, fields: 0, options: 0 });
}
/** Takes the settled round back, in its two steps. */
async function takeBack(one: Case): Promise<void> {
  const { toVersion, expectedVersion } = (await viewOf(one)).undo;
  okOf(await ask(one, 'builder.rollback', { toVersion, expectedVersion }));
  const { revision, undo } = await viewOf(one);
  expect(undo.next).toBe('revert');
  okOf(await ask(one, 'intake.setup.revert', { expectedRevision: revision }));
}

const versionIn = async ({ tenant }: Case) =>
  (await getPublished(getTenantDb(tenant.tenantId)))?.version as number;

/** What stands under each of the names the set-up makes: one of each, however often it was made. */
async function madeIn({ tenant }: Case) {
  const live = (await publishedConfig(tenant.tenantId))?.effective.objects ?? [];
  const named = (name: string) =>
    live.filter(({ body }) => (body as { name?: { en: string } }).name?.en === name).length;
  const phase = live.find(({ id }) => id === ID.phase);
  const options = phase?.kind === 'field' ? (phase.body.options ?? []) : [];
  return {
    ...Object.fromEntries(['Boat', 'Hull', 'Pier'].map((name) => [name, named(name)])),
    Odd: options.filter(({ label }) => label.en === 'Odd').length,
  };
}
const EACH = { Boat: 1, Hull: 1, Pier: 1, Odd: 1 };
const NONE = { Boat: 0, Hull: 0, Pier: 0, Odd: 0 };
/** The way back is closed: the view says so, and `revert` finds the round still published. */
async function noWayBack(one: Case): Promise<void> {
  const { undo, revision } = await viewOf(one);
  expect(undo).toEqual({
    possible: false,
    toVersion: null,
    expectedVersion: null,
    next: null,
    reason: 'later_version',
  });
  const answer = await ask(one, 'intake.setup.revert', { expectedRevision: revision });
  expect(refusalOf(answer)).toBe('CONFLICT still_published');
  expect(await madeIn(one)).toEqual(EACH);
}

// ---------- the restore ----------

async function throughJob(tenantId: string, request: DryRunRequest | RealRunRequest) {
  const { runId } = await requestRun(request, staff.actor(), {
    source: kit.source,
    events: (id) => [jobEvent(TENANT_RESTORE_JOB, { runId: id })],
  });
  for (let waited = 0; waited < TURNS_MS; waited += 200) {
    await runJobsUntilIdle({ tenantIds: [tenantId] });
    const run = (await loadRestoreRun(runId)) as RestoreRun;
    if (['done', 'failed', 'needs_command'].includes(run.state)) return run;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('the run did not stop');
}

/** Restores the workspace of a case, signs its person in again and has the tables read again. */
async function restored(moment: Moment): Promise<Case> {
  const { tenant, projectId } = cases[moment];
  const { tenantId, subdomain, ownerEmail, host } = tenant;
  const dry = await throughJob(tenantId, { tenantId, at: at.toISOString(), reason: 'set-up test' });
  expect([dry.state, dry.errorCode]).toEqual(['done', null]);
  const run = await throughJob(tenantId, {
    previewRunId: dry.id,
    confirmSubdomain: subdomain,
    confirmAccessChanges: true,
  });
  expect([run.state, run.errorCode, run.dryRun]).toEqual(['done', null, false]);
  // A restore leaves every staged table `stale`; the next collect reads it again.
  await sql(tenant, `update tenant.intake_objects set state = 'ready' where tenant_id = $1::uuid`);
  return { tenant, projectId, session: await signInAs(ownerEmail, host) };
}

beforeAll(async () => {
  await kit.cleanUp();
  setDbRole('client');
  staff = await restoreStaffOwner();
  for (const moment of ['before the proposal', 'published, not settled', 'settled'] as const) {
    cases[moment] = await makeCase();
  }
  const { 'before the proposal': early, 'published, not settled': published, settled } = cases;
  expect(await publish(published)).toBe(1);
  expect(await publish(settled)).toBe(1);
  await settle(settled);

  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  await kit.capture(takenAt);

  // They went on: two were set up to the end, the third was taken back.
  expect(await publish(early)).toBe(1);
  await settle(early);
  await settle(published);
  await takeBack(settled);
  expect(await madeIn(settled)).toEqual(NONE);
  setRestoreRuntime({ source: kit.source });
  setDbRole('admin');
  resetJobs();
  registerTenantRestoreJob();
}, HOOK_MS);

afterAll(async () => {
  setRestoreRuntime({});
  setDbRole('client');
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('a set-up after a restore', () => {
  it(
    'to before the proposal: there is none, and the way begins anew',
    async () => {
      const one = await restored('before the proposal');
      await asClient(async () => {
        expect(await viewOf(one)).toBeNull();
        expect(await madeIn(one)).toEqual(NONE);
        const version = await versionIn(one);
        expect(await publish(one)).toBe(1);
        await settle(one);
        expect(await madeIn(one)).toEqual(EACH);
        // Its own round can be taken back, to what the restore published.
        expect((await viewOf(one)).undo).toEqual({
          possible: true,
          toVersion: version,
          expectedVersion: version + 1,
          next: 'rollback',
        });
        await takeBack(one);
        expect(await madeIn(one)).toEqual(NONE);
      });
    },
    CASE_MS,
  );

  it(
    'to between publishing and settling: proposed for another plan, and settled with what was published',
    async () => {
      const one = await restored('published, not settled');
      await asClient(async () => {
        const view = await viewOf(one);
        expect(view).toMatchObject({ state: 'proposed', current: false });
        expect(await madeIn(one)).toEqual(EACH);
        // What was proposed before the restore is not settled unseen.
        const old = await ask(one, 'intake.setup.settle', { expectedRevision: view.revision });
        expect(refusalOf(old)).toBe('CONFLICT version');
        // Nothing is published a second time.
        expect(await publish(one)).toBe(0);
        await settle(one);
        expect(await madeIn(one)).toEqual(EACH);
        // The version before the published one has all of it: none is known to go back to.
        await noWayBack(one);
      });
    },
    CASE_MS,
  );

  it(
    'to after settling: what was taken back since is there again, and the way back is closed',
    async () => {
      const one = await restored('settled');
      await asClient(async () => {
        expect(await viewOf(one)).toMatchObject({ state: 'settled', current: false });
        const { plan, needs } = await planOf(one);
        expect(plan.objects[0].target).toEqual({ typeKey: 'x_boat' });
        expect(needs).toEqual({ types: 0, fields: 0, options: 0 });
        await noWayBack(one);
      });
    },
    CASE_MS,
  );
});
