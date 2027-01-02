import { type SiteRoute, visitRoutes } from '@erp/server/sites';

/** What the page's script tells of a visit. */
export const visit: readonly SiteRoute[] = visitRoutes();
