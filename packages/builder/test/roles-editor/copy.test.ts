// "Copy this role's app" as pure operations (T04S19): the new role with the source's grants,
// rules, home page and order; every list that names the source gains the new id once; absent
// lists stay absent; no page is copied; batches of at most 200; and the reduced form changes no
// unit that needs `builder.role_apps`.
import {
  type BlockNode,
  DRAFT_OPS_MAX,
  type DraftOp,
  type LiveObject,
  type NavItemBody,
  type PageBody,
  type RoleBody,
  roleAppUnits,
} from '@erp/config';
import { describe, expect, it } from 'vitest';
import { batchOps, copyRoleOps, copyRolePlan } from '../../src/roles-editor/copy.ts';

const id = (n: number) => `0190f400-0000-7000-8000-${String(n).padStart(12, '0')}`;
const SOURCE = id(1);
const OTHER = id(2);
const NEW = id(3);
const HOME = id(10);
const RULE_TYPE = id(20);

const node = (n: number, more: Partial<BlockNode> = {}): BlockNode => ({
  id: id(1000 + n),
  type: 'text',
  v: 1,
  settings: {},
  ...more,
});
const page = (n: number, body: Partial<PageBody> = {}, root: BlockNode = node(n)): LiveObject => ({
  id: id(100 + n),
  kind: 'page',
  key: `page_${n}`,
  rev: 1,
  body: { title: { en: `Page ${n}` }, params: [], vars: [], root, ...body },
});
const nav = (n: number, body: Partial<NavItemBody> = {}): LiveObject => ({
  id: id(500 + n),
  kind: 'nav_item',
  key: `nav_${n}`,
  rev: 1,
  body: { label: { en: `Item ${n}` }, order: n, ...body },
});
const role = (
  roleId: string,
  key: string,
  body: Partial<Extract<LiveObject, { kind: 'role' }>['body']> = {},
): LiveObject => ({
  id: roleId,
  kind: 'role',
  key,
  rev: 1,
  body: { name: { en: key }, grants: {}, rules: {}, ...body },
});

const source = role(SOURCE, 'sales', {
  name: { en: 'Sales' },
  grants: { 'config.edit.pages': true },
  rules: { [RULE_TYPE]: { read: { allow: true } } },
  homePageId: HOME,
  order: 30,
});
const NEW_ROLE = { id: NEW, name: { en: 'Sales Berlin' } };

const world: LiveObject[] = [
  source,
  role(OTHER, 'viewer'),
  page(1, { roles: [SOURCE, OTHER] }),
  page(2, {}, node(2, { children: [node(3, { roles: [OTHER, SOURCE] }), node(4)] })),
  page(
    3,
    { roles: [OTHER] },
    node(5, { slots: { one: [node(6, { roles: [SOURCE] })], two: [node(7, { roles: [OTHER] })] } }),
  ),
  page(4),
  nav(1, { roles: [SOURCE] }),
  nav(2, { roles: [OTHER] }),
  nav(3),
];

const bodyOf = (ops: DraftOp[], objectId: string) => {
  const op = ops.find((o) => o.op === 'update' && o.id === objectId);
  return op && op.op === 'update' ? (op.body as PageBody & NavItemBody) : undefined;
};

