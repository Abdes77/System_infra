/**
 * The port of prepaid advertising money (Q41.523): how track TADS uses it. How each member is filled
 * is said in `funds/port.ts`; `startFundsPort` registers it when a process starts.
 */
import type { Actor, TenantDb, TenantWriteTx } from '@erp/db';

/** The one port of the process; a registration replaces what was there. */
let registered: FundsPort | null = null;

/** TADY gives it, TADS takes it: packages/server/src/advertising/funds-port.ts, word for word in both; the later merged keeps one. */
export interface FundsPort {
  /** Inside the claim's transaction. received: 'received' + 'adjusted' + 'absorbed' less 'refunded' and 'disputed', without fee and tax. */
  view(tx: TenantWriteTx): Promise<{ receivedMinor: number; currency: string } | null>;
  /** Starts or changes the monthly collection. The higher budget holds only when `paid`. */
  setBudget(
    db: TenantDb,
    actor: Actor,
    input: { budgetMinor: number; currency: string },
  ): Promise<
    | { ok: true; paid: boolean; chargeMinor: number; paymentUrl: string | null }
    | { ok: false; reason: 'fee_not_set' | 'no_customer' | 'currency' }
  >;
  summary(db: TenantDb): Promise<{
    leftMinor: number;
    feeMinor: number;
    feeBp: number;
    nextChargeOn: string | null;
    nextChargeMinor: number;
  } | null>;
  stop(db: TenantDb, actor: Actor, input: { refundNow: boolean }): Promise<void>;
  /** Settled spending of a managed account's day; the same day again books only the difference. */
  bookSpend(
    tx: TenantWriteTx,
    input: { accountId: string; day: string; spendMinor: number; currency: string },
  ): Promise<void>;
}

export function registerFundsPort(port: FundsPort): void {
  registered = port;
}

export function fundsPort(): FundsPort | null {
  return registered;
}
