// The names of the track "Tenant payments" (docs/ARCHITECTURE.md, section of that name): a tenant
// takes money from its own customers through its own Stripe account, connected to the platform's.
// Types only. Nothing here knows the provider's SDK: `provider/` turns its objects into these.
import type { Actor, TenantDb, TenantWriteTx } from '@erp/db';

// ---- the contract for callers (a module that takes payments) ----

export type PaymentState =
  | 'started'
  | 'paid'
  | 'expired'
  | 'refunded'
  | 'partly_refunded'
  | 'disputed';

/** A payment as callers see it. Amounts are whole minor units of `currency` (upper case). */
export interface PaymentRow {
  id: string;
  /** The key of the `PaymentPurpose` that asked for it. */
  purpose: string;
  /** What is paid for, an id of the purpose's own. */
  referenceId: string;
  amountMinor: number;
  currency: string;
  state: PaymentState;
  refundedMinor: number;
  accountId: string;
  createdAt: Date;
  paidAt: Date | null;
}

/** What a module does when its payment moves; each runs in the transaction that stores the event. */
export interface PaymentPurpose {
  key: string;
  paid(tx: TenantWriteTx, p: PaymentRow): Promise<void>;
  expired(tx: TenantWriteTx, p: PaymentRow): Promise<void>;
  refunded(tx: TenantWriteTx, p: PaymentRow, amountMinor: number): Promise<void>;
}

/** The function `definePaymentPurpose`. */
export type DefinePaymentPurpose = (p: PaymentPurpose) => PaymentPurpose;

export interface PreparePaymentInput {
  purpose: string;
  referenceId: string;
  commandId: string;
  currency: string;
  lines: { name: string; quantity: number; unitMinor: number }[];
  email: string | null;
  automaticTax: boolean;
  successUrl: string;
  cancelUrl: string;
}

/** The function `preparePayment`: writes the row inside the caller's change and calls nobody. */
export type PreparePayment = (
  tx: TenantWriteTx,
  input: PreparePaymentInput,
) => Promise<{ paymentId: string; payUrl: string }>;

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
  state: 'open' | 'won' | 'lost';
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
