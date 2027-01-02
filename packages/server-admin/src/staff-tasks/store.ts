// The rows of `platform.staff_tenant_tasks` (migration 1207; track T12H): the statements of the
// request (`request.ts`) and of the runner (`runner.ts`). Every time is the platform database's, so the
// clocks of the hosts do not matter.
//
// A claim is a lease under a name of its own. Every later write of its holder names it and asks that
// it still runs, so a holder whose lease ran out changes nothing, taken over or not.
import { createHash } from 'node:crypto';
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { staffAudit, storableJson } from '../audit.ts';
import type { StoredError } from './errors.ts';
import { staffTaskKind, staffTaskKinds } from './kinds.ts';

/** How long a claim lasts: far longer than any kind may take (`STAFF_TASK_TAKES_MAX_MS`). */
export const STAFF_TASK_LEASE_SECONDS = 60;

export type StaffTaskState = 'queued' | 'running' | 'done' | 'failed' | 'expired';

/** Who asks for what: two requests that agree in all of it are the same question. */
export interface TaskQuestion {
  kind: string;
  tenantId: string | null;
  staffId: string;
  /** The JSON text of the input. */
  input: string;
  /**
   * The JSON text of what the request was asked, where the input is only what the request made of it: the
   * comparison (`input_hash`) is over this text then. Default: the input.
   */
  asked?: string;
}

/** What a task row says of its request, as the audit row of that request has it. */
interface TaskRow {
  id: string;
  kind: string;
  tenantId: string | null;
  staffId: string;
  requestId: string;
  auditId: string;
  input: string;
}

export interface ClaimedTask extends TaskRow {
  /** The name of this claim. */
  lease: string;
}

export interface EndedTask {
  state: StaffTaskState;
  /** The JSON text `{ output, audit }`; null when there is none (any more). */
  result: string | null;
  error: StoredError | null;
}

const admin = () => authDb('admin');
export const taskTarget = (id: string): string => `task:${id}`;
/** The hash by which a task is bound to its audit row: over the very text the row keeps. */
export const inputHash = (input: string): string =>
  createHash('sha256').update(input, 'utf8').digest('hex');

/** Whether the row says what the append-only row of its request says. */
export async function asAudited(task: TaskRow, db: SqlRunner = admin()): Promise<boolean> {
  const [row] = await db.query<{
    staffId: string | null;
    action: string;
    target: string | null;
    detail: Record<string, unknown> | null;
  }>(
    `select staff_id::text as "staffId", action, target, detail from platform.staff_audit
      where id = $1::uuid`,
    [task.auditId],
  );
  return (
    row !== undefined &&
    row.action === 'staff_task.queued' &&
    row.target === taskTarget(task.id) &&
    row.staffId === task.staffId &&
    row.detail?.kind === task.kind &&
    row.detail.tenantId === task.tenantId &&
    row.detail.requestId === task.requestId &&
    row.detail.inputHash === inputHash(task.input)
  );
}

/** Leaves the row `staff_task.ended` of a task; `staffId` only of one that proved who asked. */
const endedAudit = (
  tx: SqlRunner,
  task: { id: string; state: string; staffId?: string | null; requestId?: string },
) =>
  staffAudit(
    {
      id: newId(),
      staffId: task.staffId ?? null,
      procedure: 'staff_task.ended',
      target: taskTarget(task.id),
      input: null,
      requestId: task.requestId ?? 'staff-tasks',
      detail: { state: task.state },
    },
    tx,
  );

const TASK_ROW = `t.id::text as id, t.kind, t.tenant_id::text as "tenantId",
                t.staff_id::text as "staffId", t.request_id as "requestId",
                t.audit_id::text as "auditId", coalesce(t.input::text, '') as input`;

/** What the kind of a task that ends without an answer takes back. */
const takeBack = async ({ kind, input }: TaskRow, tx: SqlRunner): Promise<void> =>
  staffTaskKind(kind)?.withoutAnswer?.(JSON.parse(input), tx);
/** `takeBack` of a task that a clean-up ended: only when its row says what its audit row says. */
const takeBackAudited = async (row: TaskRow, tx: SqlRunner): Promise<void> => {
  if (staffTaskKind(row.kind)?.withoutAnswer && (await asAudited(row, tx))) await takeBack(row, tx);
};

