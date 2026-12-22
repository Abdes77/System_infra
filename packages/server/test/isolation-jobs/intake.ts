// Isolation entry of the intake's jobs (docs/design/part-40-core.md sections 4.5 and 6; see
// README.md). `intake.collect` runs on its queued topic `job.intake.collect`, which names a run and
// nothing else it believes: A's event names a waiting run of A (the control: the job must take it up
// and end it), then waiting runs of B and C, alone and with their tenant's id and project beside
// them. The job reads the run, its project and its owner in the tenant it runs for only, so B's and
// C's runs stay queued. `isolation/intake-cases/collect.ts` attacks the same job inside a workspace.
import { newId } from '@erp/db/id';
import { asTableOwner, type IntakeHome, seedIntake } from '../isolation/world.ts';
import type { JobInputs } from './types.ts';

interface Waiting {
  projectId: string;
  runId: string;
}

/** One more project of the owner of `home`, whose collect waits for its job. */
async function waiting(home: IntakeHome): Promise<Waiting> {
  const ids = await seedIntake({ ...home, recordId: newId() });
  await asTableOwner(
    home.tenantId,
    `update tenant.intake_runs set state = 'queued', started_at = null, finished_at = null
      where id = $1::uuid`,
    [ids.intakeRunId],
  );
  return { projectId: ids.intakeProjectId, runId: ids.intakeRunId };
}

/** The waiting runs of this case, made in `setup` before B's and C's rows are read. */
let runs: { a: Waiting; b: Waiting; c: Waiting } | null = null;
const seeded = () => {
  if (!runs) throw new Error('intake.collect: the runs of the case were not made');
  return runs;
};

export const jobs: JobInputs = {
  'intake.collect': {
    setup: async ({ a, b, c }) => {
      runs = {
        a: await waiting(a),
        b: await waiting(b),
        c: await waiting({ ...c, sharedTypeId: b.sharedTypeId, recordId: newId() }),
      };
    },
    events: ({ b, c }) => {
      const topic = 'job.intake.collect';
      const { a: mine, b: ofB, c: ofC } = seeded();
      return [
        { topic, payload: { runId: mine.runId } },
        { topic, payload: { runId: ofB.runId } },
        { topic, payload: { ...ofB, tenantId: b.tenantId, userId: b.ownerId } },
        { topic, payload: { runId: ofC.runId } },
        { topic, payload: { ...ofC, tenantId: c.tenantId, userId: c.ownerId } },
      ];
    },
    produced: async ({ a }) => {
      const { runId, projectId } = seeded().a;
      const [run] = await asTableOwner(
        a.tenantId,
        'select to_jsonb(r) as row from tenant.intake_runs r where id = $1::uuid',
        [runId],
      );
      const { finished_at: finished } = (run?.row ?? {}) as { finished_at?: string | null };
      if (!finished) throw new Error(`intake.collect did not end A's run: ${JSON.stringify(run)}`);
      const project = await asTableOwner(
        a.tenantId,
        `select to_jsonb(p) as project, to_jsonb(s) as source, to_jsonb(f) as file
           from tenant.intake_projects p
           left join tenant.intake_sources s on s.project_id = p.id
           left join tenant.file_objects f on f.id = s.file_id
          where p.id = $1::uuid`,
        [projectId],
      );
      return { run, project };
    },
  },
};
