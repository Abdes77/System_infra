// The rule of the advertising policies and its check (Q41.1310, Q41.1311). Pure: no clock, no rows.
// A rule names no amount and nothing of the pace (Q41.1301): every member and parameter is listed here,
// and whatever is not listed is a problem. Money comes from the signals and the limits only.
import { createHash } from 'node:crypto';
import {
  type anomaly,
  DEFAULTS,
  type fatigue,
  type pacing,
  type splitBudget,
  type waste,
} from '@erp/ads-signals';
import { type ExprNode, evaluate, type Operand, parseExpr } from '@erp/records/expr';
import { canonicalJson } from '@erp/workflow';
import {
  type Filter,
  POLICY_KEYS,
  type PolicyKey,
  type PolicyRule,
  type RuleProblem,
  type RuleSet,
} from './types.ts';

export * from './types.ts';

type Signal = PolicyRule['signal'];
type Level = PolicyRule['level'];
type Action = PolicyRule['then']['do'];
type VarType = 'text' | 'number' | 'boolean';
type Add = (code: RuleProblem['code'], path: string) => void;

const SIGNALS: readonly Signal[] = ['waste', 'anomaly', 'fatigue', 'pacing', 'split'];
const LEVELS: readonly Level[] = [
  'account',
  'campaign',
  'ad_group',
  'ad',
  'keyword',
  'search_term',
];
const ACTIONS: readonly Action[] = [
  'pause',
  'negative_keyword',
  'set_budget',
  'split_accounts',
  'refresh_text',
  'notify_staff',
];

/** Q41.1311: the one combination each key may hold. */
const ROWS: Record<PolicyKey, readonly [Signal, Level, Action]> = {
  stop_waste: ['waste', 'ad_group', 'pause'],
  stop_wasteful_keywords: ['waste', 'keyword', 'pause'],
  block_wasteful_terms: ['waste', 'search_term', 'negative_keyword'],
  keep_course: ['pacing', 'account', 'set_budget'],
  move_budget: ['split', 'campaign', 'set_budget'],
  move_between_platforms: ['split', 'account', 'split_accounts'],
  refresh_tired_ad: ['fatigue', 'ad', 'refresh_text'],
  notify_anomaly: ['anomaly', 'account', 'notify_staff'],
};

interface Range {
  low: number;
  high: number;
  /** A count, a number of days or an amount. */
  whole?: true;
  /** Ours: the signal does not know it. */
  own?: true;
}
const range = (low: number, high: number): Range => ({ low, high });
const whole = (low: number, high: number): Range => ({ low, high, whole: true });
const own = (low: number, high: number): Range => ({ low, high, whole: true, own: true });

/** Q41.1310. The largest `minPoints` is also held to `window`. */
export const RANGES: Record<Signal, Record<string, Range>> = {
  waste: {
    alpha: range(0.001, 0.2),
    tolerance: range(1, 5),
    minSpendMinor: whole(1000, 100_000),
    windowDays: own(14, 90),
    minAgeDays: own(7, 90),
    targetUsdCents: own(500, 100_000),
    maxPerDay: own(1, 5),
  },
  pacing: { under: range(0.5, 1), over: range(1, 1.5), minDay: own(3, 10) },
  split: {
    maxShift: range(0, 0.2),
    customerWeight: range(0, 20),
    weight: range(1, 1000),
    floor: range(0.01, 0.5),
    minAgeDays: own(7, 90),
  },
  fatigue: {
    recent: whole(3, 14),
    before: whole(14, 60),
    drop: range(0.1, 0.9),
    minImpressions: whole(500, 1_000_000),
    z: range(1.64, 10),
    maxPerDay: own(1, 3),
  },
  anomaly: { window: whole(14, 90), minPoints: whole(7, 90), threshold: range(2, 20) },
};

const signalDefaults = (signal: Signal) =>
  DEFAULTS[signal === 'split' ? 'splitBudget' : signal] as Readonly<Record<string, number>>;