describe('copyRoleOps', () => {
  it('adds the new role with the grants, rules, home page and order of the source', () => {
    const [first] = copyRoleOps(world, SOURCE, NEW_ROLE);
    expect(first).toEqual({
      op: 'add',
      object: {
        id: NEW,
        kind: 'role',
        key: 'x_sales_berlin',
        body: {
          name: { en: 'Sales Berlin' },
          grants: { 'config.edit.pages': true },
          rules: { [RULE_TYPE]: { read: { allow: true } } },
          homePageId: HOME,
          order: 30,
        },
      },
    });
    // A copy of the rules, not the same objects.
    const body = first?.op === 'add' ? (first.object.body as RoleBody) : undefined;
    expect(body?.rules).not.toBe((source.body as RoleBody).rules);
  });

  it('carries the audience over: the copy of a portal role is a portal role (T20BS03)', () => {
    const portal = role(SOURCE, 'customer', {
      audience: 'portal',
      rules: { [RULE_TYPE]: { read: { allow: true } } },
    });
    const bodyIn = (ops: DraftOp[]) =>
      ops[0]?.op === 'add' ? (ops[0].object.body as RoleBody) : undefined;
    for (const options of [{}, { roleApps: false, pages: false }]) {
      const ops = copyRoleOps([portal, ...world.slice(1)], SOURCE, NEW_ROLE, options);
      expect(bodyIn(ops)).toMatchObject({ audience: 'portal', grants: {} });
    }
    const members = role(SOURCE, 'sales', { audience: 'members' });
    expect(bodyIn(copyRoleOps([members], SOURCE, NEW_ROLE))?.audience).toBe('members');
    // Without the member in the source the copy has none either.
    expect(bodyIn(copyRoleOps(world, SOURCE, NEW_ROLE))).not.toHaveProperty('audience');
  });

  it('makes the key as for a new role, free among the keys of the stack', () => {
    const taken = [...world, role(id(9), 'x_sales_berlin')];
    const [first] = copyRoleOps(taken, SOURCE, NEW_ROLE);
    expect(first?.op === 'add' && first.object.key).toBe('x_sales_berlin_00003');
    const [custom] = copyRoleOps(world, SOURCE, NEW_ROLE, { prefix: '' });
    expect(custom?.op === 'add' && custom.object.key).toBe('sales_berlin');
  });

  it('leaves out an absent home page and order', () => {
    const plain = [role(SOURCE, 'sales'), ...world.slice(1)];
    const [first] = copyRoleOps(plain, SOURCE, NEW_ROLE);
    expect(first?.op === 'add' && first.object.body).toEqual({
      name: { en: 'Sales Berlin' },
      grants: {},
      rules: {},
    });
  });

  it('adds the new id, once, to every list that names the source and to no other', () => {
    const ops = copyRoleOps(world, SOURCE, NEW_ROLE);
    expect(bodyOf(ops, id(101))?.roles).toEqual([SOURCE, OTHER, NEW]);
    // A block node in the middle of a tree, and one in a slot.
    const two = bodyOf(ops, id(102));
    expect(two?.roles).toBeUndefined();
    expect(two?.root.children?.[0]?.roles).toEqual([OTHER, SOURCE, NEW]);
    expect(two?.root.children?.[1]).toEqual(node(4));
    const three = bodyOf(ops, id(103));
    expect(three?.roles).toEqual([OTHER]);
    expect(three?.root.slots?.one?.[0]?.roles).toEqual([SOURCE, NEW]);
    expect(three?.root.slots?.two?.[0]?.roles).toEqual([OTHER]);
    expect(bodyOf(ops, id(501))?.roles).toEqual([SOURCE, NEW]);
    // Untouched: no operation at all for these.
    for (const untouched of [id(104), id(502), id(503)]) {
      expect(ops.some((o) => o.op === 'update' && o.id === untouched)).toBe(false);
    }
    // The new id stands in each list once, in the whole of the operations.
    const text = JSON.stringify(ops.slice(1));
    expect(text.split(NEW).length - 1).toBe(4);
  });

  it('stays absent where a list is absent: it already means everyone', () => {
    const ops = copyRoleOps(world, SOURCE, NEW_ROLE);
    const one = bodyOf(ops, id(101));
    const three = bodyOf(ops, id(103));
    expect(three?.root.roles).toBeUndefined();
    expect('roles' in (three?.root ?? {})).toBe(false);
    expect(one?.root.roles).toBeUndefined();
    expect('roles' in (one?.root ?? {})).toBe(false);
  });

  it('copies no page and adds nothing but the role', () => {
    const ops = copyRoleOps(world, SOURCE, NEW_ROLE);
    expect(ops.filter((o) => o.op === 'add')).toHaveLength(1);
    expect(ops.every((o) => o.op === 'add' || o.op === 'update')).toBe(true);
    expect(ops.filter((o) => o.op === 'update')).toHaveLength(4);
  });

  it('is nothing for a role it does not know, and does not touch what it was given', () => {
    expect(copyRoleOps(world, id(99), NEW_ROLE)).toEqual([]);
    const before = structuredClone(world);
    copyRoleOps(world, SOURCE, NEW_ROLE);
    expect(world).toEqual(before);
  });

  it('adds the new id also when the new role is already in a list (once)', () => {
    const had = [...world.slice(0, 2), page(1, { roles: [SOURCE, NEW] }), ...world.slice(3)];
    const ops = copyRoleOps(had, SOURCE, NEW_ROLE);
    expect(ops.some((o) => o.op === 'update' && o.id === id(101))).toBe(false);
  });

  it('leaves a list that already holds the most roles allowed, and counts it', () => {
    const full = Array.from({ length: 3 }, (_, i) => id(700 + i));
    const crowded = [...world, page(8, { roles: [SOURCE, ...full.slice(1)] })];
    const plan = copyRolePlan(crowded, SOURCE, NEW_ROLE, { rolesPerItem: 3 });
    expect(plan.full).toBe(1);
    expect(plan.ops.some((o) => o.op === 'update' && o.id === id(108))).toBe(false);
    // The others are one short of the limit or under it.
    expect(plan.updated).toBe(4);
  });

  it('without `config.edit.pages` holds the role alone', () => {
    const ops = copyRoleOps(world, SOURCE, NEW_ROLE, { pages: false });
    expect(ops).toHaveLength(1);
    expect(ops[0]?.op).toBe('add');
  });
});

