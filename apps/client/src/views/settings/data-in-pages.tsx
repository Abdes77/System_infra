// The routes of the settings pages about the data that comes into a workspace: address, chunk and
// loading text of each (`router.tsx` only takes them). Who may open a page stands in
// `data-in-access.ts`, which the page and its `loadData` ask. This file is in the shell's first
// load, so it imports a page lazily only, and no page imports it: then it stays in the main chunk
// instead of one of its own (K6).
import type { ReactNode } from 'react';
import { isAppHost } from '../../host';
import { chunkPending, type PageChunk, pageChunk } from '../../page-chunk';
import { NotFound } from '../not-found';

/** The options of a page's route: its chunk, then its fresh data, before the page shows. */
const routeOf = <const P extends string>(
  path: P,
  Page: PageChunk<object>,
  pendingComponent: () => ReactNode,
) => ({
  path,
  // Every visit waits (QNAV2.1).
  gcTime: 0,
  loader: () => Page.load(),
  pendingComponent,
  component: () => (isAppHost() ? <NotFound /> : <Page />),
});

export const entitiesRouteOptions = routeOf(
  '/settings/legal-entities',
  pageChunk(
    () => import('./legal-entities'),
    (m) => m.EntitiesPage,
  ),
  chunkPending('money', 'entities.loading'),
);

export const currenciesRouteOptions = routeOf(
  '/settings/currencies',
  pageChunk(
    () => import('./currencies'),
    (m) => m.CurrenciesPage,
  ),
  chunkPending('money', 'currencies.loading'),
);

export const importsRouteOptions = routeOf(
  '/settings/imports',
  pageChunk(
    () => import('./imports'),
    (m) => m.ImportsPage,
  ),
  chunkPending('imports', 'loading'),
);
