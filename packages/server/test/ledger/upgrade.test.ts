// A tenant on the CRM template without the ledger takes it by the ordinary upgrade (step T18LS18,
// autobuild/SPEC.md Q18.34). "Before" is the CRM folder with the objects of T18LS06 and T18LS17
// taken out by the ids below; "after" is the folder as it is. Both are published the way a release
// publishes a template (`seedTemplate`, which sends a large document in parts) and the tenant is
// upgraded by the staff procedures `upgrades.plan` and `upgrades.apply`. The tenant has changes of
// its own, ten records, and a country pack applied before the ledger existed.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type ConfigDoc,
  type ConfigObject,
  DRAFT_OPS_MAX,
  effectiveConfig,
  parseConfigDoc,
  rolesOf,
} from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  getPublished,
  loadConfigInput,
  publish,
  resetLoaderCaches,
} from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { buildAccessPolicy } from '@erp/permissions';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  opsBetween,
  readTemplate,
  seedTemplate,
  templatesDir,
} from '../../../../tools/seed/templates.mjs';
import { type StaffTestSession, signInStaff, staffApp } from '../../../server-admin/src/testing.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';

const P = '0190f200-0000-7000-8000-';
const id = (n: number) => `${P}${String(n).padStart(12, '0')}`;
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => id(from + i));

// ---------- what T18LS06 and T18LS17 added, by id ----------

const ACCOUNT = id(18001);
const ENTRY = id(18002);
const LINE = id(18003);
const COST_CENTER = id(18004);
const PROJECT = id(18005);
const LEDGER_TYPES = [ACCOUNT, ENTRY, LINE, COST_CENTER, PROJECT];
const LEDGER_FIELDS = [
  ...range(18101, 18109),
  ...range(18201, 18217),
  ...range(18301, 18319),
  ...range(18401, 18403),
  ...range(18501, 18503),
];
const FINANCE = id(2004);
const ADDED = new Set([...LEDGER_TYPES, ...LEDGER_FIELDS, FINANCE]);

// ---------- the CRM template, before and after ----------

const ADMIN_ROLE = id(2001);
const SALES_ROLE = id(2002);
const VIEWER_ROLE = id(2003);
const COMPANY = id(101);
const after = readTemplate(join(templatesDir, 'crm')).doc as ConfigDoc;
type Rules = Record<string, Record<string, unknown>>;
type RoleBody = { name: Record<string, string>; grants: object; rules: Rules };
const bodyOf = (doc: { objects: ConfigObject[] }, objectId: string) => {
  const found = doc.objects.find((o) => o.id === objectId);
  if (!found) throw new Error(`no object ${objectId}`);
  return found.body as unknown as Record<string, unknown> & RoleBody;
};
/** `rules` without the ledger's types. */
const withoutLedger = (rules: Rules): Rules =>
  Object.fromEntries(Object.entries(rules).filter(([typeId]) => !LEDGER_TYPES.includes(typeId)));
const before: ConfigDoc = {
  ...after,
  objects: after.objects
    .filter((o) => !ADDED.has(o.id))
    .map((o) =>
      o.kind === 'role'
        ? ({ ...o, body: { ...o.body, rules: withoutLedger(bodyOf(after, o.id).rules) } } as never)
        : o,
    ),
};

// ---------- the template of the test's own ----------

const provisioner = { userId: null, staffId: null, requestId: 'test.ledger.upgrade' };
const templateKey = `crmld_${unique('t')}`;
const templateId = newId();
const folder = mkdtempSync(join(tmpdir(), 'ledger-upgrade-'));
/** Publishes `doc` as the next version, as `pnpm seed:templates` does. */
async function release(doc: ConfigDoc): Promise<number> {
  mkdirSync(join(folder, 'objects'), { recursive: true });
  writeFileSync(
    join(folder, 'template.json'),
    JSON.stringify({ id: templateId, key: templateKey, name: `CRM ledger ${templateKey}` }),
  );
  writeFileSync(join(folder, 'objects', 'all.json'), JSON.stringify({ objects: doc.objects }));
  const made = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, provisioner, folder),
  );
  return made.version;
}

// ---------- a tenant with changes of its own ----------

const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
const staff = staffApp();
const tenants: string[] = [];
const ALLOW = { allow: true };

interface Workspace {
  tenantId: string;
  host: string;
  admin: TestSession;
  sales: TestSession;
  own: TestSession;
  finance: TestSession;
  userIds: Record<'admin' | 'sales' | 'own' | 'finance', string>;
}

