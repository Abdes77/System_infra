// The procedures `schedule.calendars.*` (TSCH2S06; autobuild/SPEC.md Q37.54, Q37.55), through the
// API against the fake calendars behind the real gate (`schedule/calendar-fake.ts`), once per
// vendor: connect, sign in (the tokens put in with `storeTokens`, as the finish of the flow does),
// list, choose, the job through the queue, slots, a change of the calendar, disconnect. Then who
// may not, what is refused with nothing written, and that no answer, audit row or event holds a
// token, a verifier or a state.
import { AUDIT_LOG_SOURCE, commitChange, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppDeps } from '../../src/app.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import {
  challengeOf,
  googleCalendar,
  microsoftCalendar,
  oauthRedirectUri,
  oauthStateOwner,
  openSecrets,
  type SecretBox,
  stateHash,
  storeTokens,
} from '../../src/connectors/index.ts';
import { bindSchedule } from '../../src/schedule/binding.ts';
import { SCHEDULE_CALENDARS_SYNC_JOB, syncCalendars } from '../../src/schedule/calendars/sync.ts';
import { registerScheduleJobs } from '../../src/schedule/jobs.ts';
import { readScheduleSettings, setScheduleSettings } from '../../src/schedule/settings.ts';
import { testApp } from '../../src/testing.ts';
import { formsOf, foundIn, type Needle } from '../connectors/needles.ts';
import {
  addGoogleConnection,
  addMicrosoftConnection,
  type CalendarFake,
  GOOGLE_REFRESH_TOKEN,
  GOOGLE_TOKEN,
  MICROSOFT_REFRESH_TOKEN,
  MICROSOFT_TOKEN,
  startCalendarFake,
} from '../schedule/calendar-fake.ts';
import { addCalendlyConnection } from '../schedule/calendly-support.ts';
import { actor, asMigrator, testRules } from '../schedule/support.ts';
import { answer, crmWorkspace, type Member, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

interface Link {
  connected: boolean;
  provider: string | null;
  connectionId: string | null;
  calendarId: string | null;
  timeZone: string | null;
  syncedAt: string | null;
  errorCode: string | null;
  signedIn: boolean;
}
interface List extends Link {
  calendars: { id: string; name: string; primary: boolean; canWrite: boolean }[] | null;
}
interface Slot {
  id: string;
  startsAt: string;
  endsAt: string;
}

const NONE: Link = {
  connected: false,
  provider: null,
  connectionId: null,
  calendarId: null,
  timeZone: null,
  syncedAt: null,
  errorCode: null,
  signedIn: false,
};
const FEATURES = ['schedule.core', 'schedule.calendars', 'connectors.core', 'connectors.oauth'];
const PROCEDURES = ['list', 'connect', 'choose', 'disconnect'].map(
  (name) => `schedule.calendars.${name}`,
);

/** One vendor at the fake, with two calendars of the account and one it may only read. */
interface Vendor {
  provider: 'google_calendar' | 'microsoft_calendar';
  one: string;
  two: string;
  readOnly: string;
  zone: string | null;
  token: string;
  refreshToken: string;
  authorize: string;
  add: typeof addGoogleConnection;
  /** The three calendars, empty. */
  open(): void;
  busy(calendarId: string, slot: Slot): void;
  /** The ids of the events that are in a calendar. */
  events(calendarId: string): string[];
}

let fake: CalendarFake;
let ws: Workspace;
let other: Workspace;
let app = testApp();

const google: Vendor = {
  provider: 'google_calendar',
  one: 'one@acme-calendar.test',
  two: 'two@acme-calendar.test',
  readOnly: 'holidays@acme-calendar.test',
  zone: 'America/New_York',
  token: GOOGLE_TOKEN,
  refreshToken: GOOGLE_REFRESH_TOKEN,
  authorize: 'https://accounts.google.com/',
  add: addGoogleConnection,
  open() {
    for (const [id, accessRole] of [
      [google.one, 'owner'],
      [google.two, 'writer'],
      [google.readOnly, 'reader'],
    ] as const) {
      fake.google.calendars.set(id, {
        summary: `Name of ${id}`,
        accessRole,
        timeZone: 'America/New_York',
        ...(id === google.one ? { primary: true } : {}),
        events: [],
      });
    }
  },
  busy: (calendarId, { startsAt, endsAt }) =>
    fake.google.calendars.get(calendarId)?.events.push({
      id: `busy${newId().replaceAll('-', '')}`,
      status: 'confirmed',
      start: { dateTime: startsAt },
      end: { dateTime: endsAt },
    }),
  events: (calendarId) =>
    (fake.google.calendars.get(calendarId)?.events ?? [])
      .filter((e) => e.status !== 'cancelled' && !e.id.startsWith('busy'))
      .map((e) => e.id),
};

const microsoft: Vendor = {
  provider: 'microsoft_calendar',
  one: 'AAMkOne=',
  two: 'AAMkTwo=',
  readOnly: 'AAMkHolidays=',
  zone: null,
  token: MICROSOFT_TOKEN,
  refreshToken: MICROSOFT_REFRESH_TOKEN,
  authorize: 'https://login.microsoftonline.com/',
  add: addMicrosoftConnection,
  open() {
    for (const id of [microsoft.one, microsoft.two, microsoft.readOnly]) {
      fake.microsoft.calendars.set(id, {
        name: `Name of ${id}`,
        canEdit: id !== microsoft.readOnly,
        events: [],
      });
    }
  },
  busy: (calendarId, { startsAt, endsAt }) =>
    fake.microsoft.calendars.get(calendarId)?.events.push({
      id: `busy${newId()}`,
      showAs: 'busy',
      start: { dateTime: startsAt.slice(0, 19), timeZone: 'UTC' },
      end: { dateTime: endsAt.slice(0, 19), timeZone: 'UTC' },
    }),
  events: (calendarId) =>
    (fake.microsoft.calendars.get(calendarId)?.events ?? [])
      .filter((e) => !e.id.startsWith('busy'))
      .map((e) => e.id),
};

/** Every answer but the sign-in URL, which carries the state by design; and those URLs. */
const answers: unknown[] = [];
const urls: string[] = [];
const needles: Needle[] = [];
const secret = (name: string, value: string) => needles.push(...formsOf(name, value));

const call = async <T = List>(path: string, input?: unknown, as?: Member, w: Workspace = ws) => {
  const member = as ?? w.members.admin;
  const res = await answer<T>(app.as(member.session, w.host).call(path, input));
  const url = (res.data as { url?: unknown } | null)?.url;
  if (typeof url === 'string') urls.push(url);
  else answers.push(res.data);
  return res;
};
const list = async (w: Workspace = ws) => {
  const res = await call('schedule.calendars.list', undefined, undefined, w);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
const connect = (connectionId: string, w: Workspace = ws) =>
  call<{ url: string }>('schedule.calendars.connect', { connectionId }, undefined, w);
const choose = (calendarId: string, w: Workspace = ws) =>
  call<Link>('schedule.calendars.choose', { calendarId }, undefined, w);
const issuesOf = (data: unknown) =>
  (data as { data?: { issues?: { path: string; code: string; message?: string }[] } }).data?.issues;

const rows = <T>(w: Workspace, text: string, params: unknown[] = []) =>
  asMigrator<T>(w.tenantId, text, params);
const platform = <T>(text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params)) as Promise<T[]>;

/** Sets the feature keys of a tenant on or off; a new app reads them fresh. */
async function features(w: Workspace, on: Record<string, boolean>): Promise<void> {
  for (const key of Object.keys(on)) {
    await platform('insert into platform.features (key) values ($1) on conflict do nothing', [key]);
  }
  await platform(
    `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update
       set features = platform.tenant_overrides.features || excluded.features`,
    [w.tenantId, JSON.stringify(on)],
  );
  app = testApp();
}
const allOn = Object.fromEntries(FEATURES.map((key) => [key, true]));

/** What a refusal must leave as it was: the link, the holds, the sign-ins begun and the log. */
async function state(w: Workspace) {
  return {
    link: await rows(w, 'select * from tenant.schedule_calendars'),
    holds: await rows(w, 'select * from tenant.schedule_holds order by booking_id'),
    log: await rows(
      w,
      `select a.id::text from ${AUDIT_LOG_SOURCE} a
        where a.action like 'schedule.calendars.%' or a.action = 'connection.oauth.start'
        order by 1`,
    ),
    states: await platform(
      `select state_hash from platform.oauth_states where tenant_id = $1::uuid order by 1`,
      [w.tenantId],
    ),
  };
}

const runJobs = (w: Workspace = ws) => runJobsUntilIdle({ tenantIds: [w.tenantId] });
/** The run the queue starts every 300 seconds, now. */
const scheduledRun = () =>
  syncCalendars({
    job: SCHEDULE_CALENDARS_SYNC_JOB,
    tenantId: ws.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: ws.db,
    actor,
    idempotencyKey: 'schedule-calendars-test',
    commit: (change) => commitChange(ws.db, change),
  });
const slots = async (): Promise<Slot[]> => {
  const res = await call<{ slots: Slot[] }>('schedule.slots', {});
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data.slots;
};
/** A free slot well after now, so that it does not begin while a case runs. */
const slotAhead = async (): Promise<Slot> => {
  const slot = (await slots())[4];
  if (!slot) throw new Error('no slot ahead');
  return slot;
};
async function book(): Promise<string> {
  const res = await call<{ id: string }>('schedule.book', {
    slotId: (await slotAhead()).id,
    title: 'Intro call',
    customer: { name: 'Ada Lovelace' },
    commandId: newId(),
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data.id;
}
const eventOf = async (bookingId: string) => {
  const [hold] = await rows<{ event: string | null; code: string | null }>(
    ws,
    `select calendar_event_id as event, calendar_error_code as code
       from tenant.schedule_holds where booking_id = $1::uuid`,
    [bookingId],
  );
  return hold;
};
/** A signed-in connection linked and `calendarId` chosen; no job has run. */
async function chosen(v: Vendor, calendarId: string, w: Workspace = ws): Promise<string> {
  const connectionId = await v.add(w.db, actor);
  expect((await connect(connectionId, w)).status).toBe(200);
  const res = await choose(calendarId, w);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return connectionId;
}

beforeAll(async () => {
  resetJobs();
  registerScheduleJobs();
  fake = await startCalendarFake();
  ws = await crmWorkspace();
  other = await crmWorkspace();
  for (const w of [ws, other]) {
    await bindSchedule(w.db, actor, await publishedSchema(w.tenantId));
    const { version } = await readScheduleSettings(w.db);
    await setScheduleSettings(w.db, actor, testRules({ timeZone: 'UTC' }), version);
  }
  await features(ws, allOn);
  for (const { oauth } of [googleCalendar, microsoftCalendar]) {
    if (!oauth) throw new Error('no oauth');
    vi.stubEnv(oauth.clientIdEnv, 'calendar-client-id');
    vi.stubEnv(oauth.clientSecretEnv, 'calendar-client-secret-planted/77ab=');
  }
  secret('client secret', 'calendar-client-secret-planted/77ab=');
  for (const v of [google, microsoft]) {
    secret(`${v.provider} token`, v.token);
    secret(`${v.provider} refresh token`, v.refreshToken);
  }
}, 60_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await fake.close();
  await closeJobsHarness();
  resetJobs();
}, 30_000);
beforeEach(async () => {
  fake.reset();
  google.open();
  microsoft.open();
  for (const w of [ws, other]) {
    await rows(w, 'delete from tenant.schedule_calendars');
    await rows(w, 'delete from tenant.schedule_holds');
    // A tenant may have 20 sign-ins open: each case begins without those of the cases before it.
    await platform('delete from platform.oauth_states where tenant_id = $1::uuid', [w.tenantId]);
  }
});

describe('who may', () => {
  it('without the feature every procedure is NOT_FOUND', async () => {
    for (const path of PROCEDURES) {
      const input = { connectionId: newId(), calendarId: 'x' };
      expect((await call(path, input, undefined, other)).status, path).toBe(404);
    }
  });

  it('a member without customize gets FORBIDDEN from every procedure', async () => {
    for (const path of PROCEDURES) {
      const input = { connectionId: newId(), calendarId: 'x' };
      expect((await call(path, input, ws.members.sales)).status, path).toBe(403);
    }
  });

  it('connect also needs config.edit.workflows and connectors.oauth; nothing is written', async () => {
    const connectionId = await google.add(ws.db, actor);
    const before = await state(ws);
    // `customize` implies `config.edit.workflows` in `grantsOf`, so no role holds the first alone:
    // the request path is told that this member holds it, their own grants stay as they are.
    const customizeOnly: AppDeps['holdsGrant'] = async (_ctx, grant) => grant === 'customize';
    const as = testApp({ holdsGrant: customizeOnly }).as(ws.members.sales.session, ws.host);
    expect((await as.call('schedule.calendars.list')).status).toBe(200);
    expect((await as.call('schedule.calendars.connect', { connectionId })).status).toBe(403);
    expect(await state(ws)).toEqual(before);

    await features(ws, { 'connectors.oauth': false });
    try {
      const res = await connect(connectionId);
      expect(res.status).toBe(422);
      expect(issuesOf(res.data)).toEqual([{ path: 'connectionId', code: 'oauth_off' }]);
    } finally {
      await features(ws, { 'connectors.oauth': true });
    }
    expect(await state(ws)).toEqual(before);
  });
});

describe('refusals write nothing', () => {
  it('connect: a connection of another tenant, a malformed id, another connector, no OAUTH_* variables', async () => {
    await features(other, allOn);
    const theirs = await google.add(other.db, actor);
    const own = await google.add(ws.db, actor);
    const calendly = await addCalendlyConnection(ws.db, actor);
    const before = await state(ws);
    const beforeOther = await state(other);
    for (const id of [theirs, newId(), 'not-an-id']) {
      expect((await connect(id)).status, id).toBe(404);
    }
    const wrong = await connect(calendly);
    expect(wrong.status).toBe(422);
    expect(issuesOf(wrong.data)).toEqual([
      { path: 'connectionId', code: 'schedule_calendar_connector' },
    ]);
    const env = googleCalendar.oauth?.clientIdEnv ?? '';
    vi.stubEnv(env, '');
    try {
      const res = await connect(own);
      expect(res.status).toBe(422);
      expect(issuesOf(res.data)).toEqual([{ path: 'connectionId', code: 'oauth_not_configured' }]);
    } finally {
      vi.stubEnv(env, 'calendar-client-id');
    }
    expect(await state(ws)).toEqual(before);
    expect(await state(other)).toEqual(beforeOther);
    expect(fake.requests).toEqual([]);
  });

  it('choose before connect, a disconnect without a link', async () => {
    const before = await state(ws);
    const res = await choose(google.one);
    expect(res.status).toBe(422);
    expect(issuesOf(res.data)).toEqual([
      { path: 'calendar', code: 'schedule_calendar_not_connected' },
    ]);
    const off = await call<Link>('schedule.calendars.disconnect');
    expect(off.status).toBe(200);
    expect(off.data).toEqual(NONE);
    expect(await state(ws)).toEqual(before);
  });

  it("choose: another tenant's calendar, and a link replaced while the vendor is asked", async () => {
    await features(other, allOn);
    const theirToken = 'google-access-of-the-other/5f1c+77e0=';
    secret('token of the other tenant', theirToken);
    fake.google.tokens.add(theirToken);
    const theirs = 'theirs@other-calendar.test';
    fake.google.calendars.set(theirs, { summary: 'T', accessRole: 'owner', events: [] });
    const connection = await google.add(other.db, actor, theirToken);
    await connect(connection, other);
    expect((await choose(theirs, other)).status).toBe(200);
    // The account of `ws` does not have that calendar.
    fake.google.calendars.delete(theirs);
    await connect(await google.add(ws.db, actor));
    const before = await state(ws);
    const beforeOther = await state(other);
    const res = await choose(theirs);
    expect(issuesOf(res.data)).toEqual([{ path: 'calendarId', code: 'schedule_calendar_unknown' }]);
    expect(await state(ws)).toEqual(before);

    const replaced = await microsoft.add(ws.db, actor);
    fake.onRequest = async () => {
      fake.onRequest = null;
      expect((await connect(replaced)).status).toBe(200);
    };
    expect(issuesOf((await choose(google.one)).data)).toEqual([
      { path: 'calendar', code: 'schedule_calendar_not_connected' },
    ]);
    expect(await list()).toMatchObject({ connectionId: replaced, calendarId: null });
    // Nothing the first tenant did touched the second one's link.
    await call('schedule.calendars.disconnect');
    expect(await state(other)).toEqual(beforeOther);
  });
});

describe('a connection removed and made again with the same id', () => {
  it('of the other vendor takes the place of the link', async () => {
    const id = newId();
    for (const v of [google, microsoft]) {
      const made = await call('connections.create', {
        id,
        key: `c_${id.replaceAll('-', '').slice(-12)}`,
        name: 'Meetings',
        connector: v.provider,
        settings: {},
      });
      expect(made.status, JSON.stringify(made.data)).toBe(200);
      expect((await connect(id)).status).toBe(200);
      expect(await list()).toMatchObject({ connectionId: id, provider: v.provider });
      const gone = await call('connections.remove', { id });
      expect(gone.status, JSON.stringify(gone.data)).toBe(200);
    }
  });
});

describe.each([google, microsoft])('TSCH2-KS4 schedule.calendars.*: $provider', (v) => {
  it('connect, sign in, list, choose, the busy time at once, disconnect', async () => {
    expect(await list()).toEqual({ ...NONE, calendars: null });
    const connectionId = newId();
    const made = await call('connections.create', {
      id: connectionId,
      key: `c_${connectionId.replaceAll('-', '').slice(-12)}`,
      name: 'Meetings',
      connector: v.provider,
      settings: {},
    });
    expect(made.status, JSON.stringify(made.data)).toBe(200);

    const started = await connect(connectionId);
    expect(started.status, JSON.stringify(started.data)).toBe(200);
    expect(Object.keys(started.data)).toEqual(['url']);
    const url = new URL(started.data.url);
    expect(url.href.startsWith(v.authorize)).toBe(true);
    const query = Object.fromEntries(url.searchParams);
    expect(query).toMatchObject({
      response_type: 'code',
      client_id: 'calendar-client-id',
      redirect_uri: oauthRedirectUri(),
      code_challenge_method: 'S256',
    });
    // The URL holds the challenge of the stored verifier, never the verifier.
    const hash = stateHash(query.state ?? '');
    const [stored] = await platform<{ box: SecretBox }>(
      `select code_verifier_box as box from platform.oauth_states
        where state_hash = $1 and tenant_id = $2::uuid and connection_id = $3::uuid`,
      [hash, ws.tenantId, connectionId],
    );
    if (!stored) throw new Error('no stored state');
    const { verifier, userId } = openSecrets(ws.tenantId, oauthStateOwner(hash), stored.box);
    expect(userId).toBe(ws.members.admin.userId);
    expect(query.code_challenge).toBe(challengeOf(verifier ?? ''));
    expect(foundIn(url.href, formsOf('verifier', verifier ?? ''))).toEqual([]);
    secret('verifier', verifier ?? '');
    secret('state', query.state ?? '');
    secret('state hash', hash);

    const waiting = { ...NONE, connected: true, provider: v.provider, connectionId };
    expect(await list()).toEqual({ ...waiting, calendars: null });
    expect(fake.requests).toEqual([]);

    await storeTokens(ws.db, actor, {
      connectionId,
      flow: 'code',
      kind: 'connect',
      tokens: {
        accessToken: v.token,
        refreshToken: v.refreshToken,
        expiresAt: new Date(Date.now() + 3_600_000),
        scopes: ['calendar'],
      },
    });
    const primary = v === google;
    expect(await list()).toEqual({
      ...waiting,
      signedIn: true,
      calendars: [
        { id: v.one, name: `Name of ${v.one}`, primary, canWrite: true },
        { id: v.two, name: `Name of ${v.two}`, primary: false, canWrite: true },
        { id: v.readOnly, name: `Name of ${v.readOnly}`, primary: false, canWrite: false },
      ],
    });

    for (const id of [v.readOnly, 'nobody']) {
      const res = await choose(id);
      expect(res.status).toBe(422);
      expect(issuesOf(res.data), id).toEqual([
        { path: 'calendarId', code: 'schedule_calendar_unknown' },
      ]);
    }
    for (const id of ['', 'x'.repeat(501)]) expect((await choose(id)).status).toBe(400);

    const slot = await slotAhead();
    v.busy(v.one, slot);
    const res = await choose(v.one);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const linked = { ...waiting, signedIn: true, calendarId: v.one, timeZone: v.zone };
    expect(res.data).toEqual(linked);
    expect((await runJobs()).map((r) => r.job)).toContain('schedule.calendars.sync');
    const [cache] = await rows<{ busy_cache: unknown; version: number }>(
      ws,
      'select busy_cache, version from tenant.schedule_calendars',
    );
    expect(cache).toEqual({
      busy_cache: [{ start: slot.startsAt, end: slot.endsAt }],
      version: 2,
    });
    expect((await slots()).map((s) => s.id)).not.toContain(slot.id);
    expect(await list()).toMatchObject({ ...linked, syncedAt: expect.any(String) });

    const booking = await book();
    await runJobs();
    const off = await call<Link>('schedule.calendars.disconnect');
    expect(off.status).toBe(200);
    expect(off.data).toEqual(NONE);
    expect(await rows(ws, 'select 1 from tenant.schedule_calendars')).toEqual([]);
    expect((await slots()).map((s) => s.id)).toContain(slot.id);
    // The connection stays, and the event in the calendar.
    expect(v.events(v.one)).toEqual([(await eventOf(booking))?.event]);
    const kept = await rows(ws, 'select 1 from tenant.integration_connections where id = $1', [
      connectionId,
    ]);
    expect(kept).toHaveLength(1);

    const log = await rows<{ action: string; detail: unknown }>(
      ws,
      `select a.action, a.detail from ${AUDIT_LOG_SOURCE} a
        where a.object_id = $1 and a.action ~ '^schedule[.]calendars[.](connect|choose|disconnect)$'
        order by a.at, a.id`,
      [connectionId],
    );
    expect(log).toEqual(
      ['connect', 'choose', 'disconnect'].map((name) => ({
        action: `schedule.calendars.${name}`,
        detail: { connectionId, provider: v.provider },
      })),
    );
  });

  it('another connection takes the place of the link, without its calendar and busy time', async () => {
    v.busy(v.one, await slotAhead());
    await chosen(v, v.one);
    await runJobs();
    const [filled] = await rows<{ busy_cache: unknown[] }>(
      ws,
      'select busy_cache from tenant.schedule_calendars',
    );
    expect(filled?.busy_cache).toHaveLength(1);
    const next = v === google ? microsoft : google;
    const connectionId = await next.add(ws.db, actor);
    expect((await connect(connectionId)).status).toBe(200);
    expect(await rows(ws, 'select * from tenant.schedule_calendars')).toEqual([
      expect.objectContaining({
        connection_id: connectionId,
        provider: next.provider,
        calendar_id: null,
        time_zone: null,
        busy_cache: [],
        busy_from: null,
        busy_until: null,
        synced_at: null,
        error_code: null,
        version: 3,
      }),
    ]);
  });

  it('signing in again with the linked connection keeps the calendar, its busy time and the holds', async () => {
    const slot = await slotAhead();
    v.busy(v.one, slot);
    const connectionId = await chosen(v, v.one);
    await runJobs();
    const booking = await book();
    await runJobs();
    const held = await eventOf(booking);
    expect(held?.event).toEqual(expect.any(String));
    const link = () => rows(ws, 'select * from tenant.schedule_calendars');
    const holds = () => rows(ws, 'select * from tenant.schedule_holds order by booking_id');
    const changes = () =>
      rows(
        ws,
        `select o.id::text from ${OUTBOX_SOURCE} o where o.topic = 'schedule.calendars.changed'
          order by 1`,
      );
    const before = { link: await link(), holds: await holds(), changes: await changes() };
    expect(before.link).toEqual([
      expect.objectContaining({
        calendar_id: v.one,
        busy_cache: [{ start: slot.startsAt, end: slot.endsAt }],
        version: 2,
      }),
    ]);

    // The person opens the vendor's page and leaves it: no token is stored.
    const again = await connect(connectionId);
    expect(again.status, JSON.stringify(again.data)).toBe(200);
    expect(again.data.url.startsWith(v.authorize)).toBe(true);
    expect({ link: await link(), holds: await holds(), changes: await changes() }).toEqual(before);
    expect((await runJobs()).map((r) => r.job)).not.toContain('schedule.calendars.sync');
    expect((await slots()).map((s) => s.id)).not.toContain(slot.id);

    // The same account signs in: the next run reads the same calendar.
    const at = fake[v === google ? 'google' : 'microsoft'];
    const signIn = async (accessToken: string) => {
      secret('token of a later sign-in', accessToken);
      at.tokens.clear();
      at.tokens.add(accessToken);
      await storeTokens(ws.db, actor, {
        connectionId,
        flow: 'code',
        kind: 'connect',
        tokens: {
          accessToken,
          refreshToken: v.refreshToken,
          expiresAt: new Date(Date.now() + 3_600_000),
          scopes: ['calendar'],
        },
      });
    };
    await signIn('second-sign-in-planted/1a2b+44c0=');
    const later = (await slots()).find((s) => s.startsAt > slot.endsAt);
    if (!later) throw new Error('no later slot');
    v.busy(v.one, later);
    await scheduledRun();
    const synced = await link();
    expect(synced).toEqual([
      expect.objectContaining({
        connection_id: connectionId,
        calendar_id: v.one,
        busy_cache: [slot, later].map(({ startsAt, endsAt }) => ({ start: startsAt, end: endsAt })),
        error_code: null,
        version: 2,
      }),
    ]);
    expect((await slots()).map((s) => s.id)).not.toContain(later.id);
    expect(await holds()).toEqual(before.holds);

    // Another account signs in: it has no such calendar. The code is shown, the busy time stays.
    expect((await connect(connectionId)).status).toBe(200);
    at.calendars.delete(v.one);
    await signIn('other-account-planted/9f8e+10d3=');
    await scheduledRun();
    const [refused] = await link();
    expect(refused).toEqual({
      ...(synced[0] as object),
      error_code: 'http_404',
      updated_at: expect.anything(),
    });
    expect(await list()).toMatchObject({ calendarId: v.one, errorCode: 'http_404' });
    const offered = (await slots()).map((s) => s.id);
    expect(offered).not.toContain(slot.id);
    expect(offered).not.toContain(later.id);

    // Until a calendar of that account is chosen.
    expect((await choose(v.two)).data).toMatchObject({ calendarId: v.two, errorCode: null });
    await runJobs();
    expect(await list()).toMatchObject({ calendarId: v.two, errorCode: null });
    expect((await slots()).map((s) => s.id)).toEqual(expect.arrayContaining([slot.id, later.id]));
    expect(v.events(v.two)).toEqual([(await eventOf(booking))?.event]);
  });

  it('the vendor failing: list answers calendars null with the code, choose refuses', async () => {
    await connect(await v.add(ws.db, actor));
    for (const status of [401, 503]) {
      fake.fail.list_calendars = status;
      expect(await list()).toMatchObject({
        connected: true,
        signedIn: true,
        calendars: null,
        errorCode: 'schedule_calendar_call_failed',
      });
      const before = await state(ws);
      const res = await choose(v.one);
      expect(res.status).toBe(422);
      expect(issuesOf(res.data)).toEqual([
        {
          path: 'calendar',
          code: 'schedule_calendar_call_failed',
          message: `http_${status}`,
        },
      ]);
      expect(await state(ws)).toEqual(before);
    }
  });

  it('choosing another calendar moves the coming bookings; the same one again changes nothing', async () => {
    await features(other, allOn);
    await chosen(v, v.one);
    const booking = await book();
    const failed = await book();
    await runJobs();
    const inOne = v.events(v.one);
    expect(inOne).toHaveLength(2);
    // One lost its event to an error; three must stay as they are, each with an event and a code.
    await rows(
      ws,
      `update tenant.schedule_holds set calendar_event_id = null, calendar_error_code = 'http_400'
        where booking_id = $1::uuid`,
      [failed],
    );
    const untouched = `insert into tenant.schedule_holds
        (tenant_id, booking_id, type_id, starts_at, ends_at, state, source, calendar_event_id,
         calendar_error_code)
      select $1::uuid, gen_random_uuid(), gen_random_uuid(), now() + make_interval(hours => h),
             now() + make_interval(hours => h, mins => 30), state, source, 'kept-' || source, 'kept'
        from (values (-5, 'confirmed', 'manual'), (900, 'cancelled', 'ai'),
                     (901, 'confirmed', 'calendly')) as t (h, state, source)`;
    await rows(ws, untouched, [ws.tenantId]);
    const theirs = `insert into tenant.schedule_holds
        (tenant_id, booking_id, type_id, starts_at, ends_at, state, source, calendar_event_id,
         calendar_error_code)
      values ($1::uuid, gen_random_uuid(), gen_random_uuid(), now() + interval '900 hours',
              now() + interval '901 hours', 'confirmed', 'manual', 'kept-theirs', 'kept')`;
    await rows(other, theirs, [other.tenantId]);
    const keptOf = (w: Workspace) =>
      rows(
        w,
        `select * from tenant.schedule_holds where calendar_error_code = 'kept' order by booking_id`,
      );
    const kept = await keptOf(ws);
    const keptOther = await keptOf(other);
    expect([kept.length, keptOther.length]).toEqual([3, 1]);

    expect((await choose(v.two)).status).toBe(200);
    expect(await eventOf(booking)).toEqual({ event: null, code: null });
    await runJobs();
    const inTwo = v.events(v.two);
    expect(inTwo).toHaveLength(2);
    expect([(await eventOf(booking))?.event, (await eventOf(failed))?.event].sort()).toEqual(
      [...inTwo].sort(),
    );
    expect(await eventOf(failed)).toMatchObject({ code: null });
    // What was in the first calendar stays there.
    expect(v.events(v.one)).toEqual(inOne);

    expect((await choose(v.two)).status).toBe(200);
    await runJobs();
    expect(v.events(v.two)).toEqual(inTwo);
    expect(inTwo).toContain((await eventOf(booking))?.event);
    expect(await keptOf(ws)).toEqual(kept);
    expect(await keptOf(other)).toEqual(keptOther);
  });

  it('a run that is making an event when another calendar is chosen leaves it on no hold', async () => {
    await chosen(v, v.one);
    await runJobs();
    const booking = await book();
    fake.onRequest = async (op) => {
      if (op !== 'create_event') return;
      fake.onRequest = null;
      expect((await choose(v.two)).status).toBe(200);
    };
    await runJobs();
    expect(fake.onRequest).toBeNull();
    expect(v.events(v.one)).toEqual([]);
    expect(v.events(v.two)).toEqual([(await eventOf(booking))?.event]);
  });

  it('choose waits for the booking lock, then clears what the booking before it left', async () => {
    await chosen(v, v.one);
    const booking = await book();
    await runJobs();
    let answered = false;
    let choosing: ReturnType<typeof choose> | undefined;
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      await c.query('select 1 from tenant.schedule_settings for update');
      choosing = choose(v.two).finally(() => {
        answered = true;
      });
      const waits = async () => {
        const waiting = await c.query(
          'select 1 from pg_stat_activity where pg_backend_pid() = any(pg_blocking_pids(pid))',
        );
        return waiting.length > 0;
      };
      await vi.waitFor(async () => expect(await waits()).toBe(true), { timeout: 5_000 });
      expect(answered).toBe(false);
      // The calendar's row is not locked before the booking lock: another writer may take it.
      await c.query('select 1 from tenant.schedule_calendars for update nowait');
      await c.query('commit');
    });
    expect((await choosing)?.status).toBe(200);
    expect(await eventOf(booking)).toEqual({ event: null, code: null });
  });
});

