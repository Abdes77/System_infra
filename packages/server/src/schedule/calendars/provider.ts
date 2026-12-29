// Ported from https://github.com/Abdes77/customer-support, branch claude/autobuild,
// commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/scheduling/src/calendars/types.ts.
// Changes: a provider gets a bound `callConnector` instead of an access token; no account read, no
// move, no attendees and no event link; `busyEvents` leaves out the events of the tenant's own
// bookings; the calendar's zone is part of its info.
//
// The provider layer of the outside calendars (autobuild/SPEC.md Q37.50): one interface over the
// connectors `google_calendar` and `microsoft_calendar`, so the sync job and the procedures treat
// the vendors alike. Every call goes through `callConnector` and the gate with source `schedule`.
import type { Json, JsonObject } from '@erp/config';
import type { Actor, TenantDb } from '@erp/db';
import type { CalendarEvent, Interval } from '@erp/scheduling';
import { callConnector, dayExists, instantMs } from '../../connectors/index.ts';
import { googleCalendarProvider } from './google.ts';
import { microsoftCalendarProvider } from './microsoft.ts';

export type CalendarProviderKey = 'google_calendar' | 'microsoft_calendar';

/**
 * A call to the calendar that failed. The message and the fields hold a code only (`http_401`,
 * `timeout`, `connector_off`, `schedule_calendar_event_deleted`...), never a token, a calendar's
 * address or a text of an event. `transient`: the same call may work later.
 */
export class CalendarCallError extends Error {
  constructor(
    readonly code: string,
    readonly transient: boolean,
  ) {
    super(`schedule: the calendar call failed (${code})`);
    this.name = 'CalendarCallError';
  }
}

/** One operation of the bound connection; answers its output or throws `CalendarCallError`. */
export type CalendarCall = (operation: string, input: JsonObject) => Promise<Record<string, Json>>;

export interface CalendarInfo {
  readonly id: string;
  /** The calendar's name as its owner sees it. */
  readonly name: string;
  readonly primary: boolean;
  readonly canWrite: boolean;
  /** The IANA time zone, when the vendor says. */
  readonly timeZone: string | null;
}

/** A meeting to put in the calendar. Every text is already plain data. */
export interface CalendarEventDraft {
  readonly title: string;
  readonly description: string;
  readonly location: string | null;
  readonly start: Date;
  readonly end: Date;
  /** The IANA time zone the event shows in. */
  readonly timeZone: string;
}

/** The events to read. `from` and `to` are instants, `to` after `from`. */
export interface BusyEventsInput {
  readonly calendarId: string;
  readonly from: Date;
  readonly to: Date;
  /**
   * The time of each of the tenant's own bookings, by the id of its event. An event is left out
   * only when its id is here and it lies inside that time, which the booking blocks already.
   * Without it every event is answered.
   */
  readonly bookings?: ReadonlyMap<string, Interval>;
}

/**
 * One calendar vendor. Every write is safe to repeat: `createEvent` with the same booking id
 * answers the event made the first time, `deleteEvent` of an event already gone is done.
 */
export interface CalendarProvider {
  readonly key: CalendarProviderKey;
  listCalendars(call: CalendarCall): Promise<CalendarInfo[]>;
  /**
   * The events between two instants, only their times and whether they block time, without those
   * of `bookings`. No mark on an event counts: a copy, a guest's copy, another tenant's booking
   * and an event someone moved block their time.
   */
  busyEvents(call: CalendarCall, input: BusyEventsInput): Promise<CalendarEvent[]>;
  /** `schedule_calendar_event_deleted` (not transient) when someone deleted the booking's event. */
  createEvent(
    call: CalendarCall,
    input: {
      readonly calendarId: string;
      readonly bookingId: string;
      readonly event: CalendarEventDraft;
    },
  ): Promise<{ id: string }>;
  deleteEvent(
    call: CalendarCall,
    input: { readonly calendarId: string; readonly eventId: string },
  ): Promise<void>;
}