async function workspace(version: number): Promise<Workspace> {
  const emails = (['admin', 'sales', 'own', 'finance'] as const).map(
    (name) => [name, `${unique(name)}@example.test`] as const,
  );
  const made = await seedTenant({
    subdomain: unique('ldg'),
    plan: 'standard',
    users: emails.map(([, email]) => email),
  });
  tenants.push(made.tenantId);
  await commitVersion(getTenantDb(made.tenantId), provisioner, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId, version }],
    doc: { schemaVersion: after.schemaVersion, objects: [] },
  });
  const userIds = Object.fromEntries(
    emails.map(([name, email]) => [name, made.users[email] as string]),
  ) as Workspace['userIds'];
  await setUserRoles(getTenantDb(made.tenantId), provisioner, userIds.admin, [ADMIN_ROLE]);
  await setUserRoles(getTenantDb(made.tenantId), provisioner, userIds.sales, [SALES_ROLE]);
  const sessions = await Promise.all(emails.map(([, email]) => signInAs(email, made.host)));
  const [admin, sales, own, finance] = sessions as [
    TestSession,
    TestSession,
    TestSession,
    TestSession,
  ];
  return { ...made, admin, sales, own, finance, userIds };
}

const call = (w: Workspace, session: TestSession, path: string, input?: unknown) =>
  app.as(session, w.host).call(path, input);
async function ok<T>(w: Workspace, session: TestSession, path: string, input?: unknown) {
  const { status, data } = await call(w, session, path, input);
  expect(status, `${path} ${JSON.stringify(data)}`).toBe(200);
  return data as T;
}

/** The builder's way: operations on the draft, then publish. */
async function change(w: Workspace, ops: unknown[]): Promise<void> {
  const db = getTenantDb(w.tenantId);
  const published = await getPublished(db);
  const draft = await applyDraftOps(db, provisioner, { expectedRev: 0, ops: ops as never });
  await publish(db, provisioner, { baseVersion: published?.version ?? 0, expectedRev: draft.rev });
}

/** The tenant's configuration as it applies: the layers with its own document on them. */
async function effective(w: Workspace) {
  resetLoaderCaches();
  const { layers, doc } = await loadConfigInput(w.tenantId);
  const own = parseConfigDoc(doc);
  return { own, all: effectiveConfig({ layers, doc: own }), pins: layers.map((l) => l.version) };
}

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
const companies = async (w: Workspace) =>
  (await ok<{ rows: Row[] }>(w, w.admin, 'records.list', { typeId: COMPANY, limit: 50 })).rows;

interface Shown {
  navigation: unknown;
  pages: unknown;
  recordTypes: { id: string }[];
}
const shownTo = async (w: Workspace, session: TestSession) =>
  (await ok<{ config: Shown }>(w, session, 'config.resolved')).config;

async function switchOn(tenantId: string, keys: readonly string[]): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    for (const key of keys) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [tenantId, JSON.stringify(Object.fromEntries(keys.map((key) => [key, true])))],
    );
  });
}

// ---------- the upgrade, as staff do it ----------

let owner: StaffTestSession;
interface Outcome {
  tenantId: string;
  ok: boolean;
  code?: string;
  issues?: { path: string; code: string }[];
  plan?: unknown;
  items?: { id: string; kind: string; key: string; change: string }[];
}
async function upgrade(name: 'upgrades.plan' | 'upgrades.apply', tenantId: string, to: number) {
  const { status, data } = await staff.call(
    name,
    { tenantIds: [tenantId], target: { templateId, version: to } },
    owner.cookie,
  );
  expect(status, `${name} ${JSON.stringify(data)}`).toBe(200);
  return (data as { results: Outcome[] }).results[0] as Outcome;
}

let versions = { before: 0, after: 0 };
let w: Workspace;
let entity = '';
let planned: Outcome;
let applied: Outcome;
/** What the tenant was before the upgrade, to be compared by content. */
let was: {
  own: ConfigDoc;
  all: { objects: ConfigObject[] };
  rows: Row[];
  shown: { admin: Shown; sales: Shown };
  packStatus: { status: string; applied: { parts: Record<string, string> } | null };
};

const OWN_FIELD = newId();
const OWN_ROLE = newId();

