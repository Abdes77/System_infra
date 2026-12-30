// The payment provider of tenant payments: the only door of the product to Stripe for connected
// accounts. `paymentProvider()` is made anew for every request or job run, because it carries the
// time that request or run has for the provider.
import { connectConfig, connectKey } from '../config.ts';
import type { PaymentSnapshot, ProviderAccount, ProviderEvent, ProviderRefund } from '../types.ts';
import { stripeProvider } from './stripe.ts';

/** What a stored payment holds; the request to Stripe is made of nothing else. */
export interface CheckoutInput {
  /** Our payment id, also the idempotency key. */
  paymentId: string;
  accountId: string;
  /** Upper case, as our rows hold it. */
  currency: string;
  lines: { name: string; quantity: number; unitMinor: number }[];
  email: string | null;
  automaticTax: boolean;
  successUrl: string;
  cancelUrl: string;
  expiresAt: Date;
}

/** Every method fails with a `PaymentProviderError` (../errors.ts) and with nothing else. */
export interface PaymentProvider {
  readonly livemode: boolean;
  createAccount(i: {
    tenantId: string;
    email: string;
    name: string;
    country: string;
    /** The idempotency key. */
    key: string;
  }): Promise<ProviderAccount>;
  /** `revoked` instead of an error when Stripe says the platform may not act on the account. */
  readAccount(accountId: string): Promise<ProviderAccount>;
  /** Stripe's page where the account's owner fills in what is missing; its address works once. */
  accountPage(i: {
    accountId: string;
    returnUrl: string;
    refreshUrl: string;
  }): Promise<{ url: string }>;
  /** The same payment gives the same page for as long as Stripe keeps the key (24 hours). */
  openCheckout(i: CheckoutInput): Promise<{ sessionId: string; url: string }>;
  readPayment(i: { accountId: string; sessionId: string }): Promise<PaymentSnapshot>;
  paymentOfIntent(i: {
    accountId: string;
    intentId: string;
  }): Promise<{ paymentRef: string | null; sessionId: string | null }>;
  /** `refundId`, our own, is the idempotency key. */
  createRefund(i: {
    accountId: string;
    intentId: string;
    refundId: string;
    paymentId: string;
    amountMinor: number;
  }): Promise<ProviderRefund>;
  verifyEvent(request: Request): Promise<ProviderEvent>;
}

/** A request of a person or of Stripe. */
const REQUEST_LIMITS = { budgetMs: 20_000, requestMs: 8_000, maxNetworkRetries: 2 };
/** A job, which names its own budget: it is run again anyway, so nothing is repeated here. */
const JOB_LIMITS = { requestMs: 4_000, maxNetworkRetries: 0 };

let override: PaymentProvider | null | undefined;

/**
 * The provider of this process, null when it is not configured. Its calls together end within
 * `budgetMs` of the first one, whatever hangs. A job gives a budget; without one it is that of a
 * request.
 */
export function paymentProvider(o: { budgetMs?: number } = {}): PaymentProvider | null {
  if (override !== undefined) return override;
  const config = connectConfig();
  if (config === null) return null;
  const limits =
    o.budgetMs === undefined ? REQUEST_LIMITS : { ...JOB_LIMITS, budgetMs: o.budgetMs };
  return stripeProvider({
    ...limits,
    livemode: config.livemode,
    key: config.mode === 'stripe' ? connectKey() : null,
  });
}

/**
 * Test seam: the given provider, or null for "not configured", wins over the environment;
 * undefined takes it away. Refused unless APP_ENV is `test`.
 */
export function setPaymentProviderForTests(p: PaymentProvider | null | undefined): void {
  if ((process.env.APP_ENV ?? '').trim().toLowerCase() !== 'test') {
    throw new Error('setPaymentProviderForTests: only with APP_ENV=test');
  }
  override = p;
}
