// Test support of the schedule (step TSCHS04a): a tenant on the CRM template, published and
// bound (`bindSchedule`), with the feature `schedule.core`. The helpers `grantFeatures`,
// `inChange` and `unique` are the inbox's, re-exported here, not copied.
import { join } from 'node:path';
import type { ConfigDoc, Pin } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRecordStore, type RecordStore, type SchemaView } from '@erp/records';
import { readTemplate, seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { bindSchedule, type ScheduleBindings } from '../../src/schedule/binding.ts';
import {
  readScheduleSettings,
  type ScheduleRulesInput,
  type ScheduleSettings,
  setScheduleSettings,
} from '../../src/schedule/settings.ts';
import { seedTenant } from '../../src/testing.ts';
import { grantFeatures, inChange, unique } from '../inbox/support.ts';

export { grantFeatures, inChange, unique };

export const actor = { userId: null, staffId: null, requestId: 'schedule-test' };
export const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };

const P = '0190f200-0000-7000-8000-';
/** The fixed ids of the CRM template's booking type and its fields (TSCHS02). */
export const BOOKING = `${P}000000037201`;
export const bookingField = (nn: number) => `${P}0000003721${String(nn).padStart(2, '0')}`;
/** Types of the CRM template that are not the booking type. */
export const DEAL = `${P}000000000103`;
export const NOTE = `${P}000000000105`;
export const LEAD = `${P}000000036003`;

export interface ScheduleTenant {
  tenantId: string;
  db: TenantDb;
  schema: SchemaView;
  /** Null when the tenant was made with `bind: false`. */
  bindings: ScheduleBindings | null;
}

/**
 * A new tenant with the CRM template published and `schedule.core` granted; bound
 * (`bindSchedule`) unless `bind` is false.
 */
export async function scheduleTenant(
  prefix = 'sched',
  { bind = true }: { bind?: boolean } = {},
): Promise<ScheduleTenant> {
  const seeded = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, actor, join(templatesDir, 'crm')),
  );
  const pin: Pin = { templateId: crm.id, version: seeded.version };
  const tenant = await seedTenant({
    subdomain: unique(prefix),
    plan: 'standard',
    users: [`${unique('o')}@schedule.test`],
  });
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [pin],
    doc: { schemaVersion: crm.doc.schemaVersion, objects: [] },
  });
  const schema = await publishedSchema(tenant.tenantId);
  const bindings = bind ? await bindSchedule(db, actor, schema) : null;
  await grantFeatures(tenant.tenantId, ['schedule.core']);
  return { tenantId: tenant.tenantId, db, schema, bindings };
}

/** Rows of the tenant's tables as the migrator reads them (audit and outbox are not the app's). */
export function asMigrator<T>(
  tenantId: string,
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = (await c.query(text, params)) as T[];
    await c.query('commit');
    return rows;
  });
}

// ---------- slots and booking (step TSCHS05) ----------

const WORKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'] as const;

/**
 * Meeting rules for the slot and booking tests: Monday to Friday `open` to `close` in `timeZone`
 * (default America/New_York), 30-minute meetings every 30 minutes, no buffers, no lead time, a
 * week ahead, no day limit; `over` overrides any key.
 */
export function testRules(
  over: ScheduleRulesInput = {},
  { open = '09:00', close = '12:00' }: { open?: string; close?: string } = {},
): ScheduleRulesInput {
  const day = (name: string) => (WORKDAYS.includes(name as never) ? [{ open, close }] : []);
  return {
    timeZone: 'America/New_York',
    weekly: {
      monday: day('monday'),
      tuesday: day('tuesday'),
      wednesday: day('wednesday'),
      thursday: day('thursday'),
      friday: day('friday'),
      saturday: [],
      sunday: [],
    },
    meetingMinutes: 30,
    slotStepMinutes: 30,
    bufferBeforeMinutes: 0,
    bufferAfterMinutes: 0,
    minLeadHours: 0,
    maxDaysAhead: 7,
    maxPerDay: null,
    ...over,
  };
}

/** Saves `rules` as the tenant's meeting rules (at its current version); answers the settings. */
export async function setRules(t: ScheduleTenant, rules: ScheduleRulesInput) {
  const { version } = await readScheduleSettings(t.db);
  return setScheduleSettings(t.db, actor, rules, version) as Promise<ScheduleSettings>;
}

/** Puts `limit` in the stored rules as `maxPerDay`, past every check: the server may not take it. */
export async function storeDayLimit(db: TenantDb, limit: unknown): Promise<void> {
  await inChange(db, (tx) =>
    tx.query(
      `update tenant.schedule_settings set rules = rules || $2::jsonb where tenant_id = $1::uuid`,
      [tx.tenantId, JSON.stringify({ maxPerDay: limit })],
    ),
  );
}

export interface Member {
  store: RecordStore;
  actor: { userId: string; staffId: null; requestId: string };
}

/**
 * A member's own store on the booking type: update allowed, read only with `read` and create only
 * with `create` (both default true), delete never. Not the system store. `userId` names the
 * same person in another tenant; `hidden` and `readonly` are field ids.
 */
export function memberOf(
  t: ScheduleTenant,
  {
    create = true,
    read = true,
    userId = newId(),
    hidden = [] as string[],
    readonly = [] as string[],
  } = {},
): Member {
  const member = { userId, staffId: null, requestId: 'schedule-member' };
  const rule = (allow: boolean) => ({ allow });
  const store = createRecordStore({
    db: t.db,
    schema: t.schema,
    policy: {
      types: {
        [BOOKING]: {
          read: rule(read),
          create: rule(create),
          update: rule(true),
          delete: rule(false),
          hidden,
          readonly,
        },
      },
    },
    actor: member,
  });
  return { store, actor: member };
}

export interface HoldRowOfTest {
  booking_id: string;
  starts_at: Date;
  ends_at: Date;
  state: string;
  source: string;
  command_id: string | null;
  created_by: string | null;
  caller_kind: string | null;
  caller_key: string | null;
}

/** The tenant's holds, by start, as the migrator reads them. */
export function holdsOf(tenantId: string): Promise<HoldRowOfTest[]> {
  return asMigrator<HoldRowOfTest>(
    tenantId,
    `select booking_id, starts_at, ends_at, state, source, command_id, created_by,
            caller_kind, caller_key
       from tenant.schedule_holds where tenant_id = $1::uuid order by starts_at, booking_id`,
    [tenantId],
  );
}

// ---------- booking callers (step TSCH2S05a2) ----------

export interface OfferRowOfTest {
  caller_kind: string;
  caller_key: string;
  slot_id: string;
  expires_at: Date;
}

/** The tenant's kept offers, by key, as the migrator reads them. */
export function offersOf(tenantId: string): Promise<OfferRowOfTest[]> {
  return asMigrator<OfferRowOfTest>(
    tenantId,
    `select caller_kind, caller_key, slot_id, expires_at from tenant.schedule_offers
      where tenant_id = $1::uuid order by caller_kind, caller_key, slot_id`,
    [tenantId],
  );
}
