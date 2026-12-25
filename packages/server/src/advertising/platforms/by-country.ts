// How spending by country looks for every platform. Types only: a wire imports nothing of ours and gives
// these shapes. Days are `YYYY-MM-DD` in the account's zone, money is whole minor units of its currency.

/** One row as the platform reports it. */
export interface CountrySpend {
  country: string | null;
  day: string;
  spendMinor: number;
  /** A rate may be taken by `country`. */
  known: boolean;
}

/** One day of an account, by country. */
export interface DaySpend {
  day: string;
  countries: readonly { country: string; spendMinor: number }[];
  /** Counted at the dearest rate. */
  unassignedMinor: number;
  /** The rows are more than the account's figure. */
  differs: boolean;
}
