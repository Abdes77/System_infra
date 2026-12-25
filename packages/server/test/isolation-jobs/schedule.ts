// Isolation entries of the schedule's jobs (packages/server/src/schedule/jobs.ts; see README.md).
// Both jobs are schedules: they run on their queued topic with an empty payload and read none, so
// the events name A (an empty payload), B's ids with B's tenant, and C's tenant.
//
// `schedule.holds.sweep` reads and writes the rows of `tenant.schedule_holds` of the run's tenant
// only, and its records only by the holds' own booking ids through the schedule's system store.
// `setup` gives B and C one old `held` hold each without a record (B's under B's record id, C's
// under C's invitation id): the very row the sweep deletes, so a run that read or wrote another
// tenant's holds would change B or C. `prepare` binds the schedule in A (a tenant of the CRM template, which
// holds the booking type), and gives A the same stray hold plus a `held` hold whose record exists. `produced`
// asserts the real effects: A's stray hold is gone and its other hold is `confirmed`; it returns
// A's holds, which name no id of B or C.
//
// `schedule.calendly.sync` reads A's link row and calls Calendly (the fake of the test support,
// behind the real gate) for A's subscription only. `prepare` connects A against the fake and then
// makes the subscription disappear there, so the run has to delete (a `404`) and subscribe again.
// `produced` asserts that the calls were `webhook_get`, `current_user`, `webhook_delete`,
// `webhook_subscribe`, that A's row holds the new subscription, which is the only one alive, and
// returns the calls the fake recorded: they name A's subscription and callback URL only. The fake
// is closed there, which gives the gate back.
//
// `schedule.calendars.sync` reads A's calendar row and holds and calls the vendor (the fake of the
// test support, behind the real gate) with A's connection only. `setup` gives B and C a signed-in
// connection each with a token of its own, a chosen calendar that is there at the fake, a cache, a
// confirmed hold without an event and a cancelled one with an event: what a run that read another
// tenant's rows would call for. `prepare` gives A the same with a busy event and a booking of its
// own. `produced` asserts that every call carried A's token and named A's calendar, that A's cache
// and hold were written, and returns the calls.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { bindSchedule } from '../../src/schedule/binding.ts';
import { connectCalendly, readCalendly } from '../../src/schedule/calendly.ts';
import { scheduleRecords } from '../../src/schedule/records.ts';
import {
  addGoogleConnection,
  type CalendarFake,
  startCalendarFake,
} from '../schedule/calendar-fake.ts';
import {
  addCalendlyConnection,
  CALENDLY_FEATURES,
  type CalendlyFake,
  startCalendlyFake,
} from '../schedule/calendly-support.ts';
import type { JobCaseIds, JobInputs } from './types.ts';

const SWEEP_TOPIC = 'job.schedule.holds.sweep';
const SYNC_TOPIC = 'job.schedule.calendly.sync';
const CALENDARS_TOPIC = 'job.schedule.calendars.sync';
/** The calendar and the access token of each tenant at the fake calendars. */
const CALENDARS = {
  a: { id: 'k1-calendar-a', token: 'k1-google-access-a/5f1c+77e0=' },
  b: { id: 'k1-calendar-b', token: 'k1-google-access-b/5f1c+77e0=' },
  c: { id: 'k1-calendar-c', token: 'k1-google-access-c/5f1c+77e0=' },
};
const actor = { userId: null, staffId: null, requestId: 'k1-schedule-jobs' };

/** Plain SQL as the migrator with tenant `tenantId` set. */
function asMigrator<T = Record<string, unknown>>(
  tenantId: string,
  text: string,
  params: unknown[] = [],
) {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = (await c.query(text, params)) as T[];
    await c.query('commit');
    return rows;
  });
}

