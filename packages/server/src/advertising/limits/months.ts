// The exchange rates of a month (Q41.1132), frozen in `ads_months` at their first use, and which
// months a tenant's accounts stand in. A stored rate never changes: that is the rule of `monthRates`
// alone, because both app roles could update the column.
import { type FxRateRow, type PlatformApi, platformApi, type TenantWriteTx } from '@erp/db';
import type { Rate } from '@erp/money';
import { addDays, dayStart, localDayOf, monthOf } from '../core/clock.ts';
import { higherRate, type Rates, rateOrNull, rateUp } from './money.ts';

/** Rates older than this many days are none. */
const OLDEST_DAYS = 10;
const EURO = 'EUR';
/** The currency of the ceiling every tenant has (`ceilingOf`). */
export const CEILING_CURRENCY = 'USD';

/** The month after `month`. */
export const nextMonth = (month: string): string => monthOf(addDays(`${month}-01`, 31));

/**
 * The reference rates of `day` (`YYYY-MM-DD`, in UTC), or of the last day before it that has any.
 * It asks the platform database: call it before the transaction that takes the tenant's lock.
 */
export function loadRates(
  day: string,
  platform: PlatformApi = platformApi(),
): Promise<FxRateRow[]> {
  return platform.fx_rates_on('ecb', day);
}

/**
 * Per currency the rate to `to` on `day` from the rows of `loadRates`, rounded up; null when there
 * is none, or none of the last 10 days. It stores nothing.
 */
export function ratesOn(
  rows: readonly FxRateRow[],
  { day, currencies, to }: { day: string; currencies: readonly string[]; to: string },
): Rates {
  const oldest = addDays(day, -OLDEST_DAYS);
  const fresh = rows.filter((r) => r.base === EURO && r.day >= oldest && r.day <= day);
  // `fx_rates_on` answers one day. Should there be more, two days are never mixed in one rate.
  const last = fresh
    .map((r) => r.day)
    .sort()
    .at(-1);
  const perEuro = new Map<string, Rate>([[EURO, '1']]);
  for (const r of fresh) if (r.day === last) perEuro.set(r.currency, r.rate);
  const rateOf = (currency: string): Rate | null => {
    const from = rateOrNull(perEuro.get(currency));
    const target = rateOrNull(perEuro.get(to));
    if (from === null || target === null) return null;
    try {
      return rateUp(from, target);
    } catch (error) {
      // More digits than a rate holds.
      if (error instanceof RangeError) return null;
      throw error;
    }
  };
  return { ...Object.fromEntries(currencies.map((c) => [c, rateOf(c)])), [to]: '1' };
}

/**
 * The frozen rates of `month` to `to`, the budget's currency, for `currencies`: what the row holds,
 * and for a currency it does not hold yet the rate of `rows` (`loadRates(day)`), which is stored now.
 * Null: there is none, and none is stored. A month that was begun with another currency of the budget
 * has no rate but that of `to` itself, because its rates cannot be changed.
 *
 * It locks the month's row. The caller holds the tenant's lock (`lockSettings`), nothing that comes
 * after the months, and asks for months in their order.
 */