/** Expires, interrupts, clears and deletes what is due; the tasks it ended. In the caller's transaction. */
async function cleanOn(tx: SqlRunner): Promise<{ id: string; state: string }[]> {
  // The clean-up clears the input of what it ends, and some kinds have something to take back then: so it
  // is read before. No lock: an input never changes, and what ended is what the clean-up says.
  const kinds = staffTaskKinds().filter((kind) => kind.withoutAnswer);
  const old = await tx.query<TaskRow & Record<string, unknown>>(
    `select ${TASK_ROW} from platform.staff_tenant_tasks t
      where t.kind = any($1::text[]) and t.created_at < now() - interval '10 minutes'
        and t.state in ('queued', 'running')`,
    [kinds.map((kind) => kind.name)],
  );
  const ended = await tx.query<{ id: string; state: string }>(
    'select task_id::text as id, ended_as as state from platform_api.staff_tasks_clean()',
  );
  for (const task of ended) {
    await endedAudit(tx, task);
    const row = old.find(({ id }) => id === task.id);
    if (row) await takeBackAudited(row, tx);
  }
  return ended;
}

/**
 * Ends what is overdue, whatever database it is about, and clears what ended. `once`: the kinds that
 * run at most once; one of them that began and whose lease is over is `interrupted`, for a person to
 * decide. Answers the states of the tasks it ended.
 */
export function tidyTasks(once: readonly string[]): Promise<string[]> {
  return admin().transaction(async (tx) => {
    const interrupted = await tx.query<TaskRow & Record<string, unknown>>(
      `update platform.staff_tenant_tasks t
          set state = 'failed', error = '{"type": "interrupted"}', finished_at = now(),
              lease_owner = null, lease_until = null
        where t.id in (select id from platform.staff_tenant_tasks
                        where state = 'running' and lease_until < now() and kind = any($1::text[])
                          for update skip locked)
        returning ${TASK_ROW}`,
      [once],
    );
    for (const task of interrupted) {
      await endedAudit(tx, { id: task.id, state: 'failed' });
      // Before the clean-up below, which clears the input.
      await takeBackAudited(task, tx);
    }
    const cleaned = await cleanOn(tx);
    return [...interrupted.map(() => 'interrupted'), ...cleaned.map((task) => task.state)];
  });
}

/**
 * Ends what waited too long, for a request that meets what such a task left behind; of the kinds `once` also
 * those whose runner died.
 */
export const endOverdueTasks = async (once: readonly string[] = []): Promise<void> =>
  void (await tidyTasks(once));

const SAME = `kind = $1 and tenant_id is not distinct from $2::uuid and staff_id = $3::uuid
              and input_hash = $4`;
const questionHash = (q: TaskQuestion): string => inputHash(q.asked ?? q.input);
const sameParams = (q: TaskQuestion) => [q.kind, q.tenantId, q.staffId, questionHash(q)];
/** The pause before another turn beside an open task that is about to end. */
const TURN_MS = 200;

/**
 * Makes the task of a question with its row in `platform.staff_audit`, in one transaction, or joins
 * the open one of the same question. Answers its id.
 */
export async function queueTask(question: TaskQuestion, requestId: string): Promise<string> {
  const { kind, tenantId, staffId, input } = question;
  for (let i = 0; i < 5; i += 1) {
    const id = newId();
    const auditId = newId();
    const made = await admin().transaction(async (tx) => {
      const rows = await tx.query(
        `insert into platform.staff_tenant_tasks
           (kind, tenant_id, staff_id, input_hash, id, request_id, audit_id, input)
         values ($1, $2::uuid, $3::uuid, $4, $5::uuid, $6, $7::uuid, $8::text::json)
         on conflict do nothing returning id`,
        [...sameParams(question), id, requestId, auditId, input],
      );
      if (rows.length === 0) return false;
      await staffAudit(
        {
          id: auditId,
          staffId,
          procedure: 'staff_task.queued',
          target: taskTarget(id),
          input: null,
          requestId,
          detail: { kind, tenantId, inputHash: inputHash(input) },
        },
        tx,
      );
      return true;
    });
    if (made) return id;
    // One that is overdue is no task to join: it ends here, and the next turn makes a new one.
    await tidyTasks([]);
    const [open] = await admin().query<{ id: string; input: string | null }>(
      `select id::text as id, input::text as input from platform.staff_tenant_tasks
        where ${SAME} and state in ('queued', 'running')`,
      sameParams(question),
    );
    if (open && (question.asked === undefined || open.input === input)) return open.id;
    // The same was asked, and that task works with what an earlier request made: none of this one's.
    if (open) await new Promise((done) => setTimeout(done, TURN_MS));
  }
  throw new Error('a staff task could be neither made nor joined');
}

