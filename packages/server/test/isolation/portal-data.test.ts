// The portal and data (design part 20, 2.10; docs/plan of track T20B): what a role of the customer
// portal opens, and for whom. This file grows with the track; every case is titled `T20B attack: …`
// and has a control that shows the attacked way does open for who may use it. T20BS03: the id of a
// portal role in `tenant.user_roles` gives a member nothing. T20BS05b: a portal user reads the records
// of the one they stand for and no other, whatever a request says. T20BS05c: they take no file but
// those records show them, and a grant stored in their role past every check opens and writes nothing.
// T20BS06a: who gives a portal role gives no more than they read themselves, and an id that is no
// portal role of the tenant gives a portal user nothing. T20BS09, the pass over all of it: cursors and
// references into another company, files of another tenant, a portal user at a workflow button. T20BS09b:
// what the store calculates as the system from another company's record is in no answer of the portal,
// and whether a save passes a rule tells nothing of a field hidden from its writer.
//
// The tenants are this file's own (`seedTenant`, which makes each with `createTestTenant` and adds its
// members) and are purged at the end; the isolation world is never made here.
import { type ConfigObject, type DraftOp, effectiveConfig, toSchemaView } from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  getDraft,
  loadConfigInput,
  publish,
  resetLoaderCaches,
} from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { purgeTenant, withConn } from '@erp/db/testing';
import { GRANT_KEYS } from '@erp/permissions';
import { createRoleCache, saveOrgUnit, setMembership, setUserRoles } from '@erp/permissions/server';
import { createRecordStore, recalcComputed, reconcileComputed } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { portalHostFor } from '../../src/portal/domain.ts';
import {
  portalApp,
  portalSignIn,
  seedPortalUser,
  seedTenant,
  signInAs,
  type TestSession,
  testApp,
} from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { unique } from '../request-path/support.ts';
import { type CallOptions, callAs } from './api.ts';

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
const [PAGE, NAV, VIEW, SOURCE] = [newId(), newId(), newId(), newId()];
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
/** A page, its navigation item, a view, a data source and two button workflows that name the roles. */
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
    // Of a connection the tenant has not: who is given the data source is told so, nobody else.
    add(SOURCE, 'data_source', 'x_source', {
      name: en('Orders outside'),
      kind: 'connector',
      connectionKey: 'books',
      operation: 'request',
      input: {},
      params: [],
      rows: { format: 'csv' },
      columns: [{ key: 'number', name: en('Number'), type: 'text', from: 'number' }],
      roles,
    }),
    add(PORTAL_BUTTON, 'workflow', 'x_portal_button', button([roleId])),
    add(TWIN_BUTTON, 'workflow', 'x_twin_button', button([TWIN])),
  ];
};

let a: DataTenant;
let portalRole: string;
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
    ['views.core', 'workflows.core', 'datasources.core'],
  );
  portalRole = await publishPortalRole(a, 'x_customer', rules, naming);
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

  it('T20B attack: a portal role in user_roles gives a member no data source and no row of one', async () => {
    const given = async (who: Who) =>
      (await ok<{ config: { dataSources?: { id: string }[] } }>(who, 'config.resolved')).config
        .dataSources;
    const rowsOf = (who: Who, dataSourceId: string) =>
      call(who, 'dataSources.rows', { dataSourceId, params: {} });
    expect(await given('attacker')).toBeUndefined();
    const refused = await rowsOf('attacker', SOURCE);
    expect([refused.status, (refused.data as { code?: string }).code]).toEqual([404, 'NOT_FOUND']);
    expect(refused).toEqual(await rowsOf('attacker', newId()));
    // The control: a member role the data source names has it, and gets as far as its connection.
    expect((await given('control'))?.map((s) => s.id)).toEqual([SOURCE]);
    expect(await rowsOf('control', SOURCE)).toMatchObject({
      status: 422,
      data: { data: { issues: [{ path: 'dataSource', code: 'connection_missing' }] } },
    });
  });
});

describe('T20B attack: a portal role opens a workflow button', () => {
  const runs = () =>
    a.db.read((tx) =>
      tx.query<{ workflow_id: string }>(
        `select workflow_id::text as workflow_id from tenant.workflow_runs
          where tenant_id = $1::uuid`,
        [tx.tenantId],
      ),
    );

  it('T20B attack: a portal role opens a workflow button: refused for a member with its id', async () => {
    const start = (who: Who, workflowId: string) =>
      call(who, 'workflows.start', { workflowId, commandId: newId() });
    const refused = await start('attacker', PORTAL_BUTTON);
    // As a workflow that is not there: whether one of another role is there is not told.
    expect([refused.status, (refused.data as { code?: string }).code]).toEqual([404, 'NOT_FOUND']);
    const unknown = await start('attacker', newId());
    expect([unknown.status, (unknown.data as { code?: string }).code]).toEqual([404, 'NOT_FOUND']);
    expect(await runs()).toEqual([]);
    // The control: a member role the trigger names opens its button.
    const started = await start('control', TWIN_BUTTON);
    expect(started.status, JSON.stringify(started.data)).toBe(200);
    expect((await runs()).map((r) => r.workflow_id)).toEqual([TWIN_BUTTON]);
    expect((await start('attacker', TWIN_BUTTON)).status).toBe(404);
  });

  it('T20B attack: a portal role opens a workflow button: not to a portal user who holds it either', async () => {
    const host = portalHostFor(a.host.split('.')[0] as string);
    const email = `${unique('pusher')}@example.test`;
    await seedPortalUser({ tenantId: a.tenantId, email, roleIds: [portalRole] });
    const { cookie } = await portalSignIn(email, host);
    const portal = portalApp();
    const input = { workflowId: PORTAL_BUTTON, commandId: newId(), recordId: ticket };
    const before = await runs();
    for (const procedure of ['workflows.start', 'portal.workflows.start']) {
      const res = await callAs(portal, { host, cookie }, procedure, input);
      expect(res.status, procedure).toBe(404);
    }
    expect((await callAs(app, { host: a.host, cookie }, 'workflows.start', input)).status).toBe(
      401,
    );
    expect(await runs()).toEqual(before);
    // The control: they are signed in, and the role does show them the page that has its name.
    const config = await callAs(portal, { host, cookie }, 'portal.config');
    expect(JSON.stringify(config.data)).toContain(PAGE);
  });
});

