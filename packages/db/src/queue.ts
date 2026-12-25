// @erp/db/queue: the job queue (decision 016, docs/design/part-02.md sections 2.1 to 2.7). This
// file is the only place that constructs pg-boss and the only code that connects as `erp_dispatch`.
// It is not exported from the main entry of `@erp/db`, so `@erp/db` alone never loads pg-boss.
// `@erp/jobs` imports it (its index exports the worker and the dispatcher), so every process that
// imports `@erp/jobs` loads pg-boss, the API processes included; only `openQueue` connects.
//
// ---------------------------------------------------------------------------------------------
// The contract. Later steps (T02AS05 to T02AS19) read this part of the file instead of the brief.
//
// Configuration
//   dispatchConfigured(env?)        true when `DISPATCH_TENANT_DATABASE_URL` is set (read through
//                                   `commandEnv`: an environment with no database URL at all is the
//                                   local `dev` target, which has it), or, in a regional deployment
//                                   (`APP_REGION`), any `DISPATCH_TENANT_DATABASE_URL_<ID>`.
//   assertDispatchConfigured(env?)  throws `DbEnvError` naming the variable when it is not; never in
//                                   a regional deployment, which may have no tenant database yet.
//   dispatchDatabaseIds(env?)       the tenant database ids with a dispatch URL (`main`, `b`, ...);
//                                   [] when not configured. The environment only.
//   localDispatchIds(env?, role?)   those of them the deployment's region serves (design part-31
//                                   2.19); every one for the role `admin`. What the client's loops
//                                   over the queues use.
//   queueDatabases({ env?, maxAgeMs?, role? })
//                                   `{ id, kind, touchedAt }[]`, the databases whose queue a worker
//                                   serves (TS6CS07): the environment's (`main` first), without
//                                   those the registry names as a restored copy or in another state
//                                   than active or draining, and without those it does not name at
//                                   all (retired, or never registered; TS6CS08), `main` excepted;
//                                   then the registry's own, by id, that
//                                   have a `dispatch` credential that opens. Of all of them only
//                                   those the deployment's region serves (design part-31 2.19),
//                                   left out before a credential is read; every one for the role
//                                   `admin` (`role`: default the process's). With an unfit
//                                   `APP_REGION` one line and none. `maxAgeMs`: from a list
//                                   asked for at most so long ago (default: up to 60 s, the
//                                   cache's). A credential that is
//                                   missing or does not open leaves out its database only (one log
//                                   line, looked at again after 60 s). An error of the platform
//                                   rejects, as does one credential without an answer for 10 s: the
//                                   caller keeps the list it has. [] without a call when
//                                   not configured.
//
//   queueMayRunOn(entry)            whether the registry lets a queue run on the database of a row of
//                                   its list: no restored copy, and active or draining.
//   queueDatabasesUnlisted(options?)
//                                   what may be served while the platform gives no list: of `last`,
//                                   the list read before, else `main` alone; in a regional or unfit
//                                   deployment never `main` unasked.
//   namedQueueDatabases(ids, env?)  the kind of each database a test names itself, in any region.
//   queueUrlInEnvironment(id, env?) whether the environment names the dispatch URL of a database.
//   servesQueueDatabase(id, opts?)  whether the deployment's region serves a database.
//
// Opening
//   openQueue(options?: OpenQueueOptions): Promise<Queue>
//     pg-boss on one tenant database as `erp_dispatch`, its own `pg` pool of at most 4 connections,
//     no DDL at run time (`migrate`, `createSchema`, `schedule`, `reindex`, `persistQueueStats` and
//     `persistWarnings` off). `supervise` (default false) arms pg-boss's supervise timer; the
//     supervise and monitor intervals are `superviseIntervalSeconds` (default 10) either way, so an
//     explicit `queue.supervise()` from a process without the timer expires jobs as well.
//     The URL comes from the environment, else from the registry's sealed `dispatch` credential
//     (registry.ts); a sealed one whose password is refused is read again once. `oneTenant`: a
//     dedicated database, a pool of 2 and in `work` no more loops than one tenant can keep busy.
//
// The queue (interface `Queue` below)
//   supervise({ tenantIds? })       one explicit supervise pass: fails expired active jobs. With
//                                   tenantIds (or on a queue opened with them) it is no pg-boss pass:
//                                   it fails only the expired active jobs of those tenants and runs
//                                   no other maintenance (TS10AS16).
//   ensureQueues(overrides?)        creates the seven queues of QUEUE_SETTINGS and brings their
//                                   options up to date; safe to repeat. Resolves to what it passed.
//   claimDue(limit = 500, opts?)    claims due pointers of `jobs.due` (run_at + 60 s, tries + 1). With
//                                   `tenantIds` only those tenants' pointers; on a scoped queue
//                                   they only narrow the queue's own tenants.
//   deleteDue(seqs)                 deletes pointers by `seq`; resolves to the number deleted.
//   send(queue, data, opts?)        one job; key `<job>:<ref or tenantId>#<n>`, group = tenant.
//                                   Resolves to the job id, or null when a job of that key waits
//                                   or runs. Data other than QueueJobData throws QueueDataError.
//   fetch(queue, opts?)             claims up to `batchSize` jobs within the per-tenant limit. A
//                                   job of `dead` carries `failed`: the failed job's id, queue,
//                                   runs and stored `{ code, message }` (null after an expiry).
//                                   With `tenantIds` it claims only jobs whose data names one of
//                                   those tenants: the condition is part of pg-boss's own claim
//                                   statement, so no other tenant's job is claimed or locked.
//
// A queue opened with `tenantIds` (a test seam: tests share one database) is scoped as a whole:
// every claim it makes (`fetch`, the loops of `work`, the dead consumer's fetch) carries the tenant
// condition, its supervise pass, by hand or by its timer, expires only those tenants' jobs, and
// `claimDue` claims only their pointers. The tenants a call names narrow this, never widen it.
//   complete(queue, id)             true when an active job was completed.
//   fail(queue, id, failure)        stores only `{ code, message }`; true when an active job was
//                                   failed (it is retried or, after the last attempt, goes to
//                                   `dead`).
//   work(queue, handler)            the worker loop with the limits of design 2.5. A handler that
//                                   throws a `JobFailure` fails the job with its code and message;
//                                   anything else thrown fails it with code `internal`. It starts
//                                   `localConcurrency` pg-boss workers of one fetch loop each (with
//                                   `oneTenant` the queue's `perTenant`). A loop
//                                   whose fetch brought a job fetches again as soon as that job is
//                                   settled (pg-boss's in-process `notifyWorker`, no LISTEN/NOTIFY);
//                                   a loop whose fetch brought nothing waits the polling interval,
//                                   so an idle worker polls as before (TK4S03). Resolves to the id
//                                   of the first loop and the queue's options.
//   beat(worker, { at? })           inserts or updates the row of `jobs.workers` (`seen_at` = `at` or now;
//                                   `started_at` stays as first written).
//   liveWorker(kind, seconds, { now?, ids? })
//                                   true when a row of that kind was seen within `seconds` before
//                                   `now` (default: the database's now). `ids` restricts the rows
//                                   looked at; [] looks at none. `now` and `ids` are test seams.
//   liveBuilds(seconds, { now?, ids? })
//                                   the distinct non-null builds of `worker` and `drain` rows seen
//                                   within the window, sorted.
//   syncSchedules(defs)             `QueueSchedule[]`, `{ name, job, everySeconds }` with the job by
//                                   name: new names are due now; a changed
//                                   job or interval is updated and `next_run_at` kept; other names
//                                   are left alone.
//   claimSchedules(names, { now? }) one `update ... returning`: claims the due schedules among
//                                   `names` and sets `next_run_at` to now + every_seconds. Resolves
//                                   to `{ name, job, dueAt }[]` (`dueAt`: the time it was due).
//   nextWork({ queues, schedules, tenantIds? })
//                                   milliseconds, by the database's own now, until the earliest of:
//                                   the pointers of `jobs.due` (a claimed one counts at the time it
//                                   comes back), the waiting jobs of the named queues (0 when one
//                                   runs) and the named schedules. At most 0 when something is due,
//                                   null when there is nothing. What is not named is not seen: a
//                                   caller that takes final failures names `dead` too. One
//                                   statement, no write. `tenantIds` (a test seam) limits the
//                                   pointers only; a scoped queue sees only its own tenants'
//                                   pointers and jobs.
//   failures.add(row)               one failure, one row (`on conflict do nothing`); true when it
//                                   inserted. `message` is stored as given: scrub it first.
//   failures.get(id)                the row (with `resolvedAt`, `resolvedBy`) or null.
//   failures.list({ state?, tenantId?, cursor?, limit? })
//                                   newest first; `limit` 1 to 100 (default 50); `cursor` opaque;
//                                   resolves to `{ rows, nextCursor }` (the rows of design section 4,
//                                   `jobs.failures`).
//   failures.resolve(id, state, staffId)
//                                   `retried` or `discarded`, only from `open`; true when it changed.
//   failures.deleteOlderThan(days)  deletes rows failed more than `days` days ago; resolves to the
//                                   number deleted.
//   failures.openCounts(tenantIds?) one grouped count of the `open` rows (of those tenants, when
//                                   named): `{ total, byTenant }` (a row without a tenant counts in
//                                   `total` only).
//   failures.openCountsSince(since) one grouped count of the `open` rows of the tenants `since`
//                                   names, each counting only rows with `failed_at` after the
//                                   tenant's own time (the rollout gate, T11ES02a): a `Map` of
//                                   tenant id to count, tenants without such a row left out.
//   stats()                         the output of `jobs.overview` (design section 4): the workers seen
//                                   in the last 24 hours, the waiting and active jobs of the six
//                                   queues (counted from the queue's own job table, so the numbers
//                                   are not delayed), the pointers of `jobs.due`, the open failures.
//   close(opts?)                    stops pg-boss (graceful, up to `timeoutMs`) and ends the pool.
//
// Names besides the queue
//   WORK_QUEUES, QUEUE_NAMES        the six work queues; the same and `dead` (types
//                                   `WorkQueueName`, `QueueName`). DEAD_QUEUE is `dead`.
//   QUEUE_SETTINGS                  per queue: perWorker, perTenant, attempts, retry delays, polling.
//   JOB_EXPIRE_SECONDS (30), QUEUE_POLICY (`exclusive`), CLAIM_SECONDS (60), MAX_CLAIM (500),
//   SETTLE_JOB (`@settle`)
//   queueOptionsFor(name, overrides?), workOptionsFor(name)
//                                   what `ensureQueues` and `work` pass to pg-boss for a queue.
//                                   A worker loop that got a job asks for the next one at once
//                                   while jobs wait (BURST_READY); only an idle loop waits out
//                                   the polling interval.
//   jobKey(data)                    `<job>:<ref or tenantId>#<n>`.
//   parseQueueData(data)            exactly `QueueJobData` or `QueueDataError`.
//   isQueueJobName(name)            true for a job name the queue takes (data, keys, failures).
//   cleanFailure(failure)           the stored `{ code, message }` (code checked, message cut at 500).
//   JobFailure                      thrown by a `work` handler to fail with its own code and message.
//   scopeClaimStatement(text, values, tenantIds)
//                                   pg-boss's claim statement with the tenant condition added (any
//                                   other statement unchanged); QueueScopeError, before it runs,
//                                   for a claim statement it cannot scope: any other statement
//                                   that makes a job active, too.
//
// Testing (`@erp/db/testing`): scratchQueue({ databaseId?, ...overrides }) opens a private schema
// `pgboss_t_<unix seconds>_<random>` in one tenant database (default `main`); see `ScratchQueue`.
// ---------------------------------------------------------------------------------------------

