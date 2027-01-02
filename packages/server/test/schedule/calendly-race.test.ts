// A cancel and a create of one Calendly invitee at the same time (review of chain F's repairs 9,
// S1): whatever lands between the hold and the record, the booking of a cancelled meeting ends
// cancelled or is never written. The schedule's store is wrapped, so that a delivery can be applied
// at the very moment before or after one of its calls.
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import {
  applyCalendlyDelivery,
  parseCalendlyDelivery,
} from '../../src/schedule/calendly-events.ts';
import { scheduleRecords } from '../../src/schedule/records.ts';
import { calendlyInviteeDelivery } from './calendly-fixtures.ts';
import { asMigrator, type ScheduleTenant, scheduleTenant, setRules, testRules } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

type Moment = 'before create' | 'after create' | 'after get';
const hooks = vi.hoisted(() => ({ at: new Map<string, () => Promise<void>>() }));
/** Runs `run` once, at the next `moment` of any store. */
const once = (moment: Moment, run: () => Promise<unknown>) =>
  hooks.at.set(moment, async () => {
    hooks.at.delete(moment);
    await run();
  });

vi.mock('../../src/schedule/records.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/schedule/records.ts')>();
  const wrapped: typeof real.scheduleRecords = async (...args) => {
    const records = await real.scheduleRecords(...args);
    const { store } = records;
    return {
      ...records,
      store: {
        ...store,
        create: async (typeId, input) => {
          await hooks.at.get('before create')?.();
          const row = await store.create(typeId, input);
          await hooks.at.get('after create')?.();
          return row;
        },
        get: async (typeId, id) => {
          const row = await store.get(typeId, id);
          await hooks.at.get('after get')?.();
          return row;
        },
      },
    };
  };
  return { ...real, scheduleRecords: wrapped };
});

let t: ScheduleTenant;
beforeAll(async () => {
  t = await scheduleTenant('schrace', { bind: true });
  await setRules(t, testRules());
}, 60_000);
beforeEach(() => hooks.at.clear());

let day = 1;
function invitee() {
  day += 1;
  const start = new Date(Date.now() + day * 24 * 3_600_000);
  const input = {
    inviteeUuid: newId(),
    eventUuid: newId(),
    start: start.toISOString(),
    end: new Date(start.getTime() + 30 * 60_000).toISOString(),
  };
  return (event: 'invitee.created' | 'invitee.canceled') => {
    const parsed = parseCalendlyDelivery(calendlyInviteeDelivery({ ...input, event }));
    if (parsed === null) throw new Error('unreadable delivery');
    return applyCalendlyDelivery(t.tenantId, parsed);
  };
}

/** The newest hold and the status of its record (undefined: no record). */
async function newest() {
  const [hold] = await asMigrator<{ booking_id: string; state: string; command_id: string | null }>(
    t.tenantId,
    `select booking_id::text, state, command_id::text from tenant.schedule_holds
      where tenant_id = $1::uuid order by created_at desc, booking_id desc limit 1`,
    [t.tenantId],
  );
  if (!hold) throw new Error('no hold');
  const { store, bindings } = await scheduleRecords(t.tenantId);
  const { typeId, fields } = bindings.schedule_booking;
  const row = await store.get(typeId, hold.booking_id);
  return { ...hold, record: row?.values[fields.status] };
}

/** The state a stop before the record and then the sweep leave: a cancelled hold with its ids. */
async function halfBooked(deliver: ReturnType<typeof invitee>) {
  once('before create', async () => {
    throw new Error('stopped here');
  });
  await expect(deliver('invitee.created')).rejects.toThrow('stopped here');
  await asMigrator(
    t.tenantId,
    `update tenant.schedule_holds set state = 'cancelled'
      where tenant_id = $1::uuid and booking_id = $2::uuid`,
    [t.tenantId, (await newest()).booking_id],
  );
}

it('created: a cancel between the hold and the record leaves no booking', async () => {
  const deliver = invitee();
  once('before create', async () => expect(await deliver('invitee.canceled')).toBe('cancelled'));
  expect(await deliver('invitee.created')).toBe('unchanged');
  expect(await newest()).toMatchObject({ state: 'cancelled', command_id: null, record: undefined });
  expect(await deliver('invitee.created')).toBe('unchanged');
});

it('repeat: a cancel between the hold and the record leaves no booking', async () => {
  const deliver = invitee();
  await halfBooked(deliver);
  once('before create', async () => expect(await deliver('invitee.canceled')).toBe('cancelled'));
  expect(await deliver('invitee.created')).toBe('unchanged');
  expect(await newest()).toMatchObject({ state: 'cancelled', command_id: null, record: undefined });
});

it('a cancel that saw no record cancels the one written before it could commit', async () => {
  const deliver = invitee();
  await halfBooked(deliver);
  once('after get', async () => expect(await deliver('invitee.created')).toBe('finished'));
  expect(await deliver('invitee.canceled')).toBe('cancelled');
  expect(await newest()).toMatchObject({ state: 'cancelled', record: 'cancelled' });
  expect(await deliver('invitee.created')).toBe('unchanged');
  expect(await newest()).toMatchObject({ state: 'cancelled', record: 'cancelled' });
});

it('repeat: a cancel after the record is not undone when the hold is made live again', async () => {
  const deliver = invitee();
  await halfBooked(deliver);
  once('after create', async () => expect(await deliver('invitee.canceled')).toBe('cancelled'));
  await deliver('invitee.created');
  expect(await newest()).toMatchObject({ state: 'cancelled', record: 'cancelled' });
});

it('without a cancel the record is written and the hold is live', async () => {
  const deliver = invitee();
  await halfBooked(deliver);
  expect(await deliver('invitee.created')).toBe('finished');
  expect(await newest()).toMatchObject({ state: 'confirmed', record: 'confirmed' });
});
