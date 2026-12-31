// Totals handed in (design part 43, 7.3 and 7.4; rules of the figures F1 and F2): who counts for itself, an
// advertising platform's daily figures for example, hands in all the rows of its source together. They are
// set, never added. What may be handed in and how a row is written down is decided here for both homes; the
// platform's SQL is in @erp/server-admin (experiments/totals.ts), the tenant's below.
import { type Actor, commitChange, type SqlRunner, type TenantDb } from '@erp/db';
import type { Goal, VersionKey } from '@erp/experiments';
import { ExperimentError } from './errors.ts';
import { badGoalKeys, OWN_SOURCE, uncutKey } from './reading.ts';
import { isOpen, type TestRow } from './row.ts';
import { findTenantTest, mustBeAllowed } from './tenant-store.ts';

const ACTION = 'experiments.totals';
/** The most rows of one call. */
const MOST_ROWS = 500;
/** The longest source, in characters, as the column holds it. */
const SOURCE_MOST = 60;
/** How far the squares may lie outside their bounds, as a part of them: more is no rounding. */
const ROUNDING = 1e-9;

/**
 * All the totals of one source of a test. A row that is left out is gone, so a caller sends every stage and
 * version each time, also those of the stages before. `seq` says which message is newer, for example the day
 * as 20261223: a lower one than the stored changes nothing, an equal one sets the rows again.
 */
export interface PutTotals {
  testId: string;
  /** Who counted: at most 60 characters, never `units`, which is the engine's own. */
  source: string;
  seq: number;
  /**
   * `goal` is a key of the test, or `<key>:uncut` for one of measure `amount`, which always has both.
   * `hits` are the values that are not zero. A `share` has 0 or 1 per unit, so its `sum` and `squares` are its
   * `hits`; the `sum` of an `amount` is in whole minor units. Of a `rate` only `n` and `hits` are ever read.
   */
  rows: readonly {
    goal: string;
    stage: number;
    version: VersionKey;
    n: number;
    sum: number;
    squares: number;
    hits: number;
  }[];
}
type HandedRow = PutTotals['rows'][number];

const placeOf = (goal: string, { stage, version }: HandedRow): string =>
  JSON.stringify([goal, stage, version]);

/** What is wrong with the figures of one row, whatever the other rows say. */
function figureFaults(row: HandedRow, goal: Goal | undefined): [field: string, code: string][] {
  const faults: [string, string][] = [];
  for (const field of ['n', 'sum', 'squares', 'hits'] as const) {
    const value = row[field];
    if (!Number.isFinite(value)) faults.push([field, 'number']);
    else if (value < 0) faults.push([field, 'range']);
    // Above the largest safe integer a count is no longer exact.
    else if ((field === 'n' || field === 'hits') && !Number.isSafeInteger(value)) {
      faults.push([field, 'whole']);
    }
  }
  // A figure that is none is not compared.
  if (faults.length > 0) return faults;
  if (row.hits > row.n) faults.push(['hits', 'above_n']);
  if (goal?.measure === 'share' && row.sum > row.n) faults.push(['sum', 'above_n']);
  // Money above it has lost cents already.
  if (goal?.measure === 'amount' && row.sum > Number.MAX_SAFE_INTEGER) faults.push(['sum', 'max']);
  return faults.length > 0 ? faults : impossibleFigures(row, goal);
}

/**
 * Figures that no units could have added up to. They would be taken without a word: once the sources are added
 * up, the rules of the verdict cannot see any more that one of them was wrong.
 */
function impossibleFigures(
  { n, sum, squares, hits }: HandedRow,
  goal: Goal | undefined,
): [field: string, code: string][] {
  const faults: [string, string][] = [];
  if (goal?.measure === 'share') {
    if (sum !== hits) faults.push(['sum', 'not_hits']);
    if (squares !== hits) faults.push(['squares', 'not_hits']);
  }
  if (goal?.measure === 'amount') {
    // A part of a cent: most likely the caller counts in whole euros.
    if (!Number.isInteger(sum)) return [['sum', 'whole']];
    // Each value that is not zero is at least 1.
    if (sum < hits || (hits === 0 && sum > 0)) return [['hits', 'impossible']];
    // The least when all units have the same value, the most when one unit has it all.
    const square = sum * sum;
    if (n * squares < square * (1 - ROUNDING) || squares > square * (1 + ROUNDING)) {
      faults.push(['squares', 'impossible']);
    }
  }
  return faults;
}

/**
 * Refuses the whole call or nothing: `wrong_state` for a test that is not open, else `invalid` with every
 * issue found.
 */
