// The navigation tree as the editor works on it: built from the live `nav_item` objects, and every
// change is a list of `DraftOp`s (an update of the items whose place changed). Pure.
import {
  DEFAULT_CONFIG_LIMITS,
  type DraftOp,
  type LiveObject,
  type NavItemBody,
  TENANT_KEY_PREFIX,
} from '@erp/config';

export interface NavNode {
  id: string;
  key: string;
  body: NavItemBody;
  children: NavNode[];
}

const ORDER_STEP = 10;

const byOrder = (a: NavNode, b: NavNode): number =>
  a.body.order - b.body.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The top level of the tree, siblings ordered by `order`, then id. Items that cannot be reached from the top are left out. */
export function buildNav(objects: readonly LiveObject[]): NavNode[] {
  const items = objects.flatMap((o) =>
    o.kind === 'nav_item' ? [{ id: o.id, key: o.key, body: o.body, children: [] } as NavNode] : [],
  );
  const byId = new Map(items.map((n) => [n.id, n]));
  const roots: NavNode[] = [];
  for (const node of items) {
    const parent = node.body.parentId ? byId.get(node.body.parentId) : undefined;
    // An item whose parent is gone is shown at the top, so that it can be fixed or removed.
    if (parent && parent !== node) parent.children.push(node);
    else roots.push(node);
  }
  const sortAll = (list: NavNode[]) => {
    list.sort(byOrder);
    for (const n of list) sortAll(n.children);
  };
  sortAll(roots);
  return roots;
}

export function flatten(tree: readonly NavNode[]): NavNode[] {
  return tree.flatMap((n) => [n, ...flatten(n.children)]);
}

export function findNav(tree: readonly NavNode[], id: string): NavNode | undefined {
  return flatten(tree).find((n) => n.id === id);
}

/** The siblings of an item (itself included) and its parent. */
function placeOf(
  tree: readonly NavNode[],
  id: string,
): { parent: NavNode | undefined; siblings: NavNode[]; index: number } | undefined {
  const search = (
    list: readonly NavNode[],
    parent: NavNode | undefined,
  ): ReturnType<typeof placeOf> => {
    const index = list.findIndex((n) => n.id === id);
    if (index >= 0) return { parent, siblings: [...list], index };
    for (const n of list) {
      const found = search(n.children, n);
      if (found) return found;
    }
    return undefined;
  };
  return search(tree, undefined);
}

/** The levels below an item, itself included. */
function height(node: NavNode): number {
  return 1 + Math.max(0, ...node.children.map(height));
}
/** The level of an item: a top-level item is level 1. */
export function levelOf(tree: readonly NavNode[], id: string): number {
  const walk = (list: readonly NavNode[], level: number): number | undefined => {
    for (const n of list) {
      if (n.id === id) return level;
      const deeper = walk(n.children, level + 1);
      if (deeper !== undefined) return deeper;
    }
    return undefined;
  };
  return walk(tree, 1) ?? 1;
}

function withPlace(body: NavItemBody, order: number, parentId: string | undefined): NavItemBody {
  const { parentId: _gone, ...rest } = body;
  return { ...rest, order, ...(parentId ? { parentId } : {}) };
}

const same = (a: NavItemBody, b: NavItemBody) => JSON.stringify(a) === JSON.stringify(b);

/** Updates for the items of a sibling list that now have another order or parent. */
function settle(list: readonly NavNode[], parentId: string | undefined): DraftOp[] {
  return list.flatMap((n, i) => {
    const body = withPlace(n.body, (i + 1) * ORDER_STEP, parentId);
    return same(body, n.body) ? [] : [{ op: 'update', id: n.id, body } as DraftOp];
  });
}

/**
 * Puts an item at `index` among the children of `parentId` (undefined: the top level). The
 * siblings of both places are numbered again. Refuses (undefined) a place inside the item itself
 * and a place that would leave the depth limit.
 */
