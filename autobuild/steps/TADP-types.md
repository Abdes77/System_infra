# TADP: types and points settled by the plan

The contract between the steps. The pure half works on these plain types; TADPS07c fills them from TADS's rows, TADPS10a turns a
`Proposal` into a `Change` of `@erp/ads`. Nothing here is a type of TADS or TADK. A step that needs another member adds it, with a comment
and a line in its report under `Provides:`; it renames or removes none.

## 1. `policies/types.ts` (TADPS02a, verbatim)

```ts
import type { Expr } from '@erp/records/expr';

/** The filter JSON of the record store, read over `vars` (design 14.6). */
export type Filter = Expr;
export interface PolicyRule {
  version: 1;
  signal: 'waste' | 'anomaly' | 'fatigue' | 'pacing' | 'split';
  level: 'account' | 'campaign' | 'ad_group' | 'ad' | 'keyword' | 'search_term';
  params: Record<string, number>;
  when: Filter;
  then: { do: 'pause' | 'negative_keyword' | 'set_budget' | 'split_accounts' | 'refresh_text' | 'notify_staff' };
}
/** In the order in which a day asks them (Q41.1311, Q41.1315). */
export const POLICY_KEYS = Object.freeze([
  'stop_waste', 'stop_wasteful_keywords', 'block_wasteful_terms', 'keep_course',
  'move_budget', 'move_between_platforms', 'refresh_tired_ad', 'notify_anomaly',
] as const);
export type PolicyKey = (typeof POLICY_KEYS)[number];
export interface RuleSet { version: 1; rules: Record<PolicyKey, { enabled: boolean; rule: PolicyRule }> }
export interface RuleProblem {
  code: 'shape' | 'key' | 'param_unknown' | 'param_range' | 'when' | 'pair' | 'always_on' | 'not_cleared';
  path: string;
}
/** The rules that hold for a tenant (Q41.1312). */
export interface RulesInForce {
  on: boolean;
  version: number;
  rules: Record<PolicyKey, { enabled: boolean; rule: PolicyRule; tenantVersion: number | null }>;
}
/** One entry of `pace_sums`: the daily budgets that run together from `at` on (Q41.1306). */
export interface SumEntry { at: string; minor: number }
```

## 2. The pace, pure: `policies/{pace-state,pace-sums,pace-verdict}.ts` (TADPS05a)

```ts
/** One campaign as the mirror holds it: what is confirmed. */
export interface PaceCampaign {
  id: string;
  ours: boolean;
  active: boolean;
  /** Paused by a safety change, and named by the plan version that runs. */
  heldBySafety: boolean;
  /** Null: unknown. */
  dailyMinor: number | null;
  /** Null: none. */
  endDay: string | null;
}
/** One change of a campaign; `in_flight`: sent, its end not known. Changes that were not sent are not passed. */
export interface PaceChange {
  campaignId: string;
  to: { active: boolean } | { dailyMinor: number } | { endDay: string | null };
  state: 'in_flight' | 'applied';
  sentAt: string;
  /** A budget above the one the mirror held when it was claimed. */
  raise: boolean;
}
export interface PaceRows {
  now: string;
  /** Today in the account's zone. */
  today: string;
  fullDailyMinor: number;
  firstActiveAt: string | null;
  campaigns: readonly PaceCampaign[];
  /** In flight, and applied raises of the last 48 hours. */
  changes: readonly PaceChange[];
  sums: readonly SumEntry[];
}
export function paceState(rows: PaceRows): {
  /** False: a campaign of ours that runs has no known budget. The guard refuses every raise then, and no sum is noted. */
  known: boolean;
  /** What is in flight at the higher amount: a start, a raise, an end day that lets a campaign run again count; a pause or a cut does not yet. */
  pace: PaceInput;
  /** The same items once everything in flight has ended at the lower amount. */
  settled: PaceItem[];
  /** The sum to note: confirmed state only. A pause or cut in flight still runs as before; a start, raise or end day in flight does not count. */
  runningMinor: number;
};

/** What ran 48 hours ago (Q41.1306). No entry above 0: `{ sumAgoMinor: 0, idle: true }`. */
export function sumAgo(entries: readonly SumEntry[], now: string): { sumAgoMinor: number; idle: boolean };
/** The list after the sum became `minor` at `at`: never before the last entry, unchanged sum: no entry, old ones dropped, at most 200. */
export function withSum(entries: readonly SumEntry[], next: SumEntry, now: string): SumEntry[];
/** The same account at a later instant, if nothing changes until then. */
export function paceAt(input: PaceInput, entries: readonly SumEntry[], at: string): PaceInput;

export interface PaceQuestion {
  action:
    | { kind: 'budget'; campaignId: string; toMinor: number }
    | { kind: 'start'; campaignId: string }
    /** An end day set to `toDay`, which is not past; `wasPast`: the present one is. */
    | { kind: 'end_day'; campaignId: string; wasPast: boolean }
    /** Everything the pace does not judge: a pause, a create, an end, a bid, an earlier end day. */
    | { kind: 'other' };
  basis: 'plan' | 'policy' | 'staff' | 'undo' | 'test' | 'runner' | 'safety';
  /** The campaign's budget in the mirror, not the change's `fromMinor`. */
  presentMinor: number;
  /** Items in flight at the higher amount, and a pause in flight as still running. */
  pace: PaceInput;
  /** The same items as they are once everything in flight has ended at the lower amount. */
  settled: readonly PaceItem[];
  sums: readonly SumEntry[];
  /**
   * A raise: a cut or pause of this campaign was made after it. A start: a pause of this campaign was made after it, or its plan does not run any
   * more, or the plan version that runs does not name the campaign.
   */
  overtaken: boolean;
  /** Basis `policy` only, else null. `ageDays`: today in the account's zone less the account day. */
  rule: {
    on: boolean; ageDays: number;
    set: { decided: number; inForce: number };
    tenantRule: { decided: number | null; inForce: number | null };
  } | null;
}
/** Has no member that allows what the guard refused: `go_on` leaves the guard's word standing. */
export type PaceAnswer =
  | { answer: 'go_on' }
  | { answer: 'waiting'; until: string }
  | { answer: 'refused'; pace: 'raise_too_large' | 'start_too_large'; largestMinor: number }
  | { answer: 'cancelled'; reason: 'rules_off' | 'rules_changed' | 'stale_decision' | 'overtaken' };
export function judgePace(q: PaceQuestion): PaceAnswer;

/** A launch as a whole (Q41.1304): `after` holds every campaign that runs once it is done, with its budget. */
export interface LaunchPace { pace: PaceInput; sums: readonly SumEntry[]; after: readonly { id: string; dailyMinor: number }[] }
export interface PaceTooLarge {
  code: 'pace_too_large';
  /** The largest budgets that pass now, together. */
  campaigns: { id: string; wantedMinor: number; largestMinor: number }[];
  /** When more passes; null: never by waiting. */
  until: string | null;
}
export function judgeLaunch(input: LaunchPace): PaceTooLarge | null;
```

