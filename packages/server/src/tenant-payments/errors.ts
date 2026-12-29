// The errors of tenant payments.

/**
 * `refused`: this call did nothing, and the same call will be refused again. `unavailable`: the
 * provider may have acted, or will answer later; look before deciding anything.
 * `not_configured`: this process has no key or secret for it.
 */
export type PaymentProviderErrorKind = 'refused' | 'unavailable' | 'not_configured';

/** What a code may look like; anything else in its place is no code and is not repeated. */
const CODE = /^[a-z][a-z0-9_]{0,63}$/;

/**
 * A call to the payment provider failed. `code` is the provider's own, or one of ours:
 *
 * - `account_revoked`: the platform may no longer act on the account
 * - `replayed_failure`: the provider repeats a stored failure for this idempotency key
 * - `budget_spent`: the time of this provider object is over
 * - `timeout`, `connection`, `bad_answer`, `http_<status>`: no answer, or one that says nothing
 * - `invalid_input`: refused here, nothing was sent
 * - `invalid_signature`, `missing_signature`, `webhook_secret_missing`: `verifyEvent`
 *
 * It holds the code and the name of the operation and nothing else: no cause, no answer, nothing
 * of the request.
 */
export class PaymentProviderError extends Error {
  readonly kind: PaymentProviderErrorKind;
  readonly code: string;

  constructor(kind: PaymentProviderErrorKind, code: string, operation: string) {
    const safe = CODE.test(code) ? code : 'unknown';
    super(`payment provider: ${operation}: ${safe}`);
    this.name = 'PaymentProviderError';
    this.kind = kind;
    this.code = safe;
  }
}
