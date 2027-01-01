// The staff alarm of the main domain (Q45.1209):
//
//   sites_main_domain  critical, tenant  300 s  the company that has the main domain may not have it
//
// The names are given only to the one active company with the entitlement `staff`, and that can end
// later. They are not taken off by themselves: a mistake in one switch would take the owner's website
// off the web. So the alert stands until staff took them off, or put the right back in order. What
// counts as having `staff` is what `platform_api.site_domain_give_main` (migration 4567) asks.
import { authDb } from '@erp/db';
import { type AlertCondition, type AlertRule, defineAlertRule } from '../fleet/alerts.ts';
import { mainDomainNames } from './main-domain.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const SITES_MAIN_DOMAIN_RULE: AlertRule = defineAlertRule({
  code: 'sites_main_domain',
  severity: 'critical',
  subjectKind: 'tenant',
  everySeconds: 300,
  params: {
    tenantId: 'uuid',
    siteId: 'uuid',
    reason: ['not_active', 'staff_lost', 'more_than_one'],
  },
  async evaluate(ctx) {
    const only = ctx.tenantIds ? ctx.tenantIds.filter((id) => UUID.test(id)) : null;
    if (only !== null && only.length === 0) return [];
    const rows = await authDb('admin').query<{
      tenant_id: string;
      site_id: string;
      reason: string | null;
    }>(
      `select h.tenant_id::text as tenant_id, h.site_id::text as site_id,
              case when t.status <> 'active' then 'not_active'
                   when o.features -> 'staff' is distinct from 'true'::jsonb then 'staff_lost'
                   when exists (
                     select from platform.tenants x
                       left join platform.tenant_overrides y on y.tenant_id = x.id
                      where x.id <> t.id and x.status = 'active'
                        and (y.features -> 'staff' = 'true'::jsonb
                             or (y.features -> 'staff' is distinct from 'false'::jsonb
                                 and exists (select from platform.plan_features f
                                              where f.plan_key = x.plan_key
                                                and f.feature_key = 'staff')))
                   ) then 'more_than_one' end as reason
         from (select distinct d.tenant_id, d.site_id from platform.site_domains d
                where d.hostname = any($1::text[])) h
         join platform.tenants t on t.id = h.tenant_id
         left join platform.tenant_overrides o on o.tenant_id = t.id
        where $2::uuid[] is null or t.id = any($2::uuid[])
        order by 1, 2`,
      [mainDomainNames(), only],
    );
    return rows.flatMap(({ tenant_id: tenantId, site_id: siteId, reason }): AlertCondition[] =>
      reason === null
        ? []
        : [
            {
              key: `sites_main_domain:${tenantId}:${siteId}`,
              subjectId: tenantId,
              params: { tenantId, siteId, reason },
            },
          ],
    );
  },
});
