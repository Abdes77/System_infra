// The job registry (docs/design/part-02.md section 10): what is defined, which event a job
// takes and which schedules exist. Pure bookkeeping: nothing here touches the database.
import type { Actor, Change, Json, OutboxHandler, TenantDb } from '@erp/db';
import type { WorkQueueName } from '@erp/db/queue';
import { DEFAULT_JOB_ACCOUNT, JOB_ACCOUNTS, type JobAccount } from './account.ts';
import type { JobErrorReporter } from './report.ts';

/** The queues a job may name: the work queues of `@erp/db/queue` (never `dead`). */
export type QueueName = WorkQueueName;

export interface JobContext {
  job: string;
  tenantId: string;
  attempt: number;
  lastAttempt: boolean;
  signal: AbortSignal;
  /** `getTenantDb(tenantId)` in the worker's role. */
  db: TenantDb;
  /** The system actor; request id `job:<queue job id>`. */
  actor: Actor;
  /** None when the job was scheduled. */
  event?: { id: string; topic: string; payload: Json; createdAt: Date };
  /** `<job>:<event id>`, or `<job>:<tenant id>:<scheduled time>`. */
  idempotencyKey: string;
  /** `commitChange` and "done" in one transaction. */
  commit<T>(change: Change<T>): Promise<T>;
}

/**
 * What a run asks for: nothing, or a continuation `afterSeconds` from now (default at once). The
 * queue keeps one waiting or running job per key `<job>:<event or tenant>#<n>`. A continuation gets
 * `n + 1`, so work with an end counts its runs. With `loop` it gets 1 and 2 in turn: a job without
 * an end is then single per tenant, because of two loops one finds the other's key taken and ends,
 * and a scheduled start (`#0`) beside a living loop soon ends the same way.
 */
// biome-ignore lint/suspicious/noConfusingVoidType: handlers that return nothing are `Promise<void>`
export type JobResult = void | { again: { afterSeconds?: number; loop?: true } };

/** What a job's `failed` gets: the run that failed for good (`failed.ts`). */
export interface FailedContext {
  job: string;
  tenantId: string;
  /** `getTenantDb(tenantId)` in the worker's role. */
  db: TenantDb;
  /** The system actor; request id `job:<queue job id>`. */
  actor: Actor;
  /** None when the job was scheduled. */
  event?: { id: string; topic: string; payload: Json; createdAt: Date };
  /** The code the job failed with. */
  code: string;
  /** Aborted when the hook's own time is over. */
  signal: AbortSignal;
}

export interface JobDef {
  name: string;
  queue: QueueName;
  /** A feature key; `@erp/jobs` may import `@erp/db` only, so it is a plain string here. */
  feature: string;
  /**
   * What the job does for an account that is not open (`account.ts`): named at `defineJob`, or
   * for the job's name in the list given to `nameJobAccounts`; neither is `waits`.
   */
  account?: JobAccount;
  handler(ctx: JobContext): Promise<JobResult>;
  /**
   * Closes what the job began when it failed for good outside its handler (`failed.ts`). Safe to
   * repeat; may never run, so a daily pass closes what is left.
   */
  failed?(ctx: FailedContext): Promise<void>;
  /**
   * For a job that `drops`: ends what waits for the dropped event (a queued message becomes
   * `failed`), so that nothing finds it open and sends it once the account is open again. Called
   * by the runner before the event is recorded done, with code `account_not_open`; when it
   * throws the job fails and is tried again.
   */
  dropped?(ctx: FailedContext): Promise<void>;
  /**
   * True for a job on a wide topic whose feature few tenants have: an event of a tenant known to
   * lack the feature queues no job of it (`gate.ts`), where it would only end `skipped`. An event
   * dispatched before the feature is switched on is then not computed. Only for a job whose own
   * `account` is `records`: for the others the billing state counts at the time of the run. An
   * explicit job (`job.<name>`) is always queued.
   */
  gated?: true;
}

export interface ScheduleDef {
  name: string;
  job: JobDef;
  everySeconds: number;
  /**
   * True: the job does nothing unless somebody wrote to the tenant's data since its last run, so
   * the schedule never wakes a sleeping database (`mayWaitDue` of `sleep.ts` says when it runs).
   * Absent otherwise.
   */
  mayWait?: true;
  /** Which tenants a pass is for; absent: all the job would run for. See `defineSchedule`. */
  among?: ScheduleAmong;
}