describe('what a portal user reads', () => {
  const DESIGNER = newId();
  /** A second reference of a note, which no rule follows. */
  const OTHER = newId();
  const DRAFT_PAGE = newId();
  const linked = {
    v: 1,
    root: { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } },
  };
  /** The ticket the user stands for, and through the link its notes; the subject is hidden. */
  const linkedRules = {
    [TICKET]: { read: { allow: true, when: linked } },
    [NOTE]: { read: { allow: true, via: [{ field: ABOUT }] }, fields: { [SUBJECT]: 'hidden' } },
  };
  interface Person {
    cookie: string;
    ticket: string;
    note: string;
    title: string;
  }
  let t: DataTenant;
  let host: string;
  let customer: string;
  let ann: Person;
  let ben: Person;
  const portal = portalApp();
  const as = (who: Person, procedure: string, input?: unknown, more: Partial<CallOptions> = {}) =>
    callAs(portal, { host, cookie: who.cookie, ...more }, procedure, input);
  const read = async (who: Person, procedure: string, input?: unknown) => {
    const res = await as(who, procedure, input);
    expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(200);
    return res.data;
  };
  const byMember = async <T>(
    who: string,
    procedure: string,
    input?: unknown,
    headers: Record<string, string> = {},
  ): Promise<T> => {
    const cookie = t.members[who]?.cookie ?? null;
    const res = await callAs(app, { host: t.host, cookie, headers }, procedure, input);
    expect(res.status, `${procedure} as ${who}: ${JSON.stringify(res.data)}`).toBe(200);
    return res.data as T;
  };
  const isId = (id: string) => ({
    v: 1,
    root: { op: 'eq', left: { field: 'id' }, right: { value: id } },
  });
  /** Every read of records, asking for the ticket and the note of `target`. */
  const readsOf = (target: Person): [string, Body][] => [
    ['portal.records.get', { typeId: TICKET, id: target.ticket }],
    ['portal.records.get', { typeId: NOTE, id: target.note }],
    ['portal.records.list', { typeId: TICKET, filter: isId(target.ticket) }],
    [
      'portal.records.list',
      {
        typeId: NOTE,
        filter: {
          v: 1,
          root: { op: 'eq', left: { field: ABOUT }, right: { value: target.ticket } },
        },
      },
    ],
    [
      'portal.records.totals',
      {
        typeId: TICKET,
        filter: isId(target.ticket),
        groupBy: { field: TITLE },
        measures: [{ fn: 'count' }],
      },
    ],
    ['portal.records.labels', { typeId: TICKET, ids: [target.ticket] }],
    ['portal.records.computed', { typeId: TICKET, ids: [target.ticket] }],
  ];
  const listed = async (who: Person, more: Partial<CallOptions> = {}, input: Body = {}) => {
    const res = await as(who, 'portal.records.list', { typeId: TICKET, ...input }, more);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return (res.data as { rows: { id: string }[] }).rows.map((row) => row.id);
  };

  beforeAll(async () => {
    const designer = entry(DESIGNER, 'role', 'x_designer', {
      name: en('Designer'),
      grants: { 'config.edit.pages': true, 'config.publish': true },
      rules: {},
    });
    const other = field(OTHER, NOTE, 'x_other', {
      type: 'reference',
      targetTypeId: TICKET,
      order: 3,
    });
    const objects = [...base, other, designer];
    t = await dataTenant(objects, ['writer', 'designer'], ['builder', 'views.core']);
    host = portalHostFor(t.host.split('.')[0] as string);
    customer = await publishPortalRole(t, 'x_customer', linkedRules);
    await setUserRoles(t.db, seedActor, t.members.writer?.userId as string, [WRITER]);
    await setUserRoles(t.db, seedActor, t.members.designer?.userId as string, [DESIGNER]);
    const person = async (who: string): Promise<Person> => {
      const title = `Ticket of ${who}`;
      const create = (typeId: string, values: Body) =>
        byMember<{ id: string }>('writer', 'records.create', { typeId, values });
      const { id } = await create(TICKET, { [TITLE]: title });
      const made = await create(NOTE, { [SUBJECT]: `Note of ${who}`, [ABOUT]: id });
      const email = `${unique(who)}@example.test`;
      await seedPortalUser({
        tenantId: t.tenantId,
        email,
        record: { typeId: TICKET, id },
        roleIds: [customer],
      });
      const { cookie } = await portalSignIn(email, host);
      return { cookie, ticket: id, note: made.id, title };
    };
    ann = await person('ann');
    ben = await person('ben');
  }, 60_000);

  it("T20B attack: records of another linked record: each read answers as for a record that never was, and B's own user gets it", async () => {
    const nobody: Person = { cookie: '', ticket: newId(), note: newId(), title: '' };
    const unknown = readsOf(nobody);
    for (const [i, [procedure, input]] of readsOf(ben).entries()) {
      const res = await as(ann, procedure, input);
      const text = JSON.stringify(res);
      expect(res.status, text).toBe(200);
      for (const theirs of [ben.ticket, ben.note, ben.title]) expect(text).not.toContain(theirs);
      expect(res, procedure).toEqual(await as(ann, procedure, unknown[i]?.[1]));
      // The control: the same call by the user who stands for that record finds it.
      const found = JSON.stringify(await read(ben, procedure, input));
      expect(
        [ben.ticket, ben.note, ben.title].some((x) => found.includes(x)),
        procedure,
      ).toBe(true);
    }
    // Without a filter too, and in the order of any field.
    expect(await listed(ann)).toEqual([ann.ticket]);
    expect(await listed(ann, {}, { sort: [{ field: TITLE, dir: 'desc' }] })).toEqual([ann.ticket]);
    expect(await listed(ben)).toEqual([ben.ticket]);
  });

  it("T20B attack: records of another linked record: not by B's cursor", async () => {
    const more = async (who: Person) => {
      const values = { [SUBJECT]: 'One more', [ABOUT]: who.ticket };
      await byMember('writer', 'records.create', { typeId: NOTE, values });
      return (await notesOf(who, {})).rows.map((row) => row.id);
    };
    interface Page {
      rows: { id: string }[];
      nextCursor: string | null;
    }
    const notesOf = async (who: Person, input: Body) =>
      (await read(who, 'portal.records.list', { typeId: NOTE, ...input })) as Page;
    // The notes of both in turn, so that a cursor of one stands between records of the other.
    await more(ann);
    await more(ben);
    const [mine, theirs] = [await more(ann), await more(ben)];
    expect([mine.length, theirs.length]).toEqual([3, 3]);
    // Without a sort the records come in the order of their ids, which is that of their making.
    const { rows, nextCursor } = await notesOf(ben, { limit: 1 });
    expect(rows.map((row) => row.id)).toEqual(theirs.slice(0, 1));
    const taken = await notesOf(ann, { cursor: nextCursor });
    expect(taken.rows.map((row) => row.id)).toEqual(mine.slice(1));
    expect(taken.nextCursor).toBeNull();
    // The control: to its own user the cursor gives the rest.
    const rest = await notesOf(ben, { cursor: nextCursor });
    expect(rest.rows.map((row) => row.id)).toEqual(theirs.slice(1));
  });

  it('T20B attack: records of another linked record: not by a reference one of their own names', async () => {
    const values = { [SUBJECT]: 'Of ann, naming ben', [ABOUT]: ann.ticket, [OTHER]: ben.ticket };
    const { id } = await byMember<{ id: string }>('writer', 'records.create', {
      typeId: NOTE,
      values,
    });
    // Theirs to read, with the id the office wrote into it. No answer goes further than that id.
    const own = (await read(ann, 'portal.records.get', { typeId: NOTE, id })) as { values: Body };
    expect(own.values[OTHER]).toBe(ben.ticket);
    const target = { typeId: TICKET, id: ben.ticket };
    const never = { typeId: TICKET, id: newId() };
    expect(await as(ann, 'portal.records.get', target)).toEqual(
      await as(ann, 'portal.records.get', never),
    );
    const ids = [ben.ticket];
    expect(await read(ann, 'portal.records.labels', { typeId: TICKET, ids })).toEqual({});
    expect(await read(ann, 'portal.records.computed', { typeId: TICKET, ids })).toEqual({});
    const byOther = {
      v: 1,
      root: { op: 'eq', left: { field: OTHER }, right: { value: ben.ticket } },
    };
    const list = await read(ann, 'portal.records.list', { typeId: NOTE, filter: byOther });
    const totals = await read(ann, 'portal.records.totals', {
      typeId: NOTE,
      groupBy: { field: OTHER },
      measures: [{ fn: 'count' }],
    });
    for (const answer of [own, list, totals]) {
      for (const theirs of [ben.title, ben.note]) {
        expect(JSON.stringify(answer)).not.toContain(theirs);
      }
    }
    expect((list as { rows: { id: string }[] }).rows.map((row) => row.id)).toEqual([id]);
    // Naming their ticket opens no way back: the note is none of Ben's, whose rule follows `ABOUT`.
    expect(await as(ben, 'portal.records.get', { typeId: NOTE, id })).toEqual(
      await as(ben, 'portal.records.get', { typeId: NOTE, id: newId() }),
    );
    // The control: Ben follows the same id to the record and its label.
    expect(await read(ben, 'portal.records.get', target)).toMatchObject({ id: ben.ticket });
    expect(await read(ben, 'portal.records.labels', { typeId: TICKET, ids })).toEqual({
      [ben.ticket]: ben.title,
    });
  });

  it('T20B attack: user.portalRecord cannot be set by a header or a query string', async () => {
    const names = ['user.portalRecord', 'portalRecord', 'recordId', 'record_id'];
    const tries: Partial<CallOptions>[] = [
      { headers: { 'x-portal-record': ben.ticket, 'x-erp-portal-record': ben.ticket } },
      { headers: { 'x-user-portal-record': ben.ticket, 'x-erp-roles': WRITER } },
      { query: names.map((name) => `${name}=${ben.ticket}`).join('&') },
    ];
    for (const more of tries) {
      expect(await listed(ann, more), JSON.stringify(more)).toEqual([ann.ticket]);
      const me = await as(ann, 'portal.me', undefined, more);
      expect(me.data).toMatchObject({ record: { id: ann.ticket, label: ann.title } });
    }
    // The control: the user whose row names that record reads it.
    expect(await listed(ben)).toEqual([ben.ticket]);
  });

  it('T20B attack: user.portalRecord cannot be set in the body, by a variable or by a page value', async () => {
    const named = { 'user.portalRecord': ben.ticket, portalRecord: ben.ticket };
    const user = { id: ben.ticket, portalRecord: ben.ticket };
    const bodies: Body[] = [
      { ...named, user, recordId: ben.ticket, roleIds: [WRITER] },
      { scope: { vars: named, page: named } },
      { scope: { user, portalRecord: ben.ticket } },
    ];
    for (const body of bodies) {
      expect(await listed(ann, {}, body), JSON.stringify(body)).toEqual([ann.ticket]);
    }
    const byVariable = (name: string) => ({
      filter: { v: 1, root: { op: 'eq', left: { field: 'id' }, right: { var: name } } },
      scope: { vars: named, page: named },
    });
    for (const name of ['vars.portalRecord', 'page.portalRecord', 'vars.user.portalRecord']) {
      const res = await as(ann, 'portal.records.list', { typeId: TICKET, ...byVariable(name) });
      expect(JSON.stringify(res.data), name).not.toContain(ben.ticket);
    }
    // No query may name the role variable itself.
    const own = { typeId: TICKET, ...byVariable('user.portalRecord') };
    expect((await as(ann, 'portal.records.list', own)).status).toBe(400);
    // The control: the same variable finds the record for the user who stands for it.
    expect(await listed(ben, {}, byVariable('vars.portalRecord'))).toEqual([ben.ticket]);
  });

  it('T20B attack: preview headers show a portal user no draft, no other role and no record', async () => {
    const draft = await getDraft(t.db);
    await applyDraftOps(t.db, seedActor, {
      expectedRev: draft?.rev ?? 0,
      ops: [
        {
          op: 'add',
          object: {
            id: DRAFT_PAGE,
            kind: 'page',
            key: 'x_draft_page',
            body: {
              title: en('Only in the draft'),
              params: [],
              vars: [],
              root: { id: newId(), type: 'text', v: 1, settings: { text: en('Draft') } },
              roles: [customer, DESIGNER],
            },
          },
        },
      ] as unknown as DraftOp[],
    });
    const plain = await read(ann, 'portal.config');
    const me = await read(ann, 'portal.me');
    for (const headers of [
      { 'x-config-preview': '1' },
      { 'x-config-preview': 'live' },
      { 'x-config-preview': '1', 'x-config-preview-roles': `${WRITER},${customer}` },
      { 'x-config-preview': 'live', 'x-config-preview-roles': TWIN },
    ]) {
      const what = JSON.stringify(headers);
      expect((await as(ann, 'portal.config', undefined, { headers })).data, what).toEqual(plain);
      expect((await as(ann, 'portal.me', undefined, { headers })).data, what).toEqual(me);
      expect(await listed(ann, { headers }), what).toEqual([ann.ticket]);
    }
    expect(JSON.stringify(plain)).not.toContain(DRAFT_PAGE);
    // The control: the header does draw the draft for a member who may preview it.
    const preview = { 'x-config-preview': '1' };
    const drawn = await byMember('designer', 'config.resolved', undefined, preview);
    expect(JSON.stringify(drawn)).toContain(DRAFT_PAGE);
  });

  it('T20B attack: labels name no record of another, no type the role lacks and no hidden label', async () => {
    const ids = [ann.ticket, ben.ticket, newId()];
    const labels = (who: Person, typeId: string, of: string[]) =>
      read(who, 'portal.records.labels', { typeId, ids: of });
    expect(await labels(ann, TICKET, ids)).toEqual({ [ann.ticket]: ann.title });
    // The label field of a note is hidden: the note they may read has an empty one.
    expect(await labels(ann, NOTE, [ann.note, ben.note])).toEqual({ [ann.note]: '' });
    // A ticket asked for as a note is no note.
    expect(await labels(ann, NOTE, ids)).toEqual({});
    // Through `portal.me`: a user who stands for a ticket and holds no role gets no label.
    const email = `${unique('bare')}@example.test`;
    const record = { typeId: TICKET, id: ben.ticket };
    await seedPortalUser({ tenantId: t.tenantId, email, record });
    const bare: Person = { ...ben, cookie: (await portalSignIn(email, host)).cookie };
    expect(await read(bare, 'portal.me')).toMatchObject({ record: { ...record, label: null } });
    const none = { typeId: TICKET, ids };
    expect((await as(bare, 'portal.records.labels', none)).status).toBe(404);
    // The control: who stands for the ticket and may read it gets its label.
    expect(await labels(ben, TICKET, ids)).toEqual({ [ben.ticket]: ben.title });
    expect(await read(ben, 'portal.me')).toMatchObject({ record: { ...record, label: ben.title } });
  });
});

