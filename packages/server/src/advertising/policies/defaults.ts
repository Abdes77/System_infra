// Rule set 1 (Q41.1311), frozen. Every parameter is written out, so that a later change of the
// defaults of `@erp/ads-signals` changes no stored set. A migration writes the same set (TADPS03a):
// a change here is a new rule set, never an edit of this one.
import type { ExprNode } from '@erp/records/expr';
import type { PolicyKey, PolicyRule, RuleSet } from './types.ts';

const compare = (op: 'eq' | 'ne' | 'gte', name: string, value: string | number | boolean) =>
  ({ op, left: { var: `vars.${name}` }, right: { value } }) as ExprNode;

const entry = (
  enabled: boolean,
  signal: PolicyRule['signal'],
  level: PolicyRule['level'],
  params: Record<string, number>,
  root: ExprNode,
  action: PolicyRule['then']['do'],
): { enabled: boolean; rule: PolicyRule } => ({
  enabled,
  // biome-ignore lint/suspicious/noThenProperty: `then` is the rule's member of Q41.1310
  rule: { version: 1, signal, level, params, when: { v: 1, root }, then: { do: action } },
});

const waste = (maxPerDay: number) => ({
  alpha: 0.05,
  tolerance: 1.5,
  minSpendMinor: 2000,
  windowDays: 28,
  minAgeDays: 7,
  targetUsdCents: 10_000,
  maxPerDay,
});
const split = () => ({
  maxShift: 0.2,
  customerWeight: 5,
  weight: 50,
  floor: 0.05,
  minAgeDays: 7,
});
const wasteful = () => compare('eq', 'wasteful', true);

const rules: Record<PolicyKey, { enabled: boolean; rule: PolicyRule }> = {
  stop_waste: entry(true, 'waste', 'ad_group', waste(3), wasteful(), 'pause'),
  stop_wasteful_keywords: entry(true, 'waste', 'keyword', waste(5), wasteful(), 'pause'),
  block_wasteful_terms: entry(
    true,
    'waste',
    'search_term',
    waste(5),
    { op: 'and', args: [wasteful(), compare('eq', 'leads', 0)] },
    'negative_keyword',
  ),
  keep_course: entry(
    true,
    'pacing',
    'account',
    { under: 0.85, over: 1.1, minDay: 3 },
    compare('ne', 'state', 'on_course'),
    'set_budget',
  ),
  move_budget: entry(
    true,
    'split',
    'campaign',
    split(),
    compare('gte', 'campaigns', 2),
    'set_budget',
  ),
  move_between_platforms: entry(
    false,
    'split',
    'account',
    split(),
    compare('gte', 'accounts', 2),
    'split_accounts',
  ),
  refresh_tired_ad: entry(
    true,
    'fatigue',
    'ad',
    { recent: 7, before: 21, drop: 0.3, minImpressions: 2000, z: 2.33, maxPerDay: 1 },
    compare('eq', 'tired', true),
    'refresh_text',
  ),
  notify_anomaly: entry(
    true,
    'anomaly',
    'account',
    { window: 28, minPoints: 14, threshold: 3.5 },
    { op: 'in', left: { var: 'vars.state' }, right: [{ value: 'high' }, { value: 'low' }] },
    'notify_staff',
  ),
};

function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const member of Object.values(value)) frozen(member);
    Object.freeze(value);
  }
  return value;
}

export const RULE_SET_1: RuleSet = frozen({ version: 1, rules });

/** `hashRuleSet(RULE_SET_1)`; a test compares. */
export const RULE_SET_1_HASH = '80991875a7883a0b97c8929a4e263f03b2ac2156908dd0ba2ba3e525cb6d5328';
