// One run of one queue job (docs/design/part-02.md sections 2.3 to 2.6 and 4, "One run"). The
// tenant of a run comes only from the queue job's data, and the event is read inside that
// tenant, so a job naming tenant B with an outbox id of tenant A finds nothing. Nothing of an
// error but a code and a scrubbed message reaches the queue or the log.
//
// Two builds alive (T08ES16b): a run is told by `overlap` whether more than one build is alive.
// Then its list of subscribers may lack a job of the other build, so an event of a topic other
// than `job.<name>` is recorded done for the job but not closed; it gets a new pointer instead
// (`recordEventDone` with `hold`). Once one build is left, its dispatcher sends the event to that
// build's jobs again: a job done already closes it (when the list is complete), a job not yet done
// runs and closes it. With `since`, a run that leaves open an event written before that time also
// points at it again: an older build may have sent it without a job of this build's list.
//
// The cap on database work (design part 6, 2.9): before a run the tenant's cap is set from its
// limits; a run whose transaction found every place of its tenant taken for the whole wait
// (`TenantBusyError`) is queued again after the wait the error names, like a continuation, and
// uses no attempt. After every run the configured `afterRun` gets the tenant.
//
// A tenant that is being moved (design part 30, 2.21): a run the tenant's database refuses is
// queued again after 30 seconds the same way, so a window of any length uses no attempt. The
// process then remembers the tenant for a minute, and while it does, a run first asks whether the
// tenant can be written, so a handler that calls another system before its commit does not repeat
// the call at every refusal. A job for an event runs only from the queue of the database the
// tenant is in now: a queue's keys work inside one database, and the event has a pointer there.
import {
  type Change,
  commitChange,
  currentDbRole,
  type DbRole,
  type EventDoneOptions,
  failEvent,
  getTenantDb,
  type Json,
  markEventDone,
  outboxRow,
  platformApi,
  recordEventDone,
  setTenantWorkLimit,
  settleEvents,
  TenantBusyError,
  type TenantDb,
  TenantMovedError,
  TenantMovingError,
  TenantNotFoundError,
  TenantNotHostedError,
  type TenantWriteTx,
  tenantWorkSettingsOf,
} from '@erp/db';
import {
  parseQueueData,
  type Queue,
  type QueueJob,
  type QueueJobData,
  SETTLE_JOB,
  type WorkQueueName,
} from '@erp/db/queue';
import {
  ACCOUNT_WAIT_SECONDS,
  accountDecision,
  accountOpen,
  goesOn,
  jobFeatures,
} from './account.ts';
import { runFailedHook } from './failed.ts';
import {
  accountOf,
  configuredAfterRun,
  configuredReporter,
  droppedOf,
  type JobContext,
  type JobDef,
  type JobResult,
  jobByName,
  registeredSchedules,
  scrubMessage,
  subscribersOf,
} from './registry.ts';
import { reportableError, throttledReport } from './report.ts';

/** The prefix of an explicit job's topic: its one job decides alone, in every build. */
const JOB_TOPIC = 'job.';
/** The time limit of one run (design 2.5); pg-boss's expiry of 30 s is the backstop. */
export const RUN_LIMIT_MS = 20_000;
/** How long a job waits after the tenant's database refused it: the tenant is being moved. */
const MOVING_RETRY_SECONDS = 30;
/**
 * How long after a refusal a run asks first whether the tenant can be written. Longer than the
 * wait above, and every refusal starts it again, so a job that waits is asked for each time.
 */
