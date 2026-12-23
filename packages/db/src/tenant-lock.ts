// The records lock of a tenant (docs/design/part-02.md 2.15, docs/design/part-33.md 2.8, "Fence"):
// its key, its exclusive form and the changes that run behind it. Every write of an app role holds
// the lock shared from its prologue until it ends (tenant-db.ts). So when the exclusive form is
// granted, every write that began earlier has ended, and every later write waits and then sees
// what the change committed. The lock is waited for only a short time at once: writers queue
// behind a waiting exclusive lock, so a refused attempt ends, lets them go on, and is made again
// after a pause. This file opens no transaction: the caller hands in how a change is committed.
import { setTimeout as delay } from 'node:timers/promises';
import type { Change, TenantWriteTx } from './contract.ts';

/** How long one attempt waits for the exclusive lock unless the caller says otherwise. */
const LOCK_TIMEOUT_MS = 500;
/** The largest value PostgreSQL takes for `lock_timeout` (2^31 - 1 ms). */
const MAX_LOCK_TIMEOUT_MS = 2_147_483_647;
/**
 * The pause before a change is run again, random between these. Two fenced changes of an app role
 * hold the shared form each and wait for each other; equal pauses could let them meet for ever.
 */
const PAUSE_MIN_MS = 100;
const PAUSE_MAX_MS = 300;
const MAX_ATTEMPTS = 600;
/**
 * SQLSTATEs after which a change is run again: a lock wait past `lock_timeout`, and a deadlock
 * PostgreSQL broke by ending this transaction. A change is whole or not at all, so running it
 * again is safe.
 */
const RETRIED: ReadonlySet<unknown> = new Set(['55P03', '40P01']);

const isRetried = (error: unknown): boolean =>
  RETRIED.has((error as { code?: unknown } | null | undefined)?.code);

/**
 * The SQL of the key of a tenant's records lock; `$n` is the tenant id. The cast makes its text
 * the canonical lower-case form `tenant_id::text` gives in SQL.
 */
export const recordsLockKey = (n: number): string =>
  `hashtextextended('erp.records:' || ($${n}::uuid)::text, 0)`;

// The former value is read in a CTE of its own, so it is read before the new one is set.
const SET_LOCK_TIMEOUT = `with former as materialized (select current_setting('lock_timeout') as value)
  select f.value, set_config('lock_timeout', $1, true) from former f`;
const EXCLUSIVE_LOCK = `select pg_advisory_xact_lock(${recordsLockKey(1)})`;
const RESTORE_LOCK_TIMEOUT = `select set_config('lock_timeout', $1, true)`;

/**
 * Takes the exclusive lock and puts `lock_timeout` back; resolves to when the lock was granted.
 * `waited` gets the time of the wait, also of a refused one. A refused wait ends the transaction,
 * and the timeout set here with it.
 */
async function takeExclusive(
  tx: TenantWriteTx,
  timeoutMs: number,
  waited: (ms: number) => void,
): Promise<number> {
  const [former] = await tx.query<{ value: string }>(SET_LOCK_TIMEOUT, [`${timeoutMs}ms`]);
  if (!former) throw new Error('lockTenantRecords: the lock timeout could not be read');
  const started = performance.now();
  let ended = started;
  try {
    await tx.query(EXCLUSIVE_LOCK, [tx.tenantId]);
  } finally {
    ended = performance.now();
    waited(ended - started);
  }
  await tx.query(RESTORE_LOCK_TIMEOUT, [former.value]);
  return ended;
}

/**
 * Takes the exclusive records lock of the transaction's tenant, held until the transaction ends.
 * Waits at most `timeoutMs` (500 unless given), then fails with SQLSTATE 55P03; later statements
 * have the `lock_timeout` the transaction had before. `tx.storage` was read before the lock: a
 * caller that decides on the state reads it again behind the lock.
 */
export async function lockTenantRecords(
  tx: TenantWriteTx,
  mode: 'exclusive',
  opts: { timeoutMs?: number } = {},
): Promise<{ waitedMs: number }> {
  const timeoutMs = opts.timeoutMs ?? LOCK_TIMEOUT_MS;
  if (mode !== 'exclusive') {
    throw new TypeError('lockTenantRecords: the only mode is "exclusive"');
  }
  // 0 would switch the timeout off, and the tenant's writers would queue without end.
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > MAX_LOCK_TIMEOUT_MS) {
    throw new TypeError(
      `lockTenantRecords: the timeout must be a whole number of ms from 1 to ${MAX_LOCK_TIMEOUT_MS}`,
    );
  }
  let waitedMs = 0;
  await takeExclusive(tx, timeoutMs, (ms) => {
    waitedMs = ms;
  });
  return { waitedMs };
}

/** How a change is committed: `commitChange` bound to a tenant's handle. */
export type Commit<T> = (change: Change<T>) => Promise<T>;

