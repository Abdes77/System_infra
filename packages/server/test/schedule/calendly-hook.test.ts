// Calendly's webhook route and its invitee events (step TSCHS07b; docs/design/part-37.md M2 and 5;
// autobuild/SPEC.md Q37.36). Against the real database, the real app and the fake of Calendly's
// API (for the connect only): a body over 1 MiB is `413`; an unsigned delivery, a wrong key,
// another tenant's key on this tenant's route, a timestamp 181 s old or ahead, an unknown or
// malformed route key, a link row that differs from its route and a box that does not open are
// the same `401` and write nothing; a proven delivery writes one hold and one booking record
// (source `calendly`), however often it comes, even over a member's booking; a cancel frees the
// time; an ignored event and a tenant without the feature write nothing. It ends with the walking
// skeleton: connect, a signed booking, the record and the busy span, the slot refused, a signed
// cancel, the slot free again.
import type { Actor } from '@erp/db';
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { createRecordStore, type RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { SCHEDULE_HOOK_MAX_BYTES, scheduleHookClock } from '../../src/routes/schedule-hooks.ts';
import { bookSlot, ScheduleSlotTakenError } from '../../src/schedule/book.ts';
import { CALENDLY_HOOK_PATH, newCalendlyRouteKey } from '../../src/schedule/calendly.ts';
import { writeHold } from '../../src/schedule/holds.ts';
import { scheduleRecords } from '../../src/schedule/records.ts';
import { readScheduleSettings } from '../../src/schedule/settings.ts';
import { scheduleSlots } from '../../src/schedule/slots.ts';
import { type TestApp, testApp } from '../../src/testing.ts';
import { endTrial, removeOffers, startTrialWithout } from '../inbox/billing-support.ts';
import {
  calendlyInviteeDelivery,
  calendlyOtherDelivery,
  calendlySignatureHeader,
  type InviteeDeliveryInput,
  inviteeUri,
} from './calendly-fixtures.ts';
import {
  addCalendlyConnection,
  CALENDLY_SIGNATURE_HEADER,
  type CalendlyFake,
  type ConnectedCalendly,
  calendlyTenant,
  connectTenant,
  startCalendlyFake,
} from './calendly-support.ts';
import {
  asMigrator,
  inChange,
  memberOf,
  type ScheduleTenant,
  scheduleTenant,
  setRules,
  testRules,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  setEgressForTests(null);
});

const actor: Actor = { userId: null, staffId: null, requestId: 'calendly-hook-test' };
// Monday 3 March 2031, 07:00 in New York (EST, UTC-5): the slot tests' clock.
const NOW = new Date('2031-03-03T12:00:00Z');
// The clock the route checks signatures against: a whole second, so 180 and 181 are exact.
const CLOCK = new Date(Math.floor(Date.now() / 1000) * 1000);
const SECOND = 1000;

interface Linked {
  t: ScheduleTenant;
  link: ConnectedCalendly;
}

let fake: CalendlyFake;
let app: TestApp;
let a: Linked;
let b: Linked;

async function linked(prefix: string, { feature = true } = {}): Promise<Linked> {
  const t = feature ? await calendlyTenant(prefix) : await scheduleTenant(prefix);
  await setRules(t, testRules({ maxDaysAhead: 14 }));
  return { t, link: await connectTenant(t, actor) };
}

beforeAll(async () => {
  fake = await startCalendlyFake();
  app = testApp();
  scheduleHookClock.now = () => CLOCK;
  [a, b] = await Promise.all([linked('calha'), linked('calhb')]);
}, 120_000);

afterAll(async () => {
  await removeOffers();
  scheduleHookClock.now = null;
  await fake.close();
});

interface PostOptions {
  /** The key the body is signed with; null sends no signature header. */
  signWith?: string | null;
  /** The text signed, when it is not the body sent. */
  signed?: string;
  at?: Date;
  host?: string;
}

