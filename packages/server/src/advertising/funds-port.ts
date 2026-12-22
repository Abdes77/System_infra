// The port between the money (TADY) and the server core (TADS): Q41.1102, design part 41, 14.8.
// TADY's Q41.523 writes this same file; when both are merged one copy stays. The port is registered
// by the function that starts the server and the worker, not on import; until then `fundsPort`
// answers null and managed accounts have no money.
import type { Actor, TenantDb, TenantWriteTx } from '@erp/db';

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

let registered: FundsPort | null = null;

export function registerFundsPort(port: FundsPort): void {
  registered = port;
}

export function fundsPort(): FundsPort | null {
  return registered;
}