/** The own values of rule set 1. */
function ownDefaults(signal: Signal, level: Level): Record<string, number> {
  switch (signal) {
    case 'waste': {
      const maxPerDay = level === 'ad_group' ? 3 : 5;
      return { windowDays: 28, minAgeDays: 7, targetUsdCents: 10_000, maxPerDay };
    }
    case 'pacing':
      return { minDay: 3 };
    case 'split':
      return { minAgeDays: 7 };
    case 'fatigue':
      return { maxPerDay: 1 };
    case 'anomaly':
      return {};
  }
}

/**
 * What each signal takes as its parameters. The set of `paramsOf` goes to it whole: a name it does not know
 * makes it throw, and is never dropped on the way, or a rule that was not checked would be judged without it.
 */
export interface SignalParams {
  waste: NonNullable<Parameters<typeof waste>[1]>;
  pacing: NonNullable<Parameters<typeof pacing>[1]>;
  split: NonNullable<Parameters<typeof splitBudget>[2]>;
  fatigue: NonNullable<Parameters<typeof fatigue>[2]>;
  anomaly: NonNullable<Parameters<typeof anomaly>[3]>;
}

/**
 * The complete parameters of a checked rule: what goes to the signal, and our own. A name that neither
 * knows stays with the signal's, which then throws: a rule that was never checked decides nothing.
 */
export function paramsOf(rule: PolicyRule): {
  signal: Record<string, number>;
  own: Record<string, number>;
} {
  const signal: Record<string, number> = { ...signalDefaults(rule.signal) };
  const ours = ownDefaults(rule.signal, rule.level);
  for (const [name, value] of Object.entries(rule.params)) {
    if (Object.hasOwn(ours, name)) ours[name] = value;
    else signal[name] = value;
  }
  return { signal, own: ours };
}

/** The names a condition may read, and their types (Q41.1315). */
export function varsOf(signal: Signal, level: Level): Record<string, VarType> {
  switch (signal) {
    case 'waste':
      return {
        wasteful: 'boolean',
        probability: 'number',
        expected: 'number',
        spendMinor: 'number',
        leads: 'number',
        clicks: 'number',
        ageDays: 'number',
      };
    case 'pacing':
      return { state: 'text', ratio: 'number', dayOfMonth: 'number' };
    case 'split':
      if (level === 'campaign') return { campaigns: 'number' };
      return level === 'account' ? { accounts: 'number' } : {};
    case 'fatigue':
      return { tired: 'boolean', recentRate: 'number', beforeRate: 'number', ageDays: 'number' };
    case 'anomaly':
      return {
        state: 'text',
        score: 'number',
        median: 'number',
        metric: 'text',
        value: 'number',
      };
  }
}

const MAX_CONDITION_NODES = 20;
const SAMPLE = { text: 'x', number: 1, boolean: true } as const;

/** How many nodes a condition has, and the operands of each comparison; an empty list compares nothing. */
function nodesOf(node: ExprNode): { count: number; compared: Operand[][] } {
  if ('left' in node) {
    const right = Array.isArray(node.right) ? node.right : [node.right];
    return { count: 1, compared: [[node.left, ...right]] };
  }
  if (node.op === 'empty') return { count: 1, compared: [[node.arg]] };
  const inner = ('args' in node ? node.args : [node.arg]).map(nodesOf);
  if (inner.length === 0) return { count: 1, compared: [[]] };
  return {
    count: inner.reduce((sum, n) => sum + n.count, 1),
    compared: inner.flatMap((n) => n.compared),
  };
}

/**
 * The type of an operand; null for a field and for a name the signal does not give. An amount of money
 * is `object`, which no name has.
 */
function typeOfOperand(operand: Operand, names: Record<string, VarType>): string | null {
  if ('value' in operand) return typeof operand.value === 'string' ? 'text' : typeof operand.value;
  if (!('var' in operand) || !operand.var.startsWith('vars.')) return null;
  const name = operand.var.slice('vars.'.length);
  return Object.hasOwn(names, name) ? (names[name] ?? null) : null;
}