/** Posts `body` to the route of `key`, signed (default) with `link`'s key at `CLOCK`. */
function postTo(
  link: ConnectedCalendly,
  key: string,
  body: string | Uint8Array,
  options: PostOptions = {},
): Promise<Response> {
  const text = typeof body === 'string' ? body : '';
  const signWith = options.signWith === undefined ? link.signingKey : options.signWith;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (signWith !== null) {
    headers[CALENDLY_SIGNATURE_HEADER] = calendlySignatureHeader(
      signWith,
      options.signed ?? text,
      options.at ?? CLOCK,
    );
  }
  const host = options.host ?? new URL(link.callbackUrl).host;
  return app.fetch(
    new Request(`https://${host}${CALENDLY_HOOK_PATH}${key}`, { method: 'POST', headers, body }),
  );
}

/** Posts `body` to the tenant's own route. */
const post = (l: Linked, body: string | Uint8Array, options: PostOptions = {}) =>
  postTo(l.link, l.link.routeKey, body, options);

/** A delivery of a new invitee on a span; answers the body and the invitee's URI. */
function delivery(over: Partial<InviteeDeliveryInput> & { start: string; end: string }): {
  body: string;
  uri: string;
  input: InviteeDeliveryInput;
} {
  const input: InviteeDeliveryInput = {
    event: 'invitee.created',
    inviteeUuid: newId(),
    eventUuid: newId(),
    ...over,
  };
  return {
    body: calendlyInviteeDelivery(input),
    uri: inviteeUri(input.eventUuid, input.inviteeUuid),
    input,
  };
}

/** The same invitee's cancel. */
const cancelOf = (input: InviteeDeliveryInput) =>
  calendlyInviteeDelivery({ ...input, event: 'invitee.canceled' });

/** What a delivery could write in a tenant: holds, audit rows, outbox events. */
async function snapshot(t: ScheduleTenant) {
  const [counts] = await asMigrator<{ holds: number; audit: number; outbox: number }>(
    t.tenantId,
    `select (select count(*)::int from tenant.schedule_holds where tenant_id = $1::uuid) as holds,
            (select count(*)::int from tenant.audit_log where tenant_id = $1::uuid) as audit,
            (select count(*)::int from tenant.outbox where tenant_id = $1::uuid) as outbox`,
    [t.tenantId],
  );
  return counts;
}

interface HoldOfTest {
  booking_id: string;
  type_id: string;
  starts_at: Date;
  ends_at: Date;
  state: string;
  source: string;
  external_id: string | null;
  command_id: string | null;
  created_by: string | null;
}

async function holdsOfInvitee(t: ScheduleTenant, uri: string): Promise<HoldOfTest[]> {
  return asMigrator<HoldOfTest>(
    t.tenantId,
    `select booking_id, type_id, starts_at, ends_at, state, source, external_id, command_id,
            created_by
       from tenant.schedule_holds where tenant_id = $1::uuid and external_id = $2`,
    [t.tenantId, uri],
  );
}

async function expectUnauthorized(res: Response): Promise<unknown> {
  expect(res.status).toBe(401);
  const body = (await res.json()) as { json: { code: string } };
  expect(body.json.code).toBe('UNAUTHENTICATED');
  return body;
}

const bindingsOf = (t: ScheduleTenant) => {
  if (!t.bindings) throw new Error('the tenant is not bound');
  return t.bindings;
};
const fieldsOf = (t: ScheduleTenant) => bindingsOf(t).schedule_booking;

async function recordOf(t: ScheduleTenant, id: string) {
  const { store } = await scheduleRecords(t.tenantId);
  return store.get(fieldsOf(t).typeId, id);
}

