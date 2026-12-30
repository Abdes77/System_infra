// Helpers of the record and configuration procedure tests: a tenant on the seeded CRM template
// with one user per role, each signed in, and a client per user.
import { join } from 'node:path';
import type { ConfigDoc, ConfigObject, Pin } from '@erp/config';
import { commitVersion, layersOf } from '@erp/config/server';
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

/** The version of the CRM template on the platform; the seed's answer, asked once per worker. */
let seededVersion: Promise<number> | null = null;
/**
 * The template does not change while the tests run, and a version once published stays, so the
 * workspaces of a worker pin the version of one seed instead of comparing the whole template again
 * for each. A seed that fails is tried again by the next workspace.
 */
export function crmVersion(): Promise<number> {
  if (!seededVersion) {
    // Another test file may be seeding the same template at this moment: seedTemplate waits for it.
    const seeding: Promise<number> = withConn('admin', 'platform', (conn) =>
      seedTemplate(conn, seedActor, join(templatesDir, 'crm')),
    ).then((seeded) => seeded.version);
    seededVersion = seeding;
    seeding.catch(() => {
      if (seededVersion === seeding) seededVersion = null;
    });
  }
  return seededVersion;
}

const crmPin = async (): Promise<Pin> => ({ templateId: crm.id, version: await crmVersion() });
/** The document of the seeded CRM template, for a test that publishes a template made of it. */
export async function crmDoc(): Promise<ConfigDoc> {
  const [layer] = await layersOf([await crmPin()]);
  if (!layer) throw new Error('the CRM template is not published');
  return layer.doc as ConfigDoc;
}

/**
 * A tenant provisioned on the seeded CRM template, with one member per role, on plan `plan`;
 * `extra` objects of the tenant's own are published with the role `limited`. `on`: a template of the
 * test that holds the CRM's objects, in its place; no later version may take a pinned one out.
 */
export async function crmWorkspace(
  plan = 'standard',
  extra: ConfigObject[] = [],
  on?: Pin,
): Promise<Workspace> {
  const pin = on ?? (await crmPin());
  const emails = Object.fromEntries(
    [...ROLE_NAMES, 'mover'].map((r) => [r, `${unique(r)}@example.test`]),
  ) as Record<RoleName | 'mover', string>;
  const tenant = await seedTenant({
    subdomain: unique('crm'),
    plan,
    users: [emails.admin, emails.sales, emails.viewer, emails.limited, emails.mover],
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
  const userIdOf = (role: RoleName | 'mover') => tenant.users[emails[role]] as string;
  const everyone = [...ROLE_NAMES, 'mover'] as const;
  for (const role of everyone) await setUserRoles(db, seedActor, userIdOf(role), [roleOf[role]]);
  // Each signs in with their own address, code and session: two at a time. All at once would pass the
  // cap on a tenant's work at the same time (`db.concurrent`, 4), which counts in its usage.
  const member = async (role: RoleName | 'mover'): Promise<Member> => ({
    role: role as RoleName,
    email: emails[role],
    userId: userIdOf(role),
    session: await signInAs(emails[role], tenant.host),
  });
  const signedIn: Member[] = [];
  for (let i = 0; i < everyone.length; i += 2) {
    signedIn.push(...(await Promise.all(everyone.slice(i, i + 2).map(member))));
  }
  const mover = signedIn.pop() as Member;
  const members = Object.fromEntries(signedIn.map((m) => [m.role, m])) as Record<RoleName, Member>;
  return {
    tenantId: tenant.tenantId,
    host: tenant.host,
    db,
    members,
    mover,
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