const MOVING_REMEMBERED_MS = 60_000;
/** One `job.waits` line per tenant in this time. */
const WAITS_LINE_MS = 60_000;
/** How far down `cause` an error is searched (as `hostingRefusal` of `@erp/server`). */
const CAUSE_DEPTH = 4;
/** How many keys an `@settle` job that waits is tried under before its run fails. */
const SETTLE_KEYS = 1_000;
const MAX_MESSAGE = 500;
const CODE = /^[A-Za-z0-9_.-]{1,64}$/;
const SCRUB_FAILED = 'error message withheld (the scrubber failed)';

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
  /**
   * True while more than one build is alive (the worker passes `buildsOverlap`). Without it the
   * runner closes events with its own list as one build alone does.
   */
  overlap?: () => Promise<boolean>;
  /**
   * The time from which this process's build counts as alive (the worker: its first heartbeat
   * and 10 seconds). The first record of a job that leaves open an event of a topic other than
   * `job.<name>` written before it writes a new pointer for the event (`pointBefore`).
   */
  since?: Date;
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

/** Another run recorded the job done for the event while this one ran: this run ends quietly. */
class DoneElsewhere extends Error {
  constructor() {
    super('Another run has finished this job for the event.');
    this.name = 'DoneElsewhere';
  }
}

type Decision =
  | { kind: 'done' | 'skipped' }
  // `n`: the number of the continuation's key.
  | { kind: 'again'; afterSeconds: number; n: number; data: QueueJobData; queue: WorkQueueName }
  // `error` is the thrown value, kept in memory only for the report of a final failure: it is
  // never passed to the queue, to `failureOf` or to a log line.
  | { kind: 'failed'; code: string; message: string; error?: unknown };

type HostingRefusal = TenantMovingError | TenantMovedError | TenantNotHostedError;

/** The refusal of a tenant's database in `error` or in what it wraps, else null. */
function refusalOf(error: unknown): HostingRefusal | null {
  let e = error;
  for (let i = 0; i < CAUSE_DEPTH && e !== undefined && e !== null; i++) {
    if (
      e instanceof TenantMovingError ||
      e instanceof TenantMovedError ||
      e instanceof TenantNotHostedError
    ) {
      return e;
    }
    e = (e as { cause?: unknown }).cause;
  }
  return null;
}

// The tenants whose database refused a job of this process lately: until when a run asks first,
// and until when no further line is written.
const refusedTenants = new Map<string, { askUntil: number; quietUntil: number }>();

/** Remembers the refused tenant, and writes the line `job.waits` at most once a minute for it. */
function rememberRefusal(job: string, { tenantId, databaseId }: HostingRefusal): void {
  const now = Date.now();
  for (const [id, { askUntil, quietUntil }] of refusedTenants) {
    if (askUntil <= now && quietUntil <= now) refusedTenants.delete(id);
  }
  let quietUntil = refusedTenants.get(tenantId)?.quietUntil ?? 0;
  if (quietUntil <= now) {
    quietUntil = now + WAITS_LINE_MS;
    console.log(`job.waits ${JSON.stringify({ job, tenantId, databaseId })}`);
  }
  refusedTenants.set(tenantId, { askUntil: now + MOVING_REMEMBERED_MS, quietUntil });
}

/** Ends the change of `askWritable` once the tenant's database let it in; never leaves it. */
class Writable extends Error {}

/**
 * For a tenant whose database refused a job of this process within the last minute: throws the
 * refusal when it still does. The change ends itself, so nothing is written. Asks nothing for any
 * other tenant.
 */
async function askWritable(db: TenantDb, requestId: string): Promise<void> {
  const { tenantId } = db;
  const known = refusedTenants.get(tenantId);
  if (!known || known.askUntil <= Date.now()) return;
  try {
    await commitChange(db, {
      actor: { userId: null, staffId: null, requestId },
      action: 'job.ask_writable',
      object: { kind: 'tenant', id: tenantId },
      authorize: async () => {},
      validate: async () => {
        throw new Writable();
      },
      apply: async () => {},
      audit: () => ({}),
      events: () => [],
    });
  } catch (error) {
    if (!(error instanceof Writable)) throw error;
  }
  known.askUntil = 0;
}

interface EventRow {
  id: string;
  topic: string;
  payload: Json;
  created_at: Date;
  processed: boolean;
  done: boolean;
}

const IS_DONE = `select 1 from tenant.jobs_done d
  where d.tenant_id = $1::uuid and d.outbox_id = $2::uuid and d.job = $3`;

