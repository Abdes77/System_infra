// The runner of the staff tasks (track T12H). A pass ends what is overdue, then takes the tasks of
// this process's kinds one after the other, the oldest first, until none is left that it may take. The
// passes: the worker's loop (about once a second), the cron route, and the one each request starts
// (`start.ts`). They share the work by the lease of a claim (`store.ts`). Beside the tasks a pass does what
// staff asked for that has a queue of its own (`asked.ts`): a long export holds up no task.
//
// A task whose database this host does not reach is not claimed: it keeps its time and waits for a host
// that does. One that opens several databases needs a host that reaches all of them, or one of them
// where its kind says so (`anyDatabase`). No task is begun that the budget has no time for (`takesMs` of its kind).
//
// Before the work, in this order, and any of them ends the task without a tenant database opened:
//   1 the row against its row in `platform.staff_audit`, which nobody can change: staff member, kind,
//     tenant, the hash of the very input;
//   2 the tenant the kind finds for the input itself, against the row's;
//   3 the staff member, still active and still holding the permission;
//   4 no deletion of the tenant runs; then the tenant's own log row; and none runs since.
// Then the lease begins anew and the work runs, by the reach of the database (`withTickReach`). A
// `write` whose lease ends without a word is `interrupted` and never run again, but for a kind that says
// it may (`again`).
//
// Nothing of a tenant leaves in a log line, an audit row or a report: ids, kinds and codes only.
import { authDb, getTenantDb, TenantReachOffError, withTickReach } from '@erp/db';
import { type JobErrorReporter, reportableError, throttledReport } from '@erp/jobs';
import { logDatabaseMismatch, reportError } from '@erp/server';
import { editorRights } from '../auth/managers.ts';
import { fleetErrorCode } from '../fleet/budget.ts';
import { type ReachOf, unreachedIn, unreachedOf } from '../fleet/unreached.ts';
import { accessOpened, refuseDeletion, writeAccessRow } from './access-log.ts';
import {
  type AskedOptions,
  type AskedSeams,
  type AskedWork,
  takeOneOffs,
  takeOperations,
  takeRestoreSteps,
} from './asked.ts';
import { contractError, storedError } from './errors.ts';
import { runsAgain, type StaffTaskKind, staffTaskKind, staffTaskKinds, takesOf } from './kinds.ts';
import {
  asAudited,
  type ClaimedTask,
  claimTask,
  type DueTask,
  dueTasks,
  endTask,
  holdTask,
  releaseTask,
  STAFF_TASK_LEASE_SECONDS,
  tidyTasks,
} from './store.ts';

/** The budget of a pass that runs in the process of a request, and of one of the worker's. */
export const STAFF_TASKS_BUDGET_MS = 20_000;
/** The pause between two passes of the worker. */
export const STAFF_TASKS_EVERY_MS = 1_000;
/** What a pass keeps free beside what a task may take: its checks and its end. */
const MARGIN_MS = 1_000;

export interface StaffTasksOptions {
  budgetMs: number;
  /** Milliseconds for the budget; default `performance.now`. */
  clock?: () => number;
  /** Told each failure once; default `reportError` of `@erp/server`. */
  report?: JobErrorReporter;
  /** As which role this process opens a tenant database; default `tenantReach`. */
  reachOf?: ReachOf;
  /** Which operations, restore runs and one-off upgrades it takes; false: none (the worker has loops for them). */
  asked?: AskedSeams | false | undefined;
  /** How much of the budget the operations may take; default all of it. */
  askedMs?: number | undefined;
}

/**
 * How a task of this pass ended: `interrupted` and `expired` are those it only ended; `lost`: the lease
 * was over before the end was written; `unreached`: the database stopped being reached after the claim.
 */
export type StaffTaskOutcome = 'done' | 'failed' | 'expired' | 'interrupted' | 'lost' | 'unreached';

export interface StaffTasksSummary extends AskedWork {
  tasks: Partial<Record<StaffTaskOutcome, number>>;
  /** Errors of the pass itself, counted by code. */
  errors: Record<string, number>;
  /** The databases of tasks that were left to another host. Absent: none. */
  unreached?: string[];
}

/** Whether a pass did, left or failed at anything. */
export const staffTasksDidWork = (summary: StaffTasksSummary): boolean =>
  Object.keys(summary.tasks).length > 0 ||
  Object.keys(summary.errors).length > 0 ||
  summary.restores !== undefined ||
  summary.operations !== undefined ||
  summary.upgrades !== undefined ||
  summary.unreached !== undefined;

interface Pass {
  left(): number;
  report: JobErrorReporter;
  reachOf: ReachOf | undefined;
  unreached: Set<string>;
  summary: StaffTasksSummary;
}

