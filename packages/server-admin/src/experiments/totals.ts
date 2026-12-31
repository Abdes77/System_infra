// Totals handed in for a test of the platform (design part 43, 7.4; rules of the figures F1 and F2). What may
// be handed in is decided in `@erp/server/experiments` (totals.ts), for both homes; here is only the SQL.
import type { SqlRunner } from '@erp/db';
import {
  checkTotals,
  ExperimentError,
  type PutTotals,
  storedTotals,
} from '@erp/server/experiments';
import { findPlatformTest } from './store.ts';

/**
 * Sets all the rows of one source of a test, in a transaction the caller opened. A lower `seq` than the stored
 * one changes nothing and is no error. A refusal is thrown before the first write, so the caller's transaction
 * can go on after it. The source stays locked until that transaction ends: a caller that hands in several
 * sources in one transaction does so in a fixed order, or two of them could wait for each other.
 *
 * Of a test whose units the engine measures these totals are added to its own in every reading: the caller
 * answers for not counting a unit twice.
 */
export async function putPlatformTotals(tx: SqlRunner, input: PutTotals): Promise<void> {
  const { source, seq, rows } = input;
  // Held against the test's end and a new stage: an ended test's figures stand still.
  const test = await findPlatformTest(tx, input.testId, 'for share');
  if (!test) throw new ExperimentError('not_found');
  checkTotals(test, input);
  await tx.query(
    `select pg_advisory_xact_lock(hashtextextended(
       'platform.experiment_totals:' || $1::text || ':' || $2::text, 0))`,
    [test.id, source],
  );
  // A statement of its own: it sees what the call it waited for has committed.
  const [newer] = await tx.query(
    `select 1 from platform.experiment_totals
      where test_id = $1::uuid and source = $2 and seq > $3::bigint
      limit 1`,
    [test.id, source, seq],
  );
  if (newer) return;
  await tx.query(
    'delete from platform.experiment_totals where test_id = $1::uuid and source = $2',
    [test.id, source],
  );
  await tx.query(
    `insert into platform.experiment_totals
       (test_id, goal, stage, version, source, n, sum, squares, hits, seq)
     select $1::uuid, r.goal, r.stage, r.version, $2, r.n, r.sum, r.squares, r.hits, $3::bigint
       from jsonb_to_recordset($4::text::jsonb) as r(
         goal text, stage int, version text, n bigint, sum numeric, squares numeric, hits bigint)`,
    [test.id, source, seq, storedTotals(test, rows)],
  );
}
