// Which blocks inside a block a print walks. Apart from tree.ts: a page asks it before the print is
// loaded.
import type { BlockNode } from '@erp/blocks';

/**
 * The children and slots of a node, in order, without the tabs a block `tabs` does not offer: those
 * that name a feature the tenant lacks (as `offeredNodes` of `packages/print/src/walk.ts`).
 */
export function childNodes(node: BlockNode, features: readonly string[]): BlockNode[] {
  const tabs = (node.settings as { tabs?: unknown } | undefined)?.tabs;
  const off = (node.type === 'tabs' && Array.isArray(tabs) ? tabs : [])
    .filter((tab) => tab?.feature && !features.includes(tab.feature))
    .map((tab) => tab.id);
  const slots = Object.entries(node.slots ?? {}).filter(([name]) => !off.includes(name));
  return [...(node.children ?? []), ...slots.flatMap(([, nodes]) => nodes)];
}