/**
 * The outbox row `ref` of this tenant with whether it is processed or done for `job`. The row is
 * read with `outboxRow` (part 11, 2.3): from the new outbox table, else from the old one, so an
 * event written before or after the switch of the flag is found the same way.
 */
async function loadEvent(db: TenantDb, ref: string, job: string): Promise<EventRow | null> {
  return db.read(async (tx) => {
    const row = await outboxRow(tx, ref);
    if (!row) return null;
    const done = await tx.query(IS_DONE, [tx.tenantId, row.id, job]);
    return {
      id: row.id,
      topic: row.topic,
      payload: row.payload,
      created_at: row.createdAt,
      processed: row.processedAt !== null,
      done: done.length > 0,
    };
  });
}

// Two runs of one job for one event can be open at once (a job that expired while its run was
// still going, a continuation queued before a crash). Both read the event as open, and "done" is
// recorded with `on conflict do nothing`, so without this check both would commit their effect.
// The row lock (`LOCK_EVENT`: `outboxRow` with `lock`, taken on the table that holds the row)
// makes the second wait for the first; the next statement then sees what the first committed
// (two statements: one would read "done" with the snapshot from before the wait).
const LOCK_EVENT = { lock: true } as const;

/** Inside a commit of `job` for event `ref`: true when the job is recorded done already. */
async function doneAlready(tx: TenantWriteTx, ref: string, job: string): Promise<boolean> {
  await outboxRow(tx, ref, LOCK_EVENT);
  return (await tx.query(IS_DONE, [tx.tenantId, ref, job])).length > 0;
}

const isScheduled = (def: JobDef): boolean => registeredSchedules().some((s) => s.job === def);

const defaultSubscribers = (topic: string): string[] => subscribersOf(topic).map((j) => j.name);

/** How a run records "done": held while builds overlap, else pointing at an older open event. */
const doneOptions = (hold: boolean, since: Date | undefined): EventDoneOptions =>
  hold ? { hold } : since ? { pointBefore: since } : {};

/** The `{ code, message }` of a thrown value: nothing else of it is ever passed on. */
function failureOf(error: unknown): { code: string; message: string } {
  if (error instanceof RunFailure) return { code: error.code, message: error.message };
  const e = error as { code?: unknown; message?: unknown } | null | undefined;
  const code = typeof e?.code === 'string' && CODE.test(e.code) ? e.code : 'error';
  let message: string;
  try {
    message = String(scrubMessage(String(e?.message))).slice(0, MAX_MESSAGE);
  } catch {
    // A scrubber that throws must not keep the job from being failed, nor show its input.
    message = SCRUB_FAILED;
  }
  return { code, message };
}

/** The continuation a run with the number `n` asks for: its delay, its number, whether it loops. */
function againOf(
  result: JobResult,
  n: number,
): { afterSeconds: number; n: number; loop: boolean } | null {
  if (typeof result !== 'object' || result === null || !('again' in result)) return null;
  const again = result.again as { afterSeconds?: unknown; loop?: unknown } | null | undefined;
  const after = again?.afterSeconds;
  const loop = again?.loop === true;
  return {
    afterSeconds: typeof after === 'number' && Number.isFinite(after) && after > 0 ? after : 0,
    // A loop goes on as 1 and 2 in turn: never the key of this run, which is still taken.
    n: loop ? (n % 2) + 1 : n + 1,
    loop,
  };
}

/**
 * Runs the handler with the time limit. A run that is cut off cannot commit afterwards: a commit
 * is refused once the limit passed, also one under way, up to its last step (`events`); a commit
 * past that step is waited for, so it has landed or failed before the run is given up.
 */
