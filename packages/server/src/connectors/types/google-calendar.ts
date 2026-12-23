// Ported in part from https://github.com/Abdes77/customer-support, branch claude/autobuild,
// commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/scheduling/src/calendars/google.ts
// (the requests and answer schemas of its client). Changes: operations of a connector instead of
// a client with its own `fetch`; ids asked for, titles and links not; input bounds; no attendees,
// no move, no account read. The pure part is `@erp/scheduling` (`calendars/google.ts`).
//
// The `google_calendar` connector (docs/design/part-37.md M2; autobuild/SPEC.md Q37.50): Google
// Calendar API v3 at the fixed host www.googleapis.com, signed in with OAuth 2 by the platform
// (`oauth`), the access token only as the placeholder `{{secret:oauthAccessToken}}`.
// accounts.google.com is a fixed host only because the authorize URL's host must be one: the
// browser goes there, the gate never does.
//
// No operation takes a host, a path or a header from its input. A calendar or event id becomes
// one `encodeURIComponent` segment, a page token one value of `URLSearchParams`; a booking's
// texts go only in the JSON body. What comes back is reduced to ids, times and statuses: `fields`
// asks Google for nothing else, and `read` keeps nothing else.
import type { Json, JsonObject } from '@erp/config';
import type { EgressResponse } from '@erp/egress';
import {
  googleEventId,
  isGoogleBookingEvent,
  isValidTimeZone,
  normalizeGoogleEvent,
} from '@erp/scheduling';
import { z } from 'zod';
import { type ConnectorField, ConnectorInputError, defineConnector } from '../registry.ts';

export const GOOGLE_CALENDAR_HOST = 'www.googleapis.com';
const API = `https://${GOOGLE_CALENDAR_HOST}/calendar/v3`;
const SCOPE = 'https://www.googleapis.com/auth/';

const MAX_CALENDAR_ID = 500;
const MAX_PAGE_TOKEN = 2048;
/** Google's own limit of an event id. */
const MAX_EVENT_ID = 1024;
const MAX_TITLE = 1024;
const MAX_DESCRIPTION = 8192;
const MAX_LOCATION = 1024;
/** Google's most events on one page. */
const PAGE_SIZE = 2500;
/** A full page of times is over the gate's default of 1 MiB. */
const MAX_PAGE_BYTES = 4 * 1024 * 1024;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** RFC 3339 with an offset: a time without one would be read in the server's zone. */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

const L = (key: string) => `connectors:google_calendar.${key}`;

const AUTH = { authorization: 'Bearer {{secret:oauthAccessToken}}' };
const JSON_HEADERS = { ...AUTH, 'content-type': 'application/json' };

/** A text of 1 to `max` characters. */
function textOf(input: JsonObject, name: string, max: number): string {
  const value = input[name];
  if (typeof value !== 'string' || value === '' || value.length > max) {
    throw new ConnectorInputError('invalid_text', name);
  }
  return value;
}

/** The description: a text of at most `MAX_DESCRIPTION` characters, which may be empty. */
function descriptionOf(input: JsonObject): string {
  return input.description === '' ? '' : textOf(input, 'description', MAX_DESCRIPTION);
}

/** A text of 1 to `max` characters, or null when it is left out. */
function optionalText(input: JsonObject, name: string, max: number): string | null {
  const value = input[name];
  return value === undefined || value === null ? null : textOf(input, name, max);
}

/**
 * An id as exactly one encoded path segment. `.` and `..` are refused: they need no encoding, and
 * a URL parser reads them as a step up the path (also when written `%2E%2E`).
 */
function segment(input: JsonObject, name: string, max: number): string {
  const value = textOf(input, name, max);
  if (value === '.' || value === '..') throw new ConnectorInputError('invalid_id', name);
  try {
    return encodeURIComponent(value);
  } catch {
    // A lone surrogate has no encoded form.
    throw new ConnectorInputError('invalid_id', name);
  }
}

const eventsUrl = (input: JsonObject): string =>
  `${API}/calendars/${segment(input, 'calendarId', MAX_CALENDAR_ID)}/events`;

const eventUrl = (input: JsonObject): string =>
  `${eventsUrl(input)}/${segment(input, 'eventId', MAX_EVENT_ID)}`;

/** Whether the day of an instant exists: `Date.parse` reads 30 February as 2 March. */
function dayExists(instant: string): boolean {
  const day = instant.slice(0, 10);
  const at = Date.parse(`${day}T00:00:00Z`);
  return !Number.isNaN(at) && new Date(at).toISOString().startsWith(day);
}

