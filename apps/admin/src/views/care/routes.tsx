// The routes of the pages that look after customers (track TUI19): one place, so that `router.tsx`
// keeps one line for all of them. Every page is a chunk of its own that loads when it is opened;
// only the reading of its address stands here.
import { type AnyRoute, createRoute, lazyRouteComponent } from '@tanstack/react-router';

/** The search parameters of `/alerts`; what is left out is the default: open alerts, every severity. */
export type AlertsSearch = {
  state?: 'resolved' | 'all';
  severity?: 'critical' | 'warning' | 'info';
  /** The alert that is open; the mail about an alert links to it. */
  id?: string;
};

export function validateAlertsSearch(raw: Record<string, unknown>): AlertsSearch {
  const out: AlertsSearch = {};
  if (raw.state === 'resolved' || raw.state === 'all') out.state = raw.state;
  if (raw.severity === 'critical' || raw.severity === 'warning' || raw.severity === 'info') {
    out.severity = raw.severity;
  }
  // The router reads `?id=2024` of a hand-written address as a number.
  const id = typeof raw.id === 'number' ? String(raw.id) : raw.id;
  if (typeof id === 'string' && id.trim() !== '') out.id = id.trim();
  return out;
}

export const careRoutes = <TParent extends AnyRoute>(authRoute: TParent) =>
  [
    createRoute({
      getParentRoute: () => authRoute,
      path: '/alerts',
      validateSearch: validateAlertsSearch,
      component: lazyRouteComponent(() => import('../../routes/alerts/page'), 'AlertsPage'),
    }),
  ] as const;