/** The task `id` when it is that of the same question; null otherwise. */
export async function taskOf(id: string, question: TaskQuestion): Promise<EndedTask | null> {
  const [row] = await admin().query<{
    state: StaffTaskState;
    result: string | null;
    error: unknown;
  }>(
    `select state, result::text as result, error from platform.staff_tenant_tasks
      where ${SAME} and id = $5::uuid`,
    [...sameParams(question), id],
  );
  return row
    ? { state: row.state, result: row.result, error: row.error as StoredError | null }
    : null;
}

/** The request that made the task `id`, whoever asks for what; null when there is no such task. */
export async function requestOf(id: string): Promise<string | null> {
  const [row] = await admin().query<{ requestId: string }>(
    'select request_id as "requestId" from platform.staff_tenant_tasks where id = $1::uuid',
    [id],
  );
  return row?.requestId ?? null;
}

/** The questions of one call, a column each; all are of one kind and one staff member. */
const columnsOf = (questions: readonly TaskQuestion[]) => [
  questions.map((q) => q.tenantId),
  questions.map(questionHash),
];

/** Undoes what an attempt of `queueTasks` made. */
class NotAllMadeError extends Error {}

/**
 * `queueTask` for the questions of one call, all of one kind and staff member and each of another
 * tenant: in one transaction each is made with its audit row, or its open task is joined; or nothing is
 * made at all. Answers the ids in the order of the questions. Questions given as a function are asked for first
 * thing in that transaction; what it throws, nothing is made.
 */
export async function queueTasks(
  given: readonly TaskQuestion[] | ((tx: SqlRunner) => Promise<readonly TaskQuestion[]>),
  requestId: string,
): Promise<string[]> {
  const attempt = async (tx: SqlRunner): Promise<string[]> => {
    const questions = typeof given === 'function' ? await given(tx) : given;
    const [first] = questions;
    if (!first) return [];
    const { kind, staffId } = first;
    const [tenants, hashes] = columnsOf(questions);
    // A pass takes the tasks of one moment in the order of their ids: the first asked is done first.
    const rows = questions.map((q) => ({ ...q, id: newId(), auditId: newId() }));
    // Made in the order of the tenants, so that two calls never wait for each other.
    const inserted = await tx.query<{ id: string }>(
      `insert into platform.staff_tenant_tasks
         (kind, tenant_id, staff_id, input_hash, id, request_id, audit_id, input)
       select $1, q.tenant_id, $2::uuid, q.input_hash, q.id, $3, q.audit_id, q.input::json
         from unnest($4::uuid[], $5::text[], $6::uuid[], $7::uuid[], $8::text[])
              as q(tenant_id, input_hash, id, audit_id, input)
        order by q.tenant_id
       on conflict do nothing returning id::text as id`,
      [
        ...[kind, staffId, requestId, tenants, hashes],
        ...[rows.map((r) => r.id), rows.map((r) => r.auditId), rows.map((r) => r.input)],
      ],
    );
    const made = new Set(inserted.map(({ id }) => id));
    // One that was not made met an open task. Of the tasks of its question that is the open one, else the
    // one that ended last: it ended since the insert, and is joined as it is. One that is overdue, or
    // expired since, is no task to join, and no older one stands in for it.
    const met =
      made.size === rows.length
        ? []
        : await tx.query<{ n: number; id: string; joins: boolean }>(
            `select distinct on (q.n) q.n::int as n, t.id::text as id,
                    (t.state in ('done', 'failed')
                     or (t.state in ('queued', 'running')
                         and (t.created_at >= now() - interval '10 minutes'
                              or coalesce(t.lease_until >= now(), false)))) as joins
               from unnest($3::uuid[], $4::text[]) with ordinality as q(tenant_id, input_hash, n)
               join platform.staff_tenant_tasks t
                 on t.tenant_id is not distinct from q.tenant_id and t.input_hash = q.input_hash
              where t.kind = $1 and t.staff_id = $2::uuid
              order by q.n, t.finished_at desc nulls first`,
            [kind, staffId, tenants, hashes],
          );
    const joined = new Map(met.filter(({ joins }) => joins).map(({ n, id }) => [n - 1, id]));
    const ids = rows.map(({ id }, i) => (made.has(id) ? id : joined.get(i)));
    if (!ids.every((id) => id !== undefined)) throw new NotAllMadeError();
    // One after the other: sent at once on this one connection they took twice as long (measured).
    for (const { id, auditId, tenantId, input } of rows) {
      if (!made.has(id)) continue;
      await staffAudit(
        {
          id: auditId,
          staffId,
          procedure: 'staff_task.queued',
          target: taskTarget(id),
          input: null,
          requestId,
          detail: { kind, tenantId, inputHash: inputHash(input) },
        },
        tx,
      );
    }
    return ids;
  };
  if (typeof given !== 'function' && given.length === 0) return [];
  for (let i = 0; i < 5; i += 1) {
    try {
      return await admin().transaction(attempt);
    } catch (error) {
      if (!(error instanceof NotAllMadeError)) throw error;
    }
    // One is overdue and ends here, or is gone: the next turn makes a new one.
    await tidyTasks([]);
  }
  throw new Error('the staff tasks of a call could be neither made nor joined');
}

