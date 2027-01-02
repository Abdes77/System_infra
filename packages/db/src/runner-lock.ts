// The lock of a migrate run (`erp:migrate:<schema>`): who holds it may change the structure of a
// database. The files' run, the generated phase, the replay and the two changes of a database's state
// (ops-reach.ts) take it. An online run takes one of its own the same way (`erp:online:<schema>`).
import type postgres from 'postgres';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** The connection that held a session advisory lock is gone, and the lock with it. */
export class LockLostError extends Error {
  /** One of the driver's connection codes: no statement is tried again after it. */
  readonly code = 'CONNECTION_LOCK_LOST';
  constructor() {
    super('the connection that held the lock of this run was lost');
    this.name = 'LockLostError';
  }
}

/**
 * Holds a session advisory lock named `name` on `sql` while `fn` runs, taking it with
 * `pg_try_advisory_lock` in a short loop: a session waiting in a lock statement holds a snapshot,
 * which a `create index concurrently` of the lock's holder waits for (a deadlock). Without `wait`
 * it tries until it has the lock, with it it throws `wait.busy()` after `wait.ms`. `onWait` is
 * called once, when the first try found the lock taken. `fn` gets the backend that holds the lock:
 * the driver opens a new connection without an error when one ends between two statements, so work
 * that needs the lock compares it (`assertLockHolder`).
 */
export async function withTryLock<T>(
  sql: postgres.Sql,
  name: string,
  fn: (backend: number) => Promise<T>,
  wait?: { ms: number; busy: () => Error },
  onWait?: () => void,
): Promise<T> {
  const started = Date.now();
  let backend: number;
  let waiting = false;
  for (;;) {
    const [row] = await sql.unsafe(
      'select pg_try_advisory_lock(hashtextextended($1, 0)) as ok, pg_backend_pid() as backend',
      [name],
    );
    if (row?.ok === true) {
      backend = Number(row.backend);
      break;
    }
    if (wait && Date.now() - started >= wait.ms) throw wait.busy();
    if (!waiting) onWait?.();
    waiting = true;
    await sleep(100);
  }
  try {
    return await fn(backend);
  } finally {
    await sql.unsafe('select pg_advisory_unlock(hashtextextended($1, 0))', [name]);
  }
}

/** Throws `LockLostError` unless `backend`, read on the connection now, is the lock's holder. */
export function assertLockHolder(holder: number, backend: unknown): void {
  if (Number(backend) !== holder) throw new LockLostError();
}

/** Throws `LockLostError` when the connection is no longer the one that took the lock. */
export async function requireLock(
  sql: postgres.Sql | postgres.TransactionSql,
  holder: number,
): Promise<void> {
  const [row] = await sql.unsafe('select pg_backend_pid() as backend');
  assertLockHolder(holder, row?.backend);
}
