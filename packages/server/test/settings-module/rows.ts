// The rows of the module settings as a test reads and writes them behind the store's back. Apart from
// `fixtures.ts`, which declares modules, so that a test file that needs the rows alone can share its
// worker's modules (`nodeIsolationReasons` of vitest.config.ts).
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { heldConn } from '../../../db/test/held-conn.ts';

export const RUN = newId().replaceAll('-', '').slice(-10);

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

/** Kept open between the statements: opening a connection costs more than one of them. */
const migrator = heldConn('migrator', 'tenant');

/** Runs one statement on the tenant database as the migrator, with the tenant set. */
export const asMigrator = <T>(tenantId: string, text: string, params: unknown[] = []) =>
  migrator.run(async (c) => {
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
