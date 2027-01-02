import { bookingRoutes, type SiteRoute } from '@erp/server/sites';

/** A booking on a website (track TWS2): free times, and the end of a booking. */
export const routes: readonly SiteRoute[] = bookingRoutes();