/** An instant with its offset, written back in UTC. */
function instantOf(input: JsonObject, name: string): string {
  const value = input[name];
  const at =
    typeof value === 'string' && INSTANT.test(value) && dayExists(value)
      ? Date.parse(value)
      : Number.NaN;
  if (Number.isNaN(at)) throw new ConnectorInputError('invalid_time', name);
  return new Date(at).toISOString();
}

/** Two instants, the second after the first. */
function spanOf(input: JsonObject, from: string, to: string): [string, string] {
  const start = instantOf(input, from);
  const end = instantOf(input, to);
  if (Date.parse(end) <= Date.parse(start)) throw new ConnectorInputError('invalid_time', to);
  return [start, end];
}

function timeZoneOf(input: JsonObject): string {
  const value = input.timeZone;
  if (typeof value !== 'string' || !isValidTimeZone(value)) {
    throw new ConnectorInputError('invalid_time_zone', 'timeZone');
  }
  return value;
}

function bookingIdOf(input: JsonObject): string {
  const value = input.bookingId;
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new ConnectorInputError('invalid_id', 'bookingId');
  }
  return value.toLowerCase();
}

const CalendarPage = z.object({
  items: z
    .array(
      z.object({
        id: z.string().min(1),
        summary: z.string().optional(),
        primary: z.boolean().optional(),
        accessRole: z.string().optional(),
        timeZone: z.string().optional(),
      }),
    )
    .default([]),
});

const DateOrTime = z.object({ date: z.string().optional(), dateTime: z.string().optional() });

const EventPage = z.object({
  items: z
    .array(
      z.object({
        id: z.string().optional(),
        status: z.string().optional(),
        transparency: z.string().optional(),
        eventType: z.string().optional(),
        start: DateOrTime.optional(),
        end: DateOrTime.optional(),
        attendees: z
          .array(z.object({ self: z.boolean().optional(), responseStatus: z.string().optional() }))
          .optional(),
      }),
    )
    .default([]),
  nextPageToken: z.string().optional(),
});

const EventRef = z.object({ id: z.string().optional(), status: z.string().optional() });

/** The JSON of an answer's body; undefined when it is not JSON. */
function bodyOf(res: EgressResponse): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(res.body));
  } catch {
    return undefined;
  }
}

/**
 * The answer in its documented shape. One that has another is refused, never read as empty: an
 * unread page of events would offer times the calendar shows busy.
 */
function answerOf<T extends z.ZodType>(schema: T, res: EgressResponse): z.output<T> {
  const parsed = schema.safeParse(bodyOf(res));
  if (!parsed.success) throw new ConnectorInputError('invalid_answer', 'body');
  return parsed.data;
}

/** The roles that may add an event (Google's `accessRole` of a calendar list entry). */
const WRITE_ROLES: readonly (string | undefined)[] = [
  'owner',
  'writer',
  'writerWithoutPrivateAccess',
];

const field = (
  name: string,
  max: number | undefined,
  over: Partial<ConnectorField> = {},
): ConnectorField => ({
  name,
  type: 'text',
  labelKey: L(`operations.fields.${name}`),
  required: true,
  ...(max === undefined ? {} : { max }),
  ...over,
});
const calendarIdField = field('calendarId', MAX_CALENDAR_ID);
const eventIdField = field('eventId', MAX_EVENT_ID);
const idOutput = { name: 'id', type: 'text' as const, labelKey: L('operations.fields.eventId') };

