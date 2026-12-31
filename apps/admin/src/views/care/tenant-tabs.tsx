// The tabs that the care track (TUI19) adds to a customer's page, and the address that names the
// open tab: `/tenants/<id>?tab=<key>&days=30|90&run=<id>`. Only this much is in the first load;
// each tab is a chunk of its own that loads when it is opened.
import type { TenantDetail } from '@erp/api-contract-admin';
import { type ComponentType, type LazyExoticComponent, lazy } from 'react';

/** What the address of a customer says; what is left out is the default. */
export type TenantSearch = {
  /** The open tab; a key that the reader may not open shows the overview. */
  tab?: string;
  /** The period of the health tab. */
  days?: 30 | 90;
  /** A restore run of the restore tab. */
  run?: string;
};

export function validateTenantSearch(raw: Record<string, unknown>): TenantSearch {
  const out: TenantSearch = {};
  if (typeof raw.tab === 'string' && raw.tab !== '') out.tab = raw.tab;
  // The router reads `?days=90` as a number, a quoted one stays text.
  const days = Number(raw.days);
  if (days === 30 || days === 90) out.days = days;
  const run = typeof raw.run === 'number' ? String(raw.run) : raw.run;
  if (typeof run === 'string' && run.trim() !== '') out.run = run.trim();
  return out;
}

export interface CareTenantTab {
  key: string;
  /** A key of the catalog's `admin`. */
  labelKey: string;
  permission: string;
  Tab: LazyExoticComponent<ComponentType<{ tenantId: string; tenant: TenantDetail }>>;
}

export const careTenantTabs: readonly CareTenantTab[] = [
  {
    key: 'health',
    labelKey: 'tenant.tabs.health',
    permission: 'fleet.read',
    Tab: lazy(() => import('./health/tab')),
  },
  {
    key: 'restore',
    labelKey: 'tenant.tabs.restore',
    permission: 'tenants.read',
    Tab: lazy(() => import('./restore/tab')),
  },
];
