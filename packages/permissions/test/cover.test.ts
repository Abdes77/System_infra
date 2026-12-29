// `coverIssues` (docs/contracts/permissions.md §2.12; design part 8, 2.25): what of a role a holder
// does not hold. Each kind of issue, the `or` rule, `customize`, `all`, and the order.
import type { ExprNode } from '@erp/records/expr';
import type { AccessPolicy, AccessRule, TypePolicy } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../../config/test/gen.ts';
import {
  buildAccessPolicy,
  coverIssues,
  GRANT_KEYS,
  type Grants,
  grantsOf,
  OWN_RECORDS,
  type RoleDef,
  type RoleGrants,
  type TypeRule,
} from '../src/index.ts';
import { USER } from './contract/support.ts';

const T = '0190f000-0000-7000-8000-0000000000a1';
const U = '0190f000-0000-7000-8000-0000000000a2';
const F = '0190f000-0000-7000-8000-0000000000f1';
const G = '0190f000-0000-7000-8000-0000000000f2';
const ALLOW: AccessRule = { allow: true };
const when = (root: ExprNode): AccessRule => ({ allow: true, when: { v: 1, root } });
const onChoice = (value: string): ExprNode => ({
  op: 'eq',
  left: { field: F },
  right: { value },
});
const TODO = when(onChoice('todo'));
const roleOf = (n: number, rules: Record<string, TypeRule>, grants: RoleGrants = {}): RoleDef => ({
  id: `0190f000-0000-7000-8000-00000000000${n}`,
  grants,
  rules,
});
/** The holder of exactly these roles. */
const holding = (...roles: RoleDef[]) => ({
  policy: buildAccessPolicy(roles, { id: USER }),
  grants: grantsOf(roles),
});
const NO_GRANTS = grantsOf([]);
const everything = (over: Partial<TypePolicy> = {}): TypePolicy => ({
  read: ALLOW,
  create: ALLOW,
  update: ALLOW,
  delete: ALLOW,
  hidden: [],
  readonly: [],
  ...over,
});

