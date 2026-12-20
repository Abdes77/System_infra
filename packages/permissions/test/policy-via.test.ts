// Link rules in the policy (docs/contracts/permissions.md §1.3, §2.2; records.md §3.4; design part
// 12, 2.9, 2.10): a role's action may carry `via: { field }[]` (1 to 20); `buildAccessPolicy` keeps
// the union of the roles without `via` in `when` and adds one branch `{ field, when }` per entry of
// each allowing role with `via`. With branches the rule always has `when` (the false condition when
// no plain role allows); an unconditional plain role absorbs everything; branches are ordered by
// role id, each equal one once, at most 20; a malformed `via` or a refused condition allows nothing.
import type { Expr, ExprNode } from '@erp/records/expr';
import type { AccessRule } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import {
  buildAccessPolicy,
  OWN_RECORDS,
  type RoleDef,
  type TypeRule,
  VIA_BRANCHES_MAX,
} from '../src/index.ts';

const T = '0190f100-0000-7000-8000-0000000000a1';
const U = '0190f100-0000-7000-8000-0000000000a2';
const USER = '0190f100-0000-7000-8000-0000000000b1';
const UNIT = '0190f100-0000-7000-8000-0000000000c1';
const fieldId = (n: number): string => `0190f100-0000-7000-8000-${String(n).padStart(12, '0')}`;
const F1 = fieldId(901);
const F2 = fieldId(902);
const F3 = fieldId(903);
const FALSE: Expr = { v: 1, root: { op: 'or', args: [] } };
const todo: ExprNode = { op: 'eq', left: { field: F3 }, right: { value: 'todo' } };
const done: ExprNode = { op: 'eq', left: { field: F3 }, right: { value: 'done' } };
const expr = (root: ExprNode): Expr => ({ v: 1, root });
const OWN = OWN_RECORDS;
const roleOf = (n: number, rules: Record<string, TypeRule>): RoleDef => ({
  id: `0190f100-0000-7000-8000-00000000000${n}`,
  grants: {},
  rules,
});
/** A role whose `read` of `T` is `rule` (unchecked, as a stored role may be). */
const reading = (n: number, rule: unknown, more: Partial<TypeRule> = {}): RoleDef =>
  roleOf(n, { [T]: { read: rule as AccessRule, ...more } });
const readOf = (roles: RoleDef[], user: Parameters<typeof buildAccessPolicy>[1] = { id: USER }) =>
  buildAccessPolicy(roles, user).types[T]?.read;
const via = (...fields: string[]) => fields.map((field) => ({ field }));

/** Every order of `xs`. */
function orders<X>(xs: X[]): X[][] {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) =>
    orders([...xs.slice(0, i), ...xs.slice(i + 1)]).map((rest) => [x, ...rest]),
  );
}

