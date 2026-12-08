// One month of the credits is worked on by one transaction at a time (T11C). Every function that
// computes, applies or changes a month runs inside `withMonthLock`: one transaction of the admin
// role holding `pg_advisory_xact_lock(MONTH_LOCK, hashtext(month))` until it ends, Stripe calls
// included, so two calls at once (two ticks, a tick and a staff button) write once and in turn.
// The schedule has a lock of its own (`SCHEDULE_LOCK`): `writeSchedule` takes it exclusively after
// the month locks, and a computation takes it shared after its month lock, so bands never change
// in the middle of a page and the order (months, then schedule) cannot deadlock.
import { authDb, type SqlRunner } from '@erp/db';

/** The first key of the month locks (the number of the migration of the credit tables). */
export const MONTH_LOCK = 1105;
/** The key pair of the schedule lock (a class of its own, so no month can collide with it). */
export const SCHEDULE_LOCK = [1106, 0] as const;

/** Takes the lock of `month` (`YYYY-MM`) for the rest of the transaction of `tx`. */
export async function lockMonth(tx: SqlRunner, month: string): Promise<void> {
  await tx.query('select pg_advisory_xact_lock($1::int, hashtext($2::text))', [MONTH_LOCK, month]);
}

/** Takes the schedule lock for the rest of the transaction: shared to read, exclusive to write. */
export async function lockSchedule(tx: SqlRunner, mode: 'shared' | 'exclusive'): Promise<void> {
  const fn = mode === 'shared' ? 'pg_advisory_xact_lock_shared' : 'pg_advisory_xact_lock';
  await tx.query(`select ${fn}($1::int, $2::int)`, [...SCHEDULE_LOCK]);
}

/** Runs `fn` in one admin transaction that holds the lock of `month` from start to end. */
export async function withMonthLock<T>(
  month: string,
  fn: (tx: SqlRunner) => Promise<T>,
): Promise<T> {
  return authDb('admin').transaction(async (tx) => {
    await lockMonth(tx, month);
    return fn(tx);
  });
}

/** Runs `fn` in one admin transaction holding the locks of `months`, oldest first. */
export async function withMonthLocks<T>(
  months: readonly string[],
  fn: (tx: SqlRunner) => Promise<T>,
): Promise<T> {
  const ordered = [...new Set(months)].sort();
  return authDb('admin').transaction(async (tx) => {
    for (const month of ordered) await lockMonth(tx, month);
    return fn(tx);
  });
}
