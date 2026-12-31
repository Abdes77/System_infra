// One lock for everything that writes the catalogue's files or its rows: the import and the
// clean-up. Whoever finds it taken ends; nobody waits. It is a session lock of PostgreSQL on one
// connection, so it ends with that connection, also when the process is killed.
import { setImmediate as nextTurn } from 'node:timers/promises';

const LOCK_NAME = 'erp:finder';
/** Hours may pass between two statements, and a hosted database closes a connection that is idle. */
const BEAT_MS = 60_000;
/** For so long the holder goes on without an answer of the database. */
const SILENCE_MS = 15_000;

/** Another import or clean-up holds the lock; nothing was done. */
export class FinderBusyError extends Error {
  constructor() {
    super('finder: another import or clean-up is running');
    this.name = 'FinderBusyError';
  }
}

/** The connection of the lock is gone, so another run may have begun. It names no address. */
export class FinderLockLostError extends Error {
  constructor(code) {
    super(`finder: the connection that holds the lock is lost${code ? ` (${code})` : ''}`);
    this.name = 'FinderLockLostError';
  }
}

/**
 * Runs `fn` while the lock is held, or throws `FinderBusyError` at once and does not call it.
 *
 * `fn` gets the connection that holds the lock, as its own. It is never opened again: once it is
 * lost every later statement on it fails, so what must only happen under the lock (the state of a
 * release) is a statement on it. It is at `read committed`, and stays so afterwards.
 * @template T
 * @param {import('postgres').Sql} sql from `connect` of `@erp/db`: a direct address, no pooler
 * @param {(held: import('postgres').ReservedSql) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withFinderLock(sql, fn) {
  const held = await sql.reserve();
  try {
    const [answer] = await held.unsafe(
      'select pg_try_advisory_lock(hashtextextended($1, 0)) as taken',
      [LOCK_NAME],
    );
    if (answer?.taken !== true) throw new FinderBusyError();
    // `finder_catalogue_put` and `_clean` lock the table and then read it: at a higher level they
    // would read what was there before the lock. A server may have another default.
    await held.unsafe("set default_transaction_isolation = 'read committed'");
    const beat = setInterval(() => held.unsafe('select 1').catch(() => {}), BEAT_MS);
    beat.unref();
    try {
      return await fn(held);
    } finally {
      clearInterval(beat);
      // On a lost connection the lock is gone already, and what `fn` threw must not be hidden.
      await held
        .unsafe('select pg_advisory_unlock(hashtextextended($1, 0))', [LOCK_NAME])
        .catch(() => {});
    }
  } finally {
    held.release();
  }
}

/**
 * Asks, before each thing done outside the database, whether the lock is still held. It costs next
 * to no waiting: a question goes out with every call when none is on its way, and a call only waits
 * for an answer when the last question that was answered was put longer ago than `SILENCE_MS`: the
 * network is silent, or the process was asleep and an old answer says nothing. A connection that is
 * known here to be closed is told by the same call. Throws `FinderLockLostError`.
 * @param {import('postgres').ReservedSql} held
 * @returns {() => Promise<void>}
 */
export function lockWatch(held) {
  let answered = Date.now();
  let asking = null;
  let lost = null;
  const ask = () => {
    const sent = Date.now();
    asking = held.unsafe('select 1').then(
      () => {
        answered = sent;
        asking = null;
      },
      (error) => {
        lost = new FinderLockLostError(error?.code);
        asking = null;
      },
    );
  };
  return async () => {
    if (lost === null && asking === null) ask();
    // On a closed connection the question fails at once, but only after this turn.
    await nextTurn();
    // The distance, not the difference: the clock may have been set back.
    while (lost === null && Math.abs(Date.now() - answered) > SILENCE_MS) {
      if (asking === null) ask();
      await asking;
    }
    if (lost !== null) throw lost;
  };
}
