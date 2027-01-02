// What a staff procedure does instead of opening a tenant database (track T12H): it writes a task,
// starts a pass of the runner and waits for the answer.
//
//   runStaffTask(context, 'jobs.retry', tenantId, input)
//
// A procedure that has something to do between the making of the task and its answer asks for the two one
// after the other (`startStaffTask`, `answerOfStaffTask`); one that needs no answer asks for the first alone.
//
// It answers what the kind answered, or throws what the kind threw (`errors.ts`), so the caller is
// answered as if the handler had done the work. Its own answers, all `CONFLICT`:
//   deletion_running   a deletion of the tenant runs; no task is made;
//   background_off     no host reaches the database; no task is made;
//   task_pending       not done in 8 seconds; `fields` holds the id of the task. The same call with the
//                      header `x-staff-task: <id>` goes on waiting for that task and never makes another;
//   task_expired       no host ran it within 10 minutes;
//   task_interrupted   its runner died; for a change a person looks what was done.
// `NOT_FOUND` for a header that names no task of this staff member, kind, tenant and input, and for one
// whose answer is no longer kept (10 minutes).
//
// A call about several tenants has a task for each (`runStaffTasksOf`), made together or not at all, and
// waits for all of them; `task_pending` names the first.
import { authDb, type SqlRunner, TenantNotFoundError } from '@erp/db';
import { unreachedOf } from '../fleet/unreached.ts';
import { anyDeletionRunning } from '../lifecycle/operations.ts';
import { databaseSleeps, evidenceFresh } from '../ops/look.ts';
import type { AdminContext } from '../procedures/base.ts';
import { conflict, refuseDeletion } from './access-log.ts';
import { contractError, thrownFor } from './errors.ts';
import { type StaffTaskAnswer, type StaffTaskKind, staffTaskKind } from './kinds.ts';
import { outsideRequest, startPass } from './start.ts';
import {
  anyOpen,
  type EndedTask,
  queueTask,
  queueTasks,
  requestOf,
  type TaskQuestion,
  taskOf,
  tasksAgain,
  tasksOf,
} from './store.ts';

/** The header by which a repeated call names the task it waits for. */
export const STAFF_TASK_HEADER = 'x-staff-task';
/** How long a request waits for its task. */
export const STAFF_TASK_WAIT_MS = 8_000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Whether some host does background work in the tenant database: this process reaches it, or another
 * said within the last minutes that it does, as `erp_ops`. A database that gives no answer counts as
 * reached: its work waits and fails as work of a database that is away does. Asked outside the scope of
 * the request; of the tenant database it reads the state alone.
 */
export function backgroundRuns(databaseId: string): Promise<boolean> {
  const id = databaseId.toLowerCase();
  return outsideRequest(async () => {
    if ((await unreachedOf([id])).length === 0) return true;
    const [seen] = await authDb('admin').query<{ at: Date | string; now: Date | string }>(
      `select last_at as at, now() as now from platform.staff_reach_use
        where database_id = $1 and role = 'erp_ops'`,
      [id],
    );
    if (!seen) return false;
    const now = new Date(seen.now);
    if (evidenceFresh(seen.at, false, now)) return true;
    return evidenceFresh(seen.at, true, now) && (await databaseSleeps(id));
  });
}

/**
 * Throws `CONFLICT` `background_off` when the work on these databases would wait for a host in vain: one
 * of them is reached by nobody, or none of them where one is enough (`any`).
 */
export async function needBackground(databaseIds: readonly string[], any = false): Promise<void> {
  if (databaseIds.length === 0) return;
  const run = await Promise.all(databaseIds.map(backgroundRuns));
  if (any ? !run.includes(true) : run.includes(false)) throw conflict('background_off');
}

