// The staff alarms of the tenants' websites:
//
//   sites_main_domain   critical, tenant   300 s  the company that has the main domain may not have it
//   sites_flagged_live  critical, tenant   300 s  a website that is online waits for staff
//   sites_flagged       warning, tenant    300 s  one that is not online waits for staff
//   sites_look_failed   warning, tenant    300 s  the last night could not look at versions of one
//
// The last three (Q45.1204) read `platform.site_states` alone, one alert a website, and say ids and a
// count: never what was found or a name. The first two of them end when nothing waits any more or the
// website is stopped, the third with a night without a failure. While a night is under way its count
// begins at 0 again, so an alert about a website with many versions can end and come back.
//
// The main domain (Q45.1209):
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

interface StateRow {
  tenant_id: string;
  site_id: string;
  failed: number;
}
/** The websites of active companies whose copy `s` fits `where`. */
async function sitesWhere(where: string, tenantIds: readonly string[] | undefined) {
  const only = tenantIds ? tenantIds.filter((id) => UUID.test(id)) : null;
  if (only !== null && only.length === 0) return [];
  return authDb('admin').query<StateRow & Record<string, unknown>>(
    `select s.tenant_id::text as tenant_id, s.site_id::text as site_id, s.look_failed as failed
       from platform.site_states s
       join platform.tenants t on t.id = s.tenant_id and t.status = 'active'
      where ($1::uuid[] is null or s.tenant_id = any($1::uuid[])) and ${where}
      order by 1, 2`,
    [only],
  );
}

function stateRule(
  code: string,
  severity: AlertRule['severity'],
  where: string,
  counted = false,
): AlertRule {
  return defineAlertRule({
    code,
    severity,
    subjectKind: 'tenant',
    everySeconds: 300,
    params: { tenantId: 'uuid', siteId: 'uuid', ...(counted ? { count: 'count' } : {}) },
    async evaluate({ tenantIds }) {
      const rows = await sitesWhere(where, tenantIds);
      return rows.map(({ tenant_id: tenantId, site_id: siteId, failed }) => ({
        key: `${code}:${tenantId}:${siteId}`,
        subjectId: tenantId,
        params: { tenantId, siteId, ...(counted ? { count: Number(failed) } : {}) },
      }));
    },
  });
}

export const SITES_FLAGGED_LIVE_RULE: AlertRule = stateRule(
  'sites_flagged_live',
  'critical',
  `s.flagged and s.status = 'live'`,
);
export const SITES_FLAGGED_RULE: AlertRule = stateRule(
  'sites_flagged',
  'warning',
  `s.flagged and s.status in ('new', 'paused')`,
);
export const SITES_LOOK_FAILED_RULE: AlertRule = stateRule(
  'sites_look_failed',
  'warning',
  's.look_failed > 0',
  true,
);
