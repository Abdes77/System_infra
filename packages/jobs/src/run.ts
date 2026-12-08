// One run of one queue job (docs/design/part-02.md sections 2.3 to 2.6 and 4, "One run"). The
// tenant of a run comes only from the queue job's data, and the event is read inside that
// tenant, so a job naming tenant B with an outbox id of tenant A finds nothing. Nothing of an
// error but a code and a scrubbed message reaches the queue or the log.
import {
  type Change,
  commitChange,
  currentDbRole,
  type DbRole,
  failEvent,
  getTenantDb,
  type Json,
  markEventDone,
  platformApi,
  recordEventDone,
  settleEvents,
  type TenantDb,
  TenantNotFoundError,
} from '@erp/db';
import {
  parseQueueData,
  type Queue,
  type QueueJob,
  type QueueJobData,
  SETTLE_JOB,
} from '@erp/db/queue';
import {
  type JobContext,
  type JobDef,
  type JobResult,
  jobByName,
  scrubMessage,
  subscribersOf,
} from './registry.ts';

/** The time limit of one run (design 2.5); pg-boss's expiry of 30 s is the backstop. */
export const RUN_LIMIT_MS = 20_000;
const MAX_MESSAGE = 500;
const CODE = /^[A-Za-z0-9_.-]{1,64}$/;

/** What became of a run: done, ended quietly, continued, or failed. */
export type RunOutcome = 'done' | 'skipped' | 'again' | 'failed';

export interface RunJobOptions {
  /** The queue the job was fetched from. */
  queue: Queue;
  /** The process's database role (default `currentDbRole()`). */
  role?: DbRole;
  /** The job names subscribed to a topic (default: the registry's `subscribersOf`). */
  subscribersOf?: (topic: string) => readonly string[];
  /** The time limit of the handler in milliseconds (default 20000; tests pass less). */
  timeLimitMs?: number;
}

/** A failure the runner names itself: a fixed code and a fixed text, nothing of the data. */
class RunFailure extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'RunFailure';
    this.code = code;
  }
}

const timeoutFailure = (ms: number) =>
  new RunFailure('timeout', `The job ran longer than its limit of ${ms} ms.`);

type Decision =
  | { kind: 'done' | 'skipped' }
  | { kind: 'again'; afterSeconds: number; data: QueueJobData; def: JobDef }
  | { kind: 'failed'; code: string; message: string };

interface EventRow {
  id: string;
  topic: string;
  payload: Json;
  created_at: Date;
  processed: boolean;
  done: boolean;
}

/** The outbox row `ref` of this tenant with whether it is processed or done for `job`. */
async function loadEvent(db: TenantDb, ref: string, job: string): Promise<EventRow | null> {
  const rows = await db.read((tx) =>
    tx.query<EventRow & Record<string, unknown>>(
      `select o.id::text as id, o.topic, o.payload, o.created_at,
              o.processed_at is not null as processed,
              exists (select from tenant.jobs_done d
                       where d.tenant_id = o.tenant_id and d.outbox_id = o.id and d.job = $3)
                as done
         from tenant.outbox o
        where o.tenant_id = $1::uuid and o.id = $2::uuid`,
      [tx.tenantId, ref, job],
    ),
  );
  return rows[0] ?? null;
}

const defaultSubscribers = (topic: string): string[] => subscribersOf(topic).map((j) => j.name);

/** The `{ code, message }` of a thrown value: nothing else of it is ever passed on. */
function failureOf(error: unknown): { code: string; message: string } {
  if (error instanceof RunFailure) return { code: error.code, message: error.message };
  const e = error as { code?: unknown; message?: unknown } | null | undefined;
  const code = typeof e?.code === 'string' && CODE.test(e.code) ? e.code : 'error';
  return { code, message: scrubMessage(String(e?.message)).slice(0, MAX_MESSAGE) };
}

function againSeconds(result: JobResult): number | null {
  if (typeof result !== 'object' || result === null || !('again' in result)) return null;
  const after = (result.again as { afterSeconds?: unknown } | null | undefined)?.afterSeconds;
  return typeof after === 'number' && Number.isFinite(after) && after > 0 ? after : 0;
}

