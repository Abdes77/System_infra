// The refusals of the finance changes (tax settings, tax registrations, tax provider accounts) that
// are neither a `ValidationError` nor an unknown legal entity (`MoneyEntityNotFound`). The
// procedures of `finance.*` map them to `NOT_FOUND` and `CONFLICT` (T15KS06).

/** An id the tenant does not hold: unknown, malformed or another tenant's, all alike. */
export class FinanceNotFound extends Error {
  readonly code = 'NOT_FOUND';
  constructor() {
    super('not found');
    this.name = 'FinanceNotFound';
  }
}

/** A stale `expectedVersion`, or a registration of the same country, region and scheme. */
export class FinanceConflict extends Error {
  readonly code = 'CONFLICT';
  constructor(readonly reason: 'stale_version' | 'registration_exists') {
    super(`finance conflict: ${reason}`);
    this.name = 'FinanceConflict';
  }
}