import type { ConstructorOptions, JobWithMetadata, WorkOptions } from 'pg-boss';
import { PgBoss } from 'pg-boss';
import type { DatabaseEntry, DatabaseKind, DbRole } from './contract.ts';
import { UnknownDatabaseError } from './contract.ts';
import { currentDbRole } from './db-role.ts';
import { commandEnv, DbEnvError, type Env, loadDbEnv } from './env.ts';
import { listFailed, servedIds, servesDatabase, servesNone } from './region-sweep.ts';
import { appRegion, isRegionalDeployment, servingRegion } from './regions.ts';
import {
  databaseUrl,
  dispatchCredentialOpens,
  environmentUrl,
  forgetCredential,
  knownDatabaseRegion,
  listDatabases,
} from './registry.ts';
import { scrubUrlError } from './url-scrub.ts';

export { DbEnvError } from './env.ts';

/** The queues that run jobs (design 2.5). A job named `staff.*` goes to `staff`, no other. */
export type WorkQueueName = 'interactive' | 'automation' | 'bulk' | 'pdf' | 'webhooks' | 'staff';
/** Every queue: the six work queues and `dead`, which receives final failures. */
export type QueueName = WorkQueueName | 'dead';

export const WORK_QUEUES: readonly WorkQueueName[] = [
  'interactive',
  'automation',
  'bulk',
  'pdf',
  'webhooks',
  'staff',
];
export const QUEUE_NAMES: readonly QueueName[] = [...WORK_QUEUES, 'dead'];

/** The queue final failures go to. */
export const DEAD_QUEUE = 'dead' satisfies QueueName;

/** The product settings of one queue (design 2.5). */
export interface QueueSettings {
  /** Jobs of this queue running at once in one worker process. */
  perWorker: number;
  /** Jobs of one tenant running at once (pg-boss groups; a fairness control). Null: no limit. */
  perTenant: number | null;
  /** Runs in all, the first included. */
  attempts: number;
  /** Delay before the first retry, in seconds; it doubles with each retry. */
  retryDelaySeconds: number;
  /** The longest delay between retries, in seconds. */
  retryDelayMaxSeconds: number;
  /** How often an idle worker asks for a job, in seconds. */
  pollingSeconds: number;
}

/** Design 2.5, table "Queues"; `webhooks` is of part 9 (T09ES01b). */
export const QUEUE_SETTINGS: Readonly<Record<QueueName, Readonly<QueueSettings>>> = {
  interactive: {
    perWorker: 8,
    perTenant: 2,
    attempts: 5,
    retryDelaySeconds: 5,
    retryDelayMaxSeconds: 300,
    pollingSeconds: 0.5,
  },
  automation: {
    perWorker: 4,
    perTenant: 1,
    attempts: 5,
    retryDelaySeconds: 30,
    retryDelayMaxSeconds: 3600,
    pollingSeconds: 0.5,
  },
  bulk: {
    perWorker: 2,
    perTenant: 1,
    attempts: 5,
    retryDelaySeconds: 60,
    retryDelayMaxSeconds: 3600,
    pollingSeconds: 2,
  },
  pdf: {
    perWorker: 2,
    perTenant: 1,
    attempts: 3,
    retryDelaySeconds: 30,
    retryDelayMaxSeconds: 600,
    pollingSeconds: 2,
  },
  // Calls to a customer's own receiver, which may hang for 10 seconds. On `automation` (4 places,
  // one per tenant) one dead receiver would stop that workspace's workflows, and four of them
  // everybody's; here a workspace waits only for its own endpoints, and workflows go on.
  webhooks: {
    perWorker: 8,
    perTenant: 1,
    attempts: 5,
    retryDelaySeconds: 30,
    retryDelayMaxSeconds: 3600,
    pollingSeconds: 0.5,
  },
  staff: {
    perWorker: 2,
    perTenant: 1,
    attempts: 5,
    retryDelaySeconds: 60,
    retryDelayMaxSeconds: 3600,
    pollingSeconds: 2,
  },
  dead: {
    perWorker: 1,
    perTenant: null,
    attempts: 1,
    retryDelaySeconds: 0,
    retryDelayMaxSeconds: 0,
    pollingSeconds: 2,
  },
};

/** Seconds a job may stay active before the supervise pass fails it (the backstop of the 20 s limit). */
export const JOB_EXPIRE_SECONDS = 30;
/** Every queue's policy: one waiting or running job per key. */
export const QUEUE_POLICY = 'exclusive';
/** How far `claimDue` pushes a claimed pointer ahead, in seconds. */
export const CLAIM_SECONDS = 60;
/** The most pointers one `claimDue` takes, and the most ids one `@settle` job carries. */
export const MAX_CLAIM = 500;
/** The job name of the job that settles events nobody subscribed to. */
export const SETTLE_JOB = '@settle';
/**
 * pg-boss's `burstWhenReadyExceeds` of every queue: a worker loop whose last fetch got a job
 * fetches again at once while more than this many jobs of the queue are ready (the count pg-boss
 * caches from its monitor pass, refreshed every supervise interval). Without it a busy loop waits
 * out the polling interval after each job, so one tenant's jobs ran at most `perTenant` per
 * interval (4 a second on `interactive`) however short they were (T03S30a).
 */
export const BURST_READY = 1;

/** Overrides of `ensureQueues`, for scratch queues in tests only; the product passes none. */
export interface QueueOverrides {
  /** Replaces the 30 s expiry of every queue. */
  expireInSeconds?: number;
  /** Replaces the first retry delay of the work queues; 0 retries at once (no back-off). */
  retryDelay?: number;
  /** Replaces the number of retries (attempts - 1) of the work queues. */
  retryLimit?: number;
}

/** What `ensureQueues` passes to pg-boss for one queue (pg-boss `createQueue` options). */
export interface QueueCreateOptions {
  policy: typeof QUEUE_POLICY;
  expireInSeconds: number;
  retryLimit: number;
  retryDelay: number;
  retryBackoff: boolean;
  retryDelayMax?: number;
  deadLetter?: typeof DEAD_QUEUE;
}

/** One queue as `ensureQueues` created or updated it. */
export interface EnsuredQueue {
  name: QueueName;
  options: QueueCreateOptions;
}

/** What `work` passes to pg-boss for one queue (pg-boss `work` options). */
export interface QueueWorkOptions {
  batchSize: 1;
  includeMetadata: true;
  localConcurrency: number;
  groupConcurrency?: number;
  pollingIntervalSeconds: number;
  burstWhenReadyExceeds: number;
}

/** The worker `work` started. */
export interface WorkerInfo {
  /** pg-boss's worker id of the first of its `localConcurrency` fetch loops. */
  id: string;
  queue: QueueName;
  options: QueueWorkOptions;
}

/**
 * The data of a queued job: identifiers only (design 2.3). `ref` is an outbox row id, or null
 * for a scheduled job; `n` counts continuations. `refs` (1 to 500 outbox ids) only on `@settle`.
 */
export interface QueueJobData {
  v: 1;
  job: string;
  tenantId: string;
  ref: string | null;
  n: number;
  refs?: string[];
}

/** Options of `send`. */
export interface SendJobOptions {
  /** The job does not start before this time. */
  startAfter?: Date;
}

/** Options of `fetch`. */
export interface FetchJobsOptions {
  /** The most jobs to claim (default 1). */
  batchSize?: number;
  /** Claim only jobs whose data names one of these tenants ([] claims none). */
  tenantIds?: readonly string[];
}

/** Options of `supervise`. */
export interface SuperviseOptions {
  /** Expire only the jobs of these tenants, and run no other maintenance ([] expires none). */
  tenantIds?: readonly string[];
}

/** A job as `fetch` and `work` hand it out. `data` is unchecked: check it with `parseQueueData`. */
export interface QueueJob {
  id: string;
  queue: QueueName;
  data: unknown;
  /** The run this is, from 1. */
  attempt: number;
  /** True when a failure of this run sends the job to `dead`. */
  lastAttempt: boolean;
  createdOn: Date;
  /** On a job of `dead`: the job that failed, as pg-boss copied it there. Absent otherwise. */
  failed?: FailedJobInfo;
}

/** What a job of `dead` knows of the job that failed (pg-boss's `source_*` columns). */
export interface FailedJobInfo {
  /** The id of the job that failed, not of its copy in `dead`. */
  id: string;
  /** The queue it failed on. */
  queue: string;
  /** Its runs, the last included. */
  attempts: number;
  /** The `{ code, message }` that `fail` stored; null when pg-boss failed it (an expiry). */
  failure: JobFailureInfo | null;
}

/** The only part of an error that reaches pg-boss (design 2.11). */
export interface JobFailureInfo {
  /** A short code such as `timeout` or `invalid_data`: letters, digits, `_`, `.`, `-`. */
  code: string;
  /** A cleaned message, at most 500 characters. */
  message: string;
}

/**
 * The error a `work` handler throws to fail a job with its own code and message. Build it from a
 * cleaned message only (the runner passes it through its error scrubber): it is stored in the
 * queue as it is.
 */
export class JobFailure extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'JobFailure';
    this.code = code;
  }
}

/** The handler of `work`: resolves when the job is done, throws to fail it. */
export type WorkHandler = (job: QueueJob, signal: AbortSignal) => Promise<void>;

/** A pointer of `jobs.due` as `claimDue` claimed it. */
export interface ClaimedPointer {
  /** The pointer's identity (bigint, as text). */
  seq: string;
  tenantId: string;
  outboxId: string;
  topic: string;
  /** The time the pointer is due again unless deleted: now + 60 s. */
  runAt: Date;
  /** Claims so far, this one included. */
  tries: number;
  createdAt: Date;
}

