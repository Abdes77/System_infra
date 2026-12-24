// Rule set 1 (Q41.1311): the check passes it, its hash is the literal, the signals take its
// parameters, and nothing in it or in the check is named after a constant of the pace (Q41.1301).
import { anomaly, fatigue, pacing, splitBudget, waste } from '@erp/ads-signals';
import { describe, expect, it } from 'vitest';
import { PACE } from '../../../src/advertising/pace.ts';
import { RULE_SET_1, RULE_SET_1_HASH } from '../../../src/advertising/policies/defaults.ts';
import {
  checkRuleSet,
  hashRuleSet,
  POLICY_KEYS,
  type PolicyRule,
  paramsOf,
  varsOf,
} from '../../../src/advertising/policies/format.ts';
import { cases } from './cases/cases.ts';

const rules = POLICY_KEYS.map((key) => RULE_SET_1.rules[key].rule);
const day = '2026-12-01';

/** One call of the rule's signal, with data that does not matter. */
const call: Record<PolicyRule['signal'], (p: never) => unknown> = {
  waste: (p) => waste({ spendMinor: 1, leads: 0, targetCostMinor: 1 }, p),
  pacing: (p) =>
    pacing(
      {
        limitMinor: 1,
        spentMinor: 1,
        dayOfMonth: 3,
        daysInMonth: 31,
        currentDailyMinor: 1,
      },
      p,
    ),
  anomaly: (p) => anomaly({ id: 'a', days: [] }, 'spend', day, p),
  fatigue: (p) => fatigue({ id: 'a', days: [] }, day, p),
  split: (p) => splitBudget([], 0, p),
};

describe('rule set 1', () => {
  it('passes the check without a confirmation, and is the set worked out by hand', () => {
    expect(checkRuleSet(RULE_SET_1, { cleared: false })).toEqual({
      set: RULE_SET_1,
      problems: [],
    });
    expect(RULE_SET_1).toEqual(cases('rule-sets').find((c) => c.id === 'R-01')?.value);
    expect(RULE_SET_1.rules.move_between_platforms.enabled).toBe(false);
  });

  it('has the hash that is written down', () => {
    expect(hashRuleSet(RULE_SET_1)).toBe(RULE_SET_1_HASH);
    expect(RULE_SET_1_HASH).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is frozen at every depth', () => {
    const open = (value: unknown): boolean =>
      typeof value === 'object' &&
      value !== null &&
      (!Object.isFrozen(value) || Object.values(value).some(open));
    expect(open(RULE_SET_1)).toBe(false);
  });

  it('writes every parameter out', () => {
    for (const rule of rules) {
      const { signal, own } = paramsOf(rule);
      expect(rule.params).toEqual({ ...signal, ...own });
    }
  });

  it('gives every signal parameters it accepts', () => {
    for (const rule of rules) {
      expect(() => call[rule.signal](paramsOf(rule).signal as never)).not.toThrow();
    }
    // The signal does refuse a name it does not know, so the lines above say something.
    expect(() =>
      call.waste({ ...paramsOf(rules[0] as PolicyRule).signal, x: 1 } as never),
    ).toThrow();
  });

  it('names no parameter, variable or own value after a member of PACE', () => {
    const names = rules.flatMap((rule) => [
      ...Object.keys(paramsOf(rule).signal),
      ...Object.keys(paramsOf(rule).own),
      ...Object.keys(varsOf(rule.signal, rule.level)),
    ]);
    // The check accepts no other parameter than these, so they are all there are.
    const pace = Object.keys(PACE).map((name) => name.toLowerCase());
    expect(pace.length).toBeGreaterThan(0);
    expect(names.filter((name) => pace.includes(name.toLowerCase()))).toEqual([]);
  });
});