async function runHandler(
  fetched: QueueJob,
  data: QueueJobData,
  def: JobDef,
  db: TenantDb,
  event: JobContext['event'],
  subscribers: readonly string[],
  recordOptions: EventDoneOptions,
  limitMs: number,
): Promise<JobResult> {
  const controller = new AbortController();
  const cut = () => {
    if (controller.signal.aborted) throw timeoutFailure(limitMs);
  };
  const ref = data.ref;
  // This run's commits: under way, past their last check, and whether one has landed.
  let underWay = 0;
  let sealed = 0;
  let recorded = false;
  let elsewhere = false;
  let whenUnsealed: (() => void) | undefined;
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
    async commit<T>(change: Change<T>): Promise<T> {
      cut();
      // The change as given, with "done" recorded in its own transaction; `events` is the last
      // step before the commit, so a run cut off meanwhile rolls back.
      const wrapped = Object.create(change) as Change<T>;
      // Checked only for the first commit of this run: a later one finds this run's own "done".
      const check = ref !== null && !recorded && underWay === 0;
      let isSealed = false;
      wrapped.apply = async (tx) => {
        cut();
        if (ref && check && (await doneAlready(tx, ref, def.name))) {
          elsewhere = true;
          throw new DoneElsewhere();
        }
        const result = await change.apply(tx);
        if (ref) await recordEventDone(tx, ref, def.name, subscribers, recordOptions);
        return result;
      };
      wrapped.events = (result) => {
        cut();
        const events = change.events(result);
        cut();
        isSealed = true;
        sealed++;
        return events;
      };
      underWay++;
      try {
        const result = await commitChange(db, wrapped);
        recorded = true;
        return result;
      } finally {
        underWay--;
        if (isSealed && --sealed === 0) whenUnsealed?.();
      }
    },
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort(timeoutFailure(limitMs));
      const giveUp = () => reject(timeoutFailure(limitMs));
      // A commit past its last check ends first: it is bounded by the transaction's own limits.
      if (sealed === 0) giveUp();
      else whenUnsealed = giveUp;
    }, limitMs);
  });
  const running = Promise.resolve().then(() => def.handler(ctx));
  // The handler may go on after the limit; what it throws then is not this run's.
  running.catch(() => {});
  try {
    const result = await Promise.race([running, limit]);
    if (controller.signal.aborted) throw timeoutFailure(limitMs);
    return result;
  } catch (error) {
    // Whatever the handler made of it: the job is done for this event, by another run.
    if (elsewhere) throw new DoneElsewhere();
    throw controller.signal.aborted ? timeoutFailure(limitMs) : error;
  } finally {
    clearTimeout(timer);
  }
}

/** Whether a closed tenant still gets this job: it `settles`, and rows may still be written. */
async function settlesNow(def: JobDef, tenantId: string, role: DbRole): Promise<boolean> {
  if (def.queue === 'staff' || accountOf(def) !== 'settles') return false;
  return platformApi(role).tenant_settles(tenantId);
}

/**
 * Whether a run failed because the deletion of its closed tenant began to remove rows meanwhile: its
 * database takes no write any more, or the rows it read are gone. The run ends quietly then, like one
 * that came later; the next one would be passed by. Only a job that `settles` runs for a closed
 * tenant, and `@settle`, which has no definition and whose rows go with the others.
 */
