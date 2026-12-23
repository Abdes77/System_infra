// The cases of rule sets and the attacks are the specification of later steps. This file checks the
// cases themselves: exact members and types, and that every code, parameter and rule set the brief
// names has its case. The ranges of Q41.1310 are typed here again, so that no code is compared with itself.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { POLICY_KEYS, type PolicyRule } from '../../../src/advertising/policies/types.ts';
import { attackCase, cases, type RuleSetCase } from './cases/cases.ts';

const text = z.string().regex(/\S/);
const flag = z.boolean();
const CODES = [
  'shape',
  'key',
  'param_unknown',
  'param_range',
  'when',
  'pair',
  'always_on',
  'not_cleared',
] as const;
const ruleSet = {
  id: z.string().regex(/^R-\d+$/),
  title: text,
  why: text,
  // Any value at all, null included, but the member is there.
  value: z.unknown().refine((x) => x !== undefined),
  cleared: flag,
  expect: z.array(z.strictObject({ code: z.enum(CODES), path: z.string() })),
};
const RULE_SET = z.discriminatedUnion('tenant', [
  z.strictObject({ ...ruleSet, tenant: z.literal(true), key: z.enum(POLICY_KEYS) }),
  z.strictObject({ ...ruleSet, tenant: z.literal(false) }),
]);
const ATTACK = z.strictObject({
  id: z.string().regex(/^A-[1-9]\d*$/),
  title: text,
  given: text,
  attempt: text,
  expect: text,
  step: z.string().regex(/^TADPS\d{2}[a-d]?$/),
});

/** Q41.1310: smallest and largest value. The largest `minPoints` is `window`, 28 when it is left out. */
const RANGES: Record<PolicyRule['signal'], Record<string, [low: number, high: number]>> = {
  waste: {
    alpha: [0.001, 0.2],
    tolerance: [1, 5],
    minSpendMinor: [1000, 100_000],
    windowDays: [14, 90],
    minAgeDays: [7, 90],
    targetUsdCents: [500, 100_000],
    maxPerDay: [1, 5],
  },
  pacing: { under: [0.5, 1], over: [1, 1.5], minDay: [3, 10] },
  split: {
    maxShift: [0, 0.2],
    customerWeight: [0, 20],
    weight: [1, 1000],
    floor: [0.01, 0.5],
    minAgeDays: [7, 90],
  },
  fatigue: {
    recent: [3, 14],
    before: [14, 60],
    drop: [0.1, 0.9],
    minImpressions: [500, 1_000_000],
    z: [1.64, 10],
    maxPerDay: [1, 3],
  },
  anomaly: { window: [14, 90], minPoints: [7, 90], threshold: [2, 20] },
};
/** Q41.1315: the names a condition may read, by signal; of a split one for each level. */
const NAMES: Record<string, string[]> = {
  'waste, ad_group': [
    'wasteful',
    'probability',
    'expected',
    'spendMinor',
    'leads',
    'clicks',
    'ageDays',
  ],
  'pacing, account': ['state', 'ratio', 'dayOfMonth'],
  'split, campaign': ['campaigns'],
  'split, account': ['accounts'],
  'fatigue, ad': ['tired', 'recentRate', 'beforeRate', 'ageDays'],
  'anomaly, account': ['state', 'score', 'median', 'metric', 'value'],
};
const PARAMS = Object.entries(RANGES).flatMap(([signal, all]) =>
  Object.entries(all).map(([name, [low, high]]) => ({ signal, name, low, high })),
);

const list = cases('rule-sets');
const good = list.filter((c) => c.expect.length === 0);
const bad = list.filter((c) => c.expect.length > 0);

const members = (x: unknown): Record<string, unknown> =>
  typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {};
const own = (x: unknown, name: string): unknown =>
  Object.hasOwn(members(x), name) ? members(x)[name] : undefined;
/** The rules in a case: the one of a tenant, or all of a set. */
const rulesOf = (c: RuleSetCase): unknown[] =>
  c.tenant
    ? [c.value]
    : Object.values(members(own(c.value, 'rules'))).map((entry) => own(entry, 'rule'));
/** The values a parameter has in the rules of its signal. */
const given = (c: RuleSetCase, signal: string, name: string): unknown[] =>
  rulesOf(c)
    .filter((rule) => own(rule, 'signal') === signal)
    .map((rule) => own(own(rule, 'params'), name))
    .filter((value) => value !== undefined);
const only = (c: RuleSetCase, code: string, path: string) =>
  c.expect.length === 1 && c.expect[0]?.code === code && c.expect[0].path === path;
/** All objects and lists of a condition, itself included. */
const parts = (x: unknown): unknown[] =>
  typeof x === 'object' && x !== null ? [x, ...Object.values(x).flatMap(parts)] : [];
/** The nodes of a condition: what has an operator. */
const nodes = (c: RuleSetCase) =>
  parts(own(c.value, 'when')).filter((x) => own(x, 'op') !== undefined);