/**
 * Of `tenantIds`, tenants of `databaseId` for which the job would run, those that have work now.
 * It names a tenant it is not sure about: that job finds out. An id it was not asked for is ignored.
 * `withinMs`: the pass has no more time than this; whoever is not known by then is named.
 */
export type ScheduleAmong = (
  databaseId: string,
  tenantIds: readonly string[],
  withinMs?: number,
) => Promise<readonly string[]>;

/** The queues a job may name, in the order of `WORK_QUEUES` of `@erp/db/queue`. */
export const JOB_QUEUES: readonly QueueName[] = [
  'interactive',
  'automation',
  'bulk',
  'pdf',
  'webhooks',
  'staff',
];

export const JOB_NAME = /^[a-z0-9][a-z0-9_.-]*$/;
export const STAFF_PREFIX = 'staff.';
const OUTBOX_PREFIX = 'on.';
const MIN_SCHEDULE_SECONDS = 60;
const WITHHELD = 'error message withheld';

const jobs = new Map<string, JobDef>();
const schedules = new Map<string, ScheduleDef>();
// topic (exact, or `<prefix>.*`) -> jobs in registration order
const subscriptions = new Map<string, JobDef[]>();
const outboxEntries = new Map<string, OutboxHandler>();
const namedAccounts = new Map<string, JobAccount>();
const namedDropped = new Map<string, (ctx: FailedContext) => Promise<void>>();
let scrub: ((text: string) => string) | undefined;
let reporter: JobErrorReporter | undefined;
let afterRunHook: ((tenantId: string) => void | Promise<void>) | undefined;

/** Empties every registry (tests); the scrubber stays. */
export function clearRegistry(): void {
  jobs.clear();
  schedules.clear();
  subscriptions.clear();
  outboxEntries.clear();
  // `namedAccounts` stays: it is said about names, not about what is registered now.
}

/**
 * Names the `account` of jobs by their name, for a process that keeps one list of all its jobs
 * (the server's `jobs/accounts.ts`). A job that names its own at `defineJob` keeps it.
 */
export function nameJobAccounts(list: Readonly<Record<string, JobAccount>>): void {
  for (const [name, account] of Object.entries(list)) {
    if (!JOB_ACCOUNTS.includes(account)) {
      throw new Error(`job "${name}": unknown account "${String(account)}"`);
    }
    namedAccounts.set(name, account);
  }
}

/**
 * Names the `dropped` of jobs by their name, as `nameJobAccounts` names their account: for a job
 * whose `defineJob` call the list's owner does not change. A job's own `dropped` wins.
 */
export function nameJobDropped(
  list: Readonly<Record<string, (ctx: FailedContext) => Promise<void>>>,
): void {
  for (const [name, dropped] of Object.entries(list)) {
    if (typeof dropped !== 'function') throw new Error(`job "${name}": dropped must be a function`);
    namedDropped.set(name, dropped);
  }
}

/** The `dropped` of a job: its own, else the one named for it; undefined when it has none. */
export function droppedOf(
  job: Pick<JobDef, 'name' | 'dropped'>,
): ((ctx: FailedContext) => Promise<void>) | undefined {
  return job.dropped ?? namedDropped.get(job.name);
}

/** The `account` a job named, at `defineJob` or in a list; undefined when it named none. */
export function namedAccountOf(job: Pick<JobDef, 'name' | 'account'>): JobAccount | undefined {
  // A handler of the old outbox (`on.<topic>`) is the platform's own notice (security, domains).
  if (job.name.startsWith(OUTBOX_PREFIX)) return 'records';
  return job.account ?? namedAccounts.get(job.name);
}

/** What a job does for an account that is not open: what it named, else `waits`. */
export function accountOf(job: Pick<JobDef, 'name' | 'account'>): JobAccount {
  return namedAccountOf(job) ?? DEFAULT_JOB_ACCOUNT;
}

/**
 * Sets what `scrubMessage` uses (the runner never shows a raw error message), the reporter of
 * final job failures and stray worker errors, and `afterRun`, called with the tenant of every run
 * once it has ended (the product adds what the tenant's cap on database work counted, design
 * part 6, 2.9; its failure changes nothing of the run). A call without one clears it.
 */
export function configureJobs(options: {
  scrub?: (text: string) => string;
  report?: JobErrorReporter;
  afterRun?: (tenantId: string) => void | Promise<void>;
}): void {
  scrub = options.scrub;
  reporter = options.report;
  afterRunHook = options.afterRun;
}

