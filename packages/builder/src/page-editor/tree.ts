// The block tree of a page, edited as plain data (configuration.md §2.6). Every function is pure:
// it returns the new root, or `undefined` when the change is not possible (the root cannot be
// moved or removed, a block cannot go into itself). A node holds `children` or named `slots`,
// never both, so a change keeps whichever form the node has.
import type { BlockNode } from '@erp/config';

/** The slot a `text` or `figure` block keeps its blocks in. */
export const CHILDREN = 'children';
/** The depth of a page stays a format rule (configuration.md §2.6); the node count is a limit. */
export const PAGE_DEPTH_MAX = 12;

/** What the tree needs of a block definition: the declared slots. */
export interface SlotInfo {
  slots?: 'children' | readonly string[] | undefined;
}

/** A place a block can be put: the end of a slot of a container. */
export interface Place {
  parentId: string;
  slot: string;
}

export function findNode(node: BlockNode, id: string): BlockNode | undefined {
  if (node.id === id) return node;
  for (const child of allChildren(node)) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return undefined;
}

export function allChildren(node: BlockNode): BlockNode[] {
  return [...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()];
}

export function countNodes(node: BlockNode): number {
  return 1 + allChildren(node).reduce((n, c) => n + countNodes(c), 0);
}

export function depthOf(node: BlockNode): number {
  return 1 + allChildren(node).reduce((d, c) => Math.max(d, depthOf(c)), 0);
}

/** The slot names a node offers: from its definition, or for `tabs` the ids in its settings. */
export function slotNames(node: BlockNode, def: SlotInfo | undefined): string[] {
  if (def?.slots === 'children') return [CHILDREN];
  if (Array.isArray(def?.slots)) return [...(def.slots as readonly string[])];
  // `tabs` lists no slots: one per tab id of its settings.
  if (node.type === 'tabs' && Array.isArray(node.settings.tabs)) {
    return (node.settings.tabs as unknown[])
      .map((t) => (t as { id?: unknown } | null)?.id)
      .filter((id): id is string => typeof id === 'string' && id !== '');
  }
  return [];
}

/** The blocks in one slot of a node. */
export function listOf(node: BlockNode, slot: string): BlockNode[] {
  return slot === CHILDREN ? (node.children ?? []) : (node.slots?.[slot] ?? []);
}

/** The node with `list` in `slot`; an empty list leaves no key behind. */
function withList(node: BlockNode, slot: string, list: BlockNode[]): BlockNode {
  if (slot === CHILDREN) {
    const { children: _, ...rest } = node;
    return list.length > 0 ? { ...rest, children: list } : rest;
  }
  const { slots, ...rest } = node;
  const next = { ...(slots ?? {}) };
  if (list.length > 0 || slots?.[slot]) next[slot] = list;
  return Object.keys(next).length > 0 ? { ...rest, slots: next } : rest;
}

/** Applies `change` to the node with this id and returns the new tree. */
function mapNode(
  node: BlockNode,
  id: string,
  change: (n: BlockNode) => BlockNode,
): BlockNode | undefined {
  if (node.id === id) return change(node);
  let changed = false;
  const visit = (list: BlockNode[]): BlockNode[] =>
    list.map((c) => {
      const next = mapNode(c, id, change);
      if (next) {
        changed = true;
        return next;
      }
      return c;
    });
  const children = node.children ? visit(node.children) : undefined;
  const slots = node.slots
    ? Object.fromEntries(Object.entries(node.slots).map(([k, v]) => [k, visit(v)]))
    : undefined;
  if (!changed) return undefined;
  return { ...node, ...(children ? { children } : {}), ...(slots ? { slots } : {}) };
}

/** Where a node sits: its parent, slot and index; `undefined` for the root and for a stranger. */
export function locate(
  root: BlockNode,
  id: string,
): { parent: BlockNode; slot: string; index: number } | undefined {
  const slots = [CHILDREN, ...Object.keys(root.slots ?? {})];
  for (const slot of slots) {
    const list = listOf(root, slot);
    const index = list.findIndex((c) => c.id === id);
    if (index >= 0) return { parent: root, slot, index };
    for (const child of list) {
      const found = locate(child, id);
      if (found) return found;
    }
  }
  return undefined;
}