describe('coverIssues (§2.12)', () => {
  const sales = roleOf(1, {
    [T]: {
      read: ALLOW,
      create: ALLOW,
      update: { allow: true, when: OWN_RECORDS },
      fields: { [F]: 'readonly', [G]: 'hidden' },
    },
  });

  it('is empty for a holder that holds the role itself', () => {
    expect(coverIssues(holding(sales), sales)).toEqual([]);
    const clerk = roleOf(2, { [T]: { read: TODO, update: TODO } }, { manageMembers: true });
    expect(coverIssues(holding(clerk), clerk)).toEqual([]);
    expect(coverIssues(holding(roleOf(3, {})), roleOf(3, {}))).toEqual([]);
  });

  it('grant: each grant of the role that the holder lacks', () => {
    const role = roleOf(2, {}, { manageMembers: true, 'config.publish': true });
    expect(coverIssues(holding(), role)).toEqual([
      { kind: 'grant', grant: 'config.publish' },
      { kind: 'grant', grant: 'manageMembers' },
    ]);
    const half = roleOf(3, {}, { 'config.publish': true });
    expect(coverIssues(holding(half), role)).toEqual([{ kind: 'grant', grant: 'manageMembers' }]);
  });

  it('grant: customize counts with the keys it implies', () => {
    const builder = roleOf(2, {}, { customize: true });
    expect(coverIssues(holding(), builder)).toEqual(
      [
        'customize',
        'config.edit.pages',
        'config.edit.data',
        'config.edit.workflows',
        'config.edit.roles',
        'config.publish',
      ]
        .map((grant) => ({ kind: 'grant', grant }))
        .sort((a, b) => (a.grant < b.grant ? -1 : 1)),
    );
    // The five keys without `customize` itself do not hold it.
    const five = roleOf(3, {}, Object.fromEntries(GRANT_KEYS.slice(2).map((k) => [k, true])));
    expect(coverIssues(holding(five), builder)).toEqual([{ kind: 'grant', grant: 'customize' }]);
    // `customize` holds a role with any of the keys it implies.
    expect(coverIssues(holding(builder), five)).toEqual([]);
  });

  it('action: an action the holder does not allow, or allows on fewer records', () => {
    const reader = roleOf(2, { [T]: { read: ALLOW } });
    expect(coverIssues(holding(reader), sales)).toEqual([
      { kind: 'action', typeId: T, action: 'create' },
      { kind: 'action', typeId: T, action: 'update' },
    ]);
    // The holder has no entry for the type at all.
    expect(coverIssues(holding(), reader)).toEqual([{ kind: 'action', typeId: T, action: 'read' }]);
    // The holder's rule has a condition, the role's none.
    const todoReader = roleOf(3, { [T]: { read: TODO } });
    expect(coverIssues(holding(todoReader), reader)).toEqual([
      { kind: 'action', typeId: T, action: 'read' },
    ]);
    // Both have a condition and they differ.
    const doneReader = roleOf(4, { [T]: { read: when(onChoice('done')) } });
    expect(coverIssues(holding(todoReader), doneReader)).toEqual([
      { kind: 'action', typeId: T, action: 'read' },
    ]);
    // An unconditional holder covers a condition.
    expect(coverIssues(holding(reader), todoReader)).toEqual([]);
  });

  it('action: a holder with the role and a second role on the same action covers it (the or rule)', () => {
    const todoReader = roleOf(3, { [T]: { read: TODO, update: TODO } });
    const ownReader = roleOf(2, { [T]: { read: { allow: true, when: OWN_RECORDS } } });
    const holder = holding(todoReader, ownReader);
    expect(holder.policy.types[T]?.read.when?.root.op).toBe('or');
    expect(coverIssues(holder, todoReader)).toEqual([]);
    expect(coverIssues(holder, ownReader)).toEqual([]);
    // A third condition is in neither.
    const doneReader = roleOf(4, { [T]: { read: when(onChoice('done')) } });
    expect(coverIssues(holder, doneReader)).toEqual([
      { kind: 'action', typeId: T, action: 'read' },
    ]);
    // Only a direct argument of the holder's `or` counts, not one nested deeper.
    const nested: AccessPolicy = {
      types: {
        [T]: everything({
          read: when({ op: 'or', args: [{ op: 'and', args: [onChoice('todo')] }, onChoice('x')] }),
        }),
      },
    };
    expect(
      coverIssues({ policy: nested, grants: NO_GRANTS }, roleOf(5, { [T]: { read: TODO } })),
    ).toEqual([{ kind: 'action', typeId: T, action: 'read' }]);
  });

  it('action: a condition equal in meaning but in another form is not covered', () => {
    const role = roleOf(2, { [T]: { read: TODO } });
    const forms: ExprNode[] = [
      { op: 'in', left: { field: F }, right: [{ value: 'todo' }] },
      { op: 'and', args: [onChoice('todo')] },
      { op: 'eq', left: { value: 'todo' }, right: { field: F } },
      { op: 'not', arg: { op: 'ne', left: { field: F }, right: { value: 'todo' } } },
      { op: 'or', args: [{ op: 'or', args: [onChoice('todo')] }] },
    ];
    for (const root of forms) {
      const holder = {
        policy: { types: { [T]: everything({ read: when(root) }) } },
        grants: NO_GRANTS,
      };
      expect(coverIssues(holder, role), JSON.stringify(root)).toEqual([
        { kind: 'action', typeId: T, action: 'read' },
      ]);
    }
  });

  it('action: a type the holder has no entry for (one only a draft has) is not covered, whatever else they hold', () => {
    const DRAFT_ONLY = '0190f000-0000-7000-8000-0000000000a9';
    const owner = roleOf(
      2,
      { [T]: { read: ALLOW, create: ALLOW, update: ALLOW, delete: ALLOW } },
      { customize: true, manageMembers: true },
    );
    const role = roleOf(3, { [DRAFT_ONLY]: { read: ALLOW, update: TODO } });
    expect(coverIssues(holding(owner), role)).toEqual([
      { kind: 'action', typeId: DRAFT_ONLY, action: 'read' },
      { kind: 'action', typeId: DRAFT_ONLY, action: 'update' },
    ]);
  });

  it('action: a holder condition that parseExpr refuses covers nothing', () => {
    const broken = { allow: true, when: { v: 2, root: onChoice('todo') } } as unknown as AccessRule;
    const holder = { policy: { types: { [T]: everything({ read: broken }) } }, grants: NO_GRANTS };
    expect(coverIssues(holder, roleOf(2, { [T]: { read: TODO } }))).toEqual([
      { kind: 'action', typeId: T, action: 'read' },
    ]);
    // A role condition that is refused allows nothing, so it asks for nothing.
    const refused = roleOf(3, { [T]: { read: { allow: true, when: 'x' as never } } });
    expect(coverIssues(holding(), refused)).toEqual([]);
  });

  it('hidden: a field the holder cannot see that the role shows', () => {
    const viewer = roleOf(2, { [T]: { read: ALLOW, fields: { [G]: 'hidden', [F]: 'hidden' } } });
    const open = roleOf(3, { [T]: { read: ALLOW } });
    expect(coverIssues(holding(viewer), open)).toEqual([
      { kind: 'hidden', typeId: T, fieldId: F },
      { kind: 'hidden', typeId: T, fieldId: G },
    ]);
    expect(coverIssues(holding(open), viewer)).toEqual([]);
    // A role that does not read the type shows nothing, so the holder's hidden fields are no issue.
    const writer = roleOf(4, { [T]: { create: ALLOW, fields: { [F]: 'hidden', [G]: 'hidden' } } });
    expect(coverIssues(holding(viewer, writer), writer)).toEqual([]);
  });

  it('readonly: a field the holder cannot change that the role may write', () => {
    const locked = roleOf(2, { [T]: { read: ALLOW, update: ALLOW, fields: { [F]: 'readonly' } } });
    const open = roleOf(3, { [T]: { read: ALLOW, update: ALLOW } });
    expect(coverIssues(holding(locked), open)).toEqual([
      { kind: 'readonly', typeId: T, fieldId: F },
    ]);
    expect(coverIssues(holding(open), locked)).toEqual([]);
    // Hidden for the role is enough for a field the holder cannot change.
    const hiding = roleOf(4, { [T]: { read: ALLOW, update: ALLOW, fields: { [F]: 'hidden' } } });
    expect(coverIssues(holding(locked), hiding)).toEqual([]);
    // A field the holder hides and the role reads and writes is both a hidden and a read-only issue.
    const hidden = roleOf(5, { [T]: { read: ALLOW, update: ALLOW, fields: { [F]: 'hidden' } } });
    expect(coverIssues(holding(hidden), open)).toEqual([
      { kind: 'hidden', typeId: T, fieldId: F },
      { kind: 'readonly', typeId: T, fieldId: F },
    ]);
    // Read-only for the role covers the write side; that it shows the field is a hidden issue.
    expect(coverIssues(holding(hidden), locked)).toEqual([
      { kind: 'hidden', typeId: T, fieldId: F },
    ]);
  });

  it('all: a holder whose all allows everything without hidden fields covers every record rule', () => {
    const all: AccessPolicy = { types: {}, all: everything() };
    const wide = roleOf(2, {
      [T]: { read: TODO, create: ALLOW, update: { allow: true, when: OWN_RECORDS }, delete: ALLOW },
      [U]: { read: ALLOW, fields: { [F]: 'hidden' } },
    });
    expect(coverIssues({ policy: all, grants: NO_GRANTS }, wide)).toEqual([]);
    // Grants are compared in every case.
    const granted = { ...wide, grants: { manageMembers: true } };
    expect(coverIssues({ policy: all, grants: NO_GRANTS }, granted)).toEqual([
      { kind: 'grant', grant: 'manageMembers' },
    ]);
    // `all` is read as the store reads it: an entry of the type comes first.
    const both: AccessPolicy = {
      types: { [U]: everything({ read: TODO, hidden: [F] }) },
      all: everything(),
    };
    expect(coverIssues({ policy: both, grants: NO_GRANTS }, wide)).toEqual([
      { kind: 'action', typeId: U, action: 'read' },
    ]);
    const hiddenAll: AccessPolicy = { types: {}, all: everything({ hidden: [G], readonly: [F] }) };
    expect(coverIssues({ policy: hiddenAll, grants: NO_GRANTS }, wide)).toEqual([
      { kind: 'hidden', typeId: T, fieldId: G },
      { kind: 'hidden', typeId: U, fieldId: G },
      { kind: 'readonly', typeId: T, fieldId: F },
      { kind: 'readonly', typeId: T, fieldId: G },
    ]);
  });

  it('sorts the issues by kind, type, action, field and grant, each once', () => {
    const holder = {
      policy: {
        types: {
          [U]: everything({ read: TODO, create: { allow: false }, hidden: [G, F], readonly: [] }),
          [T]: everything({ delete: { allow: false }, readonly: [G, F, G] }),
        },
      },
      grants: { ...NO_GRANTS, manageMembers: false },
    };
    const role = roleOf(
      2,
      {
        [U]: { read: ALLOW, create: ALLOW, update: ALLOW },
        [T]: { read: ALLOW, update: ALLOW, delete: ALLOW },
      },
      { 'config.publish': true, manageMembers: true },
    );
    expect(coverIssues(holder, role)).toEqual([
      { kind: 'grant', grant: 'config.publish' },
      { kind: 'grant', grant: 'manageMembers' },
      ...[
        { kind: 'action', typeId: T, action: 'delete' },
        { kind: 'action', typeId: U, action: 'read' },
        { kind: 'action', typeId: U, action: 'create' },
      ],
      { kind: 'hidden', typeId: U, fieldId: F },
      { kind: 'hidden', typeId: U, fieldId: G },
      { kind: 'readonly', typeId: T, fieldId: F },
      { kind: 'readonly', typeId: T, fieldId: G },
      { kind: 'readonly', typeId: U, fieldId: F },
      { kind: 'readonly', typeId: U, fieldId: G },
    ]);
  });

  it('is pure: the arguments are unchanged and equal input gives equal output', () => {
    const holder = deepFreeze(structuredClone(holding(sales)));
    const role = deepFreeze(
      structuredClone(roleOf(2, { [T]: { read: ALLOW, update: ALLOW } }, { customize: true })),
    );
    const [h, r] = [structuredClone(holder), structuredClone(role)];
    const first = coverIssues(holder, role);
    expect(first.length).toBeGreaterThan(0);
    expect(holder).toEqual(h);
    expect(role).toEqual(r);
    expect(coverIssues(structuredClone(holder), structuredClone(role))).toEqual(first);
  });

  it('reads missing grants as not held', () => {
    const role = roleOf(2, {}, { manageMembers: true });
    expect(coverIssues({ policy: { types: {} }, grants: {} as Grants }, role)).toEqual([
      { kind: 'grant', grant: 'manageMembers' },
    ]);
  });
});

