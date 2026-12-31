// Ported from https://github.com/Abdes77/customer-support, branch claude/autobuild,
// commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/scheduling/src/calendars/microsoft.ts.
// Changes: only the pure part (`statusOf`, `utcInstant`, `allDayDate`, `normalizeGraphEvent`), the
// helpers exported; the event's shape is a plain interface instead of a zod schema (the connector
// checks the answer); `localMoment` is that of this package. The client's calls are the operations
// of the `microsoft_calendar` connector
// (packages/server/src/connectors/types/microsoft-calendar.ts).
import type { CalendarEvent, CalendarEventStatus } from '../busy.ts';
import { localMoment } from '../time.ts';

/** A date and time of Microsoft Graph, in the zone `timeZone` names (asked for in UTC). */
export interface GraphDateTime {
  readonly dateTime: string;
  readonly timeZone?: string | undefined;
}

/** The fields of a Graph event that say when it is and whether it blocks time. */
export interface GraphEvent {
  readonly showAs?: string | undefined;
  readonly isAllDay?: boolean | undefined;
  readonly isCancelled?: boolean | undefined;
  readonly start?: GraphDateTime | undefined;
  readonly end?: GraphDateTime | undefined;
  readonly responseStatus?: { readonly response?: string | undefined } | null | undefined;
}

export function statusOf(event: GraphEvent): CalendarEventStatus {
  const showAs = event.showAs ?? 'busy';
  if (showAs === 'free' || showAs === 'workingElsewhere') return 'free';
  const response = event.responseStatus?.response;
  if (response === 'declined') return 'free';
  if (showAs === 'tentative' || response === 'tentativelyAccepted' || response === 'notResponded') {
    return 'tentative';
  }
  return 'busy';
}

/** Graph's "2026-11-12T14:00:00.0000000" in UTC as an ISO instant. */
export function utcInstant(value: string): string {
  const trimmed = value.replace(/(\.\d{3})\d*$/, '$1');
  return /[zZ]|[+-]\d{2}:\d{2}$/.test(trimmed) ? trimmed : `${trimmed}Z`;
}

/**
 * The local date an all-day event starts or ends on. Graph keeps all-day events at midnight
 * of their own zone; asked for in UTC, a midnight comes back as is or shifted by the zone's
 * offset, so a midnight is read as the date it names and any other time as the local date of
 * that instant in `timeZone`.
 */
export function allDayDate(value: string, timeZone: string): string {
  if (value.includes('T00:00:00')) return value.slice(0, 10);
  return localMoment(new Date(utcInstant(value)), timeZone).date;
}

/** Graph's event as the availability code reads it; null for one it cannot place. */
export function normalizeGraphEvent(event: GraphEvent, timeZone: string): CalendarEvent | null {
  if (event.isCancelled === true || event.start === undefined || event.end === undefined) {
    return null;
  }
  const status = statusOf(event);
  if (event.isAllDay === true) {
    return {
      allDay: true,
      startDate: allDayDate(event.start.dateTime, timeZone),
      endDate: allDayDate(event.end.dateTime, timeZone),
      status,
    };
  }
  return {
    allDay: false,
    start: utcInstant(event.start.dateTime),
    end: utcInstant(event.end.dateTime),
    status,
  };
}
