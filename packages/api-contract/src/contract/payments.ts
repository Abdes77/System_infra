// `payments`: a tenant takes money from its own customers through its own Stripe account
// (docs/ARCHITECTURE.md, "Tenant payments (track TWS9)"; autobuild/SPEC.md Q45.902; step
// TWS9S03). Feature `payments.tenant`, grant `customize`; `refund` (Q45.907; step TWS9S07) has the
// feature `core`, because switching payments off stops new ones only, and customers who paid
// before may still be owed money. For the same reason it is lock-exempt: it answers while the
// workspace is read-only or shut for not paying us (Q45.909). No answer holds an account id.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const admin = { feature: 'payments.tenant', scope: 'tenant', grant: 'customize' } as const;

/**
 * What the tenant's account may do. `none`: there never was one; `open`: Stripe still asks for
 * something; `ready`: it takes cards; `limited`: it did and no longer does, or Stripe no longer
 * lets the platform act on it; `closed`: disconnected.
 */
export const paymentAccountStateSchema = z.enum(['none', 'open', 'ready', 'limited', 'closed']);

export const paymentAccountSchema = z.object({
  /** False when this deployment has no key for tenant payments: nothing can be connected here. */
  configured: z.boolean(),
  /** The deployment works with Stripe's test mode: no real money moves. */
  testMode: z.boolean(),
  state: paymentAccountStateSchema,
  /** When the state was last stored (ISO 8601 UTC); null for `none`. */
  updatedAt: z.string().nullable(),
});

/**
 * `waiting`: the payer chose a method whose money comes later; `differs`: money came in, but not
 * our sum or not in our currency, and nobody has decided yet.
 */
export const paymentStateSchema = z.enum([
  'started',
  'waiting',
  'paid',
  'expired',
  'differs',
  'partly_refunded',
  'refunded',
]);

/** What the payer's bank does about a payment, beside its state. */
export const paymentDisputeSchema = z.enum(['open', 'won', 'lost']);

/**
 * Amounts are whole minor units. When `receivedCurrency` is not `currency`, `receivedMinor`,
 * `refundedMinor` and the `amountMinor` given to `refund` count in Stripe's own smallest unit of that
 * currency, which for some (HUF, ISK, UGX and others) is not the minor unit of `@erp/money`.
 */
export const refundedPaymentSchema = z.object({
  paymentId: z.string(),
  state: paymentStateSchema,
  dispute: paymentDisputeSchema.nullable(),
  /** What was asked for, in `currency`. */
  amountMinor: z.number(),
  currency: z.string(),
  /** What came in, in `receivedCurrency`; 0 and null while nothing did. */
  receivedMinor: z.number(),
  receivedCurrency: z.string().nullable(),
  /**
   * What was given back so far of it, by Stripe's own total: here or by hand in Stripe, and also what
   * a bank still works on. It falls again when a refund fails.
   */
  refundedMinor: z.number(),
});

export const payments = {
  account: {
    /** The state as it is stored; Stripe is not asked. Also answers a support session. */
    get: procedure({ ...admin, effect: 'read' }).output(paymentAccountSchema),
    /**
     * Makes the tenant's account at Stripe, or takes up the one it has, and answers the address of
     * Stripe's page where its owner fills in what is missing. The address works once. `country`
     * (ISO 3166-1, two capital letters) counts for a new account only; Stripe never changes it
     * later. `SIGNIN_REQUIRED` reason `fresh` for a sign-in older than 15 minutes; `FORBIDDEN` for a
     * support session; `CONFLICT` reason `payments_connected` when the account is ready, or
     * `payments_account_changed` when it was replaced meanwhile; `VALIDATION` path `account`:
     * `payments_not_configured`, `payments_account_revoked` (disconnect, then connect),
     * `payments_liability` (Stripe did not take over the losses), `payments_provider_refused` and
     * `payments_provider_unavailable`, the last two with Stripe's code in `message`.
     */
    connect: procedure({ ...admin, effect: 'change' })
      .input(z.object({ country: z.string().regex(/^[A-Z]{2}$/) }))
      .output(z.object({ state: paymentAccountStateSchema, url: z.string() })),
    /**
     * Ends the use of the account; the account itself stays the tenant's own at Stripe. Payments
     * under way are still worked off. Without an account, or with a closed one, nothing changes.
     * `FORBIDDEN` for a support session; `CONFLICT` reason `payments_account_changed` when the
     * account was replaced meanwhile. Answers as `get`.
     */
    disconnect: procedure({ ...admin, effect: 'change' }).output(paymentAccountSchema),
  },
  /**
   * Gives a payment back, wholly or in part, in the currency that came in; also one that `differs`.
   * `commandId` is one refund, whenever and however often
   * it is sent. The answer is the payment as it is now: when Stripe's answer is late, the refund
   * is made or refused later by a job and `refundedMinor` does not count it yet. `NOT_FOUND` for a
   * payment that is not the tenant's; `SIGNIN_REQUIRED` reason `fresh` for a sign-in older than 15
   * minutes; `FORBIDDEN` for a support session. `VALIDATION`: path `payment`: `payment_not_paid`,
   * `payment_disputed` (the bank decides), `account_closed` (the platform may no longer act on the
   * Stripe account; Stripe itself shows what was given back, and gives more), `payments_not_configured`,
   * `payments_provider_unavailable` (nothing happened; ask again), `refund_refused` (no money
   * left), the last two with Stripe's code in `message` when there is one; path `amountMinor`:
   * `invalid_amount`, `refund_too_large`; path `commandId`: `key_reused`.
   */
  refund: procedure({
    ...{ feature: 'core', scope: 'tenant', grant: 'customize', effect: 'change' },
    lockExempt: true,
  })
    .input(
      z.object({
        paymentId: z.string().uuid(),
        amountMinor: z.number(),
        commandId: z.string().uuid(),
      }),
    )
    .output(refundedPaymentSchema),
};
