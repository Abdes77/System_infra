// The staff alarms of the tenants' websites:
//
//   sites_main_domain   critical, tenant   300 s  the company that has the main domain may not have it
//   sites_flagged_live  critical, tenant   300 s  a website that is online waits for staff
//   sites_flagged       warning, tenant    300 s  one that is not online waits for staff
//   sites_look_failed   warning, tenant    300 s  the last night could not look at versions of one
//   sites_reported      critical, tenant   300 s  three different senders reported one within a day
//   sites_failing       warning, platform  300 s  too many requests of all websites fail or are slow
//   sites_refusing      warning, platform  300 s  the door refuses very many as robots
//   sites_entries_failing  warning, platform  300 s  entries of visitors are not stored
//
// The last three speak for all websites together, never for a company, from `platform.site_measures`
// (Q45.1206). It counts by the hour, so "the last 60 minutes" are the hour that runs and the part of the
// one before that is still within them, as if its requests had come evenly.
//
// `sites_reported` (Q45.1205) counts open reports of a sender who was new at the website that day, and
// says ids and a number, never a word of a report.
//
// The three about the look (Q45.1204) read `platform.site_states` alone, one alert a website, and say ids
// and a count: never what was found or a name. The first two of them end when nothing waits any more or the
// website is stopped, the third with a night without a failure. While a night is under way its count
// begins at 0 again, so an alert about a website with many versions can end and come back.
//
// The main domain (Q45.1209):
//
// The names are given only to the one active company with the entitlement `staff`, and that can end
// later. They are not taken off by themselves: a mistake in one switch would take the owner's website
// off the web. So the alert stands until staff took them off, or put the right back in order. What
// counts as having `staff` is what `platform_api.site_domain_give_main` (migration 4567) asks.
import { authDb, type SiteMeasureKind } from '@erp/db';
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

/** So many reports of different senders within a day raise the alarm. */
export const REPORTS_ALARM = 3;

export const SITES_REPORTED_RULE: AlertRule = defineAlertRule({
  code: 'sites_reported',
  severity: 'critical',
  subjectKind: 'tenant',
  everySeconds: 300,
  params: { tenantId: 'uuid', siteId: 'uuid', count: 'count' },
  async evaluate({ tenantIds }) {
    const only = tenantIds ? tenantIds.filter((id) => UUID.test(id)) : null;
    if (only !== null && only.length === 0) return [];
    // Any three within a day, not only of the last one: a report nobody read does not grow old.
    const rows = await authDb('admin').query<{ tenant_id: string; site_id: string; n: number }>(
      `select r.tenant_id::text as tenant_id, r.site_id::text as site_id, count(*)::int as n
         from (select x.tenant_id, x.site_id, x.at,
                      lag(x.at, $2::int) over (partition by x.tenant_id, x.site_id order by x.at)
                        as third
                 from platform.site_reports x
                where x.state = 'open' and x.new_sender
                  and ($1::uuid[] is null or x.tenant_id = any($1::uuid[]))) r
         join platform.tenants t on t.id = r.tenant_id and t.status = 'active'
         left join platform.site_states s on s.tenant_id = r.tenant_id and s.site_id = r.site_id
        where s.status is distinct from 'stopped'
        group by r.tenant_id, r.site_id
       having bool_or(r.at - r.third <= interval '24 hours')
        order by 1, 2`,
      [only, REPORTS_ALARM - 1],
    );
    return rows.map(({ tenant_id: tenantId, site_id: siteId, n }) => ({
      key: `sites_reported:${tenantId}:${siteId}`,
      subjectId: tenantId,
      params: { tenantId, siteId, count: Number(n) },
    }));
  },
});

/** From so many requests in 60 minutes on a share says something. */
export const FAILING_REQUESTS = 500;
export const FAILING_ERRORS_PERCENT = 2;
export const FAILING_SLOW_PERCENT = 10;
export const REFUSING_MOST = 1_000;
export const ENTRIES_FAILING_MOST = 20;

type Measured = Record<SiteMeasureKind, { count: number; sites: number }> & { troubled: number };

/** The numbers of all websites in the 60 minutes before `now`; `sites`: how many have any. */
async function lastHour(now: Date): Promise<Measured> {
  const rows = await authDb('admin').query<{ kind: string | null; n: string; sites: number }>(
    `with measured as (
       select m.tenant_id, m.site_id, m.kind,
              case when m.hour = date_trunc('hour', $1::timestamptz) then m.count
                else m.count * (3600 - extract(epoch from $1::timestamptz
                                  - date_trunc('hour', $1::timestamptz))) / 3600 end as n
         from platform.site_measures m
        where m.hour between date_trunc('hour', $1::timestamptz) - interval '1 hour'
                         and date_trunc('hour', $1::timestamptz))
     select kind, floor(sum(n))::text as n, count(distinct (tenant_id, site_id))::int as sites
       from measured where n > 0 group by kind
     union all
     select null, '0', count(distinct (tenant_id, site_id))::int
       from measured where n > 0 and kind in ('errors', 'slow')`,
    [now.toISOString()],
  );
  const of = (kind: string | null) => {
    const row = rows.find((one) => one.kind === kind);
    return { count: Number(row?.n ?? 0), sites: Number(row?.sites ?? 0) };
  };
  return {
    requests: of('requests'),
    errors: of('errors'),
    slow: of('slow'),
    refused: of('refused'),
    failed_entries: of('failed_entries'),
    troubled: of(null).sites,
  };
}

/** An alarm about all websites: `judge` gives its params, or null when nothing is wrong. */
function measuredRule(
  code: string,
  params: AlertRule['params'],
  judge: (measured: Measured) => Record<string, number> | null,
): AlertRule {
  return defineAlertRule({
    code,
    severity: 'warning',
    subjectKind: 'platform',
    everySeconds: 300,
    params,
    async evaluate({ now }) {
      const found = judge(await lastHour(now));
      return found === null ? [] : [{ key: code, subjectId: null, params: found }];
    },
  });
}

/** With one decimal, rounded down: it never says more than it is. */
const percent = (part: number, of: number): number => Math.floor((part * 1_000) / of) / 10;

export const SITES_FAILING_RULE: AlertRule = measuredRule(
  'sites_failing',
  {
    requests: 'count',
    errors: 'count',
    errorsPercent: 'number',
    slow: 'count',
    slowPercent: 'number',
    sites: 'count',
  },
  ({
    requests: { count: requests },
    errors: { count: errors },
    slow: { count: slow },
    troubled,
  }) =>
    requests >= FAILING_REQUESTS &&
    (errors * 100 >= requests * FAILING_ERRORS_PERCENT ||
      slow * 100 >= requests * FAILING_SLOW_PERCENT)
      ? {
          requests,
          errors,
          errorsPercent: percent(errors, requests),
          slow,
          slowPercent: percent(slow, requests),
          sites: troubled,
        }
      : null,
);
export const SITES_REFUSING_RULE: AlertRule = measuredRule(
  'sites_refusing',
  { count: 'count', sites: 'count' },
  ({ refused }) => (refused.count >= REFUSING_MOST ? refused : null),
);
export const SITES_ENTRIES_FAILING_RULE: AlertRule = measuredRule(
  'sites_entries_failing',
  { count: 'count', sites: 'count' },
  ({ failed_entries: failed }) => (failed.count >= ENTRIES_FAILING_MOST ? failed : null),
);
