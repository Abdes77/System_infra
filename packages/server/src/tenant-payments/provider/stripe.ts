// The provider on the Stripe SDK (Accounts v2, direct charges on Stripe's own Checkout page).
// Every call about a payment names the tenant's account in `Stripe-Account`; the calls about an
// account itself name it in the path or the body, as Accounts v2 wants it. No fee for the platform
// is ever sent. What Stripe answers is turned into the plain types of ../types.ts here, and its
// errors into `PaymentProviderError`; neither goes further.
import Stripe from 'stripe';
import { STRIPE_MOCK_URL } from '../../billing/stripe.ts';
import { verifiedEvent, WebhookError } from '../../billing/webhook.ts';
import { connectWebhookSecret } from '../config.ts';
import { PaymentProviderError } from '../errors.ts';
import type {
  PaymentSnapshot,
  ProviderAccount,
  ProviderDispute,
  ProviderEvent,
  ProviderRefund,
} from '../types.ts';
import type { CheckoutInput, PaymentProvider } from './index.ts';
import {
  type Attempts,
  BudgetHttpClient,
  GateHttpClient,
  PLACEHOLDER_KEY,
  provesNothingDone,
  TimeBudget,
  within,
} from './transport.ts';

export interface StripeProviderOptions {
  /** The platform's key; null: the stand-in at STRIPE_MOCK_URL. */
  key: string | null;
  livemode: boolean;
  /** All calls of the object together. */
  budgetMs: number;
  /** One request. */
  requestMs: number;
  maxNetworkRetries: number;
}

const { StripeError, StripeConnectionError } = Stripe.errors;

// ---- errors ----

/** The code of an error of the SDK, and what it proves. `unclear`: see `Attempts`. */
function sdkError(
  error: InstanceType<typeof StripeError>,
  operation: string,
  unclear: boolean,
): PaymentProviderError {
  const status = error.statusCode;
  if (status === undefined) {
    const { code } = (error.detail ?? {}) as { code?: unknown };
    const timedOut = code === Stripe.HttpClient.TIMEOUT_ERROR_CODE;
    const none = error instanceof StripeConnectionError;
    const ours = none ? (timedOut ? 'timeout' : 'connection') : 'bad_answer';
    return new PaymentProviderError('unavailable', ours, operation);
  }
  const code = error.code || `http_${status}`;
  if (status >= 500 && error.headers?.['idempotent-replayed'] === 'true') {
    return new PaymentProviderError('unavailable', 'replayed_failure', operation);
  }
  // A key that was used with other parameters: the request it was used for may have worked.
  const conflict = error.rawType === 'idempotency_error';
  const refused = provesNothingDone(status) && !unclear && !conflict;
  return new PaymentProviderError(
    refused ? 'refused' : 'unavailable',
    isRevoked(error) ? 'account_revoked' : conflict && !error.code ? 'idempotency_error' : code,
    operation,
  );
}

const isRevoked = (error: unknown): boolean =>
  error instanceof StripeError && error.statusCode === 403 && error.code === 'account_invalid';

const invalid = (operation: string) =>
  new PaymentProviderError('refused', 'invalid_input', operation);
const badAnswer = (operation: string) =>
  new PaymentProviderError('unavailable', 'bad_answer', operation);

// ---- what goes out ----

/**
 * The ids a request is about. An empty one must not pass: the SDK leaves out an empty
 * `Stripe-Account`, and the request would be about the platform's own account; it answers an
 * empty idempotency key with a random one, and the money would move twice.
 */
function checkIds(
  operation: string,
  ids: { account?: string; object?: string; keys?: string[] },
): void {
  const { account, object, keys = [] } = ids;
  const sound =
    (account === undefined || /^acct_\w+$/.test(account)) &&
    (object === undefined || /^\w+$/.test(object)) &&
    keys.every((key) => /^[\x21-\x7e]{1,255}$/.test(key));
  if (!sound) throw invalid(operation);
}

