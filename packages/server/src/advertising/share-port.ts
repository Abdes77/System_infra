/**
 * The port of lead finding (part 39) to the advertising budget it shares (Q41.529). Part 39
 * registers it in every process that runs code of the advertising money; none registered means that
 * nothing is shared. The tracks that use the money (`funds/share.ts` is the only caller of this one)
 * keep to these two sentences:
 *
 * The caller holds the row lock on `ads_funding`; TADS's callers took `ads_settings` and
 * `ads_months` before it. `view` and `settle` lock nothing but `finder_shares` and finder tables
 * after it, and call nothing that locks. `view` reads only; only `settle` writes, and its caller
 * holds `ads_funding` for update.
 */
import type { TenantWriteTx } from '@erp/db';

/** The one port of the process; a registration replaces what was there. */
let registered: BudgetSharePort | null = null;

export interface BudgetSharePort {
  /**
   * After the locks on ads_settings, ads_months, ads_funding. months: every UTC month, 'YYYY-MM', that this month or the
   * next month of any account of the tenant can touch in its own zone: three for one account away from UTC, four when a tenant has accounts on
   * both sides of it. Both answers are 0 or more.
   */
  view(tx: TenantWriteTx, months: string[]): Promise<{ claimedMinor: number; openMinor: number }>;
  /** Books what is used and closes what can be closed. 'open': something is still under way, ask again. */
  settle(tx: TenantWriteTx): Promise<'settled' | 'open'>;
}

export function registerBudgetShare(port: BudgetSharePort): void {
  registered = port;
}

export function budgetShare(): BudgetSharePort | null {
  return registered;
}
