// Ported from https://github.com/Abdes77/customer-support, branch claude/autobuild,
// commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/scheduling/src/testing/fakes.ts (the
// Google part). Changes: a local server behind the real gate (`startHarness`, the gate set with
// `setEgressForTests`) instead of an injected `fetch`; pages; a deleted event stays as
// `cancelled` and answers 410 to a second delete; failures per operation; every event is answered
// whole, with its title and its guests' addresses, whatever `fields` asks, so a test that finds
// none of them in an answer proves the platform's side.
// The Microsoft Graph part is ported from the same file (the Microsoft part), with the same
// changes: paging by `@odata.nextLink`, the booking's extended property (answered only when
// `$expand` names it), and a delete that removes the event, so a create after it makes a new one.
//
// The fake of the outside calendars (TSCH2): Google Calendar API v3 at www.googleapis.com,
// Microsoft Graph v1.0 at graph.microsoft.com, and a tenant's signed-in connections to them,
// their tokens put in with the token store of the OAuth connectors.
import type { Actor, TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestEgress, type RecordedRequest, type TestReply } from '@erp/egress/testing';
import { egress, setEgressForTests } from '../../src/adapters/egress.ts';
import {
  createConnection,
  GOOGLE_CALENDAR_HOST,
  MICROSOFT_GRAPH_HOST,
  storeTokens,
} from '../../src/connectors/index.ts';
import { type Harness, startHarness } from '../connectors/support.ts';

/** The features a call to a calendar connection needs. */
export const CALENDAR_FEATURES = ['schedule.calendars', 'connectors.core', 'connectors.oauth'];
/** The access token every fake calendar accepts at first. */
export const GOOGLE_TOKEN = 'google-access-planted/5f1c+77e0=';
export const GOOGLE_REFRESH_TOKEN = 'google-refresh-planted/90ab+13d4=';
export const MICROSOFT_TOKEN = 'graph-access-planted/8e2a+41b7=';
export const MICROSOFT_REFRESH_TOKEN = 'graph-refresh-planted/c3d9+65f0=';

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

export interface FakeGraphEvent {
  id: string;
  showAs?: string;
  isAllDay?: boolean;
  isCancelled?: boolean;
  start: { dateTime: string; timeZone?: string };
  end: { dateTime: string; timeZone?: string };
  responseStatus?: { response?: string };
  subject?: string;
  body?: { contentType: string; content: string };
  location?: { displayName: string };
  attendees?: { emailAddress: { address: string; name?: string } }[];
  transactionId?: string;
  singleValueExtendedProperties?: { id: string; value: string }[];
}

