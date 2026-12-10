// Blocks shown per role (T04S10, configuration.md §5.6, §5.9): `resolveConfig` removes a block
// node whose `roles` name no held role, with everything under it, drops a page whose root goes
// (and the navigation that opens it), and sends no `roles` member on any node. `roleAppUnits` is
// the part of a body that needs the feature `builder.role_apps`.
import { describe, expect, it } from 'vitest';
import {
  type BlockNode,
  type ConfigInput,
  type ConfigObject,
  PAGE_DEPTH_MAX,
  type ResolvedConfig,
  resolveConfig,
  roleAppUnits,
} from '../src/index.ts';

const id = (n: number): string => `0190f410-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(1);
const ROLE_A = id(2);
const ROLE_B = id(3);
const ROLE_C = id(4);
const HOME = id(10);
const DESK = id(11);
const NAV_HOME = id(20);
const NAV_DESK = id(21);
const USER = id(99);

const text = (n: number, roles?: string[]): BlockNode => ({
  id: id(1000 + n),
  type: 'text',
  v: 1,
  settings: { text: { en: `block ${n}` } },
  ...(roles === undefined ? {} : { roles }),
});
const box = (n: number, more: Partial<BlockNode>): BlockNode => ({
  id: id(1000 + n),
  type: 'container',
  v: 1,
  settings: { layout: 'stack' },
  ...more,
});

const role = (objectId: string, key: string): ConfigObject => ({
  id: objectId,
  kind: 'role',
  key,
  rev: 1,
  body: { name: { en: key }, grants: {}, rules: {} },
});
const page = (objectId: string, key: string, root: BlockNode): ConfigObject => ({
  id: objectId,
  kind: 'page',
  key,
  rev: 1,
  body: { title: { en: key }, params: [], vars: [], root },
});
const navItem = (objectId: string, key: string, pageId: string, order: number): ConfigObject => ({
  id: objectId,
  kind: 'nav_item',
  key,
  rev: 1,
  body: { label: { en: key }, order, pageId },
});

/**
 * The home page: the root's children are a block of A (with a child), a kept container holding a
 * block of B and one of A or B, and a container with slots: `main` holds a block of A and a kept
 * container whose slot holds a block of B; `side` holds a block without roles.
 */
const homeRoot = (): BlockNode =>
  box(1, {
    children: [
      box(2, { roles: [ROLE_A], children: [text(3)] }),
      box(4, { children: [text(5, [ROLE_B]), text(6, [ROLE_A, ROLE_B])] }),
      box(7, {
        slots: {
          main: [text(8, [ROLE_A]), box(9, { slots: { inner: [text(10, [ROLE_B])] } })],
          side: [text(11)],
        },
      }),
    ],
  });
/** The desk: its root is limited to A. */
const deskRoot = (): BlockNode => box(20, { roles: [ROLE_A], children: [text(21)] });

const input = (): ConfigInput => ({
  layers: [
    {
      templateId: TEMPLATE,
      version: 1,
      doc: {
        schemaVersion: 2,
        objects: [
          role(ROLE_A, 'a'),
          role(ROLE_B, 'b'),
          role(ROLE_C, 'c'),
          page(HOME, 'home', homeRoot()),
          page(DESK, 'desk', deskRoot()),
          navItem(NAV_HOME, 'home', HOME, 1),
          navItem(NAV_DESK, 'desk', DESK, 2),
        ],
      },
    },
  ],
  doc: { schemaVersion: 2, objects: [] },
  features: ['core'],
});

/** The objects of the one layer of a stack built by `input`. */
const layerObjects = (from: ConfigInput): ConfigObject[] =>
  ((from.layers[0] as ConfigInput['layers'][number]).doc as { objects: ConfigObject[] }).objects;
const homeBody = (from: ConfigInput): { root: BlockNode } =>
  (layerObjects(from).find((o) => o.id === HOME) as ConfigObject).body as { root: BlockNode };

const resolve = (roles: string[], user: string | null = USER, from = input()): ResolvedConfig =>
  resolveConfig(from, roles, { id: user });
const rootOf = (r: ResolvedConfig, key: string): BlockNode | null =>
  r.pages.find((p) => p.key === key)?.root ?? null;
/** Every node id of a tree, depth first. */
function ids(node: BlockNode | null): string[] {
  if (node === null) return [];
  const below = [...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()];
  return [node.id, ...below.flatMap(ids)];
}
/** Whether any node of the result carries `roles`. */
const anyRoles = (r: ResolvedConfig): boolean =>
  JSON.stringify(r.pages.map((p) => p.root)).includes('"roles"');
const n = (k: number) => id(1000 + k);

describe('resolveConfig: blocks per role', () => {
  it('removes a block of a role the user lacks with what is under it, in children and in slots', () => {
    const r = resolve([ROLE_C]);
    expect(rootOf(r, 'home')).toEqual(
      box(1, {
        children: [
          box(4, { children: [] }),
          box(7, { slots: { main: [box(9, { slots: { inner: [] } })], side: [text(11)] } }),
        ],
      }),
    );
  });

  it('keeps a block of a held role at any depth, without its roles', () => {
    const r = resolve([ROLE_B]);
    expect(rootOf(r, 'home')).toEqual(
      box(1, {
        children: [
          box(4, { children: [text(5), text(6)] }),
          box(7, { slots: { main: [box(9, { slots: { inner: [text(10)] } })], side: [text(11)] } }),
        ],
      }),
    );
    expect(anyRoles(r)).toBe(false);
  });

  it('keeps a block whose roles name one held role of several, its roles removed', () => {
    const r = resolve([ROLE_A]);
    expect(ids(rootOf(r, 'home'))).toEqual([1, 2, 3, 4, 6, 7, 8, 9, 11].map(n));
    expect(rootOf(r, 'desk')).toEqual(box(20, { children: [text(21)] }));
    expect(anyRoles(r)).toBe(false);
  });

  it('drops a page whose root goes, with its navigation item', () => {
    const without = resolve([ROLE_B]);
    expect(without.pages.map((p) => p.key)).toEqual(['home']);
    expect(without.navigation.map((i) => i.key)).toEqual(['home']);
    const withA = resolve([ROLE_A]);
    expect(withA.pages.map((p) => p.key)).toEqual(['desk', 'home']);
    expect(withA.navigation.map((i) => i.key)).toEqual(['home', 'desk']);
  });

  it('keeps only the blocks without roles for a user without roles and for nobody', () => {
    for (const r of [resolve([]), resolve([ROLE_A, ROLE_B], null)]) {
      expect(ids(rootOf(r, 'home'))).toEqual([1, 4, 7, 9, 11].map(n));
      expect(rootOf(r, 'desk')).toBeNull();
      expect(r.navigation.map((i) => i.key)).toEqual(['home']);
      expect(anyRoles(r)).toBe(false);
    }
  });

  it('changes no argument and gives deep-equal results for one role set', () => {
    const given = input();
    const before = structuredClone(given);
    const roles = [ROLE_A];
    const first = resolveConfig(given, roles, { id: USER });
    expect(given).toStrictEqual(before);
    expect(roles).toEqual([ROLE_A]);
    // The stored tree still has its roles and every node.
    expect(homeBody(given).root).toStrictEqual(homeRoot());
    // Two users with one role set get deep-equal results; so does the same user again.
    const other = resolveConfig(input(), [ROLE_A, ROLE_A], { id: id(98) });
    expect(other).toStrictEqual(first);
    expect(resolveConfig(given, roles, { id: USER })).toStrictEqual(first);
    // A result shares no node with the stored tree: changing it changes nothing stored.
    (first.pages.find((p) => p.key === 'home')?.root as BlockNode).id = 'changed';
    expect(homeBody(given).root).toStrictEqual(homeRoot());
  });

  it('trims at the deepest level the format allows', () => {
    // A chain of containers PAGE_DEPTH_MAX deep; each holds a block of B beside the next one.
    let root: BlockNode = text(0, [ROLE_B]);
    for (let depth = PAGE_DEPTH_MAX - 1; depth >= 1; depth -= 1) {
      root = box(depth, { children: [root, text(100 + depth, [ROLE_B]), text(200 + depth)] });
    }
    const deep = input();
    layerObjects(deep).push(page(id(12), 'deep', root));
    const kept = ids(rootOf(resolve([ROLE_A], USER, deep), 'deep'));
    expect(kept).toHaveLength(2 * (PAGE_DEPTH_MAX - 1));
    expect(kept).not.toContain(n(0));
    expect(kept.some((k) => ids(root).indexOf(k) < 0)).toBe(false);
    expect(ids(rootOf(resolve([ROLE_B], USER, deep), 'deep'))).toEqual(ids(root));
  });
});

describe('resolveConfig: the home page per role (§5.9)', () => {
  const FEATURED = id(12);
  const ONLY_A = id(13);
  type Home = { homePageId?: string; order?: number };
  /** The input of `input()` with pages the home page can name, and the given roles' home pages. */
  const withHomes = (homes: Record<string, Home>): ConfigInput => {
    const from = input();
    const objects = layerObjects(from);
    for (const o of objects) {
      if (o.kind === 'role' && homes[o.id] !== undefined) o.body = { ...o.body, ...homes[o.id] };
    }
    const featured = page(FEATURED, 'featured', text(30));
    (featured.body as { feature?: string }).feature = 'crm.gated';
    const onlyA = page(ONLY_A, 'only_a', text(31));
    (onlyA.body as { roles?: string[] }).roles = [ROLE_A];
    objects.push(featured, onlyA);
    return from;
  };
  const homeOf = (roles: string[], homes: Record<string, Home>, user: string | null = USER) =>
    resolve(roles, user, withHomes(homes)).homePageId;

  it('is the home page of the held role that comes first by order, whatever the key or id', () => {
    // A (key a, lower id) has order 2, B order 1; both pages are kept for a user who holds both.
    const homes = {
      [ROLE_A]: { homePageId: HOME, order: 2 },
      [ROLE_B]: { homePageId: DESK, order: 1 },
    };
    expect(homeOf([ROLE_A, ROLE_B], homes)).toBe(DESK);
    expect(homeOf([ROLE_B, ROLE_A], homes)).toBe(DESK);
    // B alone does not keep the desk (its root is limited to A): B alone has no home page.
    expect(homeOf([ROLE_B], homes)).toBeUndefined();
    expect(homeOf([ROLE_A], homes)).toBe(HOME);
  });

  it('counts an absent order as 0, so a negative order comes before it', () => {
    const homes = (orderA?: number) => ({
      [ROLE_A]: { homePageId: DESK, ...(orderA === undefined ? {} : { order: orderA }) },
      [ROLE_B]: { homePageId: HOME, order: 0 },
    });
    // Equal order 0: A has the shorter key `a`, so its page is first.
    expect(homeOf([ROLE_A, ROLE_B], homes())).toBe(DESK);
    expect(homeOf([ROLE_A, ROLE_B], homes(0))).toBe(DESK);
    expect(homeOf([ROLE_A, ROLE_B], homes(1))).toBe(HOME);
    expect(homeOf([ROLE_A, ROLE_B], homes(-1))).toBe(DESK);
  });

  it('decides equal order by key, then by id', () => {
    const homes = {
      [ROLE_A]: { homePageId: DESK, order: 3 }, // key a
      [ROLE_B]: { homePageId: HOME, order: 3 }, // key b
    };
    expect(homeOf([ROLE_A, ROLE_B], homes)).toBe(DESK);
    // Same key on two roles: the lower id first (roles of one key can only meet in a tenant
    // document that holds an orphaned and a live role; the order is still total).
    const same = withHomes({
      [ROLE_A]: { homePageId: DESK, order: 3 },
      [ROLE_B]: { homePageId: HOME, order: 3 },
    });
    for (const o of layerObjects(same)) if (o.kind === 'role') o.key = 'same';
    expect(resolve([ROLE_A, ROLE_B], USER, same).homePageId).toBe(DESK);
  });

  it("passes over a home page that is not kept and takes the next role's", () => {
    const homes = {
      [ROLE_A]: { homePageId: FEATURED, order: 1 }, // its feature is off
      [ROLE_B]: { homePageId: HOME, order: 2 },
      [ROLE_C]: { homePageId: ONLY_A, order: 0 }, // limited to A by the page's roles
    };
    expect(homeOf([ROLE_A, ROLE_B], homes)).toBe(HOME);
    expect(homeOf([ROLE_B, ROLE_C], homes)).toBe(HOME);
    // The page returns when its feature is on.
    const on = withHomes(homes);
    on.features = ['core', 'crm.gated'];
    expect(resolve([ROLE_A, ROLE_B], USER, on).homePageId).toBe(FEATURED);
  });

  it('never names a page that is not in `pages`: page roles, feature, a removed root, no page', () => {
    for (const home of [FEATURED, ONLY_A, DESK, id(77)]) {
      const r = resolve([ROLE_B], USER, withHomes({ [ROLE_B]: { homePageId: home } }));
      expect(r.homePageId, home).toBeUndefined();
      expect('homePageId' in r, home).toBe(false);
    }
    // A user whose only home page is hidden by roles of the root sees none; one who keeps it, does.
    const homes = { [ROLE_A]: { homePageId: DESK } };
    expect(homeOf([ROLE_B], homes)).toBeUndefined();
    expect(homeOf([ROLE_A], homes)).toBe(DESK);
    for (const held of [[ROLE_A], [ROLE_B], [ROLE_C], [ROLE_A, ROLE_B], []]) {
      const r = resolve(
        held,
        USER,
        withHomes({
          [ROLE_A]: { homePageId: DESK },
          [ROLE_B]: { homePageId: ONLY_A },
          [ROLE_C]: { homePageId: FEATURED },
        }),
      );
      if (r.homePageId !== undefined) expect(r.pages.map((p) => p.id)).toContain(r.homePageId);
    }
  });

  it('does not count a role that is not held, an unknown role, or nobody', () => {
    const homes = { [ROLE_A]: { homePageId: HOME, order: 1 } };
    expect(homeOf([ROLE_B], homes)).toBeUndefined();
    expect(homeOf([id(55)], homes)).toBeUndefined();
    expect(homeOf([], homes)).toBeUndefined();
    expect(homeOf([ROLE_A], homes, null)).toBeUndefined();
    expect(homeOf([ROLE_A], homes)).toBe(HOME);
  });

  it('is absent without any home page, and leaves the other members as they were', () => {
    const plain = resolve([ROLE_A]);
    expect('homePageId' in plain).toBe(false);
    const withHome = resolveConfig(withHomes({ [ROLE_A]: { homePageId: HOME } }), [ROLE_A], {
      id: USER,
    });
    const { homePageId, ...rest } = withHome;
    expect(homePageId).toBe(HOME);
    // Only the three pages added by the helper differ.
    expect(rest.navigation).toEqual(plain.navigation);
    expect(rest.recordTypes).toEqual(plain.recordTypes);
    expect(rest.grants).toEqual(plain.grants);
    // A home page needs no navigation item.
    expect(withHome.navigation.some((i) => i.pageId === HOME)).toBe(true);
  });
});

describe('roleAppUnits', () => {
  it('gives the roles of each node of a page by node id, sorted, and nothing for a node without', () => {
    const units = roleAppUnits('page', homeBody(input()));
    expect(units).toEqual({
      nodes: [
        [n(10), [ROLE_B]],
        [n(2), [ROLE_A]],
        [n(5), [ROLE_B]],
        [n(6), [ROLE_A, ROLE_B].sort()],
        [n(8), [ROLE_A]],
      ].sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)),
    });
    // The order of the roles of a node does not count; a page without block roles has none.
    const swapped = { root: box(1, { children: [text(2, [ROLE_B, ROLE_A])] }) };
    const sorted = { root: box(1, { children: [text(2, [ROLE_A, ROLE_B])] }) };
    expect(roleAppUnits('page', swapped)).toEqual(roleAppUnits('page', sorted));
    expect(roleAppUnits('page', { root: homeRoot().children?.[1] })).not.toEqual(
      roleAppUnits('page', undefined),
    );
    expect(roleAppUnits('page', { root: text(1) })).toEqual(roleAppUnits('page', undefined));
    expect(roleAppUnits('page', { root: text(1) })).toEqual({ nodes: [] });
  });

  it('tells a moved, added, removed or changed block role apart from none', () => {
    const base = roleAppUnits('page', { root: box(1, { children: [text(2, [ROLE_A])] }) });
    for (const changed of [
      { root: box(1, { children: [text(2, [ROLE_B])] }) },
      { root: box(1, { children: [text(2)] }) },
      { root: box(1, { children: [text(2, [ROLE_A]), text(3, [ROLE_A])] }) },
      { root: box(1, { children: [text(3, [ROLE_A])] }) },
      { root: box(1, { roles: [ROLE_A], children: [text(2, [ROLE_A])] }) },
    ]) {
      expect(roleAppUnits('page', changed)).not.toEqual(base);
    }
    // Other members of the page change nothing.
    expect(
      roleAppUnits('page', {
        title: { en: 'Other' },
        roles: [ROLE_C],
        root: box(1, { settings: { layout: 'row' }, children: [text(2, [ROLE_A]), text(4)] }),
      }),
    ).toEqual(base);
  });

  it('gives the home page and order of a role', () => {
    expect(roleAppUnits('role', { name: { en: 'x' }, grants: {}, rules: {} })).toEqual({});
    expect(roleAppUnits('role', undefined)).toEqual({});
    expect(
      roleAppUnits('role', {
        name: { en: 'x' },
        grants: {},
        rules: {},
        homePageId: HOME,
        order: 3,
      }),
    ).toEqual({ homePageId: HOME, order: 3 });
    expect(roleAppUnits('role', { homePageId: HOME })).not.toEqual(
      roleAppUnits('role', { homePageId: DESK }),
    );
    expect(roleAppUnits('role', { order: 1 })).not.toEqual(roleAppUnits('role', { order: 2 }));
    // Grants, rules and the name are not of `builder.role_apps`.
    expect(
      roleAppUnits('role', { name: { en: 'y' }, grants: { customize: true }, order: 1 }),
    ).toEqual(roleAppUnits('role', { name: { en: 'x' }, grants: {}, rules: {}, order: 1 }));
  });

  it('gives nothing for every other kind, and reads a malformed body without throwing', () => {
    for (const kind of ['record_type', 'field', 'nav_item', 'theme', 'unknown']) {
      expect(roleAppUnits(kind, { roles: [ROLE_A], homePageId: HOME, order: 1 })).toEqual({});
    }
    for (const body of [null, 3, 'x', [], { root: null }, { root: { children: 3, slots: [] } }]) {
      expect(() => roleAppUnits('page', body)).not.toThrow();
      expect(() => roleAppUnits('role', body)).not.toThrow();
    }
    expect(roleAppUnits('page', { root: { id: 'r', roles: 'x' } })).toEqual({
      nodes: [['r', 'x']],
    });
  });
});
