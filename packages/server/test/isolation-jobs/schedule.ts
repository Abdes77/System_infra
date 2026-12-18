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
import { getTenantDb } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { bindSchedule } from '../../src/schedule/binding.ts';
import { connectCalendly, readCalendly } from '../../src/schedule/calendly.ts';
import { scheduleRecords } from '../../src/schedule/records.ts';
import {
  addCalendlyConnection,
  CALENDLY_FEATURES,
  type CalendlyFake,
  startCalendlyFake,
} from '../schedule/calendly-support.ts';
import type { JobCaseIds, JobInputs } from './types.ts';

const SWEEP_TOPIC = 'job.schedule.holds.sweep';
const SYNC_TOPIC = 'job.schedule.calendly.sync';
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
};