export const googleCalendar = defineConnector({
  key: 'google_calendar',
  feature: 'schedule.calendars',
  nameKey: L('name'),
  hosts: { fixed: [GOOGLE_CALENDAR_HOST, 'oauth2.googleapis.com', 'accounts.google.com'] },
  settings: [],
  secrets: [],
  oauth: {
    flow: 'code',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    revokeUrl: 'https://oauth2.googleapis.com/revoke',
    // The calendars and their events read, events written; not the calendars' settings or sharing.
    scopes: [`${SCOPE}calendar.readonly`, `${SCOPE}calendar.events`],
    clientIdEnv: 'OAUTH_GOOGLE_CLIENT_ID',
    clientSecretEnv: 'OAUTH_GOOGLE_CLIENT_SECRET',
    // Google answers a refresh token only with both.
    extraParams: { access_type: 'offline', prompt: 'consent' },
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
          minAccessRole: 'reader',
          maxResults: '250',
          fields: 'items(id,summary,primary,accessRole,timeZone)',
        });
        return { method: 'GET', url: `${API}/users/me/calendarList?${query}`, headers: AUTH };
      },
      read(res) {
        const calendars: Json[] = answerOf(CalendarPage, res).items.map((item) => ({
          id: item.id,
          name: item.summary ?? item.id,
          primary: item.primary === true,
          canWrite: WRITE_ROLES.includes(item.accessRole),
          timeZone: item.timeZone ?? null,
        }));
        return { calendars };
      },
    },
    {
      // `events.list`, not Google's freeBusy, which cannot tell a tentative or an all-day event
      // from a busy one.
      key: 'free_busy',
      labelKey: L('operations.free_busy.label'),
      input: [
        calendarIdField,
        field('timeMin', undefined),
        field('timeMax', undefined),
        field('pageToken', MAX_PAGE_TOKEN, { required: false }),
      ],
      // A list of `{ event, own }`, and the next page's token.
      output: [
        { name: 'nextPageToken', type: 'text', labelKey: L('operations.fields.nextPageToken') },
      ],
      build(_conn, input) {
        const url = eventsUrl(input);
        const [timeMin, timeMax] = spanOf(input, 'timeMin', 'timeMax');
        const pageToken = optionalText(input, 'pageToken', MAX_PAGE_TOKEN);
        const query = new URLSearchParams({
          timeMin,
          timeMax,
          singleEvents: 'true',
          showDeleted: 'false',
          maxResults: String(PAGE_SIZE),
          fields:
            'items(id,status,transparency,eventType,start,end,attendees(self,responseStatus)),nextPageToken',
        });
        if (pageToken !== null) query.set('pageToken', pageToken);
        return {
          method: 'GET',
          url: `${url}?${query}`,
          headers: AUTH,
          policy: { maxResponseBytes: MAX_PAGE_BYTES },
        };
      },
      read(res) {
        const page = answerOf(EventPage, res);
        const events: Json[] = [];
        for (const item of page.items) {
          const event = normalizeGoogleEvent(item);
          if (event === null) continue;
          events.push({ event: { ...event }, own: isGoogleBookingEvent(item.id ?? '') });
        }
        return { events, nextPageToken: page.nextPageToken ?? null };
      },
    },
    {
      // The event's id is made from the booking's, so a repeat answers 409, never a second event.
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
        const url = eventsUrl(input);
        const bookingId = bookingIdOf(input);
        const [start, end] = spanOf(input, 'start', 'end');
        const timeZone = timeZoneOf(input);
        const location = optionalText(input, 'location', MAX_LOCATION);
        const query = new URLSearchParams({ sendUpdates: 'none', fields: 'id,status' });
        return {
          method: 'POST',
          url: `${url}?${query}`,
          headers: JSON_HEADERS,
          body: JSON.stringify({
            id: googleEventId(bookingId),
            summary: textOf(input, 'title', MAX_TITLE),
            description: descriptionOf(input),
            ...(location === null ? {} : { location }),
            start: { dateTime: start, timeZone },
            end: { dateTime: end, timeZone },
            extendedProperties: { private: { hsrbBookingId: bookingId } },
            reminders: { useDefault: true },
          }),
        };
      },
      // Lenient: the event is made whatever the answer holds, and its id is known beforehand.
      read(res) {
        const parsed = EventRef.safeParse(bodyOf(res));
        return { id: parsed.data?.id ?? null };
      },
    },
    {
      key: 'get_event',
      labelKey: L('operations.get_event.label'),
      input: [calendarIdField, eventIdField],
      output: [idOutput, { name: 'status', type: 'text', labelKey: L('operations.fields.status') }],
      build: (_conn, input) => ({
        method: 'GET',
        url: `${eventUrl(input)}?${new URLSearchParams({ fields: 'id,status' })}`,
        headers: AUTH,
      }),
      read(res) {
        const event = answerOf(EventRef, res);
        return { id: event.id ?? null, status: event.status ?? null };
      },
    },
    {
      key: 'delete_event',
      labelKey: L('operations.delete_event.label'),
      input: [calendarIdField, eventIdField],
      output: [],
      build: (_conn, input) => ({
        method: 'DELETE',
        url: `${eventUrl(input)}?${new URLSearchParams({ sendUpdates: 'none' })}`,
        headers: AUTH,
      }),
      // Google answers 204 with no body.
      read: () => ({}),
    },
  ],
  test: {
    operation: 'list_calendars',
    input: {},
    ok: (status) => status >= 200 && status < 300,
  },
});
