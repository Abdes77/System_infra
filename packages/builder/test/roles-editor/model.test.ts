// The roles editor's decisions, apart from the screen.
import { applyOps, type ConfigDoc, type LiveObject, type RoleBody } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { copyRoleOps } from '../../src/roles-editor/copy.ts';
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
  withHomePage,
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

  // T12CS06: a link rule (`via`, design part 12, 2.9) a template brought is never lost by
  // opening and saving its role; only `none` and an explicit `all` drop it.
  it('reads a rule with link rules as a condition and keeps them', () => {
    const via = [{ field: FIELD }];
    const when = { v: 1 as const, root: { op: 'empty' as const, arg: { field: FIELD } } };
    expect(actionMode({ allow: true, via })).toBe('condition');
    expect(actionMode({ allow: true, when: OWN_RECORDS, via })).toBe('condition');
    expect(actionMode({ allow: false, via })).toBe('none');
    const rules: RoleRules = { [TYPE]: { read: { allow: true, via }, create: { allow: true } } };
    // Editing its condition, and setting it again without one, keeps the links.
    const edited = setActionWhen(rules, TYPE, 'read', when);
    expect(edited[TYPE]?.read).toEqual({ allow: true, when, via });
    expect(setActionWhen(edited, TYPE, 'read', undefined)[TYPE]?.read).toEqual({
      allow: true,
      via,
    });
    // Switching between own and condition keeps them.
    const own = setActionMode(edited, TYPE, 'read', 'own');
    expect(own[TYPE]?.read).toEqual({ allow: true, when: OWN_RECORDS, via });
    expect(setActionMode(own, TYPE, 'read', 'condition')[TYPE]?.read).toEqual({
      allow: true,
      when: OWN_RECORDS,
      via,
    });
    expect(setActionMode(rules, TYPE, 'read', 'condition')[TYPE]?.read).toEqual({
      allow: true,
      via,
    });
    // Changing another action or a field of the type keeps them too.
    expect(setActionMode(edited, TYPE, 'create', 'none')[TYPE]).toEqual({
      read: { allow: true, when, via },
    });
    expect(setFieldAccess(edited, TYPE, FIELD, 'hidden')[TYPE]?.read).toEqual({
      allow: true,
      when,
      via,
    });
    // `none` and `all` drop them.
    expect(setActionMode(edited, TYPE, 'read', 'all')[TYPE]?.read).toEqual({ allow: true });
    expect(setActionMode(edited, TYPE, 'read', 'none')[TYPE]?.read).toBeUndefined();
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

// T12DS02a (design part 12, 2.12): the editor has no control for tag rules, and keeps them as they
// are when it saves or copies a role; dropping one would widen the role.
describe('tag rules', () => {
  const tags = { financial: 'hidden' as const, personal: 'readonly' as const };
  const tagged: RoleRules = { [TYPE]: { read: { allow: true }, tags } };

  it("keeps a type rule's tags through every edit of its actions and fields", () => {
    expect(setActionMode(tagged, TYPE, 'create', 'all')[TYPE]?.tags).toEqual(tags);
    expect(setActionMode(tagged, TYPE, 'read', 'own')[TYPE]?.tags).toEqual(tags);
    expect(setActionWhen(tagged, TYPE, 'read', OWN_RECORDS)[TYPE]?.tags).toEqual(tags);
    const hidden = setFieldAccess(tagged, TYPE, FIELD, 'hidden');
    expect(hidden[TYPE]).toEqual({ read: { allow: true }, fields: { [FIELD]: 'hidden' }, tags });
    expect(setFieldAccess(hidden, TYPE, FIELD, 'visible')[TYPE]).toEqual(tagged[TYPE]);
    // A rule that allows nothing but still carries tags stays: the tags are part of the role.
    expect(setActionMode(tagged, TYPE, 'read', 'none')).toEqual({ [TYPE]: { tags } });
  });

  it("keeps the role's tagRules when a grant or the home page changes", () => {
    const body: RoleBody = { name: { en: 'R' }, grants: {}, rules: tagged, tagRules: tags };
    expect(setGrant(body, 'customize', true).tagRules).toEqual(tags);
    expect(withHomePage(body, ID).tagRules).toEqual(tags);
  });

  it('copies the tagRules and the tags of type rules to the new role', () => {
    const source: LiveObject = {
      id: ID,
      kind: 'role',
      key: 'clerk',
      rev: 1,
      body: { name: { en: 'Clerk' }, grants: {}, rules: tagged, tagRules: { secret: 'hidden' } },
    };
    const newId = '0190f300-0000-7000-8000-0000000000c2';
    const [first] = copyRoleOps([source], ID, { id: newId, name: { en: 'Clerk 2' } });
    const body = first?.op === 'add' ? (first.object.body as RoleBody) : undefined;
    expect(body?.tagRules).toEqual({ secret: 'hidden' });
    expect(body?.rules[TYPE]?.tags).toEqual(tags);
    expect(body?.tagRules).not.toBe((source.body as RoleBody).tagRules);
  });
});

// T12DS03a (design part 12, 2.14): the editor has no control for named actions, and keeps them as
// they are when it saves or copies a role; dropping `export: { allow: false }` would widen the role.
describe('named actions', () => {
  const actions = { export: { allow: false }, approve: { allow: true } };
  const named: RoleRules = { [TYPE]: { read: { allow: true }, actions } };

  it("keeps a type rule's actions through every edit of its actions and fields", () => {
    expect(setActionMode(named, TYPE, 'create', 'all')[TYPE]?.actions).toEqual(actions);
    expect(setActionMode(named, TYPE, 'read', 'own')[TYPE]?.actions).toEqual(actions);
    expect(setActionWhen(named, TYPE, 'read', OWN_RECORDS)[TYPE]?.actions).toEqual(actions);
    const hidden = setFieldAccess(named, TYPE, FIELD, 'hidden');
    expect(hidden[TYPE]).toEqual({ read: { allow: true }, fields: { [FIELD]: 'hidden' }, actions });
    expect(setFieldAccess(hidden, TYPE, FIELD, 'visible')[TYPE]).toEqual(named[TYPE]);
    // A rule that allows nothing but still carries actions stays: they are part of the role.
    expect(setActionMode(named, TYPE, 'read', 'none')).toEqual({ [TYPE]: { actions } });
  });

  it('keeps the actions when a grant or the home page changes', () => {
    const body: RoleBody = { name: { en: 'R' }, grants: {}, rules: named };
    expect(setGrant(body, 'customize', true).rules).toEqual(named);
    expect(withHomePage(body, ID).rules).toEqual(named);
  });

  it('copies the actions of type rules to the new role, as a copy', () => {
    const source: LiveObject = {
      id: ID,
      kind: 'role',
      key: 'clerk',
      rev: 1,
      body: { name: { en: 'Clerk' }, grants: {}, rules: named },
    };
    const newId = '0190f300-0000-7000-8000-0000000000c3';
    const [first] = copyRoleOps([source], ID, { id: newId, name: { en: 'Clerk 2' } });
    const body = first?.op === 'add' ? (first.object.body as RoleBody) : undefined;
    expect(body?.rules[TYPE]?.actions).toEqual(actions);
    expect(body?.rules[TYPE]?.actions).not.toBe(actions);
  });
});
