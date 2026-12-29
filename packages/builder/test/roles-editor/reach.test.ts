// KU2a, the pure half: every stored rule comes back from the reach the editor shows as it was,
// a change of one action leaves the rest of the role alone, and nothing written is wider than what
// was chosen.
import { applyOps, type ConfigDoc, type RoleBody } from '@erp/config';
import { describe, expect, it } from 'vitest';
import type { ConditionField } from '../../src/condition/index.ts';
import { OWN_RECORDS, type RoleRules, setFieldAccess } from '../../src/roles-editor/model.ts';
import {
  type Reach,
  type RuleChange,
  reachOf,
  ruleAt,
  ruleOf,
  withRule,
} from '../../src/roles-editor/reach.ts';
import {
  BRANCH,
  COMPANY,
  CONTACTS,
  FIELDS,
  KEPT_CASES,
  KEPT_RULES,
  LINK_FIELDS,
  REFUSED_CASES,
  SELLER,
  STATUS,
  TITLE,
  TYPE_ID,
} from '../condition/cases.ts';
import { KEPT_LINK_RULES } from './link-rules.ts';

const OTHER_TYPE = '0190f302-0000-7000-8000-00000000d001';
const ruleNamed = (name: string): unknown => {
  const found = KEPT_RULES.find((r) => r.name === name);
  if (!found) throw new Error(`no rule "${name}"`);
  return found.rule;
};
const reach = (rule: unknown) => reachOf(rule, FIELDS, 'none');

describe('a stored rule as a reach', () => {
  it('names the reach of every rule the choices stand for', () => {
    const expected: Record<string, Reach> = {
      'every record': { kind: 'all' },
      'own records': { kind: 'own' },
      'records owned by colleagues': { kind: 'colleagues' },
      'records of my units': { kind: 'units', fieldId: BRANCH, below: false },
      'records of my units and below': { kind: 'units', fieldId: BRANCH, below: true },
      'records linked through a field': { kind: 'linked', fieldIds: [COMPANY] },
      'records linked through one field or another': {
        kind: 'linked',
        fieldIds: [CONTACTS, COMPANY],
      },
      'records linked through 20 fields': {
        kind: 'linked',
        fieldIds: LINK_FIELDS.map((f) => f.id),
      },
    };
    for (const [name, want] of Object.entries(expected)) {
      expect(reach(ruleNamed(name)), name).toStrictEqual(want);
    }
    for (const { name, rule } of KEPT_RULES) {
      const kind = reach(rule).kind;
      if (name.startsWith('not allowed')) {
        expect(reach(rule), name).toStrictEqual({ kind: 'none', stored: rule });
      } else if (expected[name] === undefined) expect(['condition', 'kept'], name).toContain(kind);
    }
  });

  it('is a condition only where the lines show it, and kept where links stand beside it', () => {
    for (const c of KEPT_CASES) {
      const rule = { allow: true, when: c.when };
      const { kind } = reachOf(rule, c.fields, 'none');
      if (c.shown === 'kept') expect(kind, c.name).toBe('kept');
      else expect(['condition', 'own', 'units', 'colleagues'], c.name).toContain(kind);
    }
    expect(reach(ruleNamed('linked records that match a condition')).kind).toBe('kept');
    expect(reach({ allow: true, when: OWN_RECORDS, via: [{ field: COMPANY }] }).kind).toBe('kept');
  });

  it('is kept where a link names an action, `read` included, and never plain links', () => {
    expect(KEPT_LINK_RULES.length).toBeGreaterThanOrEqual(7);
    for (const { name, rule } of KEPT_LINK_RULES) {
      const want: Reach = rule.allow ? { kind: 'kept', rule } : { kind: 'none', stored: rule };
      for (const absent of ['none', 'read'] as const) {
        expect(reachOf(rule, FIELDS, absent), name).toStrictEqual(want);
      }
    }
  });

  it('knows units only by a unit field of the type', () => {
    const when = (field: string) => ({
      v: 1,
      root: { op: 'in', left: { field }, right: [{ var: 'user.orgUnits' }] },
    });
    expect(reach({ allow: true, when: when(SELLER) }).kind).toBe('kept');
    expect(reachOf({ allow: true, when: when(BRANCH) }, [], 'none').kind).toBe('kept');
    const second: ConditionField = { id: TITLE, type: 'orgUnit', name: { en: 'Second' } };
    expect(reachOf({ allow: true, when: when(TITLE) }, [...FIELDS, second], 'none')).toEqual({
      kind: 'units',
      fieldId: TITLE,
      below: false,
    });
  });

  it('reads no rule as nothing, and as reading where that is what it means', () => {
    expect(reachOf(undefined, FIELDS, 'none')).toStrictEqual({ kind: 'none' });
    expect(reachOf(undefined, FIELDS, 'read')).toStrictEqual({ kind: 'asRead' });
  });

  it('never reads a rule it does not know as every record', () => {
    const odd: unknown[] = [
      null,
      'all',
      [],
      {},
      { allow: 'yes' },
      { allow: true, note: 'x' },
      { allow: true, when: null },
      { allow: true, when: {} },
      { allow: true, via: [] },
      { allow: true, via: { field: COMPANY } },
      { allow: true, via: [{ field: COMPANY, when: null }] },
      { allow: true, via: [COMPANY] },
      { allow: true, via: [{ field: COMPANY, action: 'delete' }] },
      { allow: true, via: [{ action: 'update' }] },
      ...REFUSED_CASES.map((c) => ({ allow: true, when: c.when })),
    ];
    for (const rule of odd) {
      const read = reach(rule);
      expect(read, JSON.stringify(rule)).toStrictEqual({ kind: 'kept', rule });
      expect(ruleOf(read, 'none')).toStrictEqual({ set: rule });
    }
  });
});