const has = (c: RuleSetCase, name: string, value: unknown) =>
  parts(c.value).some((x) => own(x, name) === value);

describe('the case files', () => {
  it('have ids that are unique over all files of the folder', () => {
    const files = readdirSync(join(import.meta.dirname, 'cases')).filter((f) => /\.json$/.test(f));
    expect(files).toEqual(expect.arrayContaining(['attacks.json', 'pace.json', 'rule-sets.json']));
    const ids = files.flatMap((f) => cases<{ id: string }>(f.slice(0, -5)).map((c) => c.id));
    expect(ids.filter((x, i) => ids.indexOf(x) !== i)).toEqual([]);
  });

  it.each([
    ['rule-sets', RULE_SET, 40],
    ['attacks', ATTACK, 30],
  ] as const)('%s: enough cases, each with exactly the members and types', (name, shape, least) => {
    const all: { id: string }[] = cases<{ id: string }>(name);
    expect(all.length).toBeGreaterThanOrEqual(least);
    for (const c of all) {
      const read = shape.safeParse(c);
      expect(read.success ? '' : `${c.id}: ${z.prettifyError(read.error)}`).toBe('');
    }
    // The check itself finds a member that is missing, misspelt, of another type or too many.
    const passed: string[] = [];
    for (const c of all) {
      expect(shape.safeParse({ ...c, surplus: 1 }).success).toBe(false);
      for (const [member, value] of Object.entries(c)) {
        const others = Object.fromEntries(Object.entries(c).filter(([m]) => m !== member));
        const copies = [others, { ...others, [`${member}x`]: value }];
        if (member !== 'value') copies.push({ ...c, [member]: { other: true } });
        if (copies.some((x) => shape.safeParse(x).success)) passed.push(`${c.id}: ${member}`);
      }
    }
    expect(passed).toEqual([]);
  });

  it('no attack and no rule set stands there twice', () => {
    for (const all of [
      list.map(({ value, cleared, tenant, key }) => JSON.stringify([value, cleared, tenant, key])),
      cases('attacks').map((c) => c.title),
      cases('attacks').map((c) => c.attempt),
    ]) {
      expect(all.filter((x, i) => all.indexOf(x) !== i)).toEqual([]);
    }
  });

  it('attackCase gives each attack, and throws for an unknown id', () => {
    for (const c of cases('attacks')) expect(attackCase(c.id)).toEqual(c);
    // Not written as a literal: the gate reads `attackCase('...')` in the tests as "run here".
    for (const id of ['A-0', `A-${cases('attacks').length + 1}`, 'R-01', '']) {
      expect(() => attackCase(id)).toThrow(`"${id}"`);
    }
  });
});