/** The input of the `create_event` operation of both vendors. */
export function createEventInput(
  calendarId: string,
  bookingId: string,
  event: CalendarEventDraft,
): JsonObject {
  return {
    calendarId,
    bookingId,
    title: event.title,
    description: event.description,
    location: event.location,
    start: event.start.toISOString(),
    end: event.end.toISOString(),
    timeZone: event.timeZone,
  };
}

/** The most pages of events `busyEvents` reads. */
export const MAX_CALENDAR_PAGES = 20;

/** An event a `free_busy` operation answers. */
interface ReadEvent {
  event: CalendarEvent;
  id: string | null;
}

/**
 * The time of an event, null for an all-day one. A time or a day that does not exist (which
 * `Date.parse` would read as another day) refuses the whole answer.
 */
function timeOfEvent(event: CalendarEvent): Interval | null {
  if (event.allDay) {
    if (dayExists(event.startDate) && dayExists(event.endDate)) return null;
  } else {
    const time = { start: instantMs(event.start), end: instantMs(event.end) };
    if (!Number.isNaN(time.start) && !Number.isNaN(time.end)) return time;
  }
  throw new CalendarCallError('invalid_answer', false);
}

/**
 * Every page of the `free_busy` operation, without the events of `input.bookings`. More than
 * `MAX_CALENDAR_PAGES` pages is an error, never a shorter list: a time left out would be offered.
 */
export async function readBusyEvents(
  call: CalendarCall,
  input: BusyEventsInput,
): Promise<CalendarEvent[]> {
  const out: CalendarEvent[] = [];
  let pageToken: Json = null;
  for (let page = 0; page < MAX_CALENDAR_PAGES; page += 1) {
    const answer = await call('free_busy', {
      calendarId: input.calendarId,
      timeMin: input.from.toISOString(),
      timeMax: input.to.toISOString(),
      ...(pageToken === null ? {} : { pageToken }),
    });
    for (const { event, id } of answer.events as unknown as ReadEvent[]) {
      const time = timeOfEvent(event);
      const booked = id === null ? undefined : input.bookings?.get(id);
      const own =
        time !== null &&
        booked !== undefined &&
        time.start >= booked.start &&
        time.end <= booked.end;
      if (!own) out.push(event);
    }
    pageToken = answer.nextPageToken ?? null;
    if (pageToken === null) return out;
  }
  throw new CalendarCallError('schedule_calendar_too_many_events', false);
}

/** Runs a call; the failures `gone` names (`http_404`...) count as done. */
export async function unlessGone(run: Promise<unknown>, gone: readonly string[]): Promise<void> {
  try {
    await run;
  } catch (error) {
    if (!(error instanceof CalendarCallError) || !gone.includes(error.code)) throw error;
  }
}

/**
 * `callConnector` bound to one connection of the tenant, with source `schedule`. A calendar id
 * that is an address (Google's are) is cleaned from the call record, which keeps the path.
 */
export function calendarCall(
  db: TenantDb,
  actor: Actor,
  options: { readonly connectionId: string; readonly features: readonly string[] },
): CalendarCall {
  return async (operation, input) => {
    const { calendarId } = input;
    const address = typeof calendarId === 'string' && calendarId.includes('@');
    const result = await callConnector(db, actor, {
      connectionId: options.connectionId,
      operation,
      input,
      source: 'schedule',
      features: options.features,
      ...(address ? { clean: [calendarId] } : {}),
    });
    if (!result.ok) throw new CalendarCallError(result.code, result.transient);
    return result.output;
  };
}

/** The provider of a connector key (`tenant.schedule_calendars.provider`); undefined for another. */
export function calendarProvider(key: string): CalendarProvider | undefined {
  // Read when it is asked for: the providers import this module.
  return [googleCalendarProvider, microsoftCalendarProvider].find(
    (provider) => provider.key === key,
  );
}
