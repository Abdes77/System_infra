// `limits.report` (docs/design/part-06.md 4.2): which tenants would have been limited over the last
// `days` days, by key, from the `over.<key>` metrics in `platform.usage_daily`. Platform tables only.
import { authDb } from '@erp/db';
import { impl } from './base.ts';

const MAX_ROWS = 500;

export const limitsReport = impl.limits.report.handler(async ({ input, errors }) => {
  const { days } = input;
  if (!Number.isInteger(days) || days < 1 || days > 30) {
    throw errors.VALIDATION({ data: { issues: [{ path: 'days', code: 'out_of_range' }] } });
  }
  const rows = await authDb('admin').query<{
    tenant_id: string;
    name: string;
    plan_key: string;
    key: string;
    over: string | number;
    last_day: string;
  }>(
    `select u.tenant_id, t.name, t.plan_key, substr(u.metric, 6) as key,
            sum(u.value) as over, max(u.day)::text as last_day
       from platform.usage_daily u
       join platform.tenants t on t.id = u.tenant_id
      where u.metric like 'over.%'
        and u.day between ((now() at time zone 'utc')::date - ($1::int - 1)) and (now() at time zone 'utc')::date
      group by u.tenant_id, t.name, t.plan_key, u.metric
      order by sum(u.value) desc, t.name, u.metric
      limit ${MAX_ROWS}`,
    [days],
  );
  return {
    rows: rows.map((r) => ({
      tenantId: r.tenant_id,
      name: r.name,
      planKey: r.plan_key,
      key: r.key,
      over: Number(r.over),
      lastDay: r.last_day,
    })),
  };
});
