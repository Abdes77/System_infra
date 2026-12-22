// Ported from https://github.com/Abdes77/customer-support, branch claude/autobuild,
// commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/scheduling/src/testing/fakes.ts (the
// Google part). Changes: a local server behind the real gate (`startHarness`, the gate set with
// `setEgressForTests`) instead of an injected `fetch`; pages; a deleted event stays as
// `cancelled` and answers 410 to a second delete; failures per operation; every event is answered
// whole, with its title and its guests' addresses, whatever `fields` asks, so a test that finds
// none of them in an answer proves the platform's side.
//
// The fake of the outside calendars (TSCH2): Google Calendar API v3 at www.googleapis.com
// (Microsoft Graph is added by TSCH2S03), and a tenant's signed-in connection to it, its tokens
// put in with the token store of the OAuth connectors.
import type { Actor, TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestEgress, type RecordedRequest, type TestReply } from '@erp/egress/testing';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { createConnection, GOOGLE_CALENDAR_HOST, storeTokens } from '../../src/connectors/index.ts';
import { type Harness, startHarness } from '../connectors/support.ts';

/** The features a call to a calendar connection needs. */
export const CALENDAR_FEATURES = ['schedule.calendars', 'connectors.core', 'connectors.oauth'];
/** The access token every fake calendar accepts at first. */
export const GOOGLE_TOKEN = 'google-access-planted/5f1c+77e0=';
export const GOOGLE_REFRESH_TOKEN = 'google-refresh-planted/90ab+13d4=';

export type CalendarFakeOp =
  | 'list_calendars'
  | 'free_busy'
  | 'create_event'
  | 'get_event'
  | 'delete_event'
  | 'other';

export interface FakeGoogleEvent {
  id: string;
  status: 'confirmed' | 'tentative' | 'cancelled';
  transparency?: 'opaque' | 'transparent';
  eventType?: string;
  start: { dateTime?: string; date?: string; timeZone?: string };
  end: { dateTime?: string; date?: string; timeZone?: string };
  attendees?: { email?: string; displayName?: string; self?: boolean; responseStatus?: string }[];
  summary?: string;
  description?: string;
  location?: string;
  extendedProperties?: { private?: Record<string, string> };
}

export interface FakeGoogleCalendar {
  summary: string;
  primary?: boolean;
  accessRole: string;
  timeZone?: string;
  events: FakeGoogleEvent[];
}

export interface CalendarFake {
  harness: Harness;
  /** Every request received, in order, with its operation. */
  requests: { op: CalendarFakeOp; req: RecordedRequest }[];
  google: {
    /** The access tokens it accepts. */
    tokens: Set<string>;
    /** The calendars by id. */
    calendars: Map<string, FakeGoogleCalendar>;
    /** The most events on a page. */
    pageSize: number;
  };
  /** A status answered instead of the normal answer, per operation. */
  fail: Partial<Record<CalendarFakeOp, number>>;
  /** Forgets requests, calendars, failures, and sets the first token and page size again. */
  reset(): void;
  /** Closes the server and takes the gate back. */
  close(): Promise<void>;
}

const json = (value: unknown, status = 200): TestReply => ({
  status,
  headers: { 'content-type': 'application/json; charset=UTF-8' },
  body: JSON.stringify(value),
});
/** Google's error body; it names the request's calendar, as a real one may. */
const failure = (status: number, message: string): TestReply =>
  json({ error: { code: status, message, errors: [{ domain: 'global', message }] } }, status);

const BASE = '/calendar/v3';
const EVENTS = /^\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/;

function googleOp(req: RecordedRequest): {
  op: CalendarFakeOp;
  calendarId: string;
  eventId: string;
} {
  const none = { op: 'other' as const, calendarId: '', eventId: '' };
  if (!req.path.startsWith(`${BASE}/`)) return none;
  const path = req.path.slice(BASE.length);
  if (path === '/users/me/calendarList' && req.method === 'GET') {
    return { ...none, op: 'list_calendars' };
  }
  const match = EVENTS.exec(path);
  if (match === null) return none;
  const at = {
    calendarId: decodeURIComponent(match[1] ?? ''),
    eventId: decodeURIComponent(match[2] ?? ''),
  };
  if (match[2] === undefined) {
    if (req.method === 'GET') return { op: 'free_busy', ...at };
    if (req.method === 'POST') return { op: 'create_event', ...at };
  } else {
    if (req.method === 'GET') return { op: 'get_event', ...at };
    if (req.method === 'DELETE') return { op: 'delete_event', ...at };
  }
  return none;
}

const instant = (value: { dateTime?: string; date?: string }): number =>
  Date.parse(value.dateTime ?? `${value.date ?? '1970-01-01'}T00:00:00Z`);