/** The condition as a new object, or null when it may not be stored. */
function conditionOf(value: unknown, names: Record<string, VarType>): Filter | null {
  try {
    const when = parseExpr(value);
    // A member the parser read past (`__proto__`, one of a prototype) makes the two texts differ.
    if (canonicalJson(when) !== canonicalJson(value)) return null;
    const { count, compared } = nodesOf(when.root);
    if (count > MAX_CONDITION_NODES) return null;
    for (const operands of compared) {
      const types = operands.map((operand) => typeOfOperand(operand, names));
      // Two types side by side do not throw: `evaluate` reads the name as missing. That part then holds
      // never or always, as one that reads no name does (`wasteful` eq "true" is a brake that is off).
      if (types.includes(null) || new Set(types).size > 1) return null;
      if (!operands.some((operand) => 'var' in operand)) return null;
    }
    const vars = Object.fromEntries(
      Object.entries(names).map(([name, type]) => [name, SAMPLE[type]]),
    );
    evaluate(when, null, { user: { id: null }, now: '2000-01-01T00:00:00.000Z', vars });
    return when;
  } catch {
    return null;
  }
}

const at = (path: string, name: string) => (path === '' ? name : `${path}.${name}`);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The own members `names` of an object, each read once. Missing and unknown ones are `shape`. */
function membersOf(
  value: unknown,
  path: string,
  names: readonly string[],
  add: Add,
): Record<string, unknown> | null {
  if (!isObject(value)) {
    add('shape', path);
    return null;
  }
  for (const name of Object.keys(value)) {
    if (!names.includes(name)) add('shape', at(path, name));
  }
  const found: Record<string, unknown> = {};
  for (const name of names) {
    if (Object.hasOwn(value, name)) found[name] = value[name];
    else add('shape', at(path, name));
  }
  return found;
}

/** The member `name` when it is one of `words`; anything else that stands there is `shape`. */
function wordAt<Word extends string>(
  found: Record<string, unknown>,
  name: string,
  words: readonly Word[],
  path: string,
  add: Add,
): Word | null {
  if (!Object.hasOwn(found, name)) return null;
  const word = words.find((w) => w === found[name]);
  if (word === undefined) add('shape', at(path, name));
  return word ?? null;
}

function paramsIn(
  value: unknown,
  signal: Signal | null,
  path: string,
  add: Add,
): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isObject(value)) {
    add('shape', path);
    return out;
  }
  if (signal === null) return out;
  const table = RANGES[signal];
  for (const [name, given] of Object.entries(value)) {
    const limits = Object.hasOwn(table, name) ? table[name] : undefined;
    if (!limits) add('param_unknown', at(path, name));
    else if (typeof given !== 'number') add('shape', at(path, name));
    else if (
      !(given >= limits.low && given <= limits.high) ||
      (limits.whole && !Number.isInteger(given))
    ) {
      add('param_range', at(path, name));
    } else out[name] = given + 0; // -0 goes on as 0
  }
  // `minPoints`, as given or as filled in, is never above `window`, as given or as filled in.
  if (signal === 'anomaly') {
    const filled = { ...signalDefaults(signal), ...out };
    if ((filled.minPoints as number) > (filled.window as number)) {
      add('param_range', at(path, 'minPoints'));
    }
  }
  return out;
}

const RULE_MEMBERS = ['version', 'signal', 'level', 'params', 'when', 'then'] as const;

/** One rule under `key`. The answer counts only when nothing was added. */
function ruleAt(key: PolicyKey, value: unknown, path: string, add: Add): PolicyRule | null {
  const found = membersOf(value, path, RULE_MEMBERS, add);
  if (!found) return null;
  if (Object.hasOwn(found, 'version') && found.version !== 1) add('shape', at(path, 'version'));
  const signal = wordAt(found, 'signal', SIGNALS, path, add);
  const level = wordAt(found, 'level', LEVELS, path, add);
  let action: Action | null = null;
  if (Object.hasOwn(found, 'then')) {
    const then = membersOf(found.then, at(path, 'then'), ['do'], add);
    if (then) action = wordAt(then, 'do', ACTIONS, at(path, 'then'), add);
  }
  if (signal && level && action) {
    const row = ROWS[key];
    if (signal !== row[0] || level !== row[1] || action !== row[2]) add('pair', path);
  }
  const params = Object.hasOwn(found, 'params')
    ? paramsIn(found.params, signal, at(path, 'params'), add)
    : {};
  let when: Filter | null = null;
  if (signal && Object.hasOwn(found, 'when')) {
    // Without a known level the names are those of the key's row; `shape` is already said.
    when = conditionOf(found.when, varsOf(signal, level ?? ROWS[key][1]));
    if (!when) add('when', at(path, 'when'));
  }
  if (!signal || !level || !action || !when) return null;
  // biome-ignore lint/suspicious/noThenProperty: `then` is the rule's member of Q41.1310
  return { version: 1, signal, level, params, when, then: { do: action } };
}

