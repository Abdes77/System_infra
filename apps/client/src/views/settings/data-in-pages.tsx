// The settings pages about the data that comes into a workspace: for each, one object with its
// address, the key of its menu label, the feature and grant that open it, and the options of its
// route (`router.tsx` only takes them). The page and its `loadData` check with `pageAllowed`, so
// the rule stands here once. This file is in the shell's first load: a page is imported lazily
// only (K6).

import { isAppHost } from '../../host';
import type { PageMe } from '../../page-chunk';
import { chunkPending, pageChunk } from '../../page-chunk';
import { NotFound } from '../not-found';

type Access = { feature: string; grant: keyof PageMe['grants'] };

/** Whether `me` may open the page: its workspace has the feature and the user holds the grant. */
export const pageAllowed = (page: Access, me: PageMe): boolean =>
  me.features.includes(page.feature) && me.grants[page.grant] === true;

const EntitiesChunk = pageChunk(
  () => import('./legal-entities'),
  (m) => m.EntitiesPage,
);
const ENTITIES_PATH = '/settings/legal-entities';

export const entitiesPage = {
  path: ENTITIES_PATH,
  labelKey: 'money:entities.menu',
  feature: 'money.entities',
  grant: 'customize',
  route: {
    path: ENTITIES_PATH,
    // The page's chunk, then its fresh data, before the page shows; every visit waits (QNAV2.1).
    gcTime: 0,
    loader: () => EntitiesChunk.load(),
    pendingComponent: chunkPending('money', 'entities.loading'),
    component: () => (isAppHost() ? <NotFound /> : <EntitiesChunk />),
  },
} as const;

const CurrenciesChunk = pageChunk(
  () => import('./currencies'),
  (m) => m.CurrenciesPage,
);
const CURRENCIES_PATH = '/settings/currencies';

export const currenciesPage = {
  path: CURRENCIES_PATH,
  labelKey: 'money:currencies.menu',
  feature: 'money.currencies',
  grant: 'customize',
  route: {
    path: CURRENCIES_PATH,
    gcTime: 0,
    loader: () => CurrenciesChunk.load(),
    pendingComponent: chunkPending('money', 'currencies.loading'),
    component: () => (isAppHost() ? <NotFound /> : <CurrenciesChunk />),
  },
} as const;

const ImportsChunk = pageChunk(
  () => import('./imports'),
  (m) => m.ImportsPage,
);
const IMPORTS_PATH = '/settings/imports';

export const importsPage = {
  path: IMPORTS_PATH,
  labelKey: 'imports:menu',
  feature: 'imports.scheduled',
  grant: 'config.edit.workflows',
  route: {
    path: IMPORTS_PATH,
    gcTime: 0,
    loader: () => ImportsChunk.load(),
    pendingComponent: chunkPending('imports', 'loading'),
    component: () => (isAppHost() ? <NotFound /> : <ImportsChunk />),
  },
} as const;
