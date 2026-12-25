// The menu entries of the pages that look after customers (track TUI19): one place, so that
// `views/shell.tsx` keeps one line for all of them. An entry is offered to a role that holds its
// permission. Upgrades in waves and change sets are tabs of "Upgrades" and have no entry here.
export interface CareNavEntry {
  to: string;
  /** A key of the catalog's `admin`. No label may hold "Upgrades" or "Operations": browser tests find those two by a part of their name. */
  labelKey: string;
  permission: string;
}

export const careNav: readonly CareNavEntry[] = [
  { to: '/alerts', labelKey: 'alerts.nav', permission: 'fleet.read' },
  { to: '/catalogue', labelKey: 'catalogue.nav', permission: 'advertising.read' },
];
