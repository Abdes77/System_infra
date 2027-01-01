import { BASE_SITE_ROUTES, type SiteRoute } from '@erp/server/sites';
import { consent } from './consent.ts';
import { visit } from './visit.ts';

/**
 * Every address under `/_s/` of the websites. A track adds its routes here, one line for each, in
 * the order of the path.
 */
export const routes: readonly SiteRoute[] = [...BASE_SITE_ROUTES, ...consent, ...visit];
