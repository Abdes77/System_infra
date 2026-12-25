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
  type TestKind,
  unitDays,
} from '@erp/server/experiments';
import { SIGNED_UP } from '../revenue/deleted-signups.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The most people of the sample. */
const SAMPLE = 5_000;

/** The people who signed up in the last 180 days, per day; since the first signup when that is later. */
async function signupsPerDay(now: Date): Promise<number> {
  const [row] = await authDb('admin').query<{ people: number; first: Date | null }>(
    `with known as (
       select count(distinct user_id) filter (where at >= $2::timestamptz) as people,
              min(at) as first
         from (${SIGNED_UP}) signed_up),
     deleted as (
       select coalesce(sum(people) filter (where signed_up_at >= $2::timestamptz), 0) as people,
              min(signed_up_at) as first
         from platform.deleted_signups where signed_up_at <= $1::timestamptz)
     select (known.people + deleted.people)::float8 as people,
            least(known.first, deleted.first) as first
       from known, deleted`,
    [now.toISOString(), baselineSince(now).toISOString()],
  );
  if (!row?.first) return 0;
  const days = (now.getTime() - row.first.getTime()) / DAY;
  return row.people / Math.min(BASELINE_DAYS, Math.max(1, days));
}

/**
 * What each of these people paid in the goal's time, before any cut; one whose rate is missing is
 * left out. The people of a deleted company that paid nothing have no id (`SIGNED_UP`): each is a 0.
 */
async function revenueSample(goal: Goal, now: Date): Promise<number[]> {
  // A person counts once, as in a test: from the first signup of these days on.
  const people = await authDb('admin').query<{ id: string | null; at: Date }>(
    `select id, at from (
       select user_id::text as id, min(at) as at
         from (${SIGNED_UP}) signed_up
        where at >= $2::timestamptz
        group by user_id
       union all
       select null, d.signed_up_at
         from platform.deleted_signups d cross join generate_series(1, d.people)
        where d.signed_up_at between $2::timestamptz and $1::timestamptz) people
      order by at desc, id
      limit $3::int`,
    [
      new Date(now.getTime() - goal.afterHours * HOUR).toISOString(),
      baselineSince(now).toISOString(),
      SAMPLE,
    ],
  );
  const units = people.flatMap(({ id, at }) =>
    id === null
      ? []
      : [{ unit: `user:${id}`, seenAt: at.toISOString(), userId: id, version: 'a' as const }],
  );
  const values = await measureRevenue(platformApi('admin'), goal, units);
  return [
    ...[...values.values()].filter((value) => value !== null),
    ...Array<number>(people.length - units.length).fill(0),
  ];
}

async function endedTotals(kind: TestKind, goal: Goal, now: Date): Promise<EndedTotals> {
  const [ended] = await authDb('admin').query<EndedTotals>(
    `with ended as (
       select sum(t.n) filter (where t.version = 'a') as n,
              sum(t.sum) filter (where t.version = 'a') as sum,
              sum(t.squares) filter (where t.version = 'a') as squares,
              sum(t.hits) filter (where t.version = 'a') as hits,
              sum(t.n) as units,
              ${unitDays(kind, '$2')} as days
         from platform.experiments e
         join platform.experiment_totals t on t.test_id = e.id and t.goal = $2
        where e.kind = $1 and e.goals @> $3::text::jsonb
          and e.ended_at >= $4::timestamptz and e.ended_at <= $5::timestamptz
        group by e.id)
     select coalesce(sum(n), 0)::float8 as n, coalesce(sum(sum), 0)::float8 as sum,
            coalesce(sum(squares), 0)::float8 as squares, coalesce(sum(hits), 0)::float8 as hits,
            coalesce(sum(units), 0)::float8 as units, coalesce(sum(days), 0)::float8 as days
       from ended`,
    [kind.key, goal.key, sameGoal(goal), baselineSince(now).toISOString(), now.toISOString()],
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
    return figuresOfEnded(await endedTotals(kind, goal, now));
  }
  const values = await revenueSample(goal, now);
  const unitsPerDay = await signupsPerDay(now);
  if (fallback && values.every((value) => value === 0)) {
    return figuresWithoutPayers({ ...fallback, unitsPerDay, n: values.length });
  }
  return figuresOfSample('amount', values, unitsPerDay);
}
