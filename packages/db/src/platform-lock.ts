// withPlatformLock(name, run): one lock by name for every process, both apps and all tenants, for
// work that must not run twice at once although it leaves the database (requests to another
// service). It is a transaction-level advisory lock of the platform database: the one database all
// of them share. Not a session-level one: the apps reach the database through a pooler in
// transaction mode, which gives the session to somebody else after each transaction.
//
// Nothing is stored and no table is read. The lock lives in an open transaction on a connection of
// its own, never on one of the pool of platform-api.ts: that pool serves every request with four
// connections, and code under the lock calls it too and would wait for itself. A process has at
// most `PLATFORM_LOCK_PLACES` such connections, waiting ones included, and at most one per name.
// A place is held as long as its connection, not as long as `run`.
import postgres from 'postgres';
import type { DbRole } from './contract.ts';
import { assertNotDispatch, currentDbRole } from './db-role.ts';
import { commandEnv, type Env, platformUrlOf } from './env.ts';
import { JSON_TYPES } from './json-types.ts';

/** How many locks one process holds or waits for in the database at once: one connection each. */
export const PLATFORM_LOCK_PLACES = 4;
/** The wait for a lock when the caller names none, and the longest one, in milliseconds. */
export const PLATFORM_LOCK_WAIT_MS = 10_000;
export const PLATFORM_LOCK_WAIT_MAX_MS = 30_000;
/** How long a lock is held at most, in milliseconds. */
export const PLATFORM_LOCK_HOLD_MS = 45_000;
/** How much later than the hold the database itself ends the transaction of a hung process. */
const HUNG_AFTER_MS = 2000;
/** How long giving a lock back may wait for the database before the connection is cut. */
const GIVE_BACK_MS = 1000;

/** The code of a statement PostgreSQL ended because its `lock_timeout` ran out. */
const LOCK_NOT_AVAILABLE = '55P03';

export type PlatformLockResult<T> = { got: true; value: T } | { got: false; why: 'busy' };

export interface HeldPlatformLock {
  /**
   * Asks the database, on the lock's own connection, whether the transaction that holds the lock
   * still stands. True only when it does and at least `leftMs` of the hold are left after the
   * answer; it never throws.
   */
  stands(leftMs?: number): Promise<boolean>;
  /** Aborts when the time of the lock is over, just before the lock is given back. */
  signal: AbortSignal;
}

export interface PlatformLockOptions {
  /** The limit for the place, the connection and the lock together; at most 30 s, 10 s when left out. */
  waitMs?: number;
  /** Shorter than `PLATFORM_LOCK_HOLD_MS` in tests only. */
  holdMs?: number;
  role?: DbRole;
  env?: Env;
}

/**
 * The lock could not be asked for: the platform database was not reached or refused. It has the
 * code of the driver's error (and what `isDbUnavailable` looks at) and none of its text, which can
 * hold the URL, nor its parameters, which hold the name of the lock.
 */
export class PlatformLockError extends Error {
  readonly code: string;
  readonly severity?: string;
  readonly syscall?: string;
  constructor(error: unknown) {
    const e = (error ?? {}) as { code?: unknown; severity?: unknown; syscall?: unknown };
    const code = typeof e.code === 'string' ? e.code : 'unknown';
    super(`the platform database could not be asked for a lock (${code})`);
    this.name = 'PlatformLockError';
    this.code = code;
    if (typeof e.severity === 'string') this.severity = e.severity;
    if (typeof e.syscall === 'string') this.syscall = e.syscall;
  }
}

/** The wait in force for `waitMs`: 10 s when left out, never over 30 s. */
export function platformLockWaitMs(waitMs: number = PLATFORM_LOCK_WAIT_MS): number {
  if (Number.isNaN(waitMs)) throw new TypeError('waitMs is not a number');
  return Math.min(Math.max(waitMs, 0), PLATFORM_LOCK_WAIT_MAX_MS);
}

const now = (): number => performance.now();
const ignore = (): void => {};

const LATE = Symbol('late');

/** What `work` ends with, or `LATE` after `ms`; a later failure of `work` is nobody's concern. */
async function within<T>(work: Promise<T>, ms: number): Promise<T | typeof LATE> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof LATE>((resolve) => {
    timer = setTimeout(() => resolve(LATE), Math.max(ms, 0));
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
    work.catch(ignore);
  }
}

