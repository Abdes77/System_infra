// Frozen contract test: docs/contracts/permissions.md §2 (R9). `buildAccessPolicy` and `grantsOf`
// are pure: how the rules of one role become a policy and how several roles combine by union.
import type { Expr, ExprNode, TypePolicy } from '@erp/records';
import { describe, expect, it } from 'vitest';
import { buildAccessPolicy, grantsOf, type RoleDef, type TypeRule } from '../../src/index.ts';
import { ALLOW, DENY, eq, expr, OWN, USER } from './support.ts';

const uuid = (n: number) => `0190c000-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const [T, T2] = [uuid(0xa1), uuid(0xa2)];
const [F1, F2, F3] = [uuid(0xf1), uuid(0xf2), uuid(0xf3)];
const [R1, R2, R3] = [uuid(1), uuid(2), uuid(3)];
const NOTHING: TypePolicy = {
  read: DENY,
  create: DENY,
  update: DENY,
  delete: DENY,
  hidden: [],
  readonly: [],
};
const role = (id: string, rule: TypeRule, typeId = T): RoleDef => ({
  id,
  grants: {},
  rules: { [typeId]: rule },
});
const TODO = expr(eq(F1, { value: 'todo' }));
const todo = { allow: true, when: TODO };
/** A valid condition whose deepest node is at depth `levels` (records.md §4.1). */
function deep(levels: number): Expr {
  let node: ExprNode = eq(F1, { value: 'x' });
  for (let i = 1; i < levels; i++) node = { op: 'not', arg: node };
  return expr(node);
}
const or = (...conditions: Expr[]): Expr => expr({ op: 'or', args: conditions.map((c) => c.root) });
const WRONG_VERSION = { v: 2, root: TODO.root } as unknown as Expr;

// `expected`: per type id, what differs from a policy that allows nothing.
const CASES: { name: string; roles: RoleDef[]; expected: Record<string, Partial<TypePolicy>> }[] = [
  { name: 'no role: no type (§2.2)', roles: [], expected: {} },
  {
    name: 'one role: its rules; an absent action is not allowed (§2.2, §1.3, §1.4)',
    roles: [role(R1, { read: ALLOW, update: OWN, fields: { [F2]: 'hidden', [F1]: 'readonly' } })],
    expected: { [T]: { read: ALLOW, update: OWN, hidden: [F2], readonly: [F1] } },
  },
  {
    name: 'a condition beside allow: false is dropped (§1.3)',
    roles: [role(R1, { read: { allow: false, when: TODO }, delete: todo })],
    expected: { [T]: { delete: todo } },
  },
  {
    name: 'an entry for every type a role names, also when nothing is allowed (§2.2)',
    roles: [role(R1, { read: ALLOW }), role(R2, {}, T2)],
    expected: { [T]: { read: ALLOW }, [T2]: {} },
  },
  {
    name: 'union: one role without a condition makes the action unconditional (§2.2)',
    roles: [role(R1, { read: todo, create: DENY }), role(R2, { read: ALLOW, create: OWN })],
    expected: { [T]: { read: ALLOW, create: OWN } },
  },
  {
    name: 'union: conditions are or-ed in the order of role ids (§2.2)',
    roles: [role(R3, { update: DENY }), role(R2, { update: todo }), role(R1, { update: OWN })],
    expected: { [T]: { update: { allow: true, when: or(OWN.when as Expr, TODO) } } },
  },
  {
    name: 'hidden: what every reading role hides, in ascending order (§2.3, §2.5)',
    roles: [
      role(R1, { read: ALLOW, fields: { [F3]: 'hidden', [F2]: 'hidden', [F1]: 'hidden' } }),
      role(R2, { read: todo, fields: { [F3]: 'hidden', [F2]: 'readonly', [F1]: 'hidden' } }),
    ],
    expected: { [T]: { read: ALLOW, hidden: [F1, F3] } },
  },
  {
    name: 'hidden: a role that does not read has no say (§2.3)',
    roles: [role(R1, { read: ALLOW, fields: { [F1]: 'hidden' } }), role(R2, { update: ALLOW })],
    expected: { [T]: { read: ALLOW, update: ALLOW, hidden: [F1] } },
  },
  {
    name: 'hidden is empty when no role reads; the field is still locked (§2.3, §2.4)',
    roles: [role(R1, { create: ALLOW, fields: { [F1]: 'hidden', [F2]: 'readonly' } })],
    expected: { [T]: { create: ALLOW, readonly: [F1, F2] } },
  },
  {
    name: 'readonly: shown by a reading role, locked by every writing role (§2.4, §2.5)',
    roles: [
      role(R1, { read: ALLOW, update: OWN, fields: { [F2]: 'hidden', [F1]: 'readonly' } }),
      role(R2, { read: ALLOW }),
    ],
    expected: { [T]: { read: ALLOW, update: OWN, readonly: [F1, F2] } },
  },
  {
    name: 'readonly: one writing role that leaves the field open makes it editable (§2.4)',
    roles: [
      role(R1, { update: ALLOW, fields: { [F1]: 'readonly', [F2]: 'readonly' } }),
      role(R2, { create: ALLOW, fields: { [F2]: 'hidden' } }),
    ],
    expected: { [T]: { update: ALLOW, create: ALLOW, readonly: [F2] } },
  },
  {
    name: 'a role whose condition parseExpr refuses does not allow, read or write (§2.6)',
    roles: [
      role(R1, { read: { allow: true, when: WRONG_VERSION }, update: ALLOW }),
      role(R2, { read: todo, fields: { [F1]: 'hidden' } }),
    ],
    expected: { [T]: { read: todo, update: ALLOW, hidden: [F1] } },
  },
  {
    name: 'a condition of the greatest depth is kept as it is (§2.2, §2.6)',
    roles: [role(R1, { delete: { allow: true, when: deep(10) } })],
    expected: { [T]: { delete: { allow: true, when: deep(10) } } },
  },
  {
    name: 'a combined condition that is too deep does not allow (§2.6)',
    roles: [
      role(R1, { delete: { allow: true, when: deep(10) }, update: OWN }),
      role(R2, { delete: todo, update: todo }),
    ],
    expected: { [T]: { update: { allow: true, when: or(OWN.when as Expr, TODO) } } },
  },
];

describe('buildAccessPolicy', () => {
  it.each(CASES)('$name', ({ roles, expected }) => {
    const types = Object.fromEntries(
      Object.entries(expected).map(([typeId, p]) => [typeId, { ...NOTHING, ...p }]),
    );
    const before = structuredClone(roles);
    expect(buildAccessPolicy(roles, { id: USER })).toEqual({ types });
    // §2.1: the order of the roles does not matter, and the arguments are not changed.
    expect(buildAccessPolicy([...roles].reverse(), { id: USER })).toEqual({ types });
    expect(roles).toEqual(before);
  });

  it('nobody signed in: nothing is allowed, whatever the roles (§2.1)', () => {
    expect(buildAccessPolicy([role(R1, { read: ALLOW })], { id: null })).toEqual({ types: {} });
  });

  it('a role id that occurs twice counts once, the first (§2.1)', () => {
    const twice = [role(R1, { read: ALLOW }), role(R1, { read: DENY, update: ALLOW })];
    expect(buildAccessPolicy(twice, { id: USER })).toEqual({
      types: { [T]: { ...NOTHING, read: ALLOW } },
    });
  });

  it('never sets `all`, and keeps the variable user.id in conditions (§2.1)', () => {
    const policy = buildAccessPolicy([role(R1, { read: OWN })], { id: USER });
    expect(policy.all).toBeUndefined();
    expect(JSON.stringify(policy.types[T]?.read.when)).toContain('"var":"user.id"');
    expect(JSON.stringify(policy)).not.toContain(USER);
  });
});

describe('grantsOf', () => {
  const none = {
    customize: false,
    manageMembers: false,
    'config.edit.pages': false,
    'config.edit.data': false,
    'config.edit.workflows': false,
    'config.edit.roles': false,
    'config.publish': false,
  };
  it('a grant is true when one role has it true (§2.8, §1.2)', () => {
    const roles: RoleDef[] = [
      { id: R1, grants: { customize: false }, rules: {} },
      { id: R2, grants: { manageMembers: true }, rules: {} },
    ];
    expect(grantsOf([])).toEqual(none);
    expect(grantsOf(roles)).toEqual({ ...none, manageMembers: true });
    expect(grantsOf([...roles, { id: R3, grants: { customize: true }, rules: {} }])).toEqual({
      customize: true,
      manageMembers: true,
      'config.edit.pages': true,
      'config.edit.data': true,
      'config.edit.workflows': true,
      'config.edit.roles': true,
      'config.publish': true,
    });
  });

  it('customize implies the five builder keys, a builder key does not imply customize (§2.8)', () => {
    expect(grantsOf([{ id: R1, grants: { customize: true }, rules: {} }])).toEqual({
      ...none,
      customize: true,
      'config.edit.pages': true,
      'config.edit.data': true,
      'config.edit.workflows': true,
      'config.edit.roles': true,
      'config.publish': true,
    });
    expect(grantsOf([{ id: R1, grants: { 'config.publish': true }, rules: {} }])).toEqual({
      ...none,
      'config.publish': true,
    });
  });
});
