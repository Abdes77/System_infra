import type { Expr } from '@erp/records/expr';

/** The filter JSON of the record store, read over `vars` (design 14.6). */
export type Filter = Expr;
export interface PolicyRule {
  version: 1;
  signal: 'waste' | 'anomaly' | 'fatigue' | 'pacing' | 'split';
  level: 'account' | 'campaign' | 'ad_group' | 'ad' | 'keyword' | 'search_term';
  params: Record<string, number>;
  when: Filter;
  then: {
    do:
      | 'pause'
      | 'negative_keyword'
      | 'set_budget'
      | 'split_accounts'
      | 'refresh_text'
      | 'notify_staff';
  };
}
/** In the order in which a day asks them (Q41.1311, Q41.1315). */
export const POLICY_KEYS = Object.freeze([
  'stop_waste',
  'stop_wasteful_keywords',
  'block_wasteful_terms',
  'keep_course',
  'move_budget',
  'move_between_platforms',
  'refresh_tired_ad',
  'notify_anomaly',
] as const);
export type PolicyKey = (typeof POLICY_KEYS)[number];
export interface RuleSet {
  version: 1;
  rules: Record<PolicyKey, { enabled: boolean; rule: PolicyRule }>;
}
export interface RuleProblem {
  code:
    | 'shape'
    | 'key'
    | 'param_unknown'
    | 'param_range'
    | 'when'
    | 'pair'
    | 'always_on'
    | 'not_cleared';
  path: string;
}
/** The rules that hold for a tenant (Q41.1312). */
export interface RulesInForce {
  on: boolean;
  version: number;
  rules: Record<PolicyKey, { enabled: boolean; rule: PolicyRule; tenantVersion: number | null }>;
}
/** One entry of `pace_sums`: the daily budgets that run together from `at` on (Q41.1306). */
export interface SumEntry {
  at: string;
  minor: number;
}