/** Runs a check and lists its problems in the order of their paths. It never throws. */
function checked<T>(check: (add: Add) => T | null): { value: T | null; problems: RuleProblem[] } {
  const problems: RuleProblem[] = [];
  let value: T | null = null;
  try {
    value = check((code, path) => problems.push({ code, path }));
  } catch {
    // Only an object that no JSON text gives gets here (a member that throws when it is read).
    problems.push({ code: 'shape', path: '' });
  }
  problems.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { value: problems.length === 0 ? value : null, problems };
}

/** One rule of one tenant. The switch is not part of it, so `always_on` cannot arise. */
export function checkRule(
  key: PolicyKey,
  value: unknown,
  input: { cleared: boolean },
): { rule: PolicyRule | null; problems: RuleProblem[] } {
  const result = checked((add) => {
    if (!POLICY_KEYS.includes(key)) {
      add('key', '');
      return null;
    }
    if (key === 'move_between_platforms' && input.cleared !== true) add('not_cleared', '');
    return ruleAt(key, value, '', add);
  });
  return { rule: result.value, problems: result.problems };
}

function entryAt(
  key: PolicyKey,
  value: unknown,
  cleared: boolean,
  add: Add,
): RuleSet['rules'][PolicyKey] | null {
  const path = at('rules', key);
  const found = membersOf(value, path, ['enabled', 'rule'], add);
  if (!found) return null;
  const { enabled } = found;
  if (Object.hasOwn(found, 'enabled')) {
    if (typeof enabled !== 'boolean') add('shape', at(path, 'enabled'));
    else if (key === 'stop_waste' && !enabled) add('always_on', at(path, 'enabled'));
    else if (key === 'move_between_platforms' && enabled && !cleared) {
      add('not_cleared', at(path, 'enabled'));
    }
  }
  const rule = Object.hasOwn(found, 'rule') ? ruleAt(key, found.rule, at(path, 'rule'), add) : null;
  return typeof enabled === 'boolean' && rule ? { enabled, rule } : null;
}

/** A whole rule set, as a new object that holds what was checked and nothing else. */
export function checkRuleSet(
  value: unknown,
  input: { cleared: boolean },
): { set: RuleSet | null; problems: RuleProblem[] } {
  const result = checked<RuleSet>((add) => {
    const found = membersOf(value, '', ['version', 'rules'], add);
    if (!found) return null;
    if (Object.hasOwn(found, 'version') && found.version !== 1) add('shape', 'version');
    if (!Object.hasOwn(found, 'rules')) return null;
    const { rules } = found;
    if (!isObject(rules)) {
      add('shape', 'rules');
      return null;
    }
    for (const name of Object.keys(rules)) {
      if (!(POLICY_KEYS as readonly string[]).includes(name)) add('key', at('rules', name));
    }
    const entries: [PolicyKey, RuleSet['rules'][PolicyKey] | null][] = [];
    for (const key of POLICY_KEYS) {
      if (!Object.hasOwn(rules, key)) add('key', at('rules', key));
      else entries.push([key, entryAt(key, rules[key], input.cleared === true, add)]);
    }
    return { version: 1, rules: Object.fromEntries(entries) as RuleSet['rules'] };
  });
  return { set: result.value, problems: result.problems };
}

/** SHA-256 (hex) of the canonical JSON: one text per set whatever the order of its members. */
export function hashRuleSet(set: RuleSet): string {
  return createHash('sha256').update(canonicalJson(set)).digest('hex');
}