describe('buildAccessPolicy with link rules (design part 12, 2.10)', () => {
  it('one via role: one branch, the false `when`', () => {
    expect(readOf([reading(1, { allow: true, via: via(F1) })])).toEqual({
      allow: true,
      when: FALSE,
      via: [{ field: F1 }],
    });
  });

  it('via with `when`: one branch per entry, each with the condition, not in the plain union', () => {
    const read = readOf([reading(1, { allow: true, when: OWN, via: via(F1, F2) })]);
    expect(read).toEqual({
      allow: true,
      when: FALSE,
      via: [
        { field: F1, when: OWN },
        { field: F2, when: OWN },
      ],
    });
    // Each branch has its own object.
    expect(read?.via?.[0]?.when).not.toBe(read?.via?.[1]?.when);
  });

  it('a plain conditional role beside a via role: the plain union is `when`', () => {
    expect(
      readOf([
        reading(1, { allow: true, when: expr(todo) }),
        reading(2, { allow: true, when: OWN, via: via(F1) }),
      ]),
    ).toEqual({ allow: true, when: expr(todo), via: [{ field: F1, when: OWN }] });
    // Two plain roles: their union, as without branches.
    expect(
      readOf([
        reading(1, { allow: true, when: expr(todo) }),
        reading(2, { allow: true, via: via(F1) }),
        reading(3, { allow: true, when: expr(done) }),
      ]),
    ).toEqual({
      allow: true,
      when: expr({ op: 'or', args: [todo, done] }),
      via: [{ field: F1 }],
    });
  });

  it('an unconditional plain role absorbs every branch', () => {
    expect(
      readOf([
        reading(1, { allow: true, when: OWN, via: via(F1) }),
        reading(2, { allow: true }),
        reading(3, { allow: true, via: via(F2) }),
      ]),
    ).toEqual({ allow: true });
  });

  it('a via role whose condition is refused adds nothing', () => {
    const broken = reading(2, { allow: true, when: 'not an expression', via: via(F1) });
    expect(readOf([broken])).toEqual({ allow: false });
    expect(readOf([reading(1, { allow: true, when: expr(todo) }), broken])).toEqual({
      allow: true,
      when: expr(todo),
    });
    // A role variable with unusable attributes is refused the same way (§2.1).
    const byUnit = reading(3, {
      allow: true,
      when: expr({ op: 'in', left: { field: F2 }, right: [{ var: 'user.orgUnits' }] }),
      via: via(F1),
    });
    expect(readOf([byUnit], { id: USER, orgUnits: 'x' as never })).toEqual({ allow: false });
  });

  it('a branch carries the role condition after its role variables are replaced', () => {
    const when = expr({ op: 'in', left: { field: F2 }, right: [{ var: 'user.orgUnits' }] });
    const user = { id: USER, orgUnits: [UNIT] };
    const plain = readOf([reading(1, { allow: true, when })], user);
    expect(plain?.when).toBeDefined();
    expect(readOf([reading(1, { allow: true, when, via: via(F1) })], user)).toEqual({
      allow: true,
      when: FALSE,
      via: [{ field: F1, when: plain?.when }],
    });
  });

  it('a via beside `allow: false` is ignored', () => {
    expect(readOf([reading(1, { allow: false, via: via(F1) })])).toEqual({ allow: false });
  });

  it('20 branches are accepted, 21 refuse the action', () => {
    const fields = Array.from({ length: 21 }, (_, i) => fieldId(i + 1));
    expect(VIA_BRANCHES_MAX).toBe(20);
    const twenty = readOf([reading(1, { allow: true, via: via(...fields.slice(0, 20)) })]);
    expect(twenty?.via).toEqual(via(...fields.slice(0, 20)));
    // 21 in one role is a malformed `via`; 21 over two roles refuse the action (fail closed),
    // also beside a plain conditional role.
    expect(readOf([reading(1, { allow: true, via: via(...fields) })])).toEqual({ allow: false });
    const split = [
      reading(1, { allow: true, via: via(...fields.slice(0, 11)) }),
      reading(2, { allow: true, via: via(...fields.slice(11)) }),
    ];
    expect(readOf(split)).toEqual({ allow: false });
    expect(readOf([...split, reading(3, { allow: true, when: expr(todo) })])).toEqual({
      allow: false,
    });
    // The same 21 with one plain unconditional role: allowed, no branch.
    expect(readOf([...split, reading(3, { allow: true })])).toEqual({ allow: true });
  });

  it('identical branches count once; a different `when` is another branch', () => {
    const fields = Array.from({ length: 20 }, (_, i) => fieldId(i + 1));
    // Twice the same 20, in two roles: 20 branches, not 40.
    expect(
      readOf([
        reading(1, { allow: true, via: via(...fields) }),
        reading(2, { allow: true, via: via(...fields) }),
      ])?.via,
    ).toEqual(via(...fields));
    expect(readOf([reading(1, { allow: true, via: via(F1, F2, F1) })])?.via).toEqual(via(F1, F2));
    expect(
      readOf([
        reading(1, { allow: true, when: OWN, via: via(F1) }),
        reading(2, { allow: true, when: OWN, via: via(F1) }),
        reading(3, { allow: true, when: expr(todo), via: via(F1) }),
        reading(4, { allow: true, via: via(F1) }),
      ])?.via,
    ).toEqual([{ field: F1, when: OWN }, { field: F1, when: expr(todo) }, { field: F1 }]);
  });

  it('branches are ordered by role id, then by their order in the role; any role order', () => {
    const roles = [
      reading(3, { allow: true, via: via(F3) }),
      reading(1, { allow: true, when: OWN, via: via(F2, F1) }),
      reading(2, { allow: true, when: expr(todo) }),
      roleOf(4, { [U]: { update: { allow: true, via: via(F1) } as AccessRule } }),
    ];
    const want = buildAccessPolicy(roles, { id: USER });
    expect(want.types[T]?.read).toEqual({
      allow: true,
      when: expr(todo),
      via: [{ field: F2, when: OWN }, { field: F1, when: OWN }, { field: F3 }],
    });
    expect(want.types[U]?.update).toEqual({ allow: true, when: FALSE, via: [{ field: F1 }] });
    for (const order of orders(roles)) expect(buildAccessPolicy(order, { id: USER })).toEqual(want);
  });

  it('every action takes branches; a via role counts as a reader and a writer for its fields', () => {
    const policy = buildAccessPolicy(
      [
        roleOf(1, {
          [T]: {
            read: { allow: true, via: via(F1) } as AccessRule,
            update: { allow: true, when: OWN, via: via(F1) } as AccessRule,
            fields: { [F2]: 'hidden', [F3]: 'readonly' },
          },
        }),
      ],
      { id: USER },
    );
    expect(policy.types[T]).toEqual({
      read: { allow: true, when: FALSE, via: [{ field: F1 }] },
      create: { allow: false },
      update: { allow: true, when: FALSE, via: [{ field: F1, when: OWN }] },
      delete: { allow: false },
      hidden: [F2],
      readonly: [F3],
    });
  });

  it('does not change its arguments', () => {
    const roles = [reading(1, { allow: true, when: OWN, via: via(F1) })];
    const before = structuredClone(roles);
    buildAccessPolicy(roles, { id: USER });
    expect(roles).toEqual(before);
  });
});