async function databasesOf(
  kind: StaffTaskKind,
  tenantId: string | null,
  input: unknown,
): Promise<readonly string[]> {
  if (kind.databasesOf) return kind.databasesOf(input);
  if (tenantId === null) return [];
  const [tenant] = await authDb('admin').query<{ id: string }>(
    'select database_id as id from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  if (!tenant) throw new TenantNotFoundError(tenantId);
  return [tenant.id];
}

const isOpen = (task: EndedTask): boolean => task.state === 'queued' || task.state === 'running';

/**
 * The request a question is of: the caller's own, and for a repeat that of the task it names, since a
 * caller that gave no id gets a new one with each call. Every other part of the question is the caller's.
 */
async function requestAsked({ staffTask, requestId }: AdminContext): Promise<string> {
  if (staffTask === undefined) return requestId;
  const asked = UUID.test(staffTask) ? await requestOf(staffTask) : null;
  if (asked === null) throw contractError('NOT_FOUND');
  return asked;
}

const kindOf = (name: string): StaffTaskKind => {
  const kind = staffTaskKind(name);
  if (!kind) throw new TypeError(`runStaffTask: unknown kind ${name}`);
  return kind;
};

/** One tenant of a call, and what is asked about it. */
export interface StaffTaskAsk {
  tenantId: string;
  input: unknown;
  /** As in `StaffTaskQuestion`; the whole call, where a repeat must name the same tenants. */
  asked?: unknown;
}

export interface StaffTasksOfOptions {
  /**
   * A tenant that is gone, or of which a deletion runs, keeps no other from being asked: it has a task as they
   * do, which the runner refuses before anything is opened (`tenantOf` of the kind, `deletion_running`).
   */
  each?: boolean;
  /**
   * What is asked, in place of `asks`, decided in the transaction that makes the tasks; what it throws refuses
   * the call. `asks` then say only whose databases must be reached. Not called for a repeat.
   */
  inTurn?: (tx: SqlRunner) => Promise<readonly StaffTaskAsk[]>;
}

/** What the call of `context` asks, a question for each tenant (null: no one tenant). */
async function questionsOf(
  context: AdminContext,
  kind: StaffTaskKind,
  asks: readonly { tenantId: string | null; input: unknown; asked?: unknown }[],
): Promise<TaskQuestion[]> {
  const requestId = kind.perRequest ? await requestAsked(context) : null;
  return asks.map(({ tenantId, input, asked }) => ({
    kind: kind.name,
    tenantId: tenantId?.toLowerCase() ?? null,
    staffId: context.staff.staffId,
    input: JSON.stringify(
      requestId === null ? (input ?? null) : { ...(input as object), requestId },
    ),
    ...(asked === undefined ? {} : { asked: JSON.stringify(asked) }),
  }));
}

/** Looks until `over` what is seen, or for `STAFF_TASK_WAIT_MS`; what was seen last. */
export async function seenWithin<T>(
  look: () => Promise<T>,
  over: (seen: T) => boolean,
): Promise<T> {
  const from = performance.now();
  for (;;) {
    const seen = await look();
    const waited = performance.now() - from;
    if (over(seen) || waited >= STAFF_TASK_WAIT_MS) return seen;
    // Quick at first: most tasks take a few hundred milliseconds.
    const pause = waited < 1_000 ? 50 : 250;
    await new Promise((done) => setTimeout(done, Math.min(pause, STAFF_TASK_WAIT_MS - waited)));
  }
}

/** How a task ended: with what its kind answered, or with the error a request for it alone throws. */
export type StaffTaskEnd<O = unknown> =
  | ({ ok: true } & StaffTaskAnswer<O>)
  | { ok: false; error: unknown };

/** How a task that is no longer open ended. */
function endOf<O>(task: EndedTask, tenantId: string | null): StaffTaskEnd<O> {
  if (task.state === 'expired') return { ok: false, error: conflict('task_expired') };
  if (task.state === 'failed') {
    return { ok: false, error: thrownFor(task.error ?? { type: 'internal' }, tenantId) };
  }
  if (task.result === null) return { ok: false, error: contractError('NOT_FOUND') };
  return { ok: true, ...(JSON.parse(task.result) as StaffTaskAnswer<O>) };
}

/** Whether what the task answered is still there: 10 minutes after its end it is cleared. */
const isKept = ({ state, result, error }: EndedTask): boolean =>
  state === 'done'
    ? result !== null
    : !(state === 'failed' && error?.type === 'contract' && error.message === undefined);

/** A question about one tenant (null: no one tenant) to the kind `name`. */
export interface StaffTaskQuestion {
  name: string;
  tenantId: string | null;
  input: unknown;
  /**
   * What the person asked, where `input` is only what the request made of it: a repeated call, which makes
   * nothing, is known by this. Default: the input.
   */
  asked?: unknown;
}

/** Makes the task of a question, or joins the open one, and starts a pass. Answers its id, and waits for nothing. */
export async function startStaffTask(
  context: AdminContext,
  question: StaffTaskQuestion,
): Promise<string> {
  const { name, tenantId, input } = question;
  const kind = kindOf(name);
  // A new task is of this request, whatever task the header names.
  const { staffTask: _named, ...own } = context;
  const [row] = (await questionsOf(own, kind, [question])) as [TaskQuestion];
  if (tenantId !== null && kind.access !== null) await refuseDeletion(tenantId);
  await needBackground(await databasesOf(kind, tenantId, input), kind.anyDatabase);
  const id = await queueTask(row, context.requestId);
  startPass();
  return id;
}

/** Waits for the task `id` when it is that of the same question, and answers what it answered. */
export async function answerOfStaffTask<O>(
  context: AdminContext,
  asks: StaffTaskQuestion,
  id: string,
): Promise<O> {
  const { name, tenantId } = asks;
  const [question] = (await questionsOf(context, kindOf(name), [asks])) as [TaskQuestion];
  const task = await seenWithin(
    () => taskOf(id, question),
    (seen) => !seen || !isOpen(seen),
  );
  if (!task) throw contractError('NOT_FOUND');
  if (isOpen(task)) throw conflict('task_pending', [id]);
  const end = endOf<O>(task, tenantId);
  if (!end.ok) throw end.error;
  if (end.audit) await context.audit.record(undefined, end.audit);
  return end.output;
}

/**
 * The answer of the task a repeated call names in its header, when it asks the same. A procedure whose own
 * checks a repeat may no longer pass calls this before them.
 */
export async function repeatedStaffTask<O>(
  context: AdminContext,
  id: string,
  asks: StaffTaskQuestion,
): Promise<O> {
  const [question] = (await questionsOf(context, kindOf(asks.name), [asks])) as [TaskQuestion];
  const task = UUID.test(id) ? await taskOf(id, question) : null;
  if (!task) throw contractError('NOT_FOUND');
  if (isOpen(task)) startPass();
  return answerOfStaffTask(context, asks, id);
}

/**
 * Has the kind `name` do its work for `input` in the tenant `tenantId` (null: no one tenant) and
 * answers what it answered; see the top of this file. A call that carries the header goes to its task
 * at once.
 */
export async function runStaffTask<O>(
  context: AdminContext,
  name: string,
  tenantId: string | null,
  input: unknown,
): Promise<O> {
  const question = { name, tenantId, input };
  return context.staffTask === undefined
    ? answerOfStaffTask(context, question, await startStaffTask(context, question))
    : repeatedStaffTask(context, context.staffTask, question);
}

/** The databases the tasks of a call open, each once. */
async function databasesOfAll(
  kind: StaffTaskKind,
  asks: readonly StaffTaskAsk[],
  each: boolean,
): Promise<string[]> {
  const ids: string[] = [];
  if (kind.databasesOf) {
    for (const { input } of asks) ids.push(...(await kind.databasesOf(input)));
  } else {
    const tenants = await authDb('admin').query<{ tenant: string; id: string }>(
      `select id::text as tenant, database_id as id from platform.tenants
        where id = any($1::uuid[])`,
      [asks.map(({ tenantId }) => tenantId)],
    );
    const databases = new Map(tenants.map(({ tenant, id }) => [tenant, id]));
    for (const { tenantId } of asks) {
      const id = databases.get(tenantId.toLowerCase());
      if (id !== undefined) ids.push(id);
      else if (!each) throw new TenantNotFoundError(tenantId);
    }
  }
  return [...new Set(ids.map((id) => id.toLowerCase()))];
}

/** Makes the tasks of a call, or joins those that are open; none when one of them may not be made. */
async function madeTasks(
  context: AdminContext,
  kind: StaffTaskKind,
  asks: readonly StaffTaskAsk[],
  { each = false, inTurn }: StaffTasksOfOptions,
): Promise<string[]> {
  const ids = asks.map(({ tenantId }) => tenantId);
  if (!each && kind.access !== null && (await anyDeletionRunning(ids))) {
    throw conflict('deletion_running');
  }
  await needBackground(await databasesOfAll(kind, asks, each), kind.anyDatabase);
  return queueTasks(
    inTurn
      ? async (tx) => questionsOf(context, kind, await inTurn(tx))
      : await questionsOf(context, kind, asks),
    context.requestId,
  );
}

/** The tasks of the call whose first task is `first`, when this call asks the same. */
async function namedTasks(first: string, questions: readonly TaskQuestion[]): Promise<string[]> {
  const [question] = questions;
  if (!question || !UUID.test(first) || !(await taskOf(first, question))) {
    throw contractError('NOT_FOUND');
  }
  const ids = await tasksAgain(first, questions);
  if (!ids.every((id) => id !== null)) throw contractError('NOT_FOUND');
  return ids;
}

/**
 * Has the kind `name` do its work in several tenants, a task for each of `asks` (one for each tenant at
 * most), and answers how each ended, in the order asked. The caller decides what one that failed, expired
 * or was interrupted means, and writes what an `audit` says. It throws for the call as a whole, and then
 * answers nothing of any task: what keeps one of them from being made (none is made then), `task_pending`
 * with the id of the first while one is open, and `NOT_FOUND` for a repeated call one of whose tasks or
 * answers is gone. A repeated call names the first task and asks the same: the others are found by what
 * they were asked, and none is made.
 */
export async function runStaffTasksOf<O>(
  context: AdminContext,
  name: string,
  asks: readonly StaffTaskAsk[],
  options: StaffTasksOfOptions = {},
): Promise<StaffTaskEnd<O>[]> {
  const kind = kindOf(name);
  if (new Set(asks.map(({ tenantId }) => tenantId.toLowerCase())).size < asks.length) {
    throw new TypeError(`runStaffTasksOf: ${name} is asked twice about one tenant`);
  }
  if (asks.length === 0) return [];
  const ids =
    context.staffTask === undefined
      ? await madeTasks(context, kind, asks, options)
      : await namedTasks(context.staffTask, await questionsOf(context, kind, asks));
  if (context.staffTask === undefined || (await anyOpen(ids))) startPass();
  const open = await seenWithin(
    () => anyOpen(ids),
    (seen) => !seen,
  );
  if (open) throw conflict('task_pending', ids.slice(0, 1));
  return (await tasksOf(ids)).map((task, i) => {
    if (!task || !isKept(task)) throw contractError('NOT_FOUND');
    return endOf<O>(task, asks[i]?.tenantId ?? null);
  });
}