describe('what a portal user must not take or write', () => {
  const [PAPERS, SECRET, GRANTED, TWIN_GRANTED] = [newId(), newId(), newId(), newId()];
  const linked = {
    v: 1,
    root: { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } },
  };
  /** Every grant there is: no portal role may hold one, and publishing refuses it. */
  const grants = Object.fromEntries(GRANT_KEYS.map((key) => [key, true]));
  const CUSTOMER = newId();
  const attachment = (id: string, key: string) => field(id, TICKET, key, { type: 'attachment' });
  interface Person {
    cookie: string;
    ticket: string;
    paper: string;
    secret: string;
  }
  let t: DataTenant;
  let host: string;
  let ann: Person;
  let ben: Person;
  /** Stands for a ticket of their own, with the stored role that has every grant. */
  let eve: Person;
  /** A file the writer uploaded that no record holds. */
  let loose: string;
  const portal = portalApp();
  const as = (who: Person, procedure: string, input?: unknown) =>
    callAs(portal, { host, cookie: who.cookie }, procedure, input);
  const asWriter = async <T>(procedure: string, input?: unknown, where = t): Promise<T> => {
    const cookie = where.members.writer?.cookie ?? null;
    const res = await callAs(app, { host: where.host, cookie }, procedure, input);
    expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
    return res.data as T;
  };
  const inTenant = <T extends Body>(sql: string, more: unknown[], where = t): Promise<T[]> =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [where.tenantId]);
      const rows = await c.query<T>(sql, [where.tenantId, ...more]);
      await c.query('commit');
      return rows;
    });
  /** A clean file the writer uploaded. */
  const fileOf = async (name: string, where = t): Promise<string> => {
    const id = newId();
    await inTenant(
      `insert into tenant.file_objects
         (tenant_id, id, kind, name, content_type, size, status, uploaded_by)
       values ($1::uuid, $2::uuid, 'attachment', $3, 'text/plain', 12, 'clean', $4::uuid)`,
      [id, name, where.members.writer?.userId],
      where,
    );
    return id;
  };

  beforeAll(async () => {
    const reads = { read: { allow: true, when: linked } };
    t = await dataTenant(
      [
        ...base,
        attachment(PAPERS, 'x_papers'),
        attachment(SECRET, 'x_secret'),
        entry(CUSTOMER, 'role', 'x_customer', {
          name: en('Customer'),
          audience: 'portal',
          grants: {},
          rules: {
            [TICKET]: {
              ...reads,
              update: { allow: true, when: linked },
              fields: { [SECRET]: 'hidden' },
            },
          },
        }),
        entry(GRANTED, 'role', 'x_granted', {
          name: en('Granted'),
          audience: 'portal',
          grants: {},
          rules: { [TICKET]: reads },
        }),
        entry(TWIN_GRANTED, 'role', 'x_twin_granted', {
          name: en('Granted member'),
          grants,
          rules: { [TICKET]: reads },
        }),
      ],
      ['writer', 'granted'],
      ['files.attachments', 'builder'],
    );
    // No check lets a portal role with a grant through: the stored document is changed as the migrator.
    const changed = await inTenant(
      `update tenant.config_versions set doc = jsonb_set(doc, '{objects}', (
         select jsonb_agg(case when o->>'id' = $2
                               then jsonb_set(o, '{body,grants}', $3::jsonb) else o end)
           from jsonb_array_elements(doc->'objects') o))
        where tenant_id = $1::uuid
        returning jsonb_path_query_array(doc, '$.objects[*] ? (@.id == $id).body.grants',
                                         jsonb_build_object('id', $2::text)) as stored`,
      [GRANTED, JSON.stringify(grants)],
    );
    expect(changed).toEqual([{ stored: [grants] }]);
    resetLoaderCaches();
    host = portalHostFor(t.host.split('.')[0] as string);
    await setUserRoles(t.db, seedActor, t.members.writer?.userId as string, [WRITER]);
    await setUserRoles(t.db, seedActor, t.members.granted?.userId as string, [TWIN_GRANTED]);
    const person = async (who: string, roleId: string): Promise<Person> => {
      const [paper, secret] = [await fileOf(`${who}-paper.txt`), await fileOf(`${who}-secret.txt`)];
      const { id } = await asWriter<{ id: string }>('records.create', {
        typeId: TICKET,
        values: { [TITLE]: `Ticket of ${who}`, [PAPERS]: [paper], [SECRET]: [secret] },
      });
      const email = `${unique(who)}@example.test`;
      const record = { typeId: TICKET, id };
      await seedPortalUser({ tenantId: t.tenantId, email, record, roleIds: [roleId] });
      return { cookie: (await portalSignIn(email, host)).cookie, ticket: id, paper, secret };
    };
    ann = await person('ann', CUSTOMER);
    ben = await person('ben', CUSTOMER);
    eve = await person('eve', GRANTED);
    loose = await fileOf('loose.txt');
  }, 60_000);

  it('T20B attack: files of another company and of a hidden field are no files', async () => {
    const ask = (who: Person, recordId: string, fieldId: string, fileId?: string) =>
      as(who, fileId ? 'portal.files.download' : 'portal.files.info', {
        typeId: TICKET,
        recordId,
        fieldId,
        ...(fileId ? { fileId } : {}),
      });
    const tries: [string, string, string, string?][] = [
      ["B's record", ben.ticket, PAPERS],
      ["B's record and file", ben.ticket, PAPERS, ben.paper],
      ["B's file through A's record", ann.ticket, PAPERS, ben.paper],
      ["B's hidden file", ben.ticket, SECRET, ben.secret],
      ["A's hidden field", ann.ticket, SECRET],
      ["A's hidden field and file", ann.ticket, SECRET, ann.secret],
      ["A's hidden file through a field they see", ann.ticket, PAPERS, ann.secret],
      ['a file no record holds', ann.ticket, PAPERS, loose],
    ];
    const never = await ask(ann, newId(), PAPERS, newId());
    expect(never.status).toBe(404);
    for (const [what, recordId, fieldId, fileId] of tries) {
      expect(await ask(ann, recordId, fieldId, fileId), what).toEqual(never);
    }
    // The controls: B's own user, and the member who sees the hidden field, get them.
    expect((await ask(ben, ben.ticket, PAPERS, ben.paper)).status).toBe(200);
    expect((await ask(ann, ann.ticket, PAPERS, ann.paper)).status).toBe(200);
    const hidden = { typeId: TICKET, recordId: ann.ticket, fieldId: SECRET, fileId: ann.secret };
    await asWriter('files.download', hidden);
  });

  it('T20B attack: files of another tenant are no files, read or written into a record', async () => {
    // Tenant B has the same types and fields, by the same ids.
    const b = await dataTenant(
      [...base, attachment(PAPERS, 'x_papers')],
      ['writer'],
      ['files.attachments'],
    );
    await setUserRoles(b.db, seedActor, b.members.writer?.userId as string, [WRITER]);
    const fileId = await fileOf('of-b.txt', b);
    const values = { [TITLE]: 'Ticket of B', [PAPERS]: [fileId] };
    const input = { typeId: TICKET, values };
    const { id } = await asWriter<{ id: string }>('records.create', input, b);
    const never = await as(ann, 'portal.files.download', {
      typeId: TICKET,
      recordId: newId(),
      fieldId: PAPERS,
      fileId: newId(),
    });
    expect(never.status).toBe(404);
    for (const recordId of [id, ann.ticket]) {
      const ask = { typeId: TICKET, recordId, fieldId: PAPERS, fileId };
      expect(await as(ann, 'portal.files.download', ask), recordId).toEqual(never);
    }
    const target = { typeId: TICKET, id: ann.ticket };
    const { version } = (await as(ann, 'portal.records.get', target)).data as { version: number };
    const write = (file: string) =>
      as(ann, 'portal.records.update', {
        ...target,
        expectedVersion: version,
        values: { [PAPERS]: [ann.paper, file] },
      });
    const refused = await write(fileId);
    expect(refused.status).toBe(422);
    expect(refused).toEqual(await write(newId()));
    // The control: B's own member downloads it through B's record.
    const own = { typeId: TICKET, recordId: id, fieldId: PAPERS, fileId };
    await asWriter('files.download', own, b);
  });

  it("T20B attack: files are not taken by writing their ids into one's own record", async () => {
    const { version } = (await as(ann, 'portal.records.get', { typeId: TICKET, id: ann.ticket }))
      .data as { version: number };
    const write = (values: Body) =>
      as(ann, 'portal.records.update', {
        typeId: TICKET,
        id: ann.ticket,
        expectedVersion: version,
        values,
      });
    const held = () =>
      inTenant<{ id: string; record_id: string | null }>(
        `select id::text as id, record_id::text as record_id from tenant.file_objects
          where tenant_id = $1::uuid order by id`,
        [],
      );
    const before = await held();
    const refusals: unknown[] = [];
    for (const id of [ben.paper, ben.secret, ann.secret, loose, newId()]) {
      const res = await write({ [PAPERS]: [ann.paper, id] });
      expect(res.status, JSON.stringify(res.data)).toBe(422);
      refusals.push(res);
    }
    // One answer for all of them, so it tells nothing of the file.
    for (const res of refusals) expect(res).toEqual(refusals.at(-1));
    expect(await held()).toEqual(before);
    // The control: the same write without a foreign id is theirs to make.
    expect((await write({ [PAPERS]: [ann.paper] })).status).toBe(200);
  });

  it('T20B attack: a stored portal role with a grant opens no member procedure', async () => {
    const config = (await as(eve, 'portal.config')).data as { grants: Record<string, boolean> };
    expect(Object.values(config.grants)).not.toContain(true);
    const member: [string, unknown][] = [
      ['me.get', undefined],
      ['config.resolved', undefined],
      ['records.list', { typeId: TICKET }],
      ['records.create', { typeId: TICKET, values: { [TITLE]: 'By eve' } }],
      ['members.list', undefined],
      ['builder.draftGet', undefined],
      ['portalUsers.list', { limit: 10 }],
    ];
    for (const [procedure, input] of member) {
      expect((await as(eve, procedure, input)).status, `${procedure}, portal`).toBe(404);
      const onWorkspace = { host: t.host, cookie: eve.cookie };
      const res = await callAs(app, onWorkspace, procedure, input);
      expect(res.status, `${procedure}, workspace`).toBe(401);
    }
    // The control: the same grants in a member role open the builder to a member.
    const granted = { host: t.host, cookie: t.members.granted?.cookie ?? null };
    expect((await callAs(app, granted, 'builder.draftGet')).status).toBe(200);
  });

  it('T20B attack: a stored portal role with a grant writes nothing its rules do not', async () => {
    const target = { typeId: TICKET, id: eve.ticket, expectedVersion: 1 };
    const values = { [TITLE]: 'By eve' };
    const { rows: before } = await asWriter<{ rows: unknown[] }>('records.list', {
      typeId: TICKET,
    });
    const forbidden = [403, 'FORBIDDEN'];
    for (const [procedure, input, refused] of [
      ['portal.records.create', { typeId: TICKET, values }, forbidden],
      // A type the role allows nothing on is no type (T20BS09b, MUST-3).
      [
        'portal.records.create',
        { typeId: NOTE, values: { [SUBJECT]: 'By eve' } },
        [404, 'NOT_FOUND'],
      ],
      ['portal.records.update', { ...target, values }, forbidden],
      ['portal.records.remove', target, forbidden],
    ] as const) {
      const res = await as(eve, procedure, input);
      const { code } = res.data as { code?: string };
      expect([res.status, code], procedure).toEqual(refused);
    }
    const { rows } = await asWriter<{ rows: unknown[] }>('records.list', { typeId: TICKET });
    expect(rows).toEqual(before);
    // The control: the role's one rule does read the ticket they stand for, and no other.
    const read = await as(eve, 'portal.records.list', { typeId: TICKET });
    expect((read.data as { rows: { id: string }[] }).rows.map((r) => r.id)).toEqual([eve.ticket]);
  });
});

