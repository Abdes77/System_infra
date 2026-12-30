// The daily AI allowance of a tenant (SPEC R60; QINB.42): one counter per tenant and UTC day,
// `ai-requests:<tenant id>:<UTC day>`, shared by every caller of a model (`ai.ask`, the inbox's
// AI turn), kept in the shared `auth.verification` counters so every instance of the server sees
// it. Moved unchanged from `procedures/ai.ts`, which re-exports it. `countDailyKey` is the same
// counter under any key, for callers with an allowance of their own; it and `fillDailyKey` also add
// an amount (seconds of speech, TAS3S03a).
import { authDb } from '@erp/db';
import { recordAuthCall } from './auth/keys.ts';
import { countRequest } from './auth/rate-limit.ts';

/** The daily limit when `limits.aiRequests` is not set. */
export const DEFAULT_DAILY_REQUESTS = 200;
const DAY_SECONDS = 24 * 60 * 60;

/** The UTC day of a time as `YYYY-MM-DD`. */
const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

/** The most one call may add. */
const MAX_AMOUNT = 3600;

/**
 * Adds an amount to the counter of `auth_counter_hit` (one row per key, kept one window): all of it
 * or nothing, or with `$5` as much as still fits under the limit. $1 key, $2 window in seconds,
 * $3 amount, $4 limit.
 *
 * The lock comes first and the read depends on it, so the read sees what the call before it
 * stored: a call that is refused adds nothing, also when many come at once. The empty `left(…, 0)`
 * keep PostgreSQL from reading before the lock and from adding once instead of `take` times. The
 * lock ends with the statement.
 */
const ADD_SQL = `
  with locked as materialized (
    select pg_advisory_xact_lock(hashtextextended('rate-limit:' || $1::text, 0)) as l
  ), before as materialized (
    select coalesce(max(case when (x.v->>'expires_at')::timestamptz > now()
                             then (x.v->>'value')::int else 0 end), 0) as n
      from locked
      left join lateral (
        select f as v
          from platform_api.auth_verification_by_identifier(
                 'rate-limit:' || $1::text || left(locked.l::text, 0), 1, 0) f
      ) x on true
  ), room as materialized (
    select n, case when $5::boolean then least($3::int, greatest($4::bigint - n, 0))
                   when n + $3::int <= $4::bigint then $3::int
                   else 0 end as take
      from before
  )
  select r.take::int as added, coalesce(max(h.count), r.n)::int as used
    from room r
    left join lateral (
      select c.count
        from generate_series(1, r.take) g(i),
             lateral platform_api.auth_counter_hit($1::text || left('', g.i::int), $2::int) c
    ) h on true
   group by r.n, r.take`;

async function addAmount(
  key: string,
  limit: number,
  amount: number,
  fill: boolean,
): Promise<{ added: number; used: number }> {
  recordAuthCall('verification', 'countAmount', 'identifier');
  const [row] = await authDb().query<{ added: number; used: number }>(ADD_SQL, [
    key,
    DAY_SECONDS,
    amount,
    limit,
    fill,
  ]);
  if (!row) throw new Error('daily counter: no answer');
  return { added: row.added, used: row.used };
}

function checkAmount(amount: number): void {
  if (!Number.isInteger(amount) || amount < 1 || amount > MAX_AMOUNT) {
    throw new RangeError(`daily counter: an amount is a whole number from 1 to ${MAX_AMOUNT}`);
  }
}

/**
 * A daily counter of any caller: counts `amount` under `<key>:<UTC day of at>`, one call by
 * default; false when that would pass `limit`. Every caller's counters share one table, so a key
 * starts with its caller's own name (`ai-requests:<tenant id>` for a tenant's allowance).
 *
 * An amount above 1 is added as a whole or not at all. Amount 1 is the plain count of calls: it
 * takes no lock, and a refused call is counted too. Where a sum must stay exact, add a single one
 * with `fillDailyKey`.
 */
export async function countDailyKey(
  key: string,
  limit: number,
  at: Date = new Date(),
  amount = 1,
): Promise<boolean> {
  checkAmount(amount);
  const dayKey = `${key}:${dayOf(at)}`;
  if (amount > 1) return (await addAmount(dayKey, limit, amount, false)).added === amount;
  const decision = await countRequest(authDb(), 'auth', dayKey, {
    window: DAY_SECONDS,
    max: limit,
  });
  return decision.allowed;
}

/**
 * Adds to the same counter as much of `amount` as still fits under `limit`: `added` is what was
 * added, `used` the day's sum after it.
 */
export async function fillDailyKey(
  key: string,
  limit: number,
  amount: number,
  at: Date = new Date(),
): Promise<{ added: number; used: number }> {
  checkAmount(amount);
  return addAmount(`${key}:${dayOf(at)}`, limit, amount, true);
}

/** Counts one request of the tenant today; false when the daily limit is already used up. */
export async function countDaily(
  tenantId: string,
  limit: number,
  at: Date = new Date(),
): Promise<boolean> {
  return countDailyKey(`ai-requests:${tenantId}`, limit, at);
}
