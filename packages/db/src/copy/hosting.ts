// The hosting state of a moving tenant (docs/design/part-30.md 2.4, 2.21; migration tenant 3001).
// `hosting.set_state` takes no lock, while `hosting.enter` relies on whoever changes the state to
// take the tenant's lock exclusively first: every write transaction holds its shared form to its
// end. So this is the only place of a move that names `hosting.set_state` (hosting-state.test.ts).
import { setTimeout as delay } from 'node:timers/promises';
import type { SqlRunner } from '../contract.ts';
import { readTenant, writeTenant } from './session.ts';

export type HostingState = 'active' | 'read_only' | 'incoming' | 'moved' | 'restored';

export interface HostingRow {
  state: HostingState;
  /** The database the tenant `moved` to; null in every other state. */
  movedTo: string | null;
}

export interface SetHostingOptions {
  /** Stops the wait: `setHosting` rejects with the signal's reason and has changed nothing. */
  signal?: AbortSignal;
  /** Longest wait for the lock at a time, which holds back the tenant's new writes. Default 1 s. */
  lockMs?: number;
  /** The pause between two waits, in which the tenant writes. Default 1 s. */
  pauseMs?: number;
  /** Longest wait in all. Default 60 s. */
  totalMs?: number;
}

/** A write of the tenant did not end in time; its hosting state is as it was. */
export class WindowLockError extends Error {
  readonly code = 'window_lock';
  constructor(tenantId: string) {
    super(`the writes of tenant ${tenantId} did not end in time; its hosting state is unchanged`);
    this.name = 'WindowLockError';
  }
}

const LOCK_NOT_AVAILABLE = '55P03';

/** Runs `fn` in a transaction that holds the tenant's lock alone; `WindowLockError` past the limit. */
async function underLock<T>(
  lane: SqlRunner,
  tenantId: string,
  { signal, lockMs = 1_000, pauseMs = 1_000, totalMs = 60_000 }: SetHostingOptions,
  fn: (tx: SqlRunner) => Promise<T>,
): Promise<T> {
  const started = performance.now();
  for (;;) {
    signal?.throwIfAborted();
    try {
      return await writeTenant(lane, tenantId, async (tx) => {
        await tx.query(`select set_config('lock_timeout', $1, true)`, [`${lockMs}ms`]);
        await tx.query(
          `select pg_advisory_xact_lock(hashtextextended('erp:hosting:' || $1::uuid::text, 0))`,
          [tenantId],
        );
        signal?.throwIfAborted();
        return fn(tx);
      });
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code !== LOCK_NOT_AVAILABLE) throw error;
    }
    if (performance.now() - started + pauseMs >= totalMs) throw new WindowLockError(tenantId);
    // An abort ends the pause; the next turn throws its reason.
    await delay(pauseMs, undefined, { signal }).catch(() => {});
  }
}

/**
 * Sets the tenant's hosting row in the database of `lane`, or deletes it (`state` null). When it
 * returns, every write of the tenant that began before has ended, and every later one meets the new
 * state. Throws `WindowLockError` when a write does not end. After a lost connection the state may
 * have been set: the caller reads it on a new lane, or sets it again.
 */
export const setHosting = (
  lane: SqlRunner,
  tenantId: string,
  state: HostingState | null,
  movedTo: string | null = null,
  options: SetHostingOptions = {},
): Promise<void> =>
  underLock(lane, tenantId, options, async (tx) => {
    await tx.query('select hosting.set_state($1::uuid, $2::text, $3::text)', [
      tenantId,
      state,
      movedTo,
    ]);
  });

const readRow = async (tx: SqlRunner, tenantId: string): Promise<HostingRow | null> => {
  const [row] = await tx.query<{ state: HostingState; movedTo: string | null }>(
    'select state, moved_to as "movedTo" from hosting.tenants where tenant_id = $1::uuid',
    [tenantId],
  );
  return row ?? null;
};

/**
 * `readHosting` under the lock `setHosting` takes, so it waits for one that is about to commit: a
 * runner that lost its place in the last moment of a `setHosting` changes nothing after this.
 */
export const readSettledHosting = (
  lane: SqlRunner,
  tenantId: string,
  options: SetHostingOptions = {},
): Promise<HostingRow | null> => underLock(lane, tenantId, options, (tx) => readRow(tx, tenantId));

/** The tenant's hosting row in the database of `lane`, or null when it has none. */
export const readHosting = (lane: SqlRunner, tenantId: string): Promise<HostingRow | null> =>
  readTenant(lane, tenantId, (tx) => readRow(tx, tenantId));
