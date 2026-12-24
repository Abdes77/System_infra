// A block whose settings are edited is stored in its block's current version: a client that does
// not know that version shows its placeholder, never a list without the view it was given (it
// would drop the `viewId` it does not know). Opening or moving a block changes nothing.
import type { AnyBlockDefinition } from '@erp/blocks';
import type { BlockNode, JsonObject } from '@erp/config';

/** The same value however its keys are ordered: for comparing settings and pages. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

/**
 * The node at `def.version` with its settings migrated; the node itself when there is nothing
 * newer, or when `migrate` throws (settings that are not valid yet: the draft holds them back).
 */
export function raiseNode(def: AnyBlockDefinition, node: BlockNode): BlockNode {
  if (node.v >= def.version) return node;
  try {
    const settings = def.migrate(structuredClone(node.settings), node.v) as JsonObject;
    return { ...node, v: def.version, settings };
  } catch {
    return node;
  }
}
