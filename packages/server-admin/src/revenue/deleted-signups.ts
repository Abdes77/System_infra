// The people who signed up, for the baseline of a revenue goal (design part 43), also when their
// company is deleted. `deleteTenant` removes the signups of the company. One that paid is remembered
// by its rows of `platform.revenue_entries`, with the person; of one that paid nothing only the time
// of the signup is kept, in `platform.deleted_signups` (migration 4314): no id of the person or the
// company. Whoever reads the baseline counts such a person with a value of 0.
//
// Each person counts once. Without an id some cases are not exact:
//   - a person who signs up again after the deletion counts twice, until the first of the two times
//     is older than the days the baseline reads;
//   - a person who still counts through an earlier signup is not kept, and so leaves the baseline
//     with that earlier one;
//   - one who still counts through a later signup counts from that later day on;
//   - a unit of a test cannot be looked up here: the goal `signed_up` of a person whose unpaid
//     company was deleted before the unit was measured reads 0 (`revenue_workspaces_of`).
import type { SqlRunner } from '@erp/db';

const DAY = 24 * 3_600_000;
/**
 * The days a baseline reads: `BASELINE_DAYS` of the test engine, which only the files of
 * `src/experiments` may import. `test/experiments/baseline.test.ts` holds the two equal.
 */
export const SIGNUP_DAYS = 180;
const since = (now: Date): string => new Date(now.getTime() - SIGNUP_DAYS * DAY).toISOString();

/** The rows one statement clears at most. */
export const DELETED_SIGNUP_ROWS = 5_000;

/**
 * Who signed up until `$1`, and when: `platform.signups`, and for a deleted company, whose signup is
 * gone, what its entries remember. Those of `platform.deleted_signups` have no id and come beside it.
 */
export const SIGNED_UP = `
  select s.user_id, s.created_at as at from platform.signups s
   where s.user_id is not null and s.created_at <= $1::timestamptz
  union all
  select r.user_id, r.signed_up_at from platform.revenue_entries r
   where r.tenant_id is null and r.user_id is not null and r.signed_up_at <= $1::timestamptz`;

/** A signup that was deleted; `at` as PostgreSQL writes it, so that no microsecond is lost. */
export interface DeletedSignup {
  userId: string;
  at: string;
}

/**
 * Keeps the times of the signups a deletion removed, in its transaction `tx`: call it last, after
 * the company's entries lost its id. A deletion that is repeated finds no signup and keeps nothing.
 *
 * A person counts here with the first signup of the baseline's days (without one, the last), unless
 * another signup or an entry counts them for as long: one of these days, or one that is not earlier.
 */
export async function keepDeletedSignups(
  tx: SqlRunner,
  signups: readonly DeletedSignup[],
  now: Date = new Date(),
): Promise<void> {
  if (signups.length === 0) return;
  // Two companies of one person deleted at once: each would see the signup of the other, and the
  // person would be kept by neither. The lock is held to the end of the transaction.
  await tx.query(`select pg_advisory_xact_lock(hashtextextended('platform.deleted_signups', 0))`);
  await tx.query(
    `with gone as (
       select distinct g.user_id, g.at::timestamptz as at
         from unnest($1::uuid[], $2::text[]) g(user_id, at)),
     times as (
       select user_id, at, at = coalesce(min(at) filter (where at >= $3::timestamptz) over person,
                                         max(at) over person) as counts
         from gone window person as (partition by user_id))
     insert into platform.deleted_signups as d (signed_up_at, people)
     select t.at, count(*) filter (where t.counts and not exists (
              select 1 from platform.signups s
               where s.user_id = t.user_id and s.created_at >= least(t.at, $3::timestamptz)
              union all
              select 1 from platform.revenue_entries r
               where r.user_id = t.user_id and r.signed_up_at >= least(t.at, $3::timestamptz)))
       from times t
      group by t.at
     on conflict (signed_up_at) do update set people = d.people + excluded.people`,
    [signups.map((s) => s.userId), signups.map((s) => s.at), since(now)],
  );
}

/**
 * Clears at most `DELETED_SIGNUP_ROWS` rows that are older than the days the baseline reads at `now`;
 * answers how many. The newest of the older rows stays, one time and no more: it says that people
 * signed up before these days, and without it the signups per day would be divided by too few days.
 */
export async function clearDeletedSignups(db: SqlRunner, now: Date): Promise<number> {
  const [row] = await db.query<{ n: number }>(
    `with cleared as (
       delete from platform.deleted_signups
        where signed_up_at in (
          select signed_up_at from platform.deleted_signups
           where signed_up_at < $1::timestamptz
           order by signed_up_at desc offset 1 limit $2)
       returning 1)
     select count(*)::int as n from cleared`,
    [since(now), DELETED_SIGNUP_ROWS],
  );
  return row?.n ?? 0;
}
