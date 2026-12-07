// The roles editor's decisions, apart from the screen.
import { applyOps, type ConfigDoc } from '@erp/config';
import { describe, expect, it } from 'vitest';
import {
  actionMode,
  addRoleOps,
  OWN_RECORDS,
  type RoleRules,
  roleKey,
  setActionMode,
  setActionWhen,
  setFieldAccess,
  setGrant,
} from '../../src/roles-editor/model.ts';

const TYPE = '0190f300-0000-7000-8000-00000000000a';
const FIELD = '0190f300-0000-7000-8000-00000000000b';
const ID = '0190f300-0000-7000-8000-0000000000c1';

describe('rule modes', () => {
  it('reads a rule as none, all, own or condition', () => {
    expect(actionMode(undefined)).toBe('none');
    expect(actionMode({ allow: false })).toBe('none');
    expect(actionMode({ allow: true })).toBe('all');
    expect(actionMode({ allow: true, when: OWN_RECORDS })).toBe('own');
    const when = {
      v: 1 as const,
      root: { op: 'eq' as const, left: { field: FIELD }, right: { value: 'x' } },
    };
    expect(actionMode({ allow: true, when })).toBe('condition');
  });

  it('sets an action and drops what allows nothing', () => {
    let rules: RoleRules = {};
    rules = setActionMode(rules, TYPE, 'read', 'all');
    rules = setActionMode(rules, TYPE, 'create', 'own');
    expect(rules).toEqual({
      [TYPE]: { read: { allow: true }, create: { allow: true, when: OWN_RECORDS } },
    });
    rules = setActionMode(rules, TYPE, 'create', 'none');
    rules = setActionMode(rules, TYPE, 'read', 'none');
    expect(rules).toEqual({});
  });

  it('keeps a condition when it is chosen again and sets a new one', () => {
    const when = { v: 1 as const, root: { op: 'empty' as const, arg: { field: FIELD } } };
    let rules = setActionMode({}, TYPE, 'update', 'condition');
    expect(rules[TYPE]?.update).toEqual({ allow: true });
    rules = setActionWhen(rules, TYPE, 'update', when);
    expect(actionMode(rules[TYPE]?.update)).toBe('condition');
    expect(setActionMode(rules, TYPE, 'update', 'condition')[TYPE]?.update).toEqual({
      allow: true,
      when,
    });
    expect(setActionWhen(rules, TYPE, 'update', undefined)[TYPE]?.update).toEqual({ allow: true });
  });

  it('hides and locks a field and makes it visible again', () => {
    let rules = setActionMode({}, TYPE, 'read', 'all');
    rules = setFieldAccess(rules, TYPE, FIELD, 'hidden');
    expect(rules[TYPE]?.fields).toEqual({ [FIELD]: 'hidden' });
    rules = setFieldAccess(rules, TYPE, FIELD, 'readonly');
    expect(rules[TYPE]?.fields).toEqual({ [FIELD]: 'readonly' });
    rules = setFieldAccess(rules, TYPE, FIELD, 'visible');
    expect(rules[TYPE]).toEqual({ read: { allow: true } });
  });

  it('sets and clears a grant', () => {
    const body = { name: { en: 'R' }, grants: {}, rules: {} };
    const on = setGrant(body, 'customize', true);
    expect(on.grants).toEqual({ customize: true });
    expect(setGrant(on, 'customize', false).grants).toEqual({});
  });
});

describe('new roles', () => {
  it('makes a tenant key from the name, free among the taken ones', () => {
    expect(roleKey({ en: 'Auditor-ab12cd34ef' }, ID, new Set())).toBe('x_auditor_ab12cd34ef');
    expect(roleKey({ en: 'Sales' }, ID, new Set(['x_sales']))).toBe('x_sales_000c1');
    expect(roleKey({ en: '123' }, ID, new Set())).toBe('x_r_123');
    expect(roleKey({ en: '日本' }, ID, new Set())).toBe('x_role');
    expect(roleKey({ en: 'a'.repeat(60) }, ID, new Set())).toMatch(/^x_a+$/);
  });

  it('adds a role the draft accepts', () => {
    const ops = addRoleOps({ id: ID, name: { en: 'Auditor' } }, new Set());
    const doc = applyOps(
      {
        owner: 'tenant',
        layers: [],
        base: { schemaVersion: 1, objects: [] },
        doc: { schemaVersion: 1, objects: [] } satisfies ConfigDoc,
      },
      ops,
    );
    expect(doc.objects[0]).toMatchObject({
      id: ID,
      kind: 'role',
      key: 'x_auditor',
      body: { name: { en: 'Auditor' }, grants: {}, rules: {} },
    });
  });
});
