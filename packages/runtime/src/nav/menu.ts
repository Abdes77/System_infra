// The menu (autobuild/steps/TUI01A-DESIGN.md section 4): the company's own items (`config.navigation`),
// the entries of the modules (`me.shell`) and the user's own pages put together. This is the only
// place where that is done; it decides no right, it arranges what the server answered.
import type { MeShell } from '@erp/api-contract';
import type { ResolvedNavItem } from '@erp/config';
import type { NavGroup, NavItem } from '@erp/ui';
import { type OwnPageEntry, ownPageItems } from '../personal/pages.ts';
import { navIcon } from './icons.ts';
import { OWN_PAGE_SUFFIX, type PageMark, toNavItems } from './toNav.ts';

export type ShellEntry = MeShell['menu'][number];
export type ShellNumber = MeShell['numbers'][number];

/** The route of the page that lists the settings: inside a branch it is "All settings". */
const SETTINGS_ROUTE = '/settings';

/** What a screen reader says of a locked entry. */
const LOCK_TEXT = { plan: 'shell:modules.notInPlan', trial: 'shell:modules.notInTrial' } as const;

/** How a member arranged the top level: ids of company items and of own pages, keys of entries. */
export interface OwnOrder {
  order: string[];
  hidden: string[];
}

export interface MenuOptions {
  lang: string;
  t: (key: string, options?: { count?: number; lng?: string }) => string;
  activePageId?: string | null;
  /** The path of the address, which marks the open module. */
  pathname: string;
  /** Absent: the company's order. */
  own?: OwnOrder;
  /**
   * The user's own pages: each once, where `own` puts it, not at all when `own` hides it, and without
   * a place there behind everything else of the group `main`.
   */
  pages?: readonly OwnPageEntry[];
  /**
   * The company's items with the deeper containers as the member arranged them; the top level is the
   * work of `own`. Asked after the locked modules have marked the items of the full navigation, so
   * that an item left out here does not bring the module's own entry back. Absent: the items as given.
   */
  laid?: (items: readonly ResolvedNavItem[]) => readonly ResolvedNavItem[];
  /** Whether the text of an entry or number is loaded (`useShellTexts`); absent: all are. */
  ready?: (text: { labelKey: string } | { textKey: string }) => boolean;
}

/** A place of the top level: a company item as it is stored, an entry of a module, or an own page. */
type Place = { item: NavItem } & (
  | { stored: ResolvedNavItem }
  | { entry: ShellEntry }
  | { isOwnPage: true }
);

/** The address of the entry that holds `pathname`; the longest when one lies under another. */
function openAddress(entries: readonly ShellEntry[], pathname: string): string | undefined {
  return entries
    .map(({ to }) => to)
    .filter((to) => pathname === to || pathname.startsWith(`${to}/`))
    .sort((a, b) => b.length - a.length)[0];
}

/**
 * The places as the member arranged them. A place the order does not name (the admin added it
 * later) goes behind its nearest predecessor of the company's order, or first; an own page it does
 * not name goes to the end, as in `applyPersonalNav`. Nothing is added.
 */
function arrange(places: readonly Place[], { order, hidden }: OwnOrder): Place[] {
  const byKey = new Map(places.map((place) => [place.item.key, place]));
  const keys = [...new Set(order)].filter((key) => byKey.has(key));
  const named = new Set(keys);
  let before: string | undefined;
  for (const [key, place] of byKey) {
    if ('isOwnPage' in place) continue;
    // Every predecessor is placed by now, so the nearest one is the one just before.
    if (!named.has(key)) keys.splice(before === undefined ? 0 : keys.indexOf(before) + 1, 0, key);
    before = key;
  }
  for (const [key, place] of byKey) if ('isOwnPage' in place && !named.has(key)) keys.push(key);
  return keys.flatMap((key) => (hidden.includes(key) ? [] : (byKey.get(key) ?? [])));
}

/**
 * The side menu, top bar and bottom bar: the group `main` with the company's items, the modules
 * (open ones before locked ones) and the user's own pages, and the group `admin` when it has an
 * entry. Without `shell` (an older answer kept on the device) the modules are not in it.
 */
