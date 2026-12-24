// Ported in part from https://github.com/Abdes77/customer-support, branch claude/autobuild,
// commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/scheduling/src/calendars/microsoft.ts
// (the requests and answer schemas of its client). Changes: operations of a connector instead of
// a client with its own `fetch`; a next page is named by its token, never by its URL; the
// booking's extended property; input bounds; no attendees, no move, no account read. The pure part
// is `@erp/scheduling` (`calendars/microsoft.ts`).
//
// The `microsoft_calendar` connector (docs/design/part-37.md M2; autobuild/SPEC.md Q37.50):
// Microsoft Graph v1.0 at the fixed host graph.microsoft.com, signed in with OAuth 2 by the
// platform (`oauth`), the access token only as the placeholder `{{secret:oauthAccessToken}}`.
// Operations, inputs and outputs are those of `google_calendar`.
//
// No operation takes a host, a path or a header from its input, and no URL from an answer reaches
// a request: of Graph's `@odata.nextLink` only the paging value is kept, and it goes back as one
// value of `URLSearchParams`. What comes back is reduced to ids, times and statuses.
import type { Json } from '@erp/config';
import { normalizeGraphEvent } from '@erp/scheduling';
import { z } from 'zod';
import { ConnectorInputError, defineConnector } from '../registry.ts';
import {
  AUTH,
  answerOf,
  bodyOf,
  bookingIdOf,
  calendarFields,
  descriptionOf,
  JSON_HEADERS,
  MAX_CALENDAR_ID,
  MAX_DESCRIPTION,
  MAX_EVENT_ID,
  MAX_LOCATION,
  MAX_PAGE_BYTES,
  MAX_PAGE_TOKEN,
  MAX_TITLE,
  optionalText,
  segment,
  spanOf,
  textOf,
  timeZoneOf,
} from './calendar-inputs.ts';

export const MICROSOFT_GRAPH_HOST = 'graph.microsoft.com';
const API = `https://${MICROSOFT_GRAPH_HOST}/v1.0`;
/** The calendar id that stands for the account's default calendar. */
const DEFAULT_CALENDAR = 'default';
/** Graph's most events on one page of a calendar view. */
const PAGE_SIZE = 1000;
/**
 * The single-value extended property that names an event's booking. The GUID is the platform's
 * own namespace and never changes: events already made carry it.
 */
export const MICROSOFT_BOOKING_PROPERTY =
  'String {6c7fd84b-74fd-46eb-b6f4-e522b66abc65} Name hsrbBookingId';

const L = (key: string) => `connectors:microsoft_calendar.${key}`;
const { field, output } = calendarFields(L);

const calendarUrl = (input: Parameters<typeof segment>[0]): string => {
  const id = segment(input, 'calendarId', MAX_CALENDAR_ID);
  return id === DEFAULT_CALENDAR ? `${API}/me/calendar` : `${API}/me/calendars/${id}`;
};

/** An event is read and deleted by its own id; the calendar's id is checked all the same. */
const eventUrl = (input: Parameters<typeof segment>[0]): string => {
  segment(input, 'calendarId', MAX_CALENDAR_ID);
  return `${API}/me/events/${segment(input, 'eventId', MAX_EVENT_ID)}`;
};

/**
 * The value of `free_busy`'s `nextPageToken`, from Graph's full next page URL: its `$skiptoken`,
 * or `$skip=<n>` (Graph pages with either). A link to another host, or without either, is refused:
 * following it would send the token elsewhere, ignoring it would read too few events.
 */
function pageTokenOf(link: string): string {
  let url: URL | null = null;
  try {
    url = new URL(link);
  } catch {
    // Refused below.
  }
  if (
    url !== null &&
    url.protocol === 'https:' &&
    url.host === MICROSOFT_GRAPH_HOST &&
    url.username === '' &&
    url.password === ''
  ) {
    const token = url.searchParams.get('$skiptoken');
    if (token !== null && token !== '') return token;
    const skip = url.searchParams.get('$skip');
    if (skip !== null && /^\d{1,9}$/.test(skip)) return `$skip=${skip}`;
  }
  throw new ConnectorInputError('invalid_answer', 'nextLink');
}

const CalendarPage = z.object({
  value: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().optional(),
      isDefaultCalendar: z.boolean().optional(),
      canEdit: z.boolean().optional(),
    }),
  ),
});

