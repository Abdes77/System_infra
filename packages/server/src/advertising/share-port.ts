/**
 * The port of lead finding (part 39) to the advertising budget it shares (Q41.529). Part 39
 * registers it in every process that runs code of the advertising money; none registered means that
 * nothing is shared. `funds/share.ts` and `limits/share.ts` are its callers, and like every caller
 * they hold the row lock on `ads_funding` first:
 *
 * `view` and `settle` lock nothing but `finder_shares` and finder tables after it, and call nothing
 * that locks. (`budgetShareChanged` and the watchdog run later, in a transaction of their own.)
 * `view` reads only; only `settle` writes, and its caller holds `ads_funding` for update.
 */
import type { TenantDb, TenantWriteTx } from '@erp/db';

/** The one port of the process; a registration replaces what was there. */
let registered: BudgetSharePort | null = null;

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

export function registerBudgetShare(port: BudgetSharePort): void {
  registered = port;
}

export function budgetShare(): BudgetSharePort | null {
  return registered;
}
