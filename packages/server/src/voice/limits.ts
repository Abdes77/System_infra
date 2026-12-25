// What speech may cost (track TAS3, Q46.75): the seconds of one person in a day and those of the
// workspace in a month. Heard and spoken seconds count together.
import { voiceDaySecondsOf } from '@erp/config';
import { ValidationError } from '@erp/db';
import { countDailyKey, fillDailyKey } from '../ai-limit.ts';
import { checkQuota, defineQuota } from '../limits/quota.ts';
import type { TenantContext } from '../middleware/context.ts';

/** The seconds of a workspace in a UTC month; without a value in its limits there is no quota. */
const VOICE_SECONDS_MONTH = defineQuota({
  key: 'voice.seconds_month',
  metric: 'voice_seconds',
  period: 'month',
});

/** The most seconds one call can count: what the provider measured is a number from outside. */
const MAX_MEASURED = 24 * 60 * 60;
/** The most `fillDailyKey` adds at once. */
const FILL_STEP = 3600;

const dayKey = (ctx: TenantContext): string => `voice-seconds:${ctx.tenant.id}:${ctx.user.id}`;

/**
 * Counts the seconds of one call before the provider is asked, and the call itself: first the
 * month's quota (`QUOTA_EXCEEDED`), then the person's day (`voice_day`). Whatever happens to the
 * call afterwards, the day keeps them. Answers the time whose day was counted.
 */
export async function countVoice(ctx: TenantContext, seconds: number): Promise<Date> {
  await checkVoiceMonth(ctx, seconds);
  const at = new Date();
  if (!(await takeVoiceDay(ctx, seconds, at))) {
    throw new ValidationError([{ path: 'voice', code: 'voice_day' }]);
  }
  ctx.usage?.add('voice_requests', 1);
  return at;
}

/** Throws `QUOTA_EXCEEDED` when these seconds pass the month's quota (`observe` only counts it). */
function checkVoiceMonth(ctx: TenantContext, seconds: number): Promise<void> {
  return checkQuota(
    { tenantId: ctx.tenant.id, limits: ctx.limits, usage: ctx.usage },
    VOICE_SECONDS_MONTH.key,
    seconds,
  );
}

/** Takes the seconds from the person's day, all or none; false when they no longer fit. */
async function takeVoiceDay(ctx: TenantContext, seconds: number, at: Date) {
  const limit = voiceDaySecondsOf(ctx.limits);
  // A single second through `countDailyKey` would be the plain count of calls, which also counts
  // a refused one.
  if (seconds === 1) return (await fillDailyKey(dayKey(ctx), limit, 1, at)).added === 1;
  return countDailyKey(dayKey(ctx), limit, at, seconds);
}

/** The provider's seconds as they are counted: whole, rounded up. */
export const measuredSeconds = (seconds: number): number =>
  Math.min(Math.ceil(seconds), MAX_MEASURED);

/** Adds seconds that were used already: as many as the person's day still holds. */
export async function fillVoiceDay(ctx: TenantContext, seconds: number, at: Date): Promise<void> {
  const limit = voiceDaySecondsOf(ctx.limits);
  for (let left = seconds; left > 0; left -= FILL_STEP) {
    const step = Math.min(left, FILL_STEP);
    if ((await fillDailyKey(dayKey(ctx), limit, step, at)).added < step) return;
  }
}
