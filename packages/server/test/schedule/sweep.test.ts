// The schedule `schedule.holds.sweep` (step TSCHS08; autobuild/SPEC.md Q37.37): each rule on the
// real database, run through the job queue (`runJobsUntilIdle`), as `docs/HOWTO.md` "Add a job"
// says. Holds are written as rows and their records through the schedule's system store.

import { commitChange, ForbiddenError, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { configureJobs, jobByName, jobEvent, registeredSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { bookSlot } from '../../src/schedule/book.ts';
import {
  applyCalendlyDelivery,
  parseCalendlyDelivery,
} from '../../src/schedule/calendly-events.ts';
import { ScheduleBindingError, scheduleRecords } from '../../src/schedule/records.ts';
import { readScheduleSettings } from '../../src/schedule/settings.ts';
import { scheduleSlots } from '../../src/schedule/slots.ts';
import {
  CANCEL_KEPT_DAYS,
  HELD_AFTER_SECONDS,
  RECHECK_AFTER_SECONDS,
  SCHEDULE_HOLDS_SWEEP_JOB,
  SWEEP_BATCH,
  SWEEP_EVERY_SECONDS,
} from '../../src/schedule/sweep.ts';
import { calendlyInviteeDelivery, inviteeUri } from './calendly-fixtures.ts';
import {
  actor,
  asMigrator,
  grantFeatures,
  holdsOf,
  inChange,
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
  configureJobs({});
});

const tenants: string[] = [];
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

beforeAll(() => {
  resetJobs();
  registerServerJobs();
});

afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenants]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenants]);
  });
  resetJobs();
}, 30_000);

async function fresh(bind = true): Promise<ScheduleTenant> {
  const t = await scheduleTenant('schsweep', { bind });
  tenants.push(t.tenantId);
  if (bind) await setRules(t, testRules());
  return t;
}

/**
 * Queues one run of the sweep for the tenant, runs the queue until it is idle and answers the
 * runs of the event it wrote. The file's scratch queue also hands back jobs of earlier tests that
 * became ready meanwhile (the continuation an `again` queued one second later), so a run counts
 * only when its tenant and its outbox id are this call's.
 */
async function sweep(t: ScheduleTenant) {
  const event = jobEvent(SCHEDULE_HOLDS_SWEEP_JOB, {});
  await commitChange(t.db as TenantDb, {
    actor,
    action: 'scheduletest.sweep',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {},
    audit: () => ({}),
    events: () => [event],
  });
  const [written] = await asMigrator<{ id: string }>(
    t.tenantId,
    `select id::text as id from tenant.outbox
      where tenant_id = $1::uuid and topic = $2
      order by created_at desc, id desc limit 1`,
    [t.tenantId, event.topic],
  );
  if (!written) throw new Error('the sweep event was not written');
  const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
  return ran.filter(
    (r) => r.job === SCHEDULE_HOLDS_SWEEP_JOB && r.tenantId === t.tenantId && r.ref === written.id,
  );
}

interface HoldSpec {
  bookingId?: string;
  state?: 'held' | 'confirmed' | 'cancelled';
  startsAt: Date;
  endsAt?: Date;
  /** How long ago the hold was made. */
  ageSeconds?: number;
}

