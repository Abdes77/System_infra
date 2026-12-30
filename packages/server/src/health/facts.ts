/**
 * The facts of the readiness verdict (`readiness.ts`), gathered from existing code: the client
 * role's safety check and ping of `@erp/db`, the job queue's three figures of
 * `@erp/db/queue-figures` (as `erp_client`: this process needs no login of the queue for them,
 * TS6BS14c), and the production predicate of `domain.ts`. Nothing connects at import.
 * `gatherReadinessFacts` never rejects: what cannot be read is `unavailable` or `null`.
 */
import {
  assertSafeDbRole,
  isRegionalDeployment,
  listDatabases,
  localDatabaseIds,
  pingDb,
  UnsafeDbRoleError,
} from '@erp/db';
import {
  dispatchConfigured,
  holdsDispatchLogin,
  holdsDispatchRing,
  queueMayRunOn,
} from '@erp/db/queue';
import { type ReadinessFigures, readinessFigures } from '@erp/db/queue-figures';
import { missingMailSettings } from '../adapters/email.ts';
import { scanMode } from '../adapters/scan.ts';
import { scrubError } from '../adapters/scrub.ts';
import { refusalApplies } from '../domain.ts';
import { jobQueueState, type ReadinessFacts } from './readiness.ts';

/** The seams of `gatherReadinessFacts`; each defaults to the product's own code. */
export interface ReadinessDeps {
  /** The client role's safety check (default `assertSafeDbRole('client')`). */
  checkRole?: () => Promise<void>;
  /** `select 1` as the client role (default `pingDb('client')`, with its own 5 s limit). */
  ping?: () => Promise<void>;
  /** The databases whose queue counts (default `queueDatabaseIds`); null when that is not known. */
  databaseIds?: () => Promise<readonly string[] | null>;
  /** The figures of one tenant database (default `readinessFigures`, as `erp_client`). */
  figures?: (databaseId: string, timeoutMs: number) => Promise<ReadinessFigures | null>;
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
  /** The limit of the role check, of the list of databases and of each database's figures (default 5,000 ms). */
  deadlineMs?: number;
}

export const READINESS_DEADLINE_MS = 5_000;

/** The settings production needs; their names are logged, never answered. */
export const REQUIRED_SETTINGS = ['AUTH_SECRET', 'TENANT_SECRETS_KEYS', 'CRON_SECRET'] as const;
/** The name of a missing queue configuration among the missing settings. */
export const JOB_QUEUE_MISSING = 'job queue';
/** The setting of the file scanner, missing on a production that stores files without GuardDuty. */
export const FILES_SCAN_SETTING = 'FILES_SCAN';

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

/**
 * The tenant databases whose queue readiness looks at: the registry's shared ones in service that
 * the deployment's region serves. Never a dedicated one, also when a variable names it: this route
 * is asked every few seconds and would never let it sleep (the alerts `worker_down` and
 * `jobs_failing` watch it). While the list cannot be read, `main` alone in the control plane's
 * deployment, and in a regional one null: nobody knows.
 */
async function queueDatabaseIds(env: NodeJS.ProcessEnv): Promise<readonly string[] | null> {
  const listed = await listDatabases({ role: 'client', env }).catch((error: unknown) => {
    console.error('health: databases_unlisted', scrubError(error));
    return null;
  });
  if (listed === null) return isRegionalDeployment(env) ? null : ['main'];
  const byId = new Map(listed.map((entry) => [entry.id, entry]));
  return (await localDatabaseIds({ role: 'client', env })).filter((id) => {
    const entry = byId.get(id);
    return entry ? entry.kind === 'shared' && queueMayRunOn(entry) : id === 'main';
  });
}

interface QueueFacts extends Pick<ReadinessFacts, 'queueLagSeconds' | 'deadJobs'> {
  /** As `jobQueueState` takes it. */
  workerSeen: (number | null | undefined)[] | undefined;
}
const UNKNOWN_QUEUE: QueueFacts = {
  queueLagSeconds: null,
  deadJobs: null,
  workerSeen: undefined,
};

