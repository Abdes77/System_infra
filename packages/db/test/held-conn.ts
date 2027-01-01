// One `withConn` connection kept open across many short reads of a test: a fresh connection per
// read starts a server process that authenticates and loads the catalog entries of every table
// it touches again, which costs more than the read itself when a test repeats it after every case
// (a fingerprint of a tenant's rows, a row inserted as the table owner). The runs take turns on
// the one connection; it is closed after `idleMs` without a run, and at once when a run fails
// (the next run opens a new one), so a test file never leaves it open behind it.
import type { DbRole, DbTarget, SqlRunner } from '@erp/db';
import { withConn } from '@erp/db/testing';

export interface HeldConn {
  /**
   * Runs `fn` on the held connection, after the runs started before it ended. `fn` leaves the
   * connection as it found it: a transaction it opens it also ends.
   */
  run<T>(fn: (conn: SqlRunner) => Promise<T>): Promise<T>;
  /** Closes the connection now; a later run opens a new one. */
  close(): void;
}

interface Open {
  conn: Promise<SqlRunner>;
  end: () => void;
}

/**
 * A connection of `role` to `target` that is opened on the first run and kept while in use. `env` is
 * asked when it is opened: another environment than the process's own.
 */
export function heldConn(
  role: DbRole,
  target: DbTarget,
  idleMs = 1000,
  env?: () => NodeJS.ProcessEnv,
): HeldConn {
  let open: Open | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let turn: Promise<unknown> = Promise.resolve();

  const connect = (): Open => {
    let end!: () => void;
    const ended = new Promise<void>((resolve) => {
      end = resolve;
    });
    const conn = new Promise<SqlRunner>((resolve, reject) => {
      withConn(
        role,
        target,
        async (c) => {
          resolve(c);
          await ended;
        },
        env?.(),
      ).catch(reject);
    });
    return { conn, end };
  };
  const close = (which: Open | null = open): void => {
    if (!which) return;
    if (open === which) {
      open = null;
      clearTimeout(timer);
    }
    which.end();
  };

  return {
    run<T>(fn: (conn: SqlRunner) => Promise<T>): Promise<T> {
      const step = async (): Promise<T> => {
        clearTimeout(timer);
        if (!open) open = connect();
        const mine = open;
        try {
          return await fn(await mine.conn);
        } catch (e) {
          close(mine);
          throw e;
        } finally {
          if (open === mine) {
            timer = setTimeout(() => close(mine), idleMs);
            timer.unref();
          }
        }
      };
      const result = turn.then(step, step);
      turn = result.catch(() => {});
      return result;
    },
    close: () => close(),
  };
}
