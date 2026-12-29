// The schedule's binding to its booking type (step TSCHS04a; design part 37 M3 and 6; Q37.33):
// `resolveScheduleBinding` by keys with each issue code naming its key, and in the database
// `bindSchedule` through `commitChange` and `readScheduleBinding`, which keeps using the ids after
// a rename and reports `schedule_binding_stale` once a bound field is gone.
import { type ConfigObject, effectiveConfig, toSchemaView } from '@erp/config';
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { type TenantDb, ValidationError } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import type { FieldTypeKey, SchemaView } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { resolveBinding } from '../../src/inbox/binding.ts';
import {
  bindSchedule,
  readScheduleBinding,
  resolveScheduleBinding,
  SCHEDULE_BINDING_CODES,
  SCHEDULE_FIELD_KEYS,
  SCHEDULE_TYPE_KEYS,
  type ScheduleBindings,
  scheduleTypeIdsOf,
} from '../../src/schedule/binding.ts';
import {
  actor,
  asMigrator,
  BOOKING,
  bookingField,
  crm,
  inChange,
  type ScheduleTenant,
  scheduleTenant,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const crmSchema = (): SchemaView =>
  toSchemaView(
    effectiveConfig({
      layers: [{ templateId: crm.id, version: 1, doc: crm.doc }],
      doc: { schemaVersion: crm.doc.schemaVersion, objects: [] },
    }),
  );
/** The CRM schema with `change` applied to a deep copy. */
const changed = (change: (schema: SchemaView) => void): SchemaView => {
  const schema = structuredClone(crmSchema());
  change(schema);
  return schema;
};
const booking = (schema: SchemaView) => {
  const type = schema.types.find((t) => t.key === 'schedule_booking');
  if (!type) throw new Error('no booking type');
  return type;
};
const fieldOf = (schema: SchemaView, key: string) => {
  const field = booking(schema).fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field;
};

describe('SCHEDULE_FIELD_KEYS', () => {
  it('names the one booking type and its eleven fields with their types (TSCHS02)', () => {
    expect(SCHEDULE_TYPE_KEYS).toEqual(['schedule_booking']);
    const types: Record<string, FieldTypeKey> = Object.fromEntries(
      Object.entries(SCHEDULE_FIELD_KEYS.schedule_booking).map(([k, r]) => [k, r.type]),
    );
    expect(types).toEqual({
      title: 'text',
      starts_at: 'dateTime',
      ends_at: 'dateTime',
      status: 'choice',
      customer_name: 'text',
      customer_email: 'email',
      customer_phone: 'phone',
      location: 'text',
      notes: 'longText',
      assignee: 'user',
      source: 'choice',
    });
    expect(SCHEDULE_BINDING_CODES).toEqual([
      'schedule_type_missing',
      'schedule_field_missing',
      'schedule_field_type',
      'schedule_binding_stale',
    ]);
  });
});

describe('resolveScheduleBinding', () => {
  it('binds the CRM template by keys to the fixed ids of the booking type', () => {
    const { bindings, issues } = resolveScheduleBinding(crmSchema());
    expect(issues).toEqual([]);
    expect(bindings?.schedule_booking.typeId).toBe(BOOKING);
    const keys = Object.keys(SCHEDULE_FIELD_KEYS.schedule_booking);
    expect(Object.keys(bindings?.schedule_booking.fields ?? {})).toEqual(keys);
    keys.forEach((key, i) => {
      expect(bindings?.schedule_booking.fields[key as 'title'], key).toBe(bookingField(i + 1));
    });
    expect(scheduleTypeIdsOf(bindings as ScheduleBindings)).toEqual({ schedule_booking: BOOKING });
  });

  it('names a missing type: schedule_type_missing', () => {
    const schema = changed((s) => {
      s.types = s.types.filter((t) => t.key !== 'schedule_booking');
    });
    expect(resolveScheduleBinding(schema)).toEqual({
      bindings: null,
      issues: [{ code: 'schedule_type_missing', key: 'schedule_booking' }],
    });
    // The inbox's binding does not care: the two modules bind separately.
    expect(resolveBinding(schema).issues).toEqual([]);
  });

  it('names a missing field: schedule_field_missing', () => {
    const schema = changed((s) => {
      const type = booking(s);
      type.fields = type.fields.filter((f) => f.key !== 'ends_at' && f.key !== 'source');
    });
    expect(resolveScheduleBinding(schema)).toEqual({
      bindings: null,
      issues: [
        { code: 'schedule_field_missing', key: 'schedule_booking.ends_at' },
        { code: 'schedule_field_missing', key: 'schedule_booking.source' },
      ],
    });
  });

  it('names a field of another type: schedule_field_type', () => {
    const schema = changed((s) => {
      fieldOf(s, 'starts_at').type = 'date';
      fieldOf(s, 'customer_email').type = 'text';
    });
    expect(resolveScheduleBinding(schema)).toEqual({
      bindings: null,
      issues: [
        { code: 'schedule_field_type', key: 'schedule_booking.starts_at' },
        { code: 'schedule_field_type', key: 'schedule_booking.customer_email' },
      ],
    });
  });

  it('finds the type by key, wherever it is and whatever else it has', () => {
    const schema = changed((s) => {
      s.types.reverse();
      booking(s).fields.push({ id: bookingField(99), key: 'x_extra', type: 'number' });
    });
    expect(resolveScheduleBinding(schema).bindings).toEqual(
      resolveScheduleBinding(crmSchema()).bindings,
    );
  });
});

// ---------- in the database ----------

let t: ScheduleTenant;
let db: TenantDb;

async function publishOps(ops: Parameters<typeof applyDraftOps>[2]['ops']): Promise<void> {
  const draft = await getDraft(db);
  if (!draft) throw new Error('the tenant has no configuration');
  const next = await applyDraftOps(db, actor, { expectedRev: draft.rev, ops });
  await publish(db, actor, { baseVersion: next.baseVersion, expectedRev: next.rev });
}

const settingsRow = () =>
  db.read(async (tx) => {
    const [row] = await tx.query<{ bindings: unknown; rules: unknown; version: number }>(
      'select bindings, rules, version from tenant.schedule_settings where tenant_id = $1::uuid',
      [tx.tenantId],
    );
    return row;
  });
const auditCount = async () =>
  (
    await asMigrator<{ n: number }>(
      t.tenantId,
      `select count(*)::int as n from tenant.audit_log
        where tenant_id = $1::uuid and action = 'schedule.settings.bind'`,
      [t.tenantId],
    )
  )[0]?.n ?? 0;

describe('bindSchedule and readScheduleBinding', () => {
  beforeAll(async () => {
    t = await scheduleTenant('schbind', { bind: false });
    db = t.db;
  }, 60_000);

  it('a tenant without a binding reads as not bound, without an issue', async () => {
    expect(await readScheduleBinding(db)).toEqual({ bindings: null, stored: null, issues: [] });
  });

  it('refuses a schema with issues and writes nothing', async () => {
    const schema = changed((s) => {
      fieldOf(s, 'status').type = 'text';
    });
    const refused = await bindSchedule(db, actor, schema).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as ValidationError).issues).toEqual([
      { path: 'schedule_booking.status', code: 'schedule_field_type' },
    ]);
    expect(await settingsRow()).toBeUndefined();
    expect(await auditCount()).toBe(0);
  });

  it('stores the ids through commitChange with the audit action schedule.settings.bind', async () => {
    const bindings = await bindSchedule(db, actor, t.schema);
    expect(bindings).toEqual(resolveScheduleBinding(crmSchema()).bindings);
    expect(await settingsRow()).toEqual({ bindings, rules: {}, version: 1 });
    expect(await auditCount()).toBe(1);
    const events = await asMigrator<{ payload: { types: Record<string, string> } }>(
      t.tenantId,
      `select payload from tenant.outbox
        where tenant_id = $1::uuid and topic = 'schedule.settings.bind'`,
      [t.tenantId],
    );
    expect(events.map((e) => e.payload.types)).toEqual([{ schedule_booking: BOOKING }]);
    expect(await readScheduleBinding(db)).toEqual({ bindings, stored: bindings, issues: [] });
    // The inbox's settings row is not touched by the schedule's bind.
    const inbox = await db.read((tx) =>
      tx.query('select 1 from tenant.inbox_settings where tenant_id = $1::uuid', [tx.tenantId]),
    );
    expect(inbox).toEqual([]);
    // Binding again replaces the bindings, counts the version up and keeps the meeting rules.
    await inChange(db, (tx) =>
      tx.query(
        `update tenant.schedule_settings set rules = '{"slot_minutes":30}'::jsonb
          where tenant_id = $1::uuid`,
        [tx.tenantId],
      ),
    );
    await bindSchedule(db, actor, t.schema);
    expect(await settingsRow()).toEqual({ bindings, rules: { slot_minutes: 30 }, version: 2 });
  });

  it('after a renamed label in the published configuration, the same ids stay bound', async () => {
    const before = (await readScheduleBinding(db)).bindings;
    const type = crm.doc.objects.find((o) => o.id === BOOKING) as ConfigObject;
    const title = crm.doc.objects.find((o) => o.id === bookingField(1)) as ConfigObject;
    await publishOps([
      {
        op: 'update',
        id: BOOKING,
        body: { ...(type.body as object), name: { en: 'Meeting' }, pluralName: { en: 'Meetings' } },
      },
      {
        op: 'update',
        id: bookingField(1),
        body: { ...(title.body as object), name: { en: 'Topic' } },
      },
    ]);
    const after = await readScheduleBinding(db);
    expect(after.issues).toEqual([]);
    expect(after.bindings).toEqual(before);
    // Binding again after the rename gives the same ids.
    expect(await bindSchedule(db, actor, await publishedSchema(db.tenantId))).toEqual(before);
  });

  it('a field removed from the published configuration makes the binding stale', async () => {
    const NOTES = bookingField(9);
    await publishOps([{ op: 'remove', id: NOTES }]);
    const state = await readScheduleBinding(db);
    expect(state.bindings).toBeNull();
    expect(state.stored?.schedule_booking.fields.notes).toBe(NOTES);
    expect(state.issues).toEqual([
      { code: 'schedule_binding_stale', key: 'schedule_booking.notes' },
    ]);
    // Binding again is refused while the key has no field.
    const refused = await bindSchedule(db, actor, await publishedSchema(db.tenantId)).catch(
      (e: unknown) => e,
    );
    expect((refused as ValidationError).issues).toEqual([
      { path: 'schedule_booking.notes', code: 'schedule_field_missing' },
    ]);
  });

  it('a stored binding that lacks a key of SCHEDULE_FIELD_KEYS is stale at that key', async () => {
    const bindings = structuredClone(
      resolveScheduleBinding(crmSchema()).bindings,
    ) as ScheduleBindings;
    delete (bindings.schedule_booking.fields as Record<string, string>).source;
    await inChange(db, (tx) =>
      tx.query(
        'update tenant.schedule_settings set bindings = $2::jsonb where tenant_id = $1::uuid',
        [tx.tenantId, JSON.stringify(bindings)],
      ),
    );
    expect((await readScheduleBinding(db, crmSchema())).issues).toEqual([
      { code: 'schedule_binding_stale', key: 'schedule_booking.source' },
    ]);
  });

  it('a stored type id gone from the schema is stale at the type key', async () => {
    const schema = changed((s) => {
      booking(s).id = bookingField(98);
    });
    await bindSchedule(db, actor, crmSchema());
    expect((await readScheduleBinding(db, schema)).issues).toEqual([
      { code: 'schedule_binding_stale', key: 'schedule_booking' },
    ]);
  });
});
