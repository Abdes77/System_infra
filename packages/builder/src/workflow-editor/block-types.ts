// What a block's event can hand on to "Run a workflow": the record types of the block, or, for a
// block that names none (a button), of the blocks of its page; and the page parameter that holds
// a record id. Only the configuration is read; the server checks the record again at run time.
import type { BlockNode, PageBody } from '@erp/config';
import type { EventScope } from '../forms/context.tsx';

/** The block as both editors have it: the tree's node, or the selected item of Puck. */
type Block = { id?: unknown; settings?: unknown };

function typeIdOf(block: Block): string | undefined {
  const id = (block.settings as { typeId?: unknown } | undefined)?.typeId;
  return typeof id === 'string' && id !== '' ? id : undefined;
}

export function blockTypesOf(page: PageBody | undefined, node: Block): string[] {
  const own = typeIdOf(node);
  if (own !== undefined) return [own];
  const found = new Set<string>();
  const visit = (n: BlockNode) => {
    const id = typeIdOf(n);
    if (id !== undefined) found.add(id);
    for (const child of n.children ?? []) visit(child);
    for (const list of Object.values(n.slots ?? {})) for (const child of list) visit(child);
  };
  if (page) visit(page.root);
  return [...found];
}

export function eventScopeOf(
  page: PageBody | undefined,
  node: Block,
  event: string,
  features: readonly string[],
): EventScope {
  return {
    event,
    recordTypeIds: blockTypesOf(page, node),
    workflowsOn: features.includes('workflows.core'),
    pageParam: page?.params.find((p) => p.type === 'id')?.name,
  };
}
