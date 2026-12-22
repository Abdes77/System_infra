// Ported from https://github.com/Abdes77/customer-support, branch claude/autobuild,
// commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/scheduling/src/calendars/google.ts
// (`createGoogleCalendarClient`: the paging, the repeat-safe create and the delete). Changes: the
// requests are the operations of the `google_calendar` connector; no account read, no move, no
// attendees and no event link.
import { googleEventId } from '@erp/scheduling';
import {
  CalendarCallError,
  type CalendarInfo,
  type CalendarProvider,
  readBusyEvents,
  unlessGone,
} from './provider.ts';

/** Google Calendar behind the provider interface. */
export const googleCalendarProvider: CalendarProvider = {
  key: 'google_calendar',

  async listCalendars(call) {
    const { calendars } = await call('list_calendars', {});
    return calendars as unknown as CalendarInfo[];
  },

  // Not `busyEvents: readBusyEvents`: provider.ts and this module import each other.
  busyEvents: (call, input) => readBusyEvents(call, input),

  async createEvent(call, { calendarId, bookingId, event }) {
    // The id is chosen from the booking's, so it is known whatever the answer holds.
    const eventId = googleEventId(bookingId);
    try {
      const made = await call('create_event', {
        calendarId,
        bookingId,
        title: event.title,
        description: event.description,
        location: event.location,
        start: event.start.toISOString(),
        end: event.end.toISOString(),
        timeZone: event.timeZone,
      });
      return { id: typeof made.id === 'string' ? made.id : eventId };
    } catch (error) {
      if (!(error instanceof CalendarCallError) || error.code !== 'http_409') throw error;
    }
    // Made by an earlier attempt that lost its answer: the same booking, the same id.
    const { status } = await call('get_event', { calendarId, eventId });
    if (status === 'cancelled') {
      throw new CalendarCallError('schedule_calendar_event_deleted', false);
    }
    return { id: eventId };
  },

  // 404: never made or long gone; 410: deleted already.
  deleteEvent: (call, { calendarId, eventId }) =>
    unlessGone(call('delete_event', { calendarId, eventId }), ['http_404', 'http_410']),
};