describe('copyRoleOps without the feature builder.role_apps', () => {
  const ops = copyRoleOps(world, SOURCE, NEW_ROLE, { roleApps: false });

  it('copies the grants and rules and leaves out the home page and the order', () => {
    expect(ops[0]).toMatchObject({
      op: 'add',
      object: { body: { grants: { 'config.edit.pages': true }, rules: { [RULE_TYPE]: {} } } },
    });
    const added = ops[0]?.op === 'add' ? (ops[0].object.body as object) : {};
    expect('homePageId' in added).toBe(false);
    expect('order' in added).toBe(false);
  });

  it('adds the new id to the roles of pages and navigation items only', () => {
    expect(bodyOf(ops, id(101))?.roles).toEqual([SOURCE, OTHER, NEW]);
    expect(bodyOf(ops, id(501))?.roles).toEqual([SOURCE, NEW]);
    // Page 2 and page 3 name the source only in block nodes: nothing to change.
    expect(ops.some((o) => o.op === 'update' && o.id === id(102))).toBe(false);
    expect(ops.some((o) => o.op === 'update' && o.id === id(103))).toBe(false);
  });

  it('changes no unit the server compares (roleAppUnits) in any operation', () => {
    const before = new Map(world.map((o) => [o.id, o]));
    for (const op of ops) {
      if (op.op === 'add') {
        expect(roleAppUnits(op.object.kind, op.object.body)).toEqual({});
      } else if (op.op === 'update') {
        const was = before.get(op.id);
        expect(was).toBeDefined();
        expect(roleAppUnits(was?.kind ?? '', op.body)).toEqual(
          roleAppUnits(was?.kind ?? '', was?.body),
        );
      }
    }
  });
});

describe('batchOps', () => {
  const many = (n: number): LiveObject[] => [
    source,
    ...Array.from({ length: n }, (_, i) => page(i + 1, { roles: [SOURCE] })),
  ];

  it('splits more than 200 operations, the role first, each batch of at most 200', () => {
    const ops = copyRoleOps(many(450), SOURCE, NEW_ROLE);
    expect(ops).toHaveLength(451);
    const batches = batchOps(ops);
    expect(batches.map((b) => b.length)).toEqual([DRAFT_OPS_MAX, DRAFT_OPS_MAX, 51]);
    expect(batches[0]?.[0]?.op).toBe('add');
    expect(batches.flat()).toEqual(ops);
    // Only the first batch adds anything: the others stand on the role it made.
    expect(batches.slice(1).every((b) => b.every((o) => o.op === 'update'))).toBe(true);
  });

  it('keeps 200 operations in one batch and sends nothing for nothing', () => {
    expect(batchOps(copyRoleOps(many(199), SOURCE, NEW_ROLE))).toHaveLength(1);
    expect(batchOps(copyRoleOps(many(200), SOURCE, NEW_ROLE))).toHaveLength(2);
    expect(batchOps([])).toEqual([]);
  });
});
