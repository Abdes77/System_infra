// What the questions to the model cost in a month (track TAB4): `platform.experiment_ai_use`, one
// row per month (UTC) and kind, for the proposals of both homes. One US dollar is reserved before a
// question and replaced by the true cost after the answer; a reservation holds the settings row, so
// questions at once are decided one after the other and never pass the month's amount together.
// Only `begin` and `finish` of a home call `reserve` and `settle`.
import { authDb, type SqlRunner } from '@erp/db';
import type { Scope } from '@erp/experiments';
import { costOf, ExperimentError } from '@erp/server/experiments';
import { readAiSettings } from './settings.ts';

/** Reserved for one question: 1 US dollar, in millionths. */
export const RESERVED_MICRO_USD = 1_000_000;

/** What went out for one question and what is known of its cost. */
export interface Spent {
  /** The one model that answered every request; null when there is none, or more than one. */
  model: string | null;
  requests: number;
  /** Of all requests together; null when that of one of them is not known. */
  usage: Parameters<typeof costOf>[1] | null;
}

export type Room = 'ok' | 'amount_used' | 'off';

/** The month of a time, `YYYY-MM` in UTC. */
export const monthOf = (now: Date): string => now.toISOString().slice(0, 7);

/** Whether one more question fits into the month. Under the lock of the settings the sums stand. */
async function room(
  conn: SqlRunner,
  scope: Scope,
  month: string,
  lock?: 'for update',
): Promise<Room> {
  const { on, monthMostMicroUsd: most } = await readAiSettings(conn, lock);
  if (!on) return 'off';
  // A statement of its own: it sees what the reservation that held the lock before has committed.
  const [sums] = await conn.query<{ total: number; tenants: number }>(
    `select coalesce(sum(cost_micro_usd), 0)::float8 as total,
            coalesce(sum(cost_micro_usd) filter (where scope = 'tenant'), 0)::float8 as tenants
       from platform.experiment_ai_use where month = $1`,
    [month],
  );
  const { total = 0, tenants = 0 } = sums ?? {};
  if (total + RESERVED_MICRO_USD > most) return 'amount_used';
  // The tenants' kinds together get half of the month, so that they never stop the platform's own.
  if (scope === 'tenant' && (tenants + RESERVED_MICRO_USD) * 2 > most) return 'amount_used';
  return 'ok';
}

/** Reserves the dollar of one question in the caller's transaction; writes nothing unless `ok`. */
export async function reserve(tx: SqlRunner, kind: string, scope: Scope, now: Date): Promise<Room> {
  const month = monthOf(now);
  const answer = await room(tx, scope, month, 'for update');
  if (answer !== 'ok') return answer;
  await tx.query(
    `insert into platform.experiment_ai_use as used (month, kind, scope, calls, cost_micro_usd)
     values ($1, $2, $3, 1, $4::bigint)
     on conflict (month, kind) do update
       set calls = used.calls + 1, cost_micro_usd = used.cost_micro_usd + excluded.cost_micro_usd`,
    [month, kind, scope, RESERVED_MICRO_USD],
  );
  return 'ok';
}

/** The usage, when every figure of it is a count. */
export function countedUsage({ usage }: Spent): Spent['usage'] {
  if (usage === null) return null;
  const figures = [usage.input, usage.output, usage.cacheRead, usage.cacheWrite];
  return figures.every((n) => Number.isSafeInteger(n) && n >= 0) ? usage : null;
}

/**
 * What a question costs in the books, in millionths of a dollar: the true cost, or the reserved
 * dollar when nobody can know it.
 */
export function costInBooks(spent: Spent): number {
  const usage = countedUsage(spent);
  if (usage === null) return RESERVED_MICRO_USD;
  // Nothing used costs nothing, whoever would have answered.
  if (usage.input + usage.output + usage.cacheRead + usage.cacheWrite === 0) return 0;
  // `input` includes what the cache read and wrote. With less than that, `costOf` would take the
  // difference off the price of the rest, and the books would hold less than was paid.
  if (usage.cacheRead + usage.cacheWrite > usage.input) return RESERVED_MICRO_USD;
  const cost = spent.model === null ? null : costOf(spent.model, usage);
  return cost === null ? RESERVED_MICRO_USD : Math.ceil(cost * 1_000_000);
}

/** What the row of a question says of it once it is over. */
export function booked(spent: Spent) {
  const usage = countedUsage(spent);
  return {
    model: spent.model,
    requests: spent.requests,
    inputTokens: usage?.input ?? 0,
    outputTokens: usage?.output ?? 0,
    costMicroUsd: costInBooks(spent),
  };
}

/**
 * Replaces the dollar reserved in `month`, the month of the reservation, by the true cost; a cost
 * that is not known leaves the dollar. Once per reservation: the caller has made sure that the
 * question is still its own.
 */
export async function settle(
  tx: SqlRunner,
  kind: string,
  month: string,
  spent: Spent,
): Promise<void> {
  const usage = countedUsage(spent);
  const [row] = await tx.query(
    `update platform.experiment_ai_use
        set cost_micro_usd = cost_micro_usd + $3::bigint,
            input_tokens = input_tokens + $4::bigint, output_tokens = output_tokens + $5::bigint
      where month = $1 and kind = $2
      returning month`,
    [month, kind, costInBooks(spent) - RESERVED_MICRO_USD, usage?.input ?? 0, usage?.output ?? 0],
  );
  if (!row) throw new ExperimentError('not_reserved');
}

/** What `reserve` would answer now, without a lock and without a change. */
export const roomFor = (scope: Scope, now: Date): Promise<Room> =>
  room(authDb('admin'), scope, monthOf(now));

/** Whether the month has no room for one more question of the platform. */
export const monthIsUsed = async (now: Date): Promise<boolean> =>
  (await roomFor('platform', now)) === 'amount_used';

export interface MonthUse {
  month: string;
  /** All kinds together, with the dollars reserved for questions under way. */
  costMicroUsd: number;
  /** The part of the tenants' kinds. */
  tenantsMicroUsd: number;
  /** By key. */
  kinds: readonly KindUse[];
}
export interface KindUse {
  kind: string;
  scope: Scope;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costMicroUsd: number;
}

/** What the month of `now` cost until now. */
export async function monthUse(now: Date): Promise<MonthUse> {
  const month = monthOf(now);
  const kinds = await authDb('admin').query<KindUse & Record<string, unknown>>(
    `select kind, scope, calls::float8 as calls, input_tokens::float8 as "inputTokens",
            output_tokens::float8 as "outputTokens", cost_micro_usd::float8 as "costMicroUsd"
       from platform.experiment_ai_use where month = $1 order by kind`,
    [month],
  );
  const sum = (of: readonly KindUse[]) => of.reduce((total, use) => total + use.costMicroUsd, 0);
  return {
    month,
    costMicroUsd: sum(kinds),
    tenantsMicroUsd: sum(kinds.filter((use) => use.scope === 'tenant')),
    kinds,
  };
}
