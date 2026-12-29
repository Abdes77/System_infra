// The schedule's procedures (step TSCHS09; docs/design/part-37.md 4 and 5; autobuild/SPEC.md
// Q37.33, Q37.35, Q37.38): each procedure's happy path through the API; a tenant without
// `schedule.core` (or without `schedule.calendly`) gets NOT_FOUND; a member without `customize`
// gets FORBIDDEN on the settings and Calendly procedures; the member procedures answer
// `schedule_not_bound` and `schedule_binding_stale`; a viewer cannot book or cancel, a member who
// cannot read bookings gets NOT_FOUND, a booking of another tenant is NOT_FOUND; the same
// `commandId` books once; `schedule_slot_taken`, `schedule_slot_unavailable` and the settings
// version conflict; the Calendly link connected and disconnected against the fake of Calendly's
// API behind the real gate, another tenant's or another connector's connection NOT_FOUND, a
// refused call `schedule_calendly_call_failed`; and no answer holds a key, a token, a route key
// or a subscription URI.
//
// The tenants are on the CRM template (roles admin with `customize`, sales, viewer, and the
// tenant's `limited`, which has no right on the booking type).
import { schemas } from '@erp/api-contract';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { createConnection } from '../../src/connectors/index.ts';
import { openCalendlySigningKey, readCalendly } from '../../src/schedule/calendly.ts';
import { testApp } from '../../src/testing.ts';
import {
  addCalendlyConnection,
  CALENDLY_TOKEN,
  type CalendlyFake,
  startCalendlyFake,
} from '../schedule/calendly-support.ts';
import {
  asMigrator,
  BOOKING,
  bookingField,
  grantFeatures,
  holdsOf,
  storeDayLimit,
} from '../schedule/support.ts';
import { answer, crmWorkspace, type Member, type Workspace } from './support.ts';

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

interface Issue {
  path: string;
  code: string;
  message?: string;
}
interface Row {
  id: string;
  typeId: string;
  version: number;
  values: Record<string, unknown>;
}
interface Settings {
  rules: Record<string, unknown>;
  version: number;
  binding: { bound: boolean; issues: { code: string; key: string }[] };
  calendly: Calendly;
}
interface Calendly {
  connected: boolean;
  connectionId: string | null;
  syncedAt: string | null;
  errorCode: string | null;
}
interface Slots {
  timeZone: string;
  slots: { id: string; startsAt: string; endsAt: string }[];
}

const PROCEDURES = [
  'schedule.settings.get',
  'schedule.settings.set',
  'schedule.settings.bind',
  'schedule.calendly.connect',
  'schedule.calendly.disconnect',
  'schedule.slots',
  'schedule.book',
  'schedule.cancel',
  'schedule.bookings.upcoming',
];
const ADMIN_PROCEDURES = PROCEDURES.slice(0, 5);
const MEMBER_PROCEDURES = PROCEDURES.slice(5);

/** The CRM booking fields by their position in the template (TSCHS02). */
const F = {
  title: bookingField(1),
  startsAt: bookingField(2),
  endsAt: bookingField(3),
  status: bookingField(4),
  customerName: bookingField(5),
  customerEmail: bookingField(6),
  source: bookingField(11),
};

/** Every day 08:00 to 20:00 UTC, 30-minute meetings every 30 minutes, no lead time. */
const every = [{ open: '08:00', close: '20:00' }];
const RULES = {
  timeZone: 'UTC',
  weekly: {
    monday: every,
    tuesday: every,
    wednesday: every,
    thursday: every,
    friday: every,
    saturday: every,
    sunday: every,
  },
  meetingMinutes: 30,
  slotStepMinutes: 30,
  bufferBeforeMinutes: 0,
  bufferAfterMinutes: 0,
  minLeadHours: 0,
  maxDaysAhead: 7,
  maxPerDay: null,
};

const app = testApp();
/** `schedule.core` and `schedule.calendly`; bound in the tests. */
let ws: Workspace;
/** `schedule.core` only. */
let other: Workspace;
/** No schedule key. */
let plain: Workspace;
/** Every answer of the file: none may hold a key, token, route key or subscription URI. */
const answers: unknown[] = [];
/** The values no answer may hold; the Calendly tests add the link's. */
const secrets: string[] = [CALENDLY_TOKEN];

