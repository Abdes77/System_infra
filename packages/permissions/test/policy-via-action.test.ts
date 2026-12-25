// What a link rule asks of the linked record (docs/contracts/permissions.md §1.3, §2.2; records.md
// §3.4; chain F repair F3): an entry of a role's `via` may name `action`, `read` or `update`. An
// entry without it gives exactly the branch it always gave; `update` is carried into the policy and
// is never dropped, merged with a `read` branch or read as one; an action nobody knows gives the
// role nothing for the action (fail closed).
import type { Expr, ExprNode } from '@erp/records/expr';
import type { AccessPolicy, AccessRule, TypePolicy } from '@erp/records/model';
import { BRANCH_ACTIONS } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import {
  actionPolicy,
  buildAccessPolicy,
  covers,
  intersectPolicies,
  OWN_RECORDS,
  type RoleDef,
  RULE_ACTIONS,
  type TypeRule,
} from '../src/index.ts';
import { canonicalVia } from '../src/rule-compare.ts';

const T = '0190f100-0000-7000-8000-0000000000a1';
const USER = '0190f100-0000-7000-8000-0000000000b1';
const fieldId = (n: number): string => `0190f100-0000-7000-8000-${String(n).padStart(12, '0')}`;
const F1 = fieldId(901);
const F2 = fieldId(902);
const F3 = fieldId(903);
const FALSE: Expr = { v: 1, root: { op: 'or', args: [] } };
const todo: ExprNode = { op: 'eq', left: { field: F3 }, right: { value: 'todo' } };
const expr = (root: ExprNode): Expr => ({ v: 1, root });
const OWN = OWN_RECORDS;
const ALLOW: AccessRule = { allow: true };
const DENY: AccessRule = { allow: false };
const roleOf = (n: number, rules: Record<string, TypeRule>): RoleDef => ({
  id: `0190f100-0000-7000-8000-00000000000${n}`,
  grants: {},
  rules,
});
/** A role whose `create` of `T` is `rule` (unchecked, as a stored role may be). */
const creating = (n: number, rule: unknown): RoleDef =>
  roleOf(n, { [T]: { read: ALLOW, create: rule as AccessRule } });
const createOf = (roles: RoleDef[]) => buildAccessPolicy(roles, { id: USER }).types[T]?.create;
const entry = (over: Partial<TypePolicy> = {}): TypePolicy => ({
  read: ALLOW,
  create: DENY,
  update: DENY,
  delete: DENY,
  hidden: [],
  readonly: [],
  ...over,
});

describe('the actions a link rule may name', () => {
  it('are read and update, nothing else', () => {
    expect([...BRANCH_ACTIONS]).toEqual(['read', 'update']);
  });
});

