/**
 * The types of the advertising ledger (track TADY, Q41.503 to Q41.505). No logic: the rules are in
 * `ledger.ts`, their expected results in `test/advertising/funds/ledger.cases.ts` and
 * `ledger.properties.ts`. Every amount is a safe integer in minor units of the row's currency.
 */

/** The three parts of an amount: advertising, our fee, tax. */
export interface Parts {
  mediaMinor: number;
  feeMinor: number;
  taxMinor: number;
}

export type LedgerKind =
  | 'received'
  | 'refunded'
  | 'disputed'
  | 'spent'
  | 'corrected'
  | 'absorbed'
  | 'adjusted'
  | 'shared';

/**
 * One row of `tenant.ads_funds`, signed as it changes what is left: `received` above 0; `spent`
 * below 0 or 0; `corrected` below 0 when the spending rose; `refunded` and `disputed` below 0, above
 * 0 when a refund failed or a dispute was won; `absorbed` above 0, below 0 when taken back;
 * `adjusted` either; `shared`, what lead finding used (Q41.529), below 0 or 0, with no charge and no
 * account. Fee and tax have the sign of their row and are 0 on `spent`, `corrected`, `absorbed`,
 * `adjusted` and `shared`.
 */
export interface LedgerEntry extends Parts {
  /** What the row stands for; the same key is booked once. */
  sourceKey: string;
  kind: LedgerKind;
  currency: string;
  accountId: string | null;
  /** `YYYY-MM-DD` in the zone of the advertising account. */
  day: string | null;
  chargeId: string | null;
  note: string | null;
}

/** The totals of a ledger. All but the fee and the tax are media only. */
export interface LedgerView {
  receivedMinor: number;
  spentMinor: number;
  leftMinor: number;
  absorbedMinor: number;
  feeMinor: number;
  taxMinor: number;
  /** Null while the ledger is empty; a marker (`MARKERS` of ledger.ts) counts as nothing. */
  currency: string | null;
}

/** What a booking needs to know of the ledger. */
export interface LedgerState {
  leftMinor: number;
  absorbedMinor: number;
  currency: string | null;
  /** Received less refunded and disputed of the entry's charge; null when it names none. */
  rest: Parts | null;
  /** What rows of the entry's kind took from that charge so far; null when it names none. */
  taken: Parts | null;
  /** The entry's source key exists. */
  known: boolean;
}

export type LedgerErrorCode = 'currency' | 'over_rest' | 'below_zero' | 'bad_entry';

/** A booking the ledger refuses. */
export class LedgerError extends Error {
  constructor(readonly code: LedgerErrorCode) {
    super(`advertising ledger: ${code}`);
    this.name = 'LedgerError';
  }
}

/** What is booked of one account's day: how many rows, and their sum as a positive spending. */
export interface SpendState {
  rows: number;
  bookedMinor: number;
  currency: string | null;
}

/** The settled total of one account's day. */
export interface SpendInput {
  accountId: string;
  day: string;
  spendMinor: number;
  currency: string;
}

/** The functions of `ledger.ts`; the cases and properties of the tests take them as a parameter. */
export interface LedgerApi {
  ledgerView(rows: readonly LedgerEntry[]): LedgerView;
  stateFor(rows: readonly LedgerEntry[], entry: LedgerEntry): LedgerState;
  /** The rows to write: the entry, then its `absorbed` row if there is one; [] when known. */
  planBooking(state: LedgerState, entry: LedgerEntry): LedgerEntry[];
  /** The entry of a day's settled total; null when nothing changes. */
  planSpend(state: SpendState, input: SpendInput): LedgerEntry | null;
}
