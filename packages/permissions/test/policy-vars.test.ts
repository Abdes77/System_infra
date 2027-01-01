// `buildAccessPolicy` with the user's attributes (docs/contracts/permissions.md §1.5, §2.1, §2.2,
// §2.6; design part 12, 2.7, 2.8; `user.portalRecord`: design part 20, 2.11): role variables are replaced before a condition is checked, a
// refused condition gives its role nothing, and more than 100 conditions are nested in `or` nodes.
import { getTenantDb } from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { type Expr, type ExprNode, evaluate, parseExpr } from '@erp/records/expr';
import type { AccessRule } from '@erp/records/model';
import { describe, expect, it, onTestFinished } from 'vitest';
import { deepFreeze } from '../../config/test/gen.ts';
import {
  buildAccessPolicy,
  expandRoleVars,
  type PolicyUser,
  ROLE_VARIABLES,
  ROLE_VARS_MAX_IDS,
  type RoleDef,
  type TypeRule,
} from '../src/index.ts';
import { getUserAttributes, saveOrgUnit, setMembership } from '../src/server/index.ts';
import { actorOf, fieldId, OTHER, sampleType, USER } from './contract/support.ts';

const T = '0190e12c-0000-7000-8000-2000000000a1';
const F = '0190e12c-0000-7000-8000-2000000000f1';
const id = (n: number): string => `0190e12c-0000-7000-8000-1${n.toString(16).padStart(11, '0')}`;
const roleId = (n: number): string =>
  `0190e12c-0000-7000-8000-0${n.toString(16).padStart(11, '0')}`;
const roleOf = (n: number, rules: Record<string, TypeRule>): RoleDef => ({
  id: roleId(n),
  grants: {},
  rules,
});
const expr = (root: ExprNode): Expr => ({ v: 1, root });
const when = (root: unknown): AccessRule => ({ allow: true, when: { v: 1, root } as Expr });
const owner = (...right: unknown[]): unknown => ({ op: 'in', left: { field: 'ownerId' }, right });
const variable = (name: string) => ({ var: name });
const todo: ExprNode = { op: 'eq', left: { field: F }, right: { value: 'todo' } };
const FALSE: ExprNode = { op: 'or', args: [] };
/** The id that stands for a variable in a node kept for the type check (vars.ts, T12CS12). */
const CHECK = { value: '0190e12c-0000-7000-8000-000000000000' };
/**
 * The root a condition takes when a null or an empty list decided `kept` (T12CS12): the expanded
 * root, then an `and` that is false whatever its nodes give, holding them for the store's type check.
 */
const keeping = (root: ExprNode, ...kept: unknown[]): ExprNode => ({
  op: 'or',
  args: [root, { op: 'and', args: [...(kept as ExprNode[]), FALSE] }],
});
const DENY: AccessRule = { allow: false };

const ATTRS = {
  orgUnits: [id(1), id(2)],
  orgUnitsBelow: [id(1), id(2), id(3)],
  groups: [id(4)],
  colleagues: [USER, id(5), id(5)],
  primaryOrgUnit: id(6),
  portalRecord: id(7),
} satisfies Omit<PolicyUser, 'id'>;
const LISTS = ROLE_VARIABLES.filter((v) => v.kind === 'list');

/** The `read` rule of type `T` for a user with these roles. */
const readOf = (roles: RoleDef[], user: PolicyUser = { id: USER, ...ATTRS }) =>
  buildAccessPolicy(roles, user).types[T]?.read;

