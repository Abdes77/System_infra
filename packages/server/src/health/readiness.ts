/**
 * Readiness rules: the pure verdict from facts, and the cache that lets one evaluation answer
 * a process for a few seconds. No import, no I/O, no clock of its own (the caller passes `now`).
 * Ported from the owner's repository (see THIRD_PARTY.md).
 */

export const READINESS_CODES = [
  'database-unavailable',
  'database-role-unsafe',
  'migrations-pending',
  'queue-lag',
  'jobs-dead',
  'configuration-missing',
  'client-address-missing',
  'mail-missing',
] as const;
export type ReadinessCode = (typeof READINESS_CODES)[number];

/** What readiness says beside its codes; neither makes a deployment not ready (TS6BS14c). */
export type ReadinessNote = 'jobs-by-cron' | 'dispatch-login-left';

export interface ReadinessFacts {
  /** 'ok' when the client role is safe and the database answered. */
  database: 'ok' | 'unavailable' | 'role-unsafe';
  /** Migration files not applied; null when this process cannot read them. */
  migrationsPending: number | null;
  /** Seconds the oldest ready job of a client work queue, or the oldest due pointer, has waited; null when unknown. */
  queueLagSeconds: number | null;
  /** Open job failures of the last hour outside the staff queue (jobs that died after their last attempt); null when unknown. */
  deadJobs: number | null;
  /** Names of required settings that are missing (never values); [] when complete. */
  missingConfiguration: readonly string[];
  /** A sign-in request without a client address is being counted: all such share one count; null when unknown. */
  signInWithoutAddress: boolean | null;
  /**
   * Names of the settings (never values) without which no emailed sign-in code reaches anybody; []
   * when complete; null where this process signs nobody in by such a code.
   */
  missingMailSettings: readonly string[] | null;
  /** What is worth saying and no fault; left out when there is nothing (`jobQueueState`). */
  notes?: readonly ReadinessNote[];
}

export interface ReadinessLimits {
  queueLagSeconds: number;
  deadJobs: number;
}
export const READINESS_LIMITS: Readonly<ReadinessLimits> = { queueLagSeconds: 600, deadJobs: 50 };

export interface ReadinessVerdict {
  ready: boolean;
  codes: ReadinessCode[];
  /** Only when there is something to say. */
  notes?: readonly ReadinessNote[];
}

/** Any failing fact makes the deployment not ready; a null fact gives no code. */
export function readinessVerdict(
  facts: ReadinessFacts,
  limits: ReadinessLimits = READINESS_LIMITS,
): ReadinessVerdict {
  const failing = new Set<ReadinessCode>();
  if (facts.database === 'unavailable') failing.add('database-unavailable');
  if (facts.database === 'role-unsafe') failing.add('database-role-unsafe');
  if (facts.migrationsPending !== null && facts.migrationsPending > 0) {
    failing.add('migrations-pending');
  }
  if (facts.queueLagSeconds !== null && facts.queueLagSeconds > limits.queueLagSeconds) {
    failing.add('queue-lag');
  }
  if (facts.deadJobs !== null && facts.deadJobs > limits.deadJobs) failing.add('jobs-dead');
  if (facts.missingConfiguration.length > 0) failing.add('configuration-missing');
  if (facts.signInWithoutAddress === true) failing.add('client-address-missing');
  if (facts.missingMailSettings !== null && facts.missingMailSettings.length > 0) {
    failing.add('mail-missing');
  }
  const codes = READINESS_CODES.filter((code) => failing.has(code));
  const notes = facts.notes ?? [];
  return { ready: codes.length === 0, codes, ...(notes.length > 0 ? { notes } : {}) };
}

/** A worker not seen for this long runs nobody's jobs: the project needs the queue's login. */
export const WORKER_GONE_SECONDS = 86_400;
/** A worker seen within this window is alive (as the alert `worker_down` has it). */
export const WORKER_ALIVE_SECONDS = 300;

/**
 * Who runs the jobs of a production, from whether the project holds the queue's login and from the
 * workers' heartbeats on the databases it serves.
 *
 * `workerSeen` has an entry per database: the seconds since a worker was seen there, null when none
 * ever was, undefined when that is not known. It is undefined itself when the databases are not
 * known. The queue is a missing setting only when for certain nobody runs jobs: no login, and on no
 * database a worker in the last 24 hours. The cron stands in while a database has no live worker;
 * the login may go once every one of them has. The key ring of the queue's credentials (`ring`) may
 * go at once: no client project ever needs it, whoever runs the jobs.
 */
export function jobQueueState(
  login: { drains: boolean; held: boolean; ring?: boolean },
  workerSeen: readonly (number | null | undefined)[] | undefined,
): { missing: boolean; notes: ReadinessNote[] } {
  const seen = workerSeen ?? [undefined];
  const within = (limit: number) => (s: number | null | undefined) =>
    s !== undefined && s !== null && s <= limit;
  const known = seen.every((s) => s !== undefined);
  const notes: ReadinessNote[] = [];
  const alive = seen.length > 0 && seen.every(within(WORKER_ALIVE_SECONDS));
  if (login.drains && known && !alive) notes.push('jobs-by-cron');
  if ((login.held && alive) || login.ring) notes.push('dispatch-login-left');
  return { missing: !login.drains && known && !seen.some(within(WORKER_GONE_SECONDS)), notes };
}

/** How long one evaluation answers every call of this process. */
export const READINESS_CACHE_MS = 15_000;

/**
 * One evaluation serves every call within `ttlMs`, including calls that arrive while it runs.
 * While one is pending no second starts, even after `ttlMs`. A rejected evaluation is not kept.
 * A clock that goes backwards starts a new evaluation (unless one is pending).
 */
export function createReadinessCache<T>(options: {
  evaluate: () => Promise<T>;
  now: () => number;
  ttlMs?: number;
}): () => Promise<T> {
  const ttlMs = options.ttlMs ?? READINESS_CACHE_MS;
  let cached: { at: number; result: Promise<T>; pending: boolean } | null = null;
  return () => {
    const at = options.now();
    if (cached !== null) {
      if (cached.pending) return cached.result;
      if (at - cached.at < ttlMs && at >= cached.at) return cached.result;
    }
    const entry = { at, result: options.evaluate(), pending: true };
    cached = entry;
    entry.result.then(
      () => {
        entry.pending = false;
      },
      () => {
        entry.pending = false;
        if (cached === entry) cached = null;
      },
    );
    return entry.result;
  };
}