describe('who gives a portal role', () => {
  const [UNIT, NULL_RULE, LINK_RULE, UNIT_RULE, BOSS] = [
    newId(),
    newId(),
    newId(),
    newId(),
    newId(),
  ];
  const all = { read: { allow: true } };
  const linked = {
    read: {
      allow: true,
      when: {
        v: 1,
        root: { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } },
      },
    },
  };
  const through = { read: { allow: true, via: [{ field: ABOUT }] } };
  const notMyUnit = {
    read: {
      allow: true,
      when: {
        v: 1,
        root: {
          op: 'not',
          arg: { op: 'eq', left: { field: UNIT }, right: { var: 'user.primaryOrgUnit' } },
        },
      },
    },
  };
  const manager = (id: string, key: string, ownRules: Body) =>
    entry(id, 'role', key, { name: en(key), grants: { manageMembers: true }, rules: ownRules });
  const objects = [
    ...base,
    field(UNIT, TICKET, 'x_unit', { type: 'orgUnit', order: 3 }),
    manager(NULL_RULE, 'x_null_rule', { [TICKET]: linked }),
    manager(LINK_RULE, 'x_link_rule', { [TICKET]: linked, [NOTE]: through }),
    manager(UNIT_RULE, 'x_unit_rule', { [TICKET]: notMyUnit }),
    manager(BOSS, 'x_boss', { [TICKET]: everything, [NOTE]: everything }),
  ];
  type Manager = 'boss' | 'nullRule' | 'linkRule' | 'unitRule';
  interface Listed {
    rows: { id: string }[];
  }
  let t: DataTenant;
  let b: DataTenant;
  /** Portal roles of A: the record itself, what links to it, not the own unit. */
  let own: string;
  let linkedNotes: string;
  let otherUnits: string;
  /** A portal role of B, wide open on the type both tenants have. */
  let ofB: string;
  let account: string;
  let accountNote: string;
  /** Of the unit of the manager who has the rule on units. */
  let theirUnits: string;
  const portal = portalApp();
  const as = (who: Manager, procedure: string, input?: unknown) =>
    callAs(app, { host: t.host, cookie: t.members[who]?.cookie ?? null }, procedure, input);
  const done = async <T>(who: Manager, procedure: string, input?: unknown): Promise<T> => {
    const res = await as(who, procedure, input);
    expect(res.status, `${procedure} as ${who}: ${JSON.stringify(res.data)}`).toBe(200);
    return res.data as T;
  };
  const outcome = (res: { status: number; data: unknown }) => [
    res.status,
    (res.data as { data?: { issues?: unknown } }).data?.issues,
  ];
  const exceeds = (...ids: string[]) => [
    422,
    [...ids].sort().map((id) => ({ path: `roleIds.${id}`, code: 'exceeds_own_rights' })),
  ];
  const invite = (who: Manager, roleIds: string[]) =>
    as(who, 'portalUsers.invite', { email: `${unique('given')}@example.test`, name: 'P', roleIds });
  /** A portal user of `where` with these ids in the row, written as the migrator, signed in. */
  const person = async (roleIds: string[], where = t, recordId = account) => {
    const email = `${unique('person')}@example.test`;
    const record = { typeId: TICKET, id: recordId };
    const { portalUserId } = await seedPortalUser({
      tenantId: where.tenantId,
      email,
      record,
      roleIds,
    });
    const host = portalHostFor(where.host.split('.')[0] as string);
    const { cookie } = await portalSignIn(email, host);
    // Signing in may have moved the version.
    const [row] = await where.db.read((tx) =>
      tx.query<{ version: number }>(
        'select version from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid',
        [tx.tenantId, portalUserId],
      ),
    );
    const ask = (procedure: string, input?: unknown) =>
      callAs(portal, { host, cookie }, procedure, input);
    return { id: portalUserId, version: Number(row?.version), ask };
  };
  type Person = Awaited<ReturnType<typeof person>>;
  const idsRead = async (who: Person, typeId: string) => {
    const res = await who.ask('portal.records.list', { typeId });
    return res.status === 200 ? (res.data as Listed).rows.map((row) => row.id).sort() : res.status;
  };

  beforeAll(async () => {
    const names = ['boss', 'nullRule', 'linkRule', 'unitRule'];
    t = await dataTenant(objects, names, ['portal', 'org.units']);
    b = await dataTenant(objects, ['boss'], ['portal']);
    own = await publishPortalRole(t, 'x_own', { [TICKET]: linked });
    linkedNotes = await publishPortalRole(t, 'x_linked_notes', { [NOTE]: through });
    otherUnits = await publishPortalRole(t, 'x_other_units', { [TICKET]: notMyUnit });
    ofB = await publishPortalRole(b, 'x_of_b', { [TICKET]: all });
    const hold = (where: DataTenant, who: Manager, roleId: string) =>
      setUserRoles(where.db, seedActor, where.members[who]?.userId as string, [roleId]);
    await hold(t, 'boss', BOSS);
    await hold(t, 'nullRule', NULL_RULE);
    await hold(t, 'linkRule', LINK_RULE);
    await hold(t, 'unitRule', UNIT_RULE);
    await hold(b, 'boss', BOSS);
    const unit = await saveOrgUnit(t.db, seedActor, {
      parentId: null,
      kind: 'team',
      code: 'north',
      name: en('North'),
    });
    await setMembership(
      t.db,
      seedActor,
      t.members.unitRule?.userId as string,
      [{ orgUnitId: unit.id, isPrimary: true }],
      { groupIds: [] },
    );
    const create = async (typeId: string, values: Body) =>
      (await done<{ id: string }>('boss', 'records.create', { typeId, values })).id;
    account = await create(TICKET, { [TITLE]: 'The account' });
    accountNote = await create(NOTE, { [SUBJECT]: 'Of the account', [ABOUT]: account });
    theirUnits = await create(TICKET, { [TITLE]: 'Of the north', [UNIT]: unit.id });
  }, 60_000);

  it("T20B attack: a member's own null rule: it reads them nothing and gives no portal role that has it", async () => {
    for (const who of ['nullRule', 'linkRule'] as const) {
      expect((await done<Listed>(who, 'records.list', { typeId: TICKET })).rows, who).toEqual([]);
    }
    expect((await done<Listed>('linkRule', 'records.list', { typeId: NOTE })).rows).toEqual([]);

    // Alone, and with the link rule in a second portal role, both of which the manager has as text.
    expect(outcome(await invite('nullRule', [own]))).toEqual(exceeds(own));
    expect(outcome(await invite('linkRule', [own]))).toEqual(exceeds(own));
    expect(outcome(await invite('linkRule', [linkedNotes]))).toEqual(exceeds(linkedNotes));
    expect(outcome(await invite('linkRule', [own, linkedNotes]))).toEqual(
      exceeds(own, linkedNotes),
    );
    const customer = await person([own]);
    const update = (who: Manager, input: Body) =>
      as(who, 'portalUsers.update', { id: customer.id, version: customer.version, ...input });
    expect(outcome(await update('linkRule', { roleIds: [own, linkedNotes] }))).toEqual(
      exceeds(linkedNotes),
    );
    // Nor take the customer's place, with an address of their own.
    const mine = { email: `${unique('mine')}@example.test` };
    expect(outcome(await update('linkRule', mine))).toEqual(exceeds(own));

    // A portal role anybody may give is published with the rule by somebody else.
    const later = await publishPortalRole(t, 'x_later', {});
    expect((await invite('nullRule', [later])).status).toBe(200);
    const holder = await person([later]);
    const body = {
      name: en('x_later'),
      audience: 'portal',
      grants: {},
      rules: { [TICKET]: linked },
    };
    const draft = await getDraft(t.db);
    const view = await applyDraftOps(t.db, seedActor, {
      expectedRev: draft?.rev ?? 0,
      ops: [{ op: 'update', id: later, body }] as unknown as DraftOp[],
    });
    await publish(t.db, seedActor, { baseVersion: view.baseVersion, expectedRev: view.rev });
    expect(outcome(await invite('nullRule', [later]))).toEqual(exceeds(later));
    const takeOver = { id: holder.id, version: holder.version, ...mine };
    expect(outcome(await as('nullRule', 'portalUsers.update', takeOver))).toEqual(exceeds(later));

    // The control: who reads both types gives both roles, and they open the account to its user.
    expect(await idsRead(customer, NOTE)).toBe(404);
    expect((await update('boss', { roleIds: [own, linkedNotes] })).status).toBe(200);
    expect(await idsRead(customer, TICKET)).toEqual([account]);
    expect(await idsRead(customer, NOTE)).toEqual([accountNote]);
  });

  it("T20B attack: a member's own unit rule: some records to them, every record to a portal user", async () => {
    const { rows } = await done<Listed>('unitRule', 'records.list', { typeId: TICKET });
    expect(rows.map((row) => row.id)).toEqual([account]);
    expect(outcome(await invite('unitRule', [otherUnits]))).toEqual(exceeds(otherUnits));
    const customer = await person([]);
    const give = (who: Manager) =>
      as(who, 'portalUsers.update', {
        id: customer.id,
        version: customer.version,
        roleIds: [otherUnits],
      });
    expect(outcome(await give('unitRule'))).toEqual(exceeds(otherUnits));
    expect(await idsRead(customer, TICKET)).toBe(404);
    // The control: who reads every ticket gives it, and the user reads what `unitRule` does not.
    expect((await give('boss')).status).toBe(200);
    expect(await idsRead(customer, TICKET)).toEqual([account, theirUnits].sort());
  });

  /** An id that is no portal role of A: nothing in the row, one refusal through the procedures. */
  const givesNothing = async (roleId: string) => {
    const holder = await person([roleId]);
    expect(await idsRead(holder, TICKET)).toBe(404);
    expect((await holder.ask('portal.records.get', { typeId: TICKET, id: account })).status).toBe(
      404,
    );
    const config = (await holder.ask('portal.config')).data as { recordTypes: unknown[] };
    expect(config.recordTypes).toEqual([]);
    const clean = await person([]);
    const update = (who: Person, id: string) =>
      as('boss', 'portalUsers.update', { id: who.id, version: who.version, roleIds: [id] });
    for (const run of [
      (id: string) => invite('boss', [id]),
      (id: string) => update(clean, id),
      // Held already, by the row: named again it is refused all the same.
      (id: string) => update(holder, id),
    ]) {
      const res = await run(roleId);
      expect(outcome(res)).toEqual([422, [{ path: 'roleIds', code: 'not_portal_role' }]]);
      expect(res).toEqual(await run(newId()));
    }
    // The control: A's own portal role is given and opens the account.
    expect((await update(clean, own)).status).toBe(200);
    expect(await idsRead(clean, TICKET)).toEqual([account]);
  };

  it("T20B attack: a role id of B in A's portal user gives nothing and is never given", async () => {
    await givesNothing(ofB);
    // The control: in B that role opens B's tickets to B's portal user.
    const created = await callAs(
      app,
      { host: b.host, cookie: b.members.boss?.cookie ?? null },
      'records.create',
      { typeId: TICKET, values: { [TITLE]: 'Of B' } },
    );
    const { id } = created.data as { id: string };
    expect(await idsRead(await person([ofB], b, id), TICKET)).toEqual([id]);
  });

  it('T20B attack: a member role id in a portal user gives nothing and is never given', async () => {
    // The role of the boss, who reads every ticket with it, and a plain one.
    const { rows } = await done<Listed>('boss', 'records.list', { typeId: TICKET });
    expect(rows).toHaveLength(2);
    await givesNothing(BOSS);
    await givesNothing(TWIN);
  });
});