- Order of `judgePace`: basis `safety` and what lowers go on; then `overtaken` and the lines for basis `policy` (`rules_off`,
  `rules_changed`, `stale_decision`, `overtaken`, in that order; `overtaken` for every basis); then gap, step, `mostAccount`. `undo` skips
  gap and step. A raise to at most the present budget is a lowering.
- A campaign counts as running when it is ours, its end day is not past, and it is active, held by safety, or has a start or a pause in flight. **An
  end day in flight counts like a start in flight, with the later end day** (a correction of Q41.1306, which names only starts and pauses: two of
  850 with past end days would both pass beside a half of 857).
- **The sum is noted over confirmed state only** (`runningMinor`): a start or raise that is in flight may fail, and a sum that never ran must not
  open room 48 hours later.
- "Blocked by a change in flight" is: it passes with `settled` in place of `pace.items`. Then `until` is `now` plus one minute.
- "Would fit later" is tried at two instants with `paceAt`: 48 hours after the last entry of `sums`, and the end of the slow start; the
  earlier one that passes. For a raise, and never `refused` for it by the account's sum: neither passes, the later of the two instants.
- `judgeLaunch`: null when nothing in `after` raises or starts. `largestMinor`: a lowered or unchanged campaign as wanted; what is left of
  `mostAccount` is given to the raises and starts in proportion to what each asks more, a raise at most its `mostDaily`, rounded down.

## 3. `policies/day.ts` (TADPS02b, verbatim; `DayPoint` from `@erp/ads-signals`, `PaceInput` from `../pace.ts`)

```ts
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
export interface DayKeyword extends DayObject { text: string }
export interface DayAd extends DayObject {
  rejected: boolean;
  /** Where the ad stands in its plan; null: not of a plan. */
  plan: { planId: string; campaignKey: string; adGroupKey: string; adKey: string } | null;
}
export interface DayGroup extends DayObject { ads: readonly DayAd[]; keywords: readonly DayKeyword[] }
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
export interface TermRow { campaignId: string; text: string; spendMinor: number; clicks: number; leads: number }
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
  | 'day' | 'change' | 'last_ad' | 'figures_missing' | 'results_not_measured' | 'too_little_data' | 'bad_input' | 'full'
  | 'list_incomplete' | 'no_writer' | 'asked' | 'noted' | 'limits_set' | 'proposed_limits';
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
```