/** One `held` hold of an hour ago, 2 days ahead, under `bookingId` and a type id of nobody. */
const strayHold = (tenantId: string, bookingId: string, typeId: string) =>
  asMigrator(
    tenantId,
    `insert into tenant.schedule_holds
       (tenant_id, booking_id, type_id, starts_at, ends_at, state, source, created_at, updated_at)
     values ($1::uuid, $2::uuid, $3::uuid, now() + interval '2 days',
             now() + interval '2 days 30 minutes', 'held', 'manual',
             now() - interval '1 hour', now() - interval '1 hour')`,
    [tenantId, bookingId, typeId],
  );

const holdsOf = (tenantId: string) =>
  asMigrator<{ booking_id: string; state: string }>(
    tenantId,
    'select booking_id, state from tenant.schedule_holds order by booking_id',
  );

// What `prepare` of the sweep made in A.
let sweepA: { stray: string; confirmed: string } | null = null;
// The fake of Calendly's API and what `prepare` of the sync made in A.
let fake: CalendlyFake | null = null;
let syncA: { oldUri: string } | null = null;

// The fake of the calendars, and what `prepare` of the calendar sync made in A: the booking and the
// start of the busy event in its calendar.
let calendars: CalendarFake | null = null;
let calendarsA: { booking: string; busyFrom: string } | null = null;

/** A signed-in connection with the tenant's token, its calendar chosen, with a cached busy span. */
async function chooseCalendar(tenantId: string, of: { id: string; token: string }) {
  const connectionId = await addGoogleConnection(getTenantDb(tenantId), actor, of.token);
  await asMigrator(
    tenantId,
    `insert into tenant.schedule_calendars
       (tenant_id, connection_id, provider, calendar_id, busy_cache)
     values ($1::uuid, $2::uuid, 'google_calendar', $3,
             '[{"start": "2031-01-06T10:00:00.000Z", "end": "2031-01-06T11:00:00.000Z"}]')`,
    [tenantId, connectionId, of.id],
  );
}

/** A confirmed or cancelled hold 3 days ahead, `eventId` its event in the calendar. */
const calendarHold = (
  tenantId: string,
  hold: { id: string; typeId: string; state: string; eventId: string | null },
) =>
  asMigrator(
    tenantId,
    `insert into tenant.schedule_holds
       (tenant_id, booking_id, type_id, starts_at, ends_at, state, source, calendar_event_id)
     values ($1::uuid, $2::uuid, $3::uuid, now() + interval '3 days',
             now() + interval '3 days 30 minutes', $4, 'manual', $5)`,
    [tenantId, hold.id, hold.typeId, hold.state, hold.eventId],
  );

/** The ids of the fake's requests, as the entry returns them. */
const callsOf = (f: CalendlyFake) =>
  f.requests.map(({ op, req }) => ({ op, method: req.method, path: req.path, body: req.body }));

