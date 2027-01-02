// The staff alarm of what strangers send to the tenants' websites (autobuild/SPEC.md Q45.806, TWS8S04n):
//
//   site_entries_stuck  info, tenant  3600 s  entries of a website cannot become leads
//
// It reads `platform.usage_daily`, where the job `sites.entries.tell` writes how many entries of the
// tenant wait with an error code: no record type is chosen, the lead was refused, the search for it
// did not finish, or the job of the entry failed for good. The figure is how many there are and not how many were added, so the newer one of
// today and yesterday (UTC) counts and not their sum. The params are the tenant id and that number.
import { authDb } from '@erp/db';
import { type AlertCondition, type AlertRule, defineAlertRule } from './alerts.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const SITE_ENTRIES_STUCK_RULE: AlertRule = defineAlertRule({
  code: 'site_entries_stuck',
  severity: 'info',
  subjectKind: 'tenant',
  everySeconds: 3_600,
  params: { tenantId: 'uuid', count: 'count' },
  async evaluate(ctx) {
    const only = ctx.tenantIds ? ctx.tenantIds.filter((id) => UUID.test(id)) : null;
    if (only !== null && only.length === 0) return [];
    const today = ctx.now.toISOString().slice(0, 10);
    const rows = await authDb('admin').query<{ tenant_id: string; count: string | number }>(
      `select l.tenant_id::text as tenant_id, l.value as count
         from (select distinct on (u.tenant_id) u.tenant_id, u.value
                 from platform.usage_daily u
                where u.metric = 'site_entries_stuck' and u.day between $1::date - 1 and $1::date
                  and ($2::uuid[] is null or u.tenant_id = any($2::uuid[]))
                order by u.tenant_id, u.day desc) l
        where l.value > 0
        order by l.tenant_id`,
      [today, only],
    );
    return rows.map(
      (row): AlertCondition => ({
        key: `site_entries_stuck:${row.tenant_id}`,
        subjectId: row.tenant_id,
        params: { tenantId: row.tenant_id, count: Number(row.count) },
      }),
    );
  },
});
