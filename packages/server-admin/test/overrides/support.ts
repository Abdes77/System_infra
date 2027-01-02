// Helpers of the override tests: a tenant on the seeded CRM template whose admin is signed in to
// the client API, a record in it, and reads of what the staff API changed.
import { join } from 'node:path';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { seedTenant, signInAs, type TestSession } from '@erp/server/testing';
import { seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';

export const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;

/** The ids of the CRM template (`templates/crm`): the company type, its text fields, the admin role and the sales role. */
export const COMPANY = '0190f200-0000-7000-8000-000000000101';
export const ADMIN_ROLE = '0190f200-0000-7000-8000-000000002001';
export const SALES_ROLE = '0190f200-0000-7000-8000-000000002002';
/** The text fields of a company. */
export const COMPANY_FIELDS = {
  name: '0190f200-0000-7000-8000-000000011101',
  website: '0190f200-0000-7000-8000-000000011102',
  email: '0190f200-0000-7000-8000-000000011104',
  address: '0190f200-0000-7000-8000-000000011107',
};

const seedActor = { userId: null, staffId: null, requestId: 'overrides-tests' };

export interface Workspace {
  tenantId: string;
  host: string;
  db: TenantDb;
  email: string;
  session: TestSession;
}

/**
 * Makes sure feature keys exist in `platform.features`, as `pnpm seed:platform` does, so
 * `overrides.setFeature` may name them. A key that no test plan holds (`workflows.core`) has a row
 * only when some file put it there first, and no file may count on another having run before it.
 */
export async function ensureFeatures(...keys: string[]): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    for (const key of keys) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
  });
}

/** A tenant provisioned on the seeded CRM template, with its admin signed in. */
export async function crmWorkspace(plan = 'standard'): Promise<Workspace> {
  await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, seedActor, join(templatesDir, 'crm')),
  );
  const crm = await platformApi('admin').latest_template('crm');
  if (!crm) throw new Error('the CRM template is not seeded');
  const email = `${unique('admin')}@example.test`;
  const tenant = await seedTenant({ subdomain: unique('ov'), plan, users: [email] });
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, seedActor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId: crm.templateId, version: crm.version }],
    doc: { schemaVersion: 1, objects: [] },
  });
  await setUserRoles(db, seedActor, tenant.users[email] as string, [ADMIN_ROLE]);
  return {
    tenantId: tenant.tenantId,
    host: tenant.host,
    db,
    email,
    session: await signInAs(email, tenant.host),
  };
}

/** The `platform.staff_audit` rows of one staff member for one target. */
export const staffAuditRows = (staffId: string, target: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      'select action, detail::text as detail from platform.staff_audit where staff_id = $1 and target = $2 order by at, id',
      [staffId, target],
    ),
  );
