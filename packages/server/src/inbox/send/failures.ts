// The error codes of the send job `inbox.send` (docs/design/part-36.md D11; autobuild/SPEC.md
// QINB.11). Ported from the owner's repository (`packages/pipeline/src/failures.ts`, see
// THIRD_PARTY.md), the codes only: the source's dead letters are the queue's own `jobs.failures`
// here (a run that fails for good lands there), and its in-app alerts are notifications. A
// message that ends `failed` keeps one of these codes in `tenant.inbox_messages.error_code`; a
// channel's own code (`smtp_550`, `auth_failed`, a provider's code) is kept as `safeCode` cleans
// it. A code never holds a server's text, an address or a secret.

/** The codes the send job itself gives. */
export const SEND_ERROR_CODES = [
  /** The address is on the tenant's suppression list (T09C): nothing was sent. */
  'suppressed',
  /** No adapter is registered for the channel's kind. */
  'no_adapter',
  /** The conversation's identity has no address on the channel. */
  'no_recipient',
  /** The recipient is not a single valid address (email). */
  'invalid_recipient',
  /** The channel row is gone. */
  'channel_gone',
  /** The channel is `disabled`. */
  'channel_disabled',
  /** The channel stayed `paused` longer than a message waits (`PAUSED_GIVE_UP_HOURS`). */
  'channel_paused',
  /** The channel stayed `unverified` that long: its mailbox was not proven (TINB2S16). */
  'channel_unverified',
  /** The channel's secrets do not open (a box sealed for other settings, keys missing). */
  'secrets_unavailable',
  /** The message record or its conversation is gone (a member deleted it). */
  'message_gone',
  /** The message has no text to send. */
  'empty',
  /** The messaging window does not allow the part now (TINB2S07, `window.ts`). */
  'inbox_window_closed',
  /** The record's template fields cannot be read back (TINB2S07). */
  'template_invalid',
  /** A thrown error of a channel, or a failure without a usable code. */
  'send_failed',
] as const;
export type SendErrorCode = (typeof SEND_ERROR_CODES)[number];

/** A failure of one send as the job keeps it: a code, and whether a retry may help. */
export interface SendFailureInfo {
  code: string;
  retryable: boolean;
  /** Seconds the channel asked to wait before the next try; null when it did not say. */
  retryAfterSeconds: number | null;
}

const CODE = /^[A-Za-z0-9_.-]{1,64}$/;

/**
 * A channel's code as it may be stored (and as the job runner keeps it): letters, digits and
 * `_.-`, at most 64 characters; anything else is `send_failed`. A provider's text is never a code.
 */
export function safeCode(code: unknown): string {
  return typeof code === 'string' && CODE.test(code) ? code : 'send_failed';
}

/**
 * Thrown by the send job for a passing failure, so the queue runs it again (with the same
 * per-part keys). Its message is the code only.
 */
export class SendRetryError extends Error {
  readonly code: string;
  readonly retryAfterSeconds: number | null;
  constructor(failure: SendFailureInfo) {
    super(`inbox.send: ${safeCode(failure.code)}`);
    this.name = 'SendRetryError';
    this.code = safeCode(failure.code);
    this.retryAfterSeconds = failure.retryAfterSeconds;
  }
}