/** Options of `claimDue`. */
export interface ClaimDueOptions {
  /** Claim only pointers of these tenants, of those the queue is scoped to ([] claims none). */
  tenantIds?: readonly string[];
}

/** Options of `close`. */
export interface CloseQueueOptions {
  /** How long running `work` handlers may take to end, in milliseconds (default 25000). */
  timeoutMs?: number;
}

/** An error pg-boss reported in the background (a supervise pass, a worker fetch). */
export interface QueueError {
  /** The SQLSTATE or another code, when the error carries one. */
  code?: string;
  message: string;
}

/** Options of `openQueue`. */
export interface OpenQueueOptions {
  /** The tenant database id (default `main`). */
  databaseId?: string;
  /** The environment to read the URL from (default `process.env`, through `commandEnv`). */
  env?: Env;
  /**
   * The database holds one tenant (kind `dedicated`): at most 2 connections, and `work` starts only
   * as many loops as one tenant may run jobs at once, since the others could never get one.
   */
  oneTenant?: boolean;
  /** Arms pg-boss's supervise timer (default false; only the worker passes true). */
  supervise?: boolean;
  /** The supervise and monitor intervals in seconds (default 10). */
  superviseIntervalSeconds?: number;
  /** The pg-boss schema (default `pgboss`; tests pass a scratch schema). */
  schema?: string;
  /** Receives background errors; by default they are logged as one JSON line. */
  onError?: (error: QueueError) => void;
  /**
   * Test seam: scope the whole queue to these tenants. Every claim (`fetch`, `work`, `claimDue`)
   * takes only their jobs and pointers and `supervise` (the timer too) expires only their jobs ([]
   * takes none).
   */
  tenantIds?: readonly string[];
}

/** A tenant database whose queue a worker serves (`queueDatabases`). */
export interface QueueDatabase {
  id: string;
  /** `shared` for `main` when the registry does not name it. */
  kind: DatabaseKind;
  /** When it was last noted as written to (dedicated ones only), up to 60 seconds old. */
  touchedAt: Date | null;
}

/** The kinds of process that beat into `jobs.workers` (design 2.7). */
export type WorkerKind = 'worker' | 'staff' | 'drain';

/** The row `beat` writes into `jobs.workers`. */
export interface WorkerBeat {
  /** The process's id (a UUID, `newId()`). */
  id: string;
  kind: WorkerKind;
  /** The queues it works. */
  queues: readonly string[];
  /** The build it runs, when known. */
  build?: string | null;
  /** When it started (default: the time of the first beat). */
  startedAt?: Date;
}

/** Options of `beat`. */
export interface BeatOptions {
  /** The time to record as `seen_at` (default: the database's now). */
  at?: Date;
}

/** Options of `liveWorker` and `liveBuilds`. Test seams: the table is shared by parallel tests. */
export interface LiveOptions {
  /** The time the window ends at (default: the database's now). */
  now?: Date;
  /** Look only at rows with these ids; an empty list looks at none. */
  ids?: readonly string[];
}

/**
 * A schedule as `syncSchedules` takes it (design 2.9): the job by name. Not `ScheduleDef` of
 * `@erp/jobs`, which holds the job's definition.
 */
export interface QueueSchedule {
  name: string;
  /** The job the schedule starts (a job name). */
  job: string;
  /** The interval, at least 60. */
  everySeconds: number;
}

/** Options of `claimSchedules`. */
export interface ClaimSchedulesOptions {
  /** The time to claim at (default: the database's now). */
  now?: Date;
}

/** A schedule `claimSchedules` claimed. */
export interface ClaimedSchedule {
  name: string;
  job: string;
  /** The time the schedule was due. */
  dueAt: Date;
}

/** What `nextWork` looks at, besides the pointers of `jobs.due`. */
export interface NextWorkOptions {
  /** The queues whose jobs count; `dead` too, for a caller that takes the final failures. */
  queues: readonly QueueName[];
  /** The names of the schedules that count. */
  schedules: readonly string[];
  /** Test seam: only the pointers of these tenants count (tests share one database). */
  tenantIds?: readonly string[];
}

/** The states of a row of `jobs.failures`. */
export type FailureState = 'open' | 'retried' | 'discarded';

/** The row `failures.add` takes. */
export interface FailureInput {
  /** The queue job's id (a UUID). */
  id: string;
  queue: string;
  job: string;
  tenantId?: string | null;
  outboxId?: string | null;
  attempts: number;
  code: string;
  /** A cleaned message: it is stored as given. */
  message: string;
  /** When it failed (default: the database's now). */
  failedAt?: Date;
}

/** A failure as staff see it (design section 4, `jobs.failures`). */
export interface FailureRow {
  id: string;
  queue: string;
  job: string;
  tenantId: string | null;
  outboxId: string | null;
  attempts: number;
  code: string;
  message: string;
  failedAt: Date;
  state: FailureState;
}

/** A failure with who resolved it and when. */
export interface FailureDetail extends FailureRow {
  resolvedAt: Date | null;
  resolvedBy: string | null;
}

/** Options of `failures.list`. */
export interface ListFailuresOptions {
  state?: FailureState;
  tenantId?: string;
  /** The `nextCursor` of the page before. */
  cursor?: string;
  /** 1 to 100 (default 50). */
  limit?: number;
}

/** A page of failures, newest first; `nextCursor` is null on the last page. */
export interface FailurePage {
  rows: FailureRow[];
  nextCursor: string | null;
}

/** The failures table of the queue connection. */
export interface QueueFailures {
  add(row: FailureInput): Promise<boolean>;
  get(id: string): Promise<FailureDetail | null>;
  list(options?: ListFailuresOptions): Promise<FailurePage>;
  resolve(id: string, state: 'retried' | 'discarded', staffId: string): Promise<boolean>;
  deleteOlderThan(days: number): Promise<number>;
  /**
   * The open failures, counted by tenant in one grouped query (the fleet's health pass, T11DS02);
   * `tenantIds` limits the count to those tenants. Counts only, never a row.
   */
  openCounts(
    tenantIds?: readonly string[],
  ): Promise<{ total: number; byTenant: Map<string, number> }>;
  /**
   * The open failures of the tenants `since` names that failed after the tenant's own time, counted
   * by tenant in one grouped query (the rollout gate, T11ES02a). A tenant without such a row is
   * left out of the result. Counts only, never a row.
   */
  openCountsSince(since: ReadonlyMap<string, Date>): Promise<Map<string, number>>;
}

/** The numbers of `stats()`: the output of `jobs.overview` (design section 4). */
export interface QueueOverview {
  workers: {
    id: string;
    kind: WorkerKind;
    queues: string[];
    build: string | null;
    seenAt: Date;
  }[];
  queues: {
    name: QueueName;
    /** Jobs waiting (created or waiting to retry), delayed ones included. */
    queued: number;
    active: number;
    /** Seconds the oldest ready job has waited; 0 when none. */
    oldestQueuedSeconds: number;
  }[];
  /**
   * The pointers of `jobs.due`: `count` is all of them, those planned for later included;
   * `oldestSeconds` is how long the one due longest has been due, 0 when none is; one written with
   * a past time counts from when it was written. A claim moves `run_at`, so each claim that did not end in a deletion counts as one lease (`CLAIM_SECONDS`).
   */
  due: { count: number; oldestSeconds: number };
  openFailures: number;
}

/** One pg-boss instance on one tenant database, as `erp_dispatch`. */
export interface Queue {
  readonly databaseId: string;
  readonly schema: string;
  supervise(options?: SuperviseOptions): Promise<void>;
  ensureQueues(overrides?: QueueOverrides): Promise<EnsuredQueue[]>;
  claimDue(limit?: number, options?: ClaimDueOptions): Promise<ClaimedPointer[]>;
  deleteDue(seqs: readonly string[]): Promise<number>;
  send(queue: WorkQueueName, data: QueueJobData, options?: SendJobOptions): Promise<string | null>;
  fetch(queue: QueueName, options?: FetchJobsOptions): Promise<QueueJob[]>;
  complete(queue: QueueName, id: string): Promise<boolean>;
  fail(queue: QueueName, id: string, failure: JobFailureInfo): Promise<boolean>;
  work(queue: QueueName, handler: WorkHandler): Promise<WorkerInfo>;
  beat(worker: WorkerBeat, options?: BeatOptions): Promise<void>;
  liveWorker(kind: WorkerKind, withinSeconds: number, options?: LiveOptions): Promise<boolean>;
  liveBuilds(withinSeconds: number, options?: LiveOptions): Promise<string[]>;
  syncSchedules(defs: readonly QueueSchedule[]): Promise<void>;
  claimSchedules(
    names: readonly string[],
    options?: ClaimSchedulesOptions,
  ): Promise<ClaimedSchedule[]>;
  nextWork(options: NextWorkOptions): Promise<number | null>;
  readonly failures: QueueFailures;
  stats(): Promise<QueueOverview>;
  close(options?: CloseQueueOptions): Promise<void>;
}

/** Thrown by `send` (and `parseQueueData`) for data that is not exactly `QueueJobData`. */
export class QueueDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QueueDataError';
  }
}

// ---------------------------------------------------------------------------------------------
// Implementation.

const DISPATCH_URL = 'DISPATCH_TENANT_DATABASE_URL';
const POOL_MAX = 4;
/** The connections of a queue on a database of one tenant. */
const ONE_TENANT_POOL_MAX = 2;
const DEFAULT_SUPERVISE_SECONDS = 10;
const DEFAULT_CLOSE_MS = 25_000;
const MAX_MESSAGE = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Job names: `auth.invitation.email`, `on.<topic or prefix.*>`, `staff.<...>`, `@settle`. No `:`
// or `#`, which separate the parts of the key.
const JOB_NAME = /^@?[A-Za-z0-9_][A-Za-z0-9_.*-]{0,199}$/;

/** True when `name` is a job name the queue takes: in queue data, in keys, in `jobs.failures`. */
export function isQueueJobName(name: unknown): name is string {
  return typeof name === 'string' && JOB_NAME.test(name);
}
const FAILURE_CODE = /^[A-Za-z0-9_.-]{1,64}$/;
const SCHEMA_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * True when the dispatch URL is set (an environment without any database URL is `dev`), or, in a
 * regional deployment, any `DISPATCH_TENANT_DATABASE_URL_<ID>`: it has no main tenant database.
 */
