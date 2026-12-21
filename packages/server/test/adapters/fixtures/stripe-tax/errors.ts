// Stripe error answers the tests serve through the file fake of the gate: the `{ error }` body of
// Stripe's API (the raw error the installed SDK, stripe 23.2.0, reads in `Error.d.ts`). Written from
// the SDK and Stripe's documented error shape, not recorded live. The messages quote what a real one
// may hold (an address, a key fragment, an account), which a failure detail must never repeat.

export interface StripeErrorBody {
  error: { type: string; code?: string; param?: string; message: string; doc_url?: string };
}

/** 400: Stripe cannot place the buyer's address. */
export const ADDRESS_INVALID = {
  error: {
    type: 'invalid_request_error',
    code: 'customer_tax_location_invalid',
    param: 'customer_details[address]',
    message:
      "We could not determine the customer's tax location from 100 Invented Way, Bayside Harbor 00000.",
    doc_url: 'https://stripe.com/docs/error-codes/customer-tax-location-invalid',
  },
} satisfies StripeErrorBody;

/** 400: Stripe Tax is not active on the connected account. */
export const TAX_INACTIVE = {
  error: {
    type: 'invalid_request_error',
    code: 'stripe_tax_inactive',
    message: 'Stripe Tax has not been activated on the account acct_fakeWestCoast01.',
  },
} satisfies StripeErrorBody;

/** 400 without a code: a tax date outside the window Stripe accepts. */
export const TAX_DATE_OUT_OF_RANGE = {
  error: {
    type: 'invalid_request_error',
    param: 'tax_date',
    message: 'tax_date must be within the last 31 days or the next 31 days.',
  },
} satisfies StripeErrorBody;

/** 401: the key is wrong. */
export const AUTHENTICATION_FAILED = {
  error: { type: 'invalid_request_error', message: 'Invalid API Key provided: sk_test_****1234' },
} satisfies StripeErrorBody;

/** 429: too many requests. */
export const RATE_LIMITED = {
  error: {
    type: 'invalid_request_error',
    code: 'rate_limit',
    message: 'Too many requests hit the API too quickly.',
  },
} satisfies StripeErrorBody;

/** 503: Stripe is down. */
export const SERVICE_UNAVAILABLE = {
  error: { type: 'api_error', message: 'An unknown error occurred on our side.' },
} satisfies StripeErrorBody;

/** 404: an unknown path or object. */
export const NOT_FOUND = {
  error: {
    type: 'invalid_request_error',
    code: 'resource_missing',
    message: 'Unrecognized request URL (POST: /v1/tax/calculations).',
  },
} satisfies StripeErrorBody;