export function menuOf(
  navigation: readonly ResolvedNavItem[],
  shell: MeShell | undefined,
  { lang, t, activePageId, pathname, own, pages = [], laid, ready = () => true }: MenuOptions,
): NavGroup[] {
  const entries = shell?.menu ?? [];
  const open = openAddress(entries, pathname);
  const badgeOf = (match: (number: ShellNumber) => boolean): Pick<NavItem, 'badge'> => {
    const number = shell?.numbers.find((n) => match(n) && ready(n));
    if (!number) return {};
    const { count, textKey } = number;
    return { badge: { count, text: t(textKey, { count }) } };
  };
  const lookOf = ({ icon: name, locked }: ShellEntry): Pick<NavItem, 'icon' | 'locked'> => {
    const icon = navIcon(name);
    return { ...(icon && { icon }), ...(locked && { locked: { text: t(LOCK_TEXT[locked]) } }) };
  };

  // A locked module takes the place of the company's items that open its page, at every level.
  const standsIn = new Set<string>();
  const mark: PageMark = (pageId) => {
    const entry = entries.find((e) => e.locked && e.pageId === pageId);
    if (!entry) return badgeOf((n) => n.pageId === pageId);
    standsIn.add(entry.key);
    return { ...lookOf(entry), href: entry.to, ...(entry.to === open && { active: true }) };
  };
  const full = toNavItems(navigation, lang, activePageId, mark);
  const items = laid?.(navigation) ?? navigation;
  const stored = new Map(items.map((item) => [item.id, item]));
  const drawn = items === navigation ? full : toNavItems(items, lang, activePageId, mark);
  const appItems = drawn.flatMap((item): Place[] => {
    const from = stored.get(item.key);
    return from ? [{ item, stored: from }] : [];
  });

  const modules = entries
    .filter((entry) => !standsIn.has(entry.key) && ready(entry))
    .map((entry) => ({
      entry,
      item: {
        key: entry.key,
        label: t(entry.labelKey),
        href: entry.to,
        active: entry.to === open,
        ...lookOf(entry),
        ...badgeOf((n) => n.pageId === undefined && n.key === entry.key),
      },
    }));
  const inMain = modules.filter(({ entry }) => entry.group !== 'admin');
  const given: Place[] = [
    ...appItems,
    ...inMain.filter(({ entry }) => !entry.locked),
    ...inMain.filter(({ entry }) => entry.locked),
    ...modules.filter(({ entry }) => entry.group === 'admin'),
  ];
  const taken = given.map(({ item }) => item);
  const all: Place[] = [
    ...given,
    ...ownPageItems(taken, pages, pathname).map((item) => ({ item, isOwnPage: true as const })),
  ];
  const places = own ? arrange(all, own) : all;

  // One "Settings", not two: a company item with the label of an admin entry moves into it.
  const main = places.filter((place) => !('entry' in place && place.entry.group === 'admin'));
  const admin = places.flatMap((place) => {
    if (!('entry' in place) || place.entry.group !== 'admin') return [];
    const { item, entry } = place;
    const english = t(entry.labelKey, { lng: 'en' });
    const same = main.filter(
      (other) =>
        'stored' in other &&
        (other.item.label.trim() === item.label || other.stored.label.en?.trim() === english),
    );
    for (const other of same) main.splice(main.indexOf(other), 1);
    return [same.length > 0 ? joined(item, same, entry.to === SETTINGS_ROUTE, t) : item];
  });
  return [
    { key: 'main', items: main.map(({ item }) => item) },
    ...(admin.length > 0
      ? [{ key: 'admin', label: t('shell:settings.administration'), items: admin }]
      : []),
  ];
}

/** An admin entry and the company's items of the same name as one branch, the entry first. */
function joined(
  { icon, ...entry }: NavItem,
  same: readonly Place[],
  isSettings: boolean,
  t: MenuOptions['t'],
): NavItem {
  const children = [
    {
      ...entry,
      key: entry.key + OWN_PAGE_SUFFIX,
      ...(isSettings && { label: t('shell:settings.all') }),
    },
    // A company item with a page and subpages has its own page as its first child already.
    ...same.flatMap(({ item }) => item.children ?? [item]),
  ];
  return {
    key: entry.key,
    label: entry.label,
    ...(icon && { icon }),
    active: children.some((child) => child.active),
    children,
  };
}
