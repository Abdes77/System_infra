// The microsoft_calendar connector and its provider (TSCH2S03; autobuild/SPEC.md Q37.50, Q37.55)
// against the fake of `calendar-fake.ts` behind the real gate: the cases of
// `google-calendar.test.ts` for Microsoft Graph. A next page is followed by its token only, on the
// fixed host; a repeated create follows the three repeat rules; no title, address or token is left
// anywhere. The fake answers every event whole, titles and guests included.
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  getTenantDb,
  type JsonObject,
  OUTBOX_SOURCE,
  type TenantDb,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { CalendarEvent } from '@erp/scheduling';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ConnectorInputError,
  getConnector,
  MICROSOFT_BOOKING_PROPERTY,
  MICROSOFT_GRAPH_HOST,
  microsoftCalendar,
  startOAuthFlow,
} from '../../src/connectors/index.ts';
import {
  CalendarCallError,
  type CalendarProvider,
  calendarCall,
  calendarProvider,
} from '../../src/schedule/calendars/provider.ts';
import { seedTenant } from '../../src/testing.ts';
import { formsOf, foundIn } from '../connectors/needles.ts';
import {
  addMicrosoftConnection,
  CALENDAR_FEATURES,
  type CalendarFake,
  type FakeGraphEvent,
  GRAPH_DEFAULT_ID,
  graphSkipToken,
  MICROSOFT_REFRESH_TOKEN,
  MICROSOFT_TOKEN,
  startCalendarFake,
} from './calendar-fake.ts';
import { asMigrator, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const CALENDAR = 'AAMkPlanted-calendar_1=';
const OWNER = 'planted.owner@acme-calendar.test';
const TITLE = 'Planted title: visit Pat Lee';
const GUEST = 'planted.guest@acme-guest.test';
const PLACE = 'Planted Street 7';
const FROM = new Date('2026-11-12T00:00:00Z');
const TO = new Date('2026-11-26T00:00:00Z');
const SPAN = { timeMin: FROM.toISOString(), timeMax: TO.toISOString() };

let fake: CalendarFake;
let tenantId: string;
let db: TenantDb;
let actor: Actor;
let connectionId: string;
let microsoft: CalendarProvider;
/** Every answer and error of the file; searched at the end. */
const seen: string[] = [];

beforeAll(async () => {
  fake = await startCalendarFake();
  const owner = `${unique('o')}@example.test`;
  const tenant = await seedTenant({
    subdomain: unique('mcal'),
    plan: unique('plan'),
    users: [owner],
  });
  tenantId = tenant.tenantId;
  db = getTenantDb(tenantId);
  actor = { userId: tenant.users[owner] ?? null, staffId: null, requestId: 'ms-calendar-test' };
  connectionId = await addMicrosoftConnection(db, actor);
  const provider = calendarProvider('microsoft_calendar');
  if (provider === undefined) throw new Error('no microsoft_calendar provider');
  microsoft = provider;
}, 60_000);
afterAll(() => fake.close());
beforeEach(() => fake.reset());
afterEach(() => vi.unstubAllEnvs());

/** The bound call of the connection, every answer and error kept for the search at the end. */
const call = async (operation: string, input: JsonObject) => {
  try {
    const answer = await calendarCall(db, actor, { connectionId, features: CALENDAR_FEATURES })(
      operation,
      input,
    );
    seen.push(JSON.stringify(answer));
    return answer;
  } catch (error) {
    const e = error as Error;
    seen.push(`${e.name} ${e.message} ${e.stack} ${JSON.stringify(e)}`);
    throw error;
  }
};

const at = (hour: number) => ({ dateTime: `2026-11-13T${hour}:00:00.0000000`, timeZone: 'UTC' });
const timed = (over: Partial<FakeGraphEvent> = {}): FakeGraphEvent => ({
  id: `AAMk${newId()}=`,
  showAs: 'busy',
  isAllDay: false,
  isCancelled: false,
  start: at(15),
  end: at(16),
  subject: TITLE,
  body: { contentType: 'text', content: TITLE },
  location: { displayName: PLACE },
  attendees: [{ emailAddress: { address: GUEST, name: TITLE } }],
  ...over,
});
const own = () => ({
  singleValueExtendedProperties: [{ id: MICROSOFT_BOOKING_PROPERTY, value: newId() }],
});
const addCalendar = (id = CALENDAR, events: FakeGraphEvent[] = []) => {
  fake.microsoft.calendars.set(id, { name: 'Main', canEdit: true, events });
  return events;
};
const draft = {
  title: TITLE,
  description: `${TITLE} {{secret:oauthAccessToken}}`,
  location: null,
  start: new Date('2026-11-13T15:00:00Z'),
  end: new Date('2026-11-13T16:00:00Z'),
  timeZone: 'America/Chicago',
};
const target = { calendarId: CALENDAR, from: FROM, to: TO };
const times = { start: '2026-11-13T15:00:00.000Z', end: '2026-11-13T16:00:00.000Z' };
/** The time of the booking whose event is `id`, as the job reads it from the tenant's holds. */
const bookedAt = (id: string) =>
  new Map([[id, { start: Date.parse(times.start), end: Date.parse(times.end) }]]);
const busy = (bookings: ReturnType<typeof bookedAt> = new Map()) =>
  microsoft.busyEvents(call, { ...target, bookings });
const ops = () => fake.requests.map((r) => r.op);
const sent = (n = 0) => {
  const got = fake.requests[n]?.req;
  if (got === undefined) throw new Error('nothing was sent');
  return got;
};

describe('microsoft_calendar: registration and sign-in', () => {
  it('is registered with its fixed hosts, two scopes and no secret of its own', () => {
    expect(getConnector('microsoft_calendar')).toBe(microsoftCalendar);
    expect(microsoftCalendar.feature).toBe('schedule.calendars');
    expect(microsoftCalendar.hosts).toEqual({
      fixed: ['graph.microsoft.com', 'login.microsoftonline.com'],
    });
    expect(microsoftCalendar.secrets).toEqual([]);
    expect(microsoftCalendar.oauth).toMatchObject({
      flow: 'code',
      scopes: ['offline_access', 'Calendars.ReadWrite'],
      clientAuth: 'body',
      extraParams: { prompt: 'select_account' },
    });
    expect(microsoftCalendar.oauth?.revokeUrl).toBeUndefined();
  });

  it('the sign-in is refused without the two variables and goes to Microsoft with them', async () => {
    const start = () =>
      startOAuthFlow(db, actor, {
        connectionId,
        userId: actor.userId as string,
        features: CALENDAR_FEATURES,
      });
    vi.stubEnv('OAUTH_MICROSOFT_CLIENT_ID', '');
    vi.stubEnv('OAUTH_MICROSOFT_CLIENT_SECRET', '');
    await expect(start()).rejects.toMatchObject({
      issues: [expect.objectContaining({ code: 'oauth_not_configured' })],
    });
    vi.stubEnv('OAUTH_MICROSOFT_CLIENT_ID', 'client-1');
    vi.stubEnv('OAUTH_MICROSOFT_CLIENT_SECRET', 'secret-1');
    const url = new URL((await start()).url);
    expect(`${url.origin}${url.pathname}`).toBe(
      'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    );
    expect(url.searchParams.get('prompt')).toBe('select_account');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.href).not.toContain('secret-1');
  });
});

describe('microsoft_calendar: calendars and busy times', () => {
  it('maps the calendars; the default one is `default`, a read-only one not writable', async () => {
    fake.microsoft.calendars.set('default', {
      name: 'Calendar',
      isDefaultCalendar: true,
      canEdit: true,
      events: [],
    });
    fake.microsoft.calendars.set('AAMkTeam=', { name: 'Team', canEdit: false, events: [] });
    const list = await microsoft.listCalendars(call);
    expect(list).toEqual([
      { id: 'default', name: 'Calendar', primary: true, canWrite: true, timeZone: null },
      { id: 'AAMkTeam=', name: 'Team', primary: false, canWrite: false, timeZone: null },
    ]);
    expect(JSON.stringify(list)).not.toContain(GRAPH_DEFAULT_ID);
    expect(sent().query).toEqual({ $select: 'id,name,isDefaultCalendar,canEdit', $top: '100' });
  });

  it("reads two pages by the skip token on the fixed host, without the platform's own", async () => {
    const mine = timed(own());
    addCalendar(CALENDAR, [
      timed(),
      mine,
      timed({ showAs: 'tentative' }),
      timed({
        isAllDay: true,
        start: { dateTime: '2026-11-16T00:00:00.0000000', timeZone: 'UTC' },
        end: { dateTime: '2026-11-17T00:00:00.0000000', timeZone: 'UTC' },
      }),
      timed({ isCancelled: true }),
    ]);
    fake.microsoft.pageSize = 2;
    expect(await busy(bookedAt(mine.id))).toEqual<CalendarEvent[]>([
      { allDay: false, ...times, status: 'busy' },
      { allDay: false, ...times, status: 'tentative' },
      { allDay: true, startDate: '2026-11-16', endDate: '2026-11-17', status: 'busy' },
    ]);
    expect(ops()).toEqual(['free_busy', 'free_busy', 'free_busy']);
    const first = {
      startDateTime: SPAN.timeMin,
      endDateTime: SPAN.timeMax,
      $select: 'showAs,isAllDay,isCancelled,start,end,responseStatus',
      $expand: `singleValueExtendedProperties($filter=id eq '${MICROSOFT_BOOKING_PROPERTY}')`,
      $top: '1000',
    };
    expect(sent(0).query).toEqual(first);
    expect(sent(0).url).not.toContain('+');
    expect(sent(0).headers.prefer).toBe('outlook.timezone="UTC"');
    // The token holds `&`, `#` and `?`: still one value, no other parameter changed.
    expect(sent(1).query).toEqual({ ...first, $skiptoken: graphSkipToken(2) });
    expect(sent(1).path).toBe(sent(0).path);
    expect(sent(1).headers.host).toBe(MICROSOFT_GRAPH_HOST);
  });

  it('follows a next page named with $skip as well', async () => {
    addCalendar(CALENDAR, [timed(), timed()]);
    fake.microsoft.pageSize = 1;
    fake.microsoft.paging = '$skip';
    expect(await busy()).toHaveLength(2);
    expect(sent(1).query.$skip).toBe('1');
    expect(sent(1).query.$skiptoken).toBeUndefined();
  });

  it('a next link elsewhere, or without a paging value, is refused and calls nothing more', async () => {
    addCalendar(CALENDAR, [timed()]);
    const path = '/v1.0/me/calendarView?$skiptoken=a';
    for (const link of [
      `https://graph.microsoft.com.evil.example${path}`,
      `https://evil.example${path}`,
      `http://graph.microsoft.com${path}`,
      `https://graph.microsoft.com:8443${path}`,
      `https://graph.microsoft.com@evil.example${path}`,
      `https://user@graph.microsoft.com${path}`,
      'https://graph.microsoft.com/v1.0/me/calendarView?page=2',
      'https://graph.microsoft.com/v1.0/me/calendarView?$skip=1%26x=1',
      'not a url',
    ]) {
      fake.requests.length = 0;
      fake.microsoft.nextLink = link;
      const refused = await busy().catch((e: unknown) => e);
      expect(refused, link).toBeInstanceOf(CalendarCallError);
      expect(refused, link).toMatchObject({ code: 'invalid_answer', transient: false });
      expect(fake.requests, link).toHaveLength(1);
    }
  });

  it('an all-day event shifted into UTC is never read a day short', async () => {
    const shifted = (from: string, to: string) =>
      timed({ isAllDay: true, start: { dateTime: from }, end: { dateTime: to } });
    addCalendar(CALENDAR, [
      shifted('2026-11-16T06:00:00.0000000', '2026-11-17T06:00:00.0000000'), // Chicago
      shifted('2026-11-15T23:00:00.0000000', '2026-11-16T23:00:00.0000000'), // Berlin
      shifted('2026-11-15T11:00:00.0000000', '2026-11-16T11:00:00.0000000'), // Auckland, +13
    ]);
    const days = (await busy()).map((e) => (e.allDay ? [e.startDate, e.endDate] : null));
    expect(days).toEqual([
      ['2026-11-16', '2026-11-17'],
      ['2026-11-16', '2026-11-17'],
      // One day more than the event's, never one fewer.
      ['2026-11-15', '2026-11-17'],
    ]);
  });

  it('more pages than it reads is an error, never a shorter list', async () => {
    addCalendar(
      CALENDAR,
      Array.from({ length: 21 }, () => timed()),
    );
    fake.microsoft.pageSize = 1;
    await expect(busy()).rejects.toMatchObject({ code: 'schedule_calendar_too_many_events' });
    expect(fake.requests).toHaveLength(20);
  });

  it('an answer that is not in the documented shape is refused, never read as no events', () => {
    const op = microsoftCalendar.operations.find((o) => o.key === 'free_busy');
    const read = (body: string) => () =>
      op?.read({
        status: 200,
        headers: {},
        body: new TextEncoder().encode(body),
        ms: 1,
        call: { method: 'GET', host: MICROSOFT_GRAPH_HOST, path: '/' },
      });
    expect(read('{"value":[]}')()).toEqual({ events: [], nextPageToken: null });
    const event = (dateTime: string) =>
      JSON.stringify({ value: [{ start: { dateTime }, end: { dateTime } }] });
    for (const body of [
      '<html></html>',
      '{}',
      '[]',
      '{"value":{}}',
      '{"value":[{"start":1}]}',
      event('tomorrow'),
      event('2026-13-40T00:00:00'),
    ]) {
      expect(read(body), body).toThrow(ConnectorInputError);
    }
  });
});

describe('microsoft_calendar: events of bookings', () => {
  it('a repeated create answers the same id, with one event at the calendar', async () => {
    const events = addCalendar();
    const bookingId = newId();
    const input = { calendarId: CALENDAR, bookingId, event: draft };
    const first = await microsoft.createEvent(call, input);
    expect(await microsoft.createEvent(call, input)).toEqual(first);
    expect(first).toEqual({ id: events[0]?.id });
    expect(events).toHaveLength(1);
    expect(ops()).toEqual(['create_event', 'create_event']);
    // No guests; a placeholder in a booking's text stays text.
    expect(JSON.parse(sent().body)).toEqual({
      subject: TITLE,
      body: { contentType: 'text', content: `${TITLE} {{secret:oauthAccessToken}}` },
      start: { dateTime: '2026-11-13T15:00:00', timeZone: 'UTC' },
      end: { dateTime: '2026-11-13T16:00:00', timeZone: 'UTC' },
      transactionId: bookingId,
      singleValueExtendedProperties: [{ id: MICROSOFT_BOOKING_PROPERTY, value: bookingId }],
      isReminderOn: true,
      allowNewTimeProposals: false,
    });
    // Read back, it blocks nothing: the booking's hold does.
    expect(await busy(bookedAt(first.id))).toEqual([]);
  });

  it('a repeat answered with a cancelled event is refused for good', async () => {
    addCalendar();
    const input = { calendarId: CALENDAR, bookingId: newId(), event: draft };
    const { id } = await microsoft.createEvent(call, input);
    fake.microsoft.repeatCancelled = true;
    await expect(microsoft.createEvent(call, input)).rejects.toMatchObject({
      code: 'schedule_calendar_event_deleted',
      transient: false,
    });
    const event = { calendarId: CALENDAR, eventId: id };
    expect(await call('get_event', event)).toEqual({ id, status: 'confirmed' });
    const stored = fake.microsoft.calendars.get(CALENDAR)?.events[0];
    if (stored !== undefined) stored.isCancelled = true;
    expect(await call('get_event', event)).toEqual({ id, status: 'cancelled' });
  });

  it('a create whose answer cannot be read may be repeated, and finds the event it made', async () => {
    const events = addCalendar();
    const input = { calendarId: CALENDAR, bookingId: newId(), event: draft };
    fake.microsoft.unreadableCreate = true;
    await expect(microsoft.createEvent(call, input)).rejects.toMatchObject({
      code: 'invalid_answer',
      transient: true,
    });
    expect(events).toHaveLength(1);
    expect(await microsoft.createEvent(call, input)).toEqual({ id: events[0]?.id });
    expect(events).toHaveLength(1);
  });

  it("after the event was deleted the new one is the booking's event", async () => {
    const events = addCalendar();
    const input = { calendarId: CALENDAR, bookingId: newId(), event: draft };
    const first = await microsoft.createEvent(call, input);
    await microsoft.deleteEvent(call, { calendarId: CALENDAR, eventId: first.id });
    await expect(
      call('get_event', { calendarId: CALENDAR, eventId: first.id }),
    ).rejects.toMatchObject({ code: 'http_404' });
    const second = await microsoft.createEvent(call, input);
    expect(second.id).not.toBe(first.id);
    expect(events.map((e) => e.id)).toEqual([second.id]);
  });

  it('the delete of an event that is gone or was never there is done', async () => {
    const events = addCalendar('default');
    const { id } = await microsoft.createEvent(call, {
      calendarId: 'default',
      bookingId: newId(),
      event: { ...draft, location: PLACE },
    });
    expect(sent().path).toBe('/v1.0/me/calendar/events');
    expect(events[0]?.location).toEqual({ displayName: PLACE });
    const event = { calendarId: 'default', eventId: id };
    await microsoft.deleteEvent(call, event);
    await microsoft.deleteEvent(call, event);
    expect(events).toHaveLength(0);
    fake.fail.delete_event = 410;
    await microsoft.deleteEvent(call, event);
    fake.fail.delete_event = 403;
    await expect(microsoft.deleteEvent(call, event)).rejects.toMatchObject({ code: 'http_403' });
  });
});

describe('microsoft_calendar: the call boundary', () => {
  const build = (operation: string, input: JsonObject) => () => {
    const op = microsoftCalendar.operations.find((o) => o.key === operation);
    if (op === undefined) throw new Error(`no operation ${operation}`);
    return op.build({ host: MICROSOFT_GRAPH_HOST, settings: {} }, input);
  };

  it('a calendar id is one encoded segment on the fixed host, whatever it holds', async () => {
    const ids = [
      'a/b',
      '../../../me/messages',
      'x/../y',
      'a?alt=media',
      'a#b',
      'a%2Fb',
      '%2e%2e',
      '@evil.example.com/x',
      '{{secret:oauthAccessToken}}',
    ];
    for (const id of ids) addCalendar(id, [timed()]);
    for (const id of ids) {
      fake.requests.length = 0;
      expect(
        await microsoft.busyEvents(call, { calendarId: id, from: FROM, to: TO }),
        id,
      ).toHaveLength(1);
      expect(sent().path).toBe(`/v1.0/me/calendars/${encodeURIComponent(id)}/calendarView`);
      expect(sent().headers.host).toBe(MICROSOFT_GRAPH_HOST);
      expect(sent().query.alt).toBeUndefined();
    }
  });

  it('refuses ids, tokens, times and texts out of bounds before anything is sent', async () => {
    const full = { calendarId: CALENDAR, ...SPAN };
    for (const calendarId of ['', '.', '..', 'x'.repeat(501), '\ud800', 5, null]) {
      expect(build('free_busy', { ...full, calendarId }), String(calendarId)).toThrow(
        ConnectorInputError,
      );
    }
    expect(build('free_busy', { ...full, pageToken: 'x'.repeat(2049) })).toThrow(
      ConnectorInputError,
    );
    for (const eventId of ['', '..', 'x'.repeat(1025)]) {
      expect(build('get_event', { calendarId: CALENDAR, eventId })).toThrow(ConnectorInputError);
      expect(build('delete_event', { calendarId: CALENDAR, eventId })).toThrow(ConnectorInputError);
    }
    const event = {
      calendarId: CALENDAR,
      bookingId: newId(),
      title: 'T',
      description: '',
      start: '2026-11-13T15:00:00Z',
      end: '2026-11-13T16:00:00Z',
      timeZone: 'America/Chicago',
    };
    expect(build('create_event', event)).not.toThrow();
    for (const over of [
      { start: '2026-11-13T15:00:00' },
      { end: event.start },
      { timeZone: 'Mars/Base' },
      { title: '' },
      { bookingId: 'x' },
    ]) {
      expect(build('create_event', { ...event, ...over }), JSON.stringify(over)).toThrow(
        ConnectorInputError,
      );
    }
    expect(fake.requests).toHaveLength(0);
  });

  it('a skip token holding & or # reaches Graph as one value', async () => {
    addCalendar();
    const pageToken = 't&startDateTime=0&x=1#y';
    await expect(
      call('free_busy', { calendarId: CALENDAR, ...SPAN, pageToken }),
    ).rejects.toMatchObject({ code: 'http_400' });
    expect(sent().query).toMatchObject({ $skiptoken: pageToken, startDateTime: SPAN.timeMin });
    expect(sent().query.x).toBeUndefined();
  });

  it('a 401 is not transient, a 503 and a 429 are', async () => {
    addCalendar();
    fake.microsoft.tokens.clear();
    const refused = await busy().catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(CalendarCallError);
    expect(refused).toMatchObject({ code: 'http_401', transient: false });
    for (const status of [503, 429]) {
      fake.fail.free_busy = status;
      await expect(busy()).rejects.toMatchObject({ code: `http_${status}`, transient: true });
    }
  });
});

describe('microsoft_calendar: nothing is left behind', () => {
  it('the token goes only in the authorization header; no title, address or token is kept', async () => {
    const events = addCalendar(CALENDAR, [timed()]);
    const input = { calendarId: CALENDAR, bookingId: newId(), event: draft };
    await busy();
    const { id } = await microsoft.createEvent(call, input);
    await microsoft.createEvent(call, input);
    await microsoft.deleteEvent(call, { calendarId: CALENDAR, eventId: id });
    fake.fail = { free_busy: 503, create_event: 400, delete_event: 500 };
    const failing = [
      busy(),
      microsoft.createEvent(call, input),
      microsoft.deleteEvent(call, { calendarId: CALENDAR, eventId: id }),
    ];
    for (const run of await Promise.allSettled(failing)) expect(run.status).toBe('rejected');
    expect(events).toHaveLength(1);

    const tokens = [
      ...formsOf('access token', MICROSOFT_TOKEN),
      ...formsOf('refresh token', MICROSOFT_REFRESH_TOKEN),
    ];
    for (const { req } of fake.requests) {
      const { authorization, ...headers } = req.headers;
      expect(authorization).toBe(`Bearer ${MICROSOFT_TOKEN}`);
      const rest = JSON.stringify({ url: req.url, headers, body: req.body });
      expect(foundIn(rest, tokens)).toEqual([]);
    }

    const texts = [TITLE, GUEST, PLACE, OWNER].flatMap((text) => formsOf(text, text));
    const calls = await asMigrator<object>(
      tenantId,
      'select * from tenant.connector_calls where connection_id = $1::uuid',
      [connectionId],
    );
    expect(calls.length).toBeGreaterThan(7);
    const rows = [
      ...calls,
      ...(await asMigrator<object>(tenantId, `select a.* from ${AUDIT_LOG_SOURCE} a`)),
      ...(await asMigrator<object>(tenantId, `select o.* from ${OUTBOX_SOURCE} o`)),
    ];
    expect(rows.length).toBeGreaterThan(calls.length * 2);
    expect(foundIn(JSON.stringify(rows), [...tokens, ...texts])).toEqual([]);
    expect(seen.length).toBeGreaterThan(20);
    expect(foundIn(seen.join('\n'), [...tokens, ...texts])).toEqual([]);
  });
});
