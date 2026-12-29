/**
 * The facts of the readiness verdict (`readiness.ts`), gathered from existing code: the client
 * role's safety check and ping of `@erp/db`, the job queue's overview and failures of
 * `@erp/db/queue`, and the production predicate of `domain.ts`. Nothing connects at import.
 * `gatherReadinessFacts` never rejects: what cannot be read is `unavailable` or `null`.
 */
import { assertSafeDbRole, pingDb, UnsafeDbRoleError } from '@erp/db';
import {
  dispatchConfigured,
  localDispatchIds,
  openQueue,
  type Queue,
  type QueueName,
} from '@erp/db/queue';
import { missingMailSettings } from '../adapters/email.ts';
import { scanMode } from '../adapters/scan.ts';
import { scrubError } from '../adapters/scrub.ts';
import { refusalApplies } from '../domain.ts';
import type { ReadinessFacts } from './readiness.ts';

/** What the facts read of one opened queue. */
export type ReadinessQueue = Pick<Queue, 'stats' | 'failures' | 'close'>;

/** The seams of `gatherReadinessFacts`; each defaults to the product's own code. */
export interface ReadinessDeps {
  /** The client role's safety check (default `assertSafeDbRole('client')`). */
  checkRole?: () => Promise<void>;
  /** `select 1` as the client role (default `pingDb('client')`, with its own 5 s limit). */
  ping?: () => Promise<void>;
  /** Opens the queue of one tenant database (default `openQueue`, as `erp_dispatch`). */
  openQueue?: (options: { databaseId: string }) => Promise<ReadinessQueue>;
  /**
   * Whether sign-in requests without a client address are counted now. Given by the client app
   * (../routes/index.ts); without it the fact is null. The portal has no member sign-in, and its
   * bundle holds none of its code (check `deploy-build`).
   */
  signInWithoutAddress?: () => Promise<boolean | null>;
  /**
   * Whether this process signs people in by an emailed code. Given by the client app, whose sign-in
   * always offers it (`SIGNIN_METHODS` only adds others); without it the fact is null.
   */
  signInCodesByMail?: boolean;
  /** The environment the settings and the queue's configuration are read from. */
  env?: NodeJS.ProcessEnv;
  /** The clock of the one-hour window of dead jobs. */
  now?: () => number;
  /** The limit of the role check and of each database's queue read (default 5,000 ms). */
  deadlineMs?: number;
}

export const READINESS_DEADLINE_MS = 5_000;

/** The settings production needs; their names are logged, never answered. */
export const REQUIRED_SETTINGS = ['AUTH_SECRET', 'TENANT_SECRETS_KEYS', 'CRON_SECRET'] as const;
/** The name of a missing queue configuration among the missing settings. */
export const JOB_QUEUE_MISSING = 'job queue';
/** The setting of the file scanner, missing on a production that stores files without GuardDuty. */
export const FILES_SCAN_SETTING = 'FILES_SCAN';

/**
 * The client work queues whose waiting jobs count as lag (not `staff`, not `dead`). Not
 * `webhooks` either: its jobs wait for customers' own receivers, and slow receivers must never
 * make the platform answer "not ready".
 */
const LAG_QUEUES: ReadonlySet<QueueName> = new Set<QueueName>([
  'interactive',
  'automation',
  'bulk',
  'pdf',
]);
/** One page of open failures is enough: the verdict's limit is 50. */
const FAILURE_PAGE = 100;
const HOUR_MS = 3_600_000;
const CLOSE_TIMEOUT_MS = 1_000;

class DeadlineError extends Error {
  constructor(ms: number) {
    super(`no answer within ${ms} ms`);
    this.name = 'DeadlineError';
  }
}

/** `work`, or a rejection once `ms` passed; the timer never keeps the process alive. */
function withinDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DeadlineError(ms)), ms);
    timer.unref?.();
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

async function databaseFact(
  checkRole: () => Promise<void>,
  ping: () => Promise<void>,
  deadlineMs: number,
): Promise<ReadinessFacts['database']> {
  try {
    await withinDeadline(Promise.resolve().then(checkRole), deadlineMs);
  } catch (error) {
    return error instanceof UnsafeDbRoleError ? 'role-unsafe' : 'unavailable';
  }
  try {
    await Promise.resolve().then(ping);
  } catch {
    return 'unavailable';
  }
  return 'ok';
}

interface DatabaseQueueFacts {
  lagSeconds: number;
  deadJobs: number;
}

/**
 * The lag and dead jobs of one tenant database's queue, under the deadline. The queue is closed
 * however the read ends: at once after the deadline when it is open by then, or as soon as it
 * opens when the opener answers later.
 */