export function dispatchConfigured(env: Env = process.env): boolean {
  const vars = commandEnv(undefined, env);
  if (vars[DISPATCH_URL]) return true;
  return (
    isRegionalDeployment(vars) &&
    Object.keys(loadDbEnv('dispatch', vars).tenantUrls)[0] !== undefined
  );
}

/**
 * Throws `DbEnvError` naming `DISPATCH_TENANT_DATABASE_URL` when it is not set. A regional
 * deployment passes without one: it may have no tenant database yet, and its worker waits.
 */
export function assertDispatchConfigured(env: Env = process.env): void {
  if (!isRegionalDeployment(env) && !dispatchConfigured(env))
    throw new DbEnvError(`${DISPATCH_URL} is not set`);
}

/**
 * The tenant database ids the dispatcher reaches (`main` first, when there is one); [] when not
 * configured.
 */
export function dispatchDatabaseIds(env: Env = process.env): string[] {
  if (!dispatchConfigured(env)) return [];
  return Object.keys(loadDbEnv('dispatch', commandEnv(undefined, env)).tenantUrls);
}

/** Whether the registry lets a queue run on a database: no restored copy, and in service. */
export const queueMayRunOn = (entry: Pick<DatabaseEntry, 'kind' | 'state'>): boolean =>
  entry.kind !== 'restore' && (entry.state === 'active' || entry.state === 'draining');

/** The ids of the environment this process has logged as missing from the registry's list. */
const unlisted = new Set<string>();

/** How long `queueDatabases` waits for the credential of one database. */
const CREDENTIAL_WAIT_MS = 10_000;

/**
 * `dispatchCredentialOpens`, given up after `CREDENTIAL_WAIT_MS` with the code `TIMEOUT`. The read
 * without an answer is then forgotten: it would be shared for as long as an opened credential (5
 * minutes), so every list asked for meanwhile would hang on it though the platform answers again.
 */
async function credentialOpens(databaseId: string, env: Env): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      forgetCredential(databaseId, 'dispatch', env);
      const error = new Error(`no credential of "${databaseId}" within ${CREDENTIAL_WAIT_MS} ms`);
      reject(Object.assign(error, { code: 'TIMEOUT' }));
    }, CREDENTIAL_WAIT_MS);
  });
  try {
    // The race also handles a rejection that comes after the limit.
    return await Promise.race([dispatchCredentialOpens(databaseId, env), late]);
  } finally {
    clearTimeout(timer);
  }
}

interface QueueListOptions {
  env: Env;
  maxAgeMs?: number;
  /** The role whose platform connection reads the list; default the process role. */
  reader?: DbRole;
}

/** `queueDatabases` for the databases whose region `serves` answers for; null: one without a row. */
async function databasesWhere(
  serves: (region: string | null) => boolean,
  { env, maxAgeMs, reader }: QueueListOptions,
): Promise<QueueDatabase[]> {
  const own = dispatchDatabaseIds(env);
  if (own.length === 0) return [];
  const listed = await listDatabases({
    env,
    ...(reader === undefined ? {} : { role: reader }),
    ...(maxAgeMs === undefined ? {} : { maxAgeMs }),
  });
  const byId = new Map(listed.map((entry) => [entry.id, entry]));
  const found: QueueDatabase[] = [];
  for (const id of own) {
    const entry = byId.get(id);
    if (entry && !(serves(entry.region) && queueMayRunOn(entry))) continue;
    if (!entry && !(id === 'main' && serves(null))) {
      if (!unlisted.has(id)) console.warn(`queue.database_unlisted ${JSON.stringify({ id })}`);
      unlisted.add(id);
      continue;
    }
    found.push({ id, kind: entry?.kind ?? 'shared', touchedAt: entry?.touchedAt ?? null });
  }
  const named = new Set(own);
  // One at a time, for the reason `tenantDatabaseIds` gives (the 4 platform connections).
  for (const entry of listed) {
    // The region first: the credential of another region's database is never read.
    if (named.has(entry.id) || !serves(entry.region) || !queueMayRunOn(entry)) continue;
    if (!(await credentialOpens(entry.id, env))) continue;
    found.push({ id: entry.id, kind: entry.kind, touchedAt: entry.touchedAt });
  }
  return found;
}

export interface QueueDatabasesOptions {
  env?: Env;
  maxAgeMs?: number;
  /** Default: the process role; every role but `admin` gets only the databases of its region. */
  role?: DbRole;
}

/**
 * The databases whose queue a worker serves; see the contract at the top of this file. The
 * registry's list leaves `retired` rows out, so a database of the environment that is not listed
 * may be a retired one, a restored copy among them: it is left out, with one log line per process
 * and id. No tenant is lost by it: `platform.tenants.database_id` references
 * `platform.databases`. Only `main` is served without a row, by the control plane's deployment.
 *
 * Nothing behind this list asks for a region again (`openQueue` opens what it is given), so another
 * region's databases are left out here (docs/design/part-31.md 2.19).
 */
export async function queueDatabases(
  options: QueueDatabasesOptions = {},
): Promise<QueueDatabase[]> {
  const { env = process.env, maxAgeMs, role } = options;
  const list = {
    env,
    ...(maxAgeMs === undefined ? {} : { maxAgeMs }),
    ...(role === undefined ? {} : { reader: role }),
  };
  if ((role ?? currentDbRole()) === 'admin') return databasesWhere(() => true, list);
  if (servesNone(env)) return [];
  const here = (region: string | null): boolean =>
    region === null ? !isRegionalDeployment(env) : servingRegion(region) === appRegion(env);
  return databasesWhere(here, list);
}

/**
 * What a worker or a drain pass may serve while the platform gives no list. The control plane's
 * deployment: `last`, the list it read before, else `main`, its own database. A regional
 * deployment, or one whose `APP_REGION` is unfit, never `main` unasked: of `last` the databases
 * whose region this process still knows to be served here, as `admin` all of them. `error`, why
 * there is no list, is then said in one line `regions.list_failed`.
 */
export function queueDatabasesUnlisted<D extends Pick<QueueDatabase, 'id' | 'kind'>>(
  options: { last?: readonly D[] | undefined; error?: unknown; role?: DbRole; env?: Env } = {},
): readonly (D | Pick<QueueDatabase, 'id' | 'kind'>)[] {
  const { last, error, env = process.env, role = currentDbRole() } = options;
  if (!isRegionalDeployment(env)) return last ?? [{ id: 'main', kind: 'shared' }];
  if (error !== undefined) listFailed(role, error);
  if (role === 'admin') return last ?? [];
  return (last ?? []).filter(({ id }) => {
    const region = knownDatabaseRegion(id, role, env);
    return region !== undefined && servingRegion(region) === appRegion(env);
  });
}

/**
 * The kind of each of `ids` a queue can run on, whatever region serves it: for the databases a test
 * names itself. One of the environment as it is, without asking the platform when all of them are;
 * another one when the registry lets a queue run on it.
 */
export async function namedQueueDatabases(
  ids: readonly string[],
  env: Env = process.env,
): Promise<Map<string, DatabaseKind>> {
  const named = new Map<string, DatabaseKind>();
  const configured = new Set(dispatchDatabaseIds(env));
  const listed = ids.every((id) => configured.has(id))
    ? []
    : await databasesWhere(() => true, { env });
  const kinds = new Map(listed.map((entry) => [entry.id, entry.kind]));
  for (const id of ids) {
    const kind = kinds.get(id) ?? (configured.has(id) ? 'shared' : undefined);
    if (kind) named.set(id, kind);
  }
  return named;
}

/** Whether the environment names the dispatch URL of `databaseId`: no registry credential then. */
export const queueUrlInEnvironment = (databaseId: string, env: Env = process.env): boolean =>
  environmentUrl(databaseId, 'dispatch', env) !== undefined;

/**
 * Whether the queue of `databaseId` is this deployment's to fill (its region serves the database); as
 * `admin` always. Rejects when the region is not known yet and the list cannot be read.
 */
export async function servesQueueDatabase(
  databaseId: string,
  options: { role?: DbRole; env?: Env } = {},
): Promise<boolean> {
  const role = options.role ?? currentDbRole();
  return role === 'admin' || servesDatabase(databaseId, role, options.env);
}

/**
 * The ids of `dispatchDatabaseIds` this deployment's region serves (docs/design/part-31.md 2.19), in
 * its order; as `admin` (default: the process role) all of them. The registry is read as `client`:
 * `erp_dispatch` reaches no platform database. When it cannot be read: one line
 * `regions.list_failed` and only the ids known to be served here without it (`servedIds`), so a
 * long-lived caller asks again; with an unfit `APP_REGION`: one line and none.
 */
export async function localDispatchIds(
  env: Env = process.env,
  role: DbRole = currentDbRole(),
): Promise<string[]> {
  const ids = dispatchDatabaseIds(env);
  return role === 'admin' ? ids : servedIds(ids, 'client', env);
}

/** The options `ensureQueues` passes to pg-boss for `name`. */
export function queueOptionsFor(
  name: QueueName,
  overrides: QueueOverrides = {},
): QueueCreateOptions {
  const s = QUEUE_SETTINGS[name];
  const expireInSeconds = overrides.expireInSeconds ?? JOB_EXPIRE_SECONDS;
  if (name === DEAD_QUEUE) {
    return {
      policy: QUEUE_POLICY,
      expireInSeconds,
      retryLimit: 0,
      retryDelay: 0,
      retryBackoff: false,
    };
  }
  const retryDelay = overrides.retryDelay ?? s.retryDelaySeconds;
  const retryLimit = overrides.retryLimit ?? s.attempts - 1;
  if (retryDelay === 0) {
    // pg-boss's back-off waits at least 1 s (`greatest(retry_delay, 1)`), so a zero delay (tests
    // only) is a plain retry without back-off: the retry is due at once.
    return {
      policy: QUEUE_POLICY,
      expireInSeconds,
      retryLimit,
      retryDelay,
      retryBackoff: false,
      deadLetter: DEAD_QUEUE,
    };
  }
  return {
    policy: QUEUE_POLICY,
    expireInSeconds,
    retryLimit,
    retryDelay,
    retryBackoff: true,
    retryDelayMax: Math.max(retryDelay, s.retryDelayMaxSeconds),
    deadLetter: DEAD_QUEUE,
  };
}

/** The options `work` passes to pg-boss for `name`. */
export function workOptionsFor(name: QueueName): QueueWorkOptions {
  const s = QUEUE_SETTINGS[name];
  return {
    batchSize: 1,
    includeMetadata: true,
    localConcurrency: s.perWorker,
    ...(s.perTenant === null ? {} : { groupConcurrency: s.perTenant }),
    pollingIntervalSeconds: s.pollingSeconds,
    burstWhenReadyExceeds: BURST_READY,
  };
}

