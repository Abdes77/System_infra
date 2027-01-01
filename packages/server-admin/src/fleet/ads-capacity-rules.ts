// The staff alarm of our pace at an advertising platform (autobuild/SPEC.md Q41.2213, step
// TADRS12a):
//
//   ads_pace_near  warning, platform  300 s  64 % of our whole rate is used
//
// It reads `platform.ads_pace`, the requests our whole app sent in windows of one second: the bucket
// `app` over the last 50 full minutes, against `ADS_APP_RATE` x 3,000 seconds. Requests without
// `safety` may use the rate less a fifth, rounded down (`pacing.ts`): 64 % is 80 % of that at Meta,
// Microsoft and LinkedIn, and 73 % at Google and TikTok (7 of 8 a second). It is our own pace, not
// the platform's limit for a day. No tenant is in it.
import { authDb } from '@erp/db';
import { ADS_APP_RATE } from '@erp/server';
import { type AlertCondition, type AlertRule, defineAlertRule } from './alerts.ts';

const PLATFORMS = Object.keys(ADS_APP_RATE) as (keyof typeof ADS_APP_RATE)[];
const MINUTE_MS = 60_000;
const WINDOW_MINUTES = 50;
const WINDOW_SECONDS = WINDOW_MINUTES * 60;
/** In percent of the whole rate: 80 % of four fifths, one number for every platform (Q41.2213). */
const NEAR_PERCENT = 64;

/** One statement by the primary key: at most 3,000 rows a platform. */
export const ADS_PACE_USED_SQL = `select b.platform, sum(b.used) as used
    from platform.ads_pace b
   where b.platform = any($1::text[]) and b.bucket = 'app'
     and b.window_start >= $2::timestamptz and b.window_start < $3::timestamptz
   group by b.platform
   order by b.platform`;

export const ADS_PACE_NEAR_RULE: AlertRule = defineAlertRule({
  code: 'ads_pace_near',
  severity: 'warning',
  subjectKind: 'platform',
  everySeconds: 300,
  params: { platform: PLATFORMS, percent: 'count', tenantRequests: 'count' },
  async evaluate(ctx) {
    // The present minute is not full: the window ends where it starts.
    const end = Math.floor(ctx.now.getTime() / MINUTE_MS) * MINUTE_MS;
    const start = end - WINDOW_MINUTES * MINUTE_MS;
    const rows = await authDb('admin').query<{
      platform: keyof typeof ADS_APP_RATE;
      used: string | number;
    }>(ADS_PACE_USED_SQL, [PLATFORMS, new Date(start).toISOString(), new Date(end).toISOString()]);
    return rows.flatMap((row): AlertCondition[] => {
      const used = Number(row.used);
      const whole = ADS_APP_RATE[row.platform] * WINDOW_SECONDS;
      // In whole numbers, so that the threshold itself is exact.
      if (used * 100 < NEAR_PERCENT * whole) return [];
      return [
        {
          key: `ads_pace_near:${row.platform}`,
          subjectId: null,
          params: {
            platform: row.platform,
            percent: Math.floor((used * 100) / whole),
            tenantRequests: used,
          },
        },
      ];
    });
  },
});