const call = async <T = unknown>(
  path: string,
  input?: unknown,
  as: Member = ws.members.admin,
  w: Workspace = ws,
) => {
  const res = await answer<T>(app.as(as.session, w.host).call(path, input));
  answers.push(res.data);
  return res;
};
const issuesOf = (data: unknown): Issue[] =>
  ((data as { data?: { issues?: Issue[] } }).data?.issues ?? []) as Issue[];
const reasonOf = (data: unknown): string | undefined =>
  (data as { data?: { reason?: string } }).data?.reason;

/** A valid input of each procedure, for the refusals that come before the input matters. */
const sample = (path: string): unknown =>
  ({
    'schedule.settings.set': { rules: {}, expectedVersion: 0 },
    'schedule.calendly.connect': { connectionId: newId() },
    'schedule.slots': {},
    'schedule.book': {
      slotId: 'slot',
      title: 'Intro call',
      customer: { name: 'Ada' },
      commandId: newId(),
    },
    'schedule.cancel': { bookingId: newId() },
    'schedule.bookings.upcoming': {},
  })[path];

const bookInput = (slotId: string, commandId = newId()) => ({
  slotId,
  title: 'Intro call',
  customer: { name: 'Ada Lovelace', email: 'ada@example.test', phone: '+15555550123' },
  location: 'Office',
  notes: 'Bring the plans',
  commandId,
});