/** `node` put into `slot` of the node `parentId`, at `index` (the end by default). */
export function insertBlock(
  root: BlockNode,
  place: Place,
  node: BlockNode,
  index?: number,
): BlockNode | undefined {
  return mapNode(root, place.parentId, (parent) => {
    const list = [...listOf(parent, place.slot)];
    list.splice(index ?? list.length, 0, node);
    return withList(parent, place.slot, list);
  });
}

export function removeBlock(root: BlockNode, id: string): BlockNode | undefined {
  const at = locate(root, id);
  if (!at) return undefined;
  return mapNode(root, at.parent.id, (parent) =>
    withList(
      parent,
      at.slot,
      listOf(parent, at.slot).filter((c) => c.id !== id),
    ),
  );
}

/** One place up (`-1`) or down (`1`) among its siblings. */
export function moveBlock(root: BlockNode, id: string, delta: -1 | 1): BlockNode | undefined {
  const at = locate(root, id);
  if (!at) return undefined;
  const to = at.index + delta;
  const list = [...listOf(at.parent, at.slot)];
  if (to < 0 || to >= list.length) return undefined;
  const [moved] = list.splice(at.index, 1);
  if (!moved) return undefined;
  list.splice(to, 0, moved);
  return mapNode(root, at.parent.id, (parent) => withList(parent, at.slot, list));
}

/** The block `id` to the end of another slot; refused into itself or one of its own blocks. */
export function nestBlock(root: BlockNode, id: string, place: Place): BlockNode | undefined {
  const moved = findNode(root, id);
  if (!moved || !locate(root, id) || findNode(moved, place.parentId)) return undefined;
  const without = removeBlock(root, id);
  return without ? insertBlock(without, place, moved) : undefined;
}

/** The block `id` out of its container, to the place right after that container. */
export function unnestBlock(root: BlockNode, id: string): BlockNode | undefined {
  const at = locate(root, id);
  if (!at) return undefined;
  const above = locate(root, at.parent.id);
  const moved = findNode(root, id);
  if (!above || !moved) return undefined;
  const without = removeBlock(root, id);
  return without
    ? insertBlock(without, { parentId: above.parent.id, slot: above.slot }, moved, above.index + 1)
    : undefined;
}

/** A copy of a node and everything in it with new ids. */
export function cloneWithNewIds(node: BlockNode, newId: () => string): BlockNode {
  const copy = (n: BlockNode): BlockNode => {
    const { children, slots, ...rest } = n;
    return {
      ...structuredClone(rest),
      id: newId(),
      ...(children ? { children: children.map(copy) } : {}),
      ...(slots
        ? { slots: Object.fromEntries(Object.entries(slots).map(([k, v]) => [k, v.map(copy)])) }
        : {}),
    };
  };
  return copy(node);
}

/** A copy of the block right after it. */
export function duplicateBlock(
  root: BlockNode,
  id: string,
  newId: () => string,
): { root: BlockNode; id: string } | undefined {
  const at = locate(root, id);
  const original = findNode(root, id);
  if (!at || !original) return undefined;
  const copy = cloneWithNewIds(original, newId);
  const next = insertBlock(root, { parentId: at.parent.id, slot: at.slot }, copy, at.index + 1);
  return next ? { root: next, id: copy.id } : undefined;
}

/** Every place a block could be moved to: the slots of the containers outside the block itself. */
export function placesFor(
  root: BlockNode,
  id: string,
  defOf: (type: string) => SlotInfo | undefined,
): Place[] {
  const moved = findNode(root, id);
  const at = locate(root, id);
  if (!moved || !at) return [];
  const out: Place[] = [];
  const visit = (node: BlockNode) => {
    if (node.id === id) return;
    for (const slot of slotNames(node, defOf(node.type))) {
      if (!(node.id === at.parent.id && slot === at.slot)) out.push({ parentId: node.id, slot });
    }
    for (const child of allChildren(node)) visit(child);
  };
  visit(root);
  return out;
}

/** The node with this id replaced by `change(node)`; `undefined` when there is no such node. */
export function updateBlock(
  root: BlockNode,
  id: string,
  change: (node: BlockNode) => BlockNode,
): BlockNode | undefined {
  return mapNode(root, id, change);
}

/** The ids of a node and of every block in it. */
export function idsIn(node: BlockNode): string[] {
  return [node.id, ...allChildren(node).flatMap(idsIn)];
}
