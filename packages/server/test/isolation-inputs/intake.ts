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

/**
 * As seeded, but the finished run is a load with a written row in its ledger. The row names a record
 * that stands nowhere: a job that came to the undo later must not take the world's own record.
 */
const loaded = async (call: PrepareCall, t: TenantIds): Promise<void> => {
  await asSeeded(call, t);
  await asTableOwner(
    t.tenantId,
    `update tenant.intake_runs set kind = 'load' where id = $1::uuid`,
    [t.intakeRunId],
  );
  await asTableOwner(
    t.tenantId,
    `update tenant.intake_writes
        set state = 'written', action = 'create', written_version = 1, record_id = $2::uuid
      where run_id = $1::uuid`,
    [t.intakeRunId, newId()],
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
      plan: {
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
      },
    }),
    PROJECT,
  ),
  'intake.undo.start': { ...entry(byRun, RUN), prepare: loaded },
  'intake.undo.kept': { ...entry(byRun, RUN), prepare: loaded },
  // Last: it leaves the project on its way out.
  'intake.projects.remove': entry((t) => ({ projectId: t.intakeProjectId }), PROJECT),
};
