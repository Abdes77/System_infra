// The one question every job asks before it calls a model for a tenant (docs/design/part-06.md
// 2.12, part-13.md 4.6): may this tenant spend now? In this order, and the first "no" ends it:
//   1. The AI tokens of the month: the quota `ai.tokens_month`, by `quotaRefusal` and nothing else.
//      That function decides what enforce and observe mean, that a tenant without a value has no
//      quota, and is where use beyond the allowance, billed, will be let through (design 4.4): no
//      caller of a model reads the limit itself.
//   2. A daily counter of the caller's own (`own`), when it has one (the inbox's website chats).
//   3. The tenant's requests of the UTC day (`countDaily`, `limits.aiRequests`).
// The month is asked first because it only reads: a call the month refuses uses up no request of the
// day. A request of the API is not asked here: `authorizeProcedure` asks the month for a procedure
// with `meta.quota`, once a request (`../middleware/rpc.ts`).
//
// The quota is a measured amount, not a reservation (design 2.12): calls already under way when the
// limit is reached end and are counted; the first call asked after their usage is written is
// refused, in this process at once (`writeAiUsage`), in another within 60 seconds.
import { limitOr } from '@erp/config';
import { countDaily, countDailyKey, DEFAULT_DAILY_REQUESTS } from '../ai-limit.ts';
import { AI_TOKENS_MONTH, noteLocalUsage, quotaRefusal } from '../limits/quota.ts';
import { type UsageCounters, type UsageWriter, writeUsage } from '../usage.ts';

/** Why a model may not be asked: the allowance that is used up, and its size. */
export interface AiRefusal {
  /** `month`: AI tokens of the UTC month; `day`: requests of the UTC day; `own`: the caller's. */
  period: 'month' | 'day' | 'own';
  limit: number;
}

export interface AiCall {
  tenantId: string;
  /** The tenant's limits (plan, then override). */
  limits: Readonly<Record<string, number>>;
  at: Date;
  /** The counters of the call: in `observe` mode `over.ai.tokens_month` is written with them. */
  counters: UsageCounters;
  /** A daily counter of the caller's own beside the tenant's (`countDailyKey`). */
  own?: { key: string; limit: number };
}

/** The daily AI requests of a tenant's limits. */
export const dailyRequestsOf = (limits: Readonly<Record<string, number>>): number =>
  limitOr(limits.aiRequests, DEFAULT_DAILY_REQUESTS);

/** Null: the model may be asked, and the request is counted. Else nothing may be sent or written. */
export async function refuseAiCall(call: AiCall): Promise<AiRefusal | null> {
  const { tenantId, limits, at, counters, own } = call;
  const spent = await quotaRefusal({ tenantId, limits, usage: counters }, AI_TOKENS_MONTH.key);
  if (spent) return { period: 'month', limit: spent.limit };
  if (own && !(await countDailyKey(own.key, own.limit, at))) {
    return { period: 'own', limit: own.limit };
  }
  const limit = dailyRequestsOf(limits);
  return (await countDaily(tenantId, limit, at)) ? null : { period: 'day', limit };
}

/** Writes what a job's call spent, once; what was stored counts for this process's next question. */
export async function writeAiUsage(
  write: UsageWriter,
  tenantId: string,
  counters: UsageCounters,
  at: Date = new Date(),
): Promise<void> {
  const stored = await writeUsage(write, tenantId, counters, at);
  if (stored.length > 0) noteLocalUsage(tenantId, stored);
}