/**
 * The tasks a repeated call asks for again, in the order of its questions; `first` is that of the first
 * question. Of each other question: the one made together with the first, else the newest made by its request,
 * else the newest whose answer is kept. Null for one that has none.
 */
export async function tasksAgain(
  first: string,
  questions: readonly TaskQuestion[],
): Promise<(string | null)[]> {
  const [{ kind, staffId } = { kind: '', staffId: null }] = questions;
  const found = await admin().query<{ n: number; id: string }>(
    `select distinct on (q.n) q.n::int as n, t.id::text as id
       from unnest($4::uuid[], $5::text[]) with ordinality as q(tenant_id, input_hash, n)
       join platform.staff_tenant_tasks t
         on t.tenant_id is not distinct from q.tenant_id and t.input_hash = q.input_hash
       join platform.staff_tenant_tasks f on f.id = $3::uuid
      where t.kind = $1 and t.staff_id = $2::uuid
        and (t.request_id = f.request_id or t.finished_at is null
             or t.finished_at >= now() - interval '10 minutes')
      order by q.n, t.request_id = f.request_id desc,
               t.request_id = f.request_id and t.created_at = f.created_at desc,
               t.created_at desc, t.id desc`,
    [kind, staffId, first, ...columnsOf(questions)],
  );
  const byPlace = new Map(found.map(({ n, id }) => [n - 1, id]));
  return questions.map((_, i) => (i === 0 ? first : (byPlace.get(i) ?? null)));
}

/**
 * The tenants of the tasks that were made in one transaction with the task `id` of this kind and staff member,
 * in the order they were asked; none when there is no such task. Their ids rise in that order.
 */
export async function tenantsMadeWith(
  id: string,
  kind: string,
  staffId: string,
): Promise<string[]> {
  const rows = await admin().query<{ tenant: string }>(
    `select t.tenant_id::text as tenant from platform.staff_tenant_tasks f
       join platform.staff_tenant_tasks t
         on t.kind = f.kind and t.staff_id = f.staff_id and t.input_hash = f.input_hash
        and t.request_id = f.request_id and t.created_at = f.created_at
      where f.id = $1::uuid and f.kind = $2 and f.staff_id = $3::uuid order by t.id`,
    [id, kind, staffId],
  );
  return rows.map(({ tenant }) => tenant);
}

/** Whether one of these tasks has not ended. */
export async function anyOpen(ids: readonly string[]): Promise<boolean> {
  const open = await admin().query(
    `select 1 as one from platform.staff_tenant_tasks
      where id = any($1::uuid[]) and state in ('queued', 'running') limit 1`,
    [ids],
  );
  return open.length > 0;
}

