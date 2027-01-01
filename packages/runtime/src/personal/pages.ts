// A user's own pages in the menu their role gives them (Q47.306). Pure: it takes the menu as it
// is drawn and the pages as `config.resolved` names them (`personal.pages`), and decides no right.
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
 * `groups` with the own pages behind everything of the group `main`, by `position`, then by `id`.
 * A page whose id is already the key of an entry is left out. Without a page to add, `groups`
 * itself is answered; the input is never changed.
 *
 * This is the fallback for an app whose user cannot arrange the menu. Once `applyPersonalNav`
 * (`packages/config/src/personal/`) draws the menu it is not called for it: own entries then take
 * `ownPageHref` (`/my/<id>`, never `/p/<id>`), and a page the user hid stays hidden, which this
 * function could not know.
 */
export function withOwnPages(
  groups: NavGroup[],
  pages: readonly OwnPageEntry[] | undefined,
  pathname: string,
): NavGroup[] {
  if (!pages?.length) return groups;
  const taken = new Set(groups.flatMap((group) => keysOf(group.items)));
  const open = ownPageIdOf(pathname);
  const added: NavItem[] = pages
    .filter((page) => !taken.has(page.id))
    .sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(({ id, title }) => ({
      key: id,
      label: title,
      href: ownPageHref(id),
      active: id === open,
    }));
  if (added.length === 0) return groups;
  if (!groups.some((group) => group.key === 'main')) {
    return [{ key: 'main', items: added }, ...groups];
  }
  return groups.map((group) =>
    group.key === 'main' ? { ...group, items: [...group.items, ...added] } : group,
  );
}
