// The schedule's meeting rules (step TSCHS04b; Q37.33): the defaults, each refusal of the zod
// schema, the version and its conflict, the booking lock that leaves the version alone, the audit.
import { schemas } from '@erp/api-contract';
import { type TenantDb, ValidationError } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bindSchedule } from '../../src/schedule/binding.ts';
import {
  readScheduleSettings,
  ScheduleSettingsConflictError,
  setScheduleSettings,
} from '../../src/schedule/settings.ts';
import {
  actor,
  asMigrator,
  inChange,
  type ScheduleTenant,
  scheduleTenant,
  storeDayLimit,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const { scheduleRulesSchema } = schemas;

const DEFAULTS = {
  timeZone: 'UTC',
  weekly: {
    monday: [{ open: '09:00', close: '16:00' }],
    tuesday: [{ open: '09:00', close: '16:00' }],
    wednesday: [{ open: '09:00', close: '16:00' }],
    thursday: [{ open: '09:00', close: '16:00' }],
    friday: [{ open: '09:00', close: '16:00' }],
    saturday: [],
    sunday: [],
  },
  meetingMinutes: 60,
  slotStepMinutes: 30,
  bufferBeforeMinutes: 0,
  bufferAfterMinutes: 30,
  minLeadHours: 24,
  maxDaysAhead: 14,
  maxPerDay: null,
};

/** The schema's problems as `path: message` strings. */
const problems = (input: unknown): string[] => {
  const parsed = scheduleRulesSchema.safeParse(input);
  return parsed.success ? [] : parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};
const withDay = (intervals: unknown) => ({ weekly: { ...DEFAULTS.weekly, monday: intervals } });

describe('scheduleRulesSchema', () => {
  it('fills every default of the source from an empty object', () => {
    expect(scheduleRulesSchema.parse({})).toEqual(DEFAULTS);
  });

  it('accepts a named IANA zone and refuses an unknown zone, an offset and a non-string', () => {
    expect(scheduleRulesSchema.parse({ timeZone: 'Europe/Stockholm' }).timeZone).toBe(
      'Europe/Stockholm',
    );
    for (const zone of ['Mars/Olympus', '', '+02:00', 'Europe/', 5]) {
      expect(problems({ timeZone: zone }), String(zone)).not.toEqual([]);
    }
    expect(problems({ timeZone: 'Mars/Olympus' })).toEqual(['timeZone: unknown time zone']);
  });

  it('refuses an interval whose open is not before its close, and a malformed time', () => {
    expect(problems(withDay([{ open: '10:00', close: '10:00' }]))).toEqual([
      'weekly.monday.0.close: close before open',
    ]);
    expect(problems(withDay([{ open: '17:00', close: '09:00' }]))).toEqual([
      'weekly.monday.0.close: close before open',
    ]);
    for (const time of ['9:00', '24:00', '09:60', '09:00:00', 'noon']) {
      expect(problems(withDay([{ open: time, close: '23:00' }])), time).not.toEqual([]);
    }
  });

  it('refuses overlapping intervals in any order, and allows touching ones', () => {
    expect(
      problems(
        withDay([
          { open: '13:00', close: '17:00' },
          { open: '09:00', close: '14:00' },
        ]),
      ),
    ).toEqual(['weekly.monday.0.open: overlap']);
    expect(
      scheduleRulesSchema.safeParse(
        withDay([
          { open: '12:00', close: '17:00' },
          { open: '08:00', close: '12:00' },
        ]),
      ).success,
    ).toBe(true);
  });

  it('allows four intervals a day and refuses a fifth, an unknown weekday and extra keys', () => {
    const four = [
      { open: '06:00', close: '07:00' },
      { open: '08:00', close: '09:00' },
      { open: '10:00', close: '11:00' },
      { open: '12:00', close: '13:00' },
    ];
    expect(scheduleRulesSchema.safeParse(withDay(four)).success).toBe(true);
    expect(problems(withDay([...four, { open: '14:00', close: '15:00' }]))).not.toEqual([]);
    expect(problems({ weekly: { ...DEFAULTS.weekly, funday: [] } })).not.toEqual([]);
    expect(problems(withDay([{ open: '08:00', close: '09:00', note: 'x' }]))).not.toEqual([]);
    expect(problems({ other: 1 })).not.toEqual([]);
  });

  it('keeps the limits of the source (min, max, step) and refuses fractions', () => {
    const cases: [string, number[], number[]][] = [
      // key, accepted, refused
      ['meetingMinutes', [10, 60, 480], [5, 0, 485, 481, 62.5]],
      ['slotStepMinutes', [5, 30, 240], [0, 4, 245, 7]],
      ['bufferBeforeMinutes', [0, 240], [-5, 245, 3]],
      ['bufferAfterMinutes', [0, 30, 240], [-5, 245, 1]],
      ['minLeadHours', [0, 720], [-1, 721, 1.5]],
      ['maxDaysAhead', [1, 180], [0, 181]],
    ];
    for (const [key, accepted, refused] of cases) {
      for (const n of accepted) expect(problems({ [key]: n }), `${key} ${n}`).toEqual([]);
      for (const n of refused) expect(problems({ [key]: n }), `${key} ${n}`).not.toEqual([]);
    }
    expect(problems({ meetingMinutes: '60' })).not.toEqual([]);
  });

  it('maxPerDay is null or a count from 1 to 50', () => {
    for (const ok of [null, 1, 50]) expect(problems({ maxPerDay: ok })).toEqual([]);
    for (const bad of [0, 51, -1, 2.5, '3']) expect(problems({ maxPerDay: bad })).not.toEqual([]);
  });
});

let t: ScheduleTenant;
let db: TenantDb;
const rowOf = () =>
  db.read(async (tx) => {
    const [row] = await tx.query<{ rules: unknown; version: number }>(
      'select rules, version from tenant.schedule_settings where tenant_id = $1::uuid',
      [tx.tenantId],
    );
    return row;
  });
const audits = (action: string) =>
  asMigrator<{ detail: unknown; object_kind: string; actor_user_id: string | null }>(
    t.tenantId,
    `select detail, object_kind, actor_user_id from tenant.audit_log
      where tenant_id = $1::uuid and action = $2 order by at, id`,
    [t.tenantId, action],
  );

describe('readScheduleSettings and setScheduleSettings', () => {
  beforeAll(async () => {
    t = await scheduleTenant('schset', { bind: false });
    db = t.db;
  }, 60_000);

  it('a tenant without a row reads as the defaults at version 0', async () => {
    expect(await readScheduleSettings(db)).toEqual({ rules: DEFAULTS, version: 0 });
  });

  it('a row with no rules, or only some, reads with the defaults filled', async () => {
    await bindSchedule(db, actor, t.schema);
    expect(await readScheduleSettings(db)).toEqual({ rules: DEFAULTS, version: 1 });
    await inChange(db, (tx) =>
      tx.query(`update tenant.schedule_settings set rules = $2::jsonb where tenant_id = $1::uuid`, [
        tx.tenantId,
        JSON.stringify({ meetingMinutes: 45, maxDaysAhead: 999, timeZone: 'Nope/Zone' }),
      ]),
    );
    // A value that no longer passes the schema falls back to its default on its own.
    expect(await readScheduleSettings(db)).toEqual({
      rules: { ...DEFAULTS, meetingMinutes: 45 },
      version: 1,
    });
    await inChange(db, (tx) =>
      tx.query(`update tenant.schedule_settings set rules = '{}' where tenant_id = $1::uuid`, [
        tx.tenantId,
      ]),
    );
  });

  it('refuses invalid rules with a ValidationError and writes nothing', async () => {
    const before = await rowOf();
    const refused = await setScheduleSettings(
      db,
      actor,
      { timeZone: 'Mars/Olympus', meetingMinutes: 62 },
      1,
    ).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as ValidationError).issues).toEqual([
      { path: 'timeZone', code: 'unknown time zone' },
      { path: 'meetingMinutes', code: 'must be a multiple of 5' },
    ]);
    expect(await rowOf()).toEqual(before);
    expect(await audits('schedule.settings.set')).toEqual([]);
  });

  it('saves with the expected version, bumps it by one and audits only the changed keys', async () => {
    const saved = await setScheduleSettings(
      db,
      actor,
      { timeZone: 'Europe/Stockholm', meetingMinutes: 45, maxPerDay: 6 },
      1,
    );
    expect(saved).toEqual({
      rules: { ...DEFAULTS, timeZone: 'Europe/Stockholm', meetingMinutes: 45, maxPerDay: 6 },
      version: 2,
    });
    expect(await readScheduleSettings(db)).toEqual(saved);
    expect((await rowOf())?.version).toBe(2);
    const [audit] = await audits('schedule.settings.set');
    expect(audit).toEqual({
      detail: { changed: ['timeZone', 'meetingMinutes', 'maxPerDay'] },
      object_kind: 'schedule_settings',
      actor_user_id: null,
    });
    const events = await asMigrator<{ payload: unknown }>(
      t.tenantId,
      `select payload from tenant.outbox where tenant_id = $1::uuid and topic = 'schedule.settings.set'`,
      [t.tenantId],
    );
    expect(events.map((e) => e.payload)).toEqual([
      { changed: ['timeZone', 'meetingMinutes', 'maxPerDay'] },
    ]);
  });

  it('keeps the bindings of the row and a save of unchanged rules audits no key', async () => {
    const stored = (await readScheduleSettings(db)).rules;
    const bindings = await t.db.read(async (tx) => {
      const [row] = await tx.query<{ bindings: unknown }>(
        'select bindings from tenant.schedule_settings where tenant_id = $1::uuid',
        [tx.tenantId],
      );
      return row?.bindings;
    });
    expect(bindings).toEqual(expect.objectContaining({ schedule_booking: expect.anything() }));
    const again = await setScheduleSettings(db, actor, stored, 2);
    expect(again.version).toBe(3);
    const rows = await audits('schedule.settings.set');
    expect(rows.at(-1)?.detail).toEqual({ changed: [] });
  });

  it('leaves what it cannot read as it is stored, until that rule is changed', async () => {
    const own = await scheduleTenant('sched-unread');
    const raw = async () => {
      const [row] = await asMigrator<{ rules: Record<string, unknown> }>(
        own.tenantId,
        'select rules from tenant.schedule_settings where tenant_id = $1::uuid',
        [own.tenantId],
      );
      return row?.rules;
    };
    // A limit and a zone this server does not take, and a rule of a newer one.
    const unread = { maxPerDay: 100, timeZone: 'Nope/Zone', cancelHours: 48 };
    await inChange(own.db, (tx) =>
      tx.query(`update tenant.schedule_settings set rules = $2::jsonb where tenant_id = $1::uuid`, [
        tx.tenantId,
        JSON.stringify({ ...unread, minLeadHours: 0 }),
      ]),
    );
    const read = await readScheduleSettings(own.db);
    expect(read.rules).toEqual({ ...DEFAULTS, minLeadHours: 0, maxPerDay: 50 });
    // The rules as they were read, saved untouched.
    const saved = await setScheduleSettings(own.db, actor, read.rules, read.version);
    expect(saved).toEqual({ rules: read.rules, version: read.version + 1 });
    expect(await raw()).toEqual({ ...DEFAULTS, minLeadHours: 0, ...unread });
    // A rule that is changed is stored as it was sent.
    const changed = { ...read.rules, maxPerDay: 5, timeZone: 'Europe/Oslo' };
    await setScheduleSettings(own.db, actor, changed, saved.version);
    expect(await raw()).toEqual({ ...changed, cancelHours: 48 });
  });

  it('reads a daily limit it does not take as the nearest one, never as no limit, and keeps it', async () => {
    const own = await scheduleTenant('sched-limit');
    const stored = async () => {
      const [row] = await asMigrator<{ limit: unknown }>(
        own.tenantId,
        `select rules->'maxPerDay' as limit from tenant.schedule_settings
          where tenant_id = $1::uuid`,
        [own.tenantId],
      );
      return row?.limit;
    };
    const seen: [unknown, number | null][] = [];
    const cases: [unknown, number | null][] = [
      [51, 50],
      [1e300, 50],
      [50.9, 50],
      [2.7, 2],
      [0.5, 1],
      [0, 1],
      [-3, 1],
      ['6', 50],
      ['', 50],
      [true, 50],
      [[3], 50],
      [{ n: 3 }, 50],
      // No limit, as the contract says.
      [null, null],
    ];
    for (const [value] of cases) {
      await storeDayLimit(own.db, value);
      const read = await readScheduleSettings(own.db);
      seen.push([value, read.rules.maxPerDay]);
      // Saved untouched, the stored value is still there.
      const saved = await setScheduleSettings(own.db, actor, read.rules, read.version);
      expect(saved.rules).toEqual(read.rules);
      expect(await stored(), JSON.stringify(value)).toEqual(value);
    }
    expect(seen).toEqual(cases);
    // "No limit" chosen over such a value is stored.
    await storeDayLimit(own.db, 100);
    const { rules, version } = await readScheduleSettings(own.db);
    await setScheduleSettings(own.db, actor, { ...rules, maxPerDay: null }, version);
    expect(await stored()).toBeNull();
  });

  it('leaves what it cannot read exactly as stored, numbers beyond those of JavaScript too', async () => {
    const own = await scheduleTenant('sched-exact');
    // 1e400 is Infinity in JavaScript and would be written back as null: "no limit".
    const kept = { maxPerDay: '1e400', cancelHours: '12345678901234567890.5' };
    await inChange(own.db, (tx) =>
      tx.query(`update tenant.schedule_settings set rules = $2::jsonb where tenant_id = $1::uuid`, [
        tx.tenantId,
        `{"maxPerDay":${kept.maxPerDay},"cancelHours":${kept.cancelHours},"minLeadHours":0}`,
      ]),
    );
    const read = await readScheduleSettings(own.db);
    expect(read.rules).toEqual({ ...DEFAULTS, minLeadHours: 0, maxPerDay: 50 });
    const next = { ...read.rules, minLeadHours: 2 };
    await setScheduleSettings(own.db, actor, next, read.version);
    const [row] = await asMigrator(
      own.tenantId,
      `select (rules->'maxPerDay')::numeric = $2::numeric as limit,
              (rules->'cancelHours')::numeric = $3::numeric as hours
         from tenant.schedule_settings where tenant_id = $1::uuid`,
      [own.tenantId, kept.maxPerDay, kept.cancelHours],
    );
    expect(row).toEqual({ limit: true, hours: true });
    expect((await readScheduleSettings(own.db)).rules).toEqual(next);
  });

  it('answers a stale version with ScheduleSettingsConflictError and writes nothing', async () => {
    const before = await rowOf();
    const auditsBefore = (await audits('schedule.settings.set')).length;
    const refused = await setScheduleSettings(db, actor, { meetingMinutes: 90 }, 2).catch(
      (e: unknown) => e,
    );
    expect(refused).toBeInstanceOf(ScheduleSettingsConflictError);
    expect(refused).toMatchObject({
      code: 'schedule_settings_version',
      expectedVersion: 2,
      actualVersion: 3,
    });
    expect(await rowOf()).toEqual(before);
    expect((await audits('schedule.settings.set')).length).toBe(auditsBefore);
  });

  it('of two saves with the same version one wins and the other conflicts', async () => {
    const { version } = await readScheduleSettings(db);
    const results = await Promise.allSettled([
      setScheduleSettings(db, actor, { meetingMinutes: 30 }, version),
      setScheduleSettings(db, actor, { meetingMinutes: 40 }, version),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(lost.reason).toBeInstanceOf(ScheduleSettingsConflictError);
    expect((await readScheduleSettings(db)).version).toBe(version + 1);
  });

  it("a booking's for update lock of the row leaves the version unchanged", async () => {
    const before = await rowOf();
    await inChange(db, async (tx) => {
      const locked = await tx.query<{ version: number }>(
        'select version from tenant.schedule_settings where tenant_id = $1::uuid for update',
        [tx.tenantId],
      );
      expect(locked[0]?.version).toBe(before?.version);
    });
    expect(await rowOf()).toEqual(before);
    // The administrator's save is not refused by the lock having been taken.
    const saved = await setScheduleSettings(
      db,
      actor,
      { meetingMinutes: 50 },
      before?.version ?? 0,
    );
    expect(saved.version).toBe((before?.version ?? 0) + 1);
  });

  it('the first save of a tenant without a row creates it at version 1', async () => {
    const fresh = await scheduleTenant('schfresh', { bind: false });
    expect(await readScheduleSettings(fresh.db)).toEqual({ rules: DEFAULTS, version: 0 });
    const saved = await setScheduleSettings(fresh.db, actor, { maxDaysAhead: 30 }, 0);
    expect(saved).toEqual({ rules: { ...DEFAULTS, maxDaysAhead: 30 }, version: 1 });
  }, 60_000);

  it('of two first saves of a tenant without a row one wins and the other conflicts', async () => {
    const fresh = await scheduleTenant('schrace', { bind: false });
    const results = await Promise.allSettled([
      setScheduleSettings(fresh.db, actor, { maxDaysAhead: 30 }, 0),
      setScheduleSettings(fresh.db, actor, { maxDaysAhead: 40 }, 0),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    const won = results.find((r) => r.status === 'fulfilled') as PromiseFulfilledResult<{
      rules: { maxDaysAhead: number };
    }>;
    const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(lost.reason).toBeInstanceOf(ScheduleSettingsConflictError);
    const stored = await readScheduleSettings(fresh.db);
    expect(stored.version).toBe(1);
    expect(stored.rules.maxDaysAhead).toBe(won.value.rules.maxDaysAhead);
  }, 60_000);
});
