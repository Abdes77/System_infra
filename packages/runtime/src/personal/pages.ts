// A user's own pages as entries of the menu (Q47.103, Q47.306). Pure: it takes the menu as it is
// drawn and the pages as `config.resolved` names them (`personal.pages`), and decides no right.
// An own page's address is `/my/<id>`, never `/p/<id>`: its id enters neither `config`,
// `openablePages` nor `pageHref`, which stay the role's app.
import type { NavGroup, NavItem } from '@erp/ui';

/** An own page as `config.resolved` names it (`personal.pages`). */
export interface OwnPageEntry {
  id: string;
  title: string;
  position: number;
}

const OWN_PAGE_PATH = /^\/my\/([^/]+)\/?$/;

/** `/my/<id>` */
export function ownPageHref(id: string): string {
  return `/my/${encodeURIComponent(id)}`;
}

/** The id of an address of an own page (with or without a slash behind it), else null. */
export function ownPageIdOf(pathname: string): string | null {
  const match = OWN_PAGE_PATH.exec(pathname);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

/** Every key of the entries, those inside a branch too. */
function keysOf(items: readonly NavItem[]): string[] {
  return items.flatMap((item) => [item.key, ...keysOf(item.children ?? [])]);
}

/**
 * The entries of the own pages that stand beside `items`, by `position`, then by `id`: each page
 * once, the last one of an id named twice, and none whose id is already the key of an entry.
 */
export function ownPageItems(
  items: readonly NavItem[],
  pages: readonly OwnPageEntry[],
  pathname: string,
): NavItem[] {
  const taken = new Set(keysOf(items));
  const open = ownPageIdOf(pathname);
  return [...new Map(pages.map((page) => [page.id, page])).values()]
    .filter((page) => !taken.has(page.id))
    .sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(({ id, title }) => ({
      key: id,
      label: title,
      href: ownPageHref(id),
      active: id === open,
    }));
}

/**
 * `groups` with the own pages behind everything of the group `main` (`ownPageItems`). Without a page
 * to add, `groups` itself is answered; the input is never changed.
 *
 * This is the fallback for a menu the user's layer does not draw: its code is not there (yet), or
 * the shell was given no layer. Where the layer draws the menu, `menuOf` places the own pages and
 * this is not called: a page the user hid would come back at the end. The fallback cannot know such
 * a page either, so it is given those `ownPagesOf` (usePersonal.ts) leaves.
 */
export function withOwnPages(
  groups: NavGroup[],
  pages: readonly OwnPageEntry[] | undefined,
  pathname: string,
): NavGroup[] {
  if (!pages?.length) return groups;
  const items = groups.flatMap((group) => group.items);
  const added = ownPageItems(items, pages, pathname);
  if (added.length === 0) return groups;
  if (!groups.some((group) => group.key === 'main')) {
    return [{ key: 'main', items: added }, ...groups];
  }
  return groups.map((group) =>
    group.key === 'main' ? { ...group, items: [...group.items, ...added] } : group,
  );
}
