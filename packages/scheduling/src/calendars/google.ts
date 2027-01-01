// Ported from https://github.com/Abdes77/customer-support, branch claude/autobuild,
// commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/scheduling/src/calendars/google.ts.
// Changes: only the pure part (`googleEventId`, `statusOf`, `normalizeGoogleEvent`); the event's
// shape is a plain interface instead of a zod schema (the connector checks the answer);
// `isGoogleBookingEvent` is new. The client's calls are the operations of the `google_calendar`
// connector (packages/server/src/connectors/types/google-calendar.ts).
import type { CalendarEvent, CalendarEventStatus } from '../busy.ts';

/** A date (all-day event) or an instant of a Google event. */
export interface GoogleDateOrTime {
  readonly date?: string | undefined;
  readonly dateTime?: string | undefined;
}

/** The fields of a Google Calendar event that say when it is and whether it blocks time. */
export interface GoogleEvent {
  readonly status?: string | undefined;
  readonly transparency?: string | undefined;
  readonly eventType?: string | undefined;
  readonly start?: GoogleDateOrTime | undefined;
  readonly end?: GoogleDateOrTime | undefined;
  readonly attendees?:
    | readonly {
        readonly self?: boolean | undefined;
        readonly responseStatus?: string | undefined;
      }[]
    | undefined;
}

/** What every event id of a booking starts with. */
const ID_PREFIX = 'hsrb';
const BOOKING_EVENT_ID = new RegExp(`^${ID_PREFIX}[0-9a-f]{32}$`);

/**
 * The event id of a booking: client-chosen ids may use base32hex (0-9, a-v), 5 to 1024
 * characters; a UUID's hex digits qualify. A repeated insert of the same booking gets 409.
 */
export function googleEventId(bookingId: string): string {
  return `${ID_PREFIX}${bookingId.replaceAll('-', '').toLowerCase()}`;
}

/**
 * Whether an event id is one `googleEventId` makes: the prefix and a UUID's 32 hex digits. The
 * whole form is compared, because Google's own ids are random base32hex text that can start with
 * the prefix by chance, and an event taken for the platform's own blocks no time.
 */
export function isGoogleBookingEvent(eventId: string): boolean {
  return BOOKING_EVENT_ID.test(eventId);
}

function statusOf(event: GoogleEvent): CalendarEventStatus {
  if (event.transparency === 'transparent') return 'free';
  if (event.eventType === 'workingLocation') return 'free';
  const self = event.attendees?.find((attendee) => attendee.self === true);
  if (self?.responseStatus === 'declined') return 'free';
  if (event.status === 'tentative') return 'tentative';
  if (self?.responseStatus === 'tentative' || self?.responseStatus === 'needsAction') {
    return 'tentative';
  }
  return 'busy';
}

/** Google's event as the availability code reads it; null for one it cannot place. */
export function normalizeGoogleEvent(event: GoogleEvent): CalendarEvent | null {
  if (event.status === 'cancelled') return null;
  const status = statusOf(event);
  if (event.start?.date !== undefined && event.end?.date !== undefined) {
    return { allDay: true, startDate: event.start.date, endDate: event.end.date, status };
  }
  if (event.start?.dateTime === undefined || event.end?.dateTime === undefined) return null;
  return { allDay: false, start: event.start.dateTime, end: event.end.dateTime, status };
}