/** Graph's date and time ("2026-11-12T14:00:00.0000000"), of a day that exists. */
const GraphDateTime = z.object({
  dateTime: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z?$/)
    .refine((value) => !Number.isNaN(Date.parse(`${value.slice(0, 19)}Z`))),
  timeZone: z.string().optional(),
});

const EventPage = z.object({
  value: z.array(
    z.object({
      id: z.string().optional(),
      showAs: z.string().optional(),
      isAllDay: z.boolean().optional(),
      isCancelled: z.boolean().optional(),
      start: GraphDateTime.optional(),
      end: GraphDateTime.optional(),
      responseStatus: z.object({ response: z.string().optional() }).nullish(),
      singleValueExtendedProperties: z.array(z.object({ id: z.string() })).optional(),
    }),
  ),
  '@odata.nextLink': z.string().optional(),
});

const EventRef = z.object({
  id: z.string().min(1).optional(),
  isCancelled: z.boolean().optional(),
});

/**
 * Graph's event for the availability code. An all-day event asked for in UTC can come back shifted
 * by the offset of its own zone, which the answer does not name. The first day is read ten hours
 * later and the day after the last thirteen hours later: the event's own dates for offsets from
 * -10 to +10 hours, and for every offset up to +13 never a day fewer.
 */
function eventOf(item: Parameters<typeof normalizeGraphEvent>[0]) {
  const first = normalizeGraphEvent(item, 'Etc/GMT-10');
  if (first === null || !first.allDay) return first;
  const last = normalizeGraphEvent(item, 'Etc/GMT-13');
  return last?.allDay ? { ...first, endDate: last.endDate } : first;
}

const calendarIdField = field('calendarId', MAX_CALENDAR_ID);
const eventIdField = field('eventId', MAX_EVENT_ID);
const idOutput = output('id', 'eventId');

/** Graph wants a date and time without an offset, beside the zone it is in. */
const graphTime = (instant: string) => ({ dateTime: instant.slice(0, 19), timeZone: 'UTC' });

