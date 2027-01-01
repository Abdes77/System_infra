// Isolation entry of the intake's jobs (docs/design/part-40-core.md sections 4.5 and 6; see
// README.md). `intake.collect` runs on its queued topic `job.intake.collect`, which names a run and
// nothing else it believes: A's event names a waiting run of A (the control: the job must take it up
// and end it), then waiting runs of B and C, alone and with their tenant's id and project beside
// them. The job reads the run, its project and its owner in the tenant it runs for only, so B's and
// C's runs stay queued. `isolation/intake-cases/collect.ts` attacks the same job inside a workspace.
// `intake.propose` runs on `job.intake.propose` in the same way, with waiting runs of its kind: A's
// must end `done` with a plan saved (the control). So does `intake.preview` on `job.intake.preview`: A's
// project has a plan for its table and must end with that run as its preview.
//
// `intake.load` runs on `job.intake.load` in the same way, with waiting loads whose one row is to become
// a new record: A's must be written by a batch of its own (the control). It is also woken by the end of
// any import of the workspace, on the three topics of `records.import`: those events name the batch of
// B's and of C's load, which must not move.
//
// `intake.sweep` runs on its topic `job.intake.sweep`, once with an empty payload (a schedule gives
// it none) and once each naming the removed project and the tenant of B and of C. A, B and C hold
// the same rows that are due, for every part of the sweep (`dueRows`): A's must be gone or ended
// after the run (the control), B's and C's stay as they are, and so do the bytes of their files.
import { AUDIT_LOG_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { objectStore } from '../../src/adapters/object-store.ts';
import { asTableOwner, type IntakeHome, type IntakeIds, seedIntake } from '../isolation/world.ts';
import type { JobCaseEvent, JobEntry, JobInputs } from './types.ts';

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

/** A run of a preview that waits, with the plan it is of: the table's column `Name` as a text. */
async function waitingPreview(home: IntakeHome): Promise<Waiting> {
  const ids = await waiting(home, 'preview');
  await asTableOwner(
    home.tenantId,
    `update tenant.intake_projects p
        set version = 1, plan = jsonb_build_object('version', 1, 'objects', jsonb_build_array(
              jsonb_build_object('source', o.object_key, 'target', '{"typeKey": "x_item"}'::jsonb,
                'sourceId', 'Id', 'match', '{"by": "link"}'::jsonb, 'fields', $2::jsonb)))
       from tenant.intake_objects o
      where p.id = $1::uuid and o.tenant_id = p.tenant_id and o.project_id = p.id`,
    [
      ids.projectId,
      JSON.stringify([
        {
          to: { fieldKey: 'x_name' },
          from: { column: 'Name' },
          transform: { kind: 'text' },
          onError: 'skip_value',
        },
      ]),
    ],
  );
  return ids;
}

/** The batch each waiting load of B and C stands at, by its run. */
const batches = new Map<string, string>();
/** A load that waits, with its copy of the plan and its mark; its row is previewed as a new record. */
async function waitingLoad(home: IntakeHome): Promise<Waiting> {
  const ids = await waitingPreview(home);
  const batch = newId();
  batches.set(ids.runId, batch);
  await asTableOwner(
    home.tenantId,
    `with row as (
       update tenant.intake_rows
          set source_key = 'i:new', outcome = 'create', reason = null, result = null, issues = '[]',
              record_id = $3::uuid
        where project_id = $1::uuid)
     update tenant.intake_runs r
        set kind = 'load', plan = p.plan, plan_version = p.version, counts = '{}',
            cursor = '{"mark": {"options": {}, "collectRunId": null}}'
       from tenant.intake_projects p
      where p.id = $1::uuid and r.id = $2::uuid and r.tenant_id = p.tenant_id`,
    [ids.projectId, ids.runId, newId()],
  );
  // What the ledger held was of the run as it was seeded.
  await asTableOwner(home.tenantId, 'delete from tenant.intake_writes where run_id = $1::uuid', [
    ids.runId,
  ]);
  return ids;
}
/** The same for B and C, at work with a batch: the event that names it is of their workspace only. */
async function loadAtWork(home: IntakeHome): Promise<Waiting> {
  const ids = await waitingLoad(home);
  await asTableOwner(
    home.tenantId,
    'update tenant.intake_runs set batch_import_id = $2::uuid where id = $1::uuid',
    [ids.runId, batches.get(ids.runId)],
  );
  return ids;
}
const IMPORT_ENDS = ['done', 'fail', 'cancel'].map((end) => `records.import.${end}`);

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
  make: (home: IntakeHome) => Promise<Waiting> = (home) => waiting(home, kind),
  /** The runs of B and C, and further events that name them. */
  others: {
    make?: (home: IntakeHome) => Promise<Waiting>;
    events?: (theirs: Waiting) => JobCaseEvent[];
  } = {},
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
        a: await make(a),
        b: await (others.make ?? make)(b),
        c: await (others.make ?? make)({ ...c, sharedTypeId: b.sharedTypeId, recordId: newId() }),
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
        ...[ofB, ofC].flatMap((theirs) => others.events?.(theirs) ?? []),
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
  'intake.load': runJob(
    'intake.load',
    'load',
    (run) => {
      const { objects } = (run?.counts ?? {}) as { objects?: Record<string, { created: number }> };
      return (
        run?.state === 'done' && Object.values(objects ?? {}).some(({ created }) => created === 1)
      );
    },
    waitingLoad,
    {
      make: loadAtWork,
      events: ({ runId }) =>
        IMPORT_ENDS.map((topic) => ({
          topic,
          payload: { importId: batches.get(runId) ?? null, status: 'done' },
        })),
    },
  ),
  'intake.preview': runJob(
    'intake.preview',
    'preview',
    (run, project) => run?.state === 'done' && project?.preview_run_id === run.id,
    waitingPreview,
  ),
  'intake.propose': runJob(
    'intake.propose',
    'propose',
    (run, project) => run?.state === 'done' && project?.version === 1 && project.plan !== null,
  ),
};