beforeAll(async () => {
  owner = await signInStaff('owner');
  versions = { before: await release(before), after: 0 };
  w = await workspace(versions.before);
  await switchOn(w.tenantId, ['money.entities', 'money.packs']);

  const salesBody = structuredClone(bodyOf(before, SALES_ROLE));
  delete (salesBody.rules[COMPANY] as Record<string, unknown>).create;
  await change(w, [
    {
      op: 'update',
      id: COMPANY,
      body: { ...bodyOf(before, COMPANY), name: { en: 'Client' }, pluralName: { en: 'Clients' } },
    },
    {
      op: 'add',
      object: {
        id: OWN_FIELD,
        kind: 'field',
        key: 'x_segment',
        body: { typeId: COMPANY, type: 'text', name: { en: 'Segment' }, order: 900 },
      },
    },
    {
      op: 'add',
      object: {
        id: OWN_ROLE,
        kind: 'role',
        key: 'x_desk',
        body: { name: { en: 'Desk' }, grants: {}, rules: { [COMPANY]: { read: ALLOW } } },
      },
    },
    { op: 'update', id: SALES_ROLE, body: salesBody },
  ]);
  await setUserRoles(getTenantDb(w.tenantId), provisioner, w.userIds.own, [OWN_ROLE]);

  const nameField = before.objects.find(
    (o) =>
      o.kind === 'field' && o.key === 'name' && (o.body as { typeId: string }).typeId === COMPANY,
  ) as ConfigObject;
  for (let i = 1; i <= 10; i += 1) {
    await ok(w, w.admin, 'records.create', {
      typeId: COMPANY,
      values: { [nameField.id]: `Example company ${i}`, [OWN_FIELD]: `segment ${i % 3}` },
    });
  }

  // A pack applied while the template knows no ledger: the chart is left out.
  entity = (
    await ok<{ id: string }>(w, w.admin, 'money.entities.create', {
      code: 'SE',
      name: 'Example AB',
      baseCurrency: 'SEK',
      country: 'SE',
    })
  ).id;
  await ok(w, w.admin, 'money.packs.apply', { legalEntityId: entity });

  const state = await effective(w);
  was = {
    own: state.own,
    all: state.all as { objects: ConfigObject[] },
    rows: await companies(w),
    shown: { admin: await shownTo(w, w.admin), sales: await shownTo(w, w.sales) },
    packStatus: await ok(w, w.admin, 'money.packs.status', { legalEntityId: entity }),
  };

  versions.after = await release(after);
  planned = await upgrade('upgrades.plan', w.tenantId, versions.after);
  applied = await upgrade('upgrades.apply', w.tenantId, versions.after);
  await setUserRoles(getTenantDb(w.tenantId), provisioner, w.userIds.finance, [FINANCE]);
}, 240_000);

afterAll(async () => {
  for (const tenantId of tenants) await purgeTenant(tenantId);
  rmSync(folder, { recursive: true, force: true });
});

