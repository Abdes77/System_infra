// The schedule's system store (step TSCHS04a; design part 37 M3 and 6; Q37.34):
// `scheduleRecords` refuses a tenant without a usable binding, writes and reads the bound booking
// type as the system, and throws for any other type id on every method, `getMany`, `labels`,
// `history` and a query object included, before the record store is reached.
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { createRecordStore, type RecordStore, type SchemaView } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bindInbox } from '../../src/inbox/binding.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { bindSchedule } from '../../src/schedule/binding.ts';
import {
  ScheduleBindingError,
  type ScheduleRecords,
  ScheduleTypeNotBoundError,
  scheduleRecords,
} from '../../src/schedule/records.ts';
import {
  actor,
  asMigrator,
  BOOKING,
  bookingField,
  DEAL,
  LEAD,
  NOTE,
  type ScheduleTenant,
  scheduleTenant,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let t: ScheduleTenant;

beforeAll(async () => {
  t = await scheduleTenant('schrec', { bind: false });
}, 60_000);

/** Writes one booking through the schedule store. */
async function book({ store, bindings }: ScheduleRecords, title = 'Intro call') {
  const f = bindings.schedule_booking.fields;
  return store.create(bindings.schedule_booking.typeId, {
    id: newId(),
    values: {
      [f.title]: title,
      [f.starts_at]: '2031-01-02T09:00:00.000Z',
      [f.ends_at]: '2031-01-02T09:30:00.000Z',
      [f.status]: 'confirmed',
      [f.customer_email]: 'ada@example.test',
      [f.source]: 'calendly',
    },
  });
}

/** Every method of the store, called with `typeId`. */
const calls = (store: RecordStore, typeId: string, id: string) => ({
  list: () => store.list({ typeId }),
  get: () => store.get(typeId, id),
  totals: () => store.totals({ typeId, measures: [{ fn: 'count' }] }),
  labels: () => store.labels(typeId, [id]),
  getMany: () => store.getMany(typeId, [id]),
  create: () => store.create(typeId, { values: {} }),
  update: () => store.update(typeId, id, { expectedVersion: 1, values: {} }),
  remove: () => store.remove(typeId, id, { expectedVersion: 1 }),
  history: () => store.history(typeId, id),
});

const count = async (typeId: string) => {
  const all = createRecordStore({ db: t.db, schema: t.schema, policy: systemPolicy(), actor });
  const result = await all.totals({ typeId, measures: [{ fn: 'count' }] });
  return result.groups[0]?.values[0];
};

describe('scheduleRecords', () => {
  it('refuses a tenant without a binding: schedule_not_bound', async () => {
    const refused = await scheduleRecords(t.tenantId).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ScheduleBindingError);
    expect((refused as ScheduleBindingError).code).toBe('schedule_not_bound');
  });

  it('a bound inbox does not bind the schedule', async () => {
    await bindInbox(t.db, actor, t.schema);
    const refused = await scheduleRecords(t.tenantId).catch((e: unknown) => e);
    expect((refused as ScheduleBindingError).code).toBe('schedule_not_bound');
  });

  it('writes and reads the bound booking type as the system', async () => {
    await bindSchedule(t.db, actor, t.schema);
    const schedule = await scheduleRecords(t.tenantId);
    expect(schedule.bindings.schedule_booking.typeId).toBe(BOOKING);
    expect(schedule.bindings.schedule_booking.fields.title).toBe(bookingField(1));
    const b = schedule.bindings.schedule_booking;
    const booking = await book(schedule);
    expect(booking.createdBy).toBeNull();
    expect(await schedule.store.get(b.typeId, booking.id)).toMatchObject({ id: booking.id });
    const listed = await schedule.store.list({ typeId: b.typeId });
    expect(listed.rows.map((r) => r.id)).toEqual([booking.id]);
    const many = await schedule.store.getMany(b.typeId, [booking.id]);
    expect(many.map((r) => r.id)).toEqual([booking.id]);
    expect(await schedule.store.labels(b.typeId, [booking.id])).toEqual({
      [booking.id]: 'Intro call',
    });
    // The audit rows of the writes name no user, and the request id `schedule`.
    const audit = await asMigrator(
      t.tenantId,
      `select actor_user_id, request_id from tenant.audit_log
        where tenant_id = $1::uuid and object_id = $2`,
      [t.tenantId, booking.id],
    );
    expect(audit).toEqual([{ actor_user_id: null, request_id: 'schedule' }]);
  });

  it('throws on every method for a type id the tenant did not bind, and writes nothing', async () => {
    const schedule = await scheduleRecords(t.tenantId);
    // A deal of the tenant exists, so a refused read is not just an empty answer.
    const deal = await createRecordStore({
      db: t.db,
      schema: t.schema,
      policy: systemPolicy(),
      actor,
    }).create(DEAL, {
      values: {
        '0190f200-0000-7000-8000-000000011301': 'Big',
        '0190f200-0000-7000-8000-000000011305': 'lead',
      },
    });
    const deals = await count(DEAL);
    const bookings = await count(BOOKING);
    const inboxType = (await inboxRecords(t.tenantId)).bindings.lead.typeId;
    expect(inboxType).toBe(LEAD);
    const others = [DEAL, NOTE, LEAD, newId(), '', BOOKING.toUpperCase(), ` ${BOOKING}`];
    for (const typeId of others) {
      for (const [name, call] of Object.entries(calls(schedule.store, typeId, deal.id))) {
        await expect(call(), `${name} ${typeId}`).rejects.toBeInstanceOf(ScheduleTypeNotBoundError);
      }
    }
    // A type id that is not a string is refused the same way.
    for (const typeId of [undefined, null, 37201, { toString: () => BOOKING }]) {
      for (const [name, call] of Object.entries(
        calls(schedule.store, typeId as unknown as string, deal.id),
      )) {
        await expect(call(), `${name} ${String(typeId)}`).rejects.toBeInstanceOf(
          ScheduleTypeNotBoundError,
        );
      }
    }
    expect(await count(DEAL)).toBe(deals);
    expect(await count(BOOKING)).toBe(bookings);
  });

  it('a query object cannot show one type id to the check and another to the store', async () => {
    const schedule = await scheduleRecords(t.tenantId);
    for (const method of ['list', 'totals'] as const) {
      let reads = 0;
      const tricky = {
        measures: [{ fn: 'count' as const }],
        get typeId() {
          reads += 1;
          return reads === 1 ? BOOKING : DEAL;
        },
      };
      const result = await (method === 'list'
        ? schedule.store.list(tricky)
        : schedule.store.totals(tricky)
      ).catch((e: unknown) => e);
      // Either refused or answered for the checked (bound) type: never rows of the deal type.
      if (result instanceof Error) {
        expect(result, method).toBeInstanceOf(ScheduleTypeNotBoundError);
      } else if (method === 'list') {
        const rows = (result as { rows: { values: Record<string, unknown> }[] }).rows;
        for (const row of rows) expect(row.values).toHaveProperty(bookingField(1));
      } else {
        const totals = result as { groups: { values: unknown[] }[] };
        expect(totals.groups[0]?.values[0]).toBe(await count(BOOKING));
      }
    }
    // A query naming another type id directly is refused, whatever else it holds.
    await expect(
      schedule.store.list({ typeId: DEAL, filter: undefined } as never),
    ).rejects.toBeInstanceOf(ScheduleTypeNotBoundError);
    await expect(
      schedule.store.totals({ typeId: NOTE, measures: [{ fn: 'count' }] }),
    ).rejects.toBeInstanceOf(ScheduleTypeNotBoundError);
  });

  it('its bindings are frozen: changing them neither works nor widens the store', async () => {
    const schedule = await scheduleRecords(t.tenantId);
    const b = schedule.bindings as { schedule_booking: { typeId: string } };
    expect(() => {
      b.schedule_booking.typeId = DEAL;
    }).toThrow(TypeError);
    expect(Object.isFrozen(schedule.store)).toBe(true);
    await expect(schedule.store.list({ typeId: DEAL })).rejects.toBeInstanceOf(
      ScheduleTypeNotBoundError,
    );
  });

  it('a stale binding gives no store: schedule_binding_stale with the key', async () => {
    const withoutStatus: SchemaView = structuredClone(t.schema);
    const type = withoutStatus.types.find((x) => x.id === BOOKING);
    if (!type) throw new Error('no booking type');
    type.fields = type.fields.filter((f) => f.key !== 'status');
    const refused = await scheduleRecords(t.tenantId, {
      schemaOf: async () => withoutStatus,
    }).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ScheduleBindingError);
    expect((refused as ScheduleBindingError).code).toBe('schedule_binding_stale');
    expect((refused as ScheduleBindingError).issues).toEqual([
      { code: 'schedule_binding_stale', key: 'schedule_booking.status' },
    ]);
    const withoutType: SchemaView = {
      types: t.schema.types.filter((x) => x.id !== BOOKING),
    };
    const gone = await scheduleRecords(t.tenantId, { schemaOf: async () => withoutType }).catch(
      (e: unknown) => e,
    );
    expect((gone as ScheduleBindingError).issues).toEqual([
      { code: 'schedule_binding_stale', key: 'schedule_booking' },
    ]);
  });

  it('reads the binding anew on each call: the stored ids, not the keys of the moment', async () => {
    const schedule = await scheduleRecords(t.tenantId);
    const renamed: SchemaView = structuredClone(t.schema);
    for (const type of renamed.types) type.key = `x_${type.key}`;
    const again = await scheduleRecords(t.tenantId, { schemaOf: async () => renamed });
    expect(again.bindings).toEqual(schedule.bindings);
  });
});
