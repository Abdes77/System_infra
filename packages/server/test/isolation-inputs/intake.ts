// Isolation inputs of the intake's procedures (TIMPS1S04; docs/design/part-40-core.md sections 4.3
// and 6): every procedure that takes an id swaps in B's, the project's and the run's each on its
// own, which must answer NOT_FOUND and change nothing. The world gives each tenant an open
// project of its owner with a finished run (`seedIntake`); before each call the project is put back
// as it was seeded, since the valid `remove` leaves it `removing`. The attack cases inside one
// workspace (`isolation/intake-cases`) call these entries too, as the owner and as colleagues.
import { newId } from '@erp/db/id';
import { seedIntake } from '../isolation/world.ts';
import type { IdKind, PrepareCall, ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

/** A's project as the world seeded it. */
const asSeeded = async (_call: PrepareCall, t: TenantIds): Promise<void> => {
  await seedIntake(t, t);
};

const PROJECT = { intakeProjectId: 'intakeProjectId' } as const;
const RUN = { ...PROJECT, intakeRunId: 'intakeRunId' } as const;

const entry = (
  input: (t: TenantIds) => Record<string, unknown>,
  swap: Partial<Record<IdKind, IdKind>>,
): ProcedureEntry => ({ input, swap, prepare: asSeeded });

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
  // Last: it leaves the project on its way out.
  'intake.projects.remove': entry((t) => ({ projectId: t.intakeProjectId }), PROJECT),
};