export interface FakeGraphCalendar {
  name: string;
  isDefaultCalendar?: boolean;
  canEdit?: boolean;
  events: FakeGraphEvent[];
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
  microsoft: {
    /** The access tokens it accepts. */
    tokens: Set<string>;
    /** The calendars by id; `default` is the default calendar's path `/me/calendar`. */
    calendars: Map<string, FakeGraphCalendar>;
    /** The most events on a page. */
    pageSize: number;
    /** The parameter a next page is named with. */
    paging: '$skiptoken' | '$skip';
    /** Answered as `@odata.nextLink` of every page, when set. */
    nextLink: string | null;
    /** A repeated create is answered with the earlier event marked cancelled. */
    repeatCancelled: boolean;
    /** A create makes the event and answers 201 with a body that is not JSON. */
    unreadableCreate: boolean;
  };
  /** A status answered instead of the normal answer, per operation. */
  fail: Partial<Record<CalendarFakeOp, number>>;
  /** Called, and waited for, before a request is answered. */
  onRequest: ((op: CalendarFakeOp) => unknown) | null;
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

/** A skip token with every character a query could be broken with. */
export const graphSkipToken = (offset: number): string => `s=${offset}&$top=1#x?/%2F+é`;

/** The id the default calendar is listed with. */
export const GRAPH_DEFAULT_ID = 'AAMkDefault';

const GRAPH_PATH = /^\/v1\.0\/me\/(?:calendar|calendars\/([^/]+))\/(calendarView|events)$/;
const GRAPH_EVENT = /^\/v1\.0\/me\/events\/([^/]+)$/;

function graphOp(req: RecordedRequest): {
  op: CalendarFakeOp;
  calendarId: string;
  eventId: string;
} {
  const none = { op: 'other' as const, calendarId: '', eventId: '' };
  if (req.path === '/v1.0/me/calendars' && req.method === 'GET') {
    return { ...none, op: 'list_calendars' };
  }
  const event = GRAPH_EVENT.exec(req.path);
  if (event !== null) {
    const eventId = decodeURIComponent(event[1] ?? '');
    if (req.method === 'GET') return { ...none, op: 'get_event', eventId };
    if (req.method === 'DELETE') return { ...none, op: 'delete_event', eventId };
    return none;
  }
  const match = GRAPH_PATH.exec(req.path);
  if (match === null) return none;
  const calendarId = match[1] === undefined ? 'default' : decodeURIComponent(match[1]);
  if (match[2] === 'calendarView' && req.method === 'GET') {
    return { ...none, op: 'free_busy', calendarId };
  }
  if (match[2] === 'events' && req.method === 'POST') {
    return { ...none, op: 'create_event', calendarId };
  }
  return none;
}

const graphFailure = (status: number, code: string, message: string): TestReply =>
  json({ error: { code, message } }, status);

/** A Graph time without an offset is in UTC. */
const graphInstant = (value: { dateTime: string }): number =>
  Date.parse(`${value.dateTime.slice(0, 19)}Z`);

function graphAnswer(
  fake: CalendarFake,
  req: RecordedRequest,
  at: ReturnType<typeof graphOp>,
): TestReply {
  const { microsoft } = fake;
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
  if (token === undefined || !microsoft.tokens.has(token)) {
    return graphFailure(401, 'InvalidAuthenticationToken', 'Access token is empty.');
  }
  const missing = () =>
    graphFailure(404, 'ErrorItemNotFound', 'The specified object was not found.');
  if (at.op === 'list_calendars') {
    return json({
      value: [...microsoft.calendars].map(([id, { events: _events, ...entry }]) => ({
        id: id === 'default' ? GRAPH_DEFAULT_ID : id,
        ...entry,
      })),
    });
  }
  if (at.op === 'get_event' || at.op === 'delete_event') {
    for (const { events } of microsoft.calendars.values()) {
      const index = events.findIndex((e) => e.id === at.eventId);
      if (index < 0) continue;
      if (at.op === 'get_event') return json(events[index]);
      events.splice(index, 1);
      return { status: 204 };
    }
    return missing();
  }
  const calendar = microsoft.calendars.get(at.calendarId);
  if (calendar === undefined) return missing();
  const { events } = calendar;
  if (at.op === 'create_event') {
    const draft = JSON.parse(req.body) as FakeGraphEvent;
    const earlier = events.find(
      (e) => e.transactionId !== undefined && e.transactionId === draft.transactionId,
    );
    if (earlier !== undefined) {
      return json(microsoft.repeatCancelled ? { ...earlier, isCancelled: true } : earlier, 201);
    }
    const made: FakeGraphEvent = {
      showAs: 'busy',
      isAllDay: false,
      isCancelled: false,
      ...draft,
      id: `AAMk${newId()}=`,
    };
    events.push(made);
    if (microsoft.unreadableCreate) return { status: 201, body: '<html></html>' };
    return json(made, 201);
  }
  if (at.op !== 'free_busy') return missing();
  const from = Date.parse(req.query.startDateTime ?? '');
  const to = Date.parse(req.query.endDateTime ?? '');
  let offset = Number(req.query.$skip ?? 0);
  if (req.query.$skiptoken !== undefined) {
    offset = Number(/^s=(\d+)&/.exec(req.query.$skiptoken)?.[1] ?? Number.NaN);
    if (req.query.$skiptoken !== graphSkipToken(offset)) {
      return graphFailure(400, 'ErrorInvalidPagingToken', 'Invalid skip token');
    }
  }
  const found = events.filter((e) => graphInstant(e.end) > from && graphInstant(e.start) < to);
  const next = offset + microsoft.pageSize;
  const value = next.toString();
  const paging = microsoft.paging === '$skip' ? value : encodeURIComponent(graphSkipToken(next));
  const link =
    microsoft.nextLink ??
    (next < found.length
      ? `https://${MICROSOFT_GRAPH_HOST}${req.path}?%24top=${microsoft.pageSize}&${encodeURIComponent(microsoft.paging)}=${paging}`
      : null);
  return json({
    value: found.slice(offset, next).map(({ singleValueExtendedProperties, ...event }) => ({
      ...event,
      // Graph answers an extended property only when `$expand` names it.
      ...(singleValueExtendedProperties?.some((p) => req.query.$expand?.includes(`'${p.id}'`))
        ? { singleValueExtendedProperties }
        : {}),
    })),
    ...(link === null ? {} : { '@odata.nextLink': link }),
  });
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
    microsoft: {
      tokens: new Set([MICROSOFT_TOKEN]),
      calendars: new Map(),
      pageSize: 250,
      paging: '$skiptoken',
      nextLink: null,
      repeatCancelled: false,
      unreadableCreate: false,
    },
    fail: {},
    onRequest: null,
    reset() {
      fake.requests.length = 0;
      fake.google.tokens = new Set([GOOGLE_TOKEN]);
      fake.google.calendars.clear();
      fake.google.pageSize = 250;
      fake.microsoft.tokens = new Set([MICROSOFT_TOKEN]);
      fake.microsoft.calendars.clear();
      fake.microsoft.pageSize = 250;
      fake.microsoft.paging = '$skiptoken';
      fake.microsoft.nextLink = null;
      fake.microsoft.repeatCancelled = false;
      fake.microsoft.unreadableCreate = false;
      fake.fail = {};
      fake.onRequest = null;
    },
    async close() {
      // The gate there was before, not none: the isolation suite's world has a fake Graph API behind
      // its own, and the cases after a calendar's still use it.
      setEgressForTests(before);
      await fake.harness.server.close();
    },
  };
  const before = egress();
  const hosts = [GOOGLE_CALENDAR_HOST, MICROSOFT_GRAPH_HOST];
  fake.harness = await startHarness(hosts, async (req) => {
    const graph = req.headers.host === MICROSOFT_GRAPH_HOST;
    const at = graph ? graphOp(req) : googleOp(req);
    fake.requests.push({ op: at.op, req });
    await fake.onRequest?.(at.op);
    const failed = fake.fail[at.op];
    if (failed !== undefined) return failure(failed, `Failed for ${at.calendarId}`);
    return graph ? graphAnswer(fake, req, at) : googleAnswer(fake, req, at);
  });
  const { port } = fake.harness.server;
  setEgressForTests(
    createTestEgress({
      resolve: Object.fromEntries(hosts.map((h) => [h, ['127.0.0.1']])),
      allowAddresses: ['127.0.0.1'],
      connect: Object.fromEntries(hosts.map((h) => [h, { address: '127.0.0.1', port }])),
    }),
  );
  return fake;
}

