// The names of the track "Tenant payments" (docs/ARCHITECTURE.md, section of that name): a tenant
// takes money from its own customers through its own Stripe account, connected to the platform's.
// Types only. Nothing here knows the provider's SDK: `provider/` turns its objects into these.
import type { Actor, TenantDb, TenantWriteTx } from '@erp/db';

// ---- the contract for callers (a module that takes payments) ----

/**
 * `waiting`: the payer chose a method whose money comes later. `differs`: money came in, but not
 * our sum or not in our currency, and nobody has decided yet.
 */
export type PaymentState =
  | 'started'
  | 'waiting'
  | 'paid'
  | 'expired'
  | 'differs'
  | 'partly_refunded'
  | 'refunded';

/** Of several disputes the one that weighs most: one that is open, then one that was lost. */
export type DisputeState = 'open' | 'won' | 'lost';

/**
 * A payment as callers see it. Amounts are whole minor units: `amountMinor` of `currency` (upper
 * case), what came in and what was given back of `receivedCurrency`. Of a `receivedCurrency` that is
 * not `currency` they are Stripe's own smallest units, as they came: for a currency whose digits
 * differ at Stripe and in `@erp/money` (`adapters/stripe-decimals.ts`: HUF, ISK, UGX and others)
 * `currencyDigits` reads them wrongly by a factor, and `fromStripe` is the way to show them.
 */
export interface PaymentRow {
  id: string;
  /** The key of the `PaymentPurpose` that asked for it. */
  purpose: string;
  /** What is paid for, an id of the purpose's own. */
  referenceId: string;
  amountMinor: number;
  currency: string;
  state: PaymentState;
  /** It stands beside the state and does not change it. */
  dispute: DisputeState | null;
  /** What came in; 0: nothing yet. */
  receivedMinor: number;
  receivedCurrency: string | null;
  /** The provider's total of what was given back, by whomever; it falls when a refund fails. */
  refundedMinor: number;
  accountId: string;
  createdAt: Date;
  /** Since when it counts as paid: our sum came in, or somebody accepted another one. */
  paidAt: Date | null;
}

/** What a module does when its payment moves; each runs in the transaction that stores the event. */
export interface PaymentPurpose {
  key: string;
  /** Our sum came in, or somebody accepted another one (`p.receivedMinor`). */
  paid(tx: TenantWriteTx, p: PaymentRow): Promise<void>;
  /** The payer chose a method that pays later. */
  waiting(tx: TenantWriteTx, p: PaymentRow): Promise<void>;
  /** Over without money. */
  expired(tx: TenantWriteTx, p: PaymentRow): Promise<void>;
  /**
   * `p.refundedMinor` changed by `amountMinor`, whoever gave the money back and in however many
   * refunds; below 0 when a bank returned one.
   */
  refunded(tx: TenantWriteTx, p: PaymentRow, amountMinor: number): Promise<void>;
  /** `p.dispute` changed: the payer's bank asks the money back, or has decided. */
  disputed(tx: TenantWriteTx, p: PaymentRow): Promise<void>;
  /** Money came in, but not the sum that was agreed (`p.receivedMinor`): deliver nothing. */
  differs(tx: TenantWriteTx, p: PaymentRow): Promise<void>;
}

/** The function `definePaymentPurpose`. */
export type DefinePaymentPurpose = (p: PaymentPurpose) => PaymentPurpose;

/** One line of a payment; its price holds the tax. */
export interface PaymentLine {
  name: string;
  quantity: number;
  unitMinor: number;
  kind: 'item' | 'delivery';
}

export interface PreparePaymentInput {
  purpose: string;
  /** An id: up to 100 letters, digits, `.`, `_`, `:` and `-`. It is kept in audit rows. */
  referenceId: string;
  commandId: string;
  currency: string;
  lines: PaymentLine[];
  email: string | null;
  automaticTax: boolean;
  /** Both https, on an active address of the tenant's own sites. */
  successUrl: string;
  cancelUrl: string;
}

/**
 * Why no payment starts, for a sentence before anything is ordered: the tenant takes no payments
 * now, the tenant is restricted or shut for not paying us, or this process cannot make (or no
 * longer make) the address.
 */
export type PreparePaymentRefusal = 'account_not_ready' | 'tenant_restricted' | 'pay_key_missing';

export type PreparedPayment =
  | { ok: true; paymentId: string; payUrl: string }
  | { ok: false; code: PreparePaymentRefusal };

/** The function `preparePayment`: writes the row inside the caller's change and calls nobody. */
export type PreparePayment = (
  tx: TenantWriteTx,
  input: PreparePaymentInput,
) => Promise<PreparedPayment>;

/** The function `forgetPayer`: empties the e-mail address of the payments of one reference. */
export type ForgetPayer = (
  tx: TenantWriteTx,
  of: { purpose: string; referenceId: string },
) => Promise<void>;

export interface RefundPaymentInput {
  paymentId: string;
  amountMinor: number;
  commandId: string;
}

/** The function `refundPayment`. */
export type RefundPayment = (
  db: TenantDb,
  actor: Actor,
  input: RefundPaymentInput,
) => Promise<PaymentRow>;

export interface AcceptPaymentInput {
  paymentId: string;
  commandId: string;
}

/** The function `acceptPayment`: a sum that differs counts as paid from now on. */
export type AcceptPayment = (
  db: TenantDb,
  actor: Actor,
  input: AcceptPaymentInput,
) => Promise<PaymentRow>;

// ---- the tenant's account ----

export type AccountState = 'open' | 'ready' | 'limited' | 'closed';

export interface ProviderAccount {
  accountId: string;
  closed: boolean;
  /** Stripe no longer lets the platform act on the account. */
  revoked: boolean;
  /** Stripe lets it take cards. */
  cardPayments: boolean;
  /** Stripe pays its balance out to the tenant's bank. */
  payouts: boolean;
  stripeCarriesLosses: boolean;
}

// ---- what the provider says of a payment ----

/** Everything the provider knows of one payment at one moment. */
export interface PaymentSnapshot {
  sessionId: string;
  /** Our payment id: `client_reference_id`, and `metadata.erp_payment` of session and intent. */
  paymentRef: string | null;
  session: 'open' | 'complete' | 'expired';
  paid: boolean;
  failed: boolean;
  amountMinor: number;
  currency: string;
  intentId: string | null;
  refunds: ProviderRefund[];
  disputes: ProviderDispute[];
}

export interface ProviderRefund {
  id: string;
  /** Our refund id, `metadata.erp_refund`; null for a refund made by hand at the provider. */
  refundRef: string | null;
  amountMinor: number;
  state: 'pending' | 'succeeded' | 'failed';
}

export interface ProviderDispute {
  id: string;
  state: DisputeState;
  /** Until when it can be answered at the provider; null when the provider names no time. */
  dueBy: Date | null;
}

/** A verified event: ids and type only, never its payload. */
export interface ProviderEvent {
  id: string;
  type: string;
  accountId: string | null;
  livemode: boolean;
  about: {
    kind: 'session' | 'intent' | 'account' | 'other';
    id: string | null;
    paymentRef: string | null;
  };
}