describe('buildAccessPolicy carries what a link rule asks of the linked record', () => {
  it('an entry without `action` gives the branch it always gave, for every action', () => {
    for (const action of RULE_ACTIONS) {
      const role = roleOf(1, {
        [T]: { [action]: { allow: true, when: OWN, via: [{ field: F1 }] } },
      });
      const rule = buildAccessPolicy([role], { id: USER }).types[T]?.[action];
      expect(rule).toEqual({ allow: true, when: FALSE, via: [{ field: F1, when: OWN }] });
      expect(Object.keys(rule?.via?.[0] ?? {}).sort()).toEqual(['field', 'when']);
    }
  });

  it('`update` is carried into the branch, with and without the role condition', () => {
    expect(
      createOf([creating(1, { allow: true, via: [{ field: F1, action: 'update' }] })]),
    ).toEqual({ allow: true, when: FALSE, via: [{ field: F1, action: 'update' }] });
    expect(
      createOf([
        creating(1, {
          allow: true,
          when: OWN,
          via: [{ field: F1, action: 'update' }, { field: F2 }],
        }),
      ]),
    ).toEqual({
      allow: true,
      when: FALSE,
      via: [
        { field: F1, action: 'update', when: OWN },
        { field: F2, when: OWN },
      ],
    });
  });

  it('`read` is kept as written and is the same branch as none named', () => {
    const named = creating(1, { allow: true, via: [{ field: F1, action: 'read' }] });
    const plain = creating(2, { allow: true, via: [{ field: F1 }] });
    expect(createOf([named])).toEqual({
      allow: true,
      when: FALSE,
      via: [{ field: F1, action: 'read' }],
    });
    // The two are one branch: the first role's spelling is kept, in role-id order.
    expect(createOf([named, plain])?.via).toEqual([{ field: F1, action: 'read' }]);
    expect(createOf([plain, named])?.via).toEqual([{ field: F1, action: 'read' }]);
    const first = creating(1, { allow: true, via: [{ field: F1 }] });
    const second = creating(2, { allow: true, via: [{ field: F1, action: 'read' }] });
    expect(createOf([second, first])?.via).toEqual([{ field: F1 }]);
  });

  it('an `update` branch is never merged with a `read` branch of the same field', () => {
    const narrow = creating(1, { allow: true, via: [{ field: F1, action: 'update' }] });
    const wide = creating(2, { allow: true, via: [{ field: F1 }] });
    // Two roles, two branches: the union allows what either allows, and says so.
    expect(createOf([narrow, wide])?.via).toEqual([{ field: F1, action: 'update' }, { field: F1 }]);
    // The same branch twice counts once.
    const again = creating(3, { allow: true, via: [{ field: F1, action: 'update' }] });
    expect(createOf([narrow, again])?.via).toEqual([{ field: F1, action: 'update' }]);
    // A plain role beside it is the rule's `when`, as for any link rule.
    const plain = creating(4, { allow: true, when: expr(todo) });
    expect(createOf([narrow, plain])).toEqual({
      allow: true,
      when: expr(todo),
      via: [{ field: F1, action: 'update' }],
    });
  });

  const unknown: [string, unknown][] = [
    ['delete', 'delete'],
    ['create', 'create'],
    ['a named action', 'export'],
    ['another case', 'Update'],
    ['an empty string', ''],
    ['null', null],
    ['a number', 1],
    ['a list', ['update']],
    ['an object', { action: 'update' }],
    ['undefined', undefined],
  ];
  it.each(unknown)('an action nobody knows (%s) gives the role nothing', (_, action) => {
    const bad = creating(2, { allow: true, via: [{ field: F1, action }] });
    expect(createOf([bad])).toEqual(DENY);
    // One bad entry refuses the whole rule, also beside a good one.
    const mixed = creating(2, { allow: true, via: [{ field: F2 }, { field: F1, action }] });
    expect(createOf([mixed])).toEqual(DENY);
    // Beside a plain role the result is that role's alone: the bad one never widens it.
    expect(createOf([creating(1, { allow: true, when: expr(todo) }), bad])).toEqual({
      allow: true,
      when: expr(todo),
    });
  });

  it('an entry with any other member beside `field` and `action` gives the role nothing', () => {
    for (const more of [{ when: OWN }, { target: 'x' }, { actions: 'update' }]) {
      const bad = creating(1, { allow: true, via: [{ field: F1, action: 'update', ...more }] });
      expect(createOf([bad])).toEqual(DENY);
    }
    // And `action` alone is no entry.
    expect(createOf([creating(1, { allow: true, via: [{ action: 'update' }] })])).toEqual(DENY);
  });

  it('does not change its arguments and shares no branch with them', () => {
    const role = creating(1, { allow: true, when: OWN, via: [{ field: F1, action: 'update' }] });
    const before = structuredClone(role);
    const rule = createOf([role]);
    expect(role).toEqual(before);
    (rule?.via?.[0] as { action?: string }).action = 'read';
    expect(role).toEqual(before);
    expect(createOf([role])?.via?.[0]?.action).toBe('update');
  });
});

