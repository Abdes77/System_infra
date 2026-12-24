// One account and one day as data, and the decision that must follow (docs/design/part-41.md, Q41.1314
// to Q41.1322). Types only. What the advertising platforms know stands here as a number or a yes or no.
import type { DayPoint } from '@erp/ads-signals';
import type { PaceInput } from '../pace.ts';
import type { PolicyKey, RulesInForce, SumEntry } from './types.ts';

interface DayObject {
  id: string;
  /** Made by the automation. */
  ours: boolean;
  active: boolean;
  /** First local day it could spend. */
  since: string;
  /** A change of it is not finished. A raise that waits for `pace` does not count. */
  openChange: boolean;
  /** Rows as read, any order; only days that have a row. */
  days: readonly DayPoint[];
}
export interface DayKeyword extends DayObject {
  text: string;
}
export interface DayAd extends DayObject {
  rejected: boolean;
  /** Where the ad stands in its plan; null: not of a plan. */
  plan: { planId: string; campaignKey: string; adGroupKey: string; adKey: string } | null;
}
export interface DayGroup extends DayObject {
  ads: readonly DayAd[];
  keywords: readonly DayKeyword[];
}
export interface DayCampaign extends DayObject {
  /** Search campaigns need an active keyword beside an active ad. */
  search: boolean;
  /** Null: unknown, or a budget for the whole life of the campaign. */
  dailyMinor: number | null;
  /** The platform's smallest daily budget for this kind, converted, rounded up. */
  smallestMinor: number;
  /** The plan's target cost for a lead; null: none. */
  targetMinor: number | null;
  /** False for a campaign of a plan with goal `visits`: leads are not what it is for. */
  countsLeads: boolean;
  /** Paused, and its last change is the pause of `keep_course`. */
  pausedByCourse: boolean;
  /** A start of it waits for `pace`. */
  startWaits: boolean;
  /** Search words blocked in it already. */
  blockedTerms: number;
  groups: readonly DayGroup[];
}
export interface TermRow {
  campaignId: string;
  text: string;
  spendMinor: number;
  clicks: number;
  leads: number;
}
export interface DayInput {
  accountId: string;
  /** The account's local day that is decided. */
  day: string;
  rules: RulesInForce;
  /** The last settled day; no row after it is passed. */
  settledThrough: string;
  /** `figures_through`, and whether the last read was complete. */
  figures: { through: string | null; complete: boolean };
  /** Every day read completely, up to `settledThrough`. */
  readDays: readonly string[];
  /** Units of the account's smallest coin for one US cent, decimal text: `1` for USD, `1.5312` for JPY. */
  minorPerUsdCent: string;
  account: {
    /** First local day the account could spend. */
    since: string;
    /** The account's own rows where the platform has them, else the sum of the campaigns. */
    days: readonly DayPoint[];
    /** The account's limit of this month, never the tenant's budget. */
    limitMinor: number;
    fullDailyMinor: number;
    /** A lead form or a conversion of ours is in the mirror. */
    resultsMeasured: boolean;
  };
  campaigns: readonly DayCampaign[];
  pace: PaceInput;
  sums: readonly SumEntry[];
  /** Null: not Monday, or the platform tells no words. `brands`: `facts.brands` of the plan version. */
  terms: { complete: boolean; rows: readonly TermRow[]; brands: readonly string[] } | null;
}

export type Outcome =
  | 'day'
  | 'change'
  | 'last_ad'
  | 'figures_missing'
  | 'results_not_measured'
  | 'too_little_data'
  | 'bad_input'
  | 'full'
  | 'list_incomplete'
  | 'no_writer'
  | 'asked'
  | 'noted'
  | 'limits_set'
  | 'proposed_limits';
export type Proposal =
  | { do: 'pause'; level: 'campaign' | 'ad_group' | 'keyword'; objectId: string }
  | { do: 'start'; campaignId: string }
  | { do: 'set_budget'; campaignId: string; fromMinor: number; toMinor: number }
  | { do: 'block_term'; campaignId: string; text: string };
export interface DayDecision {
  policyKey: PolicyKey | '_day';
  /** At most 80 characters. */
  subjectId: string;
  outcome: Outcome;
  /** Set exactly when `outcome` is `change`. */
  proposal: Proposal | null;
  /** The tired ad; its outcome becomes `asked` or `no_writer` when the refresher was called (TADPS10a). */
  refresh: { planId: string; campaignKey: string; adGroupKey: string; adKey: string } | null;
  alarm: 'rule_note' | 'rule_last_ad' | null;
  /** What it was decided on; becomes `reason.figures`. Numbers rounded to 6 decimals. */
  figures: Record<string, string | number>;
}
/** One rule on one subject. */
export interface Finding {
  policyKey: PolicyKey;
  subjectId: string;
  campaignId: string | null;
  groupId: string | null;
  /** `when` was true. */
  holds: boolean;
  vars: Record<string, string | number | boolean | null>;
}
