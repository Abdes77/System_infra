// `usage.daily` (docs/ARCHITECTURE.md section 13): the metrics of one tenant in `platform.usage_daily`,
// one entry per day that has any metric, oldest first. `apiCalls`, `seats` and `records` hold the
// three known metrics (zero when the day lacks one); `metrics` holds every metric of the day by key,
// those three included, so that a meter added later shows without a change here. `fleet.health`
// reads its series with the same `readUsageDays`. `meter` holds what was reported to Stripe for the
// months the range touches (`platform.meter_reports`).
import type { UsageDay, UsageMeter } from '@erp/api-contract-admin';
import { authDb } from '@erp/db';
import { impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const validDay = (v: string): boolean => DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const MAX_DAYS = 366;

export const usageDaily = impl.usage.daily.handler(async ({ input, errors }) => {
  const issues: { path: string; code: string }[] = [];
  if (!UUID.test(input.tenantId)) issues.push({ path: 'tenantId', code: 'invalid_id' });
  if (!validDay(input.from)) issues.push({ path: 'from', code: 'invalid_date' });
  if (!validDay(input.to)) issues.push({ path: 'to', code: 'invalid_date' });
  if (issues.length === 0 && input.from > input.to) {
    issues.push({ path: 'to', code: 'before_from' });
  }
  if (
    issues.length === 0 &&
    (Date.parse(input.to) - Date.parse(input.from)) / 86_400_000 >= MAX_DAYS
  ) {
    issues.push({ path: 'to', code: 'range_too_long' });
  }
  if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });

  const [tenant] = await authDb('admin').query(
    'select 1 from platform.tenants where id = $1::uuid',
    [input.tenantId],
  );
  if (!tenant) throw errors.NOT_FOUND();
  const [days, meter] = await Promise.all([
    readUsageDays(input.tenantId, input.from, input.to),
    readMeter(input.tenantId, input.from, input.to),
  ]);
  return { days, meter };
});

/**
 * What was reported to Stripe of one tenant (above 0) for the months that touch the days `from` to
 * `to` (`YYYY-MM-DD`, both included, already checked), oldest first.
 */
async function readMeter(tenantId: string, from: string, to: string): Promise<UsageMeter[]> {
  const rows = await authDb('admin').query<{
    metric: string;
    month: string;
    reported: string | number;
  }>(
    `select metric, month::text as month, reported from platform.meter_reports
      where tenant_id = $1::uuid and reported > 0
        and month between date_trunc('month', $2::date::timestamp)::date and $3::date
      order by month, metric`,
    [tenantId, from, to],
  );
  return rows.map((r) => ({ metric: r.metric, month: r.month, reported: Number(r.reported) }));
}

/**
 * The days of one tenant with any metric in `platform.usage_daily` between `from` and `to`
 * (`YYYY-MM-DD`, both included, already checked), oldest first: the reading of `usage.daily`,
 * shared with `fleet.health`.
 */
export async function readUsageDays(
  tenantId: string,
  from: string,
  to: string,
): Promise<(UsageDay & { metrics: Record<string, number> })[]> {
  const rows = await authDb('admin').query<{ day: string; metric: string; value: string | number }>(
    `select day::text as day, metric, value from platform.usage_daily
      where tenant_id = $1::uuid and day between $2::date and $3::date
      order by day, metric`,
    [tenantId, from, to],
  );
  const days = new Map<string, UsageDay & { metrics: Record<string, number> }>();
  for (const r of rows) {
    const entry = days.get(r.day) ?? {
      day: r.day,
      apiCalls: 0,
      seats: 0,
      records: 0,
      metrics: {},
    };
    const value = Number(r.value);
    entry.metrics[r.metric] = value;
    if (r.metric === 'api_calls') entry.apiCalls = value;
    else if (r.metric === 'seats') entry.seats = value;
    else if (r.metric === 'records') entry.records = value;
    days.set(r.day, entry);
  }
  return [...days.values()];
}
