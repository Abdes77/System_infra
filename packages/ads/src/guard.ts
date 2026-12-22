import type { Change } from './change.ts';
import type { AccountOrigin, AdsPlatform } from './model.ts';

export interface GuardItem {
  id: string;
  ours: boolean;
  status: 'active' | 'paused' | 'removed';
  /** null on an active item: unknown. */
  dailyMinor: number | null;
  lifetimeLeftMinor: number | null;
  endDay: string | null;
  /** Highest budget in force on each local day since `from`, today included; missing = 0. */
  days: { day: string; maxMinor: number }[];
  /** Last budget or status change this month; null: none. */
  since: { day: string; previousMaxMinor: number; endDayMoved?: true } | null;
  /** Budget edits in the last 24 hours (UTC instants). */
  edits: string[];
}

export interface GuardAccount {
  id: string;
  platform: AdsPlatform;
  origin: AccountOrigin;
  currency: string;
  timeZone: string;
  mode: 'suggest' | 'approve' | 'automatic';
  stopped: boolean;
  limitMinor: number | null;
  figuresReadAt: string | null;
  /** The earlier of the first of this month and the first day not settled. Rows below start here. */
  from: string;
  spend: { itemId: string; day: string; minor: number }[];
  /** Everything the account spent before `from`, since it exists. */
  spentBeforeMinor: number;
  items: GuardItem[];
}

export interface GuardInput {
  now: string;
  /** Any stop: tenant, platform, everything, breaker. */
  stopped: boolean;
  /** The tenant's budget. Rates: account currency to `currency`, decimal text. */
  total: { limitMinor: number | null; currency: string; rates: Readonly<Record<string, string>> };
  /** Advertising money ever received, with what we absorbed, less refunds and disputes. null: none. */
  funds: { receivedMinor: number; currency: string } | null;
  /** All managed accounts the tenant ever had, closed ones too (their spending counts against the funds), and the connected ones in use. */
  accounts: GuardAccount[];
  /** Changes sent whose outcome is not known. */
  inFlight: Change[];
  changes: Change[];
  /** Keys lifted by a staff approval. */
  approved: readonly string[];
}

export type GuardReason =
  | 'stopped'
  | 'no_limit'
  | 'no_rate'
  | 'not_ours'
  | 'unknown_budget'
  | 'below_minimum'
  | 'edit_rate'
  | 'no_end_day'
  | 'no_figures'
  | 'month_cap'
  | 'next_month_cap'
  | 'total_cap'
  | 'next_total_cap'
  | 'funds'
  | 'not_lowering'
  | 'suggest_only'
  | 'mode_approve';

export interface WorstCase {
  accountMinor: number;
  accountNextMinor: number;
  totalMinor: number;
  totalNextMinor: number;
  /** All managed accounts, ever: spent and still possible. null without managed accounts. */
  fundsNeededMinor: number | null;
}

export interface GuardVerdict {
  key: string;
  verdict: 'allowed' | 'needs_approval' | 'refused' | 'suggested';
  reasons: GuardReason[];
  /** As if this change were applied; null when it cannot be computed. */
  worstCase: WorstCase | null;
}