describe('a tenant on the CRM template without the ledger takes the upgrade', () => {
  it('"before" is the folder without the ledger; the folder is too large for one call of operations', () => {
    expect(after.objects.filter((o) => ADDED.has(o.id))).toHaveLength(ADDED.size);
    expect(before.objects).toHaveLength(after.objects.length - ADDED.size);
    expect(JSON.stringify(before)).not.toMatch(/ledger/);
    // A new platform publishes the folder whole, in parts; a platform that had the version before
    // sends the difference. A tenant is upgraded by no operations at all (`upgrades.apply`).
    expect(after.objects.length).toBeGreaterThan(DRAFT_OPS_MAX);
    expect(opsBetween(before, after).length).toBeLessThan(DRAFT_OPS_MAX);
    expect(versions.after).toBe(versions.before + 1);
  });

  it('upgrade 1: the types and roles arrive; own changes and records are as they were', async () => {
    expect(planned).toMatchObject({ ok: true, issues: [] });
    expect(applied).toMatchObject({ ok: true });
    const state = await effective(w);
    expect(state.pins).toEqual([versions.after]);
    expect(state.all.objects.length).toBeGreaterThan(DRAFT_OPS_MAX);

    const now = new Map((state.all.objects as ConfigObject[]).map((o) => [o.id, o]));
    const then = new Map(was.all.objects.map((o) => [o.id, o]));
    expect([...now.keys()].filter((key) => !then.has(key)).sort()).toEqual([...ADDED].sort());
    expect([...then.keys()].filter((key) => !now.has(key))).toEqual([]);
    // Everything there was is the same by content; only `admin` gained the ledger's rules.
    for (const [key, object] of then) {
      if (key === ADMIN_ROLE) continue;
      expect(now.get(key)?.body, object.key).toEqual(object.body);
    }
    const adminNow = bodyOf(state.all as never, ADMIN_ROLE);
    expect(withoutLedger(adminNow.rules)).toEqual(bodyOf(was.all, ADMIN_ROLE).rules);
    expect(adminNow.grants).toEqual(bodyOf(was.all, ADMIN_ROLE).grants);
    for (const roleId of [ADMIN_ROLE, FINANCE]) {
      const rules = bodyOf(state.all as never, roleId).rules;
      for (const typeId of LEDGER_TYPES) {
        expect(rules[typeId], `${roleId} ${typeId}`).toEqual(bodyOf(after, roleId).rules[typeId]);
      }
    }
    expect(bodyOf(state.all as never, COMPANY).name).toEqual({ en: 'Client' });
    expect(state.own.objects).toEqual(was.own.objects);

    expect(await companies(w)).toEqual(was.rows);
    expect(was.rows).toHaveLength(10);

    const typeIds = (await shownTo(w, w.admin)).recordTypes.map((t) => t.id);
    expect(typeIds).toEqual(expect.arrayContaining(LEDGER_TYPES));
    for (const session of [w.admin, w.finance]) {
      for (const typeId of LEDGER_TYPES) {
        await ok(w, session, 'records.list', { typeId, limit: 1 });
      }
    }
  });

  it('upgrade 2: sales and a role of the tenant’s own have no right on the ledger', async () => {
    const state = await effective(w);
    // This tenant changed `sales`, so it keeps its own. A tenant that left `sales` or `viewer`
    // alone takes the template's body of them, which names no type of the ledger either.
    for (const roleId of [SALES_ROLE, VIEWER_ROLE]) {
      const { rules } = bodyOf(after, roleId);
      expect(withoutLedger(rules), roleId).toEqual(rules);
    }
    for (const [roleId, userId, session] of [
      [SALES_ROLE, w.userIds.sales, w.sales],
      [OWN_ROLE, w.userIds.own, w.own],
    ] as const) {
      const policy = buildAccessPolicy(rolesOf(state.all, [roleId]), { id: userId });
      for (const typeId of LEDGER_TYPES) {
        const rule = policy.types[typeId] ?? policy.all;
        for (const action of ['read', 'create', 'update', 'delete'] as const) {
          expect(rule?.[action]?.allow ?? false, `${roleId} ${typeId} ${action}`).toBe(false);
        }
        expect(rule?.actions?.post?.allow ?? false).toBe(false);
        const { status } = await call(w, session, 'records.list', { typeId, limit: 1 });
        expect([403, 404], `${roleId} ${typeId} ${status}`).toContain(status);
      }
      expect(
        (await shownTo(w, session)).recordTypes.filter((t) => LEDGER_TYPES.includes(t.id)),
      ).toEqual([]);
    }
  });

  it('upgrade 3: without ledger.core there is no page, no entry and no ledger procedure', async () => {
    for (const [name, session] of [
      ['admin', w.admin],
      ['sales', w.sales],
    ] as const) {
      const shown = await shownTo(w, session);
      expect(shown.pages, name).toEqual(was.shown[name].pages);
      expect(shown.navigation, name).toEqual(was.shown[name].navigation);
    }
    const entryId = newId();
    const inputs: Record<string, unknown> = {
      'ledger.chart.install': { legalEntityId: entity, commandId: newId() },
      'ledger.entries.check': { id: entryId },
      'ledger.entries.post': { id: entryId, expectedVersion: 1, commandId: newId() },
      'ledger.entries.reverse': { id: entryId, commandId: newId() },
      'ledger.settings.get': { legalEntityId: entity },
      'ledger.settings.set': { legalEntityId: entity, patch: { autoPost: false } },
    };
    for (const [path, input] of Object.entries(inputs)) {
      for (const session of [w.admin, w.finance]) {
        const { status, data } = await call(w, session, path, input);
        expect([status, (data as { code?: string }).code], path).toEqual([404, 'NOT_FOUND']);
      }
    }
  });

  it('upgrade 4: a pack applied before is outdated, and applying it again installs the chart', async () => {
    expect(was.packStatus.status).toBe('outdated');
    expect(Object.keys(was.packStatus.applied?.parts ?? {})).toEqual(['tax']);
    const status = () =>
      ok<{ status: string; applied: { parts: object } }>(w, w.admin, 'money.packs.status', {
        legalEntityId: entity,
      });
    const accounts = () =>
      ok<{ rows: Row[] }>(w, w.admin, 'records.list', { typeId: ACCOUNT, limit: 200 });
    expect((await status()).status).toBe('outdated');
    expect((await accounts()).rows).toEqual([]);
    await ok(w, w.admin, 'money.packs.apply', { legalEntityId: entity });
    const done = await status();
    expect(done.status).toBe('ready');
    expect(Object.keys(done.applied.parts).sort()).toEqual(['chart', 'tax']);
    const numbers = (await accounts()).rows.map((r) => r.values[id(18101)]);
    expect(numbers).toEqual(expect.arrayContaining(['1930', '2641', '3001']));
  });

  it('upgrade 5: a type or role with the key of a new one is refused or kept, never lost', async () => {
    const t = await workspace(versions.before);
    const nameId = newId();
    const typeId = newId();
    const roleId = newId();
    const typeBody = (label: string) => ({
      name: { en: label },
      pluralName: { en: label },
      storage: 'json',
      labelFieldId: nameId,
    });
    const object = (kind: string, objectId: string, key: string, body: object) => ({
      op: 'add',
      object: { id: objectId, kind, key, body },
    });
    const roleBody = { name: { en: 'Money' }, grants: {}, rules: {} };
    const db = getTenantDb(t.tenantId);
    // The builder refuses the keys themselves: a tenant's own keys start with `x_`.
    for (const op of [
      object('record_type', typeId, 'ledger_account', typeBody('Mine')),
      object('role', roleId, 'finance', roleBody),
    ]) {
      await expect(
        applyDraftOps(db, provisioner, { expectedRev: 0, ops: [op] as never }),
      ).rejects.toMatchObject({ issues: [expect.objectContaining({ code: 'reserved_key' })] });
    }
    // Nor does a version take them past the builder.
    const entry = (kind: string, entryId: string, key: string, body: object) => ({
      id: entryId,
      kind,
      key,
      rev: 1,
      body,
    });
    for (const objects of [
      [
        entry('record_type', typeId, 'ledger_account', typeBody('Mine')),
        entry('field', nameId, 'x_name', { typeId, type: 'text', name: { en: 'Name' }, order: 1 }),
      ],
      [entry('role', roleId, 'finance', roleBody)],
    ]) {
      await expect(
        commitVersion(db, provisioner, {
          source: 'upgrade',
          expectedVersion: 1,
          pins: [{ templateId, version: versions.before }],
          doc: { schemaVersion: after.schemaVersion, objects: objects as ConfigObject[] },
        }),
      ).rejects.toMatchObject({
        issues: [{ path: `objects.${objects[0]?.id}`, code: 'reserved_key' }],
      });
    }
    expect((await getPublished(db))?.version).toBe(1);

    // What the tenant can have: its own of the nearest key, kept beside the new ones.
    await change(t, [
      object('record_type', typeId, 'x_ledger_account', typeBody('Mine')),
      object('field', nameId, 'x_name', { typeId, type: 'text', name: { en: 'Name' }, order: 1 }),
      object('role', roleId, 'x_finance', {
        ...roleBody,
        rules: { [typeId]: { read: ALLOW, create: ALLOW } },
      }),
    ]);
    await setUserRoles(db, provisioner, t.userIds.own, [roleId]);
    await ok(t, t.own, 'records.create', { typeId, values: { [nameId]: 'Kept' } });
    const mine = () => ok<{ rows: Row[] }>(t, t.own, 'records.list', { typeId, limit: 10 });
    const rows = (await mine()).rows;
    const ownBefore = (await effective(t)).own.objects;
    expect(await upgrade('upgrades.apply', t.tenantId, versions.after)).toMatchObject({ ok: true });
    const state = await effective(t);
    expect(state.own.objects).toEqual(ownBefore);
    const keys = state.all.objects.map((o) => `${o.kind}:${o.key}`);
    for (const key of [
      'record_type:x_ledger_account',
      'record_type:ledger_account',
      'role:x_finance',
      'role:finance',
    ]) {
      expect(keys, key).toContain(key);
    }
    expect((await mine()).rows).toEqual(rows);
    expect(rows).toHaveLength(1);
  });
});