export const jobs: JobInputs = {
  'schedule.holds.sweep': {
    setup: async ({ b, c }: JobCaseIds) => {
      // The marks of B and C: an old held hold without a record, the row the sweep deletes.
      await strayHold(b.tenantId, b.recordId, b.typeId);
      await strayHold(c.tenantId, c.invitationId, c.invitationId);
    },
    prepare: async ({ a }) => {
      const db = getTenantDb(a.tenantId);
      // A is a tenant of the CRM template, whose booking type and fields it already holds.
      await bindSchedule(db, actor, await publishedSchema(a.tenantId));

      const { store, bindings } = await scheduleRecords(a.tenantId);
      const booking = bindings.schedule_booking;
      const typeId = booking.typeId;
      const stray = '0190f200-0000-7000-8000-00000000a501';
      const confirmed = '0190f200-0000-7000-8000-00000000a502';
      await strayHold(a.tenantId, stray, typeId);
      await strayHold(a.tenantId, confirmed, typeId);
      const starts = new Date(Date.now() + 2 * 24 * 3_600_000);
      await store.create(typeId, {
        id: confirmed,
        values: {
          [booking.fields.title]: 'Intro call',
          [booking.fields.starts_at]: starts.toISOString(),
          [booking.fields.ends_at]: new Date(starts.getTime() + 30 * 60_000).toISOString(),
          [booking.fields.status]: 'confirmed',
          [booking.fields.customer_name]: 'Ada',
          [booking.fields.source]: 'manual',
        },
      });
      sweepA = { stray, confirmed };
    },
    events: ({ b, c }) => [
      { topic: SWEEP_TOPIC, payload: {} },
      { topic: SWEEP_TOPIC, payload: { bookingId: b.recordId, tenantId: b.tenantId } },
      { topic: SWEEP_TOPIC, payload: { bookingId: c.invitationId, tenantId: c.tenantId } },
    ],
    produced: async ({ a }) => {
      if (!sweepA) throw new Error('schedule.holds.sweep: prepare did not run');
      const holds = await holdsOf(a.tenantId);
      if (holds.some((h) => h.booking_id === sweepA?.stray)) {
        throw new Error("the run did not delete A's old held hold without a record");
      }
      const kept = holds.find((h) => h.booking_id === sweepA?.confirmed);
      if (kept?.state !== 'confirmed') {
        throw new Error("the run did not confirm A's held hold whose record exists");
      }
      return holds;
    },
  },
  'schedule.calendly.sync': {
    setup: async () => {
      fake = await startCalendlyFake();
    },
    prepare: async ({ a }) => {
      if (!fake) throw new Error('schedule.calendly.sync: setup did not run');
      const db = getTenantDb(a.tenantId);
      const connectionId = await addCalendlyConnection(db, actor);
      await connectCalendly(db, actor, { connectionId, features: CALENDLY_FEATURES });
      const row = await readCalendly(db);
      if (row?.subscriptionUri == null) throw new Error('schedule.calendly.sync: A is not linked');
      syncA = { oldUri: row.subscriptionUri };
      // The subscription disappears at Calendly: the run has to make it again.
      fake.subscriptions.clear();
      fake.requests.length = 0;
      fake.made.length = 0;
    },
    events: ({ b, c }) => [
      { topic: SYNC_TOPIC, payload: {} },
      { topic: SYNC_TOPIC, payload: { subscription: b.recordId, tenantId: b.tenantId } },
      { topic: SYNC_TOPIC, payload: { tenantId: c.tenantId } },
    ],
    produced: async ({ a }) => {
      const f = fake;
      fake = null;
      if (!f || !syncA) throw new Error('schedule.calendly.sync: setup or prepare did not run');
      try {
        // Three events started three runs; the first made the subscription again, the others
        // found it alive. All calls name A's subscription.
        const row = await readCalendly(getTenantDb(a.tenantId));
        const ops = f.requests.map((r) => r.op);
        if (
          ops.slice(0, 4).join() !== 'webhook_get,current_user,webhook_delete,webhook_subscribe'
        ) {
          throw new Error(`the first run called ${ops.slice(0, 4).join()}`);
        }
        if (ops.slice(4).some((op) => op !== 'webhook_get')) {
          throw new Error(`a later run called ${ops.slice(4).join()}`);
        }
        const made = f.made[0];
        if (
          f.made.length !== 1 ||
          !made ||
          row?.subscriptionUri !== made ||
          made === syncA.oldUri
        ) {
          throw new Error("A's link does not hold the one new subscription");
        }
        if ([...f.subscriptions.keys()].join() !== made) {
          throw new Error("Calendly holds a subscription that is not A's new one");
        }
        if (row.syncedAt === null || row.errorCode !== null) {
          throw new Error("A's link was not marked as synced");
        }
        return callsOf(f);
      } finally {
        await f.close();
      }
    },
  },
  'schedule.calendars.sync': {
    setup: async ({ b, c }: JobCaseIds) => {
      calendars = await startCalendarFake();
      const f = calendars;
      for (const { id, token } of Object.values(CALENDARS)) {
        f.google.tokens.add(token);
        f.google.calendars.set(id, { summary: id, accessRole: 'owner', events: [] });
      }
      for (const [tenantId, typeId, of] of [
        [b.tenantId, b.typeId, CALENDARS.b],
        [c.tenantId, c.invitationId, CALENDARS.c],
      ] as const) {
        await chooseCalendar(tenantId, of);
        const eventId = `event-of-${of.id}`;
        await calendarHold(tenantId, { id: newId(), typeId, state: 'confirmed', eventId: null });
        await calendarHold(tenantId, { id: newId(), typeId, state: 'cancelled', eventId });
      }
    },
    prepare: async ({ a }) => {
      if (!calendars) throw new Error('schedule.calendars.sync: setup did not run');
      const db = getTenantDb(a.tenantId);
      await bindSchedule(db, actor, await publishedSchema(a.tenantId));
      const { store, bindings } = await scheduleRecords(a.tenantId);
      const { typeId, fields } = bindings.schedule_booking;
      await chooseCalendar(a.tenantId, CALENDARS.a);
      const booking = newId();
      const starts = new Date(Date.now() + 3 * 24 * 3_600_000);
      await store.create(typeId, {
        id: booking,
        values: {
          [fields.title]: 'Intro call',
          [fields.starts_at]: starts.toISOString(),
          [fields.ends_at]: new Date(starts.getTime() + 30 * 60_000).toISOString(),
          [fields.status]: 'confirmed',
          [fields.customer_name]: 'Ada',
          [fields.source]: 'manual',
        },
      });
      await calendarHold(a.tenantId, { id: booking, typeId, state: 'confirmed', eventId: null });
      const at = (hours: number) => ({
        dateTime: new Date(starts.getTime() + hours * 3_600_000).toISOString(),
      });
      calendars.google.calendars
        .get(CALENDARS.a.id)
        ?.events.push({ id: 'busy-of-a', status: 'confirmed', start: at(4), end: at(5) });
      calendarsA = { booking, busyFrom: at(4).dateTime };
    },
    events: ({ b, c }) => [
      { topic: CALENDARS_TOPIC, payload: {} },
      { topic: CALENDARS_TOPIC, payload: { calendar: CALENDARS.b.id, tenantId: b.tenantId } },
      { topic: CALENDARS_TOPIC, payload: { calendar: CALENDARS.c.id, tenantId: c.tenantId } },
    ],
    produced: async ({ a }) => {
      const f = calendars;
      calendars = null;
      if (!f || !calendarsA) {
        throw new Error('schedule.calendars.sync: setup or prepare did not run');
      }
      try {
        const { booking, busyFrom } = calendarsA;
        const calls = f.requests.map(({ op, req }) => ({ op, path: req.path, body: req.body }));
        for (const { req } of f.requests) {
          if (req.headers.authorization !== `Bearer ${CALENDARS.a.token}`) {
            throw new Error("a call did not carry A's token");
          }
          if (!req.path.includes(`/calendars/${CALENDARS.a.id}/`)) {
            throw new Error(`a call named another calendar: ${req.path}`);
          }
        }
        if (calls.filter((r) => r.op === 'create_event' && r.body.includes(booking)).length !== 1) {
          throw new Error("A's booking did not get exactly one event");
        }
        const [hold] = await asMigrator<{ event: string | null }>(
          a.tenantId,
          `select calendar_event_id as event from tenant.schedule_holds
            where booking_id = $1::uuid`,
          [booking],
        );
        if (!hold?.event) throw new Error("A's hold does not hold its event");
        const [row] = await asMigrator<{
          busy_cache: { start: string }[];
          error_code: string | null;
        }>(a.tenantId, 'select busy_cache, error_code from tenant.schedule_calendars');
        // The span `setup` cached is gone and the calendar's is there.
        if (!row?.busy_cache.some((s) => s.start === busyFrom) || row.error_code !== null) {
          throw new Error("A's busy time was not stored");
        }
        return { calls, row };
      } finally {
        await f.close();
      }
    },
  },
};
