// The one step through a block tree that needs no definition. It stands apart from `walk.ts` so
// that code loaded with every page (`report/periods.ts`) does not bring zod or the parser.
import type { BlockNode } from '@erp/config';

/** Children and slots of a node whose type has no definition, in order. */
export function throughNodes(node: BlockNode): BlockNode[] {
  return [...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()];
}