const defaultReport: JobErrorReporter = (error, info) =>
  Promise.resolve(reportError(error, info)).then(() => undefined);

/** One line and one report of a failure, neither with a word of the error itself. */
function tell(pass: Pass, key: string, what: string, error: unknown, requestId: string): void {
  console.error(`staff task: ${what}: ${fleetErrorCode(error)}`);
  throttledReport(pass.report, `staff-task:${key}`, reportableError(error, `staff task: ${what}`), {
    requestId,
  });
}

function failed(pass: Pass, where: string, error: unknown): void {
  const code = `${where}:${fleetErrorCode(error)}`;
  pass.summary.errors[code] = (pass.summary.errors[code] ?? 0) + 1;
  tell(pass, where, `${where} failed`, error, 'staff-tasks');
}

const count = (pass: Pass, outcome: StaffTaskOutcome): void => {
  pass.summary.tasks[outcome] = (pass.summary.tasks[outcome] ?? 0) + 1;
};

/** What a task opens; an input its kind cannot read names nothing, and fails once it is claimed. */
async function databasesOf(task: DueTask): Promise<string[]> {
  const kind = staffTaskKind(task.kind);
  if (kind?.databasesOf) {
    try {
      return [...(await kind.databasesOf(JSON.parse(task.input ?? 'null')))].map((id) =>
        id.toLowerCase(),
      );
    } catch {
      return [];
    }
  }
  return task.databaseId === null ? [] : [task.databaseId];
}

/** Claims the oldest due task that this host reaches and has time for, of those not yet `seen`. */
async function claimNext(pass: Pass, seen: Set<string>): Promise<ClaimedTask | null> {
  const kinds = staffTaskKinds().filter((kind) => pass.left() >= takesOf(kind) + MARGIN_MS);
  if (kinds.length === 0) return null;
  const again = kinds.filter(runsAgain).map((kind) => kind.name);
  const due = (
    await dueTasks(
      kinds.map((kind) => kind.name),
      again,
    )
  ).filter((task) => !seen.has(task.id));
  if (due.length === 0) return null;
  const opens = await Promise.all(due.map(databasesOf));
  const off = new Set(await unreachedOf(opens.flat(), pass.reachOf));
  /** Those of a task that keep this host from taking it. */
  const missing = (i: number): string[] => {
    const ids = opens[i] ?? [];
    const away = ids.filter((databaseId) => off.has(databaseId));
    const enough = staffTaskKind(due[i]?.kind ?? '')?.anyDatabase && away.length < ids.length;
    return enough ? [] : away;
  };
  for (const databaseId of due.flatMap((_, i) => missing(i))) pass.unreached.add(databaseId);
  for (const [i, task] of due.entries()) {
    if (missing(i).length > 0) continue;
    seen.add(task.id);
    const claimed = await claimTask(task.id, again);
    if (claimed) return claimed;
  }
  return null;
}

/** Runs a claimed task and writes how it ended. */
async function work(pass: Pass, kind: StaffTaskKind, task: ClaimedTask): Promise<StaffTaskOutcome> {
  const { tenantId, staffId, requestId } = task;
  let proven = false;
  let begun = false;
  let end: Parameters<typeof endTask>[1];
  try {
    if (!(await asAudited(task))) {
      // Nobody's request: made or changed past the staff API.
      tell(pass, task.id, `${kind.name} without its audit row, refused`, null, requestId);
      throw contractError('FORBIDDEN');
    }
    proven = true;
    const input: unknown = JSON.parse(task.input);
    const own = await kind.tenantOf(input);
    if ((own?.toLowerCase() ?? null) !== tenantId) throw contractError('NOT_FOUND');
    if (!(await editorRights(authDb('admin'), staffId))?.includes(kind.permission)) {
      throw contractError('FORBIDDEN');
    }
    if (tenantId !== null && kind.access !== null) {
      const entry = {
        tenantId,
        access: kind.access,
        role: 'reach',
        procedure: kind.name,
        staffId,
        requestId,
      } as const;
      await refuseDeletion(tenantId);
      await writeAccessRow(getTenantDb(tenantId), entry);
      // A deletion claimed since the look above may have kept the log's tail before the row was there.
      await refuseDeletion(tenantId);
      accessOpened(entry);
    }
    // Whoever lost the lease by now must not begin, and the work has the whole of it.
    if (!(await holdTask(task))) return 'lost';
    const until = performance.now() + STAFF_TASK_LEASE_SECONDS * 1000;
    begun = true;
    const { output, audit } = await kind.run(input, {
      taskId: task.id,
      tenantId,
      staffId,
      requestId,
      left: () => Math.max(0, Math.min(pass.left(), until - performance.now())),
    });
    end = { result: JSON.stringify({ output, audit }) };
  } catch (error) {
    if (error instanceof TenantReachOffError) {
      pass.unreached.add(error.databaseId);
      if (!begun || runsAgain(kind)) {
        return (await releaseTask(task)) ? 'unreached' : 'lost';
      }
      // How far a write came nobody knows: a person decides.
      end = { error: { type: 'interrupted' } };
    } else {
      const { stored, report } = storedError(error);
      if (report) {
        logDatabaseMismatch(error);
        tell(pass, task.id, `${kind.name} failed`, error, requestId);
      }
      end = { error: stored };
    }
  }
  if (!(await endTask(task, end, proven))) return 'lost';
  if ('result' in end) return 'done';
  return end.error.type === 'interrupted' ? 'interrupted' : 'failed';
}

