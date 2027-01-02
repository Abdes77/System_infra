// Whether a website takes bookings now (track TWS2, autobuild/SPEC.md Q45.201, Q45.207): one rule for the
// page, which shows how else to reach the company, and for the address the page sends to.
import { BOOKING_OPEN, type BookingOpen } from '@erp/site';
import type { SiteLoader } from '../loaders.ts';
import { type OpenSite, siteMode } from '../serve.ts';

/** The schedule's own feature: without it there are no times. */
const SCHEDULE_FEATURE = 'schedule.core';

export const takesBookings = (site: OpenSite): boolean =>
  siteMode(site) === 'open' && site.features.has(SCHEDULE_FEATURE);

/** The key of the loader the part names. */
export const BOOKING_LOADER = BOOKING_OPEN;

/** A page with it is kept for a minute, under a key with the mode and every feature of the site. */
export const bookingOpenLoader: SiteLoader = {
  live: false,
  load: async (site): Promise<BookingOpen> => ({ open: takesBookings(site) }),
};
