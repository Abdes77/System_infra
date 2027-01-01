// The refusals of invoicing that are no `ValidationError` (design part 15, 4.6). The procedures
// answer them as `NOT_FOUND` and `CONFLICT`; of the reasons of the first a caller is told only
// `invoicing_not_installed`. Server only.

/** What was asked for is not there for this caller: unknown, malformed or another tenant's, alike. */
export class InvoicingNotFound extends Error {
  readonly code = 'NOT_FOUND';
  constructor(readonly reason?: string) {
    super(reason === undefined ? 'invoicing: not found' : `invoicing: not found: ${reason}`);
    this.name = 'InvoicingNotFound';
  }
}

/** `stale_version`: the version named is not the stored one, or another call wrote meanwhile. */
export type InvoicingConflictReason = 'stale_version';

/** The state is not the one the caller judged by; reading again and repeating may succeed. */
export class InvoicingConflict extends Error {
  readonly code = 'CONFLICT';
  constructor(readonly reason: InvoicingConflictReason) {
    super(`invoicing conflict: ${reason}`);
    this.name = 'InvoicingConflict';
  }
}
