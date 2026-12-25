// Where a data source is used: the pages of the draft with a table of it, wherever in the page.
import type { BlockNode } from '@erp/config';
import type { PageObject } from '../store.ts';

const TABLE_BLOCK = 'datasource.table';

/** Whether a `datasource.table` in the tree (children, slots and tabs) shows the source. */
function uses(root: BlockNode, sourceId: string): boolean {
  const open: BlockNode[] = [root];
  for (let node = open.pop(); node !== undefined; node = open.pop()) {
    if (node.type === TABLE_BLOCK && node.settings.dataSourceId === sourceId) return true;
    open.push(...(node.children ?? []), ...Object.values(node.slots ?? {}).flat());
  }
  return false;
}

export function pagesUsing(pages: readonly PageObject[], sourceId: string): PageObject[] {
  return pages.filter((p) => uses(p.body.root, sourceId));
}
