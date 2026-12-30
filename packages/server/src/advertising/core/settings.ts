// The tenant's lock (Q41.1151): the row of `ads_settings`, locked for the rest of the transaction.
// Whoever reads or writes a tenant's limits, accounts, changes or objects to decide something takes
// it first, and only with `lockSettings`: a tenant without the row would else have nothing to lock,
// and two first callers would both go on. After it come, always in this order, `ads_months`,
// `ads_funding`, `finder_shares`, limits, accounts, changes, objects.
import type { TenantWriteTx } from '@erp/db';
import { type Amount, amountOf } from '../limits/money.ts';

export interface AdsSettings {
  state: 'off' | 'starting' | 'on' | 'stopping';
  mode: 'automatic' | 'approve' | 'suggest';
  /** The one platform the tenant wants, or null: all. */
  onlyPlatform: string | null;
  termsVersion: string | null;
  /** When it first accepted terms that hold the sentence on country fees (ISO, UTC); null: never. */
  countryFeesAt: string | null;
  /** When it accepted that our percentage is taken on them too; null: on the ads alone. */
  percentOnAllAt: string | null;
  /** What the tenant asked for; what is in force is the budget's row of `ads_limits`. */
  wanted: Amount | null;
  /** The tenant's own ceiling, or null: the one every tenant has (`ceilingOf`). */
  ceiling: Amount | null;
}

type Row = Pick<AdsSettings, 'state' | 'mode' | 'onlyPlatform' | 'termsVersion'> & {
  budgetMinor: string | null;
  budgetCurrency: string | null;
  ceilingMinor: string | null;
  ceilingCurrency: string | null;
  countryFeesAt: Date | null;
  percentOnAllAt: Date | null;
};

/**
 * Takes the tenant's lock and answers its settings; a tenant that has none gets the row of the
 * defaults first. The first lock of every transaction that takes one of the list above.
 */
export async function lockSettings(tx: TenantWriteTx): Promise<AdsSettings> {
  // Waits for a first caller that has written the row and not committed yet.
  await tx.query(
    `insert into tenant.ads_settings (tenant_id) values ($1::uuid)
     on conflict (tenant_id) do nothing`,
    [tx.tenantId],
  );
  const [row] = await tx.query<Row>(
    `select state, mode, only_platform as "onlyPlatform", terms_version as "termsVersion",
            country_fees_at as "countryFeesAt", percent_on_all_at as "percentOnAllAt",
            budget_minor::text as "budgetMinor", budget_currency as "budgetCurrency",
            ceiling_minor::text as "ceilingMinor", ceiling_currency as "ceilingCurrency"
       from tenant.ads_settings where tenant_id = $1::uuid for update`,
    [tx.tenantId],
  );
  if (row === undefined) throw new Error('lockSettings: the row of ads_settings is not there');
  return {
    state: row.state,
    mode: row.mode,
    onlyPlatform: row.onlyPlatform,
    termsVersion: row.termsVersion,
    countryFeesAt: row.countryFeesAt?.toISOString() ?? null,
    percentOnAllAt: row.percentOnAllAt?.toISOString() ?? null,
    wanted: amountOf(row.budgetMinor, row.budgetCurrency),
    ceiling: amountOf(row.ceilingMinor, row.ceilingCurrency),
  };
}