/** The key of a job: one waiting or running job per key (policy `exclusive`). */
export function jobKey(data: QueueJobData): string {
  return `${data.job}:${data.ref ?? data.tenantId}#${data.n}`;
}

const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/** Checks that `data` is exactly `QueueJobData`; throws `QueueDataError` otherwise. */
export function parseQueueData(data: unknown): QueueJobData {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new QueueDataError('queue data must be an object');
  }
  const o = data as Record<string, unknown>;
  const settle = o.job === SETTLE_JOB;
  const allowed = new Set(['v', 'job', 'tenantId', 'ref', 'n', ...(settle ? ['refs'] : [])]);
  const extra = Object.keys(o).filter((k) => !allowed.has(k));
  if (extra.length > 0)
    throw new QueueDataError(`queue data has unknown keys: ${extra.join(', ')}`);
  for (const k of ['v', 'job', 'tenantId', 'ref', 'n']) {
    if (!(k in o)) throw new QueueDataError(`queue data lacks "${k}"`);
  }
  if (o.v !== 1) throw new QueueDataError('queue data "v" must be 1');
  if (!isQueueJobName(o.job)) {
    throw new QueueDataError('queue data "job" is not a job name');
  }
  if (!isUuid(o.tenantId)) throw new QueueDataError('queue data "tenantId" is not a UUID');
  if (o.ref !== null && !isUuid(o.ref)) {
    throw new QueueDataError('queue data "ref" is neither a UUID nor null');
  }
  if (typeof o.n !== 'number' || !Number.isSafeInteger(o.n) || o.n < 0) {
    throw new QueueDataError('queue data "n" is not an integer from 0');
  }
  const out: QueueJobData = {
    v: 1,
    job: o.job,
    tenantId: o.tenantId.toLowerCase(),
    ref: o.ref === null ? null : (o.ref as string).toLowerCase(),
    n: o.n,
  };
  if (settle) {
    const refs = o.refs;
    if (!Array.isArray(refs) || refs.length < 1 || refs.length > MAX_CLAIM) {
      throw new QueueDataError(`"${SETTLE_JOB}" needs "refs": 1 to ${MAX_CLAIM} outbox ids`);
    }
    if (!refs.every(isUuid)) throw new QueueDataError('queue data "refs" holds a non-UUID');
    out.refs = refs.map((r: string) => r.toLowerCase());
  }
  return out;
}

/** The `{ code, message }` stored for a failure; nothing else of an error is ever passed on. */
export function cleanFailure(failure: JobFailureInfo): JobFailureInfo {
  const code =
    typeof failure?.code === 'string' && FAILURE_CODE.test(failure.code) ? failure.code : 'error';
  const message =
    typeof failure?.message === 'string'
      ? failure.message.slice(0, MAX_MESSAGE)
      : 'The job failed.';
  return { code, message };
}

/** What a `work` handler's throw becomes: a `JobFailure`'s code and message, else `internal`. */
function failureOf(error: unknown): JobFailureInfo {
  if (error instanceof JobFailure)
    return cleanFailure({ code: error.code, message: error.message });
  return { code: 'internal', message: 'The job failed with an error that was not cleaned.' };
}

function assertQueueName(name: unknown, work = false): asserts name is QueueName {
  const names: readonly string[] = work ? WORK_QUEUES : QUEUE_NAMES;
  if (typeof name !== 'string' || !names.includes(name)) {
    throw new TypeError(`unknown ${work ? 'work ' : ''}queue "${String(name)}"`);
  }
}

function assertJobId(id: unknown): asserts id is string {
  if (!isUuid(id)) throw new TypeError('a queue job id is a UUID');
}

/** The statement runner pg-boss uses (its own pool, or the one a call passes as `db`). */
interface SqlExecutor {
  executeSql(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

/** Thrown when pg-boss's claim statement no longer has the shape a tenant scope is added to. */
export class QueueScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QueueScopeError';
  }
}

// pg-boss's claim statement (`fetchNextJob`): `WITH next AS (SELECT ... FROM <table> j WHERE
// j.name = ... AND j.state < 'active' AND NOT j.blocked AND ...) UPDATE <table> j SET state =
// 'active' ...`. The tenant condition goes next to `NOT j.blocked`, inside the CTE that picks and
// locks the jobs, so a job of another tenant is neither claimed nor locked.
const CLAIM_STATEMENT = /\bUPDATE\s+\S+\s+j\s+SET\s+state\s*=\s*'active'/i;
const CLAIM_ANCHOR = 'NOT j.blocked';
/** What a statement assigns: from `SET` to the condition, the output or the end. */
const SET_LIST = /\bSET\b([\s\S]*?)(?=\bWHERE\b|\bRETURNING\b|$)/gi;
/** The state assigned after another column, also behind a subquery that has its own `WHERE`. */
const LATER_ACTIVE = /,\s*"?state"?\s*=\s*'active'/i;
/** The output pg-boss stores when it expires a job itself (`failJobsByTimeout`). */
const EXPIRED_OUTPUT = { value: { message: 'job timed out' } };
const EXPIRY_BATCH = 1000;

/**
 * Whether a statement makes a job active, in whatever shape: an update that assigns `state` the
 * value `active`, written out or as a parameter. A condition on active jobs (what completes, fails
 * or touches a job) assigns nothing and does not count.
 */
function makesActive(text: string, values: readonly unknown[] | undefined): boolean {
  if (!/\bUPDATE\b/i.test(text)) return false;
  if (LATER_ACTIVE.test(text)) return true;
  for (const [, list = ''] of text.matchAll(SET_LIST)) {
    if (!/\bstate\b/i.test(list)) continue;
    if (/'active'/i.test(list)) return true;
    for (const [, n] of list.matchAll(/\$(\d+)/g)) {
      if (values?.[Number(n) - 1] === 'active') return true;
    }
  }
  return false;
}

/**
 * Adds the tenant condition to pg-boss's claim statement; any statement that claims nothing is
 * returned as it is. A claim of another shape (`makesActive`), or one without exactly one anchor,
 * throws `QueueScopeError` before it runs: a changed pg-boss never claims unscoped.
 */
export function scopeClaimStatement(
  text: string,
  values: readonly unknown[] | undefined,
  tenantIds: readonly string[],
): { text: string; values: unknown[] | undefined } {
  const known = CLAIM_STATEMENT.test(text);
  if (!known && !makesActive(text, values)) {
    return { text, values: values ? [...values] : undefined };
  }
  const at = text.indexOf(CLAIM_ANCHOR);
  if (!known || at < 0 || text.indexOf(CLAIM_ANCHOR, at + CLAIM_ANCHOR.length) >= 0) {
    throw new QueueScopeError(
      'the claim statement of pg-boss has changed: a tenant-scoped claim cannot be built',
    );
  }
  const list = [...(values ?? []), [...tenantIds]];
  const condition = `${CLAIM_ANCHOR} AND j.data->>'tenantId' = ANY($${list.length}::text[])`;
  return {
    text: text.slice(0, at) + condition + text.slice(at + CLAIM_ANCHOR.length),
    values: list,
  };
}

/** A runner whose claim statements carry the tenant condition. */
function scopedExecutor(
  run: (text: string, values?: unknown[]) => Promise<{ rows: unknown[] }>,
  tenantIds: readonly string[],
): SqlExecutor {
  return {
    executeSql(text, values) {
      const scoped = scopeClaimStatement(text, values, tenantIds);
      return run(scoped.text, scoped.values);
    },
  };
}

/** The lowercased, distinct tenant ids of a scope; null for none given. */
function tenantScope(ids: readonly string[] | undefined, what: string): string[] | null {
  if (ids === undefined) return null;
  if (!Array.isArray(ids) || !ids.every(isUuid)) {
    throw new TypeError(`${what}: tenantIds are UUIDs`);
  }
  return [...new Set(ids.map((id) => id.toLowerCase()))];
}

/** The tenants both scopes allow; null when neither is set. */
function narrowScope(outer: string[] | null, inner: string[] | null): string[] | null {
  if (outer === null) return inner;
  if (inner === null) return outer;
  return inner.filter((id) => outer.includes(id));
}

function defaultOnError(error: QueueError): void {
  console.error(JSON.stringify({ event: 'queue.error', code: error.code, message: error.message }));
}

function queueErrorOf(error: unknown): QueueError {
  const e = error as { code?: unknown; message?: unknown } | null;
  const code = typeof e?.code === 'string' ? e.code : undefined;
  const message = typeof e?.message === 'string' ? e.message.slice(0, MAX_MESSAGE) : String(error);
  return code === undefined ? { message } : { code, message };
}

/** The `{ code, message }` of an output that `fail` stored, else null. */
function storedFailure(output: unknown): JobFailureInfo | null {
  const o = output as { code?: unknown; message?: unknown } | null;
  if (typeof o?.code !== 'string' || typeof o.message !== 'string') return null;
  return cleanFailure({ code: o.code, message: o.message });
}

function toQueueJob(queue: QueueName, job: JobWithMetadata<unknown>): QueueJob {
  const out: QueueJob = {
    id: job.id,
    queue,
    data: job.data,
    attempt: job.retryCount + 1,
    lastAttempt: job.retryCount >= job.retryLimit,
    createdOn: new Date(job.createdOn),
  };
  // A dead-letter copy carries the failed job's id, queue, retries and output (`source_*`).
  if (job.sourceId) {
    out.failed = {
      id: job.sourceId,
      queue: job.sourceName ?? queue,
      attempts: (job.sourceRetryCount ?? 0) + 1,
      failure: storedFailure(job.sourceOutput),
    };
  }
  return out;
}

interface DueRow {
  seq: string;
  tenant_id: string;
  outbox_id: string;
  topic: string;
  run_at: Date;
  tries: number;
  created_at: Date;
}

// The claim locks what its update needs (`for no key update`: `seq` stays), so two claims never
// take one pointer, and a pointer another transaction holds `for key share` (kept from deletion,
// as the stats test of queue-tables.test.ts does) is still claimed, not skipped.
const CLAIM_DUE = `update jobs.due d
     set run_at = now() + make_interval(secs => ${CLAIM_SECONDS}), tries = d.tries + 1
   where d.seq in (
     select seq from jobs.due
      where run_at <= now() and ($2::uuid[] is null or tenant_id = any($2::uuid[]))
      order by run_at, seq
      limit $1
      for no key update skip locked)
  returning d.seq::text as seq, d.tenant_id::text as tenant_id, d.outbox_id::text as outbox_id,
            d.topic, d.run_at, d.tries, d.created_at`;

const DELETE_DUE = 'delete from jobs.due where seq = any($1::bigint[])';

