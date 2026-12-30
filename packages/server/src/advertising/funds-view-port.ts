// The second port of the money (TADY): what a budget costs before anybody pays, and the charge that never
// takes more than the person was shown (Q41.1130, design part 41). `funds-port.ts` stays word for word as
// TADY has it. The function that starts the server and the worker registers the port, not an import; until
// then `fundsView` answers null, and no managed money is quoted or charged.
import type { Actor, TenantDb } from '@erp/db';

/** The budget of a month, without fee and tax, in whole minor units. */
export interface FundsBudget {
  budgetMinor: number;
  currency: string;
}
export type FundsRefusal = 'fee_not_set' | 'no_customer' | 'currency';

/** The tax and what it makes of the total: both known, or neither and why. */
export type FundsTax =
  | { taxMinor: number; taxUnknown: null; totalMinor: number }
  | { taxMinor: null; taxUnknown: 'no_address' | 'provider_silent'; totalMinor: null };

export type FundsQuote =
  | ({
      ok: true;
      /** `none`: nothing would be charged, and all four amounts are 0. */
      kind: 'first' | 'raise' | 'none';
      /** What would be charged now, less what is left over; not a whole month's. */
      mediaMinor: number;
      feeMinor: number;
      feeBp: number;
      /** The one asked for. */
      currency: string;
      /** `totalMinor` is media, fee and tax together. It comes back as `maxTotalMinor`. */
    } & FundsTax)
  | { ok: false; reason: FundsRefusal };

export type FundsCharge =
  | {
      ok: true;
      /** The budget holds: its charge is paid, or nothing had to be charged. */
      paid: boolean;
      /** What this budget asks for, the tax in it as soon as `taxMinor` is known; 0: nothing. */
      chargeMinor: number;
      /** Null: nobody can say yet; it comes on top. 0 where nothing is asked for. */
      taxMinor: number | null;
      /** Where a person pays. Null: nothing is left to pay, or there is no page. */
      paymentUrl: string | null;
    }
  | { ok: false; reason: FundsRefusal }
  /** The finished invoice came to more than `maxTotalMinor`: it is void and nothing was charged. */
  | { ok: false; reason: 'total_changed'; totalMinor: number };

export interface OpenCharge {
  /** What is to be paid, the tax in it as soon as `taxMinor` is known. */
  amountMinor: number;
  /** Null: nobody can say yet; it comes on top. */
  taxMinor: number | null;
  currency: string;
  /** A code: why it is still open. Null: nothing went wrong, it only waits. */
  because: string | null;
  /** Whoever has it can see and pay the invoice: for an admin's eyes, never in a log, an event or a need. */
  paymentUrl: string | null;
}

/** TADY gives it, TADS takes it. No method is called inside a transaction: each may ask the payment service. */
export interface FundsViewPort {
  /**
   * What `setBudgetUpTo` would charge now, worked out by the very function that charges; the tax from the
   * payment service's preview. It stores, voids and charges nothing.
   */
  quote(db: TenantDb, input: FundsBudget): Promise<FundsQuote>;
  /**
   * As `setBudget` of `FundsPort`, but no more is ever taken than `maxTotalMinor`, the total with tax that
   * the person was shown, in `currency`: the finished invoice is compared with it before it is paid, and a
   * higher one is void (`total_changed`). Null: no total was shown, so the saved card is not used and the
   * answer is the payment page. 0: nothing may be charged, as for a lower budget.
   *
   * It is kept with the charge and holds for every later try of it, null too, until a person calls again: then
   * that call's own holds. The same call again tries the same charge again and makes no second one.
   */
  setBudgetUpTo(
    db: TenantDb,
    actor: Actor,
    input: FundsBudget & { maxTotalMinor: number | null },
  ): Promise<FundsCharge>;
  /** The charge that is asked for and not paid. Null: there is none. */
  openCharge(db: TenantDb): Promise<OpenCharge | null>;
}

let registered: FundsViewPort | null = null;

/** Throws when there is one already. The answer takes this one away again. */
export function registerFundsView(port: FundsViewPort): () => void {
  if (registered !== null) throw new Error('registerFundsView: there is one already');
  registered = port;
  return () => {
    if (registered === port) registered = null;
  };
}

/** Null: nobody can say what a budget costs, and nothing managed may be charged. */
export function fundsView(): FundsViewPort | null {
  return registered;
}
