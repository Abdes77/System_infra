// What the connectors `google_calendar` and `microsoft_calendar` share: the input bounds, the
// checks of an input before it reaches a request, and the reading of an answer.
import type { JsonObject } from '@erp/config';
import type { EgressResponse } from '@erp/egress';
import { isValidTimeZone } from '@erp/scheduling';
import type { z } from 'zod';
import { type ConnectorField, ConnectorInputError } from '../registry.ts';

export const MAX_CALENDAR_ID = 500;
export const MAX_PAGE_TOKEN = 2048;
/** Google's own limit of an event id; Microsoft's ids are shorter. */
export const MAX_EVENT_ID = 1024;
export const MAX_TITLE = 1024;
export const MAX_DESCRIPTION = 8192;
export const MAX_LOCATION = 1024;
/** A full page of times is over the gate's default of 1 MiB. */
export const MAX_PAGE_BYTES = 4 * 1024 * 1024;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** RFC 3339 with an offset: a time without one would be read in the server's zone. */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

/** The only place the access token goes, as the gate's placeholder. */
export const AUTH = { authorization: 'Bearer {{secret:oauthAccessToken}}' };
export const JSON_HEADERS = { ...AUTH, 'content-type': 'application/json' };

/** A text of 1 to `max` characters. */
export function textOf(input: JsonObject, name: string, max: number): string {
  const value = input[name];
  if (typeof value !== 'string' || value === '' || value.length > max) {
    throw new ConnectorInputError('invalid_text', name);
  }
  return value;
}

/** The description: a text of at most `MAX_DESCRIPTION` characters, which may be empty. */
export function descriptionOf(input: JsonObject): string {
  return input.description === '' ? '' : textOf(input, 'description', MAX_DESCRIPTION);
}

/** A text of 1 to `max` characters, or null when it is left out. */
export function optionalText(input: JsonObject, name: string, max: number): string | null {
  const value = input[name];
  return value === undefined || value === null ? null : textOf(input, name, max);
}

/**
 * An id as exactly one encoded path segment. `.` and `..` are refused: they need no encoding, and
 * a URL parser reads them as a step up the path (also when written `%2E%2E`).
 */
export function segment(input: JsonObject, name: string, max: number): string {
  const value = textOf(input, name, max);
  if (value === '.' || value === '..') throw new ConnectorInputError('invalid_id', name);
  try {
    return encodeURIComponent(value);
  } catch {
    // A lone surrogate has no encoded form.
    throw new ConnectorInputError('invalid_id', name);
  }
}

/** Whether the day of a date or an instant exists: `Date.parse` reads 30 February as 2 March. */
export function dayExists(instant: string): boolean {
  const day = instant.slice(0, 10);
  const at = Date.parse(`${day}T00:00:00Z`);
  return !Number.isNaN(at) && new Date(at).toISOString().startsWith(day);
}

/** An instant with its offset in epoch milliseconds; NaN for any other text or a day that does not exist. */
export function instantMs(value: unknown): number {
  return typeof value === 'string' && INSTANT.test(value) && dayExists(value)
    ? Date.parse(value)
    : Number.NaN;
}

/** An instant with its offset, written back in UTC. */
function instantOf(input: JsonObject, name: string): string {
  const at = instantMs(input[name]);
  if (Number.isNaN(at)) throw new ConnectorInputError('invalid_time', name);
  return new Date(at).toISOString();
}

/** Two instants, the second after the first. */
export function spanOf(input: JsonObject, from: string, to: string): [string, string] {
  const start = instantOf(input, from);
  const end = instantOf(input, to);
  if (Date.parse(end) <= Date.parse(start)) throw new ConnectorInputError('invalid_time', to);
  return [start, end];
}

export function timeZoneOf(input: JsonObject): string {
  const value = input.timeZone;
  if (typeof value !== 'string' || !isValidTimeZone(value)) {
    throw new ConnectorInputError('invalid_time_zone', 'timeZone');
  }
  return value;
}

export function bookingIdOf(input: JsonObject): string {
  const value = input.bookingId;
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new ConnectorInputError('invalid_id', 'bookingId');
  }
  return value.toLowerCase();
}

/** The JSON of an answer's body; undefined when it is not JSON. */
export function bodyOf(res: EgressResponse): unknown {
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
export function answerOf<T extends z.ZodType>(schema: T, res: EgressResponse): z.output<T> {
  const parsed = schema.safeParse(bodyOf(res));
  if (!parsed.success) throw new ConnectorInputError('invalid_answer', 'body');
  return parsed.data;
}

/** The fields of the calendar operations; `L` makes a connector's catalog key. */
export function calendarFields(L: (key: string) => string) {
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
  const output = (name: string, label = name) => ({
    name,
    type: 'text' as const,
    labelKey: L(`operations.fields.${label}`),
  });
  return { field, output };
}