async function overtaken(data: QueueJobData, role: DbRole): Promise<boolean> {
  if (data.job !== SETTLE_JOB) {
    const def = jobByName(data.job);
    if (!def || def.queue === 'staff' || accountOf(def) !== 'settles') return false;
  }
  try {
    const api = platformApi(role);
    if ((await api.tenant_runtime(data.tenantId))?.status === 'active') return false;
    return !(await api.tenant_settles(data.tenantId));
  } catch {
    return false;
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
  if (!runtime) return { kind: 'skipped' };
  // A closed tenant: only a job that `settles`, until the deletion began to remove its rows.
  if (runtime.status === 'closed' && !(await settlesNow(def, tenantId, role))) {
    return { kind: 'skipped' };
  }
  // The tenant has moved since this job was queued: the pointer in its new database owns the event.
  if (ref && options.queue.databaseId !== runtime.databaseId) return { kind: 'skipped' };
  setTenantWorkLimit(tenantId, tenantWorkSettingsOf(runtime.limits));
  const db = getTenantDb(tenantId, role);
  const subscribers = options.subscribersOf ?? defaultSubscribers;
  // The event is read inside the job's tenant before anything is recorded, so an outbox id of
  // another tenant leaves no trace, not even a "done" for a missing feature.
  let event: JobContext['event'];
  let names: readonly string[] = [];
  // More than one build alive: the event is recorded done but not closed (see the top).
  let hold = false;
  let since: Date | undefined;
  if (ref) {
    const row = await loadEvent(db, ref, def.name);
    if (!row || row.processed) return { kind: 'skipped' };
    names = [...subscribers(row.topic)];
    if (!row.topic.startsWith(JOB_TOPIC)) {
      if (options.overlap) hold = await options.overlap();
      since = options.since;
    }
    if (row.done) {
      // Done for this job, the event still open: sent again after builds overlapped, so this
      // build's list decides now. Repeating it changes nothing.
      if (!hold) await markEventDone(db, ref, def.name, names);
      return { kind: 'skipped' };
    }
    event = {
      id: row.id,
      topic: row.topic,
      payload: row.payload,
      createdAt: new Date(row.created_at),
    };
  }
  // `admin.core` is no tenant's feature and staff work for a tenant in every billing stage:
  // staff jobs are not checked.
  if (def.queue !== 'staff') {
    // An account that does not pay (`account.ts`): read now, never from a cache.
    const billing = await platformApi(role).billing_state(tenantId);
    const open = accountOpen({ status: runtime.status, stage: billing.stage });
    const account = accountOf(def);
    const decision = accountDecision(account, open, ref === null);
    if (decision === 'wait') {
      // Neither done nor failed: the same event comes again, on the other of two keys (the key
      // of this run is still taken), so one job waits per event however long the account is shut.
      return {
        kind: 'again',
        afterSeconds: ACCOUNT_WAIT_SECONDS,
        n: (data.n % 2) + 1,
        data,
        queue: def.queue,
      };
    }
    // What the billing state takes away never stops a job that `records` or `settles`: it reads
    // the features the plan gives.
    const features = goesOn(account) ? runtime.features : jobFeatures(runtime.features, billing);
    if (decision === 'skip' || !features.includes(def.feature)) {
      // Dropped for the account: the job first ends what waits for the event (`dropped`), so
      // that nothing finds it open and sends it late. A throw fails the run, which is tried again.
      const dropped = !open && account === 'drops' ? droppedOf(def) : undefined;
      if (dropped && event) {
        await dropped({
          job: def.name,
          tenantId,
          db,
          actor: { userId: null, staffId: null, requestId: `job:${fetched.id}` },
          event,
          code: 'account_not_open',
          signal: new AbortController().signal,
        });
      }
      if (ref) await markEventDone(db, ref, def.name, names, doneOptions(hold, since));
      return { kind: 'skipped' };
    }
  }
  await askWritable(db, `job:${fetched.id}`);
  const result = await runHandler(
    fetched,
    data,
    def,
    db,
    event,
    names,
    doneOptions(hold, since),
    options.timeLimitMs ?? RUN_LIMIT_MS,
  );
  const again = againOf(result, data.n);
  // The loop of a tenant that has moved: the schedule starts it in the tenant's new database, and
  // the keys of two queues never meet, so beside that one this loop would go on for ever.
  if (again?.loop && options.queue.databaseId !== runtime.databaseId && isScheduled(def)) {
    return { kind: 'done' };
  }
  if (again !== null) {
    const { afterSeconds, n } = again;
    return { kind: 'again', afterSeconds, n, data, queue: def.queue };
  }
  if (ref) await markEventDone(db, ref, def.name, names, doneOptions(hold, since));
  return { kind: 'done' };
}

/**
 * The wait a run asks for that could not work: every place of the tenant was taken, or the
 * tenant's database refused it. It is tried again and has used no attempt. An `@settle` job has
 * no definition and goes back to the queue it came from. Null for every other error.
 */
function waitOf(error: unknown, fetched: QueueJob, data: QueueJobData): Decision | null {
  const queue =
    data.job === SETTLE_JOB ? (fetched.queue as WorkQueueName) : jobByName(data.job)?.queue;
  if (!queue) return null;
  let afterSeconds: number;
  if (error instanceof TenantBusyError) {
    afterSeconds = error.retryAfterSeconds;
  } else {
    const refusal = refusalOf(error);
    if (!refusal) return null;
    rememberRefusal(data.job, refusal);
    afterSeconds = MOVING_RETRY_SECONDS;
  }
  // `n + 1` also for a loop: whether the job is one only its result says. A number that only
  // grows never ends two loops at each other's key; `againOf` makes them one again.
  return { kind: 'again', afterSeconds, n: data.n + 1, data, queue };
}

/**
 * Queues the next run. When its key is taken, the job that has it does the same work, except for
 * `@settle`: each holds ids of its own, whose pointers are deleted, so it takes the next free key.
 */
async function sendAgain(queue: Queue, d: Extract<Decision, { kind: 'again' }>): Promise<void> {
  const options =
    d.afterSeconds > 0 ? { startAfter: new Date(Date.now() + d.afterSeconds * 1000) } : {};
  const tries = d.data.job === SETTLE_JOB ? SETTLE_KEYS : 1;
  for (let i = 0; i < tries; i++) {
    if ((await queue.send(d.queue, { ...d.data, n: d.n + i }, options)) !== null) return;
  }
  if (tries > 1) throw new RunFailure('settle_keys', 'No key is free for the events to settle.');
}

/** The configured `afterRun` for the tenant of a run; what it throws changes nothing of the run. */
async function afterRun(tenantId: string): Promise<void> {
  const hook = configuredAfterRun();
  if (!hook) return;
  await Promise.resolve()
    .then(() => hook(tenantId))
    .catch(() => {});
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
    ? await decide(fetched, data, role, options).catch(async (error): Promise<Decision> => {
        // A tenant deleted meanwhile ends the job quietly, like one that was gone before; so
        // does a run that found the job done for its event by another run.
        if (error instanceof TenantNotFoundError || error instanceof DoneElsewhere) {
          return { kind: 'skipped' };
        }
        // Its database refuses a tenant whose deletion went past its line as it refuses one that is
        // being moved, so that is asked before the wait: that one would never end.
        if (!(error instanceof TenantBusyError) && (await overtaken(data, role))) {
          return { kind: 'skipped' };
        }
        return waitOf(error, fetched, data) ?? { kind: 'failed', ...failureOf(error), error };
      })
    : {
        kind: 'failed',
        code: 'bad_data',
        message: 'The queue data is not exactly { v, job, tenantId, ref, n }.',
      };
  if (data) await afterRun(data.tenantId);
  if (d.kind === 'again') {
    await sendAgain(queue, d);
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
    if (fetched.lastAttempt && data && data.job !== SETTLE_JOB) {
      // The job's own "failed for good": it closes what its handler could not (`failed.ts`).
      await runFailedHook(
        { id: fetched.id, job: data.job, tenantId: data.tenantId, ref: data.ref, code: d.code },
        role,
      );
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
    if (fetched.lastAttempt) {
      // Not awaited: a slow reporter must not hold the job past its expiry. The report holds
      // the name and frames of the error and the scrubbed message of the line above, no tenant.
      try {
        const job = data?.job ?? '(unknown)';
        throttledReport(
          configuredReporter(),
          `job:${job}:${d.code}`,
          reportableError(d.error, `job ${job} failed (${d.code}): ${d.message}`),
          { requestId: fetched.id },
        );
      } catch {
        // Reporting never changes what became of the job.
      }
    }
    return 'failed';
  }
  await queue.complete(fetched.queue, fetched.id);
  return d.kind;
}