describe('a reach as the rule to store', () => {
  const rules = [
    ...[...KEPT_RULES, ...KEPT_LINK_RULES].map((r) => ({ ...r, fields: FIELDS })),
    ...KEPT_CASES.map((c) => ({ ...c, rule: { allow: true, when: c.when } as unknown })),
  ];
  it('gives back every stored rule as it was', () => {
    expect(rules.length).toBeGreaterThanOrEqual(59);
    for (const { name, rule, fields } of rules) {
      for (const absent of ['none', 'read'] as const) {
        expect(ruleOf(reachOf(rule, fields, absent), absent), name).toStrictEqual({ set: rule });
      }
    }
    for (const absent of ['none', 'read'] as const) {
      expect(ruleOf(reachOf(undefined, FIELDS, absent), absent)).toStrictEqual({ remove: true });
    }
  });

  it('gives back the reach of every new rule', () => {
    const chosen: Reach[] = [
      { kind: 'all' },
      { kind: 'own' },
      { kind: 'colleagues' },
      { kind: 'units', fieldId: BRANCH, below: false },
      { kind: 'units', fieldId: BRANCH, below: true },
      { kind: 'linked', fieldIds: [COMPANY, CONTACTS] },
    ];
    for (const want of chosen) {
      const change = ruleOf(want, 'none');
      expect('set' in change && reach(change.set), want.kind).toStrictEqual(want);
    }
  });

  it('a new "not allowed" removes the entry, and is written for `export`', () => {
    expect(ruleOf({ kind: 'none' }, 'none')).toStrictEqual({ remove: true });
    expect(ruleOf({ kind: 'none' }, 'read')).toStrictEqual({ set: { allow: false } });
    expect(ruleOf({ kind: 'asRead' }, 'read')).toStrictEqual({ remove: true });
    const stored = { allow: false, when: OWN_RECORDS };
    expect(ruleOf({ kind: 'none', stored }, 'none')).toStrictEqual({ set: stored });
    expect(ruleOf({ kind: 'none', stored }, 'read')).toStrictEqual({ set: stored });
  });

  it('links without a field are refused by the draft, never every record', () => {
    const change = ruleOf({ kind: 'linked', fieldIds: [] }, 'none');
    expect(change).toStrictEqual({ set: { allow: true, via: [] } });
    expect(() => saved(withRule({}, TYPE_ID, 'read', change))).toThrow();
    expect(saved(withRule({}, TYPE_ID, 'read', { set: { allow: true } }))).toBeDefined();
  });
});

