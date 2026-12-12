// T12CS13: the roles editor's model opens a role of track T12C, with a scope variable in a
// condition (design part 12, 2.7) and a link rule (2.9), and saves it back unchanged wherever
// the user did not edit. The screen is not changed (builder rule 16); its condition editor shows
// a condition it cannot draw as JSON and sends nothing until the user edits it.
import { applyOps, type ConfigDoc, type RoleBody } from '@erp/config';
import type { Expr } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import { exprToQuery } from '../../src/forms/expr-rules.ts';
import {
  actionMode,
  OWN_RECORDS,
  type RoleRules,
  setActionMode,
  setFieldAccess,
  setGrant,
  updateRoleOps,
} from '../../src/roles-editor/model.ts';

const DEAL = '0190f300-0000-7000-8000-00000000d001';
const ACCOUNT = '0190f300-0000-7000-8000-00000000d002';
const BRANCH = '0190f300-0000-7000-8000-00000000d003';
const ACCOUNT_REF = '0190f300-0000-7000-8000-00000000d004';
const NAME = '0190f300-0000-7000-8000-00000000d005';
const ROLE = '0190f300-0000-7000-8000-00000000d0c1';

const inMyUnits = {
  v: 1,
  root: { op: 'in', left: { field: BRANCH }, right: [{ var: 'user.orgUnitsBelow' }] },
} as unknown as Expr;
const inPrimary = {
  v: 1,
  root: { op: 'eq', left: { field: BRANCH }, right: { var: 'user.primaryOrgUnit' } },
} as unknown as Expr;

const rules: RoleRules = {
  [DEAL]: {
    read: { allow: true, when: inMyUnits, via: [{ field: ACCOUNT_REF }] },
    create: { allow: true, when: inPrimary },
    update: { allow: true, via: [{ field: ACCOUNT_REF }] },
    fields: { [NAME]: 'readonly' },
  },
  [ACCOUNT]: { read: { allow: true, when: OWN_RECORDS } },
};
const body: RoleBody = { name: { en: 'Scoped' }, grants: {}, rules };
const frozen = JSON.stringify(body);
/**
 * Equal to the opened role: the same body, and each action and field list byte for byte. The
 * editor moves an edited type's entry to the end of `rules`; the order of the type keys carries
 * no meaning (permissions.md §1.3).
 */
function expectUnchanged(back: RoleBody, what: string): void {
  expect(back, what).toEqual(body);
  for (const [typeId, rule] of Object.entries(rules))
    expect(JSON.stringify(back.rules[typeId]), `${what}: ${typeId}`).toBe(JSON.stringify(rule));
}

/** The role as the draft holds it after the editor's operations for `next`. */
function saved(next: RoleBody): RoleBody {
  const doc = applyOps(
    {
      owner: 'tenant',
      layers: [],
      base: { schemaVersion: 1, objects: [] },
      doc: {
        schemaVersion: 1,
        objects: [{ id: ROLE, kind: 'role', key: 'x_scoped', rev: 1, body }],
      } as ConfigDoc,
    },
    updateRoleOps({ id: ROLE }, next),
  );
  const role = doc.objects.find((o) => o.id === ROLE);
  if (!role?.body) throw new Error('the role is gone from the draft');
  return role.body as RoleBody;
}

describe('a role with a scope variable and a link rule in the roles editor', () => {
  it('reads every scoped or linked action as a condition', () => {
    expect(actionMode(rules[DEAL]?.read)).toBe('condition');
    expect(actionMode(rules[DEAL]?.create)).toBe('condition');
    expect(actionMode(rules[DEAL]?.update)).toBe('condition');
    expect(actionMode(rules[DEAL]?.delete)).toBe('none');
    expect(actionMode(rules[ACCOUNT]?.read)).toBe('own');
  });

  it('the condition editor shows a scope variable as JSON, never as rules it would rewrite', () => {
    const fields = [
      { id: BRANCH, type: 'orgUnit' as const },
      { id: NAME, type: 'text' as const },
    ];
    expect(exprToQuery(inMyUnits, fields)).toBeNull();
    expect(exprToQuery(inPrimary, fields)).toBeNull();
  });

  it('saves the role back unchanged when nothing was edited', () => {
    expect(JSON.stringify(saved(body))).toBe(frozen);
    expectUnchanged(saved(body), 'unedited');
  });

  it('keeps every action that was not edited, byte for byte', () => {
    const scoped = rules[DEAL];
    // Another action of the same type, a field of the same type, another type, a grant.
    const edits: [string, RoleRules][] = [
      ['delete of the deal', setActionMode(rules, DEAL, 'delete', 'all')],
      ['a field of the deal', setFieldAccess(rules, DEAL, BRANCH, 'hidden')],
      ['a field made visible', setFieldAccess(rules, DEAL, NAME, 'visible')],
      ['the account', setActionMode(rules, ACCOUNT, 'create', 'all')],
    ];
    for (const [what, next] of edits) {
      const back = saved({ ...body, rules: next }).rules;
      for (const action of ['read', 'create', 'update'] as const) {
        expect(JSON.stringify(back[DEAL]?.[action]), `${what}: ${action}`).toBe(
          JSON.stringify(scoped?.[action]),
        );
      }
      expect(JSON.stringify(back[ACCOUNT]?.read), what).toBe(JSON.stringify(rules[ACCOUNT]?.read));
    }
    const granted = saved(setGrant(body, 'customize', true));
    expect(JSON.stringify(granted.rules)).toBe(JSON.stringify(rules));
    // Editing a field and undoing it leaves the whole role as it was.
    const undone = setFieldAccess(
      setFieldAccess(rules, DEAL, BRANCH, 'hidden'),
      DEAL,
      BRANCH,
      'visible',
    );
    expectUnchanged(saved({ ...body, rules: undone }), 'undone');
  });

  it('choosing condition again on a scoped action keeps its condition and links', () => {
    for (const action of ['read', 'create', 'update'] as const) {
      const again = setActionMode(rules, DEAL, action, 'condition');
      expectUnchanged(saved({ ...body, rules: again }), action);
    }
  });
});
