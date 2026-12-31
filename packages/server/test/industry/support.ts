// Workspaces for the tests of installing layers: a base of this file with one type of customers and a
// role for each kind of person, and the two sample modules with a pack, all under ids of their own.
import type { ConfigDoc, LayerManifest, Pin, RawLayer } from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  getDraft,
  getPublished,
  listVersions,
  publish,
  rollback,
} from '@erp/config/server';
import { getTenantDb, type SqlRunner, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { getUserRoleIds, setUserRoles } from '@erp/permissions/server';
import {
  changed,
  emptyBase,
  objectOf,
  ownSamples,
  packLayer,
  pinOf,
  publishLayer,
} from '../../../config/test/layers/publish.ts';
import { insertSql } from '../../../db/test/contract/support.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import type { InstallAnswer, InstallInput } from '../../src/industry/index.ts';
import { type InstallSeamPoint, setInstallSeam } from '../../src/industry/install.ts';
import { seedTenant } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';

export const seedActor = { userId: null, staffId: null, requestId: 'industry-test' };
export const STAFF = newId();

// ---------- layers ----------

const samples = ownSamples();
export const alpha = samples.alpha;
export const beta = samples.beta;
export const pack = samples.pack;
if (!pack.pack) throw new Error('no pack');
/** The pack a company had before. Two packs may not have one field; here only the order matters. */
export const formerPack: RawLayer = {
  ...packLayer(pack.pack, `former_${newId().replaceAll('-', '').slice(-10)}`, [alpha, beta]),
  doc: { schemaVersion: 2, objects: [] },
};

export const CUSTOMER = newId();
export const PHONE = newId();
export const ROLES = {
  /** Everything on customers, the builder and the members. */
  owner: newId(),
  /** The builder alone. */
  builder: newId(),
  /** The builder and the members, and no customer. */
  office: newId(),
  /** As `office`, and customers without their telephone number. */
  desk: newId(),
  seller: newId(),
  /** Reads customers once the module alpha is there. */
  guest: newId(),
};
type Person = keyof typeof ROLES;

export const allow = { allow: true };
const everything = { read: allow, create: allow, update: allow, delete: allow };
export const role = (id: string, key: string, body: object) => ({
  ...{ id, kind: 'role', key, rev: 1 },
  body: { name: { en: key }, grants: {}, rules: {}, ...body },
});
/** The operation that adds such a role to the company's draft. */
export const addRole = (id: string, key: string, body: object) => {
  const { rev: _rev, ...object } = role(id, key, body);
  return { op: 'add', object };
};
const customers = { name: { en: 'Customer' }, pluralName: { en: 'Customers' }, storage: 'json' };

export const base: RawLayer = {
  ...emptyBase(),
  doc: {
    schemaVersion: 2,
    objects: [
      { id: CUSTOMER, kind: 'record_type', key: 'customer', rev: 1, body: customers },
      {
        ...{ id: PHONE, kind: 'field', key: 'customer_phone', rev: 1 },
        body: { typeId: CUSTOMER, type: 'text', name: { en: 'Telephone' }, order: 10 },
      },
      role(ROLES.owner, 'owner', {
        grants: { customize: true, manageMembers: true },
        rules: { [CUSTOMER]: everything },
      }),
      role(ROLES.builder, 'builder', { grants: { customize: true } }),
      role(ROLES.office, 'office', { grants: { customize: true, manageMembers: true } }),
      role(ROLES.desk, 'desk', {
        grants: { customize: true, manageMembers: true },
        rules: { [CUSTOMER]: { read: allow, fields: { [PHONE]: 'hidden' } } },
      }),
      role(ROLES.seller, 'seller', { rules: { [CUSTOMER]: { read: allow } } }),
      role(ROLES.guest, 'guest', { rules: { [CUSTOMER]: { read: allow } } }),
    ],
  },
  manifest: { when: { [`${ROLES.guest}:${CUSTOMER}`]: [alpha.key] }, words: false },
};

export const ALPHA_UNIT = objectOf(alpha, 'alpha_unit').id as string;
export const ALPHA_ADMIN = objectOf(alpha, 'alpha_admin').id as string;
/** `for: "choose"`: reads units, and jobs when the module beta is there. */
export const ALPHA_CLERK = objectOf(alpha, 'alpha_clerk').id as string;
export const BETA_ADMIN = objectOf(beta, 'beta_admin').id as string;
export const BETA_PORTAL = objectOf(beta, 'beta_portal').id as string;
/** `for: "choose"`, of alpha: reads customers, a type of the base. */
export const ALPHA_CALLER = newId();
alpha.doc = {
  ...(alpha.doc as ConfigDoc),
  objects: [
    ...(alpha.doc as ConfigDoc).objects,
    role(ALPHA_CALLER, 'alpha_caller', { rules: { [CUSTOMER]: { read: allow } } }) as never,
  ],
};
const alphaManifest = alpha.manifest as LayerManifest;
alpha.manifest = {
  ...alphaManifest,
  roles: [...alphaManifest.roles, { id: ALPHA_CALLER, for: 'choose' }],
};

export async function publishLayers(...more: RawLayer[]): Promise<void> {
  for (const raw of [base, alpha, beta, pack, formerPack, ...more]) await publishLayer(raw);
}
export { changed, objectOf, pinOf, publishLayer };
export const pins = (...raws: RawLayer[]): Pin[] => raws.map(pinOf);

// ---------- workspaces ----------

export interface Workspace {
  tenantId: string;
  db: TenantDb;
  users: Record<Person | 'mover', string>;
}
const PEOPLE = ['owner', 'builder', 'office', 'seller'] as const;
const created: string[] = [];

export interface WorkspaceOptions {
  storage?: 1 | 2;
  layers?: RawLayer[];
  /** Objects of the company's own document. */
  own?: object[];
  /** Who is there with their role; `mover` is always a member without one. */
  people?: readonly Person[];
}

/** A company on the base (or `layers`), its people members and each with the role of their name. */
export async function workspace({
  storage = 2,
  layers = [base],
  own = [],
  people = PEOPLE,
}: WorkspaceOptions = {}): Promise<Workspace> {
  const names = [...people, 'mover'] as const;
  const emails = names.map((name) => `${unique(name)}@example.test`);
  const tenant = await seedTenant({ subdomain: unique('ind'), plan: 'standard', users: emails });
  created.push(tenant.tenantId);
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, seedActor, {
    ...{ source: 'provision', expectedVersion: null, pins: pins(...layers), storage },
    doc: { schemaVersion: 2, objects: own },
  });
  const users = Object.fromEntries(
    names.map((name, i) => [name, tenant.users[emails[i] as string]]),
  ) as Workspace['users'];
  for (const name of people) await setUserRoles(db, seedActor, users[name], [ROLES[name]]);
  return { tenantId: tenant.tenantId, db, users };
}
export async function purgeWorkspaces(): Promise<void> {
  for (const tenantId of created.splice(0)) await purgeTenant(tenantId);
}

