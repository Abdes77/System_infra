// What is normal for a goal of the platform's tests (design part 43). Revenue is measured again for
// the people who signed up in the last 180 days, because old tests keep no value of a unit, so no
// percentile can be read from them; every other goal is read from the totals of ended tests. Only
// numbers leave: no person and no company.
import { authDb, platformApi } from '@erp/db';
import type { Goal } from '@erp/experiments';
import {
  askedGoal,
  BASELINE_DAYS,
  type BaselineFigures,
  type BaselineOptions,
  baselineSince,
  type EndedTotals,
  figuresOfEnded,
  figuresOfSample,
  figuresWithoutPayers,
  isRevenueGoal,
  measureRevenue,
  sameGoal,
} from '@erp/server/experiments';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The most people of the sample. */
const SAMPLE = 5_000;

/**
 * Who signed up until `$1`, and when: `platform.signups`, and for a deleted company, whose signup is
 * gone, what its entries remember.
 */
const SIGNED_UP = `
  select s.user_id, s.created_at as at from platform.signups s
   where s.user_id is not null and s.created_at <= $1::timestamptz
  union all
  select r.user_id, r.signed_up_at from platform.revenue_entries r
   where r.tenant_id is null and r.user_id is not null and r.signed_up_at <= $1::timestamptz`;

/** The people who signed up in the last 180 days, per day; since the first signup when that is later. */
async function signupsPerDay(now: Date): Promise<number> {
  const [row] = await authDb('admin').query<{ people: number; first: Date | null }>(
    `select (count(distinct user_id) filter (where at >= $2::timestamptz))::float8 as people,
            min(at) as first
       from (${SIGNED_UP}) signed_up`,
    [now.toISOString(), baselineSince(now).toISOString()],
  );
  if (!row?.first) return 0;
  const days = (now.getTime() - row.first.getTime()) / DAY;
  return row.people / Math.min(BASELINE_DAYS, Math.max(1, days));
}

/** What each of these people paid in the goal's time, before any cut; one whose rate is missing is left out. */
async function revenueSample(goal: Goal, now: Date): Promise<number[]> {
  // A person counts once, as in a test: from the first signup of these days on.
  const people = await authDb('admin').query<{ id: string; at: Date }>(
    `select user_id::text as id, min(at) as at
       from (${SIGNED_UP}) signed_up
      where at >= $2::timestamptz
      group by user_id
      order by min(at) desc, user_id
      limit $3::int`,
    [
      new Date(now.getTime() - goal.afterHours * HOUR).toISOString(),
      baselineSince(now).toISOString(),
      SAMPLE,
    ],
  );
  const units = people.map(({ id, at }) => ({
    unit: `user:${id}`,
    seenAt: at.toISOString(),
    userId: id,
    version: 'a' as const,
  }));
  const values = await measureRevenue(platformApi('admin'), goal, units);
  return [...values.values()].filter((value) => value !== null);
}

async function endedTotals(kind: string, goal: Goal, now: Date): Promise<EndedTotals> {
  // No new unit comes after `intake_until`, unless a winner is in use and watched.
  const [ended] = await authDb('admin').query<EndedTotals>(
    `with ended as (
       select sum(t.n) filter (where t.version = 'a') as n,
              sum(t.sum) filter (where t.version = 'a') as sum,
              sum(t.squares) filter (where t.version = 'a') as squares,
              sum(t.hits) filter (where t.version = 'a') as hits,
              sum(t.n) as units,
              extract(epoch from
                case when e.watch_from is null then least(e.ended_at, e.intake_until)
                     else e.ended_at end - e.started_at) / 86400 as days
         from platform.experiments e
         join platform.experiment_totals t on t.test_id = e.id and t.goal = $2
        where e.kind = $1 and e.goals @> $3::text::jsonb
          and e.ended_at >= $4::timestamptz and e.ended_at <= $5::timestamptz
        group by e.id)
     select coalesce(sum(n), 0)::float8 as n, coalesce(sum(sum), 0)::float8 as sum,
            coalesce(sum(squares), 0)::float8 as squares, coalesce(sum(hits), 0)::float8 as hits,
            coalesce(sum(units), 0)::float8 as units, coalesce(sum(days), 0)::float8 as days
       from ended`,
    [kind, goal.key, sameGoal(goal), baselineSince(now).toISOString(), now.toISOString()],
  );
  return ended as EndedTotals;
}

/**
 * The figures of `goal`, or of the kind's own winner goal. Without a paying company they are those of
 * `fallback`; without a `fallback` they are what there is, zeros included.
 */
export async function baselineOf(
  kindKey: string,
  subject: string,
  opts: BaselineOptions & { goal?: Goal },
): Promise<BaselineFigures> {
  const { kind, goal } = askedGoal('platform', kindKey, subject, opts.goal);
  const { now, fallback } = opts;
  if (!kind.measure || !isRevenueGoal(goal)) {
    return figuresOfEnded(await endedTotals(kindKey, goal, now));
  }
  const values = await revenueSample(goal, now);
  const unitsPerDay = await signupsPerDay(now);
  if (fallback && values.every((value) => value === 0)) {
    return figuresWithoutPayers({ ...fallback, unitsPerDay, n: values.length });
  }
  return figuresOfSample('amount', values, unitsPerDay);
}