/** The rules of a role as the draft holds them after it was saved with `rules`. */
function saved(rules: RoleRules): RoleRules {
  const id = '0190f302-0000-7000-8000-00000000d0c1';
  const doc = applyOps(
    {
      owner: 'tenant',
      layers: [],
      base: { schemaVersion: 1, objects: [] },
      doc: { schemaVersion: 1, objects: [] } satisfies ConfigDoc,
    },
    [
      {
        op: 'add',
        object: { id, kind: 'role', key: 'x_r', body: { name: { en: 'R' }, grants: {}, rules } },
      },
    ],
  );
  const [role] = doc.objects;
  if (!role) throw new Error('the role is not in the draft');
  return (role.body as RoleBody).rules;
}

describe('one action changed', () => {
  const denied = { allow: false } as const;
  const type = {
    read: { allow: true },
    create: denied,
    fields: { [TITLE]: 'hidden' },
    tags: { financial: 'readonly' },
    actions: { export: denied, approve: { allow: true, when: OWN_RECORDS } },
  } as RoleRules[string];
  const rules: RoleRules = { [TYPE_ID]: type, [OTHER_TYPE]: { read: { allow: true } } };
  const set: RuleChange = { set: { allow: true, via: [{ field: COMPANY }] } };

  it('leaves every other member of the type rule, and every other type, as it is', () => {
    const before = structuredClone(rules);
    for (const action of ['read', 'create', 'update', 'delete']) {
      const { [action as 'read']: _old, ...others } = type;
      for (const change of [set, { remove: true } as const]) {
        const next = withRule(rules, TYPE_ID, action, change);
        const { [action as 'read']: now, ...rest } = next[TYPE_ID] ?? {};
        expect(rest, action).toStrictEqual(others);
        expect(now, action).toStrictEqual('set' in change ? change.set : undefined);
        expect(next[OTHER_TYPE]).toBe(rules[OTHER_TYPE]);
        expect(Object.keys(next)).toEqual(Object.keys(rules));
      }
    }
    expect(rules).toStrictEqual(before);
  });

  it('changes a named action by `actions.<key>` and leaves the other ones', () => {
    const next = withRule(rules, TYPE_ID, 'actions.approve', set);
    expect(next[TYPE_ID]).toStrictEqual({
      ...type,
      actions: { export: denied, approve: 'set' in set ? set.set : undefined },
    });
    expect(ruleAt(next, TYPE_ID, 'actions.export')).toStrictEqual(denied);
    const without = withRule(rules, TYPE_ID, 'actions.export', { remove: true });
    expect(without[TYPE_ID]).toStrictEqual({
      ...type,
      actions: { approve: type?.actions?.approve },
    });
    // A named action may have the name of a built-in member.
    expect(ruleAt(rules, TYPE_ID, 'actions.constructor')).toBeUndefined();
    expect(ruleAt({}, TYPE_ID, 'actions.export')).toBeUndefined();
  });

  it('an entry that is left empty goes, and one that was not there changes nothing', () => {
    const only: RoleRules = { [TYPE_ID]: { actions: { export: denied } } };
    expect(withRule(only, TYPE_ID, 'actions.export', { remove: true })).toStrictEqual({});
    expect(withRule({ [TYPE_ID]: { read: denied } }, TYPE_ID, 'read', { remove: true })).toEqual(
      {},
    );
    expect(withRule(only, TYPE_ID, 'read', { remove: true })).toBe(only);
    expect(withRule(only, OTHER_TYPE, 'actions.export', { remove: true })).toBe(only);
    expect(withRule({}, TYPE_ID, 'actions.export', { set: denied })).toStrictEqual(only);
  });

  it('a field choice keeps every stored rule too, "not allowed" included', () => {
    const next = setFieldAccess(rules, TYPE_ID, STATUS, 'readonly');
    expect(next[TYPE_ID]).toStrictEqual({
      ...type,
      fields: { [TITLE]: 'hidden', [STATUS]: 'readonly' },
    });
    expect(setFieldAccess(next, TYPE_ID, STATUS, 'visible')).toStrictEqual(rules);
    const { fields: _fields, ...rest } = type;
    expect(setFieldAccess(rules, TYPE_ID, TITLE, 'visible')[TYPE_ID]).toStrictEqual(rest);
  });
});
