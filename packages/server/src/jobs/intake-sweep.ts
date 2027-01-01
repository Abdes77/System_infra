// The job `intake.sweep` (docs/design/part-40-core.md C20, 5.4 and 5.7; autobuild/SPEC.md Q40.111):
// once a day per workspace, and when a project is removed, what the intake no longer needs goes.
// The parts, in the order they run:
//
//   1. runs       a run that stands still gets its event again, and ends when that did not help; a
//                 pause nobody ends is cancelled; what ended runs wrote is settled (`settleRun`), a
//                 load before the sweep ends it. A load whose import is at work is left alone, but
//                 for one without `records.csv`: its import does not go on and never wakes it, so
//                 the load gets its event and ends itself as `imports_off`. The commit that ends a load
//                 here closes it and tells its person (`closeLoad`, `loadNotice`), as its job does; one
//                 that ended before its rows were settled is closed after them
//                 For an account that is not open nothing is sent, but a run of a project nobody
//                 touched for 30 days ends, else parts 3 and 6 would never come to the project
//   2. uploads    uploads never completed, files no source names, bytes of dropped files
//   3. staging    of projects nobody touched for 30 days, and of removed ones
//   4. stale      what stands in `stale` tables, and staging of projects that do not exist
//   5. ledger     30 days after the run finished, never sooner: a waiting `record.*` event still
//                 asks the import mark, and an undo still reads it
//   6. removed    projects, once their ledger is empty
//
// - It runs under `core`, so that a workspace that lost the module is cleaned too. The event is a
//   hint only: nothing of it is read, and every statement names the tenant of the run.
// - Each commit takes the project's row first, as every writer of the intake, and asks again under
//   that lock whether the work is still due: a project somebody touched meanwhile is left. What
//   finds nothing to do is rolled back, so a run with nothing due writes nothing.
// - Cleaning is no use of a project: `touched_at`, from which its days count, stays as it is.
// - A slice ends after its first commit past `sliceMs`; `again` then goes on where the rows say.
// - Audit entries hold numbers only; events hold ids, codes and numbers.
import type { JsonObject, OutboxEvent, SqlRunner, TenantWriteTx } from '@erp/db';
import {
  defineJob,
  defineSchedule,
  type JobContext,
  type JobResult,
  jobByName,
  jobEvent,
} from '@erp/jobs';
import { objectStore } from '../adapters/object-store.ts';
import { commitInSlice } from '../intake/collect.ts';
import {
  closeLoad,
  LEDGER_TOLD,
  loadNotice,
  type UnclosedLoad,
  unclosedLoads,
} from '../intake/report.ts';
import { settleRun } from '../intake/settle.ts';
import {
  COUNTS_AT_END,
  change,
  deleteRows,
  ENDING,
  EVENT_DROPPED,
  endingOf,
  projectChanged,
  RUN_JOBS,
  type RunEnd,
  type RunKind,
  type RunState,
  runChanged,
  SWEEP_JOB,
  type SweptTable,
} from '../intake/store.ts';
import { dropSourceFile, removeSourceBytes, SOURCE_FILE_KIND } from '../intake/uploads.ts';
import { SLICE_MS } from '../limits/bulk.ts';
import { importsOn } from './intake-load.ts';
import { accountNow } from './intake-run.ts';

/** Once a day per workspace. */
export const INTAKE_SWEEP_EVERY_SECONDS = 86_400;
/** The most rows one transaction deletes. */
export const SWEEP_ROWS = 20_000;
/** How long after its end an import that was cut off may still write a row (`settleEnded`). */
export const IMPORT_SETTLES_SECONDS = 300;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** How long what nobody uses is kept: staging and an active run by `touched_at`, a ledger by its run. */
const KEPT = 30 * DAY;
/** Projects, runs or files read at a time. */
const PAGE = 100;

export interface IntakeSweepOptions {
  /** The time in milliseconds, from which every age and the slice are measured; default `Date.now`. */
  clock?: () => number;
  /** The work of one run in milliseconds; default `SLICE_MS`. */
  sliceMs?: number;
}

/** One run of the sweep. */
interface Sweep {
  ctx: JobContext;
  /** The time of the run less `ms`, as a parameter. */
  ago: (ms: number) => string;
  /** Whether the time of the slice is over. */
  timeUp: () => boolean;
  /** Whether this run has written something: without that, `again` might go on for ever. */
  worked: boolean;
  /** Whether rows are left that can be settled only in some minutes. */
  waiting: boolean;
}

/** A part of the sweep: true when nothing of it is left, false when the slice ended first. */
type Part = (s: Sweep) => Promise<boolean>;

const sliceOver = (s: Sweep): boolean => s.ctx.signal.aborted || (s.worked && s.timeUp());

// ---------- reading what is due, and writing ----------

type Tx = SqlRunner & { tenantId: string };

/**
 * Hands every row `due` answers to `work`, each once, in pages in the order of their `id`. `work`
 * answers whether it is through with the row.
 */