describe('what a rule of a record type is judged on', () => {
  const [ACCOUNT, NAME, DEAL, NO, OF, PRICE, COST, RULE, OFFICE] = Array.from({ length: 9 }, () =>
    newId(),
  ) as [string, string, string, string, string, string, string, string, string];
  const mine = { allow: true, via: [{ field: OF }] };
  const isLinked = {
    v: 1,
    root: { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } },
  };
  const { id, kind, body } = type(DEAL, 'x_deal', NO);
  const check = 'ISBLANK(x_cost) OR x_price >= x_cost';
  const rule = { id: RULE, check, message: en('Too low'), fieldId: PRICE };
  const objects = [
    type(ACCOUNT, 'x_account', NAME),
    field(NAME, ACCOUNT, 'x_name', {}),
    entry(id, kind, 'x_deal', { ...(body as unknown as Body), rules: [rule] }),
    field(NO, DEAL, 'x_no', {}),
    field(OF, DEAL, 'x_of', { type: 'reference', targetTypeId: ACCOUNT, indexed: true }),
    field(PRICE, DEAL, 'x_price', { type: 'number' }),
    field(COST, DEAL, 'x_cost', { type: 'number' }),
    entry(OFFICE, 'role', 'x_office', {
      name: en('Office'),
      grants: {},
      rules: { [ACCOUNT]: everything, [DEAL]: everything },
    }),
  ];

  it('T20B attack: a hidden field behind a rule is not found by trying values', async () => {
    const t = await dataTenant(objects, ['office']);
    await setUserRoles(t.db, seedActor, t.members.office?.userId as string, [OFFICE]);
    const roleId = await publishPortalRole(t, 'x_customer', {
      [ACCOUNT]: { read: { allow: true, when: isLinked } },
      [DEAL]: { read: mine, create: mine, update: mine, fields: { [COST]: 'hidden' } },
    });
    const office = (procedure: string, input: Body) =>
      callAs(app, { host: t.host, cookie: t.members.office?.cookie ?? null }, procedure, input);
    const create = async (typeId: string, values: Body) => {
      const res = await office('records.create', { typeId, values });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return (res.data as { id: string }).id;
    };
    const account = await create(ACCOUNT, { [NAME]: 'Company one' });
    const deal = await create(DEAL, { [NO]: 'One', [OF]: account, [PRICE]: 40, [COST]: 37 });
    const host = portalHostFor(t.host.split('.')[0] as string);
    const email = `${unique('halver')}@example.test`;
    const record = { typeId: ACCOUNT, id: account };
    await seedPortalUser({ tenantId: t.tenantId, email, record, roleIds: [roleId] });
    const { cookie } = await portalSignIn(email, host);
    const portal = portalApp();
    const as = (procedure: string, input: Body) =>
      callAs(portal, { host, cookie }, `portal.records.${procedure}`, input);
    const to = (price: number, expectedVersion = 1) => ({
      typeId: DEAL,
      id: deal,
      expectedVersion,
      values: { [PRICE]: price },
    });

    // The five prices that gave the cost: one answer, at an update and at a create.
    const answers = new Set<string>();
    for (const price of [100, 10, 40, 36, 37]) {
      const res = await as('update', to(price));
      expect(res, String(price)).toMatchObject({
        status: 422,
        data: { data: { issues: [{ path: PRICE, code: 'rule_error', ruleId: RULE }] } },
      });
      answers.add(JSON.stringify(res));
      const values = { [NO]: 'Two', [OF]: account, [PRICE]: price };
      answers.add(JSON.stringify(await as('create', { typeId: DEAL, values })));
    }
    expect(answers.size).toBe(1);
    // What they do not compare they still write, and no answer holds the cost.
    const written = await as('update', { ...to(0), values: { [NO]: 'Renamed' } });
    expect(written).toMatchObject({ status: 200, data: { version: 2, values: { [PRICE]: 40 } } });
    expect(JSON.stringify(written.data)).not.toContain(COST);
    // The control: the rule itself decides for a member, who sees the cost.
    expect(await office('records.update', to(36, 2))).toMatchObject({
      status: 422,
      data: { data: { issues: [{ path: PRICE, code: 'rule_failed', ruleId: RULE }] } },
    });
    expect((await office('records.update', to(37, 2))).status).toBe(200);
  });
});

