// What a role for customers reaches: each choice written and read back to the same rule, and what no
// choice stands for kept as it is by every other change.
import { applyOps, type LiveObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import { VIA_BRANCHES_MAX } from '../../../permissions/src/contract.ts';
import {
  addRoleOps,
  OWN_RECORDS,
  type RoleRules,
  RULE_ACTIONS,
  setFieldAccess,
  type TypeRule,
} from '../../src/roles-editor/model.ts';
import {
  LINKS_MAX,
  linkFieldsOf,
  linkOpens,
  mayLink,
  PORTAL_RECORD,
  REACHES,
  type Reach,
  reachOf,
  setReach,
  setReachWhen,
  withoutGrants,
} from '../../src/roles-editor/portal-model.ts';

const [QUOTE, CONTACT, COMPANY, F1, F2, NAME] = [
  newId(),
  newId(),
  newId(),
  newId(),
  newId(),
  newId(),
];
const when = { v: 1 as const, root: { op: 'empty', arg: { field: NAME } } } as never;

describe('a new role', () => {
  const made = (audience?: 'members' | 'portal') => {
    const [op] = addRoleOps(
      { id: newId(), name: { en: 'Customer' }, ...(audience ? { audience } : {}) },
      new Set(),
    );
    if (op?.op !== 'add') throw new Error('no add');
    return op;
  };
  it('says that it is for customers, and says nothing for members', () => {
    expect(made('portal').object.body).toEqual({
      name: { en: 'Customer' },
      audience: 'portal',
      grants: {},
      rules: {},
    });
    expect(made('members').object.body).not.toHaveProperty('audience');
    expect(made().object.body).not.toHaveProperty('audience');
    const base = { schemaVersion: 1 as const, objects: [] };
    const doc = applyOps({ owner: 'tenant', layers: [], base, doc: null }, [made('portal')]);
    expect(doc.objects).toHaveLength(1);
  });
});

describe('the reach of an action', () => {
  const written: [Reach, string[], TypeRule['read']][] = [
    ['none', [], undefined],
    ['record', [], { allow: true, when: PORTAL_RECORD }],
    ['linked', [F1], { allow: true, via: [{ field: F1 }] }],
    ['linked', [F2, F1], { allow: true, via: [{ field: F2 }, { field: F1 }] }],
    ['own', [], { allow: true, when: OWN_RECORDS }],
    ['all', [], { allow: true }],
  ];

  it.each(written)(
    '%s through %j is written and read back to the same rule',
    (reach, via, rule) => {
      for (const action of RULE_ACTIONS) {
        const rules = setReach({}, QUOTE, action, reach, via);
        expect(rules[QUOTE]?.[action]).toEqual(rule);
        const stored = JSON.parse(JSON.stringify(rules)) as RoleRules;
        expect(reachOf(stored[QUOTE]?.[action])).toBe(reach);
        const fields = (stored[QUOTE]?.[action]?.via ?? []).map((v) => v.field);
        expect(setReach(stored, QUOTE, action, reach, fields)).toEqual(rules);
      }
    },
  );

  it('is in the order of the list', () => {
    expect(REACHES).toEqual(['none', 'record', 'linked', 'own', 'all', 'condition']);
  });

  it('is a condition wherever another choice would not write the same rule', () => {
    const rules: TypeRule['read'][] = [
      { allow: true, when },
      { allow: true, when: PORTAL_RECORD, via: [{ field: F1 }] },
      { allow: true, via: [{ field: F1, action: 'update' }] },
      { allow: true, via: [{ field: F1, action: 'read' }] },
      { allow: true, via: [{ field: F1 }, { field: F2, action: 'update' }] },
      { allow: true, via: [{ field: F1 }, { field: F1 }] },
    ];
    for (const rule of rules) expect(reachOf(rule), JSON.stringify(rule)).toBe('condition');
    expect(reachOf({ allow: false, when })).toBe('none');
  });

  it('never is every record for want of a link or a condition', () => {
    const all = setReach({}, QUOTE, 'read', 'all');
    expect(setReach(all, QUOTE, 'read', 'linked', [])).toEqual({});
    expect(setReach(all, QUOTE, 'read', 'condition')).toEqual({});
    const narrow = setReachWhen({}, QUOTE, 'read', when);
    expect(narrow[QUOTE]?.read).toEqual({ allow: true, when });
    expect(setReachWhen(narrow, QUOTE, 'read', undefined)).toEqual({});
  });
});

describe('what no choice stands for', () => {
  const rest = {
    create: { allow: true, via: [{ field: F1, action: 'update' }] },
    update: { allow: true, when, via: [{ field: F1 }, { field: F2, action: 'read' }] },
    fields: { [NAME]: 'hidden' },
    tags: { secret: 'hidden' },
    actions: { export: { allow: false }, approve: { allow: true, when, via: [{ field: F2 }] } },
  } as TypeRule;
  const other = { read: { allow: true, via: [{ field: F2, action: 'update' }] } } as TypeRule;
  const before: RoleRules = { [QUOTE]: { read: { allow: true }, ...rest }, [CONTACT]: other };

  it('is kept by every choice of another action', () => {
    for (const reach of REACHES) {
      const { read: _read, ...kept } = setReach(before, QUOTE, 'read', reach, [F1])[QUOTE] ?? {};
      expect(kept, reach).toEqual(rest);
      expect(setReach(before, QUOTE, 'read', reach, [F1])[CONTACT]).toEqual(other);
    }
    expect(setReachWhen(before, QUOTE, 'read', when)[QUOTE]).toMatchObject(rest);
    expect(setReachWhen(before, QUOTE, 'read', undefined)[QUOTE]).toEqual(rest);
  });

  it('is kept by a field and by a change of the condition beside the links', () => {
    const locked = setFieldAccess(before, QUOTE, F1, 'readonly');
    expect(locked[QUOTE]).toEqual({
      ...before[QUOTE],
      fields: { [NAME]: 'hidden', [F1]: 'readonly' },
    });
    const { via } = rest.update ?? {};
    const changed = setReachWhen(before, QUOTE, 'update', PORTAL_RECORD);
    expect(changed[QUOTE]?.update).toEqual({ allow: true, when: PORTAL_RECORD, via });
    const emptied = setReachWhen(before, QUOTE, 'update', undefined);
    expect(emptied[QUOTE]).toEqual({ ...before[QUOTE], update: { allow: true, via } });
  });

  it('is never made wider by any choice: only the action or field that was chosen changes', () => {
    // Beside narrow rules, refusals that are written out: of the four actions one is as none (the
    // policy asks for `allow: true`), of a named action it is what keeps it from following `read`.
    const rules: RoleRules = {
      [QUOTE]: {
        read: { allow: true, via: [{ field: F1 }] },
        create: { allow: false },
        update: { allow: true, when, via: [{ field: F2 }] },
        delete: { allow: true, when: OWN_RECORDS },
        fields: { [NAME]: 'hidden', [F2]: 'readonly' },
        tags: { secret: 'hidden' },
        actions: { export: { allow: false }, approve: { allow: true, when } },
      },
      [CONTACT]: { read: { allow: false }, actions: { export: { allow: false } } },
    };
    const held = rules[QUOTE] as TypeRule;
    for (const action of RULE_ACTIONS)
      for (const reach of REACHES) {
        const after = setReach(rules, QUOTE, action, reach, [F1]);
        const { [action]: _chosen, ...others } = after[QUOTE] ?? {};
        const { [action]: _before, ...same } = held;
        expect(others, `${action} ${reach}`).toEqual(same);
        expect(after[CONTACT]).toEqual(rules[CONTACT]);
      }
    // One choice after another, and back: nothing else has moved on the way.
    let there: RoleRules = rules;
    for (const reach of REACHES) there = setReach(there, QUOTE, 'read', reach, [F1]);
    there = setReach(there, QUOTE, 'read', 'linked', [F1]);
    there = setFieldAccess(there, QUOTE, F1, 'readonly');
    expect(there).toEqual({
      ...rules,
      [QUOTE]: { ...held, fields: { ...held.fields, [F1]: 'readonly' } },
    });
  });

  it('is a rule that allows nothing: it stays as it is until another is chosen', () => {
    const refused = { allow: false, via: [{ field: F1 }], when };
    const rules = { [QUOTE]: { read: refused } } as RoleRules;
    for (const reach of ['none', 'condition', 'linked'] as const) {
      expect(setReach(rules, QUOTE, 'read', reach), reach).toEqual(rules);
    }
    expect(setReachWhen(rules, QUOTE, 'read', undefined)).toEqual(rules);
    const narrow = setReachWhen(rules, QUOTE, 'read', PORTAL_RECORD);
    expect(narrow[QUOTE]?.read).toEqual({ allow: true, when: PORTAL_RECORD });
  });

  it('is a member of a rule nobody here knows: no plain choice, kept with another condition', () => {
    const more = { allow: true, until: 'x' } as unknown as TypeRule['read'];
    expect(reachOf(more)).toBe('condition');
    const changed = setReachWhen({ [QUOTE]: { read: more } } as RoleRules, QUOTE, 'read', when);
    expect(changed[QUOTE]?.read).toEqual({ allow: true, until: 'x', when });
  });

  it('is not changed in place', () => {
    const copy = structuredClone(before);
    setReach(before, QUOTE, 'update', 'none');
    expect(before).toEqual(copy);
  });
});

describe('links', () => {
  const type = (id: string, name: string) => ({
    id,
    kind: 'record_type',
    key: name.toLowerCase(),
    rev: 1,
    body: { name: { en: name }, pluralName: { en: `${name}s` }, storage: 'json' },
  });
  const field = (id: string, order: number, body: object) => ({
    id,
    kind: 'field',
    key: `f${order}`,
    rev: 1,
    body: { typeId: QUOTE, name: { en: `F${order}` }, order, ...body },
  });

  it('go through the reference fields that lead to a type of the draft, in their order', () => {
    const objects = [
      type(QUOTE, 'Quote'),
      type(CONTACT, 'Contact'),
      field(F2, 20, { type: 'multiReference', targetTypeId: CONTACT }),
      field(F1, 10, { type: 'reference', targetTypeId: CONTACT }),
      field(NAME, 5, { type: 'text' }),
      field(newId(), 6, { type: 'user' }),
      field(newId(), 7, { type: 'reference', targetTypeId: COMPANY }),
      field(newId(), 8, { type: 'reference', targetTypeId: CONTACT, typeId: CONTACT }),
    ] as unknown as LiveObject[];
    expect(linkFieldsOf(objects, QUOTE).map((f) => [f.id, f.target])).toEqual([
      [F1, { id: CONTACT, name: { en: 'Contacts' } }],
      [F2, { id: CONTACT, name: { en: 'Contacts' } }],
    ]);
  });

  it('open nothing where the linked type is not read, or is read through a link', () => {
    expect(linkOpens({}, CONTACT)).toBe(false);
    for (const [reach, opens] of [
      ['record', true],
      ['own', true],
      ['all', true],
      ['linked', false],
    ] as const) {
      expect(linkOpens(setReach({}, CONTACT, 'read', reach, [F1]), CONTACT), reach).toBe(opens);
    }
  });

  it('need the portal or the access rules, and are as many as the rule takes', () => {
    expect(mayLink(['core'])).toBe(false);
    expect(mayLink(['portal'])).toBe(true);
    expect(mayLink(['access.rules'])).toBe(true);
    expect(LINKS_MAX).toBe(VIA_BRANCHES_MAX);
  });
});

it('takes every stored permission away and leaves the rest', () => {
  const body = {
    name: { en: 'Customer' },
    audience: 'portal' as const,
    grants: { customize: true, manageMembers: true },
    rules: setReach({}, QUOTE, 'read', 'record'),
    order: 3,
    tagRules: { secret: 'hidden' as const },
  };
  expect(withoutGrants(body)).toEqual({ ...body, grants: {} });
});
