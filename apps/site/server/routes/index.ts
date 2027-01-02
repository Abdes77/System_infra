import { BASE_SITE_ROUTES, REPORT_ROUTES, type SiteRoute } from '@erp/server/sites';
import { routes as book } from './book.ts';
import { routes as form } from './form.ts';

/**
 * Every address under `/_s/` of the websites. A track adds its routes here, one line for each, in
 * the order of the path.
 */
export const routes: readonly SiteRoute[] = [
  ...BASE_SITE_ROUTES,
  ...REPORT_ROUTES,
  ...book,
  ...form,
];