/** The names that have a place in this process, and the callers that wait for one, oldest first. */
const placed = new Set<string>();
const queue: { name: string; enter: () => void }[] = [];

/** Lets in every waiting caller that may enter now: a place is free and its name has none. */
function admit(): void {
  for (let i = 0; i < queue.length && placed.size < PLATFORM_LOCK_PLACES; ) {
    const next = queue[i] as (typeof queue)[number];
    if (placed.has(next.name)) {
      i += 1;
      continue;
    }
    queue.splice(i, 1);
    placed.add(next.name);
    next.enter();
  }
}

/** Waits for a place for `name`; false when there was none within `ms`. */
async function enter(name: string, ms: number): Promise<boolean> {
  let entered = false;
  let waiting!: (typeof queue)[number];
  const place = new Promise<void>((resolve) => {
    waiting = {
      name,
      enter: () => {
        entered = true;
        resolve();
      },
    };
  });
  queue.push(waiting);
  admit();
  await within(place, ms);
  if (!entered) queue.splice(queue.indexOf(waiting), 1);
  return entered;
}

function leave(name: string): void {
  placed.delete(name);
  admit();
}

interface Taken {
  conn: postgres.ReservedSql;
  /** The backend and the start of the transaction that hold the lock: another one has others. */
  backend: number;
  began: string;
}

const HOLDER = 'pg_backend_pid() as backend, extract(epoch from now())::text as began';

/** Opens the transaction on `sql` and takes the lock in it, waiting until `until`. */
async function take(
  sql: ReturnType<typeof postgres>,
  name: string,
  until: number,
  holdMs: number,
  onAnswer: () => void,
): Promise<Taken> {
  // A reserved connection is never replaced by the driver: when it ends, its statements fail.
  const conn = await sql.reserve();
  const lockMs = Math.max(1, Math.ceil(until - now()));
  // The wait has its own limit, so a shorter statement timeout of the role must not end it first.
  await conn.unsafe(
    `begin isolation level read committed;
     set local statement_timeout = 0;
     set local lock_timeout = ${lockMs};
     set local idle_in_transaction_session_timeout = ${Math.ceil(holdMs + HUNG_AFTER_MS)}`,
  );
  // Only now has the database answered: a pooler lets a client in and keeps its first statement
  // waiting when the database behind it is gone or every connection of it is taken. From here on
  // the one thing waited for is the lock.
  onAnswer();
  const [row] = await conn.unsafe(
    `select pg_advisory_xact_lock(hashtextextended($1, 0))::text as locked, ${HOLDER}`,
    [name],
  );
  return { conn, backend: Number(row?.backend), began: String(row?.began) };
}

/**
 * Runs `run` while this process holds the lock `name`, and answers its value; `busy`, without
 * calling `run`, when the lock was not free within the wait. Throws, without calling `run`, when
 * the platform database cannot be reached. What `run` throws comes out unchanged.
 *
 * The lock is given back when `run` ends, and at the latest after `holdMs`: then `signal` aborts,
 * and `run` goes on without the lock until it returns; its place in this process is free from
 * then on, so a `run` that never returns keeps no other caller out. A process that is killed gives
 * it back with its connection; for one that hangs the database ends the transaction about 2 s
 * after the hold.
 * What happens to the connection once `run` has returned changes nothing about the answer.
 *
 * A call inside `run` for the same name is `busy` after its wait: there is no re-entry.
 */
export async function withPlatformLock<T>(
  name: string,
  run: (held: HeldPlatformLock) => Promise<T>,
  opts: PlatformLockOptions = {},
): Promise<PlatformLockResult<T>> {
  const role = opts.role ?? currentDbRole();
  assertNotDispatch(role, 'platform database');
  const url = platformUrlOf(role, commandEnv(undefined, opts.env));
  const waitMs = platformLockWaitMs(opts.waitMs);
  const holdMs = Math.min(opts.holdMs ?? PLATFORM_LOCK_HOLD_MS, PLATFORM_LOCK_HOLD_MS);
  const until = now() + waitMs;
  if (!(await enter(name, waitMs))) return { got: false, why: 'busy' };
  // Once per call: after the hold another caller may have the place of this name already.
  let left = false;
  const leaveOnce = (): void => {
    if (left) return;
    left = true;
    leave(name);
  };
  try {
    return await onConnection(url, name, run, { waitMs, holdMs, until, leaveOnce });
  } finally {
    leaveOnce();
  }
}

