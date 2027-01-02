// What the tests of migration 0646 begin with. It goes over every offer, those of other tests too, and
// runs long before 4202 made what a published one gives unchangeable, so the trigger of 4202 is off in
// their transaction, which is rolled back.
import { setTimeout as wait } from 'node:timers/promises';
import type { SqlRunner } from '@erp/db/testing';

/** How long one try waits for the table: everybody who writes an offer after it waits as long. */
const TRY = '200ms';
const TRIES = 40;

/**
 * Begins a transaction in which a published offer can be changed. The lock of the table is its first,
 * so that nobody waits for a row of it, and each try gives it up soon: a writer of another test that
 * holds the table for long is waited for outside the queue.
 */
export async function beginBefore4202(c: SqlRunner): Promise<void> {
  for (let left = TRIES; ; left -= 1) {
    await c.query('begin');
    try {
      await c.query(`set local lock_timeout = '${TRY}'`);
      await c.query('alter table platform.trial_offers disable trigger trial_offers_version_fixed');
      await c.query('set local lock_timeout = 0');
      return;
    } catch (error) {
      await c.query('rollback');
      if ((error as { code?: unknown }).code !== '55P03' || left <= 1) throw error;
    }
    await wait(50);
  }
}