export function checkTotals(test: TestRow, input: PutTotals): void {
  if (!isOpen(test.state)) throw new ExperimentError('wrong_state');
  const { source, seq, rows } = input;
  const issues: { path: string; code: string }[] = [];
  const report = (path: string, code: string) => issues.push({ path, code });

  // `a:uncut` as a goal's own key could be the second total of `a`.
  if (badGoalKeys(test.goals).length > 0) report('goals', 'format');
  if (source === OWN_SOURCE) report('source', 'reserved');
  else if (source.trim() === '' || [...source].length > SOURCE_MOST) report('source', 'length');
  if (!Number.isSafeInteger(seq) || seq < 0) report('seq', 'whole');
  if (rows.length > MOST_ROWS) {
    report('rows', 'count');
    throw new ExperimentError('invalid', { issues });
  }

  /** Every name a row may have, and for an amount the name of the other total of the same units. */
  const names = new Map<string, { goal: Goal; twin?: string }>();
  for (const goal of test.goals) {
    const uncut = uncutKey(goal.key);
    if (goal.measure !== 'amount') names.set(goal.key, { goal });
    else names.set(goal.key, { goal, twin: uncut }).set(uncut, { goal, twin: goal.key });
  }
  const byPlace = new Map(rows.map((row) => [placeOf(row.goal, row), row]));
  const seen = new Set<string>();

  rows.forEach((row, i) => {
    const path = `rows[${i}]`;
    const name = names.get(row.goal);
    if (!name) report(`${path}.goal`, 'unknown');
    if (!test.stages.some(({ no }) => no === row.stage)) report(`${path}.stage`, 'unknown');
    if (!test.versions.some(({ key }) => key === row.version)) report(`${path}.version`, 'unknown');
    for (const [field, code] of figureFaults(row, name?.goal)) report(`${path}.${field}`, code);

    const place = placeOf(row.goal, row);
    if (seen.has(place)) report(path, 'duplicate');
    seen.add(place);
    if (name?.twin === undefined) return;
    // Both totals of an amount hold the same units, or no winner could ever be named (F7).
    const twin = byPlace.get(placeOf(name.twin, row));
    if (!twin || twin.n !== row.n || twin.hits !== row.hits) report(path, 'uncut');
    // `uncutCapMinor` is never below `capMinor`, so neither is its total: the two were mixed up.
    else if (row.goal === name.goal.key && row.sum > twin.sum) report(`${path}.sum`, 'above_uncut');
  });
  if (issues.length > 0) throw new ExperimentError('invalid', { issues });
}

/** A figure as text for a `numeric`, with every digit: `String` writes a large one as `1.2e+21`. */
const exact = (value: number): string =>
  Number.isInteger(value) ? BigInt(value).toString() : String(value);

/**
 * The rows a home stores, as JSON text for `jsonb_to_recordset`. A source without rows keeps one row of no
 * units (the first goal, stage 1, version `a`): it adds nothing to a reading, and without it nobody would know
 * the `seq`, so that an older message could still set its rows.
 */
export function storedTotals(test: TestRow, rows: PutTotals['rows']): string {
  const none = { goal: test.goals[0]?.key, stage: 1, version: 'a', n: 0, hits: 0 };
  if (rows.length === 0) return JSON.stringify([{ ...none, sum: '0', squares: '0' }]);
  return JSON.stringify(
    rows.map(({ goal, stage, version, n, sum, squares, hits }) => ({
      goal,
      stage,
      version,
      n,
      sum: exact(sum),
      squares: exact(squares),
      hits,
    })),
  );
}

/** Ends the change of a message that came too late: nothing is written, so there is no change. */
class CameTooLate extends Error {
  constructor() {
    super('newer totals of this source are stored');
  }
}

/**
 * The test, and the source locked until the transaction ends: calls for one source go one after the other. The
 * test's row is held against its end and a new stage: an ended test's figures stand still.
 */
async function lockSource(tx: SqlRunner, tenantId: string, input: PutTotals): Promise<TestRow> {
  const { testId, source, seq } = input;
  const test = await findTenantTest(tx, tenantId, testId, 'for share');
  if (!test) throw new ExperimentError('not_found');
  checkTotals(test, input);
  await tx.query(
    `select pg_advisory_xact_lock(hashtextextended(
       'tenant.experiment_totals:' || $1::text || ':' || $2::text || ':' || $3::text, 0))`,
    [tenantId, test.id, source],
  );
  // A statement of its own: it sees what the call it waited for has committed.
  const [newer] = await tx.query(
    `select 1 from tenant.experiment_totals
      where tenant_id = $1::uuid and test_id = $2::uuid and source = $3 and seq > $4::bigint
      limit 1`,
    [tenantId, test.id, source, seq],
  );
  if (newer) throw new CameTooLate();
  return test;
}

/**
 * Sets the totals of one source of a tenant's test, as one change with one audit row. A lower `seq` than the
 * stored one is no error and no change.
 *
 * Of a test whose units the engine measures these totals are added to its own in every reading: the caller
 * answers for not counting a unit twice.
 */
export async function putTenantTotals(db: TenantDb, actor: Actor, input: PutTotals): Promise<void> {
  const { tenantId } = db;
  const { source, seq, rows } = input;
  let test: TestRow | undefined;
  try {
    await commitChange(db, {
      actor,
      action: ACTION,
      object: { kind: 'experiment', id: String(input.testId).toLowerCase() },
      authorize: async () => mustBeAllowed(actor),
      validate: async (tx) => {
        test = await lockSource(tx, tenantId, input);
      },
      apply: async (tx) => {
        const { id } = test as TestRow;
        await tx.query(
          `delete from tenant.experiment_totals
            where tenant_id = $1::uuid and test_id = $2::uuid and source = $3`,
          [tenantId, id, source],
        );
        await tx.query(
          `insert into tenant.experiment_totals
             (tenant_id, test_id, goal, stage, version, source, n, sum, squares, hits, seq)
           select $1::uuid, $2::uuid, r.goal, r.stage, r.version, $3, r.n, r.sum, r.squares, r.hits,
                  $4::bigint
             from jsonb_to_recordset($5::text::jsonb) as r(
               goal text, stage int, version text, n bigint, sum numeric, squares numeric, hits bigint)`,
          [tenantId, id, source, seq, storedTotals(test as TestRow, rows)],
        );
        return id;
      },
      // Never a figure.
      audit: () => ({ source, seq, rows: rows.length }),
      events: (testId) => [{ topic: ACTION, payload: { testId, source, seq } }],
    });
  } catch (error) {
    if (!(error instanceof CameTooLate)) throw error;
  }
}