/**
 * The figures of every database, each under the deadline. One that does not answer makes the lag
 * and the dead jobs unknown; one whose migrations are behind (null; logged once by the reader) is
 * left out of them, so that it hides nothing of the others.
 */
async function queueFacts(
  deps: ReadinessDeps,
  env: NodeJS.ProcessEnv,
  deadlineMs: number,
): Promise<QueueFacts> {
  const read =
    deps.figures ?? ((id: string, timeoutMs: number) => readinessFigures(id, { env, timeoutMs }));
  let ids: readonly string[] | null;
  try {
    ids = await withinDeadline(
      Promise.resolve().then(deps.databaseIds ?? (() => queueDatabaseIds(env))),
      deadlineMs,
    );
  } catch (error) {
    console.error('health: queue_unreadable', scrubError(error));
    return UNKNOWN_QUEUE;
  }
  if (ids === null) return UNKNOWN_QUEUE;
  const results = await Promise.allSettled(
    ids.map((id) =>
      withinDeadline(
        Promise.resolve().then(() => read(id, deadlineMs)),
        deadlineMs,
      ),
    ),
  );
  const workerSeen = results.map((r) =>
    r.status === 'fulfilled' ? r.value?.workerSeenSeconds : undefined,
  );
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failed !== undefined) {
    console.error('health: queue_unreadable', scrubError(failed.reason));
    return { ...UNKNOWN_QUEUE, workerSeen };
  }
  const known = results.flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : []));
  if (known.length === 0) return { ...UNKNOWN_QUEUE, workerSeen };
  return {
    queueLagSeconds: Math.max(...known.map((r) => r.lagSeconds)),
    deadJobs: known.reduce((sum, r) => sum + r.deadJobs, 0),
    workerSeen,
  };
}

/**
 * Whether this project holds the login of the queue, or the key ring of its sealed credentials; the
 * variables are looked at, never used. A key ring is no login: `dispatchConfigured` counts it in a
 * regional deployment, for the workers, and no client project may have it (TS6BS14d).
 */
function dispatchLogin(env: NodeJS.ProcessEnv): { drains: boolean; held: boolean; ring: boolean } {
  const held = holdsDispatchLogin(env);
  const ring = holdsDispatchRing(env);
  try {
    return { drains: dispatchConfigured(env) && (held || !isRegionalDeployment(env)), held, ring };
  } catch {
    return { drains: false, held, ring };
  }
}

/** The names of the settings production lacks; [] outside production. */
function missingConfiguration(env: NodeJS.ProcessEnv, queueMissing: boolean): string[] {
  if (!refusalApplies(env)) return [];
  const names: string[] = REQUIRED_SETTINGS.filter((name) => (env[name] ?? '').trim() === '');
  if (queueMissing) names.push(JOB_QUEUE_MISSING);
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
  const deadlineMs = deps.deadlineMs ?? READINESS_DEADLINE_MS;
  const database = await databaseFact(
    deps.checkRole ?? (() => assertSafeDbRole('client')),
    deps.ping ?? (() => pingDb('client')),
    deadlineMs,
  );
  const [queue, withoutAddress] =
    database === 'ok'
      ? await Promise.all([queueFacts(deps, env, deadlineMs), addressFact(deps, deadlineMs)])
      : [UNKNOWN_QUEUE, null];
  // Development and tests have the login and no worker, and nothing is said about it.
  const jobs = refusalApplies(env)
    ? jobQueueState(dispatchLogin(env), queue.workerSeen)
    : { missing: false, notes: [] };
  return {
    database,
    // Unknown on purpose: the client role cannot read `schema_migrations`, and readiness adds
    // no migration or grant that would let it. A null fact gives no code.
    migrationsPending: null,
    queueLagSeconds: queue.queueLagSeconds,
    deadJobs: queue.deadJobs,
    missingConfiguration: missingConfiguration(env, jobs.missing),
    signInWithoutAddress: withoutAddress,
    missingMailSettings: mailFact(deps, env),
    ...(jobs.notes.length > 0 ? { notes: jobs.notes } : {}),
  };
}
