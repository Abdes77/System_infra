// Where on a website a booking is asked for (track TWS2), by the rule of every place (../entries/place.ts).
import type { BookingContent, SitePage, SiteSection } from '@erp/site';
import type { TicketPlace } from '../door/index.ts';
import { type ReadSection, sectionOf } from '../entries/answer-page.ts';
import { type SectionPlace, sectionPlace } from '../entries/place.ts';
import type { LiveSite } from '../serve.ts';

export type BookingPlace = SectionPlace & ReadSection<BookingContent>;

const bookingOf = (section: SiteSection | undefined): ReadSection<BookingContent> | null =>
  sectionOf<BookingContent>(section, 'booking');

/** The part `booking` at this place; null for everything else, without saying what. */
export async function bookingPlace(
  site: LiveSite,
  place: TicketPlace,
): Promise<BookingPlace | null> {
  const found = await sectionPlace(site, place);
  const booking = bookingOf(found?.section);
  return found && booking && { ...found, ...booking };
}

/** The first booking of a page, else one without a word of its own, which speaks with our catalog. */
export function anyBooking(page: SitePage): SiteSection {
  for (const section of page.sections) {
    const booking = bookingOf(section);
    if (booking) return booking.section;
  }
  const content: BookingContent = { title: {}, intro: null, meeting: {}, button: {} };
  return { id: 'booking', part: 'booking', variant: 'simple', facts: [], content };
}
