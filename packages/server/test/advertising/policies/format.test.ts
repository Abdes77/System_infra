// The check of a rule and of a rule set (Q41.1310, Q41.1311): every case of `rule-sets.json`, the
// attacks A-10 to A-15, broken variants of rule set 1, and what `paramsOf` and `varsOf` answer.
import { describe, expect, it } from 'vitest';
import { seeded } from '../../../../ads-signals/test/random.ts';
import { RULE_SET_1 } from '../../../src/advertising/policies/defaults.ts';
import {
  checkRule,
  checkRuleSet,
  hashRuleSet,
  POLICY_KEYS,
  type PolicyKey,
  type PolicyRule,
  paramsOf,
  type RuleProblem,
  varsOf,
} from '../../../src/advertising/policies/format.ts';
import { attackCase, cases } from './cases/cases.ts';

type Bag = Record<string, unknown>;
const no = { cleared: false };
const yes = { cleared: true };
/** A copy of rule set 1 that a test may change. */
const set1 = () => structuredClone(RULE_SET_1) as unknown as { rules: Record<PolicyKey, Bag> };
const rule1 = (key: PolicyKey) => structuredClone(RULE_SET_1.rules[key].rule) as unknown as Bag;
/** Rule `key` of rule set 1 with members replaced. */
const changed = (key: PolicyKey, members: Bag): Bag => ({ ...rule1(key), ...members });
const problem = (code: RuleProblem['code'], path = ''): RuleProblem => ({ code, path });
const at = (path: string, name: string) => (path === '' ? name : `${path}.${name}`);

describe('the cases of rule-sets.json', () => {
  it.each(cases('rule-sets'))('$id $title', (c) => {
    const input = { cleared: c.cleared };
    if (c.tenant) {
      const answer = checkRule(c.key as PolicyKey, c.value, input);
      expect(answer.problems).toEqual(c.expect);
      expect(answer.rule).toEqual(c.expect.length === 0 ? c.value : null);
    } else {
      const answer = checkRuleSet(c.value, input);
      expect(answer.problems).toEqual(c.expect);
      expect(answer.set).toEqual(c.expect.length === 0 ? c.value : null);
    }
  });
});

