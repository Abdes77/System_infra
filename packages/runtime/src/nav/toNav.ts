// The sidebar tree from the resolved navigation (configuration.md §2.4, §5.7). The server sends
// the items already filtered by role and nested (`children` from `parentId`, ordered by `order`);
// a group is an item without a page, a subpage is an item with a page under an item with a page.
import type { ResolvedNavItem } from '@erp/config';
import { text } from '@erp/i18n';
import type { NavItem } from '@erp/ui';
import { pageHref } from '../render/location.ts';

/** The key of the entry by which an item that has a page and subpages opens its own page. */
export const OWN_PAGE_SUFFIX = ':page';

/**
 * Sidebar entries linking to `/p/<pageId>`. A group without entries is left out. An item with a
 * page and subpages becomes a branch whose first entry opens the item's own page, followed by
 * its subpages (a branch of the shell opens and closes; it is not itself a link).
 */
export function toNavItems(
  items: readonly ResolvedNavItem[],
  lang: string,
  activePageId?: string | null,
): NavItem[] {
  const out: NavItem[] = [];
  for (const item of items) {
    const label = text(item.label, lang);
    const children = toNavItems(item.children, lang, activePageId);
    const own: NavItem | undefined = item.pageId
      ? {
          key: item.id,
          label,
          href: pageHref(item.pageId),
          active: item.pageId === activePageId,
        }
      : undefined;
    if (children.length === 0) {
      if (own) out.push(own);
      continue;
    }
    out.push({
      key: item.id,
      label,
      // A branch on the way to the open page is open.
      active: (own?.active ?? false) || children.some((c) => c.active),
      children: own ? [{ ...own, key: item.id + OWN_PAGE_SUFFIX }, ...children] : children,
    });
  }
  return out;
}