export async function monthRates(
  tx: TenantWriteTx,
  input: {
    month: string;
    day: string;
    currencies: readonly string[];
    to: string;
    rows: readonly FxRateRow[];
  },
): Promise<Rates> {
  const { month, day, currencies, to, rows } = input;
  await tx.query(
    `insert into tenant.ads_months (tenant_id, month, currency) values ($1::uuid, $2, $3)
     on conflict (tenant_id, month) do nothing`,
    [tx.tenantId, month, to],
  );
  const [row] = await tx.query<{ currency: string; rates: Record<string, unknown> }>(
    `select currency, rates from tenant.ads_months
      where tenant_id = $1::uuid and month = $2 for update`,
    [tx.tenantId, month],
  );
  if (row === undefined) throw new Error(`monthRates: the row of ${month} is not there`);
  const stored = row.currency === to ? row.rates : {};
  const missing = currencies.filter((c) => c !== to && !Object.hasOwn(stored, c));
  const found =
    row.currency === to ? ratesOn(rows, { day, currencies: missing, to }) : ({} as Rates);
  const added = Object.fromEntries(missing.flatMap((c) => (found[c] ? [[c, found[c]]] : [])));
  if (Object.keys(added).length > 0) {
    // In this order a rate that is stored already wins.
    await tx.query(
      `update tenant.ads_months set rates = $3::jsonb || rates, updated_at = now()
        where tenant_id = $1::uuid and month = $2`,
      [tx.tenantId, month, JSON.stringify(added)],
    );
  }
  const all = { ...added, ...stored };
  return { ...Object.fromEntries(currencies.map((c) => [c, rateOrNull(all[c])])), [to]: '1' };
}

/** Per currency the higher rate of two months; null when both are null. */
export function ratesForGuard(first: Rates, second: Rates): Rates {
  const currencies = [...new Set([...Object.keys(first), ...Object.keys(second)])];
  return Object.fromEntries(
    currencies.map((c) => [c, higherRate(first[c] ?? null, second[c] ?? null)]),
  );
}

/** The zones of the tenant's accounts, closed ones too, and always UTC. */
async function zonesOf(tx: TenantWriteTx): Promise<string[]> {
  const rows = await tx.query<{ zone: string }>(
    'select distinct time_zone as zone from tenant.ads_accounts where tenant_id = $1::uuid',
    [tx.tenantId],
  );
  return [...new Set(['UTC', ...rows.map((r) => r.zone)])];
}

/**
 * The rates that limits are counted with at `now`: per currency the highest of this and next month,
 * as each account has them in its own zone. It covers the currencies of all accounts and of the
 * ceiling. `to` is the budget's currency, `rows` are those of `loadRates` for the UTC day of `now`.
 *
 * It locks the rows of these months in their order. The caller holds the tenant's lock
 * (`lockSettings`) and nothing that comes after the months.
 */
export async function limitRates(
  tx: TenantWriteTx,
  { now, to, rows }: { now: string; to: string; rows: readonly FxRateRow[] },
): Promise<Rates> {
  const found = await tx.query<{ currency: string }>(
    `select currency from tenant.ads_accounts where tenant_id = $1::uuid
      union select ceiling_currency from tenant.ads_settings
             where tenant_id = $1::uuid and ceiling_currency is not null`,
    [tx.tenantId],
  );
  const currencies = [...new Set([CEILING_CURRENCY, ...found.map((r) => r.currency)])];
  const day = localDayOf(now, 'UTC');
  const present = (await zonesOf(tx)).map((zone) => monthOf(localDayOf(now, zone)));
  const months = [...new Set(present.flatMap((m) => [m, nextMonth(m)]))].sort();
  let rates: Rates = {};
  for (const month of months) {
    rates = ratesForGuard(rates, await monthRates(tx, { month, day, currencies, to, rows }));
  }
  return rates;
}

/**
 * The UTC months, sorted, that this month or the next one of any account of the tenant touches in
 * the account's own zone, and always the present and the next UTC month. It takes no lock.
 */
export async function shareMonths(tx: TenantWriteTx, now: string): Promise<string[]> {
  const months = new Set<string>();
  for (const zone of await zonesOf(tx)) {
    const first = monthOf(localDayOf(now, zone));
    const end = dayStart(`${nextMonth(nextMonth(first))}-01`, zone);
    // `end` belongs to the month after: it touches its UTC month only when that began before.
    for (
      let month = monthOf(localDayOf(dayStart(`${first}-01`, zone), 'UTC'));
      dayStart(`${month}-01`, 'UTC') < end;
      month = nextMonth(month)
    ) {
      months.add(month);
    }
  }
  return [...months].sort();
}
