// Helpers of the record and configuration procedure tests: a tenant on the seeded CRM template
// with one user per role, each signed in, and a client per user.
import { join } from 'node:path';
import type { ConfigDoc, ConfigObject, Pin } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { readTemplate, seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { seedTenant, signInAs, type TestClient, type TestSession } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';

const crm = readTemplate(join(templatesDir, 'crm')) as {
  id: string;
  key: string;
  doc: ConfigDoc;
};
const objects = crm.doc.objects as ConfigObject[];
export const objectOf = (
  kind: ConfigObject['kind'],
  key: string,
  typeId?: string,
): ConfigObject => {
  const found = objects.find(
    (o) =>
      o.kind === kind &&
      o.key === key &&
      (typeId === undefined || (o.body as { typeId?: string }).typeId === typeId),
  );
  if (!found) throw new Error(`crm has no ${kind} ${key}`);
  return found;
};

export const DEAL = objectOf('record_type', 'deal').id;
export const COMPANY = objectOf('record_type', 'company').id;
export const NAME = objectOf('field', 'name', DEAL).id;
export const AMOUNT = objectOf('field', 'amount', DEAL).id;
export const STAGE = objectOf('field', 'stage', DEAL).id;
export const PROBABILITY = objectOf('field', 'probability', DEAL).id;
export const ROLE_IDS = {
  admin: objectOf('role', 'admin').id,
  sales: objectOf('role', 'sales').id,
  viewer: objectOf('role', 'viewer').id,
};
/** A role of the tenant itself: it may update deals but never sees their amount. */
export const LIMITED_ROLE = '0190f300-0000-7000-8000-000000002001';

export type RoleName = 'admin' | 'sales' | 'viewer' | 'limited';
export const ROLE_NAMES: RoleName[] = ['admin', 'sales', 'viewer', 'limited'];

const rule = (allow: boolean) => ({ allow });
const limitedRole: ConfigObject = {
  id: LIMITED_ROLE,
  kind: 'role',
  key: 'x_limited',
  rev: 1,
  body: {
    name: { en: 'Limited' },
    grants: {},
    rules: {
      [DEAL]: {
        read: rule(true),
        create: rule(true),
        update: rule(true),
        fields: { [AMOUNT]: 'hidden' },
      },
    },
  },
} as ConfigObject;

const seedActor = { userId: null, staffId: null, requestId: 'server-procedures-seed' };

export interface Member {
  role: RoleName;
  email: string;
  userId: string;
  session: TestSession;
}
export interface Workspace {
  tenantId: string;
  host: string;
  db: TenantDb;
  members: Record<RoleName, Member>;
  /** A member whose roles a test changes. */
  mover: Member;
  pin: Pin;
}

/**
 * A tenant provisioned on the seeded CRM template, with one member per role, on plan `plan`;
 * `extra` objects of the tenant's own are published with the role `limited`.
 */
export async function crmWorkspace(
  plan = 'standard',
  extra: ConfigObject[] = [],
  placement?: 'shared',
): Promise<Workspace> {
  // Another test file may be seeding the same template at this moment: seedTemplate waits for it.
  const seeded = (await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, seedActor, join(templatesDir, 'crm')),
  )) as { version: number };
  const pin: Pin = { templateId: crm.id, version: seeded.version };
  const emails = Object.fromEntries(
    [...ROLE_NAMES, 'mover'].map((r) => [r, `${unique(r)}@example.test`]),
  ) as Record<RoleName | 'mover', string>;
  const tenant = await seedTenant({
    subdomain: unique('crm'),
    plan,
    users: [emails.admin, emails.sales, emails.viewer, emails.limited, emails.mover],
    placement,
  });
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, seedActor, {
    source: 'provision',
    expectedVersion: null,
    pins: [pin],
    doc: { schemaVersion: 1, objects: [limitedRole, ...extra] },
  });
  const roleOf: Record<RoleName | 'mover', string> = {
    ...ROLE_IDS,
    limited: LIMITED_ROLE,
    mover: ROLE_IDS.viewer,
  };
  const member = async (role: RoleName | 'mover'): Promise<Member> => {
    const email = emails[role];
    const userId = tenant.users[email] as string;
    await setUserRoles(db, seedActor, userId, [roleOf[role]]);
    return { role: role as RoleName, email, userId, session: await signInAs(email, tenant.host) };
  };
  const members = {} as Record<RoleName, Member>;
  for (const role of ROLE_NAMES) members[role] = await member(role);
  return {
    tenantId: tenant.tenantId,
    host: tenant.host,
    db,
    members,
    mover: await member('mover'),
    pin,
  };
}

export type Call = TestClient['call'];
export interface Answer<T = unknown> {
  status: number;
  data: T;
}
export const answer = async <T>(
  p: Promise<{ status: number; data: unknown }>,
): Promise<Answer<T>> => (await p) as Answer<T>;
