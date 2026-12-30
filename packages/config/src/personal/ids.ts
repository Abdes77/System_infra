// The ids of an app a layout may name (docs/design/part-47.md, section 6). Pure.
import type { ResolvedConfig } from '../contract.ts';
import { nodesOf } from '../format/refs.ts';

/**
 * The ids of the navigation items and of the blocks of `config`, nested ones too: what a person can
 * order or hide. `config` is what the server resolved for one user, so an id that is not in the
 * answer is not in that user's app. Ids of pages, record types, fields and roles are not among them.
 */
export function appIds(config: Pick<ResolvedConfig, 'navigation' | 'pages'>): Set<string> {
  const ids = new Set<string>();
  const items = [...config.navigation];
  // The list grows while it is walked, so the depth is of no concern.
  for (const item of items) {
    ids.add(item.id);
    items.push(...item.children);
  }
  for (const page of config.pages) {
    for (const node of nodesOf(page.root)) ids.add(node.id);
  }
  return ids;
}
