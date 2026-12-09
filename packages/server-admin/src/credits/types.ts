// The shapes of the service credits (track T11C, docs/design/part-11.md sections 2.25 and 4.3).
// Money is in minor units as Stripe sends them (no decimals assumed), with its currency code.
import type { StripeClient } from '@erp/server';
import type { UptimeSource } from './uptime.ts';

/** One band of the schedule: below `belowPct` availability the credit is `creditPct` of the fee. */
export interface CreditBand {
  belowPct: number;
  creditPct: number;
}

export type UptimeKind = 'betterstack' | 'file' | 'manual';

export type CreditState = 'none' | 'computed' | 'applied' | 'waived';

/** A month of the credits: its availability and how far computing and applying went. */
export interface CreditMonth {
  /** `YYYY-MM`. */
  month: string;
  availabilityPct: number;
  source: UptimeKind;
  held: boolean;
  /** ISO time; null until a whole computation has run (and again after a changed figure). */
  computedAt: string | null;
  /** ISO time; set once no `computed` credit is left to apply. */
  appliedAt: string | null;
  /** The number of tenant rows of the month. */
  tenants: number;
  /** The credits of rows `computed` or `applied`, by currency. */
  totals: { currency: string; creditMinor: number }[];
}

/** One tenant's credit of a month. */
export interface CreditRow {
  tenantId: string;
  /** The tenant's name; '' when the tenant is gone. */
  name: string;
  feeMinor: number;
  currency: string;
  creditPct: number;
  creditMinor: number;
  state: CreditState;
  appliedAt: string | null;
  reason: string | null;
}

export type CreditsErrorCode =
  | 'invalid_month'
  | 'month_not_over'
  | 'no_uptime'
  | 'uptime_failed'
  | 'month_held'
  | 'not_computed'
  | 'not_waivable'
  | 'not_found'
  | 'invalid_bands';

/** A refusal of the credit functions; `issues` lists what is wrong with refused bands. */
export class CreditsError extends Error {
  readonly code: CreditsErrorCode;
  readonly issues: BandIssue[] | undefined;
  constructor(code: CreditsErrorCode, issues?: BandIssue[]) {
    super(code);
    this.name = 'CreditsError';
    this.code = code;
    this.issues = issues;
  }
}

/** What is wrong with a schedule; `index` is the band's position in the input. */
export interface BandIssue {
  code: 'count' | 'out_of_range' | 'duplicate_band' | 'credit_not_ascending';
  index?: number;
}

/** One call's share of the work: a time budget and the tenant id the page starts after. */
export interface Paging {
  /** Milliseconds one call may spend; every call does at least one group of tenants. */
  budgetMs?: number;
  /** The `next` of the page before (a tenant id); null or absent for the first page. */
  after?: string | null;
}

/** Who asked: the monthly run (`auto`), `pnpm credits:run` (`cli`) or a staff procedure. */
export interface CreditsAudit {
  source: 'auto' | 'cli' | 'staff';
  staffId: string | null;
}

export interface CreditsDeps {
  /** Default: `stripeClient()` of `@erp/server`. */
  stripe?: StripeClient;
  /** Default: `uptimeSource()`; null: no source (the stored or typed figure only). */
  source?: UptimeSource | null;
  /** Tenant id to Stripe customer; default `tenantCustomers()`. */
  customers?: Map<string, string>;
  /** The time the month is judged by (over or not); default the clock. */
  now?: Date;
  /** Default `{ source: 'auto', staffId: null }`. */
  audit?: CreditsAudit;
}

/** A tenant the page could not compute or apply; `code` only, never a message. */
export interface CreditFailure {
  tenantId: string;
  code: string;
}
