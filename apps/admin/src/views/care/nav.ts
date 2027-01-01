// The menu entries of the pages that look after customers (track TUI19): one place, so that
// `views/shell.tsx` keeps one line for all of them. An entry is offered to a role that holds its
// permission. Upgrades in waves and change sets are tabs of "Upgrades" and have no entry here.
import { queryOptions, useQuery } from '@tanstack/react-query';
import { api } from '../../api';

export interface CareNavEntry {
  to: string;
  /** A key of the catalog's `admin`. No label may hold "Upgrades" or "Operations": browser tests find those two by a part of their name. */
  labelKey: string;
  /** The label with the number of open alerts (`count`), for the entry that shows it. */
  countKey?: string;
  permission: string;
}

export const careNav: readonly CareNavEntry[] = [
  { to: '/alerts', labelKey: 'alerts.nav', countKey: 'alerts.navOpen', permission: 'fleet.read' },
  // The switch of part 47 (track TUP5); its page has a route folder of its own.
  { to: '/personal-switch', labelKey: 'personalSwitch.nav', permission: 'jobs.manage' },
  { to: '/catalogue', labelKey: 'catalogue.nav', permission: 'advertising.read' },
  { to: '/sites', labelKey: 'sites.nav', permission: 'sites.read' },
];

/** The number is read again this often, not while the window is hidden. */
export const OPEN_ALERTS_REFRESH_MS = 60_000;

/** The platform's stored figures: the strip above the customers and the menu share one answer. */
export const overviewQuery = () =>
  queryOptions({
    queryKey: ['fleet', 'overview'],
    queryFn: () => api.fleet.overview(),
    staleTime: OPEN_ALERTS_REFRESH_MS,
  });

/**
 * How many alerts are open, for a reader with `fleet.read`; 0 for everybody else, until the first
 * answer and after a failed one. The menu is drawn without it, so nothing waits for the reading.
 */
export function useOpenAlerts(permissions: readonly string[]): number {
  const overview = useQuery({
    ...overviewQuery(),
    enabled: permissions.includes('fleet.read'),
    refetchInterval: OPEN_ALERTS_REFRESH_MS,
  });
  if (!overview.isSuccess) return 0;
  const { critical, warning, info } = overview.data.openAlerts;
  return critical + warning + info;
}