/** A page token with every character a query could be broken with. */
const tokenOf = (offset: number): string => `next=${offset}&showDeleted=true#/?%2F+é`;

function googleAnswer(
  fake: CalendarFake,
  req: RecordedRequest,
  at: ReturnType<typeof googleOp>,
): TestReply {
  const { google } = fake;
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
  if (token === undefined || !google.tokens.has(token)) {
    return failure(401, 'Invalid Credentials');
  }
  if (at.op === 'list_calendars') {
    return json({
      kind: 'calendar#calendarList',
      items: [...google.calendars].map(([id, { events: _events, ...entry }]) => ({ id, ...entry })),
    });
  }
  const calendar = google.calendars.get(at.calendarId);
  if (calendar === undefined) return failure(404, `Not Found: ${at.calendarId}`);
  const { events } = calendar;
  if (at.op === 'free_busy') {
    const offset = req.query.pageToken === undefined ? 0 : pageOffset(req.query.pageToken);
    if (offset === null) return failure(400, 'Invalid page token');
    const from = Date.parse(req.query.timeMin ?? '');
    const to = Date.parse(req.query.timeMax ?? '');
    const found = events.filter(
      (e) => e.status !== 'cancelled' && instant(e.end) > from && instant(e.start) < to,
    );
    const next = offset + google.pageSize;
    return json({
      summary: calendar.summary,
      items: found.slice(offset, next),
      ...(next < found.length ? { nextPageToken: tokenOf(next) } : {}),
    });
  }
  if (at.op === 'create_event') {
    const draft = JSON.parse(req.body) as FakeGoogleEvent;
    if (events.some((e) => e.id === draft.id)) {
      return failure(409, 'The requested identifier already exists.');
    }
    const made: FakeGoogleEvent = { ...draft, status: 'confirmed' };
    events.push(made);
    return json(made);
  }
  const event = events.find((e) => e.id === at.eventId);
  if (event === undefined) return failure(404, 'Not Found');
  if (at.op === 'get_event') return json(event);
  if (at.op === 'delete_event') {
    if (event.status === 'cancelled') return failure(410, 'Resource has been deleted');
    event.status = 'cancelled';
    return { status: 204 };
  }
  return failure(404, 'Not Found');
}

/** The offset a page token of the fake names; null for any other text. */
function pageOffset(token: string): number | null {
  const offset = Number(/^next=(\d+)&/.exec(token)?.[1] ?? Number.NaN);
  return token === tokenOf(offset) ? offset : null;
}

/**
 * The fake calendars through the real gate; one per test file. Sets the gate with
 * `setEgressForTests`; `close` takes it back.
 */
export async function startCalendarFake(): Promise<CalendarFake> {
  const fake: CalendarFake = {
    harness: undefined as unknown as Harness,
    requests: [],
    google: { tokens: new Set([GOOGLE_TOKEN]), calendars: new Map(), pageSize: 250 },
    fail: {},
    reset() {
      fake.requests.length = 0;
      fake.google.tokens = new Set([GOOGLE_TOKEN]);
      fake.google.calendars.clear();
      fake.google.pageSize = 250;
      fake.fail = {};
    },
    async close() {
      setEgressForTests(null);
      await fake.harness.server.close();
    },
  };
  fake.harness = await startHarness([GOOGLE_CALENDAR_HOST], (req) => {
    const at = googleOp(req);
    fake.requests.push({ op: at.op, req });
    const failed = fake.fail[at.op];
    if (failed !== undefined) return failure(failed, `Failed for ${at.calendarId}`);
    return googleAnswer(fake, req, at);
  });
  const { port } = fake.harness.server;
  setEgressForTests(
    createTestEgress({
      resolve: { [GOOGLE_CALENDAR_HOST]: ['127.0.0.1'] },
      allowAddresses: ['127.0.0.1'],
      connect: { [GOOGLE_CALENDAR_HOST]: { address: '127.0.0.1', port } },
    }),
  );
  return fake;
}

/** Adds a `google_calendar` connection of the tenant, signed in with the test tokens; its id. */
export async function addGoogleConnection(
  db: TenantDb,
  actor: Actor,
  accessToken = GOOGLE_TOKEN,
): Promise<string> {
  const id = newId();
  await createConnection(
    db,
    actor,
    {
      id,
      key: `gcal_${id.replaceAll('-', '').slice(-12)}`,
      name: 'Google Calendar',
      connector: 'google_calendar',
      settings: {},
    },
    { features: CALENDAR_FEATURES },
  );
  await storeTokens(db, actor, {
    connectionId: id,
    flow: 'code',
    kind: 'connect',
    tokens: {
      accessToken,
      refreshToken: GOOGLE_REFRESH_TOKEN,
      expiresAt: new Date(Date.now() + 3_600_000),
      scopes: ['https://www.googleapis.com/auth/calendar.events'],
    },
  });
  return id;
}
