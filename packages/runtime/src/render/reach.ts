// Which pages of a resolved configuration open, as a page or in the drawer: those the user's
// navigation links to, the home page of the user's roles, and those that an `openPage`,
// `openDrawer` or `openModal` action of a page that itself opens names, also one that follows an
// operation (`then`). Every other page id is "not found", also when the configuration holds the page.
import type { BlockNode, ResolvedConfig, ResolvedNavItem } from '@erp/config';

/** Adds the pages the navigation links to, in its order, to `into`. */
export function linkedPages(items: readonly ResolvedNavItem[], into: string[]): void {
  for (const item of items) {
    if (item.pageId) into.push(item.pageId);
    linkedPages(item.children, into);
  }
}

/** The page ids the actions of a block tree open. */
export function actionTargets(root: BlockNode): string[] {
  const out: string[] = [];
  const visit = (node: BlockNode) => {
    for (const bound of Object.values(node.on ?? {})) {
      const action = bound.do === 'runOperation' ? bound.then : bound;
      const opens =
        action?.do === 'openPage' || action?.do === 'openDrawer' || action?.do === 'openModal';
      if (opens && action.pageId) {
        out.push(action.pageId);
      }
    }
    for (const child of node.children ?? []) visit(child);
    for (const nodes of Object.values(node.slots ?? {})) for (const child of nodes) visit(child);
  };
  visit(root);
  return out;
}

/** Every page id that opens for this configuration. */
export function openablePages(config: ResolvedConfig): ReadonlySet<string> {
  const pages = new Map(config.pages.map((p) => [p.id, p]));
  const open = new Set<string>();
  const queue: string[] = [];
  const reach = (id: string) => {
    if (!open.has(id) && pages.has(id)) {
      open.add(id);
      queue.push(id);
    }
  };
  const start: string[] = [];
  linkedPages(config.navigation, start);
  // The home page of the user's roles opens although no navigation item links to it.
  if (config.homePageId) start.push(config.homePageId);
  for (const id of start) reach(id);
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const page = pages.get(next);
    if (page) for (const id of actionTargets(page.root)) reach(id);
  }
  return open;
}