describe.each(['legacy', 'split'] as const)(
  'what is calculated as the system, %s layout',
  (layout) => {
    const [ACCOUNT, NAME, ORDER, NO, OF, SECOND] = Array.from({ length: 6 }, () => newId()) as [
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const [LINE, LINE_ORDER, LINE_ACCOUNT, AMOUNT] = [newId(), newId(), newId(), newId()];
    const [LINE_NO, CLAIM_NO] = [newId(), newId()];
    /** Stored: over the second account, over that field, a total over the lines, one over the claims. */
    const [TAKEN, TAKEN_AGAIN, TOTAL, CLAIMED] = [newId(), newId(), newId(), newId()];
    const [CLAIM, CLAIM_ORDER, CLAIM_ACCOUNT, CLAIM_AMOUNT] = [newId(), newId(), newId(), newId()];
    const HIDDEN = [TAKEN, TAKEN_AGAIN, CLAIMED];
    const reference = (targetTypeId: string) => ({
      type: 'reference',
      targetTypeId,
      indexed: true,
    });
    const stored = (formula: string, more: Body = {}) => ({
      computed: { formula, stored: true },
      ...more,
    });
    const number = { type: 'number' };
    const objects = [
      type(ACCOUNT, 'x_account', NAME),
      field(NAME, ACCOUNT, 'x_name', {}),
      type(ORDER, 'x_order', NO),
      field(NO, ORDER, 'x_no', {}),
      field(OF, ORDER, 'x_of', reference(ACCOUNT)),
      field(SECOND, ORDER, 'x_second', reference(ACCOUNT)),
      field(TAKEN, ORDER, 'x_taken', stored('x_second.x_name')),
      field(TAKEN_AGAIN, ORDER, 'x_taken_again', { computed: { formula: 'UPPER(x_taken)' } }),
      field(TOTAL, ORDER, 'x_total', stored('SUM(x_line.x_amount)', number)),
      field(CLAIMED, ORDER, 'x_claimed', stored('SUM(x_claim.x_claim_amount)', number)),
      type(LINE, 'x_line', LINE_NO),
      field(LINE_NO, LINE, 'x_line_no', {}),
      field(LINE_ORDER, LINE, 'x_line_order', reference(ORDER)),
      field(LINE_ACCOUNT, LINE, 'x_line_account', reference(ACCOUNT)),
      field(AMOUNT, LINE, 'x_amount', number),
      type(CLAIM, 'x_claim', CLAIM_NO),
      field(CLAIM_NO, CLAIM, 'x_claim_no', {}),
      field(CLAIM_ORDER, CLAIM, 'x_claim_order', reference(ORDER)),
      field(CLAIM_ACCOUNT, CLAIM, 'x_claim_account', reference(ACCOUNT)),
      field(CLAIM_AMOUNT, CLAIM, 'x_claim_amount', number),
      entry(WRITER, 'role', 'x_writer', {
        name: en('Writer'),
        grants: {},
        rules: { [ACCOUNT]: everything, [ORDER]: everything },
      }),
    ];
    const mine = (left: string) => ({
      allow: true,
      when: {
        v: 1,
        root: { op: 'eq', left: { field: left }, right: { var: 'user.portalRecord' } },
      },
    });
    /** Lines are read through their order; claims through the account each names, not the order. */
    const customerRules = {
      [ACCOUNT]: { read: mine('id') },
      [ORDER]: { read: mine(OF) },
      [LINE]: { read: { allow: true, via: [{ field: LINE_ORDER }] } },
      [CLAIM]: { read: { allow: true, via: [{ field: CLAIM_ACCOUNT }] } },
    };
    /** Reads every account and every claim. */
    const openRules = {
      ...customerRules,
      [ACCOUNT]: { read: { allow: true } },
      [CLAIM]: { read: { allow: true } },
    };
    let t: DataTenant;
    let host: string;
    let order: string;
    const cookies: Record<string, string> = {};
    const portal = portalApp();
    const as = (who: string, procedure: string, input?: unknown) =>
      callAs(portal, { host, cookie: cookies[who] ?? null }, `portal.${procedure}`, input);

    beforeAll(async () => {
      t = await dataTenant(objects, ['writer']);
      await setRecordStorage(t.tenantId, layout);
      host = portalHostFor(t.host.split('.')[0] as string);
      await setUserRoles(t.db, seedActor, t.members.writer?.userId as string, [WRITER]);
      const roles = {
        customer: await publishPortalRole(t, 'x_customer', customerRules),
        open: await publishPortalRole(t, 'x_open', openRules),
      };
      const schema = toSchemaView(effectiveConfig(await loadConfigInput(t.tenantId)));
      const system = createRecordStore({
        db: t.db,
        schema,
        policy: systemPolicy(),
        actor: seedActor,
      });
      const create = async (typeId: string, values: Body) =>
        (await system.create(typeId, { values: values as never })).id;
      const one = await create(ACCOUNT, { [NAME]: 'Company one' });
      const two = await create(ACCOUNT, { [NAME]: 'Company two' });
      order = await create(ORDER, { [NO]: 'One', [OF]: one, [SECOND]: two });
      for (const amount of [7, 8]) await create(LINE, { [LINE_ORDER]: order, [AMOUNT]: amount });
      const claim = { [CLAIM_ORDER]: order, [CLAIM_AMOUNT]: 90_017 };
      await create(CLAIM, { ...claim, [CLAIM_ACCOUNT]: two });
      // Every stored field gets its value and is ready, as the background job leaves it.
      await reconcileComputed({ db: t.db, schema });
      while ((await recalcComputed({ db: t.db, schema }, { typeId: ORDER, limit: 100 })).more);
      for (const [who, roleId] of Object.entries(roles)) {
        const email = `${unique(who)}@example.test`;
        const record = { typeId: ACCOUNT, id: one };
        await seedPortalUser({ tenantId: t.tenantId, email, record, roleIds: [roleId] });
        cookies[who] = (await portalSignIn(email, host)).cookie;
      }
    }, 60_000);

    /** The other company's name and the amount of its claim. */
    const THEIRS = /company two|90017/i;
    /**
     * An answer as text, its ids and times left out: their digits are chance, and a role id that
     * ended in `90017` was taken for the amount once. Only a whole UUID or a whole time goes, with
     * no letter or digit at either side, so an amount beside one, or in any other place, stays.
     */
    const withoutChance = (answer: unknown): string =>
      JSON.stringify(answer ?? null).replace(
        /(?<![0-9a-z])(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z)(?![0-9a-z])/gi,
        '-',
      );

    it('the search of the next case finds the amount wherever it stands, and no id or time', () => {
      const id = '01a2c1cf-b726-7736-aee0-814190017abc';
      const leaks: unknown[] = [
        90_017,
        '90017',
        [1, [90_017]],
        { values: { [AMOUNT]: 90_017 } },
        { 90017: null },
        { text: 'the claim is 90017.' },
        { minor: '9001700' },
        { cursor: `${id}:90017` },
        { cursor: `${id}|90017|${id}` },
        { key: `90017-${id}` },
        { glued: `${id}90017` },
        { short: 'aee0-814190017abc' },
        { at: `2026-12-29T16:13:09.000Z 90017` },
        { [id]: 'Company Two' },
      ];
      for (const leak of leaks) {
        expect(withoutChance(leak), JSON.stringify(leak)).toMatch(THEIRS);
        expect(withoutChance({ id, rows: [{ id, leak }] }), JSON.stringify(leak)).toMatch(THEIRS);
      }
      for (const chance of [id, id.toUpperCase(), '2026-12-29T16:13:09.900178Z', { [id]: [id] }]) {
        expect(JSON.stringify(chance)).toMatch(THEIRS);
        expect(withoutChance(chance)).not.toMatch(THEIRS);
      }
    });

    it('T20B attack: a stored computed field over a record of another company is in no answer', async () => {
      const calls: [string, unknown][] = [
        ['records.get', { typeId: ORDER, id: order }],
        ['records.list', { typeId: ORDER }],
        ['records.computed', { typeId: ORDER, ids: [order] }],
        ['config', undefined],
      ];
      for (const [procedure, input] of calls) {
        const { status, data } = await as('customer', procedure, input);
        expect(status, procedure).toBe(200);
        const text = JSON.stringify(data);
        for (const id of HIDDEN) expect(text, procedure).not.toContain(id);
        expect(withoutChance(data), procedure).not.toMatch(THEIRS);
        // The total over the order's own lines, each read through the order, is theirs to see.
        if (procedure !== 'records.computed') expect(text, procedure).toContain(TOTAL);
        // The control: a role that reads every account and claim is shown all of it.
        const open = JSON.stringify((await as('open', procedure, input)).data);
        if (procedure !== 'records.computed') {
          for (const id of [...HIDDEN, TOTAL]) expect(open, procedure).toContain(id);
          if (procedure !== 'config')
            expect(withoutChance(JSON.parse(open)), procedure).toMatch(THEIRS);
        }
      }
      const values = (await as('customer', 'records.get', { typeId: ORDER, id: order })).data;
      expect(values).toMatchObject({ values: { [TOTAL]: 15 } });
      const open = (await as('open', 'records.get', { typeId: ORDER, id: order })).data;
      expect(open).toMatchObject({ values: { [TAKEN]: 'Company two', [CLAIMED]: 90_017 } });
      // A member's own rules are what they were.
      const res = await callAs(
        app,
        { host: t.host, cookie: t.members.writer?.cookie ?? null },
        'records.list',
        { typeId: ORDER },
      );
      expect(JSON.stringify(res.data)).toContain('Company two');
    });

    it('T20B attack: a stored computed field is no field in a filter, a sort, a group or a measure', async () => {
      const count = [{ fn: 'count' }];
      const uses: [string, (fieldId: string) => Body][] = [
        [
          'list',
          (id) => ({
            filter: { v: 1, root: { op: 'not', arg: { op: 'empty', arg: { field: id } } } },
          }),
        ],
        ['list', (id) => ({ sort: [{ field: id, dir: 'asc' }] })],
        ['totals', (id) => ({ measures: count, groupBy: { field: id } })],
        ['totals', (id) => ({ measures: [{ fn: 'sum', field: id }] })],
      ];
      for (const [procedure, use] of uses) {
        const ask = async (fieldId: string) => {
          const answer = await as('customer', `records.${procedure}`, {
            typeId: ORDER,
            ...use(fieldId),
          });
          return {
            status: answer.status,
            text: JSON.stringify(answer.data).replaceAll(fieldId, ''),
          };
        };
        const never = await ask(newId());
        expect(never.text).toContain('unknown_field');
        for (const id of HIDDEN) expect(await ask(id), procedure).toEqual(never);
      }
      // The control: the total they see sorts.
      const sort = [{ field: TOTAL, dir: 'asc' }];
      expect(await as('customer', 'records.list', { typeId: ORDER, sort })).toMatchObject({
        status: 200,
      });
    });
  },
);