function newPass(options: StaffTasksOptions): Pass {
  const clock = options.clock ?? (() => performance.now());
  const startedAt = clock();
  return {
    left: () => options.budgetMs - (clock() - startedAt),
    report: options.report ?? defaultReport,
    reachOf: options.reachOf,
    unreached: new Set(),
    summary: { tasks: {}, errors: {} },
  };
}

/** The tasks: ends what is overdue, then takes them. */
async function takeTasks(pass: Pass): Promise<void> {
  try {
    const once = staffTaskKinds().filter((kind) => !runsAgain(kind));
    for (const state of await tidyTasks(once.map((kind) => kind.name))) {
      // What the clean-up ends `failed` had begun and was left.
      count(pass, state === 'expired' ? 'expired' : 'interrupted');
    }
  } catch (error) {
    failed(pass, 'tidy', error);
  }
  const seen = new Set<string>();
  for (;;) {
    try {
      const task = await claimNext(pass, seen);
      const kind = task && staffTaskKind(task.kind);
      if (!task || !kind) break;
      count(pass, await work(pass, kind, task));
    } catch (error) {
      // The platform database: a claimed task keeps its lease, and the next pass sees to it.
      failed(pass, 'pass', error);
      break;
    }
  }
}

/** What the work staff asked for is given of a pass, `askedMs` of its time at most. */
const askedOf = (
  pass: Pass,
  seams?: AskedSeams,
  askedMs = Number.POSITIVE_INFINITY,
): AskedOptions => {
  const spare = Math.max(0, pass.left() - askedMs);
  return {
    left: () => pass.left() - spare,
    reachOf: pass.reachOf,
    leftOut: (databaseId) => pass.unreached.add(databaseId),
    seams,
  };
};
const stepsOf = (pass: Pass, seams?: AskedSeams): Promise<AskedWork> =>
  takeRestoreSteps({
    ...askedOf(pass, seams),
    stepFailed: (error, runId) => {
      logDatabaseMismatch(error);
      tell(pass, runId, 'a step of a restore run failed', error, runId);
    },
    failed: (error) => failed(pass, 'restores', error),
  });

async function runPass(options: StaffTasksOptions): Promise<StaffTasksSummary> {
  const pass = newPass(options);
  const { asked, askedMs } = options;
  const [, ...work] = await Promise.all([
    takeTasks(pass),
    ...(asked === false
      ? []
      : [
          stepsOf(pass, asked),
          takeOneOffs(askedOf(pass, asked)),
          takeOperations(askedOf(pass, asked, askedMs)),
        ]),
  ]);
  return Object.assign({ ...pass.summary }, ...work, unreachedIn(pass.unreached));
}

/**
 * The passes of the worker's other loops, over the steps of restore runs, the one-off upgrades and the operations
 * alone: a long slice of an export keeps nothing waiting there either. They never throw.
 */
export const runRestoreSteps = (options: { budgetMs: number }): Promise<AskedWork> =>
  withTickReach(() => stepsOf(newPass(options)));
export const runUpgrades = (options: { budgetMs: number }): Promise<AskedWork> =>
  withTickReach(() => takeOneOffs(askedOf(newPass(options))));
export const runOperations = (options: { budgetMs: number }): Promise<AskedWork> =>
  withTickReach(() => takeOperations(askedOf(newPass(options))));

/**
 * One pass; see the top of this file. It never throws. Whoever runs one also looks at the tenant
 * databases (`ops/look.ts`), so that the evidence of this host is fresh: beside it, in its own way.
 */
export function runStaffTasks(options: StaffTasksOptions): Promise<StaffTasksSummary> {
  return withTickReach(() => runPass(options));
}
