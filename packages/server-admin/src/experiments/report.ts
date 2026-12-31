// The report of a test of the platform, and its verdict kept as an event (design part 43, 7.4; rules of the
// figures F9 to F16). What is worked out and kept is decided in `@erp/server/experiments` (stored-figures.ts), for
// both homes; here is only the SQL. No verdict moves a test: the row stays as it is.
import { type AuthDb, authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import type { VersionKey } from '@erp/experiments';
import {
  countsToKeep,
  ExperimentError,
  figuresPlan,
  isTestId,
  oldUnitsBefore,
  type Reading,
  refusedReading,
  resultReading,
  type SplitCounts,
  type StoredFigures,
  splitCountsOf,
  storedFiguresOf,
  storedReport,
  TEST_COLUMNS,
  type TestReport,
  type ToldFigures,
  type TotalRow,
  toldFigures,
} from '@erp/server/experiments';
import { findPlatformTest, tickTransaction } from './store.ts';

const SCOPE = 'platform';

/** The totals of the test `$1`, summed over sources, in the order of their key. */
const TOTALS = `(select coalesce(jsonb_agg(to_jsonb(s) order by s.goal, s.stage, s.version), '[]')
   from (select t.goal, t.stage, t.version, sum(t.n) as n, sum(t.sum) as sum,
                sum(t.squares) as squares, sum(t.hits) as hits
           from platform.experiment_totals t
          where t.test_id = $1::uuid
          group by t.goal, t.stage, t.version) s)`;

/** Everything a reading needs, in one statement (`FiguresColumns`). */
const FIGURES = `select ${TEST_COLUMNS},
  ${TOTALS} as totals,
  (select count(distinct t.source)::int from platform.experiment_totals t
    where t.test_id = $1::uuid) as sources,
  (select coalesce(jsonb_agg(to_jsonb(s)), '[]')
     from (select u.stage, u.goals_done as done, count(*) as units, count(u.due_at) as waiting,
                  min(u.seen_at) as oldest, max(u.seen_at) as newest
             from platform.experiment_units u
            where u.test_id = $1::uuid and u.counted
            group by u.stage, u.goals_done) s) as units,
  (select coalesce(jsonb_agg(v.detail order by v.at, v.id), '[]') from platform.experiment_events v
    where v.test_id = $1::uuid and v.event = 'split_counts') as counts,
  (select v.detail from platform.experiment_events v
    where v.test_id = $1::uuid and v.event = 'figures_closed'
    order by v.at, v.id limit 1) as closed,
  (select jsonb_build_object('detail', v.detail, 'at', v.at) from platform.experiment_events v
    where v.test_id = $1::uuid and v.event = 'verdict'
    order by v.at desc, v.id desc limit 1) as told
  from platform.experiments e where e.id = $1::uuid`;

/** The test with its figures; one that does not exist is `not_found`. */
async function figures(conn: SqlRunner, testId: string, now: Date): Promise<StoredFigures> {
  const [row] = isTestId(testId) ? await conn.query(FIGURES, [testId]) : [];
  if (!row) throw new ExperimentError('not_found');
  return storedFiguresOf(row, SCOPE, now);
}

/**
 * What the figures of a test say now; an ended test answers as of its end, whenever it is asked. The kinds must be
 * registered in the process that asks: whether results are still to come depends on the test's kind (F8).
 */
export async function reportOf(
  testId: string,
  opts: { now?: Date; db?: AuthDb } = {},
): Promise<TestReport> {
  const { now = new Date(), db = authDb('admin') } = opts;
  return storedReport(await figures(db, testId, now));
}

/**
 * `reportOf` for whoever decides by it (verdict.ts): also with the split counts that no tick has kept yet, or a winner
 * could come into use whose split broke since the last one. All is read over `conn`, which may be an open transaction.
 */
export async function reportToDecide(
  conn: SqlRunner,
  testId: string,
  now: Date,
): Promise<TestReport> {
  const stored = await figures(conn, testId, now);
  return storedReport(stored, await newCounts(conn, stored));
}

/** `reportOf` with the totals of the same reading, as staff read them. */
export async function reportAndFigures(
  testId: string,
  opts: { now?: Date; db?: AuthDb } = {},
): Promise<ToldFigures> {
  const { now = new Date(), db = authDb('admin') } = opts;
  return toldFigures(await figures(db, testId, now));
}

/** What the words about a test are made from (`resultText`), as of one reading. */
export async function platformResultInput(
  testId: string,
  now: Date,
): Promise<ReturnType<typeof resultReading>> {
  return resultReading(await figures(authDb('admin'), testId, now));
}

/** Every total of a test, `<goal>:uncut` and `<goal>:missing` too, summed over sources. */
export async function figuresOf(
  testId: string,
  opts: { db?: AuthDb } = {},
): Promise<readonly TotalRow[]> {
  const { db = authDb('admin') } = opts;
  const [row] = isTestId(testId)
    ? await db.query<{ totals: TotalRow[] }>(
        `select ${TOTALS} as totals from platform.experiments where id = $1::uuid`,
        [testId],
      )
    : [];
  if (!row) throw new ExperimentError('not_found');
  return row.totals;
}

/**
 * The tests whose verdict may be another one now: the open ones, and those that ended in the last 30 days without
 * the event `figures_closed`.
 */
export async function openForVerdict(now: Date, opts: { db?: AuthDb } = {}): Promise<string[]> {
  const { db = authDb('admin') } = opts;
  const rows = await db.query<{ id: string }>(
    `select e.id::text as id from platform.experiments e
      where e.state in ('running', 'waits', 'watching')
         or (e.ended_at >= $1::timestamptz and not exists (
           select 1 from platform.experiment_events v
            where v.test_id = e.id and v.event = 'figures_closed'))
      order by e.id`,
    [oldUnitsBefore(now).toISOString()],
  );
  return rows.map(({ id }) => id);
}

/**
 * The split counts that are not kept yet (F11): each stage that has one is read once, for all its sizes. Each unit
 * is counted once, under the number of sizes it is too late for; a size holds what stands under fewer than its own
 * place in the list. `sizes` rise (`sizesToKeep`).
 */
async function newCounts(tx: SqlRunner, stored: StoredFigures): Promise<SplitCounts[]> {
  const counts: SplitCounts[] = [];
  for (const { stage, sizes } of countsToKeep(stored)) {
    const rows = await tx.query<{ size: number; version: VersionKey; n: number }>(
      `with counted as (
         select u.version, width_bucket(u.place - 1, $4::bigint[]) as bucket, count(*) as n
           from (select version, row_number() over (order by seen_at, unit) as place
                   from platform.experiment_units
                  where test_id = $1::uuid and stage = $2::int and counted
                  order by seen_at, unit limit $3::int) u
          group by u.version, bucket)
       select s.size::int as size, c.version, sum(c.n)::int as n
         from unnest($4::bigint[]) with ordinality as s(size, no)
         join counted c on s.no > c.bucket
        group by s.size, c.version`,
      [stored.input.test.id, stage, Math.max(...sizes), sizes],
    );
    counts.push(...splitCountsOf(stored, stage, sizes, rows));
  }
  return counts;
}

/**
 * Works the verdict of a test out and keeps what is new as events of the origin `watch`: the split counts of the
 * sizes a stage has reached, a verdict that differs from the newest kept one, and of an ended test once
 * `figures_closed`. `kept`: something was. A figure the rules refuse is reported, `reading` is null and nothing is
 * kept.
 *
 * The test's row is locked, so of two calls at once the second sees what the first one kept, and no slice adds to
 * the totals meanwhile. Never call it inside a transaction that holds the row (a move, or totals handed in): it
 * would wait for its own caller.
 */
export async function keepVerdict(
  testId: string,
  now: Date,
  opts: { db?: AuthDb } = {},
): Promise<{ reading: Reading | null; kept: boolean }> {
  const { db = authDb('admin') } = opts;
  try {
    return await tickTransaction(async (tx) => {
      await findPlatformTest(tx, testId, 'for update');
      // A statement of its own: it sees what the call it waited for has committed.
      const stored = await figures(tx, testId, now);
      const { reading, events } = figuresPlan(stored, await newCounts(tx, stored));
      for (const { event, detail, at } of events) {
        await tx.query(
          `insert into platform.experiment_events (id, test_id, event, detail, origin, at)
           values ($1::uuid, $2::uuid, $3, $4::text::jsonb, 'watch', $5::timestamptz)`,
          [newId(), testId, event, JSON.stringify(detail), at],
        );
      }
      return { reading, kept: events.length > 0 };
    }, db);
  } catch (error) {
    return refusedReading(error);
  }
}