describe('a delivery that is not proven', () => {
  it('a body over 1 MiB: 413, nothing written', async () => {
    const before = await snapshot(a.t);
    const d = delivery({ start: '2031-03-05T14:00:00.000000Z', end: '2031-03-05T14:30:00Z' });
    const big = d.body.replace(
      '"event":',
      `"pad":"${'x'.repeat(SCHEDULE_HOOK_MAX_BYTES)}","event":`,
    );
    const res = await post(a, big);
    expect(res.status).toBe(413);
    expect(await snapshot(a.t)).toEqual(before);
  });

  it('unsigned, a wrong key, B’s key on A’s route, 181 s old or ahead, an unknown or malformed route: the same 401, nothing written', async () => {
    const [beforeA, beforeB] = [await snapshot(a.t), await snapshot(b.t)];
    const d = delivery({ start: '2031-03-05T14:00:00.000000Z', end: '2031-03-05T14:30:00Z' });
    const answers = [
      await post(a, d.body, { signWith: null }),
      await post(a, d.body, { signWith: `${a.link.signingKey}x` }),
      await post(a, d.body, { signWith: 'whsec_not-the-key' }),
      await post(a, d.body, { signWith: b.link.signingKey }),
      await post(a, d.body, { at: new Date(CLOCK.getTime() - 181 * SECOND) }),
      await post(a, d.body, { at: new Date(CLOCK.getTime() + 181 * SECOND) }),
      await post(a, d.body.replace('Pat Lee', 'Pat Lea'), { signed: d.body }),
      await postTo(a.link, newCalendlyRouteKey(), d.body),
      await postTo(a.link, 'short-key', d.body),
      await postTo(a.link, `${a.link.routeKey}A`, d.body),
      // B's route with B's key but a body sent to A's host: the host never decides the tenant.
      await postTo(b.link, newCalendlyRouteKey(), d.body, {
        host: new URL(a.link.callbackUrl).host,
      }),
      // Not UTF-8, signed over nothing.
      await post(a, new Uint8Array([0x7b, 0xff, 0xfe, 0x7d])),
    ];
    const bodies = [];
    for (const res of answers) bodies.push(JSON.stringify(await expectUnauthorized(res)));
    expect(new Set(bodies).size).toBe(1);
    expect(bodies[0]).not.toContain(a.link.routeKey);
    expect(await snapshot(a.t)).toEqual(beforeA);
    expect(await snapshot(b.t)).toEqual(beforeB);
    expect(await holdsOfInvitee(a.t, d.uri)).toEqual([]);
    expect(await holdsOfInvitee(b.t, d.uri)).toEqual([]);
  });

  it('the window is 180 s on both sides', async () => {
    const before = await snapshot(a.t);
    const other = calendlyOtherDelivery();
    expect((await post(a, other, { at: new Date(CLOCK.getTime() - 180 * SECOND) })).status).toBe(
      204,
    );
    expect((await post(a, other, { at: new Date(CLOCK.getTime() + 180 * SECOND) })).status).toBe(
      204,
    );
    await expectUnauthorized(
      await post(a, other, { at: new Date(CLOCK.getTime() - 181 * SECOND) }),
    );
    await expectUnauthorized(
      await post(a, other, { at: new Date(CLOCK.getTime() + 181 * SECOND) }),
    );
    expect(await snapshot(a.t)).toEqual(before);
  });

  it('a link row whose route key or connection differs, or whose box does not open: the same 401', async () => {
    const m = await linked('calhm');
    const bad = await expectUnauthorized(await post(a, '{}', { signWith: null }));
    const other = await addCalendlyConnection(m.t.db, actor);
    const before = await snapshot(m.t);
    const d = delivery({ start: '2031-03-05T14:00:00.000000Z', end: '2031-03-05T14:30:00Z' });
    const update = (sql: string, params: unknown[]) =>
      asMigrator(m.t.tenantId, sql, [m.t.tenantId, ...params]);

    // The row holds another route key than the route the key found.
    await update('update tenant.schedule_calendly set route_key = $2 where tenant_id = $1::uuid', [
      newCalendlyRouteKey(),
    ]);
    expect(await expectUnauthorized(await post(m, d.body))).toEqual(bad);
    await update('update tenant.schedule_calendly set route_key = $2 where tenant_id = $1::uuid', [
      m.link.routeKey,
    ]);
    expect((await post(m, calendlyOtherDelivery())).status).toBe(204);

    // The row names another connection of the tenant than the route.
    await update(
      'update tenant.schedule_calendly set connection_id = $2::uuid where tenant_id = $1::uuid',
      [other],
    );
    expect(await expectUnauthorized(await post(m, d.body))).toEqual(bad);
    await update(
      'update tenant.schedule_calendly set connection_id = $2::uuid where tenant_id = $1::uuid',
      [m.link.connectionId],
    );

    // The box was sealed for another tenant's link: it does not open here.
    await update(
      'update tenant.schedule_calendly set signing_box = $2::jsonb where tenant_id = $1::uuid',
      [JSON.stringify(b.link.row.signingBox)],
    );
    expect(await expectUnauthorized(await post(m, d.body))).toEqual(bad);
    expect(
      await expectUnauthorized(await post(m, d.body, { signWith: b.link.signingKey })),
    ).toEqual(bad);
    expect(await snapshot(m.t)).toEqual(before);
  }, 60_000);
});

