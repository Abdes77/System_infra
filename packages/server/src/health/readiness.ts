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
}

export interface ReadinessLimits {
  queueLagSeconds: number;
  deadJobs: number;
}
export const READINESS_LIMITS: Readonly<ReadinessLimits> = { queueLagSeconds: 600, deadJobs: 50 };

export interface ReadinessVerdict {
  ready: boolean;
  codes: ReadinessCode[];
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
  return { ready: codes.length === 0, codes };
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
