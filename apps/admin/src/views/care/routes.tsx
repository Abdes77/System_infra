// The routes of the pages that look after customers (track TUI19): one place, so that `router.tsx`
// keeps one line for all of them. Every page is a chunk of its own that loads when it is opened;
// only the reading of its address stands here.
import { type AnyRoute, createRoute, lazyRouteComponent } from '@tanstack/react-router';
import { SITE_STATES } from './site-states';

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

/** The search parameters of `/upgrades/change-sets`; `new` opens the form. */
export type ChangeSetsSearch = { new?: 1 };

export function validateChangeSetsSearch(raw: Record<string, unknown>): ChangeSetsSearch {
  return Number(raw.new) === 1 ? { new: 1 } : {};
}

/** The states of one customer in an upgrade in waves, as the server names them. */
export const TARGET_STATES = [
  'pending',
  'planned',
  'blocked',
  'skipped',
  'applying',
  'applied',
  'failed',
  'rolled_back',
] as const;

/** The largest wave the server's column holds. */
const MAX_WAVE = 2_147_483_647;

/** The filters of `/upgrades/waves/$rolloutId`; wave 0 is the staff's own workspace. */
export type WaveSearch = {
  state?: (typeof TARGET_STATES)[number];
  wave?: number;
};

export function validateWaveSearch(raw: Record<string, unknown>): WaveSearch {
  const out: WaveSearch = {};
  const state = TARGET_STATES.find((known) => known === raw.state);
  if (state) out.state = state;
  // `Number('')` and `Number(null)` are 0, the staff's own workspace: only digits count.
  const wave = typeof raw.wave === 'string' && /^\d+$/.test(raw.wave) ? Number(raw.wave) : raw.wave;
  if (typeof wave === 'number' && Number.isInteger(wave) && wave >= 0 && wave <= MAX_WAVE) {
    out.wave = wave;
  }
  return out;
}

/** The kinds of change that hold for every customer, as `finder.changes.list` names them today. */
export const CATALOGUE_KINDS = ['catalogue', 'removal'] as const;

/** What `/catalogue` shows; without `part` it is the releases. `kind` filters the changes. */
export type CatalogueSearch = {
  part?: 'changes' | 'removals';
  kind?: (typeof CATALOGUE_KINDS)[number];
};

export function validateCatalogueSearch(raw: Record<string, unknown>): CatalogueSearch {
  if (raw.part === 'removals') return { part: 'removals' };
  if (raw.part !== 'changes') return {};
  const kind = CATALOGUE_KINDS.find((known) => known === raw.kind);
  return kind ? { part: 'changes', kind } : { part: 'changes' };
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The filters of `/sites`; what is left out is not filtered by. */
export type SitesSearch = {
  status?: (typeof SITE_STATES)[number] | undefined;
  /** Only those that wait for staff. */
  flagged?: 1 | undefined;
  /** One whole hostname. */
  address?: string | undefined;
  /** The id of one company. */
  tenant?: string | undefined;
  /** The part beside the list of websites. */
  part?: 'reports' | undefined;
  /** Of the reports: those worked off, or all; without it the open ones. */
  show?: 'done' | 'all' | undefined;
};

export function validateSitesSearch(raw: Record<string, unknown>): SitesSearch {
  // The part "Reports" has none of the filters of the list.
  if (raw.part === 'reports') {
    const show = raw.show === 'done' || raw.show === 'all' ? raw.show : undefined;
    return show ? { part: 'reports', show } : { part: 'reports' };
  }
  const out: SitesSearch = {};
  const status = SITE_STATES.find((known) => known === raw.status);
  if (status) out.status = status;
  // The router reads `?flagged=1` as a number, a quoted one stays text.
  if (Number(raw.flagged) === 1) out.flagged = 1;
  const address = typeof raw.address === 'number' ? String(raw.address) : raw.address;
  if (typeof address === 'string' && address.trim() !== '') out.address = address.trim();
  if (typeof raw.tenant === 'string' && UUID.test(raw.tenant)) {
    out.tenant = raw.tenant;
  }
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
    createRoute({
      getParentRoute: () => authRoute,
      path: '/upgrades/waves/$rolloutId',
      validateSearch: validateWaveSearch,
      component: lazyRouteComponent(() => import('../../routes/waves/wave/page'), 'WavePage'),
    }),
    createRoute({
      getParentRoute: () => authRoute,
      path: '/upgrades/change-sets',
      validateSearch: validateChangeSetsSearch,
      component: lazyRouteComponent(
        () => import('../../routes/change-sets/page'),
        'ChangeSetsPage',
      ),
    }),
    createRoute({
      getParentRoute: () => authRoute,
      path: '/upgrades/change-sets/$changeSetId',
      component: lazyRouteComponent(
        () => import('../../routes/change-sets/set/page'),
        'ChangeSetPage',
      ),
    }),
    createRoute({
      getParentRoute: () => authRoute,
      path: '/catalogue',
      validateSearch: validateCatalogueSearch,
      component: lazyRouteComponent(() => import('../../routes/catalogue/page'), 'CataloguePage'),
    }),
    createRoute({
      getParentRoute: () => authRoute,
      path: '/sites',
      // Without `status` in its type: the customers' list changes the search of "any page" by the
      // states of a customer, which are others. The page reads it by `validateSitesSearch`.
      validateSearch: (raw: Record<string, unknown>): Omit<SitesSearch, 'status'> =>
        validateSitesSearch(raw),
      component: lazyRouteComponent(() => import('../../routes/sites/page'), 'SitesPage'),
    }),
    createRoute({
      getParentRoute: () => authRoute,
      path: '/sites/$tenantId/$siteId',
      component: lazyRouteComponent(() => import('../../routes/sites/site/page'), 'SitePage'),
    }),
  ] as const;
