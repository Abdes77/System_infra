// The picture of an icon name: what `nav_item.icon` stores and the server answers with an entry.
import type { NavIconName } from '@erp/config';
import { NAV_ICONS, type NavIcon } from '@erp/ui';

/** This assignment does not compile while a name of `NAV_ICON_NAMES` has no picture. */
const PICTURES: Readonly<Record<NavIconName, NavIcon>> = NAV_ICONS;

/** The picture of a name; undefined for none and for a name that is not in the list. */
export function navIcon(name: string | undefined): NavIcon | undefined {
  return name !== undefined && Object.hasOwn(PICTURES, name)
    ? PICTURES[name as NavIconName]
    : undefined;
}
