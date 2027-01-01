// What the billing functions can be given instead of their defaults (tests, the stand-in).
import type { AuthDb, PlatformApi } from '@erp/db';
import type Stripe from 'stripe';
import type { ErrorReporter } from '../middleware/report.ts';

export interface BillingDeps {
  /** Default: `stripeClient()` (Stripe with STRIPE_SECRET_KEY, else tools/stripe-mock). */
  stripe?: Stripe;
  /** The secret webhook signatures are checked with; default: `stripeWebhookSecret()`. */
  webhookSecret?: string;
  /** Default: `platformApi()` of the process role. */
  platform?: PlatformApi;
  /** The connection for the rows of schema `auth`; default: `authDb()`. */
  db?: AuthDb;
  /** Called when a signup has paid; default: the `onPaid` hook of `hooks.ts`. */
  onPaid?(signupId: string): Promise<void>;
  /**
   * Told when an event's revenue could not be stored, or the period that an invoice paid is not known; default:
   * `reportError`.
   */
  report?: ErrorReporter;
}