describe('buildAccessPolicy replaces role variables with the user attributes (§1.5, §2.1)', () => {
  it.each(LISTS)('$name: the ids of the attribute, duplicates removed', (v) => {
    const role = roleOf(1, { [T]: { read: when(owner(variable(v.name))) } });
    const ids = [...new Set(ATTRS[v.attribute as keyof typeof ATTRS] as string[])];
    expect(readOf([role])).toEqual({
      allow: true,
      when: expr({
        op: 'in',
        left: { field: 'ownerId' },
        right: ids.map((value) => ({ value })),
      }),
    });
  });

  it('user.primaryOrgUnit: the id of the primary unit, as any value operand', () => {
    const root = {
      op: 'and',
      args: [
        { op: 'eq', left: { field: F }, right: variable('user.primaryOrgUnit') },
        owner({ value: OTHER }, variable('user.primaryOrgUnit')),
        { op: 'not', arg: { op: 'empty', arg: variable('user.primaryOrgUnit') } },
      ],
    };
    const p = { value: ATTRS.primaryOrgUnit };
    expect(readOf([roleOf(1, { [T]: { read: when(root) } })])).toEqual({
      allow: true,
      when: expr({
        op: 'and',
        args: [
          { op: 'eq', left: { field: F }, right: p },
          { op: 'in', left: { field: 'ownerId' }, right: [{ value: OTHER }, p] },
          { op: 'not', arg: { op: 'empty', arg: p } },
        ],
      }),
    });
  });

  describe('user.portalRecord: the record a portal user stands for', () => {
    const portal = variable('user.portalRecord');
    const own = { op: 'eq', left: { field: 'id' }, right: portal };
    const kept = { op: 'eq', left: { field: 'id' }, right: CHECK };
    const notOwn = { op: 'not', arg: own };
    /** One role with the condition on read, an export rule of its own and the opposite on update. */
    const role = roleOf(1, {
      [T]: { read: when(own), update: when(notOwn), actions: { export: when(own) } },
    });

    it('set: the id, in read, under not and in an export rule', () => {
      const set = { op: 'eq', left: { field: 'id' }, right: { value: id(7) } } as ExprNode;
      const policy = buildAccessPolicy([role], { id: USER, portalRecord: id(7) }).types[T];
      expect(policy?.read).toEqual({ allow: true, when: expr(set) });
      expect(policy?.update).toEqual({ allow: true, when: expr({ op: 'not', arg: set }) });
      expect(policy?.actions).toEqual({ export: { allow: true, when: expr(set) } });
      // Nothing else of the user stands for it, and it stands for nothing else.
      expect(buildAccessPolicy([role], { id: USER, ...ATTRS }).types[T]).toEqual(policy);
      const primary = roleOf(2, {
        [T]: { read: when({ ...own, right: variable('user.primaryOrgUnit') }) },
      });
      expect(readOf([primary], { id: USER, portalRecord: id(7) })).toEqual(
        readOf([primary], { id: USER }),
      );
    });

    it('null and absent: no record, and the constant of the null value under not', () => {
      const { portalRecord: _portalRecord, ...org } = ATTRS;
      const nothing = { allow: true, when: expr(keeping(FALSE, kept)) };
      for (const user of [
        { id: USER, portalRecord: null },
        { id: USER, portalRecord: undefined },
        { id: USER },
        { id: USER, ...org },
        Object.assign(Object.create({ portalRecord: id(7) }), { id: USER }),
      ] as PolicyUser[]) {
        const policy = buildAccessPolicy([role], user).types[T];
        expect(policy?.read).toEqual(nothing);
        expect(policy?.actions).toEqual({ export: nothing });
        expect(policy?.update).toEqual({
          allow: true,
          when: expr(keeping({ op: 'not', arg: FALSE }, kept)),
        });
      }
    });

    it('allows exactly the one record when set and none when null, each record evaluated', () => {
      const type = sampleType('json');
      const now = '2026-12-10T00:00:00.000Z';
      const readable = (user: PolicyUser): string[] => {
        const rule = readOf([role], user);
        return [id(6), id(7), id(8)].filter(
          (recordId) =>
            rule?.allow === true &&
            evaluate(
              rule.when as Expr,
              { type, row: { id: recordId, ownerId: USER, values: {} } },
              { user: { id: USER }, now },
            ),
        );
      };
      expect(readable({ id: USER, portalRecord: id(7) })).toEqual([id(7)]);
      expect(readable({ id: USER, portalRecord: null })).toEqual([]);
      expect(readable({ id: USER, primaryOrgUnit: id(7) })).toEqual([]);
    });

    it('a member never has one: the attributes the org tables give leave it null', async () => {
      const tenant = await createTestTenant();
      onTestFinished(() => purgeTenant(tenant.tenantId));
      const db = getTenantDb(tenant.tenantId);
      const actor = actorOf(OTHER);
      const unit = await saveOrgUnit(db, actor, {
        parentId: null,
        kind: 'team',
        name: { en: 'North' },
      });
      await setMembership(db, actor, USER, [{ orgUnitId: unit.id, isPrimary: true }], {
        groupIds: [],
      });
      const attributes = await getUserAttributes(db, USER);
      expect(attributes.primaryOrgUnit).toBe(unit.id);
      expect(Object.keys(attributes)).not.toContain('portalRecord');
      expect(buildAccessPolicy([role], { id: USER, ...attributes })).toEqual(
        buildAccessPolicy([role], { id: USER, portalRecord: null }),
      );
    });
  });

  it('the when of the result is the expanded condition, also for a long list (chunked)', () => {
    const colleagues = Array.from({ length: 450 }, (_, n) => id(100 + n));
    const root = { op: 'not', arg: owner(variable('user.colleagues'), { value: OTHER }) };
    const role = roleOf(1, { [T]: { read: when(root), update: when(root) } });
    const user = { id: USER, colleagues };
    const expected = parseExpr(expandRoleVars({ v: 1, root }, { colleagues }));
    expect(readOf([role], user)).toEqual({ allow: true, when: expected });
    expect(buildAccessPolicy([role], user).types[T]?.update).toEqual({
      allow: true,
      when: expected,
    });
    const chunks = (expected.root as { arg: { op: string; args: unknown[] } }).arg;
    expect(chunks.op).toBe('or');
    expect(chunks.args).toHaveLength(3);
  });

  it('absent attributes are empty lists and null', () => {
    const lists = roleOf(1, {
      [T]: {
        read: when({
          op: 'or',
          args: LISTS.map((v) => owner(variable(v.name))),
        }),
        update: when({ op: 'not', arg: owner(variable('user.colleagues')) }),
        delete: when({
          op: 'eq',
          left: { field: 'ownerId' },
          right: variable('user.primaryOrgUnit'),
        }),
        create: when({
          op: 'ne',
          left: { field: 'ownerId' },
          right: variable('user.primaryOrgUnit'),
        }),
      },
    });
    const absent = buildAccessPolicy([lists], { id: USER });
    expect(absent.types[T]).toEqual({
      read: {
        allow: true,
        when: expr(
          keeping({ op: 'or', args: LISTS.map(() => FALSE) }, ...LISTS.map(() => owner(CHECK))),
        ),
      },
      update: { allow: true, when: expr(keeping({ op: 'not', arg: FALSE }, owner(CHECK))) },
      delete: {
        allow: true,
        when: expr(keeping(FALSE, { op: 'eq', left: { field: 'ownerId' }, right: CHECK })),
      },
      create: {
        allow: true,
        when: expr(
          keeping({ op: 'and', args: [] }, { op: 'ne', left: { field: 'ownerId' }, right: CHECK }),
        ),
      },
      hidden: [],
      readonly: [],
    });
    const empty: PolicyUser = {
      id: USER,
      orgUnits: [],
      orgUnitsBelow: [],
      groups: [],
      colleagues: [],
      primaryOrgUnit: null,
    };
    expect(buildAccessPolicy([lists], empty)).toEqual(absent);
    expect(buildAccessPolicy([lists], { ...empty, primaryOrgUnit: undefined })).toEqual(absent);
  });

  it('a role without a variable gives the same policy with and without attributes', () => {
    const plain = roleOf(1, {
      [T]: {
        read: when(todo),
        update: {
          allow: true,
          when: expr({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } }),
        },
        fields: { [F]: 'readonly' },
      },
    });
    expect(buildAccessPolicy([plain], { id: USER, ...ATTRS })).toEqual(
      buildAccessPolicy([plain], { id: USER }),
    );
    expect(buildAccessPolicy([plain], { id: null, ...ATTRS })).toEqual({ types: {} });
  });

  it('reads only the own members of the user, nothing inherited', () => {
    const role = roleOf(1, {
      [T]: { read: when({ op: 'not', arg: owner(variable('user.groups')) }) },
    });
    const inherited = Object.assign(Object.create({ groups: [OTHER] }), { id: USER }) as PolicyUser;
    expect(readOf([role], inherited)).toEqual({
      allow: true,
      when: expr(keeping({ op: 'not', arg: FALSE }, owner(CHECK))),
    });
  });

  describe('an attribute that is present but not of its type refuses every variable condition (§2.1)', () => {
    const sparse: unknown[] = [];
    sparse[1] = USER;
    const unusable: [string, Record<string, unknown>][] = [
      ['a list that is a string', { colleagues: USER }],
      ['a list that is an array-like object', { colleagues: { length: 1, 0: USER } }],
      ['a number among the ids', { groups: [USER, 5] }],
      ['a null among the ids', { orgUnits: [null] }],
      ['a hole among the ids', { orgUnitsBelow: sparse }],
      ['a nested list', { colleagues: [[USER]] }],
      ['a primary unit that is a number', { primaryOrgUnit: 5 }],
      ['a primary unit that is a list', { primaryOrgUnit: [USER] }],
      ['a portal record that is a number', { portalRecord: 5 }],
      ['a portal record that is a list', { portalRecord: [USER] }],
      ['a portal record that is an object', { portalRecord: { id: USER } }],
      ['a portal record that is false', { portalRecord: false }],
    ];
    // Each allows every record once its variable counts as empty or null.
    const notColleagues = { op: 'not', arg: owner(variable('user.colleagues')) };
    const notPrimary = {
      op: 'not',
      arg: { op: 'eq', left: { field: 'ownerId' }, right: variable('user.primaryOrgUnit') },
    };
    const notPortal = {
      op: 'not',
      arg: { op: 'eq', left: { field: 'id' }, right: variable('user.portalRecord') },
    };
    const isPortal = { op: 'eq', left: { field: 'id' }, right: variable('user.portalRecord') };
    it.each(unusable)('%s', (_, given) => {
      const user = { id: USER, ...given } as PolicyUser;
      const varRole = roleOf(1, {
        [T]: { read: when(notColleagues), update: when(notPrimary), fields: { [F]: 'hidden' } },
      });
      const portalRole = roleOf(1, { [T]: { read: when(notPortal), update: when(isPortal) } });
      expect(buildAccessPolicy([portalRole], user).types[T]).toEqual({
        read: DENY,
        create: DENY,
        update: DENY,
        delete: DENY,
        hidden: [],
        readonly: [],
      });
      expect(buildAccessPolicy([varRole], user).types[T]).toEqual({
        read: DENY,
        create: DENY,
        update: DENY,
        delete: DENY,
        hidden: [],
        readonly: [],
      });
      // A role without a variable is as it was, and the refused role is no reader beside it.
      const plain = roleOf(2, {
        [T]: {
          read: when(todo),
          delete: when({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } }),
          create: { allow: true },
          fields: { [F]: 'hidden' },
        },
      });
      expect(buildAccessPolicy([varRole, plain], user)).toEqual(
        buildAccessPolicy([plain], { id: USER }),
      );
      expect(readOf([plain], user)).toEqual({ allow: true, when: expr(todo) });
    });

    it('a null list is an absent one', () => {
      const role = roleOf(1, { [T]: { read: when(notColleagues), update: when(notPrimary) } });
      const user = { id: USER, colleagues: null, groups: undefined } as unknown as PolicyUser;
      expect(buildAccessPolicy([role], user)).toEqual(buildAccessPolicy([role], { id: USER }));
      expect(readOf([role], user)).toEqual({
        allow: true,
        when: expr(keeping({ op: 'not', arg: FALSE }, owner(CHECK))),
      });
    });
  });

  describe('a refused condition gives its role nothing; another role still allows (§2.6)', () => {
    const tooMany = Array.from({ length: ROLE_VARS_MAX_IDS + 1 }, (_, n) => id(n));
    const refused: [string, unknown, PolicyUser][] = [
      [
        'more than 10,000 ids',
        { op: 'not', arg: owner(variable('user.colleagues')) },
        { id: USER, colleagues: tooMany },
      ],
      [
        '10,001 ids over two variables',
        owner(variable('user.orgUnits'), variable('user.groups')),
        { id: USER, orgUnits: tooMany.slice(0, 5001), groups: tooMany.slice(5001) },
      ],
      [
        'a list variable where it may not stand',
        {
          op: 'not',
          arg: { op: 'eq', left: { field: 'ownerId' }, right: variable('user.groups') },
        },
        { id: USER, ...ATTRS },
      ],
      [
        'a list variable on the left of in',
        { op: 'in', left: variable('user.orgUnits'), right: [{ value: OTHER }] },
        { id: USER, ...ATTRS },
      ],
      [
        'an unknown name',
        { op: 'not', arg: owner(variable('user.teams')) },
        { id: USER, ...ATTRS },
      ],
    ];
    it.each(refused)('%s', (_, root, user) => {
      const varRole = roleOf(1, {
        [T]: { read: when(root), update: when(root), fields: { [F]: 'hidden' } },
      });
      expect(buildAccessPolicy([varRole], user).types[T]).toEqual({
        read: DENY,
        create: DENY,
        update: DENY,
        delete: DENY,
        hidden: [],
        readonly: [],
      });
      const plain = roleOf(2, { [T]: { read: when(todo), fields: { [F]: 'hidden' } } });
      const other = roleOf(0, { [T]: { read: when(todo) } });
      // The refused role is no reader: the field `plain` hides stays hidden (§2.3).
      expect(buildAccessPolicy([varRole, plain], user).types[T]).toEqual({
        read: { allow: true, when: expr(todo) },
        create: DENY,
        update: DENY,
        delete: DENY,
        hidden: [F],
        readonly: [],
      });
      expect(readOf([plain, varRole, other], user)).toEqual({
        allow: true,
        when: expr({ op: 'or', args: [todo, todo] }),
      });
    });
  });

  it('a union of a variable role and a plain role, in role-id order (§2.2)', () => {
    const units = roleOf(1, { [T]: { read: when(owner(variable('user.orgUnitsBelow'))) } });
    const plain = roleOf(2, { [T]: { read: when(todo) } });
    const expected = {
      allow: true,
      when: expr({
        op: 'or',
        args: [
          {
            op: 'in',
            left: { field: 'ownerId' },
            right: ATTRS.orgUnitsBelow.map((value) => ({ value })),
          },
          todo,
        ],
      }),
    };
    expect(readOf([plain, units])).toEqual(expected);
    expect(readOf([units, plain])).toEqual(expected);
    // An unconditional role wins the union whatever the variables give.
    const all = roleOf(3, { [T]: { read: { allow: true } } });
    expect(readOf([units, all, plain], { id: USER })).toEqual({ allow: true });
  });

  it('is pure and independent of the role order', () => {
    const roles = [
      roleOf(3, {
        [T]: { read: when(owner(variable('user.colleagues'))), fields: { [F]: 'hidden' } },
      }),
      roleOf(1, {
        [T]: {
          read: when({ op: 'not', arg: owner(variable('user.groups')) }),
          update: when({
            op: 'eq',
            left: { field: 'ownerId' },
            right: variable('user.primaryOrgUnit'),
          }),
        },
      }),
      roleOf(2, { [T]: { read: when(todo), create: { allow: true } } }),
      roleOf(4, { [T]: { read: when(owner(variable('user.nope'))) } }),
    ];
    const user: PolicyUser = { id: USER, ...ATTRS };
    const frozen = deepFreeze(structuredClone({ roles, user }));
    const before = structuredClone(frozen);
    const first = buildAccessPolicy(frozen.roles, frozen.user);
    expect(frozen).toEqual(before);
    const orders = [
      [0, 1, 2, 3],
      [3, 2, 1, 0],
      [1, 3, 0, 2],
      [2, 0, 3, 1],
    ];
    for (const order of orders) {
      expect(
        buildAccessPolicy(
          order.map((i) => roles[i] as RoleDef),
          user,
        ),
      ).toEqual(first);
    }
    expect(JSON.stringify(first)).not.toContain('user.colleagues');
  });

  it('reads each condition once per role, type and action', () => {
    let reads = 0;
    const rule = {
      allow: true,
      get when() {
        reads += 1;
        return { v: 1, root: owner(variable('user.colleagues')) };
      },
    };
    const role = roleOf(1, { [T]: { read: rule as AccessRule, update: rule as AccessRule } });
    buildAccessPolicy([role], { id: USER, ...ATTRS });
    // `effect` reads `when` twice (absent?, then its value), once for each of the two actions.
    expect(reads).toBe(4);
  });
});