/** A hold row, made `ageSeconds` ago, `updated_at` as old. */
async function addHold(t: ScheduleTenant, spec: HoldSpec): Promise<string> {
  const bookingId = spec.bookingId ?? newId();
  const typeId = t.bindings?.schedule_booking.typeId as string;
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.schedule_holds
         (tenant_id, booking_id, type_id, starts_at, ends_at, state, source, created_at, updated_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4::timestamptz, $5::timestamptz, $6, 'manual',
         now() - make_interval(secs => $7), now() - make_interval(secs => $7))`,
      [
        tx.tenantId,
        bookingId,
        typeId,
        spec.startsAt.toISOString(),
        (spec.endsAt ?? new Date(spec.startsAt.getTime() + 30 * MINUTE)).toISOString(),
        spec.state ?? 'confirmed',
        spec.ageSeconds ?? 3600,
      ],
    ),
  );
  return bookingId;
}

/** The booking record of a hold, through the schedule's system store. */
async function addRecord(
  t: ScheduleTenant,
  bookingId: string,
  startsAt: Date,
  endsAt: Date = new Date(startsAt.getTime() + 30 * MINUTE),
  status = 'confirmed',
) {
  const { store, bindings } = await scheduleRecords(t.tenantId);
  const b = bindings.schedule_booking;
  return store.create(b.typeId, {
    id: bookingId,
    values: {
      [b.fields.title]: 'Intro call',
      [b.fields.starts_at]: startsAt.toISOString(),
      [b.fields.ends_at]: endsAt.toISOString(),
      [b.fields.status]: status,
      [b.fields.customer_name]: 'Ada',
      [b.fields.source]: 'manual',
    },
  });
}

/** The tenant's holds by booking id. */
async function holdMap(t: ScheduleTenant) {
  return new Map((await holdsOf(t.tenantId)).map((h) => [h.booking_id, h]));
}

const updatedAtOf = (t: ScheduleTenant, bookingId: string) =>
  asMigrator<{ updated_at: Date }>(
    t.tenantId,
    'select updated_at from tenant.schedule_holds where booking_id = $1::uuid',
    [bookingId],
  ).then((rows) => rows[0]?.updated_at.toISOString());

const sweepAudits = (t: ScheduleTenant) =>
  asMigrator<{ detail: Record<string, unknown> }>(
    t.tenantId,
    `select detail from tenant.audit_log where action = $1 order by at`,
    [SCHEDULE_HOLDS_SWEEP_JOB],
  );

/** A start `days` ahead at 10:00 UTC and its record-free slot of `n` half hours. */
const at = (days: number, halfHours = 0) =>
  new Date(Math.floor(Date.now() / HOUR) * HOUR + days * 24 * HOUR + halfHours * 30 * MINUTE);

describe('schedule.holds.sweep: the schedule', () => {
  it('runs every 600 seconds on the automation queue with the feature schedule.core', () => {
    expect(jobByName(SCHEDULE_HOLDS_SWEEP_JOB)).toMatchObject({
      queue: 'automation',
      feature: 'schedule.core',
    });
    const schedule = registeredSchedules().find((s) => s.name === SCHEDULE_HOLDS_SWEEP_JOB);
    expect(schedule?.everySeconds).toBe(SWEEP_EVERY_SECONDS);
    expect(SWEEP_EVERY_SECONDS).toBe(600);
    expect(HELD_AFTER_SECONDS).toBe(600);
    expect(SWEEP_BATCH).toBe(500);
  });
});

describe('schedule.holds.sweep: the rules', () => {
  it('rule 1: a held hold older than 10 minutes without its record is deleted', async () => {
    const t = await fresh();
    const old = await addHold(t, { state: 'held', startsAt: at(2), ageSeconds: 11 * 60 });
    const [run] = await sweep(t);
    expect(run?.outcome).toBe('done');
    expect((await holdMap(t)).has(old)).toBe(false);
    const [audit] = await sweepAudits(t);
    expect(audit?.detail).toMatchObject({ deleted: [old] });
  });

  it('a held hold younger than 10 minutes without a record is left untouched by every rule', async () => {
    const t = await fresh();
    const young = await addHold(t, { state: 'held', startsAt: at(2), ageSeconds: 9 * 60 });
    const before = (await holdMap(t)).get(young);
    const stamp = await updatedAtOf(t, young);
    // Beside it, every other rule has work, so the run commits.
    const gone = await addHold(t, { state: 'held', startsAt: at(3), ageSeconds: 3600 });
    await sweep(t);
    const after = await holdMap(t);
    expect(after.has(gone)).toBe(false);
    expect(after.get(young)).toEqual(before);
    expect(await updatedAtOf(t, young)).toBe(stamp);
  });

  it('a held hold whose record is cancelled is left as it is', async () => {
    const t = await fresh();
    const start = at(2);
    const id = await addHold(t, { state: 'held', startsAt: start, ageSeconds: 3600 });
    await addRecord(t, id, start, undefined, 'cancelled');
    const stamp = await updatedAtOf(t, id);
    await sweep(t);
    expect((await holdMap(t)).get(id)?.state).toBe('held');
    expect(await updatedAtOf(t, id)).toBe(stamp);
  });

  it('rule 2: a held hold whose record exists and is not cancelled becomes confirmed, of any age', async () => {
    const t = await fresh();
    const a = at(2);
    const b = at(3);
    const young = await addHold(t, { state: 'held', startsAt: a, ageSeconds: 30 });
    const old = await addHold(t, { state: 'held', startsAt: b, ageSeconds: 3600 });
    await addRecord(t, young, a);
    await addRecord(t, old, b);
    await sweep(t);
    const holds = await holdMap(t);
    expect(holds.get(young)?.state).toBe('confirmed');
    expect(holds.get(old)?.state).toBe('confirmed');
    const [audit] = await sweepAudits(t);
    expect(((audit?.detail.confirmed ?? []) as string[]).sort()).toEqual([old, young].sort());
  });

  it('rule 3: a confirmed future hold whose record is cancelled or deleted becomes cancelled', async () => {
    const t = await fresh();
    const a = at(2);
    const b = at(3);
    const c = at(4);
    const cancelledRecord = await addHold(t, { startsAt: a });
    await addRecord(t, cancelledRecord, a, undefined, 'cancelled');
    const deletedRecord = await addHold(t, { startsAt: b });
    await addRecord(t, deletedRecord, b);
    const { store, bindings } = await scheduleRecords(t.tenantId);
    await store.remove(bindings.schedule_booking.typeId, deletedRecord, { expectedVersion: 1 });
    const live = await addHold(t, { startsAt: c });
    await addRecord(t, live, c);
    await sweep(t);
    const holds = await holdMap(t);
    expect(holds.get(cancelledRecord)?.state).toBe('cancelled');
    expect(holds.get(deletedRecord)?.state).toBe('cancelled');
    expect(holds.get(live)?.state).toBe('confirmed');
  });

  /** The hold of a Calendly invitee as a stop before its record leaves it, an hour old. */
  async function halfBooked(t: ScheduleTenant) {
    const input = {
      event: 'invitee.created' as const,
      inviteeUuid: newId(),
      eventUuid: newId(),
      start: at(2).toISOString(),
      end: new Date(at(2).getTime() + 30 * MINUTE).toISOString(),
    };
    const deliver = (event: 'invitee.created' | 'invitee.canceled') => {
      const parsed = parseCalendlyDelivery(calendlyInviteeDelivery({ ...input, event }));
      if (parsed === null) throw new Error('unreadable delivery');
      return applyCalendlyDelivery(t.tenantId, parsed);
    };
    const id = await addHold(t, { startsAt: new Date(input.start) });
    await asMigrator(
      t.tenantId,
      `update tenant.schedule_holds set source = 'calendly', external_id = $3, command_id = $4::uuid
        where tenant_id = $1::uuid and booking_id = $2::uuid`,
      [t.tenantId, id, inviteeUri(input.eventUuid, input.inviteeUuid), newId()],
    );
    await sweep(t);
    expect((await holdMap(t)).get(id)?.state).toBe('cancelled');
    const record = async () => {
      const { store, bindings } = await scheduleRecords(t.tenantId);
      const { typeId, fields } = bindings.schedule_booking;
      const row = await store.get(typeId, id);
      return {
        status: row?.values[fields.status],
        remove: () => store.remove(typeId, id, { expectedVersion: row?.version as number }),
      };
    };
    return { id, deliver, record };
  }

  it('G10: a Calendly delivery sent again heals the hold rule 3 cancelled for want of its record', async () => {
    const t = await fresh();
    const { id, deliver, record } = await halfBooked(t);
    expect(await deliver('invitee.created')).toBe('finished');
    expect((await holdMap(t)).get(id)?.state).toBe('confirmed');
    expect((await record()).status).toBe('confirmed');
    // The next sweep leaves it, and one more delivery changes nothing.
    await sweep(t);
    expect((await holdMap(t)).get(id)?.state).toBe('confirmed');
    expect(await deliver('invitee.created')).toBe('unchanged');

    // Deleted by a member: the same delivery does not bring it back.
    await (await record()).remove();
    await asMigrator(
      t.tenantId,
      `update tenant.schedule_holds set updated_at = now() - interval '1 hour'
        where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    await sweep(t);
    expect((await holdMap(t)).get(id)?.state).toBe('cancelled');
    expect(await deliver('invitee.created')).toBe('unchanged');
    expect((await holdMap(t)).get(id)?.state).toBe('cancelled');
  });

  it('G11: a cancel of a booking without its record is remembered, and forgotten after its days', async () => {
    const t = await fresh();
    const { id, deliver, record } = await halfBooked(t);
    expect(await deliver('invitee.canceled')).toBe('cancelled');
    expect(await deliver('invitee.created')).toBe('unchanged');
    expect((await holdMap(t)).get(id)?.state).toBe('cancelled');
    expect((await record()).status).toBeUndefined();

    const age = (days: number) =>
      asMigrator(
        t.tenantId,
        `update tenant.schedule_holds set updated_at = now() - make_interval(days => $2::int, mins => 1)
          where tenant_id = $1::uuid`,
        [t.tenantId, days],
      );
    await age(CANCEL_KEPT_DAYS - 1);
    await sweep(t);
    expect((await holdMap(t)).has(id)).toBe(true);
    // A booking of Calendly that was cancelled here keeps its hold, however old.
    const booked = await addHold(t, { startsAt: at(5), state: 'cancelled' });
    await asMigrator(
      t.tenantId,
      `update tenant.schedule_holds set source = 'calendly', command_id = $3::uuid
        where tenant_id = $1::uuid and booking_id = $2::uuid`,
      [t.tenantId, booked, newId()],
    );
    await age(CANCEL_KEPT_DAYS);
    await sweep(t);
    expect((await holdMap(t)).has(id)).toBe(false);
    expect((await holdMap(t)).has(booked)).toBe(true);
  });

  it('rule 3 never cancels a past hold, a live booking, or a young hold whose record is not written yet', async () => {
    const t = await fresh();
    const past = new Date(Date.now() - 3 * HOUR);
    const pastHold = await addHold(t, {
      startsAt: past,
      endsAt: new Date(past.getTime() + 30 * MINUTE),
    });
    const young = await addHold(t, { startsAt: at(2), ageSeconds: 30 });
    const liveStart = at(3);
    const live = await addHold(t, { startsAt: liveStart });
    await addRecord(t, live, liveStart);
    await sweep(t);
    const holds = await holdMap(t);
    expect(holds.get(pastHold)?.state).toBe('confirmed');
    expect(holds.get(young)?.state).toBe('confirmed');
    expect(holds.get(live)?.state).toBe('confirmed');
  });

  it('rule 4: a confirmed future hold takes the changed times of its record, through writeHold', async () => {
    const t = await fresh();
    const start = at(2);
    const id = await addHold(t, { startsAt: start });
    const record = await addRecord(t, id, start);
    const { store, bindings } = await scheduleRecords(t.tenantId);
    const b = bindings.schedule_booking;
    const moved = at(2, 6);
    const movedEnd = new Date(moved.getTime() + 45 * MINUTE);
    await store.update(b.typeId, id, {
      expectedVersion: record.version,
      values: {
        [b.fields.starts_at]: moved.toISOString(),
        [b.fields.ends_at]: movedEnd.toISOString(),
      },
    });
    await sweep(t);
    const hold = (await holdMap(t)).get(id);
    expect(hold?.state).toBe('confirmed');
    expect(hold?.starts_at.toISOString()).toBe(moved.toISOString());
    expect(hold?.ends_at.toISOString()).toBe(movedEnd.toISOString());
    const [audit] = await sweepAudits(t);
    expect(audit?.detail).toMatchObject({ moved: [id], skipped: [] });
  });

  it('a move refused for overlap is skipped and counted while the run commits its other changes', async () => {
    const t = await fresh();
    const first = at(2);
    const second = at(2, 4);
    const holdA = await addHold(t, { startsAt: first });
    await addRecord(t, holdA, first);
    const holdB = await addHold(t, { startsAt: second });
    const recordB = await addRecord(t, holdB, second);
    // B's record is moved onto A's time: writeHold refuses (`schedule_slot_taken`).
    const { store, bindings } = await scheduleRecords(t.tenantId);
    const b = bindings.schedule_booking;
    await store.update(b.typeId, holdB, {
      expectedVersion: recordB.version,
      values: {
        [b.fields.starts_at]: new Date(first.getTime() + 10 * MINUTE).toISOString(),
        [b.fields.ends_at]: new Date(first.getTime() + 40 * MINUTE).toISOString(),
      },
    });
    // Another change of the same run: a hold without its record, old enough to be deleted.
    const stray = await addHold(t, { state: 'held', startsAt: at(5), ageSeconds: 3600 });
    const [run] = await sweep(t);
    expect(run?.outcome).toBe('done');
    const holds = await holdMap(t);
    expect(holds.has(stray)).toBe(false);
    expect(holds.get(holdB)?.starts_at.toISOString()).toBe(second.toISOString());
    expect(holds.get(holdB)?.state).toBe('confirmed');
    const [audit] = await sweepAudits(t);
    expect(audit?.detail).toMatchObject({ deleted: [stray], skipped: [holdB], moved: [] });
    // The skipped hold is read again later, not at once: a second run finds nothing to do.
    await sweep(t);
    expect(await sweepAudits(t)).toHaveLength(1);
    expect((await holdMap(t)).get(holdB)?.starts_at.toISOString()).toBe(second.toISOString());
  });

  it('a confirmed hold that is as its record says is looked at once, then left for RECHECK_AFTER_SECONDS', async () => {
    const t = await fresh();
    const start = at(2);
    const id = await addHold(t, { startsAt: start });
    await addRecord(t, id, start);
    const stamp = await updatedAtOf(t, id);
    await sweep(t);
    expect(await updatedAtOf(t, id)).not.toBe(stamp);
    expect((await holdMap(t)).get(id)?.state).toBe('confirmed');
    expect(await sweepAudits(t)).toHaveLength(1);
    await sweep(t);
    expect(await sweepAudits(t)).toHaveLength(1);
    expect(RECHECK_AFTER_SECONDS).toBe(300);
  });
});

