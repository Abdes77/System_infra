// How many accounts each platform may hold while staff have stored nothing (Q41.2209), one row for each
// platform. Every number is an estimate by the writer of that platform's spec, each with TADH's fifth
// for `safety` taken off; the last step of each binding replaces its row by what KAD30 measured.
import type { BuiltAdsPlatform } from '../transport/platforms.ts';

export interface CapacityNumbers {
  /** How many accounts our pace of requests carries. */
  accounts: number;
  /** How many lead forms can be polled; null: no limit of that kind. It is no limit of accounts. */
  forms: number | null;
  /** How many requests a day the platform allows us; null: it names none that narrows. */
  dailyRequests: number | null;
  /** How many requests a day one account needs; null together with `dailyRequests`. */
  perAccountDaily: number | null;
}

const row = (
  accounts: number,
  more: Partial<Omit<CapacityNumbers, 'accounts'>> = {},
): Readonly<CapacityNumbers> =>
  Object.freeze({
    accounts,
    forms: null,
    dailyRequests: null,
    perAccountDaily: null,
    ...more,
  });

export const CAPACITY_DEFAULTS: Readonly<Record<BuiltAdsPlatform, Readonly<CapacityNumbers>>> =
  Object.freeze({
    // TADG2 B4: 4,450 accounts with Standard access; with Basic access 15,000 requests a day at 75 for
    // each account, which is 200. When Google raises our access, staff change `dailyRequests`.
    google: row(4450, { dailyRequests: 15_000, perAccountDaily: 75 }),
    // TADF2 B4: lead forms are polled every 5 minutes.
    meta: row(1200),
    // TADB2 B4: with the daily look at places.
    microsoft: row(1215),
    // TADT2 B4.
    tiktok: row(3370, { forms: 210 }),
    // TADL2 B4: leads are polled every 10 minutes.
    linkedin: row(1150),
  });