describe('a read-only workspace', () => {
  it('list answers without the calendars and asks the vendor nothing; the changes are refused', async () => {
    const connectionId = await chosen(google, google.one);
    fake.requests.length = 0;
    const overdue = (since: Date | null) =>
      platform(
        `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
         values ($1::uuid, $2, now())
         on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
        [ws.tenantId, since],
      );
    await overdue(new Date(Date.now() - 15 * 86_400_000));
    app = testApp();
    try {
      const before = await state(ws);
      expect(await list()).toEqual({
        ...NONE,
        connected: true,
        provider: 'google_calendar',
        connectionId,
        calendarId: google.one,
        timeZone: google.zone,
        signedIn: true,
        calendars: null,
      });
      expect((await connect(connectionId)).status).toBe(402);
      expect((await choose(google.two)).status).toBe(402);
      expect((await call('schedule.calendars.disconnect')).status).toBe(402);
      expect(await state(ws)).toEqual(before);
      expect(fake.requests).toEqual([]);
    } finally {
      await overdue(null);
      app = testApp();
    }
  });
});

describe('secrets', () => {
  it('no answer, audit row or event held a token, a verifier or a state; the URLs only the state', async () => {
    expect(answers.length).toBeGreaterThan(50);
    expect(urls.length).toBeGreaterThan(5);
    expect(foundIn(JSON.stringify(answers), needles)).toEqual([]);
    for (const w of [ws, other]) {
      const written = await rows(
        w,
        `select a.detail::text as t from ${AUDIT_LOG_SOURCE} a
         union all select o.payload::text from ${OUTBOX_SOURCE} o`,
      );
      expect(written.length).toBeGreaterThan(5);
      expect(foundIn(JSON.stringify(written), needles)).toEqual([]);
    }
    const notState = needles.filter((n) => !n.label.startsWith('state ('));
    expect(foundIn(JSON.stringify(urls), notState)).toEqual([]);
  });
});
