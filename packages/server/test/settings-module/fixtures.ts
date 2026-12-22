// Fixtures of the module settings tests (TSETS04): a module of every kind of value with a run-
// unique name (preset rows are platform data and outlive a run), a fresh tenant, and reads of
// the tables the app's roles may not read (audit, outbox) as the migrator.
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { defineModule, defineSetting, f, type ModuleSettings } from '@erp/settings-registry';

export const RUN = newId().replaceAll('-', '').slice(-10);
let seq = 0;
/** A module name unique to this run and call (`[a-z][a-z0-9_]{0,39}`). */
export const moduleName = (label: string): string => `${label}_${RUN}_${++seq}`;

export const actorOf = (userId: string | null = newId()): Actor => ({
  userId,
  staffId: null,
  requestId: `tsets04-${newId()}`,
});

const label = (key: string) => `tset:settings.${key.replaceAll('.', '_')}`;

/** A module with one setting of each kind, the layer options and a sensitive value. */
export function fixtureModule(name: string): ModuleSettings {
  return defineModule(name, [
    defineSetting({
      module: name,
      key: 'reply.greeting',
      field: f.text({ minLength: 1, maxLength: 120 }),
      default: 'Hello',
      tenantEditable: true,
      labelKey: label('greeting'),
    }),
    defineSetting({
      module: name,
      key: 'reply.tone',
      field: f.choice([
        { value: 'friendly', labelKey: 'tset:tone.friendly' },
        { value: 'formal', labelKey: 'tset:tone.formal' },
        { value: 'direct', labelKey: 'tset:tone.direct' },
      ]),
      default: 'friendly',
      tenantEditable: true,
      labelKey: label('tone'),
    }),
    defineSetting({
      module: name,
      key: 'reply.channels',
      field: f.choice(
        [
          { value: 'email', labelKey: 'tset:channel.email' },
          { value: 'sms', labelKey: 'tset:channel.sms' },
          { value: 'chat', labelKey: 'tset:channel.chat' },
        ],
        { multiple: true },
      ),
      default: ['email'],
      tenantEditable: true,
      labelKey: label('channels'),
    }),
    defineSetting({
      module: name,
      key: 'reply.limit',
      field: f.number({ min: 0, max: 100, integer: true }),
      default: 10,
      tenantEditable: true,
      labelKey: label('limit'),
    }),
    defineSetting({
      module: name,
      key: 'reply.ratio',
      field: f.number({ min: 0, max: 1 }),
      default: 0.5,
      tenantEditable: true,
      labelKey: label('ratio'),
    }),
    defineSetting({
      module: name,
      key: 'reply.enabled',
      field: f.boolean(),
      default: true,
      tenantEditable: true,
      labelKey: label('enabled'),
    }),
    defineSetting({
      module: name,
      key: 'reply.release',
      field: f.nullable(f.number({ min: 1, max: 600, integer: true }), 'tset:settings.never'),
      default: 30,
      tenantEditable: true,
      labelKey: label('release'),
    }),
    defineSetting({
      module: name,
      key: 'reply.banned',
      field: f.list(f.text({ maxLength: 40 })),
      default: [],
      tenantEditable: true,
      labelKey: label('banned'),
    }),
    defineSetting({
      module: name,
      key: 'reply.window',
      field: f.object({
        open: { labelKey: 'tset:window.open', field: f.time() },
        close: { labelKey: 'tset:window.close', field: f.time() },
      }),
      default: { open: '09:00', close: '17:00' },
      tenantEditable: true,
      labelKey: label('window'),
    }),
    defineSetting({
      module: name,
      key: 'pricing.max_discount',
      field: f.money({ currencies: ['EUR', 'USD'], min: 0, max: 1_000_000 }),
      default: { amount: 5000, currency: 'EUR' },
      tenantEditable: true,
      labelKey: label('maxDiscount'),
    }),
    defineSetting({
      module: name,
      key: 'text.zip',
      field: f.text(),
      default: 'none',
      tenantEditable: true,
      labelKey: label('zip'),
    }),
    defineSetting({
      module: name,
      key: 'text.note',
      field: f.text({ multiline: true }),
      default: 'none',
      tenantEditable: true,
      labelKey: label('note'),
    }),
    defineSetting({
      module: name,
      key: 'alerts.recipient',
      field: f.text({ format: 'email' }),
      default: 'nobody@example.test',
      tenantEditable: true,
      sensitive: true,
      labelKey: label('recipient'),
    }),
    defineSetting({
      module: name,
      key: 'plan.quota',
      field: f.number({ min: 0, max: 1000, integer: true }),
      default: 100,
      scopes: ['preset'],
      labelKey: label('quota'),
    }),
    defineSetting({
      module: name,
      key: 'plan.style',
      field: f.choice([
        { value: 'plain', labelKey: 'tset:style.plain' },
        { value: 'rich', labelKey: 'tset:style.rich' },
      ]),
      default: 'plain',
      labelKey: label('style'),
    }),
  ]);
}

