// The portal and data (design part 20, 2.10; docs/plan of track T20B): what a role of the customer
// portal opens, and for whom. This file grows with the track; every case is titled `T20B attack: …`
// and has a control that shows the attacked way does open for who may use it. T20BS03: the id of a
// portal role in `tenant.user_roles` gives a member nothing.
//
// The tenants are this file's own (`seedTenant`, which makes each with `createTestTenant` and adds its
// members) and are purged at the end; the isolation world is never made here.
import type { ConfigObject, DraftOp } from '@erp/config';
import { applyDraftOps, commitVersion, getDraft, publish } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { unique } from '../request-path/support.ts';
import { callAs } from './api.ts';

const seedActor = { userId: null, staffId: null, requestId: 'isolation-portal-data' };
type Body = Record<string, unknown>;
const en = (text: string) => ({ en: text });

/** A tenant of this file: its host, its database handle and its members by the name of each. */
interface DataTenant {
  tenantId: string;
  host: string;
  db: TenantDb;
  members: Record<string, TestSession>;
}
const made: string[] = [];

/** A tenant whose published configuration is `objects`, with these features and signed-in members. */
async function dataTenant(
  objects: ConfigObject[],
  names: readonly string[],
  features: readonly string[] = [],
): Promise<DataTenant> {
  const emails = names.map((name) => `${unique(name)}@example.test`);
  const tenant = await seedTenant({
    subdomain: unique('portaldata'),
    plan: 'standard',
    users: emails,
  });
  made.push(tenant.tenantId);
  await overrideFeatures(tenant.tenantId, Object.fromEntries(features.map((key) => [key, true])));
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, seedActor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 2, objects },
  });
  const members: Record<string, TestSession> = {};
  for (const [i, name] of names.entries()) {
    members[name] = await signInAs(emails[i] as string, tenant.host);
  }
  return { tenantId: tenant.tenantId, host: tenant.host, db, members };
}

/**
 * Publishes a portal role in the tenant, with `more` operations of the same draft (pages, views and
 * workflows that name it), and gives its id. Written by the setup, so no publisher is judged.
 */
async function publishPortalRole(
  t: DataTenant,
  key: string,
  rules: Body,
  more: (roleId: string) => unknown[] = () => [],
): Promise<string> {
  const id = newId();
  const body = { name: en(key), audience: 'portal', grants: {}, rules };
  const ops = [{ op: 'add', object: { id, kind: 'role', key, body } }, ...more(id)] as DraftOp[];
  const draft = await getDraft(t.db);
  const view = await applyDraftOps(t.db, seedActor, { expectedRev: draft?.rev ?? 0, ops });
  await publish(t.db, seedActor, { baseVersion: view.baseVersion, expectedRev: view.rev });
  return id;
}

/** Puts a role id into `tenant.user_roles` as the migrator, past every rule of the server. */
async function rawRole(t: DataTenant, userId: string, roleId: string): Promise<void> {
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    await c.query(
      `insert into tenant.user_roles (tenant_id, user_id, role_id)
       values ($1::uuid, $2::uuid, $3::uuid)`,
      [t.tenantId, userId, roleId],
    );
    await c.query('commit');
  });
}

const [TICKET, TITLE, NOTE, SUBJECT, ABOUT] = [newId(), newId(), newId(), newId(), newId()];
const [CLERK, TWIN, WRITER] = [newId(), newId(), newId()];
const [PAGE, NAV, VIEW] = [newId(), newId(), newId()];
/** Button workflows: one for the portal role alone, one for its twin. */
const [PORTAL_BUTTON, TWIN_BUTTON] = [newId(), newId()];
const entry = (id: string, kind: string, key: string, body: Body) =>
  ({ id, kind, key, rev: 1, body }) as unknown as ConfigObject;
const type = (id: string, key: string, labelFieldId: string) =>
  entry(id, 'record_type', key, {
    name: en(key),
    pluralName: en(key),
    storage: 'json',
    labelFieldId,
  });
const field = (id: string, typeId: string, key: string, more: Body) =>
  entry(id, 'field', key, { typeId, name: en(key), order: 1, type: 'text', ...more });
