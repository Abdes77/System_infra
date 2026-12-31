// What a proposal sends to the draft: its operations, with every block it adds or edits in its
// block's current version (`raiseNode`), as the editors store a block a person edits. An older
// client then shows its placeholder for the block, never a list without the view it was given.
import type { BlockRegistry } from '@erp/blocks';
import type { BlockNode, DraftOp } from '@erp/config';
import { raiseNode } from '../page-editor/raise.ts';
import type { DraftState } from '../source.ts';
import {
  blocksOf,
  isObject,
  liveObjects,
  type Members,
  type Placed,
  same,
  textOf,
} from './objects.ts';

/** A block with everything in it. One that says the same in the draft keeps its version. */
function raised(registry: BlockRegistry, old: Map<string, Placed>, node: unknown): unknown {
  if (!isObject(node)) return node;
  const inside = (list: unknown) =>
    Array.isArray(list) ? list.map((child) => raised(registry, old, child)) : list;
  const was = old.get(textOf(node.id))?.node;
  const says = ({ type, v, settings }: Members) => [type, v, settings];
  const def = registry.get(textOf(node.type));
  const own =
    def && !(was && same(says(was), says(node)))
      ? (raiseNode(def, node as unknown as BlockNode) as unknown as Members)
      : node;
  return {
    ...own,
    ...(own.children === undefined ? {} : { children: inside(own.children) }),
    ...(isObject(own.slots)
      ? { slots: Object.fromEntries(Object.entries(own.slots).map(([k, v]) => [k, inside(v)])) }
      : {}),
  };
}

/** The operations to apply; everything but the blocks of a page is as the proposal has it. */
export function raiseOps(
  registry: BlockRegistry,
  ops: readonly DraftOp[],
  base: DraftState,
): DraftOp[] {
  const before = liveObjects(base.layers, base.doc);
  // Only the body of a page has a `root`: an update does not say the kind of its object.
  const bodyOf = (id: unknown, body: unknown): unknown =>
    isObject(body) && isObject(body.root)
      ? { ...body, root: raised(registry, blocksOf(before.get(textOf(id))?.body), body.root) }
      : body;
  return ops.map((op) => {
    if (op.op === 'update') return { ...op, body: bodyOf(op.id, op.body) } as DraftOp;
    if (op.op !== 'add') return op;
    const { object } = op;
    return { ...op, object: { ...object, body: bodyOf(object.id, object.body) } } as DraftOp;
  });
}
