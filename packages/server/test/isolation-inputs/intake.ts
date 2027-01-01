// Isolation inputs of the intake's procedures (TIMPS1S04; docs/design/part-40-core.md sections 4.3
// and 6): every procedure that takes an id swaps in B's, the project's and the run's each on its
// own, which must answer NOT_FOUND and change nothing. The world gives each tenant an open
// project of its owner with a finished run (`seedIntake`); before each call the project is put back
// as it was seeded, since the valid `remove` leaves it `removing`. The attack cases inside one
// workspace (`isolation/intake-cases`) call these entries too, as the owner and as colleagues.
import { newId } from '@erp/db/id';
import { asTableOwner, seedIntake } from '../isolation/world.ts';
import type { IdKind, PrepareCall, ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

/** A's project as the world seeded it. */
const asSeeded = async (_call: PrepareCall, t: TenantIds): Promise<void> => {
  await seedIntake(t, t);
};

/** As seeded, but the file of A was sent and not completed yet: its bytes are in the store. */
const sent = async (call: PrepareCall, t: TenantIds): Promise<void> => {
  await asSeeded(call, t);
  for (const [table, id] of [
    ['intake_sources set state', t.intakeSourceId],
    ['file_objects set status', t.intakeFileId],
  ]) {
    await asTableOwner(t.tenantId, `update tenant.${table} = 'uploading' where id = $1::uuid`, [
      id,
    ]);
  }
};

/** As seeded, with a plan that needs a field: what a proposal of the set-up is made for. */
const planned = async (call: PrepareCall, t: TenantIds): Promise<void> => {
  await asSeeded(call, t);
  const plan = {
    version: 1,
    objects: [
      {
        source: t.intakeObjectKey,
        target: { typeKey: 'x_item' },
        match: { by: 'link' },
        fields: [
          {
            to: { newField: { key: 'x_nick', type: 'text', label: `${t.subdomain} nick` } },
            from: { column: 'Name' },
            transform: { kind: 'text' },
            onError: 'skip_value',
          },
        ],
      },
    ],
  };
  await asTableOwner(
    t.tenantId,
    'update tenant.intake_projects set plan = $2::jsonb where id = $1::uuid',
    [t.intakeProjectId, JSON.stringify(plan)],
  );
};

/** A proposal of A for that plan, with a revision the input can name. */
const proposed = async (call: PrepareCall, t: TenantIds): Promise<void> => {
  await planned(call, t);
  const { status } = await call('intake.setup.propose', {
    projectId: t.intakeProjectId,
    planVersion: 0,
  });
  if (status !== 200) throw new Error(`intake.setup.propose was answered ${status}`);
  await asTableOwner(
    t.tenantId,
    'update tenant.intake_setup set revision = project_id where project_id = $1::uuid',
    [t.intakeProjectId],
  );
};

/** The same with its one item left out: it needs nothing published, so it can be settled. */
const leftOut = async (call: PrepareCall, t: TenantIds): Promise<void> => {
  await proposed(call, t);
  await asTableOwner(
    t.tenantId,
    `update tenant.intake_setup set items = jsonb_set(items, '{0,choice}', '"leave"') where project_id = $1::uuid`,
    [t.intakeProjectId],
  );
};

/** The same settled: nothing was made, so nothing stands in the way of taking it back. */
const settledOnce = async (call: PrepareCall, t: TenantIds): Promise<void> => {
  await leftOut(call, t);
  const { status } = await call('intake.setup.settle', {
    projectId: t.intakeProjectId,
    expectedRevision: t.intakeProjectId,
  });
  if (status !== 200) throw new Error(`intake.setup.settle was answered ${status}`);
  await asTableOwner(
    t.tenantId,
    'update tenant.intake_setup set revision = project_id where project_id = $1::uuid',
    [t.intakeProjectId],
  );
};

/** The plan of the seeded table. */
const PLAN = (t: TenantIds) => ({
  version: 1,
  objects: [
    {
      source: t.intakeObjectKey,
      target: { typeKey: 'x_item' },
      match: { by: 'link' },
      fields: [
        {
          to: { fieldKey: 'x_name' },
          from: { column: 'Name' },
          transform: { kind: 'text' },
          onError: 'skip_value',
        },
      ],
    },
  ],
});

/** As seeded, with a plan of version 1. */
const withPlan = async (call: PrepareCall, t: TenantIds): Promise<void> => {
  await asSeeded(call, t);
  await asTableOwner(
    t.tenantId,
    'update tenant.intake_projects set plan = $2::jsonb, version = 1 where id = $1::uuid',
    [t.intakeProjectId, JSON.stringify(PLAN(t))],
  );
};
/** With a plan and the preview of it: the one row, which has a link, is an update. */
const previewed = async (call: PrepareCall, t: TenantIds): Promise<void> => {
  await withPlan(call, t);
  await asTableOwner(
    t.tenantId,
    `with run as (
       insert into tenant.intake_runs
         (tenant_id, id, project_id, kind, state, plan_version, counts, started_at, finished_at)
       values ($1::uuid, $3::uuid, $2::uuid, 'preview', 'done', 1, $4::jsonb, now(), now())),
     judged as (
       update tenant.intake_rows
          set source_key = 'i:1', outcome = 'update', record_id = $5::uuid
        where project_id = $2::uuid)
     update tenant.intake_projects set preview_run_id = $3::uuid where id = $2::uuid`,
    [
      t.tenantId,
      t.intakeProjectId,
      newId(),
      JSON.stringify({ objects: { [t.intakeObjectKey]: { rows: 1, update: 1 } } }),
      t.recordId,
    ],
  );
};
/** The preview of `previewed` is the seeded run, so that the run's id is one to swap. */
const loadable = async (call: PrepareCall, t: TenantIds): Promise<void> => {
  await previewed(call, t);
  await asTableOwner(
    t.tenantId,
    `with gone as (
       delete from tenant.intake_runs where project_id = $1::uuid and id <> $2::uuid
       returning plan_version, counts),
     shown as (
       update tenant.intake_runs r
          set kind = 'preview', plan_version = gone.plan_version, counts = gone.counts
         from gone where r.id = $2::uuid)
     update tenant.intake_projects set preview_run_id = $2::uuid where id = $1::uuid`,
    [t.intakeProjectId, t.intakeRunId],
  );
};
/** The seeded run is a load that ended before it came to the one row, which is a skipped one then. */
const loaded = async (call: PrepareCall, t: TenantIds): Promise<void> => {
  await withPlan(call, t);
  await asTableOwner(
    t.tenantId,
    `update tenant.intake_runs set kind = 'load', plan_version = 1, plan = $2::jsonb
      where id = $1::uuid`,
    [t.intakeRunId, JSON.stringify(PLAN(t))],
  );
};

const PROJECT = { intakeProjectId: 'intakeProjectId' } as const;
const RUN = { ...PROJECT, intakeRunId: 'intakeRunId' } as const;

const entry = (
  input: (t: TenantIds) => Record<string, unknown>,
  swap: Partial<Record<IdKind, IdKind>>,
): ProcedureEntry => ({ input, swap, prepare: asSeeded });

const SOURCE = { ...PROJECT, intakeSourceId: 'intakeSourceId' } as const;
const bySource = (t: TenantIds) => ({ projectId: t.intakeProjectId, sourceId: t.intakeSourceId });
const byRun = (t: TenantIds) => ({ projectId: t.intakeProjectId, runId: t.intakeRunId });

export const procedures: ProcedureInputs = {
  'intake.projects.create': {
    input: (t) => ({ name: `${t.subdomain} added ${newId().slice(-6)}` }),
    swap: {},
  },
  'intake.projects.list': { input: () => ({}), swap: {} },
  'intake.projects.get': entry((t) => ({ projectId: t.intakeProjectId }), PROJECT),
  'intake.projects.update': entry(
    (t) => ({
      projectId: t.intakeProjectId,
      name: `${t.subdomain} renamed`,
      options: { defaultCountry: 'SE' },
    }),
    PROJECT,
  ),
  'intake.runs.get': entry(byRun, RUN),
  // The seeded run is finished: it is answered as it is.
  'intake.runs.cancel': entry(byRun, RUN),
  'intake.files.start': entry(
    (t) => ({ projectId: t.intakeProjectId, name: 'more.csv', size: 5, sha256: 'a'.repeat(64) }),
    PROJECT,
  ),
  'intake.files.complete': { ...entry(bySource, SOURCE), prepare: sent },
  'intake.files.remove': entry(bySource, SOURCE),
  // The seeded run is finished and the seeded file is uploaded: a new run starts.
  'intake.collect.start': entry((t) => ({ projectId: t.intakeProjectId }), PROJECT),
  // The seeded table is `ready`.
  'intake.tables.get': entry(
    (t) => ({ projectId: t.intakeProjectId, object: t.intakeObjectKey, rows: 5 }),
    PROJECT,
  ),
  'intake.plan.get': entry((t) => ({ projectId: t.intakeProjectId }), PROJECT),
  // The seeded project has no plan and no active run, and its table is `ready`: a new run starts. The
  // form with `goOn` needs a proposed plan; whose project it takes is in `intake/propose.test.ts`.
  'intake.plan.propose': entry(
    (t) => ({ projectId: t.intakeProjectId, expectedVersion: 0 }),
    PROJECT,
  ),
  // The seeded project has no plan; the seeded table has the column `Name`.
  'intake.plan.save': entry(
    (t) => ({
      projectId: t.intakeProjectId,
      expectedVersion: 0,
      checked: [{ table: t.intakeObjectKey, column: 'Name' }],
      plan: PLAN(t),
    }),
    PROJECT,
  ),
  // The seeded project has a set-up already.
  'intake.setup.get': entry((t) => ({ projectId: t.intakeProjectId }), PROJECT),
  'intake.setup.propose': {
    ...entry((t) => ({ projectId: t.intakeProjectId, planVersion: 0 }), PROJECT),
    prepare: planned,
  },
  'intake.setup.save': {
    ...entry(
      (t) => ({
        projectId: t.intakeProjectId,
        expectedRevision: t.intakeProjectId,
        choices: [],
        look: { appName: `${t.subdomain} shown` },
      }),
      PROJECT,
    ),
    prepare: proposed,
  },
  'intake.setup.ops': {
    ...entry(
      (t) => ({ projectId: t.intakeProjectId, expectedRevision: t.intakeProjectId }),
      PROJECT,
    ),
    prepare: proposed,
  },
  'intake.setup.settle': {
    ...entry(
      (t) => ({ projectId: t.intakeProjectId, expectedRevision: t.intakeProjectId }),
      PROJECT,
    ),
    prepare: leftOut,
  },
  'intake.setup.revert': {
    ...entry(
      (t) => ({ projectId: t.intakeProjectId, expectedRevision: t.intakeProjectId }),
      PROJECT,
    ),
    prepare: settledOnce,
  },
  'intake.preview.start': {
    ...entry((t) => ({ projectId: t.intakeProjectId, planVersion: 1 }), PROJECT),
    prepare: withPlan,
  },
  'intake.preview.get': {
    ...entry((t) => ({ projectId: t.intakeProjectId, object: t.intakeObjectKey }), PROJECT),
    prepare: previewed,
  },
  // The row is an update, and nobody reads the column `Id`: both are agreed to.
  'intake.load.start': {
    ...entry(
      (t) => ({
        projectId: t.intakeProjectId,
        previewRunId: t.intakeRunId,
        confirm: {
          updates: [t.intakeObjectKey],
          leaveOut: false,
          unusedColumns: [{ object: t.intakeObjectKey, column: 'Id' }],
          unusedTables: [],
        },
      }),
      RUN,
    ),
    prepare: loadable,
  },
  'intake.report.get': { ...entry(byRun, RUN), prepare: loaded },
  'intake.report.skipped': { ...entry(byRun, RUN), prepare: loaded },
  // Last: it leaves the project on its way out.
  'intake.projects.remove': entry((t) => ({ projectId: t.intakeProjectId }), PROJECT),
};
