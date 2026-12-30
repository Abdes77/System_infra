// The staff alarms of prepaid advertising money (track TADY, autobuild/reports/MERGE29.review.md,
// finding 3):
//
//   ads_funds_alarm     critical, tenant    300 s  the money of a tenant needs a person: the code
//   ads_funds_stranger  critical, platform  300 s  an advertising invoice that leads to no tenant
//
// Both read `platform.ads_alarms` under the platform `stripe` (migration 4173), the daily counts that
// `tellStaff` of `packages/server/src/advertising/funds/tell-staff.ts` writes. A count of today or
// yesterday (UTC) keeps the alert open: one alert and one mail for a tenant and a cause, however
// often it happens. The params are the tenant id, the code and the count; no amount and no name.
import { type AdsFundsAlarmCode, authDb } from '@erp/db';
import { type AlertCondition, type AlertRule, defineAlertRule } from './alerts.ts';

/** Every code of the money, in the order of the check of 4173. */
const CODES: Record<AdsFundsAlarmCode, true> = {
  invoice_mismatch: true,
  paid_without_money: true,
  refund_failed: true,
  dispute: true,
  fee_missing: true,
  share_open: true,
};
/** The tenant id of what leads to no tenant. */
const NOBODY = '00000000-0000-0000-0000-000000000000';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function countsOf(now: Date, tenantIds: readonly string[] | null) {
  const rows = await authDb('admin').query<{
    tenant_id: string;
    code: string;
    count: string | number;
  }>(
    `select a.tenant_id::text as tenant_id, a.code, sum(a.count) as count
       from platform.ads_alarms a
      where a.platform = 'stripe' and a.day between $1::date - 1 and $1::date
        and ($2::uuid[] is null or a.tenant_id = any($2::uuid[]))
      group by a.tenant_id, a.code
      order by a.tenant_id, a.code`,
    [now.toISOString().slice(0, 10), tenantIds],
  );
  return rows.map((row) => ({ tenantId: row.tenant_id, code: row.code, count: Number(row.count) }));
}

export const ADS_FUNDS_ALARM_RULE: AlertRule = defineAlertRule({
  code: 'ads_funds_alarm',
  severity: 'critical',
  subjectKind: 'tenant',
  everySeconds: 300,
  params: { tenantId: 'uuid', code: Object.keys(CODES), count: 'count' },
  async evaluate(ctx) {
    const only = ctx.tenantIds ? ctx.tenantIds.filter((id) => UUID.test(id)) : null;
    if (only !== null && only.length === 0) return [];
    return (await countsOf(ctx.now, only))
      .filter(({ tenantId }) => tenantId !== NOBODY)
      .map(
        ({ tenantId, code, count }): AlertCondition => ({
          key: `ads_funds_alarm:${tenantId}:${code}`,
          subjectId: tenantId,
          params: { tenantId, code, count },
        }),
      );
  },
});

export const ADS_FUNDS_STRANGER_RULE: AlertRule = defineAlertRule({
  code: 'ads_funds_stranger',
  severity: 'critical',
  subjectKind: 'platform',
  everySeconds: 300,
  params: { count: 'count' },
  async evaluate(ctx) {
    const count = (await countsOf(ctx.now, [NOBODY])).reduce((sum, row) => sum + row.count, 0);
    return count > 0 ? [{ key: 'ads_funds_stranger', subjectId: null, params: { count } }] : [];
  },
});
