// Isolation entry of the intake's jobs (docs/design/part-40-core.md sections 4.5 and 6; see
// README.md). `intake.collect` runs on its queued topic `job.intake.collect`, which names a run and
// nothing else it believes: A's event names a waiting run of A (the control: the job must take it up
// and end it), then waiting runs of B and C, alone and with their tenant's id and project beside
// them. The job reads the run, its project and its owner in the tenant it runs for only, so B's and
// C's runs stay queued. `isolation/intake-cases/collect.ts` attacks the same job inside a workspace.
// `intake.propose` runs on `job.intake.propose` in the same way, with waiting runs of its kind: A's
// must end `done` with a plan saved (the control). `intake.undo` runs on `job.intake.undo`: each
// workspace has a finished load that made one record, and a waiting undo of it. A's record must be
// deleted (the control), B's and C's stay.
//
// `intake.sweep` runs on its topic `job.intake.sweep`, once with an empty payload (a schedule gives
// it none) and once each naming the removed project and the tenant of B and of C. A, B and C hold
// the same rows that are due, for every part of the sweep (`dueRows`): A's must be gone or ended
// after the run (the control), B's and C's stay as they are, and so do the bytes of their files.
import { AUDIT_LOG_SOURCE, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createRecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { objectStore } from '../../src/adapters/object-store.ts';
import { loadedRun } from '../intake/loaded-run.ts';
import { asTableOwner, type IntakeHome, type IntakeIds, seedIntake } from '../isolation/world.ts';
import type { JobEntry, JobInputs } from './types.ts';

interface Waiting {
  projectId: string;
  runId: string;
}

/** One more project of the owner of `home`, whose run of `kind` waits for its job. */
async function waiting(home: IntakeHome, kind: string): Promise<Waiting> {
  const ids = await seedIntake({ ...home, recordId: newId() });
  await asTableOwner(
    home.tenantId,
    `update tenant.intake_runs
        set kind = $2, state = 'queued', started_at = null, finished_at = null
      where id = $1::uuid`,
    [ids.intakeRunId, kind],
  );
  return { projectId: ids.intakeProjectId, runId: ids.intakeRunId };
}

/** A finished load of the owner of `home` that made one record, and an undo of it that waits. */
async function waitingUndo(home: IntakeHome): Promise<Waiting> {
  const { tenantId, ownerId, sharedTypeId: typeId } = home;
  const store = createRecordStore({
    db: getTenantDb(tenantId),
    schema: { types: [{ id: typeId, key: 'x_item', storage: 'json', fields: [] }] },
    policy: systemPolicy(),
    actor: { userId: ownerId, staffId: null, requestId: 'k1-intake-undo-job' },
  });
  const rows = [{ object: 'People', key: 'one', typeId, values: {} }];
  const load = await loadedRun({ tenantId, store, ownerId, plan: null, rows });
  const runId = newId();
  await asTableOwner(
    tenantId,
    `insert into tenant.intake_runs (tenant_id, id, project_id, kind, undoes_run_id)
     select tenant_id, $2::uuid, project_id, 'undo', id from tenant.intake_runs where id = $1::uuid`,
    [load.runId, runId],
  );
  return { projectId: load.projectId, runId };
}

/** What `intake.sweep` has to do in one workspace: the projects by what is due of them. */
interface DueRows {
  /** Nobody touched it for 40 days; its run ended then, with a settled ledger. */
  untouched: IntakeIds;
  removing: IntakeIds;
  /** A run that stands still since 9 days and was asked yesterday. */
  stuck: IntakeIds;
  paused: IntakeIds;
  /** An upload nobody completed, and a run that ended with a row nobody settled. */
  upload: IntakeIds;
  /** Its file was dropped, the bytes are still there. */
  dropped: IntakeIds;
  /** Its table is `stale`. */
  stale: IntakeIds;
  /** The project, its run and its source do not exist any more. */
  orphan: IntakeIds;
}

const OLD = `now() - interval '40 days'`;

async function dueRows(home: IntakeHome): Promise<DueRows> {
  const seed = () => seedIntake({ ...home, recordId: newId() });
  const rows: DueRows = {
    untouched: await seed(),
    removing: await seed(),
    stuck: await seed(),
    paused: await seed(),
    upload: await seed(),
    dropped: await seed(),
    stale: await seed(),
    orphan: await seed(),
  };
  const set = (table: string, id: string, what: string) =>
    asTableOwner(home.tenantId, `update tenant.${table} set ${what} where id = $1::uuid`, [id]);
  const drop = (table: string, id: string) =>
    asTableOwner(home.tenantId, `delete from tenant.${table} where id = $1::uuid`, [id]);

  for (const { intakeProjectId, intakeRunId, intakeFileId } of [rows.untouched, rows.removing]) {
    await set('intake_projects', intakeProjectId, `touched_at = ${OLD}`);
    await set('intake_runs', intakeRunId, `finished_at = ${OLD}, progress = '{"next": 3}'`);
    await set('file_objects', intakeFileId, `created_at = ${OLD}`);
    await asTableOwner(
      home.tenantId,
      `update tenant.intake_writes set state = 'written' where run_id = $1::uuid`,
      [intakeRunId],
    );
  }
  await set('intake_projects', rows.removing.intakeProjectId, `state = 'removing'`);
  await set(
    'intake_runs',
    rows.stuck.intakeRunId,
    `state = 'running', finished_at = null, asked_at = now() - interval '1 day',
     created_at = ${OLD}, started_at = ${OLD}, progress_at = now() - interval '9 days'`,
  );
  await set('intake_runs', rows.paused.intakeRunId, `state = 'paused', finished_at = null`);
  await set('intake_projects', rows.paused.intakeProjectId, `touched_at = ${OLD}`);
  await set('file_objects', rows.paused.intakeFileId, `created_at = ${OLD}`);
  await set(
    'intake_sources',
    rows.upload.intakeSourceId,
    `state = 'uploading', created_at = ${OLD}`,
  );
  await set('file_objects', rows.upload.intakeFileId, `status = 'uploading', created_at = ${OLD}`);
  await set('file_objects', rows.dropped.intakeFileId, `status = 'failed', created_at = ${OLD}`);
  await asTableOwner(
    home.tenantId,
    `update tenant.intake_objects set state = 'stale' where project_id = $1::uuid`,
    [rows.stale.intakeProjectId],
  );
  await set('file_objects', rows.orphan.intakeFileId, `created_at = ${OLD}`);
  await drop('intake_sources', rows.orphan.intakeSourceId);
  await drop('intake_runs', rows.orphan.intakeRunId);
  await drop('intake_projects', rows.orphan.intakeProjectId);
  return rows;
}

const FILES_GONE = ['untouched', 'removing', 'paused', 'upload', 'dropped', 'orphan'] as const;
const hasBytes = async (tenantId: string, { intakeFileId: fileId }: IntakeIds): Promise<boolean> =>
  (await objectStore()?.stat({ tenantId, fileId })) != null;

/** What is due in each workspace, made in `setup`. */
let due: { a: DueRows; b: DueRows; c: DueRows } | null = null;
const dueOf = () => {
  if (!due) throw new Error('intake.sweep: the rows of the case were not made');
  return due;
};

const sweep: JobInputs = {
  'intake.sweep': {
    setup: async ({ a, b, c }) => {
      due = {
        a: await dueRows(a),
        b: await dueRows(b),
        c: await dueRows({ ...c, sharedTypeId: b.sharedTypeId, recordId: newId() }),
      };
    },
    events: ({ b, c }) => {
      const topic = 'job.intake.sweep';
      const { b: ofB, c: ofC } = dueOf();
      return [
        { topic, payload: {} },
        { topic, payload: { projectId: ofB.removing.intakeProjectId, tenantId: b.tenantId } },
        { topic, payload: { projectId: ofC.removing.intakeProjectId, tenantId: c.tenantId } },
      ];
    },
    produced: async ({ a, b, c }) => {
      const { a: mine, b: ofB, c: ofC } = dueOf();
      const [left] = await asTableOwner(
        a.tenantId,
        `select (select count(*)::int from tenant.intake_rows
                  where project_id = any($1::uuid[])) as staged,
                (select count(*)::int from tenant.intake_writes
                  where run_id = any($2::uuid[])) as ledger,
                (select count(*)::int from tenant.intake_projects where id = $3::uuid) as removed,
                (select count(*)::int from tenant.intake_sources where id = $4::uuid) as uploads,
                (select count(*)::int from tenant.intake_writes
                  where run_id = $5::uuid and state = 'handed') as unsettled,
                (select jsonb_agg(state order by state) from tenant.intake_runs
                  where id = any($6::uuid[])) as ended`,
        [
          [mine.untouched, mine.removing, mine.paused, mine.stale, mine.orphan].map(
            (p) => p.intakeProjectId,
          ),
          [mine.untouched, mine.removing].map((p) => p.intakeRunId),
          mine.removing.intakeProjectId,
          mine.upload.intakeSourceId,
          mine.upload.intakeRunId,
          [mine.stuck, mine.paused].map((p) => p.intakeRunId),
        ],
      );
      const wanted = {
        staged: 0,
        ledger: 0,
        removed: 0,
        uploads: 0,
        unsettled: 0,
        ended: ['cancelled', 'failed'],
      };
      // The control: every part of the sweep did its work for A.
      if (JSON.stringify(left) !== JSON.stringify(wanted)) {
        throw new Error(`intake.sweep left of A: ${JSON.stringify(left)}`);
      }
      for (const name of FILES_GONE) {
        if (await hasBytes(a.tenantId, mine[name])) {
          throw new Error(`intake.sweep left the bytes of A's file of ${name}`);
        }
        if (!(await hasBytes(b.tenantId, ofB[name])) || !(await hasBytes(c.tenantId, ofC[name]))) {
          throw new Error(`intake.sweep removed the bytes of B's or C's file of ${name}`);
        }
      }
      return asTableOwner(
        a.tenantId,
        `select l.action, l.object_id, l.detail from ${AUDIT_LOG_SOURCE} l
          where l.action like 'intake.%'`,
      );
    },
  },
};

type RowOf = Record<string, unknown> | undefined;

/** The entry of a job that works on the runs of `kind`; `isDone` says whether it did its work for A. */
function runJob(
  name: string,
  kind: string,
  isDone: (run: RowOf, project: RowOf) => boolean,
  seed = (home: IntakeHome): Promise<Waiting> => waiting(home, kind),
): JobEntry {
  /** The waiting runs of this case, made in `setup` before B's and C's rows are read. */
  let runs: { a: Waiting; b: Waiting; c: Waiting } | null = null;
  const seeded = () => {
    if (!runs) throw new Error(`${name}: the runs of the case were not made`);
    return runs;
  };
  return {
    setup: async ({ a, b, c }) => {
      runs = {
        a: await seed(a),
        b: await seed(b),
        c: await seed({ ...c, sharedTypeId: b.sharedTypeId, recordId: newId() }),
      };
    },
    events: ({ b, c }) => {
      const topic = `job.${name}`;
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
      const project = await asTableOwner(
        a.tenantId,
        `select to_jsonb(p) as project, to_jsonb(s) as source, to_jsonb(f) as file
           from tenant.intake_projects p
           left join tenant.intake_sources s on s.project_id = p.id
           left join tenant.file_objects f on f.id = s.file_id
          where p.id = $1::uuid`,
        [projectId],
      );
      if (!isDone(run?.row as RowOf, project[0]?.project as RowOf)) {
        throw new Error(`${name} did not end A's run: ${JSON.stringify(run)}`);
      }
      return { run, project };
    },
  };
}

export const jobs: JobInputs = {
  ...sweep,
  'intake.collect': runJob('intake.collect', 'collect', (run) => Boolean(run?.finished_at)),
  'intake.propose': runJob(
    'intake.propose',
    'propose',
    (run, project) => run?.state === 'done' && project?.version === 1 && project.plan !== null,
  ),
  'intake.undo': runJob(
    'intake.undo',
    'undo',
    (run) => run?.state === 'done' && JSON.stringify(run.counts).includes('"removed":1'),
    waitingUndo,
  ),
};