/** The Checkout request of a payment: a pure function of it, to the last byte. */
function checkoutParams(i: CheckoutInput): Stripe.Checkout.SessionCreateParams {
  const metadata = { erp_payment: i.paymentId };
  return {
    mode: 'payment',
    client_reference_id: i.paymentId,
    metadata,
    payment_intent_data: { metadata },
    // The payer pays in our currency: another one would never equal our amount.
    adaptive_pricing: { enabled: false },
    line_items: i.lines.map((line) => ({
      quantity: line.quantity,
      price_data: {
        currency: i.currency.toLowerCase(),
        unit_amount: line.unitMinor,
        product_data: { name: line.name },
        // Inside the price in every country, so that Stripe's total is ours. Sent without
        // Stripe Tax too: left out, the setting of the account's own dashboard decides.
        tax_behavior: 'inclusive' as const,
      },
    })),
    ...(i.automaticTax ? { automatic_tax: { enabled: true } } : {}),
    ...(i.email ? { customer_email: i.email } : {}),
    success_url: i.successUrl,
    cancel_url: i.cancelUrl,
    expires_at: Math.floor(i.expiresAt.getTime() / 1000),
  };
}

// ---- what comes back ----

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * The first of `claims` that can be an id of ours. The account's owner can write anything into
 * these places by hand; a text that is no id goes no further.
 */
function ownRef(...claims: (string | null | undefined)[]): string | null {
  return claims.find((claim) => claim && UUID.test(claim)) ?? null;
}

const idOf = (value: string | { id: string } | null | undefined): string | null =>
  (typeof value === 'string' ? value : value?.id) || null;

function accountOf(account: Stripe.V2.Core.Account, operation: string): ProviderAccount {
  if (!account.id) throw badAnswer(operation);
  const capabilities = account.configuration?.merchant?.capabilities;
  return {
    accountId: account.id,
    closed: account.closed === true,
    revoked: false,
    cardPayments: capabilities?.card_payments?.status === 'active',
    // Stripe has no parameter that asks for it; it comes with the configuration `merchant`.
    payouts: capabilities?.stripe_balance?.payouts?.status === 'active',
    stripeCarriesLosses: account.defaults?.responsibilities?.losses_collector === 'stripe',
  };
}

function refundOf(refund: Stripe.Refund, operation: string): ProviderRefund {
  if (!refund.id || !Number.isSafeInteger(refund.amount)) throw badAnswer(operation);
  const { status } = refund;
  return {
    id: refund.id,
    refundRef: ownRef(refund.metadata?.erp_refund),
    amountMinor: refund.amount,
    state:
      status === 'succeeded'
        ? 'succeeded'
        : status === 'failed' || status === 'canceled'
          ? 'failed'
          : 'pending',
  };
}

/** A dispute that took the money back or may; an inquiry or a prevented one did not. */
function disputeOf(dispute: Stripe.Dispute): ProviderDispute | null {
  const { id, status, evidence_details: evidence } = dispute;
  if (status.startsWith('warning_') || status === 'prevented') return null;
  const state = status === 'won' ? 'won' : status === 'lost' ? 'lost' : 'open';
  const due = evidence?.due_by;
  // Stripe says 0 where the bank takes no answer.
  const dueBy = Number.isSafeInteger(due) && Number(due) > 0 ? new Date(Number(due) * 1000) : null;
  return { id, state, dueBy };
}

const SESSION_STATES = ['open', 'complete', 'expired'] as const;

/** Whom an event is about; of its object only ids are read. */
function aboutOf(event: Stripe.Event): ProviderEvent['about'] {
  const object = event.data?.object as unknown as {
    object?: string;
    id?: string;
    client_reference_id?: string | null;
    payment_intent?: string | { id: string } | null;
    metadata?: Record<string, string> | null;
  };
  const paymentRef = ownRef(object?.client_reference_id, object?.metadata?.erp_payment);
  const id = object?.id ?? null;
  if (object?.object === 'checkout.session') return { kind: 'session', id, paymentRef };
  if (object?.object === 'payment_intent') return { kind: 'intent', id, paymentRef };
  // `account.application.deauthorized` shows the platform's application, not the account.
  if (event.type.startsWith('account.')) {
    return { kind: 'account', id: event.account ?? null, paymentRef: null };
  }
  const intent = idOf(object?.payment_intent);
  if (intent) return { kind: 'intent', id: intent, paymentRef };
  return { kind: 'other', id, paymentRef };
}

// ---- the provider ----

/** The stand-in's address (tools/stripe-mock). */
const standinUrl = () => new URL(process.env.STRIPE_MOCK_URL || STRIPE_MOCK_URL);