/** These tasks as they are, in the order of `ids`; null for one that is gone. */
export async function tasksOf(ids: readonly string[]): Promise<(EndedTask | null)[]> {
  const rows = await admin().query<EndedTask & { id: string } & Record<string, unknown>>(
    `select id::text as id, state, result::text as result, error from platform.staff_tenant_tasks
      where id = any($1::uuid[])`,
    [ids],
  );
  const byId = new Map(rows.map(({ id, state, result, error }) => [id, { state, result, error }]));
  return ids.map((id) => byId.get(id.toLowerCase()) ?? null);
}

/** What a runner may take now: a task that waits, or a read whose runner died. */
const DUE = `(t.created_at >= now() - interval '10 minutes'
              and (t.state = 'queued'
                   or (t.state = 'running' and t.lease_until < now() and t.kind = any($1::text[]))))`;

export interface DueTask {
  id: string;
  kind: string;
  input: string | null;
  /** The database of its tenant; null without a tenant, or when that is gone. */
  databaseId: string | null;
}

/** The tasks of `kinds` that are due, the oldest first. `again`: the kinds that may run again. */
export async function dueTasks(
  kinds: readonly string[],
  again: readonly string[],
): Promise<DueTask[]> {
  return admin().query<DueTask & Record<string, unknown>>(
    `select t.id::text as id, t.kind, t.input::text as input, lower(p.database_id) as "databaseId"
       from platform.staff_tenant_tasks t left join platform.tenants p on p.id = t.tenant_id
      where ${DUE} and t.kind = any($2::text[])
      order by t.created_at, t.id`,
    [again, kinds],
  );
}

/** Claims the task `id` when it is still due; null when another was faster. */
export async function claimTask(id: string, again: readonly string[]): Promise<ClaimedTask | null> {
  const lease = newId();
  const [row] = await admin().query<Omit<ClaimedTask, 'lease'> & Record<string, unknown>>(
    `update platform.staff_tenant_tasks t
        set state = 'running', lease_owner = $3::uuid, started_at = now(),
            lease_until = now() + make_interval(secs => ${STAFF_TASK_LEASE_SECONDS})
      where t.id = $2::uuid and ${DUE}
      returning ${TASK_ROW}`,
    [again, id, lease],
  );
  return row ? { ...row, lease } : null;
}

const HELD = `id = $1::uuid and lease_owner = $2::uuid and state = 'running' and lease_until >= now()`;

async function held(
  db: SqlRunner,
  task: ClaimedTask,
  set: string,
  params: unknown[] = [],
): Promise<boolean> {
  const rows = await db.query(
    `update platform.staff_tenant_tasks set ${set} where ${HELD} returning id`,
    [task.id, task.lease, ...params],
  );
  return rows.length === 1;
}

/** Begins the lease anew; false when it is lost. */
export const holdTask = (task: ClaimedTask): Promise<boolean> =>
  held(admin(), task, `lease_until = now() + make_interval(secs => ${STAFF_TASK_LEASE_SECONDS})`);

/** Leaves the task to a host that reaches its database; its time goes on. */
export const releaseTask = (task: ClaimedTask): Promise<boolean> =>
  held(
    admin(),
    task,
    `state = 'queued', lease_owner = null, lease_until = null, started_at = null`,
  );

/**
 * Ends the task: its state, its audit row and the clearing of its input commit together. `proven`:
 * the staff member of its row is the one who asked. False when the lease is lost: nothing is written.
 */
export function endTask(
  task: ClaimedTask,
  end: { result: string } | { error: StoredError },
  proven: boolean,
): Promise<boolean> {
  const state = 'result' in end ? 'done' : 'failed';
  return admin().transaction(async (tx) => {
    const ok = await held(
      tx,
      task,
      `state = $3, result = $4::text::json, error = $5::text::jsonb, finished_at = now(),
       lease_owner = null, lease_until = null`,
      [
        state,
        'result' in end ? end.result : null,
        'error' in end ? storableJson(JSON.stringify(end.error)) : null,
      ],
    );
    if (!ok) return false;
    const { id, requestId, staffId } = task;
    await endedAudit(tx, { id, requestId, state, staffId: proven ? staffId : null });
    if ('error' in end && proven) await takeBack(task, tx);
    await cleanOn(tx);
    return true;
  });
}
