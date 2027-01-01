import { formRoutes, type SiteRoute } from '@erp/server/sites';

/** The form of a website (track TWS8): where it sends to, and the page that thanks. */
export const routes: readonly SiteRoute[] = formRoutes();
