// Ported from https://github.com/Abdes77/customer-support, branch claude/autobuild,
// commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/scheduling/src/calendars/microsoft.ts
// (`createMicrosoftCalendarClient`: the repeat-safe create and the delete). Changes: the requests
// are the operations of the `microsoft_calendar` connector; a repeated create answered with a
// cancelled event is an error; no account read, no move, no attendees and no event link.
import {
  CalendarCallError,
  type CalendarInfo,
  type CalendarProvider,
  createEventInput,
  readBusyEvents,
  unlessGone,
} from './provider.ts';

/** Outlook calendars (Microsoft Graph) behind the provider interface. */
export const microsoftCalendarProvider: CalendarProvider = {
  key: 'microsoft_calendar',

  async listCalendars(call) {
    const { calendars } = await call('list_calendars', {});
    return calendars as unknown as CalendarInfo[];
  },

  // Not `busyEvents: readBusyEvents`: provider.ts and this module import each other.
  busyEvents: (call, input) => readBusyEvents(call, input),

  async createEvent(call, { calendarId, bookingId, event }) {
    // The booking id is the `transactionId`: a repeat is answered with the event made first. Once
    // that event is deleted Graph makes a new one, which is then the booking's only event.
    const made = await call('create_event', createEventInput(calendarId, bookingId, event));
    if (made.cancelled === true) {
      throw new CalendarCallError('schedule_calendar_event_deleted', false);
    }
    // Graph chooses the id. Without one the event cannot be named; the same create asks again.
    if (typeof made.id !== 'string') throw new CalendarCallError('invalid_answer', true);
    return { id: made.id };
  },

  // 404: never made or deleted; 410: gone.
  deleteEvent: (call, { calendarId, eventId }) =>
    unlessGone(call('delete_event', { calendarId, eventId }), ['http_404', 'http_410']),
};