const everything = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
};
/** What the portal role and its twin, a member role, both give. */
const rules = { [TICKET]: everything };
const base = [
  type(TICKET, 'x_ticket', TITLE),
  field(TITLE, TICKET, 'x_title', {}),
  type(NOTE, 'x_note', SUBJECT),
  field(SUBJECT, NOTE, 'x_subject', {}),
  field(ABOUT, NOTE, 'x_about', { type: 'reference', targetTypeId: TICKET, order: 2 }),
  entry(CLERK, 'role', 'x_clerk', {
    name: en('Clerk'),
    grants: {},
    rules: { [NOTE]: { read: { allow: true } } },
  }),
  entry(TWIN, 'role', 'x_twin', { name: en('Twin'), grants: {}, rules }),
  entry(WRITER, 'role', 'x_writer', {
    name: en('Writer'),
    grants: {},
    rules: { [TICKET]: everything, [NOTE]: everything },
  }),
];
/** A page, its navigation item, a view and two button workflows that name the roles. */
const naming = (roleId: string) => {
  const roles = [roleId, TWIN];
  const button = (named: string[]): Body => {
    const step = newId();
    return {
      name: en('Press'),
      enabled: true,
      trigger: { kind: 'button', roles: named },
      runAs: { kind: 'trigger' },
      start: step,
      steps: [{ id: step, type: 'condition', when: { formula: '1 = 1' } }],
    };
  };
  const add = (id: string, kind: string, key: string, body: Body) => ({
    op: 'add',
    object: { id, kind, key, body },
  });
  return [
    add(PAGE, 'page', 'x_page', {
      title: en('Tickets'),
      params: [],
      vars: [],
      root: { id: newId(), type: 'text', v: 1, settings: { text: en('Tickets') } },
      roles,
    }),
    add(NAV, 'nav_item', 'x_nav', { label: en('Tickets'), pageId: PAGE, order: 1, roles }),
    add(VIEW, 'view', 'x_view', { name: en('Open tickets'), typeId: TICKET, roles }),
    add(PORTAL_BUTTON, 'workflow', 'x_portal_button', button([roleId])),
    add(TWIN_BUTTON, 'workflow', 'x_twin_button', button([TWIN])),
  ];
};

let a: DataTenant;
let ticket: string;
let note: string;
const LABEL = 'Only for who reads tickets';
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
/** `attacker` and `plain` are clerks, and the attacker has the portal role's id in a raw row. */
type Who = 'writer' | 'attacker' | 'control' | 'plain';
const idOf = (who: Who) => a.members[who]?.userId as string;
const call = (who: Who, procedure: string, input?: unknown) =>
  callAs(app, { host: a.host, cookie: a.members[who]?.cookie ?? null }, procedure, input);
