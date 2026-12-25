// The staff alarm of what sends for a tenant, advertising and posting (autobuild/SPEC.md Q41.409 and
// Q58.102, steps TADHS13 and TPO1S02):
//
//   ads_wrong_account  critical, tenant  300 s  a request named an account that is not the tenant's
//
// It reads `platform.ads_alarms`, the daily counts of `ads_alarm_note`: a tenant and a platform
// with a count of today or yesterday (UTC) keep their alert open. The params are the tenant id, the
// platform and that count, never a platform's account id.
//
// The table takes any well-formed key, but a param outside the declared list ends the whole rule: no
// alert of any platform. So a row of a key this rule does not know is left out, with a log line.
import { authDb, type PaceVendorKey } from '@erp/db';
import { type AlertCondition, type AlertRule, defineAlertRule } from './alerts.ts';

/**
 * The keys the rule raises an alert for: every one that may be written. A record, so that a key added
 * to `PaceVendorKey` alone is an error of the types and not an alarm that nobody hears.
 */
const DECLARED: Readonly<Record<PaceVendorKey, true>> = {
  google: true,
  meta: true,
  microsoft: true,
  tiktok: true,
  linkedin: true,
  amazon: true,
  google_business: true,
  tiktok_social: true,
  youtube: true,
  x: true,
};
const PLATFORMS: readonly string[] = Object.keys(DECLARED);
const KNOWN: ReadonlySet<string> = new Set(PLATFORMS);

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
    const unknown = new Set(rows.map((row) => row.platform).filter((key) => !KNOWN.has(key)));
    if (unknown.size > 0) {
      const keys = [...unknown].sort().join(', ');
      console.error(`fleet: alert.unknown_platform rule ads_wrong_account: ${keys}`);
    }
    const known = rows.filter((row) => KNOWN.has(row.platform));
    return known.map(
      (row): AlertCondition => ({
        key: `ads_wrong_account:${row.tenant_id}:${row.platform}`,
        subjectId: row.tenant_id,
        params: { tenantId: row.tenant_id, platform: row.platform, count: Number(row.count) },
      }),
    );
  },
});