/** The configured `afterRun` (module-internal: the runner). */
export function configuredAfterRun(): ((tenantId: string) => void | Promise<void>) | undefined {
  return afterRunHook;
}

/** The configured reporter (module-internal: the runner and the worker). */
export function configuredReporter(): JobErrorReporter | undefined {
  return reporter;
}

/** The configured scrubber applied to `text`; a fixed text when none is configured. */
export function scrubMessage(text: string): string {
  return scrub ? scrub(text) : WITHHELD;
}

function add(def: JobDef, internal: boolean): JobDef {
  const name = def?.name;
  if (typeof name !== 'string') throw new Error(`job "${String(name)}": the name must be a string`);
  // `internal` jobs are `on.<key>`, named by this file: their key may hold `*`.
  if (!internal) {
    if (name.startsWith(OUTBOX_PREFIX) || name.startsWith('@')) {
      throw new Error(
        `job "${name}": names starting with "on." or "@" are reserved for registerOutboxHandlers and the runner`,
      );
    }
    if (!JOB_NAME.test(name)) throw new Error(`job "${name}": the name must match ${JOB_NAME}`);
  }
  if (!JOB_QUEUES.includes(def.queue)) {
    throw new Error(`job "${name}": unknown queue "${String(def.queue)}"`);
  }
  if (typeof def.feature !== 'string' || def.feature === '') {
    throw new Error(`job "${name}": a feature key is required`);
  }
  if (typeof def.handler !== 'function') throw new Error(`job "${name}": a handler is required`);
  if (def.dropped !== undefined && typeof def.dropped !== 'function') {
    throw new Error(`job "${name}": dropped must be a function`);
  }
  if (def.failed !== undefined && typeof def.failed !== 'function') {
    throw new Error(`job "${name}": failed must be a function`);
  }
  if (def.account !== undefined && !JOB_ACCOUNTS.includes(def.account)) {
    throw new Error(`job "${name}": unknown account "${String(def.account)}"`);
  }
  if (def.gated !== undefined && def.gated !== true) {
    throw new Error(`job "${name}": gated is true or left out`);
  }
  if (def.gated && def.account !== 'records') {
    throw new Error(`job "${name}": only a job with account "records" may be gated`);
  }
  const staffName = name.startsWith(STAFF_PREFIX);
  if (staffName && def.queue !== 'staff') {
    throw new Error(`job "${name}": a name starting with "staff." belongs on queue "staff"`);
  }
  if (!staffName && def.queue === 'staff') {
    throw new Error(`job "${name}": queue "staff" takes only names starting with "staff."`);
  }
  if (staffName && def.account === 'settles') {
    throw new Error(`job "${name}": a staff job does not settle`);
  }
  if (jobs.has(name)) throw new Error(`job "${name}" is already defined`);
  const registered: JobDef = {
    name,
    queue: def.queue,
    feature: def.feature,
    ...(def.account === undefined ? {} : { account: def.account }),
    handler: def.handler,
    ...(def.failed === undefined ? {} : { failed: def.failed }),
    ...(def.dropped === undefined ? {} : { dropped: def.dropped }),
    ...(def.gated ? { gated: def.gated } : {}),
  };
  jobs.set(name, registered);
  return registered;
}

/** Registers a job and returns it. */
export function defineJob(def: {
  name: string;
  queue: QueueName;
  feature: string;
  account?: JobAccount;
  handler(ctx: JobContext): Promise<JobResult>;
  failed?(ctx: FailedContext): Promise<void>;
  dropped?(ctx: FailedContext): Promise<void>;
  gated?: true;
}): JobDef {
  return add(def, false);
}

function checkTopic(topic: unknown, owner: string): string {
  if (typeof topic !== 'string' || topic === '') {
    throw new Error(`job "${owner}": the topic must be a non-empty string`);
  }
  const star = topic.indexOf('*');
  const ok = star === -1 || (topic.endsWith('.*') && star === topic.length - 1 && topic.length > 2);
  if (!ok) {
    throw new Error(`job "${owner}": topic "${topic}" must be exact or "<prefix>.*"`);
  }
  return topic;
}

function subscribe(topic: string, job: JobDef): void {
  const list = subscriptions.get(topic) ?? [];
  if (!list.includes(job)) list.push(job);
  subscriptions.set(topic, list);
}