describe('coverIssues with role variables (§2.12)', () => {
  const notIn = (name: string): AccessRule =>
    when({ op: 'not', arg: { op: 'in', left: { field: 'ownerId' }, right: [{ var: name }] } });
  const notColleagues = roleOf(1, { [T]: { read: notIn('user.colleagues') } });
  const notGroups = roleOf(2, { [T]: { read: notIn('user.groups') } });
  const READ_ISSUE = [{ kind: 'action', typeId: T, action: 'read' }];

  it('two different variable conditions do not cover each other, though both expand alike', () => {
    // Built without attributes, both are `not (or [])`: the same text for different records.
    expect(holding(notColleagues).policy.types[T]?.read).toEqual(
      holding(notGroups).policy.types[T]?.read,
    );
    expect(coverIssues(holding(notColleagues), notGroups)).toEqual(READ_ISSUE);
    expect(coverIssues(holding(notGroups), notColleagues)).toEqual(READ_ISSUE);
    // Nor through the `or` rule of a holder with both and a plain role.
    const todoReader = roleOf(3, { [T]: { read: TODO } });
    const both = holding(notColleagues, notGroups, todoReader);
    expect(coverIssues(both, notGroups)).toEqual(READ_ISSUE);
    expect(coverIssues(both, todoReader)).toEqual([]);
  });

  it('an unconditional holder covers both', () => {
    const reader = roleOf(4, { [T]: { read: ALLOW } });
    expect(coverIssues(holding(reader), notColleagues)).toEqual([]);
    expect(coverIssues(holding(reader), notGroups)).toEqual([]);
    expect(
      coverIssues({ policy: { types: {}, all: everything() }, grants: NO_GRANTS }, notGroups),
    ).toEqual([]);
  });

  it('a variable anywhere in the condition needs an unconditional holder', () => {
    const mixed = roleOf(5, {
      [T]: {
        read: when({
          op: 'and',
          args: [
            onChoice('todo'),
            { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.primaryOrgUnit' } },
          ],
        }),
      },
    });
    expect(coverIssues(holding(mixed), mixed)).toEqual(READ_ISSUE);
    expect(coverIssues(holding(roleOf(6, { [T]: { read: TODO } })), mixed)).toEqual(READ_ISSUE);
    expect(coverIssues(holding(roleOf(6, { [T]: { read: ALLOW } })), mixed)).toEqual([]);
  });

  it('a condition on user.portalRecord needs an unconditional holder, under not too', () => {
    const portal: ExprNode = {
      op: 'eq',
      left: { field: 'id' },
      right: { var: 'user.portalRecord' } as never,
    };
    for (const root of [portal, { op: 'not', arg: portal } as ExprNode]) {
      const company = roleOf(5, { [T]: { read: when(root) } });
      expect(coverIssues(holding(company), company)).toEqual(READ_ISSUE);
      expect(coverIssues(holding(notGroups, notColleagues), company)).toEqual(READ_ISSUE);
      expect(coverIssues(holding(roleOf(6, { [T]: { read: ALLOW } })), company)).toEqual([]);
    }
  });

  it('a refused variable condition allows nothing, so it asks nothing', () => {
    const refused = roleOf(7, {
      [T]: { read: when({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.groups' } }) },
    });
    expect(coverIssues(holding(), refused)).toEqual([]);
  });
});

describe('coverIssues with link rules (§2.12; design part 12, 2.10)', () => {
  const V = '0190f000-0000-7000-8000-0000000000f3';
  const viaRule = (fields: string[], cond?: ExprNode): AccessRule =>
    ({
      allow: true,
      ...(cond === undefined ? {} : { when: { v: 1, root: cond } }),
      via: fields.map((field) => ({ field })),
    }) as AccessRule;
  const READ_ISSUE = [{ kind: 'action', typeId: T, action: 'read' }];
  const throughF = roleOf(1, { [T]: { read: viaRule([F]) } });
  const throughG = roleOf(2, { [T]: { read: viaRule([G]) } });

  it('a link rule through another field does not cover, though both `when`s are false', () => {
    expect(holding(throughF).policy.types[T]?.read.when).toEqual(
      holding(throughG).policy.types[T]?.read.when,
    );
    expect(coverIssues(holding(throughG), throughF)).toEqual(READ_ISSUE);
    expect(coverIssues(holding(throughF), throughG)).toEqual(READ_ISSUE);
    // Nor a holder whose branch has another condition, or whose branches are in another order.
    const ownThroughF = roleOf(3, { [T]: { read: viaRule([F], OWN_RECORDS.root) } });
    expect(coverIssues(holding(ownThroughF), throughF)).toEqual(READ_ISSUE);
    expect(coverIssues(holding(throughF), ownThroughF)).toEqual(READ_ISSUE);
    const fg = roleOf(4, { [T]: { read: viaRule([F, G]) } });
    const gf = roleOf(5, { [T]: { read: viaRule([G, F]) } });
    expect(coverIssues(holding(gf), fg)).toEqual(READ_ISSUE);
  });

  it('an equal link rule is covered, as is an unconditional holder', () => {
    expect(coverIssues(holding(throughF), throughF)).toEqual([]);
    const same = roleOf(6, { [T]: { read: viaRule([F]) } });
    expect(coverIssues(holding(same), throughF)).toEqual([]);
    const withWhen = roleOf(7, { [T]: { read: viaRule([F, V], onChoice('todo')) } });
    expect(coverIssues(holding(withWhen), withWhen)).toEqual([]);
    expect(coverIssues(holding(roleOf(8, { [T]: { read: ALLOW } })), withWhen)).toEqual([]);
    expect(
      coverIssues({ policy: { types: {}, all: everything() }, grants: NO_GRANTS }, throughF),
    ).toEqual([]);
  });

  it('the `or` rule does not apply to a link rule', () => {
    // The holder's `when` is the `or` of TODO and the role's... both have the false `when`.
    const plainBeside = roleOf(3, { [T]: { read: TODO } });
    const holder = holding(throughF, plainBeside);
    expect(holder.policy.types[T]?.read).toEqual({ ...TODO, via: [{ field: F }] });
    // The holder has another `when` (TODO) than the role (false): not covered, though it
    // allows more; the rule is conservative.
    expect(coverIssues(holder, throughF)).toEqual(READ_ISSUE);
    // A holder with more branches than the role: not covered either.
    expect(coverIssues(holding(throughF, throughG), throughF)).toEqual(READ_ISSUE);
    // A role without `via` beside a holder with branches: today's rules (equal `when`).
    expect(coverIssues(holder, plainBeside)).toEqual([]);
  });

  it('a holder rule with branches and no `when`, or broken branches, covers nothing', () => {
    const broken = (read: unknown) => ({
      policy: { types: { [T]: everything({ read: read as AccessRule }) } },
      grants: NO_GRANTS,
    });
    expect(coverIssues(broken({ allow: true, via: [{ field: F }] }), throughF)).toEqual(READ_ISSUE);
    expect(
      coverIssues(broken({ allow: true, via: [{ field: F }] }), roleOf(9, { [T]: { read: TODO } })),
    ).toEqual(READ_ISSUE);
    const FALSE = { v: 1, root: { op: 'or', args: [] } };
    expect(
      coverIssues(broken({ allow: true, when: FALSE, via: [{ field: F }] }), throughF),
    ).toEqual([]);
    for (const via of [{ field: F }, [{ field: F, extra: 1 }], [{ field: 1 }], null]) {
      expect(coverIssues(broken({ allow: true, when: FALSE, via }), throughF)).toEqual(READ_ISSUE);
    }
  });

  it('a malformed role `via` allows nothing, so it asks nothing', () => {
    const bad = roleOf(9, { [T]: { read: { allow: true, via: { field: F } } as never } });
    expect(coverIssues(holding(), bad)).toEqual([]);
  });
});