/** Runs the handler with the time limit; a run that is cut off cannot commit afterwards. */
async function runHandler(
  fetched: QueueJob,
  data: QueueJobData,
  def: JobDef,
  db: TenantDb,
  event: JobContext['event'],
  subscribers: readonly string[],
  limitMs: number,
): Promise<JobResult> {
  const controller = new AbortController();
  const cut = () => {
    if (controller.signal.aborted) throw timeoutFailure(limitMs);
  };
  const ref = data.ref;
  const ctx: JobContext = {
    job: def.name,
    tenantId: data.tenantId,
    attempt: fetched.attempt,
    lastAttempt: fetched.lastAttempt,
    signal: controller.signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${fetched.id}` },
    ...(event ? { event } : {}),
    idempotencyKey: event
      ? `${def.name}:${event.id}`
      : `${def.name}:${data.tenantId}:${fetched.createdOn.toISOString()}`,
    commit<T>(change: Change<T>): Promise<T> {
      cut();
      // The change as given, with "done" recorded in its own transaction; `events` is the last
      // step before the commit, so a run cut off meanwhile rolls back.
      const wrapped = Object.create(change) as Change<T>;
      wrapped.apply = async (tx) => {
        cut();
        const result = await change.apply(tx);
        if (ref) await recordEventDone(tx, ref, def.name, subscribers);
        return result;
      };
      wrapped.events = (result) => {
        cut();
        return change.events(result);
      };
      return commitChange(db, wrapped);
    },
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort(timeoutFailure(limitMs));
      reject(timeoutFailure(limitMs));
    }, limitMs);
  });
  const running = Promise.resolve().then(() => def.handler(ctx));
  // The handler may go on after the limit; what it throws then is not this run's.
  running.catch(() => {});
  try {
    return await Promise.race([running, limit]);
  } catch (error) {
    throw controller.signal.aborted ? timeoutFailure(limitMs) : error;
  } finally {
    clearTimeout(timer);
  }
}

async function decide(
  fetched: QueueJob,
  data: QueueJobData,
  role: DbRole,
  options: RunJobOptions,
): Promise<Decision> {
  const { tenantId, ref } = data;
  if (data.job === SETTLE_JOB) {
    await settleEvents(getTenantDb(tenantId, role), data.refs ?? []);
    return { kind: 'done' };
  }
  const def = jobByName(data.job);
  if (!def) {
    throw new RunFailure('unknown_job', `The job "${data.job}" is not known to this process.`);
  }
  const runtime = await platformApi(role).tenant_runtime(tenantId);
  if (!runtime || runtime.status === 'closed') return { kind: 'skipped' };
  const db = getTenantDb(tenantId, role);
  const subscribers = options.subscribersOf ?? defaultSubscribers;
  // The event is read inside the job's tenant before anything is recorded, so an outbox id of
  // another tenant leaves no trace, not even a "done" for a missing feature.
  let event: JobContext['event'];
  let names: readonly string[] = [];
  if (ref) {
    const row = await loadEvent(db, ref, def.name);
    if (!row || row.processed || row.done) return { kind: 'skipped' };
    event = {
      id: row.id,
      topic: row.topic,
      payload: row.payload,
      createdAt: new Date(row.created_at),
    };
    names = [...subscribers(row.topic)];
  }
  // `admin.core` is no tenant's feature: staff jobs are not checked.
  if (def.queue !== 'staff' && !runtime.features.includes(def.feature)) {
    if (ref) await markEventDone(db, ref, def.name, names);
    return { kind: 'skipped' };
  }
  const result = await runHandler(
    fetched,
    data,
    def,
    db,
    event,
    names,
    options.timeLimitMs ?? RUN_LIMIT_MS,
  );
  const after = againSeconds(result);
  if (after !== null) return { kind: 'again', afterSeconds: after, data, def };
  if (ref) await markEventDone(db, ref, def.name, names);
  return { kind: 'done' };
}

/**
 * Runs one fetched queue job once inside the tenant it names, then completes it, queues its
 * continuation or fails it with `{ code, message }`. Resolves to what became of it.
 */
export async function runJob(fetched: QueueJob, options: RunJobOptions): Promise<RunOutcome> {
  const { queue } = options;
  const role = options.role ?? currentDbRole();
  let data: QueueJobData | null = null;
  try {
    data = parseQueueData(fetched.data);
  } catch {
    // Refused before anything is touched.
  }
  const d: Decision = data
    ? await decide(fetched, data, role, options).catch(
        (error): Decision =>
          // A tenant deleted meanwhile ends the job quietly, like one that was gone before.
          error instanceof TenantNotFoundError
            ? { kind: 'skipped' }
            : { kind: 'failed', ...failureOf(error) },
      )
    : {
        kind: 'failed',
        code: 'bad_data',
        message: 'The queue data is not exactly { v, job, tenantId, ref, n }.',
      };
  if (d.kind === 'again') {
    const next: QueueJobData = { ...d.data, n: d.data.n + 1 };
    await queue.send(
      d.def.queue,
      next,
      d.afterSeconds > 0 ? { startAfter: new Date(Date.now() + d.afterSeconds * 1000) } : {},
    );
    await queue.complete(fetched.queue, fetched.id);
    return 'again';
  }
  if (d.kind === 'failed') {
    if (fetched.lastAttempt && data?.ref && data.job !== SETTLE_JOB) {
      // The event failed for good, so a rebuild does not start it again. Read and written in the
      // job's tenant only; when that fails, the consumer of `dead` still records the failure.
      const { tenantId, ref } = data;
      await Promise.resolve()
        .then(() => failEvent(getTenantDb(tenantId, role), ref))
        .catch(() => {});
    }
    console.error(
      `job.failed ${JSON.stringify({
        job: data?.job ?? null,
        queue: fetched.queue,
        tenantId: data?.tenantId ?? null,
        code: d.code,
        attempt: fetched.attempt,
      })}`,
    );
    await queue.fail(fetched.queue, fetched.id, { code: d.code, message: d.message });
    return 'failed';
  }
  await queue.complete(fetched.queue, fetched.id);
  return d.kind;
}
