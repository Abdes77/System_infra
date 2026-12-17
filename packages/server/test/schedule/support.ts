// Test support of the schedule (step TSCHS04a): a tenant on the CRM template, published and
// bound (`bindSchedule`), with the feature `schedule.core`. The helpers `grantFeatures`,
// `inChange` and `unique` are the inbox's, re-exported here, not copied.
import { join } from 'node:path';
import type { ConfigDoc, Pin } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { withConn } from '@erp/db/testing';
import type { SchemaView } from '@erp/records';
import { readTemplate, seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { bindSchedule, type ScheduleBindings } from '../../src/schedule/binding.ts';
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