describe('more than 100 conditions are nested in or nodes of at most 100 (§2.2)', () => {
  const type = sampleType('json');
  const choice = fieldId(type, 'choice');
  const now = '2026-12-10T00:00:00.000Z';
  /** `n` roles, each reading the records of one owner; role 0 through `user.colleagues`. */
  const rolesOf = (n: number): RoleDef[] =>
    Array.from({ length: n }, (_, i) =>
      roleOf(i, {
        [type.id]: {
          read:
            i === 0
              ? when(owner(variable('user.colleagues')))
              : when({ op: 'eq', left: { field: 'ownerId' }, right: { value: id(i) } }),
        },
      }),
    );
  const user: PolicyUser = { id: USER, colleagues: [id(0)] };
  const rows = [...Array.from({ length: 205 }, (_, i) => id(i)), OTHER, USER, null].map(
    (ownerId) => ({ id: OTHER, ownerId, values: { [choice]: 'todo' } }),
  );
  const allowed = (rule: AccessRule | undefined, row: (typeof rows)[number]): boolean =>
    rule?.allow === true &&
    (rule.when === undefined || evaluate(rule.when, { type, row }, { user: { id: USER }, now }));
  /** Every argument of an `or`, through the nested `or` nodes the union made. */
  const depthOf = (n: ExprNode): number =>
    'args' in n
      ? 1 + Math.max(0, ...n.args.map(depthOf))
      : 'arg' in n && n.op === 'not'
        ? 1 + depthOf(n.arg)
        : 1;

  it.each([21, 100, 101])('%i conditional roles allow exactly the union', (n) => {
    const roles = rolesOf(n);
    const rule = buildAccessPolicy(roles, user).types[type.id]?.read;
    expect(rule?.allow).toBe(true);
    const root = rule?.when?.root as ExprNode & { args: ExprNode[] };
    expect(parseExpr(rule?.when)).toEqual(rule?.when);
    expect(root.op).toBe('or');
    if (n <= 100) {
      expect(root.args).toHaveLength(n);
      expect(depthOf(root)).toBe(2);
    } else {
      expect(root.args).toHaveLength(2);
      const [first, second] = root.args as (ExprNode & { args: ExprNode[] })[];
      expect(first?.op).toBe('or');
      expect(first?.args).toHaveLength(100);
      expect(second?.op).toBe('or');
      expect(second?.args).toHaveLength(n - 100);
      // In role-id order: role 0 (its variable expanded) first, role n-1 last.
      expect(first?.args[0]).toEqual({
        op: 'in',
        left: { field: 'ownerId' },
        right: [{ value: id(0) }],
      });
      expect(second?.args.at(-1)).toEqual({
        op: 'eq',
        left: { field: 'ownerId' },
        right: { value: id(n - 1) },
      });
    }
    for (const row of rows) {
      const inUnion =
        row.ownerId !== null && Array.from({ length: n }, (_, i) => id(i)).includes(row.ownerId);
      expect(allowed(rule, row), `${n} roles, owner ${row.ownerId}`).toBe(inUnion);
    }
    expect(buildAccessPolicy([...roles].reverse(), user).types[type.id]?.read).toEqual(rule);
  });

  it('200 conditional roles pass the 200-node ceiling and allow nothing (§2.6)', () => {
    const roles = rolesOf(200);
    expect(buildAccessPolicy(roles, user).types[type.id]?.read).toEqual(DENY);
    // Still nothing unconditional, whatever the order; one unconditional role allows all.
    expect(buildAccessPolicy([...roles].reverse(), user).types[type.id]?.read).toEqual(DENY);
    const all = roleOf(500, { [type.id]: { read: { allow: true } } });
    expect(buildAccessPolicy([...roles, all], user).types[type.id]?.read).toEqual({ allow: true });
  });

  it('a nested or that is too deep allows nothing (§2.6)', () => {
    let deep: ExprNode = todo;
    for (let i = 0; i < 9; i++) deep = { op: 'not', arg: deep };
    // Depth 10 alone; under the two `or` levels of 101 conditions it is depth 12.
    const roles = [...rolesOf(100), roleOf(100, { [type.id]: { read: when(deep) } })];
    expect(buildAccessPolicy(roles, user).types[type.id]?.read).toEqual(DENY);
  });
});