async function readDatabaseQueue(
  databaseId: string,
  open: NonNullable<ReadinessDeps['openQueue']>,
  now: () => number,
  deadlineMs: number,
): Promise<DatabaseQueueFacts> {
  let queue: ReadinessQueue | undefined;
  let expired = false;
  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => {
    if (queue === undefined) return Promise.resolve();
    closing ??= Promise.resolve()
      .then(() => queue?.close({ timeoutMs: CLOSE_TIMEOUT_MS }))
      .catch(() => {});
    return closing;
  };
  const work = (async (): Promise<DatabaseQueueFacts> => {
    queue = await open({ databaseId });
    if (expired) {
      void close();
      throw new DeadlineError(deadlineMs);
    }
    try {
      const [stats, page] = await Promise.all([
        queue.stats(),
        queue.failures.list({ state: 'open', limit: FAILURE_PAGE }),
      ]);
      const lagSeconds = Math.max(
        0,
        stats.due.oldestSeconds,
        ...stats.queues.filter((q) => LAG_QUEUES.has(q.name)).map((q) => q.oldestQueuedSeconds),
      );
      const since = now() - HOUR_MS;
      const deadJobs = page.rows.filter(
        (row) => row.queue !== 'staff' && row.failedAt.getTime() >= since,
      ).length;
      return { lagSeconds, deadJobs };
    } finally {
      await close();
    }
  })();
  // A read that ends after its deadline is no unhandled rejection.
  work.catch(() => {});
  try {
    return await withinDeadline(work, deadlineMs);
  } catch (error) {
    expired = true;
    void close();
    throw error;
  }
}

async function queueFacts(
  deps: ReadinessDeps,
  env: NodeJS.ProcessEnv,
  now: () => number,
  deadlineMs: number,
): Promise<Pick<ReadinessFacts, 'queueLagSeconds' | 'deadJobs'>> {
  const unknown = { queueLagSeconds: null, deadJobs: null };
  let ids: string[];
  try {
    if (!dispatchConfigured(env)) return unknown;
    ids = await withinDeadline(localDispatchIds(env, 'client'), deadlineMs);
  } catch (error) {
    console.error('health: queue_unreadable', scrubError(error));
    return unknown;
  }
  const open = deps.openQueue ?? ((o: { databaseId: string }) => openQueue({ ...o, env }));
  const results = await Promise.allSettled(
    ids.map((id) => readDatabaseQueue(id, open, now, deadlineMs)),
  );
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failed !== undefined) {
    console.error('health: queue_unreadable', scrubError(failed.reason));
    return unknown;
  }
  const read = results.map((r) => (r as PromiseFulfilledResult<DatabaseQueueFacts>).value);
  return {
    queueLagSeconds: Math.max(0, ...read.map((r) => r.lagSeconds)),
    deadJobs: read.reduce((sum, r) => sum + r.deadJobs, 0),
  };
}

/** The names of the settings production lacks; [] outside production. */
function missingConfiguration(env: NodeJS.ProcessEnv): string[] {
  if (!refusalApplies(env)) return [];
  const names: string[] = REQUIRED_SETTINGS.filter((name) => (env[name] ?? '').trim() === '');
  let queueConfigured = false;
  try {
    queueConfigured = dispatchConfigured(env);
  } catch {
    queueConfigured = false;
  }
  if (!queueConfigured) names.push(JOB_QUEUE_MISSING);
  // A production with a bucket takes customers' files: it is not ready until a real scanner is
  // named. Unset, a mistyped value and the stand-in all count as missing (`scanMode`). Without a
  // bucket production stores no file at all, so there is nothing a scanner could be asked.
  if ((env.FILES_S3_BUCKET ?? '').trim() !== '' && scanMode(env) !== 'guardduty') {
    names.push(FILES_SCAN_SETTING);
  }
  if (names.length > 0) console.error('health: configuration_missing', names);
  return names;
}

/** The names of the mail settings production lacks for its sign-in codes; [] outside production. */
function mailFact(deps: ReadinessDeps, env: NodeJS.ProcessEnv): string[] | null {
  if (deps.signInCodesByMail !== true) return null;
  const names = refusalApplies(env) ? missingMailSettings(env) : [];
  if (names.length > 0) console.error('health: mail_missing', names);
  return names;
}

/** Whether sign-in requests share the count of those without an address; null when unreadable. */
async function addressFact(deps: ReadinessDeps, deadlineMs: number): Promise<boolean | null> {
  const read = deps.signInWithoutAddress;
  if (read === undefined) return null;
  try {
    return await withinDeadline(Promise.resolve().then(read), deadlineMs);
  } catch (error) {
    console.error('health: sign_in_count_unreadable', scrubError(error));
    return null;
  }
}

/** The facts of the readiness verdict. Never rejects. */
export async function gatherReadinessFacts(deps: ReadinessDeps = {}): Promise<ReadinessFacts> {
  const env = deps.env ?? process.env;
  const now = deps.now ?? Date.now;
  const deadlineMs = deps.deadlineMs ?? READINESS_DEADLINE_MS;
  const database = await databaseFact(
    deps.checkRole ?? (() => assertSafeDbRole('client')),
    deps.ping ?? (() => pingDb('client')),
    deadlineMs,
  );
  const [queue, withoutAddress] =
    database === 'ok'
      ? await Promise.all([queueFacts(deps, env, now, deadlineMs), addressFact(deps, deadlineMs)])
      : [{ queueLagSeconds: null, deadJobs: null }, null];
  return {
    database,
    // Unknown on purpose: the client role cannot read `schema_migrations`, and readiness adds
    // no migration or grant that would let it. A null fact gives no code.
    migrationsPending: null,
    ...queue,
    missingConfiguration: missingConfiguration(env),
    signInWithoutAddress: withoutAddress,
    missingMailSettings: mailFact(deps, env),
  };
}