/** The job takes the events of an exact topic or of `<prefix>.*`; not for staff jobs. */
export function onEvent(topic: string, job: JobDef): void {
  const name = job?.name;
  checkTopic(topic, String(name));
  if (jobs.get(name) !== job) throw new Error(`job "${String(name)}" is not defined`);
  if (name.startsWith(STAFF_PREFIX)) {
    throw new Error(`job "${name}": a staff job takes no event`);
  }
  subscribe(topic, job);
}

/**
 * Runs `job` once per active tenant every `everySeconds` (60 or more). `mayWait: true` (default
 * false) only for a job that does nothing unless somebody wrote to the tenant's data since its last
 * run, or whose repair may come late (up to two hours, finding TS6C-L2-2); never for work from
 * outside or from the calendar.
 *
 * `among`: for a job that has nothing to do for most tenants. Each pass asks it once which of them it
 * is for, before the schedule is claimed: when it throws the schedule stays due for the next pass. It
 * should answer within seconds, as the next pass of the database waits for it. A schedule with
 * `among` never wakes a sleeping database.
 */
export function defineSchedule(def: {
  name: string;
  job: JobDef;
  everySeconds: number;
  mayWait?: boolean;
  among?: ScheduleAmong;
}): void {
  const name = def?.name;
  if (typeof name !== 'string' || !JOB_NAME.test(name)) {
    throw new Error(`schedule "${String(name)}": the name must match ${JOB_NAME}`);
  }
  if (jobs.get(def.job?.name) !== def.job) {
    throw new Error(`schedule "${name}": its job "${String(def.job?.name)}" is not defined`);
  }
  if (!Number.isFinite(def.everySeconds) || def.everySeconds < MIN_SCHEDULE_SECONDS) {
    throw new Error(
      `schedule "${name}": it must run at most every ${MIN_SCHEDULE_SECONDS} seconds`,
    );
  }
  if (def.job.name.startsWith(STAFF_PREFIX)) {
    throw new Error(`schedule "${name}": a staff job cannot be scheduled`);
  }
  if (def.among !== undefined && typeof def.among !== 'function') {
    throw new Error(`schedule "${name}": among must be a function`);
  }
  if (schedules.has(name)) throw new Error(`schedule "${name}" is already defined`);
  schedules.set(name, {
    name,
    job: def.job,
    everySeconds: def.everySeconds,
    ...(def.mayWait === true ? { mayWait: true } : {}),
    ...(def.among === undefined ? {} : { among: def.among }),
  });
}

export const registeredJobs = (): JobDef[] => [...jobs.values()];
export const registeredSchedules = (): ScheduleDef[] => [...schedules.values()];
export const jobByName = (name: string): JobDef | undefined => jobs.get(name);

/**
 * The jobs that take an event of `topic`, each once: for `job.<name>` the job `<name>` first;
 * then the jobs of the exact topic; then those of the longest matching `<prefix>.*`, then the
 * shorter ones.
 */
export function subscribersOf(topic: string): JobDef[] {
  const out: JobDef[] = [];
  const put = (job: JobDef | undefined) => {
    if (job && !out.includes(job)) out.push(job);
  };
  if (topic.startsWith('job.')) put(jobs.get(topic.slice(4)));
  for (const job of subscriptions.get(topic) ?? []) put(job);
  const parts = topic.split('.');
  for (let n = parts.length - 1; n >= 1; n--) {
    for (const job of subscriptions.get(`${parts.slice(0, n).join('.')}.*`) ?? []) put(job);
  }
  return out;
}

/**
 * Every key of `map` becomes the job `on.<key>` (queue `interactive`, feature `core`) that takes
 * the key's topic and calls the entry with `{ id, tenantId, topic, payload, attempts }`. A key
 * registered before is left alone when it holds the same function.
 */
export function registerOutboxHandlers(map: Record<string, OutboxHandler>): void {
  for (const [key, entry] of Object.entries(map)) {
    const name = `${OUTBOX_PREFIX}${key}`;
    checkTopic(key, name);
    if (outboxEntries.has(key)) {
      if (outboxEntries.get(key) !== entry) {
        throw new Error(`job "${name}" is already defined with another handler`);
      }
      continue;
    }
    const job = add(
      {
        name,
        queue: 'interactive',
        feature: 'core',
        async handler(ctx) {
          if (!ctx.event) throw new Error(`job "${name}": it needs an event`);
          await entry({
            id: ctx.event.id,
            tenantId: ctx.tenantId,
            topic: ctx.event.topic,
            payload: ctx.event.payload,
            attempts: ctx.attempt - 1,
          });
        },
      },
      true,
    );
    outboxEntries.set(key, entry);
    subscribe(key, job);
  }
}