/** A tenant of its own (no organization), and its database. */
export async function freshTenant(): Promise<{ db: TenantDb; tenantId: string; planKey: string }> {
  const tenant = await createTestTenant();
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query<{ plan_key: string }>('select plan_key from platform.tenants where id = $1::uuid', [
      tenant.tenantId,
    ]),
  );
  return {
    db: getTenantDb(tenant.tenantId),
    tenantId: tenant.tenantId,
    planKey: row?.plan_key ?? '',
  };
}

/** Runs one statement on the tenant database as the migrator, with the tenant set. */
export const asMigrator = <T>(tenantId: string, text: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = (await c.query(text, params)) as T[];
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });

export interface AuditRow {
  action: string;
  object_kind: string;
  object_id: string;
  actor_user_id: string | null;
  detail: Record<string, unknown>;
}

/** The audit rows of one setting, oldest first. */
export const auditOf = (tenantId: string, module: string, key: string) =>
  asMigrator<AuditRow>(
    tenantId,
    `select action, object_kind, object_id, actor_user_id, detail from tenant.audit_log
      where tenant_id = $1::uuid and object_kind = 'module_setting' and object_id = $2
      order by at, id`,
    [tenantId, `${module}.${key}`],
  );

/** The outbox events `settings.module.changed` of one module, oldest first. */
export const eventsOf = (tenantId: string, module: string) =>
  asMigrator<{ topic: string; payload: Record<string, unknown> }>(
    tenantId,
    `select topic, payload from tenant.outbox
      where tenant_id = $1::uuid and topic = 'settings.module.changed' and payload->>'module' = $2
      order by available_at, id`,
    [tenantId, module],
  );

/** The tenant's row of one setting as stored. */
export const storedRow = async (tenantId: string, module: string, key: string) =>
  (
    await asMigrator<{
      value: unknown;
      version: number;
      cleared_at: Date | null;
      updated_by: string | null;
    }>(
      tenantId,
      `select value, version, cleared_at, updated_by from tenant.module_settings
        where tenant_id = $1::uuid and module = $2 and key = $3`,
      [tenantId, module, key],
    )
  )[0];

/** Writes rows behind the store's back (what a stray script or an old version could leave). */
export const insertRaw = (
  tenantId: string,
  module: string,
  rows: { key: string; value: unknown }[],
) =>
  asMigrator(
    tenantId,
    `insert into tenant.module_settings (tenant_id, module, key, value)
     select $1::uuid, $2, r.key, r.value
       from jsonb_to_recordset($3::jsonb) as r(key text, value jsonb)`,
    [tenantId, module, JSON.stringify(rows)],
  );

/** Puts rows into a preset (platform data, as staff would through TSETS06). */
export async function putPreset(
  preset: string,
  module: string,
  values: Record<string, unknown>,
): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    for (const [key, value] of Object.entries(values)) {
      await c.query(
        `insert into platform.module_setting_presets (preset, module, key, value)
         values ($1, $2, $3, $4::jsonb)
         on conflict (preset, module, key) do update set value = excluded.value`,
        [preset, module, key, JSON.stringify(value)],
      );
    }
  });
}

/** Assigns a named preset to a tenant (`tenant_overrides.setting_preset`); null removes it. */
export async function assignPreset(tenantId: string, preset: string | null): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, setting_preset) values ($1::uuid, $2)
       on conflict (tenant_id) do update set setting_preset = excluded.setting_preset`,
      [tenantId, preset],
    ),
  );
}

/** Removes this run's preset rows of the given modules. */
export async function dropPresets(modules: string[]): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.module_setting_presets where module = any($1::text[])', [
      modules,
    ]),
  );
}

/** The error a promise rejects with (fails the test when it resolves). */
export async function failure(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a rejection');
}
