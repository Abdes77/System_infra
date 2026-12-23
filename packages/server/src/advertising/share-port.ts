// The port between lead finding (part 39) and advertising: one budget of a tenant pays for both. The
// text is that of part 39's hand-over, "The port", and `look`, which the staff screens ask for. The
// port is registered by the function that starts the server and the worker, not on import; until
// then `budgetShare` answers null, and the whole budget is advertising's.
import type { TenantDb, TenantWriteTx } from '@erp/db';

export interface BudgetSharePort {
  /**
   * Reads only. The caller holds the row lock on `ads_funding`; TADS's callers took `ads_settings` and `ads_months` before
   * it. months: what TADS's `shareMonths` returns; they decide `claimedMinor` alone. Both answers are 0 or more.
   */
  view(tx: TenantWriteTx, months: string[]): Promise<{ claimedMinor: number; openMinor: number }>;
  /**
   * Books what is used and closes what can be closed. The caller holds `ads_funding` for update. Runs in the caller's
   * transaction and can be repeated: after a commit it finds nothing more to book. 'open': something is still under way.
   */
  settle(tx: TenantWriteTx): Promise<'settled' | 'open'>;
  /** No lock. For display only: nothing may decide on it. */
  look?(db: TenantDb, months: string[]): Promise<{ claimedMinor: number; openMinor: number }>;
}

let registered: BudgetSharePort | null = null;

export function registerBudgetShare(port: BudgetSharePort): void {
  registered = port;
}

export function budgetShare(): BudgetSharePort | null {
  return registered;
}