export const microsoftCalendar = defineConnector({
  key: 'microsoft_calendar',
  feature: 'schedule.calendars',
  nameKey: L('name'),
  hosts: { fixed: [MICROSOFT_GRAPH_HOST, 'login.microsoftonline.com'] },
  settings: [],
  secrets: [],
  oauth: {
    flow: 'code',
    authorizeUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    // No `revokeUrl`: Microsoft has no RFC 7009 endpoint.
    // The least the operations need (F-3731): the calendars and their events read and written,
    // and a refresh token. Not `User.Read`: no operation reads the account's profile.
    scopes: ['offline_access', 'Calendars.ReadWrite'],
    clientIdEnv: 'OAUTH_MICROSOFT_CLIENT_ID',
    clientSecretEnv: 'OAUTH_MICROSOFT_CLIENT_SECRET',
    clientAuth: 'body',
    extraParams: { prompt: 'select_account' },
  },
  operations: [
    {
      key: 'list_calendars',
      labelKey: L('operations.list_calendars.label'),
      input: [],
      // A list of `id`, `name`, `primary`, `canWrite` and `timeZone`: not a scalar output.
      output: [],
      build() {
        const query = new URLSearchParams({
          $select: 'id,name,isDefaultCalendar,canEdit',
          $top: '100',
        });
        return { method: 'GET', url: `${API}/me/calendars?${query}`, headers: AUTH };
      },
      read(res) {
        const calendars: Json[] = answerOf(CalendarPage, res).value.map((item) => ({
          id: item.isDefaultCalendar === true ? DEFAULT_CALENDAR : item.id,
          name: item.name ?? item.id,
          primary: item.isDefaultCalendar === true,
          canWrite: item.canEdit === true,
          timeZone: null,
        }));
        return { calendars };
      },
    },
    {
      // `calendarView` expands recurring events.
      key: 'free_busy',
      labelKey: L('operations.free_busy.label'),
      input: [
        calendarIdField,
        field('timeMin', undefined),
        field('timeMax', undefined),
        field('pageToken', MAX_PAGE_TOKEN, { required: false }),
      ],
      // A list of `{ event, id, own }`, and the next page's token. `own`: the event carries the
      // platform's mark, which a copy carries too, so it does not decide what blocks time.
      // Graph answers the id of an event whatever `$select` names.
      output: [output('nextPageToken')],
      build(_conn, input) {
        const url = calendarUrl(input);
        const [timeMin, timeMax] = spanOf(input, 'timeMin', 'timeMax');
        const pageToken = optionalText(input, 'pageToken', MAX_PAGE_TOKEN);
        const query = new URLSearchParams({
          startDateTime: timeMin,
          endDateTime: timeMax,
          $select: 'showAs,isAllDay,isCancelled,start,end,responseStatus',
          $expand: `singleValueExtendedProperties($filter=id eq '${MICROSOFT_BOOKING_PROPERTY}')`,
          $top: String(PAGE_SIZE),
        });
        if (pageToken !== null) {
          const skip = /^\$skip=(\d{1,9})$/.exec(pageToken)?.[1];
          if (skip === undefined) query.set('$skiptoken', pageToken);
          else query.set('$skip', skip);
        }
        return {
          method: 'GET',
          // OData reads a space as %20; a `+` of a value is already %2B.
          url: `${url}/calendarView?${query.toString().replaceAll('+', '%20')}`,
          headers: { ...AUTH, prefer: 'outlook.timezone="UTC"' },
          policy: { maxResponseBytes: MAX_PAGE_BYTES },
        };
      },
      read(res) {
        const page = answerOf(EventPage, res);
        const events: Json[] = [];
        for (const item of page.value) {
          const event = eventOf(item);
          if (event === null) continue;
          const own = (item.singleValueExtendedProperties ?? []).some(
            (p) => p.id.toLowerCase() === MICROSOFT_BOOKING_PROPERTY.toLowerCase(),
          );
          events.push({ event: { ...event }, id: item.id ?? null, own });
        }
        const link = page['@odata.nextLink'];
        return { events, nextPageToken: link === undefined ? null : pageTokenOf(link) };
      },
    },
    {
      // `transactionId` is the booking's id, so a repeat makes no second event.
      key: 'create_event',
      labelKey: L('operations.create_event.label'),
      input: [
        calendarIdField,
        field('bookingId', 36),
        field('title', MAX_TITLE),
        field('description', MAX_DESCRIPTION),
        field('location', MAX_LOCATION, { required: false }),
        field('start', undefined),
        field('end', undefined),
        field('timeZone', undefined),
      ],
      output: [idOutput],
      build(_conn, input) {
        const url = calendarUrl(input);
        const bookingId = bookingIdOf(input);
        const [start, end] = spanOf(input, 'start', 'end');
        // Checked as Google's is; Graph is given the times in UTC.
        timeZoneOf(input);
        const location = optionalText(input, 'location', MAX_LOCATION);
        return {
          method: 'POST',
          url: `${url}/events`,
          headers: JSON_HEADERS,
          body: JSON.stringify({
            subject: textOf(input, 'title', MAX_TITLE),
            // Plain text: nothing a customer wrote is rendered as HTML.
            body: { contentType: 'text', content: descriptionOf(input) },
            start: graphTime(start),
            end: graphTime(end),
            ...(location === null ? {} : { location: { displayName: location } }),
            transactionId: bookingId,
            singleValueExtendedProperties: [{ id: MICROSOFT_BOOKING_PROPERTY, value: bookingId }],
            isReminderOn: true,
            allowNewTimeProposals: false,
          }),
        };
      },
      // Lenient: the event is made whatever the answer holds. One that cannot be read has no id,
      // and the provider asks again.
      read(res) {
        const parsed = EventRef.safeParse(bodyOf(res));
        return { id: parsed.data?.id ?? null, cancelled: parsed.data?.isCancelled === true };
      },
    },
    {
      key: 'get_event',
      labelKey: L('operations.get_event.label'),
      input: [calendarIdField, eventIdField],
      output: [idOutput, output('status')],
      build: (_conn, input) => ({
        method: 'GET',
        url: `${eventUrl(input)}?${new URLSearchParams({ $select: 'id,isCancelled' })}`,
        headers: AUTH,
      }),
      read(res) {
        const event = answerOf(EventRef, res);
        return {
          id: event.id ?? null,
          status: event.isCancelled === true ? 'cancelled' : 'confirmed',
        };
      },
    },
    {
      key: 'delete_event',
      labelKey: L('operations.delete_event.label'),
      input: [calendarIdField, eventIdField],
      output: [],
      build: (_conn, input) => ({ method: 'DELETE', url: eventUrl(input), headers: AUTH }),
      // Graph answers 204 with no body.
      read: () => ({}),
    },
  ],
  test: {
    operation: 'list_calendars',
    input: {},
    ok: (status) => status >= 200 && status < 300,
  },
});