const WORKER_KINDS: readonly WorkerKind[] = ['worker', 'staff', 'drain'];
const FAILURE_STATES: readonly FailureState[] = ['open', 'retried', 'discarded'];
const SCHEDULE_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,199}$/;
const MIN_SCHEDULE_SECONDS = 60;
const DEFAULT_PAGE = 50;
const MAX_PAGE = 100;
const WORKER_WINDOW_SECONDS = 24 * 3600;

function assertSeconds(seconds: unknown, what: string): asserts seconds is number {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    throw new TypeError(`${what} is a number of seconds from 0`);
  }
}

function assertDateOrUndefined(value: unknown, what: string): void {
  if (value !== undefined && !(value instanceof Date && !Number.isNaN(value.getTime()))) {
    throw new TypeError(`${what} is a Date`);
  }
}

function assertIds(ids: readonly string[] | undefined, what: string): void {
  if (ids !== undefined && !ids.every(isUuid)) throw new TypeError(`${what}: ids are UUIDs`);
}

interface FailureDbRow {
  id: string;
  queue: string;
  job: string;
  tenant_id: string | null;
  outbox_id: string | null;
  attempts: number;
  code: string;
  message: string;
  failed_at: Date;
  state: FailureState;
  resolved_at: Date | null;
  resolved_by: string | null;
}

const FAILURE_COLUMNS = `id::text as id, queue, job, tenant_id::text as tenant_id,
  outbox_id::text as outbox_id, attempts, code, message, failed_at, state, resolved_at,
  resolved_by::text as resolved_by`;

function failureRowOf(r: FailureDbRow): FailureRow {
  return {
    id: r.id,
    queue: r.queue,
    job: r.job,
    tenantId: r.tenant_id,
    outboxId: r.outbox_id,
    attempts: Number(r.attempts),
    code: r.code,
    message: r.message,
    failedAt: new Date(r.failed_at),
    state: r.state,
  };
}

/** The cursor of a page: the last row's `failed_at` (microseconds, as text) and id. */
function encodeCursor(failedAt: string, id: string): string {
  return Buffer.from(JSON.stringify([failedAt, id]), 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): { failedAt: string; id: string } {
  try {
    const v: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      Array.isArray(v) &&
      v.length === 2 &&
      typeof v[0] === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v[0]) &&
      isUuid(v[1])
    ) {
      return { failedAt: v[0], id: v[1] };
    }
  } catch {
    // falls through to the error below
  }
  throw new TypeError('failures.list: the cursor is not one this list returned');
}

/** The URL of `erp_dispatch` for a database, with an error naming the variable for an id nobody knows. */
async function dispatchUrl(databaseId: string, env: Env): Promise<string> {
  try {
    return await databaseUrl(databaseId, 'dispatch', env);
  } catch (error) {
    if (!(error instanceof UnknownDatabaseError)) throw error;
    // `main` has no `_<ID>`; it is missing in a regional deployment only.
    const name = databaseId === 'main' ? '' : `_${databaseId.toUpperCase()}`;
    throw new DbEnvError(`${DISPATCH_URL}${name} is not set`);
  }
}