/** The person is no member of the company any more; what they hold stays. */
export const leave = (w: Workspace, who: keyof Workspace['users']) =>
  withConn('migrator', 'platform', (c) =>
    c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
      ...[w.tenantId, w.users[who]],
    ]),
  );
export const limit = (w: Workspace, limits: Record<string, number>) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, ($2::text)::jsonb)
       on conflict (tenant_id) do update set limits = excluded.limits`,
      [w.tenantId, JSON.stringify(limits)],
    ),
  );

/** Runs `then` at the point of the command, the `nth` time it comes there; without: it stops there. */
export function at(point: InstallSeamPoint, nth = 1, then?: () => Promise<unknown>): void {
  let seen = 0;
  setInstallSeam(async (here) => {
    if (here !== point) return;
    seen += 1;
    if (seen !== nth) return;
    if (!then) throw new Error('stopped');
    await then();
  });
}

/** The input of an install of `alpha` by the owner, with what a test changes. */
export const input = (w: Workspace, over: Partial<InstallInput> = {}): InstallInput => ({
  tenantId: w.tenantId,
  by: { user: w.users.owner },
  add: pins(alpha),
  roles: [],
  expectedVersion: 1,
  commandId: newId(),
  ...over,
});

export const rolesOf = (w: Workspace, who: Person | 'mover') => getUserRoleIds(w.db, w.users[who]);
export const give = (w: Workspace, who: Person | 'mover', ...roleIds: string[]) =>
  setUserRoles(w.db, seedActor, w.users[who], roleIds);
export const versionsOf = async (w: Workspace) => (await listVersions(w.db)).map((v) => v.version);
export const pinsOf = async (w: Workspace) => (await getPublished(w.db))?.pins;

/** Everything a stop could leave half done: the pins, who holds what, and the rows of the commands. */
export async function stateOf(w: Workspace) {
  const people = Object.keys(w.users) as (keyof Workspace['users'])[];
  const held: Record<string, string[]> = {};
  for (const who of people) held[who] = await rolesOf(w, who);
  return { versions: await versionsOf(w), pins: await pinsOf(w), held };
}
export const changesOf = (w: Workspace) =>
  w.db.read((tx) =>
    tx.query(
      `select state, reason, kind, from_version, to_version, by_user::text as by_user,
              by_staff::text as by_staff, modules_added, pack_before::text as pack_before,
              pack_after::text as pack_after, asked, answer
         from tenant.industry_changes where tenant_id = $1::uuid order by at, id`,
      [tx.tenantId],
    ),
  );

/** Writes one row of the factory of `table` for this company, with `over` laid over it. */
export async function plant(w: Workspace, table: string, over: Record<string, unknown>) {
  const made = tenantRows[table]?.(w.tenantId);
  if (!made) throw new Error(`no row factory for ${table}`);
  const { text, params } = insertSql(table, { ...made.row, ...over } as never);
  await asMigrator(w, (c) => c.query(text, params));
}
export const asMigrator = (w: Workspace, fn: (c: SqlRunner) => Promise<unknown>) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
    await fn(c);
    await c.query('commit');
  });

/** The company publishes a change of its own. */
export async function publishOwn(w: Workspace, ...ops: object[]): Promise<void> {
  const draft = await getDraft(w.db);
  const opened = await applyDraftOps(w.db, seedActor, {
    expectedRev: draft?.rev ?? 0,
    ops: ops as never,
  });
  await publish(w.db, seedActor, { baseVersion: opened.baseVersion, expectedRev: opened.rev });
}
export const rollBackTo = (w: Workspace, toVersion: number) =>
  rollback(w.db, seedActor, { toVersion });

/** `{ code, reason?, issues? }` of what a call was refused with, or its answer. */
export async function outcome(run: Promise<InstallAnswer>): Promise<unknown> {
  try {
    return await run;
  } catch (error) {
    const { code, reason, issues } = error as {
      code?: string;
      reason?: string;
      issues?: { path: string; code: string; message?: string }[];
    };
    if (code === undefined) throw error;
    return {
      code,
      ...(reason === undefined ? {} : { reason }),
      ...(issues && issues.length > 0
        ? { issues: issues.map((issue) => `${issue.path} ${issue.code}`) }
        : {}),
    };
  }
}
export const refusedWith = (...issues: string[]) => ({ code: 'VALIDATION', issues });
export const FORBIDDEN = { code: 'FORBIDDEN' };
