// The staff alarm of the advertising transport (autobuild/SPEC.md Q41.409, step TADHS13):
//
//   ads_wrong_account  critical, tenant  300 s  a request named an account that is not the tenant's
//
// It reads `platform.ads_alarms`, the daily counts of `ads_alarm_note`: a tenant and a platform
// with a count of today or yesterday (UTC) keep their alert open. The params are the tenant id, the
// platform and that count, never a platform's account id.
import { type AdsPlatformKey, authDb } from '@erp/db';
import { type AlertCondition, type AlertRule, defineAlertRule } from './alerts.ts';

/** The platforms the table of the counts knows; `all`: an alarm that names none. */
const PLATFORMS: readonly (AdsPlatformKey | 'all')[] = [
  'google',
  'meta',
  'microsoft',
  'tiktok',
  'linkedin',
  'amazon',
  'all',
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ADS_WRONG_ACCOUNT_RULE: AlertRule = defineAlertRule({
  code: 'ads_wrong_account',
  severity: 'critical',
  subjectKind: 'tenant',
  everySeconds: 300,
  params: { tenantId: 'uuid', platform: PLATFORMS, count: 'count' },
  async evaluate(ctx) {
    const only = ctx.tenantIds ? ctx.tenantIds.filter((id) => UUID.test(id)) : null;
    if (only !== null && only.length === 0) return [];
    const today = ctx.now.toISOString().slice(0, 10);
    const rows = await authDb('admin').query<{
      tenant_id: string;
      platform: string;
      count: string | number;
    }>(
      `select a.tenant_id::text as tenant_id, a.platform, sum(a.count) as count
         from platform.ads_alarms a
        where a.code = 'wrong_account' and a.day between $1::date - 1 and $1::date
          and ($2::uuid[] is null or a.tenant_id = any($2::uuid[]))
        group by a.tenant_id, a.platform
        order by a.tenant_id, a.platform`,
      [today, only],
    );
    return rows.map(
      (row): AlertCondition => ({
        key: `ads_wrong_account:${row.tenant_id}:${row.platform}`,
        subjectId: row.tenant_id,
        params: { tenantId: row.tenant_id, platform: row.platform, count: Number(row.count) },
      }),
    );
  },
});