async function slotsOf(as: Member = ws.members.admin, w: Workspace = ws): Promise<Slots> {
  const res = await call<Slots>('schedule.slots', { days: 7 }, as, w);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

/** The live (held or confirmed) hold of a booking, as the migrator reads it, or undefined. */
async function liveHold(w: Workspace, id: string) {
  const rows = await asMigrator<{ booking_id: string }>(
    w.tenantId,
    `select booking_id from tenant.schedule_holds
      where tenant_id = $1::uuid and booking_id = $2::uuid and state <> 'cancelled'`,
    [w.tenantId, id],
  );
  return rows[0];
}

beforeAll(async () => {
  ws = await crmWorkspace();
  other = await crmWorkspace();
  plain = await crmWorkspace();
  // Before any request: the request path caches a tenant's features.
  await grantFeatures(ws.tenantId, ['schedule.core', 'schedule.calendly']);
  await grantFeatures(other.tenantId, ['schedule.core']);
}, 120_000);

describe('feature keys and grants', () => {
  it('answers NOT_FOUND for every procedure without schedule.core', async () => {
    for (const path of PROCEDURES) {
      const res = await call(path, sample(path), plain.members.admin, plain);
      expect(res.status, path).toBe(404);
    }
  });

  it('answers NOT_FOUND for the Calendly procedures without schedule.calendly', async () => {
    for (const path of ['schedule.calendly.connect', 'schedule.calendly.disconnect']) {
      const res = await call(path, sample(path), other.members.admin, other);
      expect(res.status, path).toBe(404);
    }
    expect(
      (await call('schedule.settings.get', undefined, other.members.admin, other)).status,
    ).toBe(200);
  });

  it('answers FORBIDDEN on the settings and Calendly procedures to a member without customize', async () => {
    for (const who of ['sales', 'viewer', 'limited'] as const) {
      for (const path of ADMIN_PROCEDURES) {
        const res = await call(path, sample(path), ws.members[who]);
        expect(res.status, `${who} ${path}`).toBe(403);
      }
    }
  });
});

describe('settings', () => {
  it('get answers the default rules, version 0, not bound, no Calendly link', async () => {
    const res = await call<Settings>('schedule.settings.get');
    expect(res.status).toBe(200);
    expect(res.data.version).toBe(0);
    expect(res.data.rules).toMatchObject({ timeZone: 'UTC', meetingMinutes: 60, maxPerDay: null });
    expect(res.data.binding).toEqual({ bound: false, issues: [] });
    expect(res.data.calendly).toEqual({
      connected: false,
      connectionId: null,
      syncedAt: null,
      errorCode: null,
    });
  });

  it('the member procedures answer schedule_not_bound before the schedule is bound', async () => {
    for (const path of MEMBER_PROCEDURES) {
      const res = await call(path, sample(path), ws.members.sales);
      expect(res.status, path).toBe(422);
      expect(issuesOf(res.data), path).toEqual([{ path: 'schedule', code: 'schedule_not_bound' }]);
    }
  });

  it('bind binds the booking type and answers the binding', async () => {
    const res = await call<{ binding: Settings['binding'] }>('schedule.settings.bind');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ binding: { bound: true, issues: [] } });
    const got = await call<Settings>('schedule.settings.get');
    expect(got.data.binding).toEqual({ bound: true, issues: [] });
    expect(got.data.version).toBe(1);
  });

  it('set saves the rules at the version read and answers as get', async () => {
    const res = await call<Settings>('schedule.settings.set', { rules: RULES, expectedVersion: 1 });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.version).toBe(2);
    expect(res.data.rules).toEqual(RULES);
    expect(res.data.binding.bound).toBe(true);
    expect((await call<Settings>('schedule.settings.get')).data.rules).toEqual(RULES);
  });

  it('the rules as they were read, saved first or again, are what the server has by itself', async () => {
    const fresh = await crmWorkspace();
    await grantFeatures(fresh.tenantId, ['schedule.core']);
    const { admin } = fresh.members;
    const read = (await call<Settings>('schedule.settings.get', undefined, admin, fresh)).data;
    expect(read.version).toBe(0);
    const set = (rules: unknown, expectedVersion: number) =>
      call<Settings>('schedule.settings.set', { rules, expectedVersion }, admin, fresh);
    const saved = await set(read.rules, 0);
    expect(saved.status, JSON.stringify(saved.data)).toBe(200);
    expect(saved.data.rules).toEqual(read.rules);
    // What a save that names no rule gives.
    expect((await set({}, 1)).data.rules).toEqual(read.rules);
    const audits = await asMigrator<{ detail: unknown }>(
      fresh.tenantId,
      `select detail from tenant.audit_log
        where tenant_id = $1::uuid and action = 'schedule.settings.set'`,
      [fresh.tenantId],
    );
    expect(audits.map((a) => a.detail)).toEqual([{ changed: [] }, { changed: [] }]);
  });

  it('get shows the page the daily limit that counts, also for a stored one out of bounds', async () => {
    const own = await crmWorkspace();
    await grantFeatures(own.tenantId, ['schedule.core']);
    const { admin } = own.members;
    expect((await call('schedule.settings.bind', undefined, admin, own)).status).toBe(200);
    for (const [stored, shown] of [
      [100, 50],
      [0, 1],
      [null, null],
    ]) {
      await storeDayLimit(own.db, stored);
      const got = await call<Settings>('schedule.settings.get', undefined, admin, own);
      expect(got.status, JSON.stringify(got.data)).toBe(200);
      expect(got.data.rules.maxPerDay).toBe(shown);
    }
  });

  it('set takes no rule it does not know and no invalid one, also where such a value is stored', async () => {
    const [own, beside] = [await crmWorkspace(), await crmWorkspace()];
    const stored = { maxPerDay: 100, cancelHours: 48, timeZone: 'Nope/Zone' };
    const rowOf = async (w: Workspace) => {
      const [row] = await asMigrator<{ rules: Record<string, unknown>; version: number }>(
        w.tenantId,
        'select rules, version from tenant.schedule_settings where tenant_id = $1::uuid',
        [w.tenantId],
      );
      return row;
    };
    for (const w of [own, beside]) {
      await grantFeatures(w.tenantId, ['schedule.core']);
      expect((await call('schedule.settings.bind', undefined, w.members.admin, w)).status).toBe(
        200,
      );
      await asMigrator(
        w.tenantId,
        'update tenant.schedule_settings set rules = $2::jsonb where tenant_id = $1::uuid',
        [w.tenantId, JSON.stringify(stored)],
      );
    }
    const set = (rules: unknown, expectedVersion = 1) =>
      call<Settings>('schedule.settings.set', { rules, expectedVersion }, own.members.admin, own);
    const got = await call<Settings>('schedule.settings.get', undefined, own.members.admin, own);
    const read = got.data.rules;
    // Nothing of what the server cannot read is told.
    expect(read).toEqual({ ...schemas.scheduleRulesSchema.parse({}), maxPerDay: 50 });
    const monday = (span: object) => ({ ...read.weekly, monday: [span] });
    for (const bad of [
      { ...read, cancelHours: 48 },
      { ...read, maxPerDay: 100 },
      { ...read, timeZone: 'Nope/Zone' },
      { ...read, weekly: { ...read.weekly, holidays: [] } },
      { ...read, weekly: monday({ open: '09:00', close: '16:00', place: 'office' }) },
    ]) {
      const res = await set(bad);
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(JSON.stringify(res.data)).not.toMatch(/Nope|48/);
    }
    // How the page is told (`problemOfIssue` of its model reads these paths).
    const told = await set({ ...read, cancelHours: 48 });
    expect(told.data).toMatchObject({
      code: 'BAD_REQUEST',
      data: { issues: [{ message: 'Unrecognized key: "cancelHours"', path: ['rules'] }] },
    });
    // A stale version is still refused.
    expect((await set(read, 0)).status).toBe(409);
    expect(await rowOf(own)).toEqual({ rules: stored, version: 1 });

    // Setting the rules is how an administrator gets rid of such values.
    const chosen = { ...read, maxPerDay: 7, timeZone: 'Europe/Oslo' };
    const saved = await set(chosen);
    expect(saved.status, JSON.stringify(saved.data)).toBe(200);
    expect(saved.data.rules).toEqual(chosen);
    expect(await rowOf(own)).toEqual({ rules: { ...chosen, cancelHours: 48 }, version: 2 });
    const audits = await asMigrator<{ detail: unknown }>(
      own.tenantId,
      `select detail from tenant.audit_log
        where tenant_id = $1::uuid and action = 'schedule.settings.set'`,
      [own.tenantId],
    );
    // Names of rules only, and only of those that changed.
    expect(audits.map((a) => a.detail)).toEqual([{ changed: ['timeZone', 'maxPerDay'] }]);
    expect(await rowOf(beside)).toEqual({ rules: stored, version: 1 });
  });

  it('set refuses a stale version with CONFLICT schedule_settings_version and writes nothing', async () => {
    const res = await call('schedule.settings.set', {
      rules: { ...RULES, meetingMinutes: 45 },
      expectedVersion: 1,
    });
    expect(res.status).toBe(409);
    expect(reasonOf(res.data)).toBe('schedule_settings_version');
    const got = await call<Settings>('schedule.settings.get');
    expect(got.data.version).toBe(2);
    expect(got.data.rules.meetingMinutes).toBe(30);
  });

  it('set refuses rules the schema refuses', async () => {
    for (const rules of [
      { ...RULES, meetingMinutes: 7 },
      { ...RULES, timeZone: 'Mars/Olympus' },
      { ...RULES, extra: true },
    ]) {
      const res = await call('schedule.settings.set', { rules, expectedVersion: 2 });
      expect(res.status, JSON.stringify(rules)).toBe(400);
    }
    expect((await call<Settings>('schedule.settings.get')).data.version).toBe(2);
  });

  it('a binding that no longer fits answers schedule_binding_stale until bound again', async () => {
    await asMigrator(
      ws.tenantId,
      `update tenant.schedule_settings
          set bindings = jsonb_set(bindings, '{schedule_booking,fields,title}', to_jsonb($2::text))
        where tenant_id = $1::uuid`,
      [ws.tenantId, newId()],
    );
    const got = await call<Settings>('schedule.settings.get');
    expect(got.data.binding.bound).toBe(false);
    expect(got.data.binding.issues).toContainEqual({
      code: 'schedule_binding_stale',
      key: 'schedule_booking.title',
    });
    const res = await call('schedule.slots', { days: 1 }, ws.members.sales);
    expect(res.status).toBe(422);
    expect(issuesOf(res.data)).toEqual([{ path: 'schedule', code: 'schedule_binding_stale' }]);
    expect((await call('schedule.settings.bind')).status).toBe(200);
    expect((await call('schedule.slots', { days: 1 }, ws.members.sales)).status).toBe(200);
  });
});