export interface CommitRetryingOptions {
  /** Attempts in all; 600 unless given. The last failure reaches the caller as it is. */
  maxAttempts?: number;
  /** Aborted: no further attempt starts and the call rejects with the signal's reason. */
  signal?: AbortSignal;
  /** The pause before the next attempt; random between 100 and 300 ms unless given. */
  pauseMs?: () => number;
}

const randomPauseMs = (): number => PAUSE_MIN_MS + Math.random() * (PAUSE_MAX_MS - PAUSE_MIN_MS);

/** Resolves after `ms`; rejects with the signal's reason as soon as it aborts. */
async function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  try {
    await delay(ms, undefined, { signal });
  } catch (error) {
    signal?.throwIfAborted();
    throw error;
  }
}

/**
 * Commits a change, and runs it again after a pause while it ends with a lock timeout or a
 * deadlock. Takes no lock itself: writers of the tenant go on beside the change.
 */
export async function commitRetrying<T>(
  commit: Commit<T>,
  change: Change<T>,
  opts: CommitRetryingOptions = {},
): Promise<T> {
  const { maxAttempts = MAX_ATTEMPTS, signal, pauseMs = randomPauseMs } = opts;
  for (let attempt = 1; ; attempt += 1) {
    signal?.throwIfAborted();
    try {
      return await commit(change);
    } catch (error) {
      if (!isRetried(error) || attempt >= maxAttempts) throw error;
    }
    await pause(pauseMs(), signal);
  }
}

/** The change did not get through behind the exclusive lock in `maxWaitMs`; nothing is written. */
export class FenceNotGrantedError extends Error {
  readonly maxWaitMs: number;
  readonly attempts: number;
  constructor(maxWaitMs: number, attempts: number, cause: unknown) {
    super(
      `the exclusive records lock was not granted within ${maxWaitMs} ms (${attempts} attempts)`,
      { cause },
    );
    this.name = 'FenceNotGrantedError';
    this.maxWaitMs = maxWaitMs;
    this.attempts = attempts;
  }
}

export interface CommitFencedOptions {
  /** The longest time in all, attempts and pauses together; without it only `maxAttempts` ends. */
  maxWaitMs?: number;
  maxAttempts?: number;
  /**
   * Aborted: the call rejects with the signal's reason and nothing is written. Looked at before
   * each attempt, in the pauses and once the lock is granted; a change already running behind the
   * lock is finished.
   */
  signal?: AbortSignal;
}

export interface Fenced<T> {
  result: T;
  /** When the committed attempt got the lock (`performance.now()`). */
  grantedAt: number;
  /** How long the committed attempt waited for the lock. */
  waitedMs: number;
  /** The longest wait for the lock of any attempt, the refused ones too: how long writers queued. */
  longestWaitMs: number;
  attempts: number;
}

/**
 * Commits a change behind the exclusive records lock of its tenant: the lock is the first thing
 * its `authorize` does, each attempt waits 500 ms at most, and a refused one is made again after a
 * pause (`commitRetrying`), so writers of the tenant go on in between.
 */
export async function commitFenced<T>(
  commit: Commit<T>,
  change: Change<T>,
  opts: CommitFencedOptions = {},
): Promise<Fenced<T>> {
  const { maxWaitMs, maxAttempts, signal } = opts;
  if (maxWaitMs !== undefined && !(maxWaitMs > 0)) {
    throw new TypeError('commitFenced: maxWaitMs must be more than 0');
  }
  const deadline = performance.now() + (maxWaitMs ?? Number.POSITIVE_INFINITY);
  const left = (): number => Math.max(0, deadline - performance.now());
  let attempts = 0;
  let grantedAt = 0;
  let waitedMs = 0;
  let longestWaitMs = 0;
  const fenced: Change<T> = {
    ...change,
    authorize: async (tx) => {
      const timeoutMs = Math.max(1, Math.ceil(Math.min(LOCK_TIMEOUT_MS, left())));
      grantedAt = await takeExclusive(tx, timeoutMs, (ms) => {
        waitedMs = ms;
        longestWaitMs = Math.max(longestWaitMs, ms);
      });
      signal?.throwIfAborted();
      await change.authorize(tx);
    },
  };
  const attempt: Commit<T> = async (c) => {
    attempts += 1;
    try {
      return await commit(c);
    } catch (error) {
      if (maxWaitMs !== undefined && isRetried(error) && left() === 0) {
        throw new FenceNotGrantedError(maxWaitMs, attempts, error);
      }
      throw error;
    }
  };
  const result = await commitRetrying(attempt, fenced, {
    maxAttempts,
    signal,
    pauseMs: () => Math.min(randomPauseMs(), left()),
  });
  return { result, grantedAt, waitedMs, longestWaitMs, attempts };
}
