import { consentRoutes, type SiteRoute } from '@erp/server/sites';

/** Whether a visitor is asked here, the page with the present answer, and the answer itself. */
export const consent: readonly SiteRoute[] = consentRoutes();