describe('a policy handed on keeps what its branches ask', () => {
  const linked = (action?: unknown): AccessRule =>
    ({
      allow: true,
      when: FALSE,
      via: [action === undefined ? { field: F1 } : { field: F1, action }],
    }) as AccessRule;

  it('actionPolicy keeps `update` on a branch of the read rule', () => {
    const p: AccessPolicy = { types: { [T]: entry({ read: linked('update') }) } };
    const before = structuredClone(p);
    const out = actionPolicy(p, 'export');
    expect(p).toEqual(before);
    expect(out.types[T]?.read).toEqual(linked('update'));
    // A branch without one stays without one.
    const plain: AccessPolicy = { types: { [T]: entry({ read: linked() }) } };
    expect(actionPolicy(plain, 'export').types[T]?.read).toEqual(linked());
  });

  it('actionPolicy refuses a branch whose action nobody knows', () => {
    for (const action of ['delete', '', null, 1]) {
      const p: AccessPolicy = { types: { [T]: entry({ read: linked(action) }) } };
      expect(actionPolicy(p, 'export').types[T]?.read).toEqual(DENY);
    }
  });

  it('a read rule and a named action that differ only in what a branch asks are not equal', () => {
    const p: AccessPolicy = {
      types: { [T]: entry({ read: linked(), actions: { export: linked('update') } }) },
    };
    expect(actionPolicy(p, 'export').types[T]?.read).toEqual(DENY);
    const same: AccessPolicy = {
      types: { [T]: entry({ read: linked('update'), actions: { export: linked('update') } }) },
    };
    expect(actionPolicy(same, 'export').types[T]?.read).toEqual(linked('update'));
  });

  it('intersectPolicies carries no branch, so an `update` branch allows nothing there', () => {
    const a: AccessPolicy = { types: { [T]: entry({ create: linked('update') }) } };
    const b: AccessPolicy = { types: { [T]: entry({ create: ALLOW }) } };
    expect(intersectPolicies(a, b).types[T]?.create).toEqual({ allow: true, when: FALSE });
    expect(intersectPolicies(b, a).types[T]?.create).toEqual({ allow: true, when: FALSE });
  });
});

describe('comparing rules: what a branch asks is part of the rule', () => {
  it('the canonical form: `read` is none named, `update` is kept, anything else is refused', () => {
    expect(canonicalVia([{ field: F1 }])).toBe(JSON.stringify([{ field: F1 }]));
    expect(canonicalVia([{ field: F1, action: 'read' }])).toBe(canonicalVia([{ field: F1 }]));
    expect(canonicalVia([{ field: F1, action: 'update' }])).toBe(
      JSON.stringify([{ field: F1, action: 'update' }]),
    );
    expect(canonicalVia([{ field: F1, action: 'update' }])).not.toBe(canonicalVia([{ field: F1 }]));
    expect(canonicalVia([{ field: F1, when: OWN, action: 'update' }])).toBe(
      JSON.stringify([{ field: F1, when: OWN, action: 'update' }]),
    );
    for (const action of ['delete', '', null, 1]) {
      expect(canonicalVia([{ field: F1, action }])).toBeNull();
    }
    expect(canonicalVia([{ field: F1, action: 'update', more: 1 }])).toBeNull();
  });

  it('covers: the `read` link and the `update` link are two rules, neither covers the other', () => {
    const rule = (action?: 'read' | 'update'): AccessRule => ({
      allow: true,
      when: OWN,
      via: [action === undefined ? { field: F1 } : { field: F1, action }],
    });
    const holding = (mine: AccessRule, theirs: AccessRule) =>
      covers(
        [roleOf(1, { [T]: { read: ALLOW, create: mine } })],
        roleOf(2, {
          [T]: { read: ALLOW, create: theirs },
        }),
      ).ok;
    // The same rule covers itself; `read` and none named are the same rule.
    expect(holding(rule('update'), rule('update'))).toBe(true);
    expect(holding(rule('read'), rule())).toBe(true);
    expect(holding(rule(), rule('read'))).toBe(true);
    // Two different rules: neither is told to cover the other (the comparison is by equality).
    expect(holding(rule('update'), rule())).toBe(false);
    expect(holding(rule(), rule('update'))).toBe(false);
    // An unconditional holder covers both.
    expect(holding(ALLOW, rule('update'))).toBe(true);
  });
});