describe('slots, book, cancel, upcoming', () => {
  let booked: Row;

  it('slots answers the free times in the rules time zone, refusing bad input', async () => {
    const res = await slotsOf(ws.members.viewer);
    expect(res.timeZone).toBe('UTC');
    expect(res.slots.length).toBeGreaterThan(0);
    for (const slot of res.slots) {
      expect(Date.parse(slot.endsAt) - Date.parse(slot.startsAt)).toBe(30 * 60_000);
    }
    for (const days of [0, 32, 1.5]) {
      expect((await call('schedule.slots', { days })).status, String(days)).toBe(400);
    }
    const bad = await call('schedule.slots', { from: 'not a date' });
    expect(bad.status).toBe(422);
    expect(issuesOf(bad.data)).toEqual([{ path: 'from', code: 'invalid_date' }]);
    const later = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const from = await call<Slots>('schedule.slots', { from: later, days: 1 });
    expect(from.status).toBe(200);
    for (const slot of from.data.slots)
      expect(Date.parse(slot.startsAt)).toBeGreaterThanOrEqual(Date.parse(later));
  });

  it('book writes the booking through the caller store and the same commandId books once', async () => {
    const [slot] = (await slotsOf(ws.members.sales)).slots;
    if (!slot) throw new Error('no slot');
    const commandId = newId();
    const res = await call<Row>('schedule.book', bookInput(slot.id, commandId), ws.members.sales);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    booked = res.data;
    expect(booked.typeId).toBe(BOOKING);
    expect(booked.values).toMatchObject({
      [F.title]: 'Intro call',
      [F.status]: 'confirmed',
      [F.source]: 'manual',
      [F.customerName]: 'Ada Lovelace',
      [F.customerEmail]: 'ada@example.test',
    });
    expect(Date.parse(String(booked.values[F.startsAt]))).toBe(Date.parse(slot.startsAt));

    const again = await call<Row>('schedule.book', bookInput(slot.id, commandId), ws.members.sales);
    expect(again.status).toBe(200);
    expect(again.data.id).toBe(booked.id);
    const holds = (await holdsOf(ws.tenantId)).filter((h) => h.command_id === commandId);
    expect(holds).toHaveLength(1);
    expect(holds[0]?.state).toBe('confirmed');
    expect(holds[0]?.source).toBe('manual');
    expect(holds[0]?.created_by).toBe(ws.members.sales.userId);

    const after = await slotsOf(ws.members.sales);
    expect(after.slots.map((s) => s.id)).not.toContain(slot.id);
    const upcoming = await call<{ rows: Row[] }>(
      'schedule.bookings.upcoming',
      {},
      ws.members.viewer,
    );
    expect(upcoming.status).toBe(200);
    expect(upcoming.data.rows.map((r) => r.id)).toContain(booked.id);
  });

  it('book with only what the form requires leaves the other fields of the booking empty', async () => {
    const [slot] = (await slotsOf(ws.members.sales)).slots;
    if (!slot) throw new Error('no slot');
    const { slotId, title, commandId } = bookInput(slot.id);
    const res = await call<Row>(
      'schedule.book',
      { slotId, title, customer: { name: 'Ada' }, commandId },
      ws.members.sales,
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.values).toEqual({
      [F.title]: 'Intro call',
      [F.startsAt]: slot.startsAt,
      [F.endsAt]: slot.endsAt,
      [F.status]: 'confirmed',
      [F.source]: 'manual',
      [F.customerName]: 'Ada',
    });
    await call('schedule.cancel', { bookingId: res.data.id });
  });

  it('book refuses a member past a stored daily limit the server cannot read', async () => {
    const own = await crmWorkspace();
    await grantFeatures(own.tenantId, ['schedule.core']);
    const { admin, sales } = own.members;
    expect((await call('schedule.settings.bind', undefined, admin, own)).status).toBe(200);
    const set = { rules: RULES, expectedVersion: 1 };
    expect((await call('schedule.settings.set', set, admin, own)).status).toBe(200);
    // Below the lowest limit: one meeting a day.
    await storeDayLimit(own.db, 0);
    const { slots } = await slotsOf(sales, own);
    // A whole day, not the one that ends while this runs.
    const day = slots.at(-1)?.startsAt.slice(0, 10) ?? '';
    const [one, two] = slots.filter((s) => s.startsAt.startsWith(day));
    if (!one || !two) throw new Error('no two slots of a day');
    const first = await call('schedule.book', bookInput(one.id), sales, own);
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    const second = await call('schedule.book', bookInput(two.id), sales, own);
    const live = (await holdsOf(own.tenantId)).filter((h) => h.state !== 'cancelled');
    expect({ status: second.status, booked: live.length }).toEqual({ status: 422, booked: 1 });
    const left = (await slotsOf(sales, own)).slots.filter((s) => s.startsAt.startsWith(day));
    expect(left).toEqual([]);
  });

  it('book refuses a slot that is not offered and a time another hold took', async () => {
    const unknown = await call('schedule.book', bookInput('2001-01-01T00:00:00.000Z'));
    expect(unknown.status).toBe(422);
    expect(issuesOf(unknown.data)).toEqual([{ path: 'slotId', code: 'schedule_slot_unavailable' }]);

    // A hold whose record the caller's store does not show (a book half way): the slot is
    // still offered, the hold check under the lock refuses it.
    const [slot] = (await slotsOf()).slots;
    if (!slot) throw new Error('no slot');
    const holdId = newId();
    await asMigrator(
      ws.tenantId,
      `insert into tenant.schedule_holds
         (tenant_id, booking_id, type_id, starts_at, ends_at, state, source)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5, 'held', 'manual')`,
      [ws.tenantId, holdId, BOOKING, slot.startsAt, slot.endsAt],
    );
    try {
      const taken = await call('schedule.book', bookInput(slot.id));
      expect(taken.status).toBe(409);
      expect(reasonOf(taken.data)).toBe('schedule_slot_taken');
    } finally {
      await asMigrator(
        ws.tenantId,
        'delete from tenant.schedule_holds where tenant_id = $1::uuid and booking_id = $2::uuid',
        [ws.tenantId, holdId],
      );
    }
  });

  it('book refuses a commandId that is not a uuid', async () => {
    const [slot] = (await slotsOf()).slots;
    if (!slot) throw new Error('no slot');
    const res = await call('schedule.book', bookInput(slot.id, 'not-a-uuid'));
    expect(res.status).toBe(422);
    expect(issuesOf(res.data)).toEqual([{ path: 'commandId', code: 'invalid_format' }]);
  });

  it('a viewer cannot book or cancel: FORBIDDEN, nothing booked or changed', async () => {
    const [slot] = (await slotsOf(ws.members.viewer)).slots;
    if (!slot) throw new Error('no slot');
    const commandId = newId();
    const book = await call('schedule.book', bookInput(slot.id, commandId), ws.members.viewer);
    expect(book.status).toBe(403);
    const holds = (await holdsOf(ws.tenantId)).filter((h) => h.command_id === commandId);
    expect(holds.map((h) => h.state)).toEqual(['cancelled']);
    expect((await slotsOf(ws.members.viewer)).slots.map((s) => s.id)).toContain(slot.id);

    const cancel = await call('schedule.cancel', { bookingId: booked.id }, ws.members.viewer);
    expect(cancel.status).toBe(403);
    expect(await liveHold(ws, booked.id)).toBeDefined();
  });

  it('a member who cannot read bookings gets NOT_FOUND from cancel', async () => {
    const res = await call('schedule.cancel', { bookingId: booked.id }, ws.members.limited);
    expect(res.status).toBe(404);
    expect(await liveHold(ws, booked.id)).toBeDefined();
  });

  it("another tenant's booking is NOT_FOUND and stays as it is", async () => {
    expect(
      (await call('schedule.settings.bind', undefined, other.members.admin, other)).status,
    ).toBe(200);
    expect(
      (
        await call(
          'schedule.settings.set',
          { rules: RULES, expectedVersion: 1 },
          other.members.admin,
          other,
        )
      ).status,
    ).toBe(200);
    const [slot] = (await slotsOf(other.members.admin, other)).slots;
    if (!slot) throw new Error('no slot');
    const theirs = await call<Row>('schedule.book', bookInput(slot.id), other.members.admin, other);
    expect(theirs.status).toBe(200);
    const res = await call('schedule.cancel', { bookingId: theirs.data.id });
    expect(res.status).toBe(404);
    expect(await liveHold(other, theirs.data.id)).toBeDefined();
    expect((await call('schedule.cancel', { bookingId: newId() })).status).toBe(404);
  });

  it('cancel sets the status cancelled, gives the time back, and changes nothing a second time', async () => {
    const res = await call<Row>('schedule.cancel', { bookingId: booked.id, commandId: newId() });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.id).toBe(booked.id);
    expect(res.data.values[F.status]).toBe('cancelled');
    expect(await liveHold(ws, booked.id)).toBeUndefined();
    const again = await call<Row>('schedule.cancel', { bookingId: booked.id });
    expect(again.status).toBe(200);
    expect(again.data.version).toBe(res.data.version);
    const upcoming = await call<{ rows: Row[] }>('schedule.bookings.upcoming', { limit: 100 });
    expect(upcoming.data.rows.map((r) => r.id)).not.toContain(booked.id);
  });

  it('upcoming takes a limit of 1 to 100', async () => {
    for (const limit of [0, 101, 2.5]) {
      expect((await call('schedule.bookings.upcoming', { limit })).status, String(limit)).toBe(400);
    }
    const [slot] = (await slotsOf()).slots;
    if (!slot) throw new Error('no slot');
    expect((await call('schedule.book', bookInput(slot.id))).status).toBe(200);
    const one = await call<{ rows: Row[] }>('schedule.bookings.upcoming', { limit: 1 });
    expect(one.status).toBe(200);
    expect(one.data.rows).toHaveLength(1);
  });
});

