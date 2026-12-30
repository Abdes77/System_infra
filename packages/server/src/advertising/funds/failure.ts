/** Why a try failed, and when the next one is planned (track TADY, Q41.517, contract section 6). */
import Stripe from 'stripe';
import { DAY_MS } from './amounts.ts';
import type { ChargeErrorCode, ChargeRow } from './charges.ts';
import { NotChargeable } from './invoice.ts';

/** The bank wants the customer to confirm the payment (https://docs.stripe.com/error-codes). */
const ACTION_CODES: ReadonlySet<string | undefined> = new Set([
  'invoice_payment_intent_requires_action',
  'authentication_required',
]);
const ADDRESS_CODES: ReadonlySet<string | undefined> = new Set([
  'customer_tax_location_invalid',
  'invalid_tax_location',
]);

/**
 * Whether the error is an end of the try: Stripe refused, did not answer, or there is nobody to
 * charge. Any other error is a fault of ours and is thrown on.
 */
export const isFailure = (error: unknown): error is Error =>
  error instanceof Stripe.errors.StripeError || error instanceof NotChargeable;

/** The code the charge stores; `stripe` for every trouble the tenant can do nothing about. */
export function chargeErrorOf(error: unknown): ChargeErrorCode {
  if (!(error instanceof Stripe.errors.StripeError)) return 'stripe';
  const { code, param } = error;
  if (ACTION_CODES.has(code)) return 'action_needed';
  if (error instanceof Stripe.errors.StripeCardError) {
    return error.decline_code === 'authentication_required' ? 'action_needed' : 'card_declined';
  }
  if (ADDRESS_CODES.has(code)) return 'tax_location';
  // The card was taken away after it was looked up.
  if (code === 'resource_missing' && param === 'payment_method') return 'no_card';
  return 'stripe';
}

/** Days after the charge was made. */
const AFTER_MADE = [0, 1, 3];
/** Days from the first day of the month the renewal is for. */
const AROUND_MONTH = [-5, -3, -1, 1];

/** The next planned try after `now`, or null when the plan has ended. */
export function nextTry(
  { purpose, createdAt, throughMonth }: Pick<ChargeRow, 'purpose' | 'createdAt' | 'throughMonth'>,
  now: Date,
): Date | null {
  const isRenewal = purpose === 'renewal';
  const from = isRenewal ? Date.parse(`${throughMonth}-01T00:00:00Z`) : createdAt.getTime();
  const next = (isRenewal ? AROUND_MONTH : AFTER_MADE)
    .map((days) => from + days * DAY_MS)
    .find((at) => at > now.getTime());
  return next === undefined ? null : new Date(next);
}