## 4. The functions

| Step | File | Exports |
| --- | --- | --- |
| TADPS06a | `policies/format.ts` | `checkRuleSet`, `checkRule` (Q41.1310), `paramsOf(rule): { signal, own }` (complete), `varsOf(signal, level): Record<string, 'text' \| 'number' \| 'boolean'>`, `hashRuleSet(set)`; re-exports the types of 1 |
| TADPS06a | `policies/defaults.ts` | `RULE_SET_1`, `RULE_SET_1_HASH` |
| TADPS07b | `policies/series.ts` | `figuresMissing(input): boolean`, `seriesOf(id, days, input, from?): Series`, `ageDays(since, day)`, `judgeable(input, level, minAgeDays)`, `isMonday(day)`, `usdToMinor(cents, minorPerUsdCent)`, `targetOf(input, campaign, rule)`, `resultsCount(input, window)`, `monthSoFar(input): { spentMinor, dayOfMonth, daysInMonth } \| null` |
| TADPS07b | `policies/findings.ts` | `findingsOf(input, key): { findings: Finding[]; refused: DayDecision[] }` |
| TADPS08a | `policies/pause.ts` | `planPauses(input, findings): DayDecision[]` |
| TADPS09 | `policies/budget.ts` | `planBudgets(input, findings): DayDecision[]`, `fitChanges(input, decisions, room): DayDecision[]` |
| TADPS11a | `policies/terms.ts` | `termId(campaignId, text)`, `wastefulTerms(input, sums): string[]`, `planTerms(input): DayDecision[]` |
| TADPS08b | `policies/decide.ts` | `decideDay(input: DayInput): DayDecision[]`, `MAX_CHANGES = 20` |

## 5. Settled by the plan

1. **`now` is an input like any other.** "The time of the run changes nothing" (Q41.1326) means: no clock is read, equal inputs give equal
   bytes. `pace.now` is the instant TADPS07c read the rows at, and it is kept in the `_day` row.
2. **Names.** Signal `split` takes its defaults from `DEFAULTS.splitBudget`, the others from the member of their own name.
   `minSpendMinor` and `targetUsdCents` are US cents in a rule and are converted with `usdToMinor` (rounded up) before a signal is called.
3. **Subject ids.** `_day`, `keep_course` as a whole and `results_not_measured`: the account id. A pause, an ad: the object's id. A budget, a
   start: the campaign's id. A term: `termId`, the first 32 hex characters of the SHA-256 of `<campaign id>\n<text>`. `notify_anomaly`: the
   metric (`spend`, `clicks`, `leads`, `costPerClick`).
4. **Rows.** `decideDay` answers the `_day` row first (`figures`: `through`, `now`, the pacing state and ratio, the total, and how often each
   outcome occurred, findings that led to nothing included), then one row per finding that led to something: pauses and cuts, raises
   and starts, terms, then the rest; inside each by rule order, then id. `figures_missing` is one row alone, and nothing is stored.
5. **Results not measured** (Q41.1315): each day it is counted in `_day`; the row with its alarm comes on Mondays only, once per account.
6. **An unread day inside the month** (after `account.since`): `monthSoFar` is null, pacing has no finding and nothing is raised, because
   too little known spending would read as `under`.
7. **The target cost** from the account's last 90 settled days with at least 10 leads is rounded up to whole units.
8. **`keep_course` off**: no budget is changed on other days; on a Monday with a finding of `move_budget` the total is the present sum, at
   most `fullDailyMinor`. Both off: nothing.
9. **A start by `keep_course` keeps the campaign's budget.** "At most `mostDaily`" (Q41.1316, 5) is never less than the present budget
   (Q41.1303, 3), so one row and one change are enough; it is proposed only when `mayRun` says yes.
10. **A start that waits** holds room only when it fits now or, by `paceAt`, 48 hours after the last entry of `sums`.
11. **A pause covers what is below it**: when an ad group is paused today, its keywords are not judged.
12. **What line 5 of Q41.1316 pauses or starts always carries `keep_course`**, on a Monday too, when the budgets of the day carry `move_budget`: only
    so `pausedByCourse` is true later and somebody starts the campaign again. A campaign it pauses gets no `set_budget` that day.
13. **One alarm per account and day**: `rule_last_ad` goes before `rule_note`; the rows keep both, the job raises one (TADPS10b).
14. **Our sums.** `T` counts every active campaign of the account, also of a person; the pace counts ours only. Where the two bounds
    differ, each holds for its own sum.
15. **An unknown budget** (`dailyMinor` null) on any active campaign of the account, also of a person: the total cannot be known. That day has cuts
    in state `over` for the campaigns whose budget is known, and pauses; no raise and no start; `_day` counts it (`budget_unknown`).
