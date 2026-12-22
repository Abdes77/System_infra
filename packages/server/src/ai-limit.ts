// The daily AI allowance of a tenant (SPEC R60; QINB.42): one counter per tenant and UTC day,
// `ai-requests:<tenant id>:<UTC day>`, shared by every caller of a model (`ai.ask`, the inbox's
// AI turn), kept in the shared `auth.verification` counters so every instance of the server sees
// it. Moved unchanged from `procedures/ai.ts`, which re-exports it. `countDailyKey` is the same
// counter under any key, for callers with an allowance of their own.
import { authDb } from '@erp/db';
import { countRequest } from './auth/rate-limit.ts';

/** The daily limit when `limits.aiRequests` is not set. */
export const DEFAULT_DAILY_REQUESTS = 200;
const DAY_SECONDS = 24 * 60 * 60;

/** The UTC day of a time as `YYYY-MM-DD`. */
const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

/**
 * A daily counter of any caller: counts one call under `<key>:<UTC day of at>`; false when `limit`
 * calls were already counted under it. Every caller's counters share one table, so a key starts
 * with its caller's own name (`ai-requests:<tenant id>` for a tenant's allowance).
 */
export async function countDailyKey(
  key: string,
  limit: number,
  at: Date = new Date(),
): Promise<boolean> {
  const decision = await countRequest(authDb(), 'auth', `${key}:${dayOf(at)}`, {
    window: DAY_SECONDS,
    max: limit,
  });
  return decision.allowed;
}

/** Counts one request of the tenant today; false when the daily limit is already used up. */
export async function countDaily(
  tenantId: string,
  limit: number,
  at: Date = new Date(),
): Promise<boolean> {
  return countDailyKey(`ai-requests:${tenantId}`, limit, at);
}