/** Opens pg-boss on one tenant database as `erp_dispatch`. */
export async function openQueue(options: OpenQueueOptions = {}): Promise<Queue> {
  const databaseId = (options.databaseId ?? 'main').toLowerCase();
  const schema = options.schema ?? 'pgboss';
  if (!SCHEMA_NAME.test(schema)) throw new TypeError(`"${schema}" is not a queue schema name`);
  const intervalSeconds = options.superviseIntervalSeconds ?? DEFAULT_SUPERVISE_SECONDS;
  if (!Number.isInteger(intervalSeconds) || intervalSeconds < 1) {
    throw new TypeError('superviseIntervalSeconds is an integer from 1');
  }
  const env = options.env ?? process.env;
  assertDispatchConfigured(env);
  const oneTenant = options.oneTenant ?? false;
  const onError = options.onError ?? defaultOnError;
  const scope = tenantScope(options.tenantIds, 'openQueue');
  const settings: ConstructorOptions = {
    schema,
    max: oneTenant ? ONE_TENANT_POOL_MAX : POOL_MAX,
    application_name: 'erp-dispatch',
    // No DDL at run time: the schema comes from migration 0200 (decision 016).
    migrate: false,
    createSchema: false,
    // Schedules are our own table `jobs.schedules` (design 2.9).
    schedule: false,
    // A rebuild of an index is DDL; partitioned stats and warnings create and drop tables.
    reindex: false,
    persistQueueStats: false,
    persistWarnings: false,
    // A scoped queue never runs pg-boss's pass: it expires every tenant's jobs and deletes old ones.
    supervise: scope === null ? (options.supervise ?? false) : false,
    superviseIntervalSeconds: intervalSeconds,
    monitorIntervalSeconds: intervalSeconds,
    // The ready counts `burstWhenReadyExceeds` reads are refreshed as often as the monitor writes
    // them (pg-boss's default is every 60 s).
    queueCacheIntervalSeconds: intervalSeconds,
    // Our own heartbeats live in `jobs.workers` (design 2.7).
    registerInstance: false,
    useListenNotify: false,
    openTelemetry: { enabled: false },
  };
  const start = async (url: string): Promise<PgBoss> => {
    const started = new PgBoss({ ...settings, connectionString: url });
    started.on('error', (error: unknown) => onError(queueErrorOf(scrubUrlError(error, url))));
    if (scope !== null) {
      // Every statement of this pg-boss goes through this runner (its fetch loops included), so each
      // of its claims carries the tenant condition. Set before `start`, before any claim, and on
      // every instance: also on the one opened with a credential read again.
      const own = started.getDb() as unknown as SqlExecutor;
      const unscoped = own.executeSql.bind(own);
      own.executeSql = scopedExecutor(unscoped, scope).executeSql;
    }
    try {
      return await started.start();
    } catch (error) {
      // What had started is stopped and the pool ended; the error of the start is the one told.
      await started.stop({ graceful: false }).catch(() => {});
      throw scrubUrlError(error, url);
    }
  };
  const boss = await start(await dispatchUrl(databaseId, env)).catch(async (error: unknown) => {
    // A rotated password of a sealed credential: it is dropped and read once more (as tenant-db.ts
    // does for the pools of the other roles). Not for a password the platform refused.
    if ((error as { code?: unknown } | null)?.code !== '28P01') throw error;
    if (environmentUrl(databaseId, 'dispatch', env) !== undefined) throw error;
    forgetCredential(databaseId, 'dispatch', env);
    console.warn(`db.credential_refetch ${JSON.stringify({ databaseId, role: 'dispatch' })}`);
    return start(await dispatchUrl(databaseId, env));
  });
  const db = boss.getDb();

  /** Fails the active jobs of `tenantIds` past their expiry, as pg-boss's expiry does. */
  const expireJobsOf = async (tenantIds: readonly string[]): Promise<void> => {
    if (tenantIds.length === 0) return;
    const { rows } = await db.executeSql(
      `select name, id::text as id, retry_count from ${schema}.job
        where state = 'active' and name = any($1::text[])
          and (started_on + expire_seconds * interval '1s') < ${schema}.job_now()
          and data->>'tenantId' = any($2::text[])
        limit ${EXPIRY_BATCH}`,
      [[...QUEUE_NAMES], [...tenantIds]],
    );
    const byQueue = new Map<string, { id: string; retryCount: number }[]>();
    for (const r of rows as { name: string; id: string; retry_count: number }[]) {
      const list = byQueue.get(r.name) ?? [];
      list.push({ id: r.id, retryCount: Number(r.retry_count) });
      byQueue.set(r.name, list);
    }
    // Fenced by the attempt: a job settled or claimed again meanwhile is left alone.
    for (const [name, jobs] of byQueue) await boss.fail(name, jobs, EXPIRED_OUTPUT);
  };

  // A scoped queue's own supervise timer (the worker's): only its tenants' expired jobs.
  let superviseTimer: ReturnType<typeof setInterval> | null = null;
  if (scope !== null && options.supervise) {
    let passing = false;
    superviseTimer = setInterval(() => {
      if (passing) return;
      passing = true;
      expireJobsOf(scope)
        .catch((error) => onError(queueErrorOf(error)))
        .finally(() => {
          passing = false;
        });
    }, intervalSeconds * 1000);
    superviseTimer.unref?.();
  }

  const queue: Queue = {
    databaseId,
    schema,

    async supervise(superviseOptions = {}) {
      const tenantIds = narrowScope(scope, tenantScope(superviseOptions.tenantIds, 'supervise'));
      if (tenantIds === null) {
        await boss.supervise();
        return;
      }
      await expireJobsOf(tenantIds);
    },

    async ensureQueues(overrides = {}) {
      const ensured: EnsuredQueue[] = [];
      // `dead` first: a queue's dead letter must exist when the queue is created.
      for (const name of [DEAD_QUEUE, ...WORK_QUEUES] as QueueName[]) {
        const opts = queueOptionsFor(name, overrides);
        // Never `partition: true`: then create_queue creates a table. Without it, it inserts a row
        // (and does nothing when the queue exists).
        await boss.createQueue(name, { ...opts });
        const { policy: _policy, ...changeable } = opts;
        await boss.updateQueue(name, {
          ...changeable,
          // null clears a value an earlier ensureQueues left (pg-boss refuses a maximum without
          // back-off).
          retryDelayMax: changeable.retryDelayMax ?? null,
          deadLetter: name === DEAD_QUEUE ? null : DEAD_QUEUE,
        } as Parameters<typeof boss.updateQueue>[1]);
        ensured.push({ name, options: opts });
      }
      return ensured;
    },

    async claimDue(limit = MAX_CLAIM, claimOptions = {}) {
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_CLAIM) {
        throw new TypeError(`claimDue takes 1 to ${MAX_CLAIM} pointers`);
      }
      const tenantIds = narrowScope(scope, tenantScope(claimOptions.tenantIds, 'claimDue'));
      const { rows } = await db.executeSql(CLAIM_DUE, [limit, tenantIds]);
      return (rows as DueRow[])
        .map((r) => ({
          seq: r.seq,
          tenantId: r.tenant_id,
          outboxId: r.outbox_id,
          topic: r.topic,
          runAt: new Date(r.run_at),
          tries: Number(r.tries),
          createdAt: new Date(r.created_at),
        }))
        .sort((a, b) => (BigInt(a.seq) < BigInt(b.seq) ? -1 : 1));
    },

    async deleteDue(seqs) {
      if (seqs.length === 0) return 0;
      if (!seqs.every((s) => typeof s === 'string' && /^[0-9]{1,19}$/.test(s))) {
        throw new TypeError('deleteDue: seqs are the bigint ids of claimed pointers');
      }
      const { rows } = await db.executeSql(
        `with gone as (${DELETE_DUE} returning 1)
        select count(*)::int as n from gone`,
        [[...seqs]],
      );
      return Number((rows[0] as { n: number } | undefined)?.n ?? 0);
    },

    async send(name, data, sendOptions = {}) {
      assertQueueName(name, true);
      const clean = parseQueueData(data);
      if (sendOptions.startAfter !== undefined && !(sendOptions.startAfter instanceof Date)) {
        throw new TypeError('send: startAfter is a Date');
      }
      return boss.send(name, clean as unknown as object, {
        singletonKey: jobKey(clean),
        group: { id: clean.tenantId },
        ...(sendOptions.startAfter ? { startAfter: sendOptions.startAfter } : {}),
      });
    },

    async fetch(name, fetchOptions = {}) {
      assertQueueName(name);
      const batchSize = fetchOptions.batchSize ?? 1;
      const { groupConcurrency } = workOptionsFor(name);
      const tenantIds = tenantScope(fetchOptions.tenantIds, 'fetch');
      const jobs = await boss.fetch<unknown>(name, {
        batchSize,
        includeMetadata: true,
        ...(groupConcurrency === undefined ? {} : { groupConcurrency }),
        // pg-boss runs this call's statements through `db`: its claim carries the condition (on a
        // scoped queue, the queue's condition as well).
        ...(tenantIds === null
          ? {}
          : {
              db: scopedExecutor(
                (text, values) => db.executeSql(text, values),
                tenantIds,
              ) as unknown as typeof db,
            }),
      });
      return jobs.map((j) => toQueueJob(name, j));
    },

    async complete(name, id) {
      assertQueueName(name);
      assertJobId(id);
      const r = await boss.complete(name, id);
      return r.affected > 0;
    },

    async fail(name, id, failure) {
      assertQueueName(name);
      assertJobId(id);
      const r = await boss.fail(name, id, cleanFailure(failure));
      return r.affected > 0;
    },

    async work(name, handler) {
      assertQueueName(name);
      const workOptions = workOptionsFor(name);
      if (oneTenant) {
        // Every job is of the one tenant: more loops than its limit only poll.
        workOptions.localConcurrency = workOptions.groupConcurrency ?? workOptions.localConcurrency;
      }
      // One pg-boss worker per loop, so that each loop knows its own worker id. pg-boss's `run()`
      // waits the polling interval after every fetch, also after one that brought a job; the 8
      // loops of `interactive` then fetch in phase once per 0.5 s and a tenant gets at most its 2
      // slots per 0.5 s (TK4S01). A loop that got a job marks itself notified (pg-boss's own
      // in-process `notifyWorker`; no LISTEN/NOTIFY, decision 016), so `run()` skips that one wait
      // and fetches again once the job is settled. A loop whose fetch was empty runs no handler and
      // is not notified: it waits the polling interval, as an idle worker did before. The limits
      // stay those of design 2.5: `localConcurrency` loops of one job each, `groupConcurrency`
      // checked by every fetch, the queue's expiry and the runner's own run limit per job.
      const loopOptions = { ...workOptions, localConcurrency: 1 };
      const ids: string[] = [];
      for (let loop = 0; loop < workOptions.localConcurrency; loop++) {
        let own: string | null = null;
        const id = await boss.work<unknown, void, WorkOptions & { includeMetadata: true }>(
          name,
          { ...loopOptions },
          async (jobs: JobWithMetadata<unknown>[]) => {
            // Called only with jobs (pg-boss skips the handler on an empty fetch). The mark lasts
            // until this loop's next fetch, so it holds whether the job completes or fails.
            if (own !== null && jobs.length > 0) boss.notifyWorker(own);
            for (const job of jobs) {
              try {
                await handler(toQueueJob(name, job), job.signal);
              } catch (error) {
                // pg-boss stores what is thrown; a plain `{ code, message }` is stored as it is,
                // where an Error would bring its stack and every property along.
                throw failureOf(error);
              }
            }
          },
        );
        own = id;
        ids.push(id);
      }
      return { id: ids[0] as string, queue: name, options: workOptions };
    },

    async beat(worker, beatOptions = {}) {
      if (!isUuid(worker?.id)) throw new TypeError('beat: the worker id is a UUID');
      if (!WORKER_KINDS.includes(worker.kind)) {
        throw new TypeError(`beat: unknown worker kind "${String(worker.kind)}"`);
      }
      if (!Array.isArray(worker.queues) || !worker.queues.every((q) => typeof q === 'string')) {
        throw new TypeError('beat: queues is a list of queue names');
      }
      assertDateOrUndefined(beatOptions.at, 'beat: at');
      assertDateOrUndefined(worker.startedAt, 'beat: startedAt');
      await db.executeSql(
        `insert into jobs.workers (id, kind, queues, build, started_at, seen_at)
         values ($1::uuid, $2, $3::text[], $4, coalesce($5::timestamptz, $6::timestamptz, now()),
                 coalesce($6::timestamptz, now()))
         on conflict (id) do update
           set kind = excluded.kind, queues = excluded.queues, build = excluded.build,
               seen_at = excluded.seen_at`,
        [
          worker.id,
          worker.kind,
          [...worker.queues],
          worker.build ?? null,
          worker.startedAt ?? null,
          beatOptions.at ?? null,
        ],
      );
    },

    async liveWorker(kind, withinSeconds, liveOptions = {}) {
      if (!WORKER_KINDS.includes(kind)) throw new TypeError(`liveWorker: unknown kind "${kind}"`);
      assertSeconds(withinSeconds, 'liveWorker: withinSeconds');
      assertDateOrUndefined(liveOptions.now, 'liveWorker: now');
      assertIds(liveOptions.ids, 'liveWorker');
      const { rows } = await db.executeSql(
        `select exists (
           select from jobs.workers
            where kind = $1
              and seen_at >= coalesce($3::timestamptz, now()) - make_interval(secs => $2::float8)
              and ($4::uuid[] is null or id = any($4::uuid[]))) as live`,
        [
          kind,
          withinSeconds,
          liveOptions.now ?? null,
          liveOptions.ids ? [...liveOptions.ids] : null,
        ],
      );
      return (rows[0] as { live: boolean } | undefined)?.live === true;
    },

    async liveBuilds(withinSeconds, liveOptions = {}) {
      assertSeconds(withinSeconds, 'liveBuilds: withinSeconds');
      assertDateOrUndefined(liveOptions.now, 'liveBuilds: now');
      assertIds(liveOptions.ids, 'liveBuilds');
      const { rows } = await db.executeSql(
        `select distinct build from jobs.workers
          where kind in ('worker', 'drain') and build is not null
            and seen_at >= coalesce($2::timestamptz, now()) - make_interval(secs => $1::float8)
            and ($3::uuid[] is null or id = any($3::uuid[]))
          order by build`,
        [withinSeconds, liveOptions.now ?? null, liveOptions.ids ? [...liveOptions.ids] : null],
      );
      return (rows as { build: string }[]).map((r) => r.build);
    },

    async syncSchedules(defs) {
      if (defs.length === 0) return;
      const seen = new Set<string>();
      for (const d of defs) {
        if (typeof d?.name !== 'string' || !SCHEDULE_NAME.test(d.name)) {
          throw new TypeError('syncSchedules: a schedule name is letters, digits and _ . : -');
        }
        if (seen.has(d.name)) throw new TypeError(`syncSchedules: "${d.name}" is listed twice`);
        seen.add(d.name);
        if (!isQueueJobName(d.job)) {
          throw new TypeError(`syncSchedules: "${d.name}" has no valid job name`);
        }
        if (!Number.isInteger(d.everySeconds) || d.everySeconds < MIN_SCHEDULE_SECONDS) {
          throw new TypeError(
            `syncSchedules: "${d.name}" runs every ${MIN_SCHEDULE_SECONDS} seconds or more`,
          );
        }
      }
      // In name order, so two processes syncing the same names lock the rows in one order and
      // never deadlock (each may list them in its own order).
      const sorted = [...defs].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      await db.executeSql(
        `insert into jobs.schedules (name, job, every_seconds, next_run_at)
         select n, j, e, now() from unnest($1::text[], $2::text[], $3::int[]) as t(n, j, e)
         on conflict (name) do update
           set job = excluded.job, every_seconds = excluded.every_seconds, updated_at = now()
         where jobs.schedules.job is distinct from excluded.job
            or jobs.schedules.every_seconds is distinct from excluded.every_seconds`,
        [sorted.map((d) => d.name), sorted.map((d) => d.job), sorted.map((d) => d.everySeconds)],
      );
    },

    async claimSchedules(names, claimOptions = {}) {
      if (!names.every((n) => typeof n === 'string')) {
        throw new TypeError('claimSchedules: names are strings');
      }
      assertDateOrUndefined(claimOptions.now, 'claimSchedules: now');
      if (names.length === 0) return [];
      const { rows } = await db.executeSql(
        `with t as (select coalesce($2::timestamptz, now()) as at)
         update jobs.schedules s
            set last_run_at = s.next_run_at,
                next_run_at = t.at + make_interval(secs => s.every_seconds),
                updated_at = now()
           from t
          where s.name = any($1::text[]) and s.next_run_at <= t.at
          returning s.name, s.job, s.last_run_at as due_at`,
        [[...names], claimOptions.now ?? null],
      );
      return (rows as { name: string; job: string; due_at: Date }[])
        .map((r) => ({ name: r.name, job: r.job, dueAt: new Date(r.due_at) }))
        .sort((a, b) => (a.name < b.name ? -1 : 1));
    },

    async nextWork({ queues, schedules, tenantIds }) {
      for (const name of queues) assertQueueName(name);
      if (!schedules.every((n) => typeof n === 'string')) {
        throw new TypeError('nextWork: schedules are names');
      }
      assertIds(tenantIds, 'nextWork: tenantIds');
      // A scoped queue never takes another tenant's pointer or job, so neither is work for it.
      const pointersOf = narrowScope(scope, tenantIds?.map((id) => id.toLowerCase()) ?? null);
      // `least` leaves nulls out. Rounded up, so that work is due once that time has passed.
      const { rows } = await db.executeSql(
        `select ceil(extract(epoch from least(
                  (select min(run_at) from jobs.due
                    where $3::uuid[] is null or tenant_id = any($3::uuid[])),
                  (select min(case when state = 'active' then now() else start_after end)
                     from ${schema}.job
                    where name = any($1::text[]) and state in ('created', 'retry', 'active')
                      and ($4::text[] is null or data->>'tenantId' = any($4::text[]))),
                  (select min(next_run_at) from jobs.schedules where name = any($2::text[]))
                ) - now()) * 1000)::float8 as ms`,
        [[...queues], [...schedules], pointersOf, scope],
      );
      return (rows[0] as { ms: number | null } | undefined)?.ms ?? null;
    },

    failures: {
      async add(row) {
        if (!isUuid(row?.id)) throw new TypeError('failures.add: the id is a UUID');
        assertQueueName(row.queue);
        if (!isQueueJobName(row.job)) {
          throw new TypeError('failures.add: job is not a job name');
        }
        for (const [k, v] of [
          ['tenantId', row.tenantId],
          ['outboxId', row.outboxId],
        ] as const) {
          if (v !== undefined && v !== null && !isUuid(v)) {
            throw new TypeError(`failures.add: ${k} is a UUID or null`);
          }
        }
        if (!Number.isInteger(row.attempts) || row.attempts < 0) {
          throw new TypeError('failures.add: attempts is an integer from 0');
        }
        if (typeof row.code !== 'string' || !FAILURE_CODE.test(row.code)) {
          throw new TypeError('failures.add: the code is not a failure code');
        }
        if (typeof row.message !== 'string') throw new TypeError('failures.add: message is text');
        assertDateOrUndefined(row.failedAt, 'failures.add: failedAt');
        const { rows } = await db.executeSql(
          `with ins as (
             insert into jobs.failures
               (id, queue, job, tenant_id, outbox_id, attempts, code, message, failed_at)
             values ($1::uuid, $2, $3, $4::uuid, $5::uuid, $6, $7, $8, coalesce($9::timestamptz, now()))
             on conflict (id) do nothing
             returning 1)
           select count(*)::int as n from ins`,
          [
            row.id,
            row.queue,
            row.job,
            row.tenantId ?? null,
            row.outboxId ?? null,
            row.attempts,
            row.code,
            row.message,
            row.failedAt ?? null,
          ],
        );
        return Number((rows[0] as { n: number } | undefined)?.n ?? 0) > 0;
      },

      async get(id) {
        assertJobId(id);
        const { rows } = await db.executeSql(
          `select ${FAILURE_COLUMNS} from jobs.failures where id = $1::uuid`,
          [id],
        );
        const r = rows[0] as FailureDbRow | undefined;
        if (!r) return null;
        return {
          ...failureRowOf(r),
          resolvedAt: r.resolved_at === null ? null : new Date(r.resolved_at),
          resolvedBy: r.resolved_by,
        };
      },

      async list(listOptions = {}) {
        const limit = listOptions.limit ?? DEFAULT_PAGE;
        if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE) {
          throw new TypeError(`failures.list: limit is 1 to ${MAX_PAGE}`);
        }
        if (listOptions.state !== undefined && !FAILURE_STATES.includes(listOptions.state)) {
          throw new TypeError(`failures.list: unknown state "${String(listOptions.state)}"`);
        }
        if (listOptions.tenantId !== undefined && !isUuid(listOptions.tenantId)) {
          throw new TypeError('failures.list: tenantId is a UUID');
        }
        const after = listOptions.cursor === undefined ? null : decodeCursor(listOptions.cursor);
        const { rows } = await db.executeSql(
          `select ${FAILURE_COLUMNS},
                  to_char(failed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_at
             from jobs.failures
            where ($1::text is null or state = $1)
              and ($2::uuid is null or tenant_id = $2::uuid)
              and ($3::timestamptz is null or (failed_at, id) < ($3::timestamptz, $4::uuid))
            order by failed_at desc, id desc
            limit $5`,
          [
            listOptions.state ?? null,
            listOptions.tenantId ?? null,
            after?.failedAt ?? null,
            after?.id ?? null,
            limit + 1,
          ],
        );
        const all = rows as (FailureDbRow & { cursor_at: string })[];
        const page = all.slice(0, limit);
        const last = page[page.length - 1];
        return {
          rows: page.map(failureRowOf),
          nextCursor: all.length > limit && last ? encodeCursor(last.cursor_at, last.id) : null,
        };
      },

      async resolve(id, state, staffId) {
        assertJobId(id);
        if (state !== 'retried' && state !== 'discarded') {
          throw new TypeError('failures.resolve: state is retried or discarded');
        }
        if (!isUuid(staffId)) throw new TypeError('failures.resolve: staffId is a UUID');
        const { rows } = await db.executeSql(
          `with upd as (
             update jobs.failures
                set state = $2, resolved_at = now(), resolved_by = $3::uuid
              where id = $1::uuid and state = 'open'
              returning 1)
           select count(*)::int as n from upd`,
          [id, state, staffId],
        );
        return Number((rows[0] as { n: number } | undefined)?.n ?? 0) > 0;
      },

      async deleteOlderThan(days) {
        if (typeof days !== 'number' || !Number.isInteger(days) || days < 1) {
          throw new TypeError('failures.deleteOlderThan: days is an integer from 1');
        }
        const { rows } = await db.executeSql(
          `with gone as (
             delete from jobs.failures where failed_at < now() - make_interval(days => $1::int)
             returning 1)
           select count(*)::int as n from gone`,
          [days],
        );
        return Number((rows[0] as { n: number } | undefined)?.n ?? 0);
      },

      async openCounts(tenantIds) {
        if (tenantIds !== undefined) {
          if (!Array.isArray(tenantIds) || !tenantIds.every(isUuid)) {
            throw new TypeError('failures.openCounts: tenantIds are UUIDs');
          }
          if (tenantIds.length === 0) return { total: 0, byTenant: new Map() };
        }
        const { rows } = await db.executeSql(
          `select tenant_id::text as tenant_id, count(*)::int as n from jobs.failures
            where state = 'open' and ($1::uuid[] is null or tenant_id = any($1::uuid[]))
            group by tenant_id`,
          [tenantIds === undefined ? null : [...tenantIds]],
        );
        const byTenant = new Map<string, number>();
        let total = 0;
        for (const r of rows as { tenant_id: string | null; n: number }[]) {
          const n = Number(r.n);
          total += n;
          if (r.tenant_id !== null) byTenant.set(r.tenant_id, n);
        }
        return { total, byTenant };
      },

      async openCountsSince(since) {
        if (!(since instanceof Map)) {
          throw new TypeError('failures.openCountsSince: since is a Map of tenant id to time');
        }
        const ids: string[] = [];
        const times: string[] = [];
        for (const [tenantId, at] of since) {
          if (!isUuid(tenantId)) {
            throw new TypeError('failures.openCountsSince: tenant ids are UUIDs');
          }
          if (!(at instanceof Date) || Number.isNaN(at.getTime())) {
            throw new TypeError('failures.openCountsSince: each time is a valid Date');
          }
          ids.push(tenantId);
          times.push(at.toISOString());
        }
        if (ids.length === 0) return new Map();
        const { rows } = await db.executeSql(
          `select f.tenant_id::text as tenant_id, count(*)::int as n
             from jobs.failures f
             join unnest($1::uuid[], $2::timestamptz[]) as s (tenant_id, since)
               on f.tenant_id = s.tenant_id
            where f.state = 'open' and f.failed_at > s.since
            group by f.tenant_id`,
          [ids, times],
        );
        const counts = new Map<string, number>();
        for (const r of rows as { tenant_id: string; n: number }[]) {
          counts.set(r.tenant_id, Number(r.n));
        }
        return counts;
      },
    },

    async stats() {
      const workers = await db.executeSql(
        `select id::text as id, kind, queues, build, seen_at from jobs.workers
          where seen_at > now() - make_interval(secs => $1::float8)
          order by seen_at desc, id`,
        [WORKER_WINDOW_SECONDS],
      );
      // Counted from the job table: `getQueueStats` serves numbers cached by the last monitor pass.
      const jobs = await db.executeSql(
        `select name,
                count(*) filter (where state in ('created', 'retry'))::int as queued,
                count(*) filter (where state = 'active')::int as active,
                coalesce(floor(extract(epoch from now() - min(start_after)
                  filter (where state in ('created', 'retry') and start_after <= now()))), 0)::int
                  as oldest
           from ${schema}.job
          where name = any($1::text[]) and state in ('created', 'retry', 'active')
          group by name`,
        [[...QUEUE_NAMES]],
      );
      // The lag counts from the time a pointer was first due: a pointer planned for later waits for
      // its time, not for a dispatcher. Each claim moved `run_at` at least one lease ahead of the
      // time before and nothing else moves it, so `run_at` less `tries` leases is the latest that
      // time can be, and a pointer claimed again and again without being sent keeps its lag. A
      // pointer written with a past time ("run at once") waits only since it was written: without
      // `created_at` it would be lag at once, and a very old time would not fit the integer. A
      // pointer not due yet comes out negative. One scan, the one the count needs anyway.
      const due = await db.executeSql(
        `select count(*)::int as count,
                greatest(0, coalesce(floor(extract(epoch from now() - min(greatest(created_at,
                  run_at - tries * interval '${CLAIM_SECONDS} seconds')))), 0))::int as oldest
           from jobs.due`,
      );
      const failed = await db.executeSql(
        `select count(*)::int as n from jobs.failures where state = 'open'`,
      );
      const byName = new Map(
        (jobs.rows as { name: string; queued: number; active: number; oldest: number }[]).map(
          (r) => [r.name, r],
        ),
      );
      const d = due.rows[0] as { count: number; oldest: number } | undefined;
      return {
        workers: (
          workers.rows as {
            id: string;
            kind: WorkerKind;
            queues: string[];
            build: string | null;
            seen_at: Date;
          }[]
        ).map((r) => ({
          id: r.id,
          kind: r.kind,
          queues: r.queues,
          build: r.build,
          seenAt: new Date(r.seen_at),
        })),
        queues: QUEUE_NAMES.map((name) => {
          const r = byName.get(name);
          return {
            name,
            queued: Number(r?.queued ?? 0),
            active: Number(r?.active ?? 0),
            oldestQueuedSeconds: Math.max(0, Number(r?.oldest ?? 0)),
          };
        }),
        due: { count: Number(d?.count ?? 0), oldestSeconds: Math.max(0, Number(d?.oldest ?? 0)) },
        openFailures: Number((failed.rows[0] as { n: number } | undefined)?.n ?? 0),
      };
    },

    async close(closeOptions = {}) {
      if (superviseTimer) clearInterval(superviseTimer);
      await boss.stop({
        graceful: true,
        close: true,
        timeout: closeOptions.timeoutMs ?? DEFAULT_CLOSE_MS,
      });
    },
  };
  return queue;
}
