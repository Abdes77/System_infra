// Reading and changing the stored months and rows of the service credits (T11C). Every change
// runs under the month's lock (`withMonthLock`). Numeric and bigint columns arrive as strings.
import { authDb, type SqlRunner } from '@erp/db';
import { monthDate, parseMonth } from './calendar.ts';
import { withMonthLock } from './lock.ts';
import {
  type CreditMonth,
  type CreditRow,
  type CreditState,
  CreditsError,
  type UptimeKind,
} from './types.ts';

/** The stored row of a month in `platform.uptime_months`. */
export interface UptimeRow {
  availabilityPct: string;
  source: UptimeKind;
  held: boolean;
  computedAt: Date | null;
  appliedAt: Date | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const iso = (d: Date | string | null): string | null =>
  d === null ? null : (d instanceof Date ? d : new Date(d)).toISOString();

/** The month, or `invalid_month`. */
export function checkMonth(month: unknown): string {
  const m = parseMonth(month);
  if (!m) throw new CreditsError('invalid_month');
  return m;
}

/** The uptime row of `month`, or null. */
export async function readUptime(conn: SqlRunner, month: string): Promise<UptimeRow | null> {
  const [row] = await conn.query<{
    availability_pct: string;
    source: UptimeKind;
    held: boolean;
    computed_at: Date | null;
    applied_at: Date | null;
  }>(
    `select availability_pct::text as availability_pct, source, held, computed_at, applied_at
       from platform.uptime_months where month = $1::date`,
    [monthDate(month)],
  );
  if (!row) return null;
  return {
    availabilityPct: row.availability_pct,
    source: row.source,
    held: row.held,
    computedAt: row.computed_at,
    appliedAt: row.applied_at,
  };
}

const MONTH_SELECT = `
  select to_char(u.month, 'YYYY-MM') as month, u.availability_pct::text as availability_pct,
         u.source, u.held, u.computed_at, u.applied_at,
         (select count(*) from platform.service_credits c where c.month = u.month)::int as tenants,
         coalesce((select json_agg(json_build_object('currency', t.currency, 'creditMinor', t.total)
                                   order by t.currency)
                     from (select c.currency, sum(c.credit_minor)::text as total
                             from platform.service_credits c
                            where c.month = u.month and c.state in ('computed', 'applied')
                            group by c.currency) t), '[]'::json) as totals
    from platform.uptime_months u`;

type MonthDbRow = {
  month: string;
  availability_pct: string;
  source: UptimeKind;
  held: boolean;
  computed_at: Date | null;
  applied_at: Date | null;
  tenants: number;
  totals: { currency: string; creditMinor: string }[] | string;
};

function monthOf(row: MonthDbRow): CreditMonth {
  const totals = typeof row.totals === 'string' ? JSON.parse(row.totals) : row.totals;
  return {
    month: row.month,
    availabilityPct: Number(row.availability_pct),
    source: row.source,
    held: row.held,
    computedAt: iso(row.computed_at),
    appliedAt: iso(row.applied_at),
    tenants: Number(row.tenants),
    totals: (totals as { currency: string; creditMinor: string }[]).map((t) => ({
      currency: t.currency,
      creditMinor: Number(t.creditMinor),
    })),
  };
}

/** A month with its counts, or null when it has no figure yet. */
export async function readCreditMonth(
  month: string,
  conn?: SqlRunner,
): Promise<CreditMonth | null> {
  const m = checkMonth(month);
  const [row] = await (conn ?? authDb('admin')).query<MonthDbRow>(
    `${MONTH_SELECT} where u.month = $1::date`,
    [monthDate(m)],
  );
  return row ? monthOf(row) : null;
}

const clampLimit = (limit: number | undefined, fallback: number): number =>
  Math.min(100, Math.max(1, Number.isInteger(limit) ? (limit as number) : fallback));

/** The months, newest first; `cursor` is the `nextCursor` of the page before (a month). */
export async function listCreditMonths(
  options: { cursor?: string | null; limit?: number } = {},
): Promise<{ items: CreditMonth[]; nextCursor: string | null }> {
  const limit = clampLimit(options.limit, 24);
  const cursor = options.cursor ? checkMonth(options.cursor) : null;
  const rows = await authDb('admin').query<MonthDbRow>(
    `${MONTH_SELECT} where ($1::date is null or u.month < $1::date)
      order by u.month desc limit $2::int`,
    [cursor ? monthDate(cursor) : null, limit + 1],
  );
  const items = rows.slice(0, limit).map(monthOf);
  return { items, nextCursor: rows.length > limit ? (items.at(-1)?.month ?? null) : null };
}

type CreditDbRow = {
  tenant_id: string;
  name: string | null;
  fee_minor: string;
  currency: string;
  credit_pct: number;
  credit_minor: string;
  state: CreditState;
  applied_at: Date | null;
  reason: string | null;
};

const ROW_SELECT = `
  select c.tenant_id::text as tenant_id, t.name, c.fee_minor::text as fee_minor, c.currency,
         c.credit_pct, c.credit_minor::text as credit_minor, c.state, c.applied_at, c.reason
    from platform.service_credits c
    left join platform.tenants t on t.id = c.tenant_id`;

function rowOf(row: CreditDbRow): CreditRow {
  return {
    tenantId: row.tenant_id,
    name: row.name ?? '',
    feeMinor: Number(row.fee_minor),
    currency: row.currency,
    creditPct: Number(row.credit_pct),
    creditMinor: Number(row.credit_minor),
    state: row.state,
    appliedAt: iso(row.applied_at),
    reason: row.reason,
  };
}

/** The tenants of a month in tenant id order; `cursor` is the `nextCursor` before (a tenant id). */
export async function listCreditRows(
  month: string,
  options: { cursor?: string | null; limit?: number } = {},
): Promise<{ items: CreditRow[]; nextCursor: string | null }> {
  const m = checkMonth(month);
  const limit = clampLimit(options.limit, 50);
  if (options.cursor && !UUID.test(options.cursor))
    throw new RangeError('cursor is not a tenant id');
  const rows = await authDb('admin').query<CreditDbRow>(
    `${ROW_SELECT} where c.month = $1::date and ($2::uuid is null or c.tenant_id > $2::uuid)
      order by c.tenant_id limit $3::int`,
    [monthDate(m), options.cursor ?? null, limit + 1],
  );
  const items = rows.slice(0, limit).map(rowOf);
  return { items, nextCursor: rows.length > limit ? (items.at(-1)?.tenantId ?? null) : null };
}

/** One tenant's row of a month, or null. */
export async function readCreditRow(
  tenantId: string,
  month: string,
  conn?: SqlRunner,
): Promise<CreditRow | null> {
  const m = checkMonth(month);
  if (!UUID.test(tenantId)) return null;
  const [row] = await (conn ?? authDb('admin')).query<CreditDbRow>(
    `${ROW_SELECT} where c.tenant_id = $1::uuid and c.month = $2::date`,
    [tenantId, monthDate(m)],
  );
  return row ? rowOf(row) : null;
}

/**
 * Staff type the month's availability (source `manual`); a changed figure clears `computed_at`,
 * so the credits are computed again before they can be applied.
 */
export async function setManualUptime(
  month: string,
  pct: number,
  note: string | null,
): Promise<CreditMonth> {
  const m = checkMonth(month);
  if (typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0 || pct > 100) {
    throw new RangeError('availability must be a percentage from 0 to 100');
  }
  const figure = (Math.round(pct * 10_000) / 10_000).toFixed(4);
  return withMonthLock(m, async (tx) => {
    await tx.query(
      `insert into platform.uptime_months (month, availability_pct, downtime_seconds, source, note, fetched_at)
       values ($1::date, $2::numeric, null, 'manual', $3, now())
       on conflict (month) do update set
         availability_pct = excluded.availability_pct, downtime_seconds = null,
         source = 'manual', note = excluded.note, fetched_at = now(),
         computed_at = case when platform.uptime_months.availability_pct = excluded.availability_pct
                            then platform.uptime_months.computed_at end`,
      [monthDate(m), figure, note],
    );
    return (await readCreditMonth(m, tx)) as CreditMonth;
  });
}

/** Holds a month (no credit is applied) or releases it; `not_found` without a figure. */
export async function setHeld(month: string, held: boolean): Promise<CreditMonth> {
  const m = checkMonth(month);
  return withMonthLock(m, async (tx) => {
    const rows = await tx.query(
      'update platform.uptime_months set held = $2::boolean where month = $1::date returning month',
      [monthDate(m), held],
    );
    if (rows.length === 0) throw new CreditsError('not_found');
    return (await readCreditMonth(m, tx)) as CreditMonth;
  });
}

/** Waives one tenant's `computed` credit: it is never applied. */
export async function waiveCredit(
  tenantId: string,
  month: string,
  reason: string,
): Promise<CreditRow> {
  const m = checkMonth(month);
  return withMonthLock(m, async (tx) => {
    const existing = await readCreditRow(tenantId, m, tx);
    if (!existing) throw new CreditsError('not_found');
    if (existing.state !== 'computed') throw new CreditsError('not_waivable');
    await tx.query(
      `update platform.service_credits set state = 'waived', reason = $3
        where tenant_id = $1::uuid and month = $2::date and state = 'computed'`,
      [tenantId, monthDate(m), reason],
    );
    return (await readCreditRow(tenantId, m, tx)) as CreditRow;
  });
}