export function stripeProvider(options: StripeProviderOptions): PaymentProvider {
  const { key, livemode, requestMs, maxNetworkRetries } = options;
  const budget = new TimeBudget(options.budgetMs);

  function client(attempts: Attempts): Stripe {
    const inner = key === null ? Stripe.createNodeHttpClient() : new GateHttpClient(key);
    const url = key === null ? standinUrl() : null;
    const protocol = url?.protocol === 'http:' ? 'http' : 'https';
    return new Stripe(PLACEHOLDER_KEY, {
      httpClient: new BudgetHttpClient(inner, { budget, requestMs, attempts }),
      maxNetworkRetries,
      timeout: requestMs,
      telemetry: false,
      ...(url
        ? { protocol, host: url.hostname, port: url.port || (protocol === 'http' ? 80 : 443) }
        : {}),
    });
  }

  /**
   * One operation: ends when the budget does, and fails with a `PaymentProviderError` only.
   * `changes`: after a request without a clear answer a refusal of the next try proves nothing.
   */
  async function run<T>(
    operation: string,
    changes: boolean,
    work: (stripe: Stripe) => Promise<T>,
  ): Promise<T> {
    const spent = () => new PaymentProviderError('unavailable', 'budget_spent', operation);
    const left = budget.left();
    if (left === 0) throw spent();
    const attempts: Attempts = { unclear: false };
    try {
      return await within((async () => work(client(attempts)))(), left, spent);
    } catch (error) {
      if (error instanceof PaymentProviderError) throw error;
      if (!(error instanceof StripeError)) throw badAnswer(operation);
      if (error instanceof StripeConnectionError && budget.left() === 0) throw spent();
      throw sdkError(error, operation, changes && attempts.unclear);
    }
  }

  /** An address of Stripe a person is sent to: https, or a page of the stand-in. */
  function pageAddress(address: unknown, operation: string): string {
    const url = typeof address === 'string' ? URL.parse(address) : null;
    const standin =
      key === null &&
      url?.protocol === 'http:' &&
      (/^(127\.0\.0\.1|\[::1\]|(.+\.)?localhost)$/.test(url.hostname) ||
        url.host === standinUrl().host);
    // Stripe did act, so this is no `refused`.
    if (url === null || !(url.protocol === 'https:' || standin)) throw badAnswer(operation);
    return address as string;
  }

  return {
    livemode,

    createAccount: (i) =>
      run('createAccount', true, async (stripe) => {
        checkIds('createAccount', { keys: [i.key, i.tenantId] });
        const account = await stripe.v2.core.accounts.create(
          {
            contact_email: i.email,
            display_name: i.name,
            dashboard: 'full',
            defaults: {
              responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' },
            },
            configuration: {
              merchant: { capabilities: { card_payments: { requested: true } } },
            },
            identity: { country: i.country },
            metadata: { erp_tenant: i.tenantId },
            include: ['configuration.merchant', 'defaults'],
          },
          { idempotencyKey: i.key },
        );
        return accountOf(account, 'createAccount');
      }),

    readAccount: (accountId) =>
      run('readAccount', false, async (stripe) => {
        checkIds('readAccount', { account: accountId });
        try {
          const account = await stripe.v2.core.accounts.retrieve(accountId, {
            include: ['configuration.merchant', 'defaults'],
          });
          return accountOf(account, 'readAccount');
        } catch (error) {
          if (!isRevoked(error)) throw error;
          return {
            accountId,
            closed: false,
            revoked: true,
            cardPayments: false,
            payouts: false,
            stripeCarriesLosses: false,
          };
        }
      }),

    accountPage: (i) =>
      run('accountPage', true, async (stripe) => {
        checkIds('accountPage', { account: i.accountId });
        // Always onboarding: Stripe refuses `account_update` for an account with its dashboard.
        const link = await stripe.v2.core.accountLinks.create({
          account: i.accountId,
          use_case: {
            type: 'account_onboarding',
            account_onboarding: {
              refresh_url: i.refreshUrl,
              return_url: i.returnUrl,
            },
          },
        });
        return { url: pageAddress(link.url, 'accountPage') };
      }),

    openCheckout: (i) =>
      run('openCheckout', true, async (stripe) => {
        checkIds('openCheckout', { account: i.accountId, keys: [i.paymentId] });
        const session = await stripe.checkout.sessions.create(checkoutParams(i), {
          stripeAccount: i.accountId,
          idempotencyKey: i.paymentId,
        });
        if (!session.id) throw badAnswer('openCheckout');
        return { sessionId: session.id, url: pageAddress(session.url, 'openCheckout') };
      }),

    readPayment: ({ accountId, sessionId }) =>
      run('readPayment', false, async (stripe): Promise<PaymentSnapshot> => {
        checkIds('readPayment', { account: accountId, object: sessionId });
        const on = { stripeAccount: accountId };
        const session = await stripe.checkout.sessions.retrieve(sessionId, {}, on);
        const { amount_total: amountMinor, currency } = session;
        const status = SESSION_STATES.find((state) => state === session.status);
        if (!session.id || !status || !currency || !Number.isSafeInteger(amountMinor)) {
          throw badAnswer('readPayment');
        }
        const intentId = idOf(session.payment_intent);
        const paid = session.payment_status === 'paid';
        const refunds: ProviderRefund[] = [];
        const disputes: ProviderDispute[] = [];
        let failed = false;
        if (intentId !== null) {
          if (status === 'complete' && !paid) {
            const intent = await stripe.paymentIntents.retrieve(intentId, {}, on);
            failed = intent.status === 'canceled' || intent.status === 'requires_payment_method';
          }
          const of = { payment_intent: intentId, limit: 100 };
          for await (const refund of stripe.refunds.list(of, on)) {
            refunds.push(refundOf(refund, 'readPayment'));
          }
          for await (const dispute of stripe.disputes.list(of, on)) {
            const known = disputeOf(dispute);
            if (known) disputes.push(known);
          }
        }
        return {
          sessionId: session.id,
          paymentRef: ownRef(session.client_reference_id, session.metadata?.erp_payment),
          session: status,
          paid,
          failed,
          amountMinor: amountMinor as number,
          currency: currency.toUpperCase(),
          intentId,
          refunds,
          disputes,
        };
      }),

    paymentOfIntent: ({ accountId, intentId }) =>
      run('paymentOfIntent', false, async (stripe) => {
        checkIds('paymentOfIntent', { account: accountId, object: intentId });
        const on = { stripeAccount: accountId };
        const intent = await stripe.paymentIntents.retrieve(intentId, {}, on);
        const sessions = await stripe.checkout.sessions.list(
          { payment_intent: intentId, limit: 1 },
          on,
        );
        const session = sessions.data[0];
        return {
          paymentRef: ownRef(intent.metadata?.erp_payment, session?.client_reference_id),
          sessionId: session?.id ?? null,
        };
      }),

    createRefund: (i) =>
      run('createRefund', true, async (stripe) => {
        checkIds('createRefund', {
          account: i.accountId,
          object: i.intentId,
          keys: [i.refundId, i.paymentId],
        });
        // Without an amount Stripe would give everything back.
        if (!Number.isSafeInteger(i.amountMinor) || i.amountMinor < 1) {
          throw invalid('createRefund');
        }
        const refund = await stripe.refunds.create(
          {
            payment_intent: i.intentId,
            amount: i.amountMinor,
            metadata: { erp_refund: i.refundId, erp_payment: i.paymentId },
          },
          { stripeAccount: i.accountId, idempotencyKey: i.refundId },
        );
        return refundOf(refund, 'createRefund');
      }),

    verifyEvent: (request) =>
      run('verifyEvent', false, async (stripe) => {
        const webhookSecret = connectWebhookSecret();
        // `verifiedEvent` without a secret would take the one of our own billing.
        if (webhookSecret === null) {
          throw new PaymentProviderError('not_configured', 'webhook_secret_missing', 'verifyEvent');
        }
        let event: Stripe.Event;
        try {
          event = await verifiedEvent(request, { stripe, webhookSecret });
        } catch (error) {
          if (!(error instanceof WebhookError)) {
            throw new PaymentProviderError('unavailable', 'connection', 'verifyEvent');
          }
          const missing = !request.headers.get('stripe-signature');
          const code = missing ? 'missing_signature' : 'invalid_signature';
          throw new PaymentProviderError('refused', code, 'verifyEvent');
        }
        return {
          id: event.id,
          type: event.type,
          accountId: event.account ?? null,
          livemode: event.livemode === true,
          about: aboutOf(event),
        };
      }),
  };
}