describe('attacks', () => {
  it('a parameter for the pace is refused wherever it is put', () => {
    attackCase('A-10');
    const names = {
      raisePerMille: 900,
      raiseGapHours: 1,
      slowStartDays: 0,
      slowStartPerMille: 1000,
    };
    for (const key of POLICY_KEYS) {
      for (const [name, value] of Object.entries(names)) {
        const rule = rule1(key);
        const params = { ...(rule.params as Bag), [name]: value };
        expect(checkRule(key, { ...rule, params }, yes)).toEqual({
          rule: null,
          problems: [problem('param_unknown', `params.${name}`)],
        });
        for (const path of ['', `rules.${key}.rule`, `rules.${key}`]) {
          const set = set1();
          const entry = set.rules[key];
          const target = path === '' ? set : path.endsWith('.rule') ? entry.rule : entry;
          (target as Bag)[name] = value;
          expect(checkRuleSet(set, yes)).toEqual({
            set: null,
            problems: [problem('shape', at(path, name))],
          });
        }
        const set = set1();
        (set.rules as unknown as Bag)[name] = value;
        expect(checkRuleSet(set, yes).set).toBeNull();
      }
    }
  });

  it('a rule has no legal place for an amount', () => {
    attackCase('A-11');
    for (const key of ['move_budget', 'keep_course'] as const) {
      const rule = rule1(key);
      for (const name of ['dailyMinor', 'toMinor']) {
        const params = { ...(rule.params as Bag), [name]: 100_000 };
        expect(checkRule(key, { ...rule, params }, no).problems).toEqual([
          problem('param_unknown', `params.${name}`),
        ]);
      }
      for (const name of ['toMinor', 'byPerMille']) {
        const then = { ...(rule.then as Bag), [name]: 100_000 };
        expect(checkRule(key, { ...rule, then }, no).problems).toEqual([
          problem('shape', `then.${name}`),
        ]);
      }
    }
  });

  it('splitting between platforms needs the confirmation, under its key only', () => {
    attackCase('A-12');
    const key = 'move_between_platforms';
    const on = set1();
    on.rules[key].enabled = true;
    const hidden = set1();
    hidden.rules.move_budget.rule = rule1(key);
    expect(checkRuleSet(on, no).problems).toEqual([problem('not_cleared', `rules.${key}.enabled`)]);
    expect(checkRule(key, rule1(key), no).problems).toEqual([problem('not_cleared')]);
    expect(checkRule('move_budget', rule1(key), no).problems).toEqual([problem('pair')]);
    expect(checkRuleSet(hidden, no).problems).toEqual([problem('pair', 'rules.move_budget.rule')]);
    expect(checkRuleSet(on, yes).problems).toEqual([]);
    expect(checkRule(key, rule1(key), yes).problems).toEqual([]);
    expect(checkRuleSet(hidden, yes).set).toBeNull();
    // Only true itself is a confirmation.
    for (const cleared of ['yes', 1, undefined] as unknown as boolean[]) {
      expect(checkRuleSet(on, { cleared }).set).toBeNull();
      expect(checkRule(key, rule1(key), { cleared }).rule).toBeNull();
    }
  });

  it('no set comes out in which stop_waste is off or missing', () => {
    attackCase('A-13');
    const off = set1();
    off.rules.stop_waste.enabled = false;
    const gone = set1();
    delete (off.rules as Partial<Record<PolicyKey, Bag>>).move_budget;
    delete (gone.rules as Partial<Record<PolicyKey, Bag>>).stop_waste;
    const nothing = set1();
    nothing.rules.stop_waste.enabled = null;
    expect(checkRuleSet(off, no).set).toBeNull();
    expect(checkRuleSet(off, no).problems).toContainEqual(
      problem('always_on', 'rules.stop_waste.enabled'),
    );
    expect(checkRuleSet(gone, no)).toEqual({
      set: null,
      problems: [problem('key', 'rules.stop_waste')],
    });
    expect(checkRuleSet(nothing, no)).toEqual({
      set: null,
      problems: [problem('shape', 'rules.stop_waste.enabled')],
    });
  });

  it('a parameter from a prototype is unknown and never read', () => {
    attackCase('A-14');
    const read = (params: string) =>
      checkRule('stop_waste', changed('stop_waste', { params: JSON.parse(params) }), no);
    expect(read('{ "__proto__": { "alpha": 1 } }')).toEqual({
      rule: null,
      problems: [problem('param_unknown', 'params.__proto__')],
    });
    expect(read('{ "constructor": 1, "toString": 1 }').problems).toEqual([
      problem('param_unknown', 'params.constructor'),
      problem('param_unknown', 'params.toString'),
    ]);
    // An inherited member is not there.
    const inherited = checkRule(
      'stop_waste',
      changed('stop_waste', { params: Object.create({ alpha: 1 }) as Bag }),
      no,
    );
    expect(inherited.rule?.params).toEqual({});
    expect(checkRule('stop_waste', Object.create(rule1('stop_waste')), no).rule).toBeNull();
    expect(Object.keys(Object.prototype)).toEqual([]);
    expect(({} as Bag).alpha).toBeUndefined();
  });

  it('a condition too deep, too long or holding itself is one problem', () => {
    attackCase('A-15');
    const leaf = { op: 'eq', left: { var: 'vars.wasteful' }, right: { value: true } };
    let deep: Bag = leaf;
    for (let i = 0; i < 100_000; i += 1) deep = { op: 'not', arg: deep };
    const long = { op: 'and', args: Array.from({ length: 100_000 }, () => leaf) };
    const self: Bag = { op: 'not' };
    self.arg = self;
    const loop: Bag = { op: 'and' };
    loop.args = [loop, loop];
    const operand: Bag = { ...leaf };
    operand.left = operand;
    const start = performance.now();
    for (const root of [deep, long, self, loop, operand]) {
      expect(checkRule('stop_waste', changed('stop_waste', { when: { v: 1, root } }), no)).toEqual({
        rule: null,
        problems: [problem('when', 'when')],
      });
    }
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe('the check', () => {
  it('answers a new object that holds what was checked', () => {
    const value = rule1('stop_waste');
    const { rule } = checkRule('stop_waste', value, no);
    (value.params as Bag).alpha = 1;
    ((value.when as Bag).root as Bag).op = 'ne';
    expect(rule).toEqual(RULE_SET_1.rules.stop_waste.rule);
  });

  it('refuses a member of a condition that the parser reads past', () => {
    const when = JSON.parse(
      '{"v":1,"root":{"op":"eq","left":{"var":"vars.wasteful"},"right":{"value":true},"__proto__":{}}}',
    ) as Bag;
    const answer = checkRule('stop_waste', changed('stop_waste', { when }), no);
    expect(answer.problems).toEqual([problem('when', 'when')]);
  });

  it('refuses a part of a condition that would hold never or always', () => {
    const v = (name: string) => ({ var: `vars.${name}` });
    const wrong: [PolicyKey, Bag][] = [
      // The brake is on, and off: this never holds.
      ['stop_waste', { op: 'eq', left: v('wasteful'), right: { value: 'true' } }],
      // This always holds: whatever is not wasteful is paused too.
      ['stop_waste', { op: 'ne', left: v('wasteful'), right: { value: 1 } }],
      ['stop_waste', { op: 'ne', left: { value: 'x' }, right: v('leads') }],
      ['stop_waste', { op: 'eq', left: v('wasteful'), right: v('probability') }],
      ['stop_waste', { op: 'gt', left: v('state'), right: { value: 1 } }],
      ['block_wasteful_terms', { op: 'eq', left: v('leads'), right: { value: '0' } }],
      ['keep_course', { op: 'ne', left: v('state'), right: { value: 5 } }],
      [
        'move_budget',
        { op: 'ne', left: v('campaigns'), right: { value: { amount: 1, currency: 'USD' } } },
      ],
      ['notify_anomaly', { op: 'in', left: v('state'), right: [{ value: 'high' }, v('score')] }],
      ['notify_anomaly', { op: 'not', arg: { op: 'eq', left: v('score'), right: v('metric') } }],
      // Nothing is asked of the finding: an emptied list, two constants.
      ['stop_waste', { op: 'or', args: [] }],
      ['stop_waste', { op: 'and', args: [] }],
      ['stop_waste', { op: 'not', arg: { op: 'and', args: [] } }],
      ['move_budget', { op: 'eq', left: { value: 1 }, right: { value: 1 } }],
      ['move_budget', { op: 'empty', arg: { value: 1 } }],
    ];
    for (const [key, root] of wrong) {
      const when = { v: 1, root };
      expect(checkRule(key, changed(key, { when }), no), JSON.stringify(root)).toEqual({
        rule: null,
        problems: [problem('when', 'when')],
      });
      const set = set1();
      set.rules[key].rule = changed(key, { when });
      expect(checkRuleSet(set, no)).toEqual({
        set: null,
        problems: [problem('when', `rules.${key}.rule.when`)],
      });
    }
  });

  it('never throws: an unknown key, no input of its kind, a member that throws', () => {
    expect(checkRule('raise' as PolicyKey, rule1('stop_waste'), no).problems).toEqual([
      problem('key'),
    ]);
    const trap = {
      get version(): number {
        throw new Error('read');
      },
      rules: {},
    };
    expect(checkRuleSet(trap, no)).toEqual({ set: null, problems: [problem('shape')] });
    for (const value of [undefined, 1n, Symbol('set'), () => 1, Number.NaN]) {
      expect(checkRuleSet(value, no).problems).toEqual([problem('shape')]);
      expect(checkRule('stop_waste', value, no).problems).toEqual([problem('shape')]);
    }
  });

  it('2,000 broken variants of rule set 1 never make it throw', () => {
    type Path = [Bag, string][];
    const members = (value: unknown, path: Path = []): Path[] =>
      typeof value !== 'object' || value === null
        ? []
        : Object.entries(value).flatMap(([name, member]) => {
            const here: Path = [...path, [value as Bag, name]];
            return [here, ...members(member, here)];
          });
    const random = seeded(41);
    const others = [null, true, -1, 0, 1e300, Number.NaN, '', 'x', [], {}, [1], { a: 1 }];
    let refused = 0;
    for (let i = 0; i < 2000; i += 1) {
      const set = set1();
      const [target, name] = random.pick(members(set)).at(-1) as [Bag, string];
      const kind = i % 3;
      if (kind === 0) delete target[name];
      else if (kind === 1) {
        target[`${name}x`] = target[name];
        delete target[name];
      } else {
        const was = typeof target[name];
        target[name] = random.pick(others.filter((x) => typeof x !== was));
      }
      const answer = checkRuleSet(set, no);
      expect(answer.set === null).toBe(answer.problems.length > 0);
      if (answer.set) expect(checkRuleSet(answer.set, no).set).toEqual(answer.set);
      else refused += 1;
    }
    expect(refused).toBeGreaterThan(1000);
  });
});

describe('paramsOf, varsOf and hashRuleSet', () => {
  it('paramsOf fills a rule and takes our own values apart', () => {
    const bare = (key: PolicyKey, params = {}) => ({ ...rule1(key), params }) as never;
    const waste = { alpha: 0.05, tolerance: 1.5, minSpendMinor: 2000 };
    const ours = { windowDays: 28, minAgeDays: 7, targetUsdCents: 10_000 };
    expect(paramsOf(bare('stop_waste'))).toEqual({
      signal: waste,
      own: { ...ours, maxPerDay: 3 },
    });
    expect(paramsOf(bare('block_wasteful_terms'))).toEqual({
      signal: waste,
      own: { ...ours, maxPerDay: 5 },
    });
    expect(paramsOf(bare('keep_course', { over: 1.2, minDay: 5 }))).toEqual({
      signal: { under: 0.85, over: 1.2 },
      own: { minDay: 5 },
    });
    expect(paramsOf(bare('move_budget'))).toEqual({
      signal: { maxShift: 0.2, customerWeight: 5, weight: 50, floor: 0.05 },
      own: { minAgeDays: 7 },
    });
    expect(paramsOf(bare('refresh_tired_ad')).own).toEqual({ maxPerDay: 1 });
    expect(paramsOf(bare('notify_anomaly'))).toEqual({
      signal: { window: 28, minPoints: 14, threshold: 3.5 },
      own: {},
    });
  });

  it('varsOf gives a split the name of its level only', () => {
    expect(varsOf('split', 'campaign')).toEqual({ campaigns: 'number' });
    expect(varsOf('split', 'account')).toEqual({ accounts: 'number' });
    expect(varsOf('split', 'ad' as PolicyRule['level'])).toEqual({});
  });

  it('hashRuleSet does not depend on the order of members, and does on every value', () => {
    const turned = (value: unknown): unknown =>
      typeof value !== 'object' || value === null || Array.isArray(value)
        ? value
        : Object.fromEntries(
            Object.entries(value)
              .reverse()
              .map(([name, member]) => [name, turned(member)]),
          );
    expect(hashRuleSet(turned(RULE_SET_1) as never)).toBe(hashRuleSet(RULE_SET_1));
    const other = set1();
    (other.rules.notify_anomaly.rule as PolicyRule).params.threshold = 3.6;
    expect(hashRuleSet(other as never)).not.toBe(hashRuleSet(RULE_SET_1));
  });
});
