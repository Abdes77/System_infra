// The daily AI allowance of a tenant (SPEC R60; QINB.42): one counter per tenant and UTC day,
// `ai-requests:<tenant id>:<UTC day>`, shared by every caller of a model (`ai.ask`, the inbox's
// AI turn), kept in the shared `auth.verification` counters so every instance of the server sees
// it. Moved unchanged from `procedures/ai.ts`, which re-exports it.
import { authDb } from '@erp/db';
import { countRequest } from './auth/rate-limit.ts';

/** The daily limit when `limits.aiRequests` is not set. */
export const DEFAULT_DAILY_REQUESTS = 200;
const DAY_SECONDS = 24 * 60 * 60;

/** The UTC day of a time as `YYYY-MM-DD`. */
const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

/** Counts one request of the tenant today; false when the daily limit is already used up. */
export async function countDaily(
  tenantId: string,
  limit: number,
  at: Date = new Date(),
): Promise<boolean> {
  const decision = await countRequest(authDb(), 'auth', `ai-requests:${tenantId}:${dayOf(at)}`, {
    window: DAY_SECONDS,
    max: limit,
  });
  return decision.allowed;
}