const ok = async <T>(who: Who, procedure: string, input?: unknown): Promise<T> => {
  const res = await call(who, procedure, input);
  expect(res.status, `${procedure} as ${who}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
};

beforeAll(async () => {
  a = await dataTenant(
    base,
    ['writer', 'attacker', 'control', 'plain'],
    ['views.core', 'workflows.core'],
  );
  const portalRole = await publishPortalRole(a, 'x_customer', rules, naming);
  await setUserRoles(a.db, seedActor, idOf('writer'), [WRITER]);
  await setUserRoles(a.db, seedActor, idOf('plain'), [CLERK]);
  await setUserRoles(a.db, seedActor, idOf('attacker'), [CLERK]);
  await rawRole(a, idOf('attacker'), portalRole);
  await setUserRoles(a.db, seedActor, idOf('control'), [CLERK, TWIN]);
  const create = (typeId: string, values: Body) =>
    ok<{ id: string }>('writer', 'records.create', { typeId, values });
  ticket = (await create(TICKET, { [TITLE]: LABEL })).id;
  // A note every clerk reads, which names the ticket.
  note = (await create(NOTE, { [SUBJECT]: 'A note', [ABOUT]: ticket })).id;
}, 120_000);
afterAll(async () => {
  for (const tenantId of made) await purgeTenant(tenantId);
});

describe('T20B attack: a portal role in user_roles', () => {
  it('T20B attack: a portal role in user_roles gives a member no record and no label', async () => {
    const values = { [TITLE]: 'Written' };
    const calls: [string, Body][] = [
      ['records.list', { typeId: TICKET }],
      ['records.get', { typeId: TICKET, id: ticket }],
      ['records.labels', { typeId: TICKET, ids: [ticket] }],
      ['records.totals', { typeId: TICKET, measures: [{ fn: 'count' }] }],
      ['records.create', { typeId: TICKET, values }],
      ['records.update', { typeId: TICKET, id: ticket, expectedVersion: 1, values }],
      ['records.remove', { typeId: TICKET, id: ticket, expectedVersion: 1 }],
    ];
    for (const [procedure, input] of calls) {
      const res = await call('attacker', procedure, input);
      expect(JSON.stringify(res.data), procedure).not.toContain(LABEL);
      // Refused, or (labels) nothing; the answer of a clerk without that row.
      if (procedure === 'records.labels') expect(res).toEqual({ status: 200, data: {} });
      else expect([403, 404], `${procedure} ${JSON.stringify(res.data)}`).toContain(res.status);
      expect(res, procedure).toEqual(await call('plain', procedure, input));
    }
    // The note itself is theirs; what it names stays an id.
    const read = await ok<{ values: Body }>('attacker', 'records.get', { typeId: NOTE, id: note });
    expect(read.values[SUBJECT]).toBe('A note');
    // The control holds a member role with the same rules, and nothing the attacker did changed it.
    for (const [procedure, input] of calls) {
      // The control's own update made version 2, which it removes.
      const version = procedure === 'records.remove' ? { expectedVersion: 2 } : {};
      await ok('control', procedure, { ...input, ...version });
    }
  });

  it('T20B attack: a portal role in user_roles gives a member no page, view, type or grant', async () => {
    interface Resolved {
      config: {
        heldRoleIds: string[];
        pages: { id: string }[];
        navigation: unknown;
        views?: unknown;
        recordTypes: { id: string }[];
        grants: Record<string, boolean>;
      };
    }
    const configOf = async (who: Who) => (await ok<Resolved>(who, 'config.resolved')).config;
    const [attacker, plain, control] = [
      await configOf('attacker'),
      await configOf('plain'),
      await configOf('control'),
    ];
    // Exactly what a clerk without that row is given.
    expect(attacker).toEqual(plain);
    expect(attacker.heldRoleIds).toEqual([CLERK]);
    expect(Object.values(attacker.grants)).not.toContain(true);
    for (const id of [PAGE, NAV, VIEW]) {
      expect(JSON.stringify(attacker), id).not.toContain(id);
      expect(JSON.stringify(control), id).toContain(id);
    }
    expect(attacker.recordTypes.map((t) => t.id)).not.toContain(TICKET);
    expect(control.recordTypes.map((t) => t.id)).toContain(TICKET);

    interface Me {
      roles: { id: string }[];
      grants: Record<string, boolean>;
      permissionsVersion: unknown;
    }
    const [me, plainMe] = [await ok<Me>('attacker', 'me.get'), await ok<Me>('plain', 'me.get')];
    expect(me.roles.map((r) => r.id)).toEqual([CLERK]);
    expect(me.grants).toEqual(plainMe.grants);
    expect(me.permissionsVersion).toEqual(plainMe.permissionsVersion);
    expect((await ok<Me>('control', 'me.get')).roles.map((r) => r.id).sort()).toEqual(
      [CLERK, TWIN].sort(),
    );
  });
});

describe('T20B attack: a portal role opens a workflow button', () => {
  it('T20B attack: a portal role opens a workflow button: refused for a member with its id', async () => {
    const start = (who: Who, workflowId: string) =>
      call(who, 'workflows.start', { workflowId, commandId: newId() });
    const refused = await start('attacker', PORTAL_BUTTON);
    expect([refused.status, (refused.data as { code?: string }).code]).toEqual([403, 'FORBIDDEN']);
    const runs = () =>
      a.db.read((tx) =>
        tx.query<{ workflow_id: string }>(
          `select workflow_id::text as workflow_id from tenant.workflow_runs
            where tenant_id = $1::uuid`,
          [tx.tenantId],
        ),
      );
    expect(await runs()).toEqual([]);
    // The control: a member role the trigger names opens its button.
    const started = await start('control', TWIN_BUTTON);
    expect(started.status, JSON.stringify(started.data)).toBe(200);
    expect((await runs()).map((r) => r.workflow_id)).toEqual([TWIN_BUTTON]);
    expect((await start('attacker', TWIN_BUTTON)).status).toBe(403);
  });
});
