// The google_calendar connector and its provider (TSCH2S02; autobuild/SPEC.md Q37.50, Q37.55)
// against the fake of `calendar-fake.ts` behind the real gate: calendars, busy times over pages,
// events made once per booking and deleted once, the inputs that try to leave their place in the
// request, the codes of failures, and no title, address or token left anywhere. The fake answers
// every event whole, titles and guests included.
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
import { googleEventId } from '@erp/scheduling';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ConnectorInputError,
  callConnector,
  GOOGLE_CALENDAR_HOST,
  getConnector,
  googleCalendar,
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
  addGoogleConnection,
  CALENDAR_FEATURES,
  type CalendarFake,
  type FakeGoogleEvent,
  GOOGLE_REFRESH_TOKEN,
  GOOGLE_TOKEN,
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

const CALENDAR = 'planted.owner@acme-calendar.test';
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
let google: CalendarProvider;
/** Every answer and error of the file; searched at the end. */
const seen: string[] = [];

beforeAll(async () => {
  fake = await startCalendarFake();
  const owner = `${unique('o')}@example.test`;
  const tenant = await seedTenant({
    subdomain: unique('gcal'),
    plan: unique('plan'),
    users: [owner],
  });
  tenantId = tenant.tenantId;
  db = getTenantDb(tenantId);
  actor = { userId: tenant.users[owner] ?? null, staffId: null, requestId: 'google-calendar-test' };
  connectionId = await addGoogleConnection(db, actor);
  const provider = calendarProvider('google_calendar');
  if (provider === undefined) throw new Error('no google_calendar provider');
  google = provider;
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

const timed = (over: Partial<FakeGoogleEvent> = {}): FakeGoogleEvent => ({
  id: `7k${newId().replaceAll('-', '')}`,
  status: 'confirmed',
  start: { dateTime: '2026-11-13T15:00:00-05:00', timeZone: 'America/New_York' },
  end: { dateTime: '2026-11-13T16:00:00-05:00', timeZone: 'America/New_York' },
  summary: TITLE,
  description: TITLE,
  location: PLACE,
  attendees: [
    { email: CALENDAR, self: true, responseStatus: 'accepted' },
    { email: GUEST, displayName: TITLE, responseStatus: 'accepted' },
  ],
  ...over,
});
const addCalendar = (id = CALENDAR, events: FakeGoogleEvent[] = []) => {
  fake.google.calendars.set(id, { summary: 'Main', accessRole: 'owner', events });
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
/** The time of the booking whose event is `id`, as the job reads it from the tenant's holds. */
const bookedAt = (id: string, start: string, end: string) =>
  new Map([[id, { start: Date.parse(start), end: Date.parse(end) }]]);
const ops = () => fake.requests.map((r) => r.op);
const sent = (n = 0) => {
  const got = fake.requests[n]?.req;
  if (got === undefined) throw new Error('nothing was sent');
  return got;
};

describe('google_calendar: registration and sign-in', () => {
  it('is registered with its fixed hosts, two scopes and no secret of its own', () => {
    expect(getConnector('google_calendar')).toBe(googleCalendar);
    expect(googleCalendar.feature).toBe('schedule.calendars');
    expect(googleCalendar.hosts).toEqual({
      fixed: ['www.googleapis.com', 'oauth2.googleapis.com', 'accounts.google.com'],
    });
    expect(googleCalendar.secrets).toEqual([]);
    expect(googleCalendar.oauth).toMatchObject({
      flow: 'code',
      scopes: [
        'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
        'https://www.googleapis.com/auth/calendar.events',
      ],
      extraParams: { access_type: 'offline', prompt: 'consent' },
    });
    expect(calendarProvider('calendly')).toBeUndefined();
  });

  it('the sign-in is refused without the two variables and goes to Google with them', async () => {
    const start = () =>
      startOAuthFlow(db, actor, {
        connectionId,
        userId: actor.userId as string,
        features: CALENDAR_FEATURES,
      });
    vi.stubEnv('OAUTH_GOOGLE_CLIENT_ID', '');
    vi.stubEnv('OAUTH_GOOGLE_CLIENT_SECRET', '');
    await expect(start()).rejects.toMatchObject({
      issues: [expect.objectContaining({ code: 'oauth_not_configured' })],
    });
    vi.stubEnv('OAUTH_GOOGLE_CLIENT_ID', 'client-1');
    vi.stubEnv('OAUTH_GOOGLE_CLIENT_SECRET', 'secret-1');
    const url = new URL((await start()).url);
    expect(`${url.origin}${url.pathname}`).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.href).not.toContain('secret-1');
  });
});

describe('google_calendar: calendars and busy times', () => {
  it('maps the calendars; one that may only be read is not writable', async () => {
    fake.google.calendars.set(CALENDAR, {
      summary: 'Main',
      primary: true,
      accessRole: 'owner',
      timeZone: 'America/Chicago',
      events: [],
    });
    fake.google.calendars.set('team@group.calendar.google.com', {
      summary: 'Team',
      accessRole: 'reader',
      events: [],
    });
    fake.google.calendars.set('shared@group.calendar.google.com', {
      summary: 'Shared',
      accessRole: 'writerWithoutPrivateAccess',
      events: [],
    });
    // Not through `call`: a calendar's id and name are what this answer is for.
    const list = await google.listCalendars(
      calendarCall(db, actor, { connectionId, features: CALENDAR_FEATURES }),
    );
    expect(list).toEqual([
      { id: CALENDAR, name: 'Main', primary: true, canWrite: true, timeZone: 'America/Chicago' },
      {
        id: 'team@group.calendar.google.com',
        name: 'Team',
        primary: false,
        canWrite: false,
        timeZone: null,
      },
      {
        id: 'shared@group.calendar.google.com',
        name: 'Shared',
        primary: false,
        canWrite: true,
        timeZone: null,
      },
    ]);
    expect(sent().query).toEqual({
      minAccessRole: 'reader',
      maxResults: '250',
      fields: 'items(id,summary,primary,accessRole,timeZone)',
    });
  });

  it("reads two pages without the platform's own events, asking only for the needed fields", async () => {
    const id = googleEventId(newId());
    addCalendar(CALENDAR, [
      timed(),
      timed({ id }),
      timed({ status: 'tentative' }),
      timed({ start: { date: '2026-11-16' }, end: { date: '2026-11-17' } }),
      timed({ status: 'cancelled' }),
    ]);
    fake.google.pageSize = 2;
    const bookings = bookedAt(id, '2026-11-13T20:00:00Z', '2026-11-13T21:00:00Z');
    const events = await google.busyEvents(call, {
      calendarId: CALENDAR,
      from: FROM,
      to: TO,
      bookings,
    });
    const at = { start: '2026-11-13T15:00:00-05:00', end: '2026-11-13T16:00:00-05:00' };
    expect(events).toEqual<CalendarEvent[]>([
      { allDay: false, ...at, status: 'busy' },
      { allDay: false, ...at, status: 'tentative' },
      { allDay: true, startDate: '2026-11-16', endDate: '2026-11-17', status: 'busy' },
    ]);
    expect(ops()).toEqual(['free_busy', 'free_busy']);
    const first = {
      ...SPAN,
      singleEvents: 'true',
      showDeleted: 'false',
      maxResults: '2500',
      fields:
        'items(id,status,transparency,eventType,start,end,attendees(self,responseStatus)),nextPageToken',
    };
    expect(sent(0).query).toEqual(first);
    // The fake's token holds `&showDeleted=true#`: still one value, no other parameter changed.
    expect(sent(1).query).toEqual({ ...first, pageToken: expect.stringMatching(/^next=2&show/) });
  });

  it('more pages than it reads is an error, never a shorter list', async () => {
    addCalendar(
      CALENDAR,
      Array.from({ length: 21 }, () => timed()),
    );
    fake.google.pageSize = 1;
    await expect(
      google.busyEvents(call, { calendarId: CALENDAR, from: FROM, to: TO }),
    ).rejects.toMatchObject({ code: 'schedule_calendar_too_many_events', transient: false });
    expect(fake.requests).toHaveLength(20);
  });

  it('an answer that is not in the documented shape is refused, never read as no events', () => {
    const op = googleCalendar.operations.find((o) => o.key === 'free_busy');
    const read = (body: string) => () =>
      op?.read({
        status: 200,
        headers: {},
        body: new TextEncoder().encode(body),
        ms: 1,
        call: { method: 'GET', host: GOOGLE_CALENDAR_HOST, path: '/' },
      });
    expect(read('{}')()).toEqual({ events: [], nextPageToken: null });
    for (const body of ['<html></html>', '[]', 'null', '{"items":{}}', '{"items":[{"start":1}]}']) {
      expect(read(body), body).toThrow(ConnectorInputError);
    }
  });

  it('the caller gets a refused answer as a code, not transient', async () => {
    addCalendar(CALENDAR, [timed({ transparency: 5 as never })]);
    const refused = await google
      .busyEvents(call, { calendarId: CALENDAR, from: FROM, to: TO })
      .catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(CalendarCallError);
    expect(refused).toMatchObject({ code: 'invalid_answer', transient: false });
  });
});

describe('google_calendar: events of bookings', () => {
  it('a repeated create answers the same id, with one event at the calendar', async () => {
    const events = addCalendar();
    const bookingId = newId();
    const input = { calendarId: CALENDAR, bookingId, event: draft };
    const first = await google.createEvent(call, input);
    const second = await google.createEvent(call, input);
    expect(first).toEqual({ id: googleEventId(bookingId) });
    expect(second).toEqual(first);
    expect(events).toHaveLength(1);
    expect(ops()).toEqual(['create_event', 'create_event', 'get_event']);
    expect(sent().query).toEqual({ sendUpdates: 'none', fields: 'id,status' });
    // No guests; a placeholder in a booking's text stays text.
    expect(JSON.parse(sent().body)).toEqual({
      id: googleEventId(bookingId),
      summary: TITLE,
      description: `${TITLE} {{secret:oauthAccessToken}}`,
      start: { dateTime: '2026-11-13T15:00:00.000Z', timeZone: 'America/Chicago' },
      end: { dateTime: '2026-11-13T16:00:00.000Z', timeZone: 'America/Chicago' },
      extendedProperties: { private: { hsrbBookingId: bookingId } },
      reminders: { useDefault: true },
    });
    // Read back, it blocks nothing: the booking's hold does.
    const bookings = bookedAt(first.id, '2026-11-13T15:00:00Z', '2026-11-13T16:00:00Z');
    expect(
      await google.busyEvents(call, { calendarId: CALENDAR, from: FROM, to: TO, bookings }),
    ).toEqual([]);
  });

  it('a create whose event someone deleted is refused for good', async () => {
    const events = addCalendar();
    const input = { calendarId: CALENDAR, bookingId: newId(), event: draft };
    const { id } = await google.createEvent(call, input);
    await google.deleteEvent(call, { calendarId: CALENDAR, eventId: id });
    await expect(google.createEvent(call, input)).rejects.toMatchObject({
      code: 'schedule_calendar_event_deleted',
      transient: false,
    });
    expect(events).toHaveLength(1);
  });

  it('the delete of an event that is gone or was never there is done', async () => {
    const events = addCalendar();
    const { id } = await google.createEvent(call, {
      calendarId: CALENDAR,
      bookingId: newId(),
      event: { ...draft, location: PLACE },
    });
    const target = { calendarId: CALENDAR, eventId: id };
    await google.deleteEvent(call, target);
    expect(events[0]).toMatchObject({ status: 'cancelled', location: PLACE });
    await google.deleteEvent(call, target); // 410
    await google.deleteEvent(call, { calendarId: CALENDAR, eventId: googleEventId(newId()) }); // 404
    expect(ops().slice(1)).toEqual(['delete_event', 'delete_event', 'delete_event']);
    expect(sent(1).query).toEqual({ sendUpdates: 'none' });
    fake.fail.delete_event = 403;
    await expect(google.deleteEvent(call, target)).rejects.toMatchObject({ code: 'http_403' });
  });
});

describe('google_calendar: the call boundary', () => {
  const build = (operation: string, input: JsonObject) => () => {
    const op = googleCalendar.operations.find((o) => o.key === operation);
    if (op === undefined) throw new Error(`no operation ${operation}`);
    return op.build({ host: GOOGLE_CALENDAR_HOST, settings: {} }, input);
  };

  it('a calendar id is one encoded segment on the fixed host, whatever it holds', async () => {
    const ids = [
      'a/b',
      '../../../users/me/calendarList',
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
        await google.busyEvents(call, { calendarId: id, from: FROM, to: TO }),
        id,
      ).toHaveLength(1);
      expect(sent().path).toBe(`/calendar/v3/calendars/${encodeURIComponent(id)}/events`);
      expect(sent().headers.host).toBe(GOOGLE_CALENDAR_HOST);
      expect(sent().query.alt).toBeUndefined();
    }
  });

  it('refuses ids and tokens out of bounds before anything is sent', async () => {
    const full = { calendarId: CALENDAR, ...SPAN };
    for (const calendarId of ['', '.', '..', 'x'.repeat(501), '\ud800', 5, null]) {
      expect(build('free_busy', { ...full, calendarId }), String(calendarId)).toThrow(
        ConnectorInputError,
      );
    }
    expect(build('free_busy', { ...full, calendarId: 'x'.repeat(500) })).not.toThrow();
    expect(build('free_busy', { ...full, pageToken: 'x'.repeat(2049) })).toThrow(
      ConnectorInputError,
    );
    for (const eventId of ['', '..', 'x'.repeat(1025)]) {
      expect(build('get_event', { calendarId: CALENDAR, eventId })).toThrow(ConnectorInputError);
      expect(build('delete_event', { calendarId: CALENDAR, eventId })).toThrow(ConnectorInputError);
    }
    await expect(call('free_busy', { ...full, calendarId: 'x'.repeat(501) })).rejects.toMatchObject(
      { code: 'invalid_input', transient: false },
    );
    expect(fake.requests).toHaveLength(0);
  });

  it('a page token with &x= is encoded, not a new parameter', async () => {
    addCalendar();
    const pageToken = `${'t'.repeat(2030)}&x=1&timeMin=0#`;
    await expect(
      call('free_busy', { calendarId: CALENDAR, ...SPAN, pageToken }),
    ).rejects.toMatchObject({ code: 'http_400' });
    expect(sent().query).toMatchObject({ pageToken, timeMin: SPAN.timeMin });
    expect(sent().query.x).toBeUndefined();
  });

  it('refuses times, zones, texts and booking ids that are not what they should be', () => {
    const full = {
      calendarId: CALENDAR,
      bookingId: newId(),
      title: 'T',
      description: '',
      start: '2026-11-13T15:00:00Z',
      end: '2026-11-13T16:00:00Z',
      timeZone: 'America/Chicago',
    };
    expect(build('create_event', full)).not.toThrow();
    const wrong: JsonObject[] = [
      { start: '2026-11-13T15:00:00' }, // no offset
      { start: 'Friday' },
      { start: '2026-02-30T15:00:00Z' }, // no such day: never 2 March
      { end: '2026-11-31T15:00:00-05:00' },
      { end: full.start },
      { timeZone: 'Mars/Base' },
      { title: '' },
      { title: 'x'.repeat(1025) },
      { description: 'x'.repeat(8193) },
      { location: 'x'.repeat(1025) },
      { bookingId: 'x' },
    ];
    for (const over of wrong) {
      expect(build('create_event', { ...full, ...over }), JSON.stringify(over)).toThrow(
        ConnectorInputError,
      );
    }
    expect(build('free_busy', { calendarId: CALENDAR, ...SPAN, timeMax: SPAN.timeMin })).toThrow(
      ConnectorInputError,
    );
  });

  it('a 401 is not transient, a 503 and a 429 are; without a feature nothing is sent', async () => {
    addCalendar();
    const target = { calendarId: CALENDAR, from: FROM, to: TO };
    fake.google.tokens.clear();
    const refused = await google.busyEvents(call, target).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(CalendarCallError);
    expect(refused).toMatchObject({ code: 'http_401', transient: false });
    for (const status of [503, 429]) {
      fake.fail.free_busy = status;
      await expect(google.busyEvents(call, target)).rejects.toMatchObject({
        code: `http_${status}`,
        transient: true,
      });
    }
    fake.requests.length = 0;
    for (const missing of CALENDAR_FEATURES) {
      const features = CALENDAR_FEATURES.filter((f) => f !== missing);
      await expect(
        google.busyEvents(calendarCall(db, actor, { connectionId, features }), target),
      ).rejects.toMatchObject({ code: 'connector_off', transient: false });
    }
    expect(fake.requests).toHaveLength(0);
  });

  it('a workflow caller gets the same bounds and no text of an event', async () => {
    addCalendar(CALENDAR, [timed()]);
    const res = await callConnector(db, actor, {
      connectionId,
      operation: 'free_busy',
      input: { calendarId: CALENDAR, ...SPAN, host: 'evil.example.com', headers: { a: 'b' } },
      source: 'workflow',
      features: CALENDAR_FEATURES,
    });
    expect(res).toMatchObject({ ok: true, output: { events: [{ own: false }] } });
    expect(sent().headers.host).toBe(GOOGLE_CALENDAR_HOST);
    expect(sent().headers.a).toBeUndefined();
  });
});

describe('google_calendar: nothing is left behind', () => {
  it('the token goes only in the authorization header; no title, address or token is kept', async () => {
    const events = addCalendar(CALENDAR, [timed()]);
    const input = { calendarId: CALENDAR, bookingId: newId(), event: { ...draft, title: TITLE } };
    await google.busyEvents(call, { calendarId: CALENDAR, from: FROM, to: TO });
    const { id } = await google.createEvent(call, input);
    await google.createEvent(call, input);
    await google.deleteEvent(call, { calendarId: CALENDAR, eventId: id });
    fake.fail = { free_busy: 503, create_event: 400, get_event: 404, delete_event: 500 };
    const failing = [
      google.busyEvents(call, { calendarId: CALENDAR, from: FROM, to: TO }),
      google.createEvent(call, input),
      google.deleteEvent(call, { calendarId: CALENDAR, eventId: id }),
    ];
    for (const run of await Promise.allSettled(failing)) expect(run.status).toBe('rejected');
    expect(events).toHaveLength(2);

    const tokens = [
      ...formsOf('access token', GOOGLE_TOKEN),
      ...formsOf('refresh token', GOOGLE_REFRESH_TOKEN),
    ];
    for (const { req } of fake.requests) {
      const { authorization, ...headers } = req.headers;
      expect(authorization).toBe(`Bearer ${GOOGLE_TOKEN}`);
      const rest = JSON.stringify({ url: req.url, headers, body: req.body });
      expect(foundIn(rest, tokens)).toEqual([]);
    }

    const texts = [TITLE, GUEST, PLACE, CALENDAR].flatMap((text) => formsOf(text, text));
    // The source of the last test but one is `workflow`, whose record keeps the calendar's id.
    const calls = await asMigrator<{ source: string; path: string }>(
      tenantId,
      `select * from tenant.connector_calls where connection_id = $1::uuid and source = 'schedule'`,
      [connectionId],
    );
    expect(calls.length).toBeGreaterThan(7);
    expect(calls.map((c) => c.path)).toContain('/calendar/v3/calendars/[secret]/events');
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