async function each<R extends { id: string }>(
  s: Sweep,
  due: (tx: Tx, after: string) => Promise<R[]>,
  work: (row: R) => Promise<boolean>,
): Promise<boolean> {
  let after = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    const rows = await s.ctx.db.read((tx) => due(tx, after));
    for (const row of rows) {
      if (sliceOver(s) || !(await work(row))) return false;
      after = row.id;
    }
    if (rows.length < PAGE) return true;
  }
}

/** Calls `step` until it answers that nothing more is left. */
async function repeat(s: Sweep, step: () => Promise<boolean>): Promise<boolean> {
  while (await step()) if (sliceOver(s)) return false;
  return true;
}

/** Thrown inside a change that found nothing to do: nothing is written, no audit entry either. */
class NothingDue extends Error {}

type Counts = Record<string, number>;

/** One commit of the sweep: `apply` answers what it did, all zero when nothing was due any more. */
async function sweepCommit<C extends Counts>(
  s: Sweep,
  what: { action: string; kind: 'project' | 'run' | 'file'; id: string },
  apply: (tx: TenantWriteTx) => Promise<C>,
  events: (counts: C) => OutboxEvent[],
): Promise<C | null> {
  try {
    const counts = await commitInSlice(s.ctx, {
      ...change(s.ctx.actor, what.action, what.kind, what.id),
      authorize: async () => {},
      apply: async (tx) => {
        const done = await apply(tx);
        if (Object.values(done).every((n) => n === 0)) throw new NothingDue();
        return done;
      },
      audit: (done) => ({ ...done }),
      events,
    });
    s.worked = true;
    return counts;
  } catch (error) {
    if (error instanceof NothingDue) return null;
    throw error;
  }
}

/** Locks the project; false when it does not exist or `where` (over `p`) no longer holds. */
const lockProject = async (
  tx: TenantWriteTx,
  projectId: string,
  where = 'true',
  params: unknown[] = [],
): Promise<boolean> => {
  await tx.query(
    'select 1 from tenant.intake_projects where tenant_id = $1::uuid and id = $2::uuid for update',
    [tx.tenantId, projectId],
  );
  // A statement of its own: it sees what the holder of the lock before committed in other tables.
  const rows = await tx.query(
    `select 1 from tenant.intake_projects p
      where p.tenant_id = $1::uuid and p.id = $2::uuid and (${where})`,
    [tx.tenantId, projectId, ...params],
  );
  return rows.length > 0;
};

// ---------- 1. runs ----------

const ACTIVE = `('queued', 'running', 'paused')`;
/** The import `i` is over, or gone. */
const IMPORT_OVER = `(i.id is null or i.status not in ('queued', 'running'))`;

/** A run the sweep may end, as it is now. */
type DueRun = {
  id: string;
  projectId: string;
  kind: RunKind;
  state: RunState;
  /** The end a load was already on its way to (`ENDING`). */
  ending: JsonObject | null;
};
const DUE_RUN = `r.id::text as id, r.project_id::text as "projectId", r.kind, r.state,
    r.cursor->'${ENDING}' as ending`;

type StuckRun = DueRun & {
  cancelled: boolean;
  /** 8 days without progress. */
  spent: boolean;
  /** The sweep of the day before sent its event, and the run has not moved since. */
  asked: boolean;
  /** Its import is not over: only while the imports of the workspace are switched off. */
  importing: boolean;
};

/**
 * Runs that have not moved for an hour, and were not asked within the hour, and at once those whose
 * event was dropped for the account (`noteDropped`); not those whose import is still at work, unless
 * the imports are switched off (`$6`). `$3` is an hour ago, `$4` 8 days, `$5` 2 days.
 */
const STUCK = `select ${DUE_RUN},
    r.cancel_requested as cancelled, m.moved < $4::timestamptz as spent,
    coalesce(r.asked_at >= $5::timestamptz, false) as asked, not ${IMPORT_OVER} as importing
  from tenant.intake_runs r
  cross join lateral (select greatest(r.created_at, r.started_at, r.progress_at) as moved) m
  left join tenant.imports i on i.tenant_id = r.tenant_id and i.id = r.batch_import_id
 where r.tenant_id = $1::uuid and r.state in ('queued', 'running')
   and (m.moved < $3::timestamptz or r.asked_at = ${EVENT_DROPPED})
   and (r.asked_at is null or r.asked_at < $3::timestamptz) and (${IMPORT_OVER} or $6::boolean)`;

/** A run that stood still too long fails as `stalled`. */
const endAs = (state: 'cancelled' | 'failed'): RunEnd =>
  state === 'failed' ? { state, code: 'stalled' } : { state };

