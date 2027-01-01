// The steps through a block tree that need no definition. They stand apart from `walk.ts` so
// that code a page starts with (`report/periods.ts`) does not bring zod or the parser.
import type { BlockNode } from '@erp/config';

/** Children and slots of a node whose type has no definition, in order. */
export function throughNodes(node: BlockNode): BlockNode[] {
  return [...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()];
}

/**
 * `throughNodes` without the tabs a block `tabs` does not offer: a tab may name a feature
 * (`settings.tabs[].feature`), and the screen leaves it out where the tenant lacks that key.
 */
export function offeredNodes(node: BlockNode, features: readonly string[]): BlockNode[] {
  const tabs = (node.settings as { tabs?: unknown } | undefined)?.tabs;
  if (node.type !== 'tabs' || !node.slots || !Array.isArray(tabs)) return throughNodes(node);
  const off = (tabs as ({ id?: unknown; feature?: string } | null)[])
    .filter((tab) => tab?.feature && !features.includes(tab.feature))
    .map((tab) => tab?.id);
  const slots = Object.entries(node.slots).filter(([name]) => !off.includes(name));
  return throughNodes({ ...node, slots: Object.fromEntries(slots) });
}