async function onConnection<T>(
  url: string,
  name: string,
  run: (held: HeldPlatformLock) => Promise<T>,
  {
    waitMs,
    holdMs,
    until,
    leaveOnce,
  }: { waitMs: number; holdMs: number; until: number; leaveOnce: () => void },
): Promise<PlatformLockResult<T>> {
  const connectMs = until - now();
  let answered = false;
  let sql: ReturnType<typeof postgres> | undefined;
  let taken: Taken | typeof LATE;
  try {
    sql = postgres(url, {
      max: 1,
      max_lifetime: null,
      // Nothing here needs the array types, so the driver need not ask for them.
      fetch_types: false,
      // A little longer than the wait: the limit below is the one that counts.
      connect_timeout: Math.max(connectMs, 0) / 1000 + 1,
      onnotice: () => {},
      types: JSON_TYPES,
    });
    const asked = take(sql, name, until, holdMs, () => {
      answered = true;
    });
    taken = await within(asked, until - now());
  } catch (error) {
    await sql?.end({ timeout: 0 }).catch(ignore);
    if ((error as { code?: unknown } | null)?.code === LOCK_NOT_AVAILABLE) {
      return { got: false, why: 'busy' };
    }
    throw new PlatformLockError(error);
  }
  if (taken === LATE) {
    // Cutting the connection ends the wait in the database, or gives back a lock granted just now.
    await sql.end({ timeout: 0 }).catch(ignore);
    // No answer to the first statement in at least half of the wait is a database that does not
    // answer, with or without a connection. When most of the wait went by in this process, it is
    // only a process that has much to do. After that answer the wait was for the lock: busy.
    if (!answered && connectMs >= waitMs / 2)
      throw new PlatformLockError({ code: 'CONNECT_TIMEOUT' });
    return { got: false, why: 'busy' };
  }
  return whileHeld(sql, taken, run, holdMs, leaveOnce);
}

async function whileHeld<T>(
  sql: ReturnType<typeof postgres>,
  { conn, backend, began }: Taken,
  run: (held: HeldPlatformLock) => Promise<T>,
  holdMs: number,
  leaveOnce: () => void,
): Promise<PlatformLockResult<T>> {
  const end = now() + holdMs;
  const over = new AbortController();
  let given: Promise<void> | undefined;
  /** Gives the lock back once: ends the transaction, then the connection. It never throws. */
  const giveBack = (): Promise<void> => {
    given ??= (async () => {
      await within(Promise.resolve(conn.unsafe('commit')).catch(ignore), GIVE_BACK_MS);
      conn.release();
      await sql.end({ timeout: 0 }).catch(ignore);
      // The connection is gone, and with it the reason for the place: `run` may go on for long.
      leaveOnce();
    })();
    return given;
  };
  const stands = async (leftMs = 0): Promise<boolean> => {
    const enough = (): boolean => given === undefined && end - now() >= leftMs && end > now();
    if (!enough()) return false;
    try {
      // The answer also moves the limit for a hung process, which counts from the last statement.
      const answer = await within(
        Promise.resolve(
          conn.unsafe(
            `select ${HOLDER}, set_config('idle_in_transaction_session_timeout', $1, true)`,
            [String(Math.ceil(end - now() + HUNG_AFTER_MS))],
          ),
        ),
        end - now() - leftMs,
      );
      if (answer === LATE) return false;
      const [row] = answer;
      return Number(row?.backend) === backend && row?.began === began && enough();
    } catch {
      return false;
    }
  };
  const timer = setTimeout(() => {
    over.abort(new DOMException('the time of the lock is over', 'TimeoutError'));
    void giveBack();
  }, holdMs);
  try {
    return { got: true, value: await run({ stands, signal: over.signal }) };
  } finally {
    clearTimeout(timer);
    await giveBack();
  }
}