describe('a proven delivery', () => {
  it('invitee.created: 204, one confirmed hold and one booking record of source calendly', async () => {
    const d = delivery({
      start: '2031-03-05T14:00:00.000000Z',
      end: '2031-03-05T14:30:00.000000Z',
    });
    const res = await post(a, d.body);
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');

    const [hold, ...more] = await holdsOfInvitee(a.t, d.uri);
    expect(more).toEqual([]);
    expect(hold).toMatchObject({
      type_id: fieldsOf(a.t).typeId,
      state: 'confirmed',
      source: 'calendly',
      external_id: d.uri,
      created_by: null,
    });
    expect(hold?.command_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(hold?.starts_at.toISOString()).toBe('2031-03-05T14:00:00.000Z');
    expect(hold?.ends_at.toISOString()).toBe('2031-03-05T14:30:00.000Z');

    const f = fieldsOf(a.t).fields;
    const record = await recordOf(a.t, hold?.booking_id as string);
    expect(record?.values).toMatchObject({
      [f.title]: 'Free estimate',
      [f.status]: 'confirmed',
      [f.source]: 'calendly',
      [f.customer_name]: 'Pat Lee',
      [f.customer_email]: 'pat.lee@example.com',
      [f.starts_at]: '2031-03-05T14:00:00.000Z',
      [f.ends_at]: '2031-03-05T14:30:00.000Z',
    });
    // Nothing of B.
    expect(await holdsOfInvitee(b.t, d.uri)).toEqual([]);
  });

  it('the same delivery twice, and twice at once, writes once', async () => {
    const d = delivery({
      start: '2031-03-05T14:30:00.000000Z',
      end: '2031-03-05T15:00:00.000000Z',
    });
    expect((await post(a, d.body)).status).toBe(204);
    const after = await snapshot(a.t);
    expect((await post(a, d.body)).status).toBe(204);
    expect(await snapshot(a.t)).toEqual(after);
    expect(await holdsOfInvitee(a.t, d.uri)).toHaveLength(1);

    const e = delivery({
      start: '2031-03-05T15:00:00.000000Z',
      end: '2031-03-05T15:30:00.000000Z',
    });
    const answers = await Promise.all([post(a, e.body), post(a, e.body), post(a, e.body)]);
    expect(answers.map((r) => r.status)).toEqual([204, 204, 204]);
    const holds = await holdsOfInvitee(a.t, e.uri);
    expect(holds).toHaveLength(1);
    const record = await recordOf(a.t, holds[0]?.booking_id as string);
    expect(record?.values[fieldsOf(a.t).fields.source]).toBe('calendly');
  });

  it('a hold whose record a stop half way left out is finished with the same ids', async () => {
    const d = delivery({
      start: '2031-03-05T15:30:00.000000Z',
      end: '2031-03-05T16:00:00.000000Z',
    });
    const bookingId = newId();
    const commandId = newId();
    const { rules } = await readScheduleSettings(a.t.db);
    await inChange(a.t.db, (tx) =>
      writeHold(
        tx,
        {
          bookingId,
          typeId: fieldsOf(a.t).typeId,
          startsAt: new Date('2031-03-05T15:30:00Z'),
          endsAt: new Date('2031-03-05T16:00:00Z'),
          state: 'confirmed',
          source: 'calendly',
          externalId: d.uri,
          commandId,
          createdBy: null,
        },
        { rules, refuseOverlap: false, dayLimit: false },
      ),
    );
    expect(await recordOf(a.t, bookingId)).toBeNull();
    expect((await post(a, d.body)).status).toBe(204);
    const record = await recordOf(a.t, bookingId);
    expect(record?.values[fieldsOf(a.t).fields.status]).toBe('confirmed');
    expect(await holdsOfInvitee(a.t, d.uri)).toEqual([
      expect.objectContaining({ booking_id: bookingId, command_id: commandId }),
    ]);
  });

  it('a Calendly booking over an existing member booking is still recorded', async () => {
    const member = memberOf(a.t);
    const settings = await readScheduleSettings(a.t.db);
    const slots = await scheduleSlots({
      store: member.store,
      bindings: bindingsOf(a.t),
      settings,
      now: NOW,
      calendarBusy: [],
      from: new Date('2031-03-06T05:00:00Z'),
      days: 1,
    });
    const slot = slots.find((s) => Date.parse(s.startsAt) === Date.parse('2031-03-06T15:00:00Z'));
    expect(slot).toBeDefined();
    const booked = await bookSlot({
      db: a.t.db,
      store: member.store,
      bindings: bindingsOf(a.t),
      settings,
      actor: member.actor,
      now: NOW,
      calendarBusy: [],
      slotId: slot?.id as string,
      customer: { name: 'Ada Lovelace' },
      title: 'Intro call',
      commandId: newId(),
      source: 'manual',
    });

    const d = delivery({
      start: '2031-03-06T15:00:00.000000Z',
      end: '2031-03-06T15:30:00.000000Z',
    });
    expect((await post(a, d.body)).status).toBe(204);
    const [hold] = await holdsOfInvitee(a.t, d.uri);
    expect(hold?.state).toBe('confirmed');
    expect(await recordOf(a.t, hold?.booking_id as string)).not.toBeNull();
    // The member's booking stays as it was.
    const [memberHold] = await asMigrator<{ state: string }>(
      a.t.tenantId,
      'select state from tenant.schedule_holds where tenant_id = $1::uuid and booking_id = $2::uuid',
      [a.t.tenantId, booked.id],
    );
    expect(memberHold?.state).toBe('confirmed');
  });

  it('invitee.canceled cancels the record and the hold once; an unknown invitee is remembered, and its late created event books nothing', async () => {
    const d = delivery({
      start: '2031-03-06T16:00:00.000000Z',
      end: '2031-03-06T16:30:00.000000Z',
    });
    expect((await post(a, d.body)).status).toBe(204);
    const [hold] = await holdsOfInvitee(a.t, d.uri);
    const bookingId = hold?.booking_id as string;

    expect((await post(a, cancelOf(d.input))).status).toBe(204);
    const f = fieldsOf(a.t).fields;
    expect((await recordOf(a.t, bookingId))?.values[f.status]).toBe('cancelled');
    expect((await holdsOfInvitee(a.t, d.uri))[0]?.state).toBe('cancelled');

    // Again, and the created delivery again: nothing changes.
    const after = await snapshot(a.t);
    expect((await post(a, cancelOf(d.input))).status).toBe(204);
    expect((await post(a, d.body)).status).toBe(204);
    expect(await snapshot(a.t)).toEqual(after);
    expect((await recordOf(a.t, bookingId))?.values[f.status]).toBe('cancelled');

    // An invitee the tenant never had.
    const unknown = delivery({ start: '2031-03-06T16:00:00Z', end: '2031-03-06T16:30:00Z' });
    expect((await post(a, cancelOf(unknown.input))).status).toBe(204);
    const remembered = [
      expect.objectContaining({ state: 'cancelled', source: 'calendly', command_id: null }),
    ];
    expect(await holdsOfInvitee(a.t, unknown.uri)).toEqual(remembered);
    // The cancel again, and the created event Calendly could not deliver before it.
    const known = await snapshot(a.t);
    expect((await post(a, cancelOf(unknown.input))).status).toBe(204);
    expect((await post(a, unknown.body)).status).toBe(204);
    expect(await snapshot(a.t)).toEqual(known);
    expect(await holdsOfInvitee(a.t, unknown.uri)).toEqual(remembered);
    const [late] = await holdsOfInvitee(a.t, unknown.uri);
    expect(await recordOf(a.t, late?.booking_id as string)).toBeNull();
  });

  it('an ignored event writes nothing; an unreadable body is 400', async () => {
    const before = await snapshot(a.t);
    expect((await post(a, calendlyOtherDelivery())).status).toBe(204);
    expect((await post(a, calendlyOtherDelivery('invitee_no_show.created'))).status).toBe(204);
    expect((await post(a, '{"event":"invitee.created","payload":{}}')).status).toBe(400);
    expect((await post(a, '{nope')).status).toBe(400);
    expect((await post(a, '[]')).status).toBe(400);
    // Times that are not times, or an end before the start: nothing booked.
    const bad = delivery({ start: 'soon', end: '2031-03-06T16:30:00Z' });
    expect((await post(a, bad.body)).status).toBe(204);
    const backwards = delivery({ start: '2031-03-06T16:30:00Z', end: '2031-03-06T16:00:00Z' });
    expect((await post(a, backwards.body)).status).toBe(204);
    expect(await snapshot(a.t)).toEqual(before);
  });

  it('a tenant without schedule.calendly: 401, nothing written', async () => {
    const n = await linked('calhn', { feature: false });
    const before = await snapshot(n.t);
    const d = delivery({ start: '2031-03-05T14:00:00.000000Z', end: '2031-03-05T14:30:00Z' });
    const bad = await expectUnauthorized(await post(n, d.body, { signWith: null }));
    expect(await expectUnauthorized(await post(n, d.body))).toEqual(bad);
    expect(await snapshot(n.t)).toEqual(before);
    expect(await holdsOfInvitee(n.t, d.uri)).toEqual([]);
  }, 60_000);

  it('while the billing state takes the feature away: the booking and its cancellation are recorded all the same', async () => {
    const k = await linked('calhk');
    await startTrialWithout(k.t.tenantId, ['schedule.calendly', 'schedule.core']);
    const d = delivery({ start: '2031-03-05T14:00:00.000000Z', end: '2031-03-05T14:30:00Z' });
    expect((await post(k, d.body)).status).toBe(204);
    const [hold] = await holdsOfInvitee(k.t, d.uri);
    expect(hold).toMatchObject({ state: 'confirmed', source: 'calendly' });
    const status = fieldsOf(k.t).fields.status;
    expect((await recordOf(k.t, hold?.booking_id as string))?.values[status]).toBe('confirmed');
    expect((await post(k, cancelOf(d.input))).status).toBe(204);
    // There once the feature is back, as it happened.
    await endTrial(k.t.tenantId);
    expect((await recordOf(k.t, hold?.booking_id as string))?.values[status]).toBe('cancelled');
  }, 60_000);

  it('a tenant that is not active: 401 for a proven delivery, nothing written', async () => {
    const c = await linked('calhc');
    const before = await snapshot(c.t);
    const d = delivery({ start: '2031-03-05T14:00:00.000000Z', end: '2031-03-05T14:30:00Z' });
    const bad = await expectUnauthorized(await post(c, d.body, { signWith: null }));
    await withConn('migrator', 'platform', (conn) =>
      conn.query("update platform.tenants set status = 'closed' where id = $1", [c.t.tenantId]),
    );
    expect(await expectUnauthorized(await post(c, d.body))).toEqual(bad);
    expect(await snapshot(c.t)).toEqual(before);
    expect(await holdsOfInvitee(c.t, d.uri)).toEqual([]);
  }, 60_000);
});

/** A member who reads only the bookings made in the app (`source` `manual`), not Calendly's. */
function appOnlyMember(t: ScheduleTenant): { store: RecordStore; actor: Actor } {
  const b = fieldsOf(t);
  const member: Actor = { userId: newId(), staffId: null, requestId: 'schedule-member' };
  const store = createRecordStore({
    db: t.db,
    schema: t.schema,
    policy: {
      types: {
        [b.typeId]: {
          read: {
            allow: true,
            when: {
              v: 1,
              root: { op: 'eq', left: { field: b.fields.source }, right: { value: 'manual' } },
            },
          },
          create: { allow: true },
          update: { allow: true },
          delete: { allow: false },
          hidden: [],
          readonly: [],
        },
      },
    },
    actor: member,
  });
  return { store, actor: member };
}

describe('the walking skeleton', () => {
  it('connect, a signed booking, the span busy, the slot refused, a signed cancel, the slot free again', async () => {
    // 1. Connect.
    const w = await linked('calhw');
    const bindings = bindingsOf(w.t);
    const settings = await readScheduleSettings(w.t.db);
    const sys = await scheduleRecords(w.t.tenantId);
    const slotsOf = (store: RecordStore) =>
      scheduleSlots({
        store,
        bindings,
        settings,
        now: NOW,
        calendarBusy: [],
        from: new Date('2031-03-04T05:00:00Z'),
        days: 1,
      });
    const START = '2031-03-04T15:00:00.000Z';
    const member = memberOf(w.t);
    const appOnly = appOnlyMember(w.t);
    const book = (who: { store: RecordStore; actor: Actor }, slotId: string) =>
      bookSlot({
        db: w.t.db,
        store: who.store,
        bindings,
        settings,
        actor: who.actor,
        now: NOW,
        calendarBusy: [],
        slotId,
        customer: { name: 'Ada Lovelace' },
        title: 'Intro call',
        commandId: newId(),
        source: 'manual',
      });
    const before = (await slotsOf(appOnly.store)).find(
      (s) => Date.parse(s.startsAt) === Date.parse(START),
    );
    expect(before).toBeDefined();
    const slotId = before?.id as string;

    // 2. A signed invitee.created.
    const d = delivery({
      start: '2031-03-04T15:00:00.000000Z',
      end: '2031-03-04T15:30:00.000000Z',
    });
    expect((await post(w, d.body)).status).toBe(204);

    // 3. The record through the system store; the span busy.
    const [hold] = await holdsOfInvitee(w.t, d.uri);
    const record = await sys.store.get(
      bindings.schedule_booking.typeId,
      hold?.booking_id as string,
    );
    expect(record?.values[bindings.schedule_booking.fields.source]).toBe('calendly');
    expect((await slotsOf(sys.store)).map((s) => Date.parse(s.startsAt))).not.toContain(
      Date.parse(START),
    );

    // 4. That span's slot id: `findSlot` refuses first.
    const unavailable = await book(member, slotId).catch((error: unknown) => error);
    expect(unavailable).toBeInstanceOf(ValidationError);
    expect((unavailable as ValidationError).issues).toEqual([
      { path: 'slotId', code: 'schedule_slot_unavailable' },
    ]);

    // 5. A slot id taken before the delivery, booked after it by a member who cannot read
    // Calendly's bookings: the slot still looks free to them, the hold refuses it.
    expect((await slotsOf(appOnly.store)).map((s) => s.id)).toContain(slotId);
    const taken = await book(appOnly, slotId).catch((error: unknown) => error);
    expect(taken).toBeInstanceOf(ScheduleSlotTakenError);
    expect((taken as ScheduleSlotTakenError).reason).toBe('schedule_slot_taken');

    // 6. A signed invitee.canceled.
    expect((await post(w, cancelOf(d.input))).status).toBe(204);
    const cancelled = await sys.store.get(
      bindings.schedule_booking.typeId,
      hold?.booking_id as string,
    );
    expect(cancelled?.values[bindings.schedule_booking.fields.status]).toBe('cancelled');

    // 7. The slot is free again, and books.
    expect((await slotsOf(sys.store)).map((s) => s.id)).toContain(slotId);
    const booked = await book(member, slotId);
    expect(booked.values[bindings.schedule_booking.fields.starts_at]).toBe(START);
  }, 60_000);
});