export function placeOps(
  tree: readonly NavNode[],
  id: string,
  parentId: string | undefined,
  index: number,
  navDepth: number = DEFAULT_CONFIG_LIMITS.navDepth,
): DraftOp[] | undefined {
  const node = findNav(tree, id);
  const from = placeOf(tree, id);
  if (!node || !from) return undefined;
  if (parentId && findNav([node], parentId)) return undefined;
  const target = parentId ? findNav(tree, parentId) : undefined;
  if (parentId && !target) return undefined;
  const level = parentId ? levelOf(tree, parentId) + 1 : 1;
  if (level + height(node) - 1 > navDepth) return undefined;
  const without = from.siblings.filter((n) => n.id !== id);
  const targetList = parentId ? (target?.children ?? []).filter((n) => n.id !== id) : without;
  const into = parentId ? targetList : without;
  const at = Math.max(0, Math.min(index, into.length));
  const placed = [...into.slice(0, at), node, ...into.slice(at)];
  const ops: DraftOp[] = [];
  if ((from.parent?.id ?? undefined) !== parentId) ops.push(...settle(without, from.parent?.id));
  ops.push(...settle(placed, parentId));
  return ops;
}

export function moveOps(
  tree: readonly NavNode[],
  id: string,
  delta: -1 | 1,
  navDepth: number = DEFAULT_CONFIG_LIMITS.navDepth,
): DraftOp[] | undefined {
  const at = placeOf(tree, id);
  if (!at) return undefined;
  const to = at.index + delta;
  if (to < 0 || to >= at.siblings.length) return undefined;
  return placeOps(tree, id, at.parent?.id, to, navDepth);
}

/** Under the item just above it. */
export function indentOps(
  tree: readonly NavNode[],
  id: string,
  navDepth: number = DEFAULT_CONFIG_LIMITS.navDepth,
): DraftOp[] | undefined {
  const at = placeOf(tree, id);
  const above = at ? at.siblings[at.index - 1] : undefined;
  return above ? placeOps(tree, id, above.id, above.children.length, navDepth) : undefined;
}

/** Out of its parent, to the place right after the parent. */
export function outdentOps(
  tree: readonly NavNode[],
  id: string,
  navDepth: number = DEFAULT_CONFIG_LIMITS.navDepth,
): DraftOp[] | undefined {
  const at = placeOf(tree, id);
  if (!at?.parent) return undefined;
  const up = placeOf(tree, at.parent.id);
  return up ? placeOps(tree, id, up.parent?.id, up.index + 1, navDepth) : undefined;
}

/** Removes an item and everything under it, the deepest first. */
export function removeOps(tree: readonly NavNode[], id: string): DraftOp[] {
  const node = findNav(tree, id);
  if (!node) return [];
  return flatten([node])
    .reverse()
    .map((n) => ({ op: 'remove', id: n.id }) as DraftOp);
}

export function updateOp(node: NavNode, patch: Partial<NavItemBody>): DraftOp {
  const body = { ...node.body, ...patch } as Record<string, unknown>;
  for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k];
  return { op: 'update', id: node.id, body: body as unknown as NavItemBody };
}

/** The key of a new item: the tenant prefix and the end of its id, which is never taken twice. */
export function navKey(id: string, prefix: string = TENANT_KEY_PREFIX): string {
  return `${prefix}nav_${id.replaceAll('-', '').slice(-12)}`;
}

/** An `add` that puts a new item at the end of its parent's children. */
export function addOps(
  tree: readonly NavNode[],
  item: { id: string; label: NavItemBody['label']; parentId?: string; pageId?: string },
  prefix: string = TENANT_KEY_PREFIX,
  navDepth: number = DEFAULT_CONFIG_LIMITS.navDepth,
): DraftOp[] | undefined {
  const parent = item.parentId ? findNav(tree, item.parentId) : undefined;
  if (item.parentId && (!parent || levelOf(tree, parent.id) + 1 > navDepth)) return undefined;
  const siblings = item.parentId ? (parent?.children ?? []) : tree;
  const order = (siblings.at(-1)?.body.order ?? 0) + ORDER_STEP;
  return [
    {
      op: 'add',
      object: {
        id: item.id,
        kind: 'nav_item',
        key: navKey(item.id, prefix),
        body: {
          label: item.label,
          order,
          ...(item.parentId ? { parentId: item.parentId } : {}),
          ...(item.pageId ? { pageId: item.pageId } : {}),
        },
      },
    },
  ];
}