describe('schedule.holds.sweep: the batch and the tenant', () => {
  it('reads at most 500 holds, oldest first, and asks to run again when more remain', async () => {
    const t = await fresh();
    const typeId = t.bindings?.schedule_booking.typeId as string;
    // 501 confirmed future holds without records, all old enough to count as holds whose record
    // is gone; the youngest (the one that must remain) is made last.
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.schedule_holds
           (tenant_id, booking_id, type_id, starts_at, ends_at, state, source, created_at, updated_at)
         select $1::uuid, gen_random_uuid(), $2::uuid,
                now() + make_interval(days => 2, mins => n * 40),
                now() + make_interval(days => 2, mins => n * 40 + 30),
                'confirmed', 'manual',
                now() - make_interval(hours => 2) + make_interval(secs => n),
                now() - make_interval(hours => 2) + make_interval(secs => n)
           from generate_series(1, $3::int) n`,
        [tx.tenantId, typeId, SWEEP_BATCH + 1],
      ),
    );
    const first = await sweep(t);
    expect(first.map((r) => r.outcome)).toEqual(['again']);
    const afterFirst = await holdsOf(t.tenantId);
    expect(afterFirst.filter((h) => h.state === 'cancelled')).toHaveLength(SWEEP_BATCH);
    const left = afterFirst.filter((h) => h.state === 'confirmed');
    expect(left).toHaveLength(1);
    // The one left is the youngest of the 501.
    const youngest = Math.max(...afterFirst.map((h) => h.starts_at.getTime()));
    expect(left[0]?.starts_at.getTime()).toBe(youngest);
    const second = await sweep(t);
    expect(second.map((r) => r.outcome)).toEqual(['done']);
    expect((await holdsOf(t.tenantId)).filter((h) => h.state === 'confirmed')).toHaveLength(0);
  }, 120_000);

  it('a tenant without a usable binding is skipped: the run ends and no hold is read or changed', async () => {
    const t = await fresh(false);
    await grantFeatures(t.tenantId, ['schedule.core']);
    // A hold row of an unbound tenant (a stale binding left it): nothing may touch it.
    const id = await inChange(t.db, async (tx) => {
      const bookingId = newId();
      await tx.query(
        `insert into tenant.schedule_holds
           (tenant_id, booking_id, type_id, starts_at, ends_at, state, source, created_at)
         values ($1::uuid, $2::uuid, $3::uuid, now() + interval '2 days',
                 now() + interval '2 days 30 minutes', 'held', 'manual', now() - interval '1 hour')`,
        [tx.tenantId, bookingId, newId()],
      );
      return bookingId;
    });
    await expect(scheduleRecords(t.tenantId)).rejects.toBeInstanceOf(ScheduleBindingError);
    const [run] = await sweep(t);
    expect(run?.outcome).toBe('done');
    expect((await holdMap(t)).get(id)?.state).toBe('held');
    expect(await sweepAudits(t)).toHaveLength(0);
  });

  it("another tenant's holds are neither read nor changed by this tenant's run", async () => {
    const a = await fresh();
    const b = await fresh();
    const stray = await addHold(b, { state: 'held', startsAt: at(2), ageSeconds: 3600 });
    const own = await addHold(a, { state: 'held', startsAt: at(2), ageSeconds: 3600 });
    await sweep(a);
    expect((await holdMap(a)).has(own)).toBe(false);
    expect((await holdMap(b)).get(stray)?.state).toBe('held');
    expect(await sweepAudits(b)).toHaveLength(0);
  });
});

describe('schedule.holds.sweep: a book in progress (step TSCHS12)', () => {
  // F-33: a refused book sent again more than 10 minutes later moves its old hold back to
  // `held` through `writeHold`. The sweep counted a `held` hold's age from `created_at`, so a run
  // between that hold and the booking record deleted the hold of a booking being made: the record
  // was written and the time it books was free for anyone else.
  it('F-33: a refused book sent again after 10 minutes keeps its hold when the sweep runs before its record', async () => {
    const t = await fresh();
    const sys = await scheduleRecords(t.tenantId);
    const settings = await readScheduleSettings(t.db);
    const now = new Date();
    const [slot] = await scheduleSlots({
      store: sys.store,
      bindings: sys.bindings,
      settings,
      now,
      calendarBusy: [],
    });
    if (!slot) throw new Error('no free slot ahead');
    const commandId = newId();
    const book = (store: RecordStore) =>
      bookSlot({
        db: t.db,
        store,
        bindings: sys.bindings,
        settings,
        actor,
        now,
        calendarBusy: [],
        slotId: slot.id,
        customer: { name: 'Ada' },
        title: 'Intro call',
        commandId,
        source: 'ai',
      });

    // The record write is refused: the hold is released.
    const refusing: RecordStore = {
      ...sys.store,
      create: async () => {
        throw new ForbiddenError();
      },
    };
    await expect(book(refusing)).rejects.toBeInstanceOf(ForbiddenError);
    const [first] = await holdsOf(t.tenantId);
    expect(first?.state).toBe('cancelled');

    // Twenty minutes later the same command is sent again; the sweep runs after the hold is taken
    // again and before the record is written.
    await asMigrator(
      t.tenantId,
      `update tenant.schedule_holds
          set created_at = now() - interval '20 minutes', updated_at = now() - interval '20 minutes'
        where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    let runs = 0;
    const sweepFirst: RecordStore = {
      ...sys.store,
      create: async (typeId, input) => {
        // Only this tenant's runs: the shared scratch queue can hand back another tenant's job.
        runs += (await sweep(t)).filter((r) => r.tenantId === t.tenantId).length;
        return sys.store.create(typeId, input);
      },
    };
    const record = await book(sweepFirst);
    expect(runs).toBe(1);
    expect(record.id).toBe(first?.booking_id);
    const holds = await holdsOf(t.tenantId);
    expect(holds.map((h) => [h.booking_id, h.state])).toEqual([[record.id, 'confirmed']]);
  });

  it('F-33: a half-done book sent again after 10 minutes keeps its hold when the sweep runs before its record', async () => {
    // The review of TSCHS12: the same race through the other replay. A book that stopped after
    // its hold (a crash, not a refusal) leaves the hold `held`; the same command sent later
    // finishes it with the same ids, and must take the hold again first, or the sweep deletes it
    // while the record is being written.
    const t = await fresh();
    const sys = await scheduleRecords(t.tenantId);
    const settings = await readScheduleSettings(t.db);
    const now = new Date();
    const [slot] = await scheduleSlots({
      store: sys.store,
      bindings: sys.bindings,
      settings,
      now,
      calendarBusy: [],
    });
    if (!slot) throw new Error('no free slot ahead');
    const commandId = newId();
    const book = (store: RecordStore) =>
      bookSlot({
        db: t.db,
        store,
        bindings: sys.bindings,
        settings,
        actor,
        now,
        calendarBusy: [],
        slotId: slot.id,
        customer: { name: 'Ada' },
        title: 'Intro call',
        commandId,
        source: 'ai',
      });

    const crashing: RecordStore = {
      ...sys.store,
      create: async () => {
        throw new Error('connection lost');
      },
    };
    await expect(book(crashing)).rejects.toThrow('connection lost');
    const [first] = await holdsOf(t.tenantId);
    expect(first?.state).toBe('held');

    await asMigrator(
      t.tenantId,
      `update tenant.schedule_holds
          set created_at = now() - interval '20 minutes', updated_at = now() - interval '20 minutes'
        where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    let runs = 0;
    const sweepFirst: RecordStore = {
      ...sys.store,
      create: async (typeId, input) => {
        // Only this tenant's runs: the shared scratch queue can hand back another tenant's job.
        runs += (await sweep(t)).filter((r) => r.tenantId === t.tenantId).length;
        return sys.store.create(typeId, input);
      },
    };
    const record = await book(sweepFirst);
    expect(runs).toBe(1);
    expect(record.id).toBe(first?.booking_id);
    const holds = await holdsOf(t.tenantId);
    expect(holds.map((h) => [h.booking_id, h.state])).toEqual([[record.id, 'confirmed']]);
  });

  it('F-33: a held hold that became held again less than 10 minutes ago is not deleted, however old it is', async () => {
    const t = await fresh();
    const id = await addHold(t, { state: 'held', startsAt: at(2), ageSeconds: 3600 });
    await asMigrator(
      t.tenantId,
      `update tenant.schedule_holds set updated_at = now() - interval '1 minute'
        where tenant_id = $1::uuid and booking_id = $2::uuid`,
      [t.tenantId, id],
    );
    const gone = await addHold(t, { state: 'held', startsAt: at(3), ageSeconds: 3600 });
    await sweep(t);
    const after = await holdMap(t);
    expect(after.has(gone)).toBe(false);
    expect(after.get(id)?.state).toBe('held');
  });
});
