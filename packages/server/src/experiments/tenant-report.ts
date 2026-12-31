// The report of a tenant's own test, and its verdict kept as an event (design part 43, 7.3; rules of the figures
// F9 to F16). What is worked out and kept is decided in stored-figures.ts, for both homes; here are the SQL and the
// change. No verdict moves a test: the row stays as it is.
import type { Actor, commitChange, SqlRunner, TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { VersionKey } from '@erp/experiments';
import { ExperimentError } from './errors.ts';
import type { Reading, TestReport, TotalRow } from './reading.ts';
import { isTestId, TEST_COLUMNS } from './row.ts';
import {
  countsToKeep,
  type FiguresPlan,
  figuresPlan,
  refusedReading,
  resultReading,
  type SplitCounts,
  type StoredFigures,
  splitCountsOf,
  storedFiguresOf,
  storedReport,
  type ToldFigures,
  toldFigures,
} from './stored-figures.ts';
import { findTenantTest, mustBeAllowed } from './tenant-store.ts';
import { oldUnitsBefore } from './work.ts';

const SCOPE = 'tenant';
const ACTION = 'experiments.verdict';

/** The totals of the test `$2` of the tenant `$1`, summed over sources, in the order of their key. */
const TOTALS = `(select coalesce(jsonb_agg(to_jsonb(s) order by s.goal, s.stage, s.version), '[]')
   from (select t.goal, t.stage, t.version, sum(t.n) as n, sum(t.sum) as sum,
                sum(t.squares) as squares, sum(t.hits) as hits
           from tenant.experiment_totals t
          where t.tenant_id = $1::uuid and t.test_id = $2::uuid
          group by t.goal, t.stage, t.version) s)`;

/** Everything a reading needs, in one statement (`FiguresColumns`). */
const FIGURES = `select ${TEST_COLUMNS},
  ${TOTALS} as totals,
  (select count(distinct t.source)::int from tenant.experiment_totals t
    where t.tenant_id = $1::uuid and t.test_id = $2::uuid) as sources,
  (select coalesce(jsonb_agg(to_jsonb(s)), '[]')
     from (select u.stage, u.goals_done as done, count(*) as units, count(u.due_at) as waiting,
                  min(u.seen_at) as oldest, max(u.seen_at) as newest
             from tenant.experiment_units u
            where u.tenant_id = $1::uuid and u.test_id = $2::uuid and u.counted
            group by u.stage, u.goals_done) s) as units,
  (select coalesce(jsonb_agg(v.detail order by v.at, v.id), '[]') from tenant.experiment_events v
    where v.tenant_id = $1::uuid and v.test_id = $2::uuid and v.event = 'split_counts') as counts,
  (select v.detail from tenant.experiment_events v
    where v.tenant_id = $1::uuid and v.test_id = $2::uuid and v.event = 'figures_closed'
    order by v.at, v.id limit 1) as closed,
  (select jsonb_build_object('detail', v.detail, 'at', v.at) from tenant.experiment_events v
    where v.tenant_id = $1::uuid and v.test_id = $2::uuid and v.event = 'verdict'
    order by v.at desc, v.id desc limit 1) as told
  from tenant.experiments e where e.tenant_id = $1::uuid and e.id = $2::uuid`;

/** The test with its figures; one the tenant does not have is `not_found`. */
async function figures(
  tx: SqlRunner,
  tenantId: string,
  testId: string,
  now: Date,
): Promise<StoredFigures> {
  const [row] = isTestId(testId) ? await tx.query(FIGURES, [tenantId, testId]) : [];
  if (!row) throw new ExperimentError('not_found');
  return storedFiguresOf(row, SCOPE, now);
}

/** The report of a tenant's test as of now; of an ended one as of its end. As `reportOf` on the platform. */
export async function tenantReportOf(db: TenantDb, testId: string, now: Date): Promise<TestReport> {
  return storedReport(await db.read((tx) => figures(tx, db.tenantId, testId, now)));
}

/**
 * `tenantReportOf` for whoever decides by it (tenant-verdict.ts): also with the split counts that no tick has kept yet,
 * as `reportToDecide` on the platform. All is read in one `db.read`, which in a change is its own transaction.
 */
export function tenantReportToDecide(db: TenantDb, testId: string, now: Date): Promise<TestReport> {
  return db.read(async (tx) => {
    const stored = await figures(tx, db.tenantId, testId, now);
    return storedReport(stored, await newCounts(tx, db.tenantId, stored));
  });
}

/** `tenantReportOf` with the totals of the same reading, as staff read them. */
export async function tenantReportAndFigures(
  db: TenantDb,
  testId: string,
  now: Date,
): Promise<ToldFigures> {
  return toldFigures(await db.read((tx) => figures(tx, db.tenantId, testId, now)));
}

/** What the words about a tenant's test are made from, as of one reading. As `platformResultInput` on the platform. */
export async function tenantResultInput(
  db: TenantDb,
  testId: string,
  now: Date,
): Promise<ReturnType<typeof resultReading>> {
  return resultReading(await db.read((tx) => figures(tx, db.tenantId, testId, now)));
}

/** Every total of a tenant's test, `<goal>:uncut` and `<goal>:missing` too, summed over sources. */
export async function tenantFiguresOf(db: TenantDb, testId: string): Promise<readonly TotalRow[]> {
  const [row] = isTestId(testId)
    ? await db.read((tx) =>
        tx.query<{ totals: TotalRow[] }>(
          `select ${TOTALS} as totals from tenant.experiments
            where tenant_id = $1::uuid and id = $2::uuid`,
          [db.tenantId, testId],
        ),
      )
    : [];
  if (!row) throw new ExperimentError('not_found');
  return row.totals;
}

/**
 * The tests of the tenant whose verdict may be another one now: the open ones, and those that ended in the last 30
 * days without the event `figures_closed`.
 */
export async function openTenantForVerdict(db: TenantDb, now: Date): Promise<string[]> {
  const rows = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select e.id::text as id from tenant.experiments e
        where e.tenant_id = $1::uuid
          and (e.state in ('running', 'waits', 'watching')
            or (e.ended_at >= $2::timestamptz and not exists (
              select 1 from tenant.experiment_events v
               where v.tenant_id = $1::uuid and v.test_id = e.id and v.event = 'figures_closed')))
        order by e.id`,
      [db.tenantId, oldUnitsBefore(now).toISOString()],
    ),
  );
  return rows.map(({ id }) => id);
}

/** The split counts that are not kept yet (F11): each stage that has one is read once, for all its sizes. */
async function newCounts(
  tx: SqlRunner,
  tenantId: string,
  stored: StoredFigures,
): Promise<SplitCounts[]> {
  const counts: SplitCounts[] = [];
  for (const { stage, sizes } of countsToKeep(stored)) {
    const rows = await tx.query<{ size: number; version: VersionKey; n: number }>(
      `select s.size, u.version, count(*)::int as n
         from (select version, row_number() over (order by seen_at, unit) as place
                 from tenant.experiment_units
                where tenant_id = $1::uuid and test_id = $2::uuid and stage = $3::int and counted
                order by seen_at, unit limit $4::int) u
         join unnest($5::int[]) as s(size) on u.place <= s.size
        group by s.size, u.version`,
      [tenantId, stored.input.test.id, stage, Math.max(...sizes), sizes],
    );
    counts.push(...splitCountsOf(stored, stage, sizes, rows));
  }
  return counts;
}

/** Ends the change of a call that has nothing to keep: another one was faster. */
class NothingToKeep extends Error {
  constructor(readonly reading: Reading) {
    super('the figures hold nothing new');
  }
}

/** The events as one change of the tenant. The test's row is held, so a second call sees what this one kept. */
async function commitEvents(
  db: TenantDb,
  commit: typeof commitChange,
  actor: Actor,
  testId: string,
  now: Date,
): Promise<{ reading: Reading; kept: boolean }> {
  const { tenantId } = db;
  let plan: FiguresPlan | undefined;
  try {
    const reading = await commit(db, {
      actor,
      action: ACTION,
      object: { kind: 'experiment', id: testId },
      authorize: async () => mustBeAllowed(actor),
      validate: async (tx) => {
        await findTenantTest(tx, tenantId, testId, 'for update');
        // A statement of its own: it sees what the call it waited for has committed.
        const stored = await figures(tx, tenantId, testId, now);
        plan = figuresPlan(stored, await newCounts(tx, tenantId, stored));
        if (plan.events.length === 0) throw new NothingToKeep(plan.reading);
      },
      apply: async (tx) => {
        const { reading, events } = plan as FiguresPlan;
        for (const { event, detail, at } of events) {
          await tx.query(
            `insert into tenant.experiment_events (tenant_id, id, test_id, event, detail, origin, at)
             values ($1::uuid, $2::uuid, $3::uuid, $4, $5::text::jsonb, 'watch', $6::timestamptz)`,
            [tenantId, newId(), testId, event, JSON.stringify(detail), at],
          );
        }
        return reading;
      },
      // Codes only: no figure.
      audit: ({ verdict: { state, winner } }) => ({ state, winner }),
      events: ({ verdict: { state, winner } }) => [
        { topic: ACTION, payload: { testId, verdict: state, winner } },
      ],
    });
    return { reading, kept: true };
  } catch (error) {
    if (error instanceof NothingToKeep) return { reading: error.reading, kept: false };
    throw error;
  }
}

/**
 * Works the verdict of a tenant's test out and keeps what is new, as `keepVerdict` does on the platform: split
 * counts, a changed verdict, and of an ended test the event `figures_closed`. `kept`: something was, as one change
 * with one audit row; with nothing to keep there is no change. A figure the rules refuse is reported, `reading` is
 * null and nothing is kept.
 *
 * `commit` is `commitChange`, or in a job `(_db, change) => ctx.commit(change)`.
 */
export async function keepTenantVerdict(
  db: TenantDb,
  commit: typeof commitChange,
  actor: Actor,
  testId: string,
  now: Date,
): Promise<{ reading: Reading | null; kept: boolean }> {
  // Also before the read, which is outside the change.
  mustBeAllowed(actor);
  try {
    const stored = await db.read((tx) => figures(tx, db.tenantId, testId, now));
    const { reading, events } = figuresPlan(stored);
    if (events.length === 0 && countsToKeep(stored).length === 0) return { reading, kept: false };
    return await commitEvents(db, commit, actor, stored.input.test.id, now);
  } catch (error) {
    return refusedReading(error);
  }
}
