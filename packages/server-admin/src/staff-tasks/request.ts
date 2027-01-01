// What a staff procedure does instead of opening a tenant database (track T12H): it writes a task,
// starts a pass of the runner and waits for the answer.
//
//   runStaffTask(context, 'jobs.retry', tenantId, input)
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
import { authDb, TenantNotFoundError } from '@erp/db';
import { unreachedOf } from '../fleet/unreached.ts';
import { databaseSleeps, evidenceFresh } from '../ops/look.ts';
import type { AdminContext } from '../procedures/base.ts';
import { conflict, refuseDeletion } from './access-log.ts';
import { contractError, thrownFor } from './errors.ts';
import { type StaffTaskAnswer, type StaffTaskKind, staffTaskKind } from './kinds.ts';
import { outsideRequest, startPass } from './start.ts';
import { type EndedTask, queueTask, requestOf, type TaskQuestion, taskOf } from './store.ts';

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

/** The task once it ended, or as it is after `STAFF_TASK_WAIT_MS`; null when it is gone. */
async function ended(id: string, question: TaskQuestion): Promise<EndedTask | null> {
  const from = performance.now();
  for (;;) {
    const task = await taskOf(id, question);
    const waited = performance.now() - from;
    if (!task || !isOpen(task) || waited >= STAFF_TASK_WAIT_MS) return task;
    // Quick at first: most tasks take a few hundred milliseconds.
    const pause = waited < 1_000 ? 50 : 250;
    await new Promise((done) => setTimeout(done, Math.min(pause, STAFF_TASK_WAIT_MS - waited)));
  }
}

/**
 * Has the kind `name` do its work for `input` in the tenant `tenantId` (null: no one tenant) and
 * answers what it answered; see the top of this file. A call that carries the header goes to its task
 * at once, so a procedure whose own checks a repeat may no longer pass calls this before them when
 * `context.staffTask` is set.
 */
export async function runStaffTask<O>(
  context: AdminContext,
  name: string,
  tenantId: string | null,
  input: unknown,
): Promise<O> {
  const kind = staffTaskKind(name);
  if (!kind) throw new TypeError(`runStaffTask: unknown kind ${name}`);
  const text = kind.perRequest
    ? { ...(input as object), requestId: await requestAsked(context) }
    : (input ?? null);
  const question: TaskQuestion = {
    kind: name,
    tenantId: tenantId?.toLowerCase() ?? null,
    staffId: context.staff.staffId,
    input: JSON.stringify(text),
  };
  let id = context.staffTask;
  if (id === undefined) {
    if (tenantId !== null && kind.access !== null) await refuseDeletion(tenantId);
    const databases = await databasesOf(kind, tenantId, input);
    const run = await Promise.all(databases.map(backgroundRuns));
    if (run.includes(false)) throw conflict('background_off');
    id = await queueTask(question, context.requestId);
    startPass();
  } else {
    const task = UUID.test(id) ? await taskOf(id, question) : null;
    if (!task) throw contractError('NOT_FOUND');
    if (isOpen(task)) startPass();
  }
  const task = await ended(id, question);
  if (!task) throw contractError('NOT_FOUND');
  if (isOpen(task)) throw conflict('task_pending', [id]);
  if (task.state === 'expired') throw conflict('task_expired');
  if (task.state === 'failed') throw thrownFor(task.error ?? { type: 'internal' }, tenantId);
  if (task.result === null) throw contractError('NOT_FOUND');
  const { output, audit } = JSON.parse(task.result) as StaffTaskAnswer<O>;
  if (audit) await context.audit.record(undefined, audit);
  return output;
}