/** Adds a signed-in connection of the tenant with the test tokens; its id. */
async function addConnection(
  db: TenantDb,
  actor: Actor,
  connector: { key: string; name: string; scope: string; refreshToken: string },
  accessToken: string,
): Promise<string> {
  const id = newId();
  await createConnection(
    db,
    actor,
    {
      id,
      key: `cal_${id.replaceAll('-', '').slice(-12)}`,
      name: connector.name,
      connector: connector.key,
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
      refreshToken: connector.refreshToken,
      expiresAt: new Date(Date.now() + 3_600_000),
      scopes: [connector.scope],
    },
  });
  return id;
}

export const addGoogleConnection = (
  db: TenantDb,
  actor: Actor,
  accessToken = GOOGLE_TOKEN,
): Promise<string> =>
  addConnection(
    db,
    actor,
    {
      key: 'google_calendar',
      name: 'Google Calendar',
      scope: 'https://www.googleapis.com/auth/calendar.events',
      refreshToken: GOOGLE_REFRESH_TOKEN,
    },
    accessToken,
  );

export const addMicrosoftConnection = (
  db: TenantDb,
  actor: Actor,
  accessToken = MICROSOFT_TOKEN,
): Promise<string> =>
  addConnection(
    db,
    actor,
    {
      key: 'microsoft_calendar',
      name: 'Microsoft Outlook Calendar',
      scope: 'Calendars.ReadWrite',
      refreshToken: MICROSOFT_REFRESH_TOKEN,
    },
    accessToken,
  );