describe('Calendly', () => {
  let fake: CalendlyFake;
  let connectionId: string;

  beforeAll(async () => {
    fake = await startCalendlyFake();
    connectionId = await addCalendlyConnection(ws.db, {
      userId: null,
      staffId: null,
      requestId: 'schedule-procedures',
    });
  });
  afterAll(async () => {
    await fake?.close();
  });

  it("refuses another tenant's connection and a connection of another connector with NOT_FOUND", async () => {
    const actor = { userId: null, staffId: null, requestId: 'schedule-procedures' };
    const theirs = await addCalendlyConnection(other.db, actor);
    const http = await createConnection(
      ws.db,
      actor,
      {
        id: newId(),
        key: `x_http_${newId().slice(-6)}`,
        name: 'Plain HTTP',
        connector: 'http',
        settings: { baseUrl: 'https://api.example.test/v1', auth: 'bearer' },
        secrets: { token: 'http-token-planted-5d1e' },
      },
      { features: ['connectors.core', 'connectors.http'] },
    );
    secrets.push('http-token-planted-5d1e');
    for (const id of [theirs, http.id, newId(), 'not-an-id']) {
      const res = await call('schedule.calendly.connect', { connectionId: id });
      expect(res.status, id).toBe(404);
    }
    expect(fake.requests).toEqual([]);
    expect(await readCalendly(ws.db)).toBeNull();
    expect(await readCalendly(other.db)).toBeNull();
  });

  it('answers a refused Calendly call with schedule_calendly_call_failed and links nothing', async () => {
    fake.fail.current_user = 401;
    try {
      const res = await call('schedule.calendly.connect', { connectionId });
      expect(res.status).toBe(422);
      expect(issuesOf(res.data)).toEqual([
        {
          path: 'calendly',
          code: 'schedule_calendly_call_failed',
          message: 'current_user:http_401',
        },
      ]);
    } finally {
      fake.fail = {};
    }
    expect(await readCalendly(ws.db)).toBeNull();
  });

  it('connect links the account, settings.get shows it, a second connect is CONFLICT', async () => {
    const res = await call<Calendly>('schedule.calendly.connect', { connectionId });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ connected: true, connectionId, syncedAt: null, errorCode: null });
    const row = await readCalendly(ws.db);
    if (!row?.subscriptionUri) throw new Error('no link');
    secrets.push(row.routeKey, row.subscriptionUri, openCalendlySigningKey(row));
    secrets.push(row.subscriptionUri.split('/').at(-1) ?? row.subscriptionUri);
    expect(fake.subscriptions.size).toBe(1);

    const got = await call<Settings>('schedule.settings.get');
    expect(got.data.calendly).toEqual(res.data);

    const twice = await call('schedule.calendly.connect', { connectionId });
    expect(twice.status).toBe(409);
    expect(reasonOf(twice.data)).toBe('schedule_calendly_connected');
    expect(fake.subscriptions.size).toBe(1);
  });

  it('disconnect deletes the subscription and the link; again it changes nothing', async () => {
    const res = await call<Calendly>('schedule.calendly.disconnect');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({
      connected: false,
      connectionId: null,
      syncedAt: null,
      errorCode: null,
    });
    expect(fake.subscriptions.size).toBe(0);
    expect(await readCalendly(ws.db)).toBeNull();
    const again = await call<Calendly>('schedule.calendly.disconnect');
    expect(again.status).toBe(200);
    expect(again.data.connected).toBe(false);
  });
});

describe('secrets', () => {
  it('no answer held a key, a token, a route key or a subscription URI', () => {
    expect(secrets.length).toBeGreaterThan(4);
    const text = JSON.stringify(answers);
    for (const secret of secrets)
      expect(text.includes(secret), 'a secret in an answer').toBe(false);
    expect(text).not.toMatch(/whsec_/);
    expect(text).not.toMatch(/webhook_subscriptions/);
    expect(text).not.toMatch(/routeKey|signingKey|subscriptionUri/);
  });
});