/** Ends a run as the sweep does: no use of the project, so `touched_at` stays. */
const endRun = (tx: TenantWriteTx, runId: string, end: RunEnd, now: string) =>
  tx.query(
    `update tenant.intake_runs
        set state = $3, error_code = $4, finished_at = $5::timestamptz, asked_at = null,
            counts = ${COUNTS_AT_END}
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, runId, end.state, end.state === 'failed' ? end.code : null, now],
  );

/**
 * Settles what is over of a run, 1,000 rows a commit. `waits`: an import may still write, and the
 * sweep comes back for it in some minutes. `later`: the slice ended first.
 */
async function settle(s: Sweep, runId: string): Promise<'settled' | 'waits' | 'later'> {
  for (;;) {
    const { done, written, refused } = await settleRun(s.ctx.db, s.ctx.actor, runId, {
      sliceMs: 0,
    });
    if (written + refused > 0) s.worked = true;
    if (done) return 'settled';
    if (written + refused === 0) {
      s.waiting = true;
      return 'waits';
    }
    if (sliceOver(s)) return 'later';
  }
}

/**
 * Settles a load the sweep is about to end, so that no staging goes and no preview begins before its
 * links are there; `isDue` asks again, with the project locked, whether it still is to end, and so
 * whether its import is over. The end stands in its cursor first: a turn that comes in between ends
 * the load too, instead of writing rows that were refused. `progress_at` stays: this is no progress.
 * `left`: it is not due any more.
 */
async function settleLoad(
  s: Sweep,
  run: DueRun,
  end: RunEnd,
  isDue: (tx: TenantWriteTx) => Promise<boolean>,
): Promise<'settled' | 'waits' | 'later' | 'left'> {
  let due = false;
  await sweepCommit(
    s,
    { action: 'run.stop', kind: 'run', id: run.id },
    async (tx) => {
      await lockProject(tx, run.projectId);
      due = await isDue(tx);
      if (!due) return { runs: 0 };
      const marked = await tx.query(
        `update tenant.intake_runs set cursor = cursor || jsonb_build_object($3::text, $4::jsonb)
          where tenant_id = $1::uuid and id = $2::uuid and not cursor ? $3::text returning 1`,
        [tx.tenantId, run.id, ENDING, JSON.stringify(end)],
      );
      return { runs: marked.length };
    },
    () => [runChanged(run.projectId, run.id, run.state)],
  );
  return due ? settle(s, run.id) : 'left';
}

/**
 * Ends `run` as `end` when `isDue` still says so, a load once it is settled (`settleLoad`), and as
 * what it was already ending for, unless it is cancelled. Answers whether the sweep is through with
 * it, as `each` asks.
 */
async function settleAndEnd(
  s: Sweep,
  run: DueRun,
  due: RunEnd,
  isDue: (tx: TenantWriteTx) => Promise<boolean>,
): Promise<boolean> {
  let end = due;
  if (run.kind === 'load') {
    if (due.state !== 'cancelled') end = endingOf({ [ENDING]: run.ending }) ?? due;
    const settled = await settleLoad(s, run, end, isDue);
    if (settled !== 'settled') return settled !== 'later';
  }
  await sweepCommit(
    s,
    { action: 'run.end', kind: 'run', id: run.id },
    async (tx) => {
      await lockProject(tx, run.projectId);
      if (!(await isDue(tx))) return { runs: 0 };
      const { id, projectId } = run;
      if (run.kind === 'load') await closeLoad(tx, { projectId, runId: id });
      await endRun(tx, id, end, s.ago(0));
      if (run.kind === 'load') await loadNotice(tx, { id, projectId, state: end.state });
      return { runs: 1 };
    },
    () => [runChanged(run.projectId, run.id, end.state)],
  );
  return true;
}

/**
 * Runs that stand still. A run whose event was lost, or that was cut off on its last attempt, goes
 * on when its event is sent again. It fails as `stalled` only when it did not move for 8 days and
 * the event of the sweep before brought nothing: a workspace that was `restricted` for weeks has
 * old runs that are still to be asked, and an event dropped for the account does not count as asked.
 * A kind without a job is not asked, there is nothing to send; it ends after the 8 days all the same.
 *
 * A load whose import waits while the imports are switched off is asked too, and never ended here: its
 * rows are settled only once that import is cancelled, which its own turn does (`finishLoad`).
 */
const askOrEndStuck: Part = async (s) => {
  const importsOff = !(await importsOn(s.ctx));
  const params = () => [s.ago(HOUR), s.ago(8 * DAY), s.ago(2 * DAY), importsOff];
  /** What is due for the run: its end, else its event, else nothing. */
  const next = (run: StuckRun | undefined): 'cancelled' | 'failed' | 'ask' | null => {
    if (!run) return null;
    const job = RUN_JOBS[run.kind];
    if (run.spent && !run.importing && (run.asked || !job))
      return run.cancelled ? 'cancelled' : 'failed';
    return job ? 'ask' : null;
  };
  /** Whether that is what is due for the run now; the caller holds its project. */
  const isStill = async (tx: TenantWriteTx, run: StuckRun, due: string): Promise<boolean> => {
    const [now] = await tx.query<StuckRun>(`${STUCK} and r.id = $2::uuid for update of r`, [
      tx.tenantId,
      run.id,
      ...params(),
    ]);
    return next(now) === due;
  };
  return each(
    s,
    (tx, after) =>
      tx.query<StuckRun>(`${STUCK} and r.id > $2::uuid order by r.id limit ${PAGE}`, [
        tx.tenantId,
        after,
        ...params(),
      ]),
    async (run) => {
      const due = next(run);
      if (due === null) return true;
      if (due !== 'ask') return settleAndEnd(s, run, endAs(due), (tx) => isStill(tx, run, due));
      await sweepCommit(
        s,
        { action: 'run.ask', kind: 'run', id: run.id },
        async (tx) => {
          await lockProject(tx, run.projectId);
          if (!(await isStill(tx, run, due))) return { runs: 0 };
          await tx.query(
            `update tenant.intake_runs set asked_at = $3::timestamptz
              where tenant_id = $1::uuid and id = $2::uuid`,
            [tx.tenantId, run.id, s.ago(0)],
          );
          return { runs: 1 };
        },
        () => [jobEvent(RUN_JOBS[run.kind] as string, { runId: run.id })],
      );
      return true;
    },
  );
};

type UnusedRun = DueRun & { cancelled: boolean };

/**
 * Paused runs wait for a person; after 30 days without a sign of one they are cancelled. While the
 * account is not `open` nothing moves a queued or running run either: after the same 30 days it
 * fails as `stalled`, the code of a run that stood still too long, which a person starts anew. No
 * run ends while its import is at work, a paused one neither: the staging goes with its end.
 */
const endUnused = (s: Sweep, open: boolean): Promise<boolean> => {
  const waits = open ? '' : ` or r.state in ('queued', 'running')`;
  const due = `select ${DUE_RUN},
        r.cancel_requested as cancelled
      from tenant.intake_runs r
      join tenant.intake_projects p on p.tenant_id = r.tenant_id and p.id = r.project_id
      left join tenant.imports i on i.tenant_id = r.tenant_id and i.id = r.batch_import_id
     where r.tenant_id = $1::uuid and p.touched_at < $3::timestamptz
       and (r.state = 'paused'${waits}) and ${IMPORT_OVER}`;
  const endOf = (run: UnusedRun) =>
    run.state === 'paused' || run.cancelled ? 'cancelled' : 'failed';
  return each(
    s,
    (tx, after) =>
      tx.query<UnusedRun>(`${due} and r.id > $2::uuid order by r.id limit ${PAGE}`, [
        tx.tenantId,
        after,
        s.ago(KEPT),
      ]),
    async (run) => {
      const end = endOf(run);
      return settleAndEnd(s, run, endAs(end), async (tx) => {
        const [now] = await tx.query<UnusedRun>(`${due} and r.id = $2::uuid for update of r`, [
          tx.tenantId,
          run.id,
          s.ago(KEPT),
        ]);
        return now !== undefined && endOf(now) === end;
      });
    },
  );
};

/**
 * Runs that ended with rows nobody settled. An import that `records.import.sweep` ended as expired
 * may have been writing in that moment, and a cancelled one too, so a run is settled only some
 * minutes after the end of its imports; the sweep then comes back for it. An import still at work
 * is not waited for: the sweep of the next day finds the run.
 */
const settleEnded: Part = (s) =>
  each(
    s,
    (tx, after) =>
      tx.query<{ id: string; early: boolean }>(
        `select r.id::text as id, u.early
           from tenant.intake_runs r
           cross join lateral (
             select bool_or(coalesce(i.finished_at, i.created_at) > $3::timestamptz) is true as early
               from tenant.intake_writes w
               left join tenant.imports i on i.tenant_id = w.tenant_id and i.id = w.import_id
              where w.tenant_id = r.tenant_id and w.run_id = r.id
                and w.state in ('open', 'handed') and ${IMPORT_OVER}
             having count(*) > 0) u
          where r.tenant_id = $1::uuid and r.id > $2::uuid and r.state not in ${ACTIVE}
          order by r.id limit ${PAGE}`,
        [tx.tenantId, after, s.ago(IMPORT_SETTLES_SECONDS * 1000)],
      ),
    async (run) => {
      if (run.early) {
        s.waiting = true;
        return true;
      }
      return (await settle(s, run.id)) !== 'later';
    },
  );

/**
 * Loads that ended and are settled, but have no counts or still name a batch (`unclosedLoads`): what
 * `settleEnded` settled just now, and what somebody settled who died before the counts.
 */
const closeEnded: Part = (s) =>
  each(
    s,
    (tx, after) => unclosedLoads(tx, { after, limit: PAGE }),
    async ({ id, projectId, state }: UnclosedLoad) => {
      await sweepCommit(
        s,
        { action: 'run.close', kind: 'run', id },
        async (tx) => {
          await lockProject(tx, projectId);
          return { runs: (await closeLoad(tx, { projectId, runId: id })) ? 1 : 0 };
        },
        () => [runChanged(projectId, id, state)],
      );
      return true;
    },
  );

/**
 * Part 1. For an account that is not open the runs wait, and no event is sent. What ends or records
 * goes on in every stage, as `records` allows (`@erp/jobs` `account.ts`): the 30 days hold there too.
 */
const sweepRuns: Part = async (s) => {
  const { open } = await accountNow(s.ctx.tenantId);
  if (open && !(await askOrEndStuck(s))) return false;
  // Settling last: the runs that ended just now have rows too.
  return (await endUnused(s, open)) && (await settleEnded(s)) && (await closeEnded(s));
};

// ---------- 2. uploads and files ----------

/** Uploads never completed within a day: the source goes, and its file with it. */
const dropUploads: Part = (s) => {
  const due = `state = 'uploading' and created_at < $3::timestamptz`;
  return each(
    s,
    (tx, after) =>
      tx.query<{ id: string }>(
        `select distinct project_id::text as id from tenant.intake_sources
          where tenant_id = $1::uuid and project_id > $2::uuid and ${due}
          order by 1 limit ${PAGE}`,
        [tx.tenantId, after, s.ago(DAY)],
      ),
    async ({ id }) => {
      await sweepCommit(
        s,
        { action: 'project.clear_uploads', kind: 'project', id },
        async (tx) => {
          await lockProject(tx, id);
          const files = await tx.query<{ file_id: string }>(
            `delete from tenant.intake_sources
              where tenant_id = $1::uuid and project_id = $2::uuid and ${due}
              returning file_id::text as file_id`,
            [tx.tenantId, id, s.ago(DAY)],
          );
          for (const file of files) await dropSourceFile(tx, file.file_id);
          return { sources: files.length };
        },
        () => [projectChanged(id)],
      );
      return true;
    },
  );
};

/** The file `f` was announced more than an hour ago, has no source and was not dropped. */
const ORPHAN_FILE = `f.status not in ('failed', 'infected') and f.deleted_at is null
  and f.created_at < $3::timestamptz
  and not exists (select 1 from tenant.intake_sources x
                   where x.tenant_id = f.tenant_id and x.file_id = f.id)`;

/** Files whose source is gone but that nobody dropped, as a restore leaves them. */
const dropOrphanFiles: Part = (s) =>
  each(
    s,
    (tx, after) =>
      tx.query<{ id: string }>(
        `select f.id::text as id from tenant.file_objects f
          where f.tenant_id = $1::uuid and f.id > $2::uuid and f.kind = $4 and ${ORPHAN_FILE}
          order by f.id limit ${PAGE}`,
        [tx.tenantId, after, s.ago(HOUR), SOURCE_FILE_KIND],
      ),
    async ({ id }) => {
      await sweepCommit(
        s,
        { action: 'file.drop', kind: 'file', id },
        async (tx) => {
          const still = await tx.query(
            `select 1 from tenant.file_objects f
              where f.tenant_id = $1::uuid and f.id = $2::uuid and f.kind = $4 and ${ORPHAN_FILE}
              for update`,
            [tx.tenantId, id, s.ago(HOUR), SOURCE_FILE_KIND],
          );
          if (still.length > 0) await dropSourceFile(tx, id);
          return { files: still.length };
        },
        () => [{ topic: 'intake.file.dropped', payload: { fileId: id } }],
      );
      return true;
    },
  );
/** Dropped files whose bytes may still be stored; within the hour the upload link may still work. */
const BYTES_LEFT = `kind = $3 and status in ('failed', 'infected') and deleted_at is null
  and created_at < $2::timestamptz`;

/** Bytes of dropped files a run did not come to, or that the store failed to remove. */
const removeBytesLeft: Part = (s) => {
  let givenUp = false;
  return each(
    s,
    (tx, after) =>
      tx.query<{ id: string }>(
        `select id::text as id from tenant.file_objects
          where tenant_id = $1::uuid and ${BYTES_LEFT} and id > $4::uuid
          order by id limit ${PAGE}`,
        [tx.tenantId, s.ago(HOUR), SOURCE_FILE_KIND, after],
      ),
    async ({ id }) => {
      if (givenUp) return true;
      if (await removeBytes(s, id)) s.worked = true;
      // A store that is away must not take the slice from the parts that follow, run after run.
      else givenUp = s.timeUp();
      return true;
    },
  );
};

const removeBytes = (s: Sweep, fileId: string): Promise<boolean> =>
  removeSourceBytes(s.ctx.db, s.ctx.actor, fileId, new Date(s.ago(0)));

/** Part 2. Without a store there are no bytes, and nobody could remove them. */
const sweepUploads: Part = async (s) =>
  (await dropUploads(s)) &&
  (await dropOrphanFiles(s)) &&
  (objectStore() === null || (await removeBytesLeft(s)));

/** Fails the run when files kept their bytes: the queue tries it again, and it is seen. */
async function refuseBytesLeft(s: Sweep): Promise<void> {
  if (objectStore() === null) return;
  const [left] = await s.ctx.db.read((tx) =>
    tx.query<{ n: number }>(
      `select count(*)::int as n from tenant.file_objects
        where tenant_id = $1::uuid and ${BYTES_LEFT}`,
      [tx.tenantId, s.ago(HOUR), SOURCE_FILE_KIND],
    ),
  );
  if (left && left.n > 0) throw new Error(`${SWEEP_JOB}: the bytes of ${left.n} files are left`);
}

// ---------- 3. staging ----------

/** What a source was read into. The tables last: rows without one would be found by nobody. */
const STAGED = ['intake_source_info', 'intake_rows', 'intake_keys', 'intake_objects'] as const;
const NO_ACTIVE_RUN = `not exists (select 1 from tenant.intake_runs r
  where r.tenant_id = p.tenant_id and r.project_id = p.id and r.state in ${ACTIVE})`;
/** Every row the runs of the project handed over has its end: settling reads the staged rows. */
const ALL_SETTLED = `not exists (select 1 from tenant.intake_runs r
    join tenant.intake_writes w on w.tenant_id = r.tenant_id and w.run_id = r.id
   where r.tenant_id = p.tenant_id and r.project_id = p.id and w.state in ('open', 'handed'))`;
/** Something of the project `p` stands in one of the tables. */
const standsIn = (tables: readonly string[]): string =>
  tables
    .map(
      (table) => `exists (select 1 from tenant.${table} x
        where x.tenant_id = p.tenant_id and x.project_id = p.id)`,
    )
    .join(' or ');

/** Deletes what a source of the project was read into, at most `limit` rows. */
async function deleteStaged(tx: TenantWriteTx, projectId: string, limit: number) {
  const counts = { pages: 0, rows: 0, keys: 0, objects: 0 };
  let left = limit;
  for (const [i, name] of (['pages', 'rows', 'keys', 'objects'] as const).entries()) {
    const table = STAGED[i] as SweptTable;
    counts[name] = await deleteRows(tx, table, 't.project_id = $3::uuid', [projectId], left);
    left -= counts[name];
  }
  return { counts, full: left === 0 };
}

/**
 * The state of a reading without all that belongs to staging: only `since` and `mark` stay, where
 * they stand, from which the next reading of a connected source asks for what changed.
 */
export function marksOf(progress: JsonObject): JsonObject {
  const kept: [string, JsonObject[string]][] = [];
  for (const [key, value] of Object.entries(progress)) {
    const inner = typeof value === 'object' && value !== null && !Array.isArray(value);
    if (key === 'since' || key === 'mark') {
      // `since` is a time with a mark, or null for a whole reading.
      if (!inner) kept.push([key, value as JsonObject[string]]);
      else if ('at' in value) kept.push([key, value]);
      else kept.push(...nested(key, value as JsonObject));
    } else if (inner) kept.push(...nested(key, value as JsonObject));
  }
  return Object.fromEntries(kept);
}
/** The marks under `key`, which may be the name of a table; nothing when there are none. */
function nested(key: string, value: JsonObject): [string, JsonObject][] {
  const marks = marksOf(value);
  return Object.keys(marks).length > 0 ? [[key, marks]] : [];
}

/** Cuts the state of every reading of the project down to its marks; how many runs changed. */
async function cutProgress(tx: TenantWriteTx, projectId: string): Promise<number> {
  const runs = await tx.query<{ id: string; progress: JsonObject }>(
    `select id::text as id, progress from tenant.intake_runs
      where tenant_id = $1::uuid and project_id = $2::uuid and progress <> '{}'`,
    [tx.tenantId, projectId],
  );
  let changed = 0;
  for (const run of runs) {
    const rows = await tx.query(
      `update tenant.intake_runs set progress = $3::jsonb
        where tenant_id = $1::uuid and id = $2::uuid and progress <> $3::jsonb returning 1`,
      [tx.tenantId, run.id, JSON.stringify(marksOf(run.progress))],
    );
    changed += rows.length;
  }
  return changed;
}

/**
 * Part 3: everything raw of a project nobody touched for 30 days, or that was removed. A project
 * with an active run is not touched; part 1 ends those that stand still. Nor is one with rows that
 * are not settled yet, as those of an ended run whose import is at work. The first commit drops the
 * files and makes every table `stale`, so that somebody who comes back between two commits never
 * imports half a table; part 4 then deletes what is left of them.
 */
const sweepStaging: Part = (s) => {
  const unused = (n: number) =>
    `(p.state = 'removing' or p.touched_at < $${n}::timestamptz) and ${NO_ACTIVE_RUN}
      and ${ALL_SETTLED}`;
  return each(
    s,
    (tx, after) =>
      tx.query<{ id: string }>(
        `select p.id::text as id from tenant.intake_projects p
          where p.tenant_id = $1::uuid and p.id > $2::uuid and ${unused(3)}
            and (p.preview_run_id is not null or ${standsIn(['intake_sources', ...STAGED])}
                 or exists (select 1 from tenant.intake_runs r where r.tenant_id = p.tenant_id
                              and r.project_id = p.id and r.progress <> '{}'))
          order by p.id limit ${PAGE}`,
        [tx.tenantId, after, s.ago(KEPT)],
      ),
    ({ id }) =>
      repeat(s, async () => {
        const files: string[] = [];
        let full = false;
        await sweepCommit(
          s,
          { action: 'project.clear_staging', kind: 'project', id },
          async (tx) => {
            if (!(await lockProject(tx, id, unused(3), [s.ago(KEPT)]))) return { sources: 0 };
            const mine = 'tenant_id = $1::uuid and project_id = $2::uuid';
            const sources = await tx.query<{ file_id: string }>(
              `delete from tenant.intake_sources where ${mine} returning file_id::text as file_id`,
              [tx.tenantId, id],
            );
            for (const { file_id: file } of sources) {
              await dropSourceFile(tx, file);
              files.push(file);
            }
            const previews = await tx.query(
              `update tenant.intake_projects set preview_run_id = null
                where tenant_id = $1::uuid and id = $2::uuid and preview_run_id is not null
                returning 1`,
              [tx.tenantId, id],
            );
            await tx.query(
              `update tenant.intake_objects set state = 'stale' where ${mine} and state <> 'stale'`,
              [tx.tenantId, id],
            );
            const progress = await cutProgress(tx, id);
            const staged = await deleteStaged(tx, id, SWEEP_ROWS);
            full = staged.full;
            return {
              sources: sources.length,
              previews: previews.length,
              progress,
              ...staged.counts,
            };
          },
          () => [projectChanged(id)],
        );
        // After the commit. What this does not come to, part 2 of a later run finds by its status.
        if (objectStore() !== null) for (const file of files) await removeBytes(s, file);
        return full;
      }),
  );
};

// ---------- 4. stale and orphaned ----------

/** Tables marked `stale` lose their rows and the examples of their values; the table itself stays. */
const emptyStale: Part = (s) => {
  const content = `(o.rows <> 0 or o.bytes <> 0 or o.profiles <> '[]')`;
  const in_ = (table: string) => `exists (select 1 from tenant.${table} x
    where x.tenant_id = o.tenant_id and x.project_id = o.project_id and x.object_no = o.object_no)`;
  const ofStale = `t.project_id = $3::uuid and t.object_no = any(array(
    select o.object_no from tenant.intake_objects o
     where o.tenant_id = $1::uuid and o.project_id = $3::uuid and o.state = 'stale'))`;
  return each(
    s,
    (tx, after) =>
      tx.query<{ id: string }>(
        `select distinct o.project_id::text as id from tenant.intake_objects o
          where o.tenant_id = $1::uuid and o.project_id > $2::uuid and o.state = 'stale'
            and (${content} or ${in_('intake_rows')} or ${in_('intake_keys')})
          order by 1 limit ${PAGE}`,
        [tx.tenantId, after],
      ),
    ({ id }) =>
      repeat(s, async () => {
        let full = false;
        await sweepCommit(
          s,
          { action: 'project.clear_stale', kind: 'project', id },
          async (tx) => {
            await lockProject(tx, id);
            const rows = await deleteRows(tx, 'intake_rows', ofStale, [id], SWEEP_ROWS);
            const keys = await deleteRows(tx, 'intake_keys', ofStale, [id], SWEEP_ROWS - rows);
            full = rows + keys === SWEEP_ROWS;
            const emptied = full
              ? []
              : await tx.query(
                  `update tenant.intake_objects o set rows = 0, bytes = 0, profiles = '[]'
                    where o.tenant_id = $1::uuid and o.project_id = $2::uuid and o.state = 'stale'
                      and ${content} returning 1`,
                  [tx.tenantId, id],
                );
            return { rows, keys, objects: emptied.length };
          },
          () => [projectChanged(id)],
        );
        return full;
      }),
  );
};

/** Every project id that stands in `table`, found by its key without reading all its rows. */
const projectsIn = (table: string): string => `(with recursive p(id) as (
    (select project_id from tenant.${table} where tenant_id = $1::uuid order by project_id limit 1)
    union all
    select (select t.project_id from tenant.${table} t
             where t.tenant_id = $1::uuid and t.project_id > p.id order by t.project_id limit 1)
      from p where p.id is not null)
  select id from p where id is not null)`;

/** Staging of projects that do not exist: a restore takes a project back, but not what it staged. */
const deleteOrphans: Part = (s) =>
  each(
    s,
    (tx, after) =>
      tx.query<{ id: string }>(
        `select o.id::text as id from (${STAGED.map(projectsIn).join(' union ')}) o
          where o.id > $2::uuid and not exists (
            select 1 from tenant.intake_projects p where p.tenant_id = $1::uuid and p.id = o.id)
          order by o.id limit ${PAGE}`,
        [tx.tenantId, after],
      ),
    ({ id }) =>
      repeat(s, async () => {
        let full = false;
        await sweepCommit(
          s,
          { action: 'project.clear_orphans', kind: 'project', id },
          async (tx) => {
            if (await lockProject(tx, id)) return { rows: 0 };
            const staged = await deleteStaged(tx, id, SWEEP_ROWS);
            full = staged.full;
            return staged.counts;
          },
          () => [projectChanged(id)],
        );
        return full;
      }),
  );

/** Part 4. */
const sweepStale: Part = async (s) => (await emptyStale(s)) && (await deleteOrphans(s));

// ---------- 5. the ledger ----------

/**
 * Part 5: the ledger of runs that finished more than 30 days ago, of a removed project too. The
 * writes of an undo stand in the ledger of the load it takes back, so that ledger stays until 30
 * days after the undo as well. A row nobody settled yet is left for part 1, and with it all rows of
 * its load: the counts part 1 gives that load may come from the ledger alone (`closeLoad`).
 */
const sweepLedger: Part = (s) => {
  const over = (n: number) => `r.state not in ${ACTIVE} and r.finished_at < $${n}::timestamptz
    and ${LEDGER_TOLD}
    and not exists (select 1 from tenant.intake_runs u
                     where u.tenant_id = r.tenant_id and u.undoes_run_id = r.id
                       and (u.state in ${ACTIVE} or u.finished_at >= $${n}::timestamptz))`;
  const settled = `state not in ('open', 'handed')`;
  return each(
    s,
    (tx, after) =>
      tx.query<{ id: string; projectId: string; state: RunState }>(
        `select r.id::text as id, r.project_id::text as "projectId", r.state
           from tenant.intake_runs r
          where r.tenant_id = $1::uuid and r.id > $2::uuid and ${over(3)}
            and exists (select 1 from tenant.intake_writes w
                         where w.tenant_id = r.tenant_id and w.run_id = r.id and w.${settled})
          order by r.id limit ${PAGE}`,
        [tx.tenantId, after, s.ago(KEPT)],
      ),
    (run) =>
      repeat(s, async () => {
        const gone = await sweepCommit(
          s,
          { action: 'run.clear_ledger', kind: 'run', id: run.id },
          async (tx) => {
            await lockProject(tx, run.projectId);
            const writes = await deleteRows(
              tx,
              'intake_writes',
              `t.run_id = $3::uuid and t.${settled} and exists (select 1 from tenant.intake_runs r
                 where r.tenant_id = $1::uuid and r.id = $3::uuid and ${over(4)})`,
              [run.id, s.ago(KEPT)],
              SWEEP_ROWS,
            );
            return { writes };
          },
          () => [runChanged(run.projectId, run.id, run.state)],
        );
        return gone?.writes === SWEEP_ROWS;
      }),
  );
};

// ---------- 6. removed projects ----------

/**
 * Part 6: links, runs and the row of a removed project. Only once its ledger is empty: the mark of
 * a write is found through its run. And only once its files and staging are gone, which are found
 * by the project.
 */
const sweepRemoved: Part = (s) => {
  const empty = `p.state = 'removing' and ${NO_ACTIVE_RUN}
    and not (${standsIn(['intake_sources', ...STAGED])})
    and not exists (select 1 from tenant.intake_runs r
                      join tenant.intake_writes w on w.tenant_id = r.tenant_id and w.run_id = r.id
                     where r.tenant_id = p.tenant_id and r.project_id = p.id)`;
  return each(
    s,
    (tx, after) =>
      tx.query<{ id: string }>(
        `select p.id::text as id from tenant.intake_projects p
          where p.tenant_id = $1::uuid and p.id > $2::uuid and ${empty}
          order by p.id limit ${PAGE}`,
        [tx.tenantId, after],
      ),
    ({ id }) =>
      repeat(s, async () => {
        const gone = await sweepCommit(
          s,
          { action: 'project.delete', kind: 'project', id },
          async (tx) => {
            const none = { links: 0, runs: 0, projects: 0 };
            if (!(await lockProject(tx, id, empty))) return none;
            const mine = 't.project_id = $3::uuid';
            const links = await deleteRows(tx, 'intake_links', mine, [id], SWEEP_ROWS);
            const runs = await deleteRows(tx, 'intake_runs', mine, [id], SWEEP_ROWS - links);
            // As many as fit: the rest, and the project itself, come with the next commit.
            if (links + runs >= SWEEP_ROWS) return { ...none, links, runs };
            // The set-up goes with its project, never in an earlier commit; its entry is the project's.
            await deleteRows(tx, 'intake_setup', mine, [id], 1);
            const projects = await deleteRows(tx, 'intake_projects', 't.id = $3::uuid', [id], 1);
            return { links, runs, projects };
          },
          () => [projectChanged(id)],
        );
        return gone?.projects === 0;
      }),
  );
};

// ---------- the job ----------

const PARTS: readonly Part[] = [
  sweepRuns,
  sweepUploads,
  sweepStaging,
  sweepStale,
  sweepLedger,
  sweepRemoved,
];

/** The handler of `intake.sweep` (see the top of this file). */
export async function runIntakeSweep(
  ctx: JobContext,
  { clock = Date.now, sliceMs = SLICE_MS }: IntakeSweepOptions = {},
): Promise<JobResult> {
  const started = clock();
  const s: Sweep = {
    ctx,
    ago: (ms) => new Date(started - ms).toISOString(),
    timeUp: () => clock() - started >= sliceMs,
    worked: false,
    waiting: false,
  };
  for (const part of PARTS) if (!(await part(s))) return { again: { afterSeconds: 0 } };
  await refuseBytesLeft(s);
  if (s.waiting) return { again: { afterSeconds: IMPORT_SETTLES_SECONDS } };
}

/** Defines `intake.sweep`, started by `job.intake.sweep`, and its daily schedule. */
export function registerIntakeSweepJob(options: IntakeSweepOptions = {}): void {
  if (jobByName(SWEEP_JOB)) return;
  const job = defineJob({
    name: SWEEP_JOB,
    queue: 'bulk',
    // Ends and deletes what is no longer needed, in every stage; its part 1 asks the account before it
    // sends the event of a run.
    account: 'records',
    feature: 'core',
    handler: (ctx) => runIntakeSweep(ctx, options),
  });
  defineSchedule({ name: SWEEP_JOB, job, everySeconds: INTAKE_SWEEP_EVERY_SECONDS });
}
