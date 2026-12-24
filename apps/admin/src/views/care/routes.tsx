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

/** The states of an upgrade in waves, as the server names them. */
export const WAVE_STATES = [
  'planning',
  'ready',
  'empty',
  'running',
  'paused',
  'done',
  'cancelled',
] as const;

/** The search parameters of `/upgrades/waves`; `new` opens the form, filled in with the others. */
export type WavesSearch = {
  state?: (typeof WAVE_STATES)[number];
  new?: 1;
  template?: string;
  version?: number;
};

export function validateWavesSearch(raw: Record<string, unknown>): WavesSearch {
  const out: WavesSearch = {};
  const state = WAVE_STATES.find((known) => known === raw.state);
  if (state) out.state = state;
  // The router reads `?new=1` as a number, a quoted one stays text.
  if (Number(raw.new) !== 1) return out;
  out.new = 1;
  if (typeof raw.template === 'string' && raw.template !== '') out.template = raw.template;
  const version = Number(raw.version);
  if (Number.isInteger(version) && version > 0) out.version = version;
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
    createRoute({
      getParentRoute: () => authRoute,
      path: '/upgrades/waves',
      validateSearch: validateWavesSearch,
      component: lazyRouteComponent(() => import('../../routes/waves/page'), 'WavesPage'),
    }),
  ] as const;
