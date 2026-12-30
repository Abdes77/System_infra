// The refusals of invoicing that are no `ValidationError` (design part 15, 4.6). The procedures
// answer them as `NOT_FOUND` and `CONFLICT` with the reason as data. Server only.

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

/**
 * The total is not the one the poster was shown. To a caller it is the conflict above, word for word;
 * the retry of a waiting draft tells it apart, because reading again will not change it.
 */
export class InvoicingTotalChanged extends InvoicingConflict {
  constructor() {
    super('stale_version');
    this.name = 'InvoicingTotalChanged';
  }
}