describe('a malformed `via` gives that role nothing for the action (fail closed)', () => {
  const malformed: [string, unknown][] = [
    ['the object form of design 2.9', { field: F1 }],
    ['an empty list', []],
    ['an entry without a field', [{}]],
    ['a field that is no string', [{ field: 1 }]],
    ['an empty field', [{ field: '' }]],
    ['null', null],
    ['a string', F1],
    ['more than 20 entries', via(...Array.from({ length: 21 }, (_, i) => fieldId(i + 1)))],
    ['an entry with another member', [{ field: F1, when: OWN }]],
    ['an entry that is a list', [[F1]]],
    ['a list holding null', [null]],
  ];
  it.each(malformed)('%s', (_, value) => {
    const bad = reading(2, { allow: true, via: value });
    expect(readOf([bad])).toEqual({ allow: false });
    // Beside a plain conditional role the result is that role's alone.
    expect(readOf([reading(1, { allow: true, when: expr(todo) }), bad])).toEqual({
      allow: true,
      when: expr(todo),
    });
    // Nor does it count as a reader: a field it shows stays hidden by the other role (§2.3).
    const plain = reading(1, { allow: true, when: expr(todo) }, { fields: { [F3]: 'hidden' } });
    expect(buildAccessPolicy([plain, bad], { id: USER }).types[T]?.hidden).toEqual([F3]);
    const good = reading(2, { allow: true, via: via(F1) });
    expect(buildAccessPolicy([plain, good], { id: USER }).types[T]?.hidden).toEqual([]);
  });
});