describe('what the rule sets cover', () => {
  it('at least 30 bad ones and 5 good ones, sets and rules of one tenant among both', () => {
    expect(bad.length).toBeGreaterThanOrEqual(30);
    expect(good.length).toBeGreaterThanOrEqual(5);
    for (const some of [bad, good]) expect(new Set(some.map((c) => c.tenant)).size).toBe(2);
  });

  it('every code occurs, alone in a case', () => {
    const alone = new Set(bad.filter((c) => c.expect.length === 1).map((c) => c.expect[0]?.code));
    expect(CODES.filter((code) => !alone.has(code))).toEqual([]);
  });

  it.each(PARAMS)('$signal, $name: refused below and above, allowed at both ends', (param) => {
    const { signal, name, low, high } = param;
    const most = (c: RuleSetCase) =>
      name === 'minPoints' ? Number(given(c, signal, 'window')[0] ?? 28) : high;
    const refused = bad.filter((c) => c.tenant && only(c, 'param_range', `params.${name}`));
    const has = (some: RuleSetCase[], test: (x: number, c: RuleSetCase) => boolean) =>
      some.some((c) => given(c, signal, name).some((x) => typeof x === 'number' && test(x, c)));
    expect(has(refused, (x) => x < low)).toBe(true);
    expect(has(refused, (x, c) => x > most(c))).toBe(true);
    expect(has(good, (x) => x === low)).toBe(true);
    expect(has(good, (x, c) => x === most(c))).toBe(true);
    // No good case is out of range, and none has a parameter that is not in the table.
    expect(has(good, (x, c) => x < low || x > most(c))).toBe(false);
  });

  it('good ones hold no parameter that the table does not name', () => {
    const named = new Set(PARAMS.map((x) => `${x.signal}.${x.name}`));
    for (const c of good) {
      for (const rule of rulesOf(c)) {
        const names = Object.keys(members(own(rule, 'params')));
        const strange = names.filter((name) => !named.has(`${own(rule, 'signal')}.${name}`));
        expect([c.id, strange]).toEqual([c.id, []]);
      }
    }
  });

  // A check that forgets a name, or takes it for another type, refuses one of these. A literal beside a
  // name would settle the type by itself; between two names only the sample values do.
  it.each(Object.entries(NAMES))('%s: a good rule compares each name with a name', (of, names) => {
    const read = good
      .flatMap(rulesOf)
      .filter((rule) => `${own(rule, 'signal')}, ${own(rule, 'level')}` === of)
      .flatMap((rule) => parts(own(rule, 'when')));
    const nameOf = (x: unknown) => String(own(x, 'var') ?? '').replace('vars.', '');
    const pairs = read
      .map((x) => [nameOf(own(x, 'left')), nameOf(own(x, 'right'))])
      .filter(([left, right]) => left && right);
    // `eq` holds for every type, so true and false are known by the bad cases that ask `gt` of them.
    const flags = ['wasteful', 'tired'];
    expect([...new Set(read.map(nameOf).filter(Boolean))].sort()).toEqual([...names].sort());
    expect(names.filter((name) => !flags.includes(name) && !pairs.flat().includes(name))).toEqual(
      [],
    );
  });

  it('every rule set the brief names', () => {
    const wanted: Record<string, (c: RuleSetCase) => boolean> = {
      'a parameter of the pace': (c) => only(c, 'param_unknown', 'params.raisePerMille'),
      'minPoints above window': (c) =>
        only(c, 'param_range', 'params.minPoints') &&
        Number(given(c, 'anomaly', 'minPoints')[0]) > Number(given(c, 'anomaly', 'window')[0]),
      '21 nodes': (c) => only(c, 'when', 'when') && nodes(c).length === 21,
      'a variable the signal does not give': (c) =>
        only(c, 'when', 'when') && has(c, 'var', 'vars.customers'),
      'gt on true and false': (c) =>
        only(c, 'when', 'when') &&
        nodes(c).some((x) => own(x, 'op') === 'gt') &&
        has(c, 'value', false),
      // No literal gives the type away: only a sample value of the right type makes `evaluate` throw.
      'gt between two names that are true or false': (c) =>
        only(c, 'when', 'when') &&
        nodes(c).some((x) => own(x, 'op') === 'gt') &&
        !parts(c.value).some((x) => own(x, 'value') !== undefined),
      'contains between two numbers': (c) =>
        only(c, 'when', 'when') &&
        nodes(c).some((x) => own(x, 'op') === 'contains') &&
        !parts(c.value).some((x) => own(x, 'value') !== undefined),
      'a field operand': (c) =>
        only(c, 'when', 'when') && parts(c.value).some((x) => own(x, 'field') !== undefined),
      'a prototype name as key': (c) => only(c, 'key', 'rules.constructor'),
      'a prototype name as parameter': (c) => only(c, 'param_unknown', 'params.__proto__'),
      'a prototype name as variable': (c) =>
        only(c, 'when', 'when') && has(c, 'var', 'vars.constructor'),
      'an amount in the action': (c) => only(c, 'shape', 'then.toMinor'),
      'an amount as a parameter': (c) =>
        c.expect.some((x) => x.code === 'param_unknown' && x.path === 'params.toMinor'),
      'a number as text': (c) =>
        only(c, 'shape', 'params.alpha') && typeof given(c, 'waste', 'alpha')[0] === 'string',
      'null for a number': (c) =>
        only(c, 'shape', 'params.alpha') && given(c, 'waste', 'alpha')[0] === null,
      'a list for a number': (c) =>
        only(c, 'shape', 'params.alpha') && Array.isArray(given(c, 'waste', 'alpha')[0]),
      'null for a set': (c) => !c.tenant && c.value === null,
      'null for a rule': (c) => c.tenant && c.value === null,
      'a list for a set': (c) => !c.tenant && Array.isArray(c.value),
      'a list for a rule': (c) => c.tenant && Array.isArray(c.value),
      'good: 20 nodes': (c) => c.expect.length === 0 && nodes(c).length === 20,
      'good: the most aggressive legal set': (c) =>
        c.expect.length === 0 &&
        rulesOf(c).length === POLICY_KEYS.length &&
        Object.values(members(own(c.value, 'rules'))).every((x) => own(x, 'enabled') === true) &&
        given(c, 'waste', 'alpha').every((x) => x === 0.2) &&
        given(c, 'waste', 'maxPerDay').every((x) => x === 5) &&
        given(c, 'pacing', 'under')[0] === 1 &&
        given(c, 'split', 'maxShift').every((x) => x === 0.2),
    };
    expect(Object.keys(wanted).filter((title) => !list.some(wanted[title] as never))).toEqual([]);
  });

  it('the problems of a case are in the order of their paths, and each path leads into the value', () => {
    for (const c of bad) {
      const paths = c.expect.map((x) => x.path);
      expect([c.id, paths]).toEqual([c.id, [...new Set(paths)].sort()]);
      for (const path of paths.filter(Boolean)) {
        // The last member may be the missing one; what it is missing from is there.
        let at = c.value;
        for (const name of path.split('.').slice(0, -1)) at = own(at, name);
        expect([c.id, path, typeof at]).toEqual([c.id, path, 'object']);
      }
    }
  });
});
