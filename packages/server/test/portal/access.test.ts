// The access of a portal request (T20BS04a; docs/design/part-20.md 2.13, 2.14, 4.2): what a signed-in
// portal user's context carries comes from the row their session read in this request and from the
// tenant's published configuration, and from nothing the request says. The test router keeps the
// context of each call and answers as the real `portal.me`. The tenant database is wrapped with a
// counter, as in request-path/access-attributes.test.ts, so the statements of a request are seen.
// Tenants of this file only.
import { type ConfigObject, type DraftOp, effectiveConfig, toSchemaView } from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  discardDraft,
  getDraft,
  loadConfigInput,
  publish,
  resetLoaderCaches,
} from '@erp/config/server';
import { type Change, getTenantDb, type TenantDb, type TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { GRANT_KEYS } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import { createRecordStore } from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import { systemPolicy } from '@erp/records/system';
import { call, type Router } from '@orpc/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PortalContext } from '../../src/portal/context.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalPermissionsVersion, portalProcedures } from '../../src/portal/procedures.ts';
import { portalImpl } from '../../src/portal/rpc.ts';
import {
  portalApp,
  portalSignIn,
  type SeededTenant,
  seedPortalUser,
  seedTenant,
  signInAs,
  type TestSession,
  testApp,
} from '../../src/testing.ts';
import { callAs } from '../isolation/api.ts';
import { overrideFeatures } from '../permissions/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** What the tenant database was sent while `on`; `busyAt` refuses a statement with this text. */
const probe = vi.hoisted(() => ({ on: false, log: [] as string[], busyAt: null as string | null }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const realOf = new WeakMap<object, TenantDb>();
  const counting = <X extends TenantReadTx>(tx: X): X =>
    ({
      tenantId: tx.tenantId,
      storage: tx.storage,
      query: (text: string, params?: unknown[]) => {
        if (probe.on) probe.log.push(text);
        if (probe.busyAt !== null && text.includes(probe.busyAt)) throw new real.TenantBusyError(2);
        return tx.query(text, params as never);
      },
    }) as unknown as X;
  const countedWrite = <T>(change: Change<T>): Change<T> => ({
    ...change,
    authorize: (tx) => change.authorize(counting(tx)),
    validate: (tx) => change.validate(counting(tx)),
    apply: (tx) => change.apply(counting(tx)),
  });
  return {
    ...real,
    getTenantDb: (tenantId: string, role?: never) => {
      const db = real.getTenantDb(tenantId, role);
      const wrapped: TenantDb = {
        tenantId: db.tenantId,
        read: (fn) => db.read((tx) => fn(counting(tx))),
      };
      realOf.set(wrapped, db);
      return wrapped;
    },
    commitChange: <T>(db: TenantDb, change: Change<T>) =>
      real.commitChange(realOf.get(db) ?? db, countedWrite(change)),
  };
});
afterEach(() => {
  probe.on = false;
  probe.busyAt = null;
});
/** Runs `fn` with the counter on; each statement as its kind, else its text. */
async function counted<T>(fn: () => Promise<T>): Promise<{ result: T; sent: string[] }> {
  probe.log = [];
  probe.on = true;
  try {
    const result = await fn();
    return { result, sent: probe.log.map((text) => text.replace(/\s+/g, ' ').trim()) };
  } finally {
    probe.on = false;
  }
}
const STATE = 'select published_version from tenant.config_state';
const isSession = (text: string) => text.includes('from tenant.portal_sessions s');

const actor = { userId: null, staffId: null, requestId: 'portal-access-seed' };
const en = (text: string) => ({ en: text });
const tag = newId().slice(-10);
const mail = (name: string) => `${name}-${tag}@portal-access.test`;
const [ACCOUNT, NAME, CUSTOMER, READER, CLERK] = [newId(), newId(), newId(), newId(), newId()];
const [PAGE, OPEN_PAGE, DRAFT_PAGE] = [newId(), newId(), newId()];
const [ONE, TWO] = [newId(), newId()];
const entry = (id: string, kind: string, key: string, body: Record<string, unknown>) =>
  ({ id, kind, key, rev: 1, body }) as unknown as ConfigObject;
const page = (id: string, key: string, roles?: string[]) =>
  entry(id, 'page', key, {
    title: en(key),
    params: [],
    vars: [],
    root: { id: newId(), type: 'text', v: 1, settings: { text: en(key) } },
    ...(roles ? { roles } : {}),
  });
const linked = {
  v: 1,
  root: { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } },
};
const everything = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
};
const portalRole = (id: string, key: string, rules: Record<string, unknown>) =>
  entry(id, 'role', key, { name: en(key), audience: 'portal', grants: {}, rules });
const base = [
  entry(ACCOUNT, 'record_type', 'x_account', {
    name: en('Account'),
    pluralName: en('Accounts'),
    storage: 'json',
    labelFieldId: NAME,
  }),
  entry(NAME, 'field', 'x_name', { typeId: ACCOUNT, name: en('Name'), order: 1, type: 'text' }),
  entry(CLERK, 'role', 'x_clerk', {
    name: en('Clerk'),
    grants: { customize: true },
    rules: { [ACCOUNT]: everything },
  }),
  page(OPEN_PAGE, 'x_open'),
];
const portalObjects = [
  portalRole(CUSTOMER, 'x_customer', { [ACCOUNT]: { read: { allow: true, when: linked } } }),
  portalRole(READER, 'x_reader', { [ACCOUNT]: { read: { allow: true } } }),
  page(PAGE, 'x_portal', [CUSTOMER]),
];
const provision = (db: TenantDb, objects: ConfigObject[]) =>
  commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 2, objects },
  });
const addOps = (objects: ConfigObject[]) =>
  objects.map(({ id, kind, key, body }) => ({
    op: 'add',
    object: { id, kind, key, body },
  })) as unknown as DraftOp[];
async function draftOps(db: TenantDb, objects: ConfigObject[]) {
  const draft = await getDraft(db);
  return applyDraftOps(db, actor, { expectedRev: draft?.rev ?? 0, ops: addOps(objects) });
}
async function publishOps(db: TenantDb, objects: ConfigObject[]): Promise<number> {
  const { baseVersion, rev } = await draftOps(db, objects);
  return (await publish(db, actor, { baseVersion, expectedRev: rev })).version;
}
/** One statement on a tenant's rows as the migrator. */
async function tsql<R extends Record<string, unknown>>(
  t: TestTenant,
  text: string,
  more: unknown[],
) {
  return withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const rows = await c.query<R>(text, [t.tenantId, ...more]);
    await c.query('commit');
    return rows;
  });
}

interface PortalSession {
  cookie: string;
  portalUserId: string;
}
let t: TestTenant;
let bare: TestTenant;
let host: string;
let ann: PortalSession;
let bare1: PortalSession;

/** The contexts the handlers got, newest last. */
const contexts: PortalContext[] = [];
const router = portalImpl.router({
  portal: {
    ...portalProcedures,
    me: portalImpl.portal.me.handler(async ({ context }) => {
      contexts.push(context);
      return call(portalProcedures.me, undefined, { context });
    }),
    profileSet: portalImpl.portal.profileSet.handler(async ({ context, input }) => {
      contexts.push(context);
      return { name: input.name };
    }),
  },
}) as unknown as Router<never, PortalContext>;
const report = vi.fn();
const appWith = () => portalApp({ router, reportError: report });

interface Me {
  permissionsVersion: number;
  configVersion: number;
}
interface Ask {
  headers?: Record<string, string>;
  body?: unknown;
  query?: string;
  app?: ReturnType<typeof portalApp>;
  on?: string;
}
let app: ReturnType<typeof portalApp>;
/** `portal.me` of a session: the answer and, when a handler ran, its context. */
async function ask(session: PortalSession, more: Ask = {}) {
  const before = contexts.length;
  const at = more.on ?? host;
  const res = await (more.app ?? app).fetch(
    new Request(`https://${at}/api/rpc/portal/me${more.query ?? ''}`, {
      method: 'POST',
      headers: {
        origin: `https://${at}`,
        'content-type': 'application/json',
        cookie: session.cookie,
        ...more.headers,
      },
      body: JSON.stringify(more.body ?? {}),
    }),
  );
  const { json } = (await res.json()) as { json: Me & { code?: string } };
  return { status: res.status, me: json, res, context: contexts.slice(before).at(-1) };
}
async function contextOf(session: PortalSession, more: Ask = {}) {
  const { status, context, me } = await ask(session, more);
  expect(status, JSON.stringify(me)).toBe(200);
  if (!context) throw new Error('no handler ran');
  return { context, me };
}
/** What decides the access, without the request's own id. */
const accessOf = ({ config, schema, policy, configVersion, portalUser }: PortalContext) => ({
  config,
  schema,
  policy,
  configVersion,
  portalUser,
});
const readRule = (c: PortalContext) => JSON.stringify(c.policy?.types[ACCOUNT]?.read);

beforeAll(async () => {
  [t, bare] = await Promise.all([createTestTenant(), createTestTenant()]);
  host = portalHostFor(t.subdomain);
  await provision(getTenantDb(t.tenantId), [...base, ...portalObjects]);
  await Promise.all([
    seedPortalUser({
      tenantId: t.tenantId,
      email: mail('ann'),
      record: { typeId: ACCOUNT, id: ONE },
      roleIds: [CUSTOMER],
    }),
    seedPortalUser({ tenantId: bare.tenantId, email: mail('bare'), roleIds: [CUSTOMER] }),
  ]);
  [ann, bare1] = await Promise.all([
    portalSignIn(mail('ann'), host),
    portalSignIn(mail('bare'), portalHostFor(bare.subdomain)),
  ]);
  app = appWith();
});
const purge: string[] = [];
afterAll(async () => {
  for (const id of [t?.tenantId, bare?.tenantId, ...purge]) if (id) await purgeTenant(id);
});

describe('the context of a signed-in portal user', () => {
  it('has the published configuration, schema, effective policy and store of their roles and record', async () => {
    const { context, me } = await contextOf(ann);
    expect(context.config?.heldRoleIds).toEqual([CUSTOMER]);
    expect(context.config?.pages.map((p) => p.id)).toEqual([PAGE]);
    expect(context.schema?.types.map((x) => x.id)).toEqual([ACCOUNT]);
    expect(readRule(context)).toContain(ONE);
    if (!context.policy || !context.schema || !context.store) throw new Error('not filled');
    expect(context.policy).toEqual(effectivePolicy(context.policy, context.schema));
    expect((await context.store.list({ typeId: ACCOUNT })).rows).toEqual([]);
    await expect(
      context.store.create(ACCOUNT, { values: { [NAME]: 'Mine' } }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(context.configVersion).toBe(1);
    expect(me.configVersion).toBe(1);
  });

  it('acts as the portal user: no staff id, and a request id of the portal', async () => {
    const { context } = await contextOf(ann, { headers: { 'x-request-id': 'mine' } });
    expect(context.actor).toEqual({
      userId: ann.portalUserId,
      staffId: null,
      requestId: expect.stringMatching(/^p-[0-9a-f-]{36}$/),
    });
  });

  it('is not changed by a header, a body or a query', async () => {
    // An open draft that would show another page, were it ever read.
    const db = getTenantDb(t.tenantId);
    const { rev } = await draftOps(db, [page(DRAFT_PAGE, 'x_draft', [CUSTOMER])]);
    const plain = accessOf((await contextOf(ann)).context);
    const named = { portalRecord: TWO, recordId: TWO, roleIds: [READER], role_ids: [READER] };
    const tries: Ask[] = [
      { headers: { 'x-config-preview': '1' } },
      { headers: { 'x-config-preview': 'live', 'x-config-preview-roles': `${READER},${CLERK}` } },
      { headers: { 'x-erp-portal-record': TWO, 'x-erp-roles': READER, 'x-erp-remember': '1' } },
      { headers: { 'x-erp-tenant': bare.tenantId, 'x-erp-user': newId() } },
      { headers: { 'x-forwarded-host': portalHostFor(bare.subdomain) } },
      { body: { json: named } },
      { query: `?portalRecord=${TWO}&roleIds=${READER}&data=%7B%7D` },
    ];
    for (const more of tries) {
      const { context } = await contextOf(ann, more);
      expect(accessOf(context), JSON.stringify(more)).toEqual(plain);
      expect(context.tenant.id).toBe(t.tenantId);
      expect(context.actor.userId).toBe(ann.portalUserId);
    }
    // The same names beside the input of a procedure that has one reach no context either.
    const before = contexts.length;
    const res = await app.as(ann, host).call('portal.profileSet', { name: 'Ann', ...named });
    expect(res.status).toBe(200);
    expect(contexts).toHaveLength(before + 1);
    expect(accessOf(contexts.at(-1) as PortalContext)).toEqual(plain);
    expect(JSON.stringify(plain)).not.toContain(TWO);
    expect(JSON.stringify(plain)).not.toContain(DRAFT_PAGE);
    await discardDraft(db, actor, { expectedRev: rev });
  });

  it('grants nothing, also when a stored role says so', async () => {
    const own = await createTestTenant();
    purge.push(own.tenantId);
    await provision(getTenantDb(own.tenantId), [...base, ...portalObjects]);
    // A document no publish accepts, written past every rule.
    const grants = JSON.stringify(Object.fromEntries(GRANT_KEYS.map((key) => [key, true])));
    const changed = await tsql(
      own,
      `update tenant.config_versions v
          set doc = jsonb_set(v.doc, '{objects}', (
            select jsonb_agg(case when o ->> 'id' = $2
                                  then jsonb_set(o, '{body,grants}', $3::jsonb) else o end)
              from jsonb_array_elements(v.doc -> 'objects') o))
        where v.tenant_id = $1::uuid
        returning v.doc::text as doc`,
      [CUSTOMER, grants],
    );
    expect(String(changed[0]?.doc)).toContain('"config.publish": true');
    const at = portalHostFor(own.subdomain);
    await seedPortalUser({ tenantId: own.tenantId, email: mail('grant'), roleIds: [CUSTOMER] });
    const session = await portalSignIn(mail('grant'), at);
    const { context } = await contextOf(session, { app: appWith(), on: at });
    expect(context.config?.heldRoleIds).toEqual([CUSTOMER]);
    expect(context.config?.grants).toEqual(
      Object.fromEntries(GRANT_KEYS.map((key) => [key, false])),
    );
  });

  it('has the effective policy, and no org unit even when a row gives the id one', async () => {
    const own = await createTestTenant();
    purge.push(own.tenantId);
    const [cost, double, unitField, unit] = [newId(), newId(), newId(), newId()];
    const field = (id: string, key: string, more: Record<string, unknown>) =>
      entry(id, 'field', key, { typeId: ACCOUNT, name: en(key), order: 2, ...more });
    await provision(getTenantDb(own.tenantId), [
      ...base,
      field(cost, 'x_cost', { type: 'number' }),
      field(double, 'x_double', { type: 'number', computed: { formula: 'x_cost * 2' } }),
      field(unitField, 'x_unit', { type: 'orgUnit', orgUnitDefault: 'creator' }),
      portalRole(CUSTOMER, 'x_customer', {
        [ACCOUNT]: { ...everything, fields: { [cost]: 'hidden' } },
      }),
    ]);
    const at = portalHostFor(own.subdomain);
    await seedPortalUser({ tenantId: own.tenantId, email: mail('eff'), roleIds: [CUSTOMER] });
    const session = await portalSignIn(mail('eff'), at);
    const { context } = await contextOf(session, { app: appWith(), on: at });
    // The role names only the cost; the computed field over it is hidden with it (permissions §3.10).
    expect([...(context.policy?.types[ACCOUNT]?.hidden ?? [])].sort()).toEqual(
      [cost, double].sort(),
    );
    await tsql(
      own,
      `insert into tenant.org_units (tenant_id, id, kind, name)
       values ($1::uuid, $2::uuid, 'branch', '{"en":"Branch"}')`,
      [unit],
    );
    await tsql(
      own,
      `insert into tenant.user_org_units (tenant_id, user_id, org_unit_id, is_primary)
       values ($1::uuid, $2::uuid, $3::uuid, true)`,
      [session.portalUserId, unit],
    );
    const made = await context.store?.create(ACCOUNT, { values: { [NAME]: 'Mine' } });
    expect(made?.values[NAME]).toBe('Mine');
    expect(made?.values[unitField] ?? null).toBeNull();
  });

  it('of a tenant without a configuration is empty: no type, no right, version 0', async () => {
    const { context, me } = await contextOf(bare1, { on: portalHostFor(bare.subdomain) });
    expect(context.config).toMatchObject({ recordTypes: [], pages: [], roles: [] });
    expect(context.schema).toEqual({ types: [] });
    expect(context.policy?.types).toEqual({});
    expect([context.configVersion, me.configVersion]).toEqual([0, 0]);
    await expect(context.store?.list({ typeId: ACCOUNT })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('a record type the roles allow nothing on', () => {
  it('is answered as an id that is no type, by every procedure that takes one', async () => {
    const own = await createTestTenant();
    purge.push(own.tenantId);
    await overrideFeatures(own.tenantId, { 'files.attachments': true });
    // One type no role of theirs names, one that is named and allowed nothing on.
    const [other, shut, name, otherName] = [newId(), newId(), newId(), newId()];
    const typed = (id: string, key: string, labelFieldId: string) => [
      entry(id, 'record_type', key, {
        name: en(key),
        pluralName: en(key),
        storage: 'json',
        labelFieldId,
      }),
      entry(labelFieldId, 'field', `${key}_name`, {
        typeId: id,
        name: en(key),
        order: 1,
        type: 'text',
      }),
    ];
    await provision(getTenantDb(own.tenantId), [
      ...base,
      ...typed(other, 'x_other', otherName),
      ...typed(shut, 'x_shut', name),
      portalRole(CUSTOMER, 'x_customer', {
        [ACCOUNT]: everything,
        [shut]: { read: { allow: false } },
      }),
    ]);
    const at = portalHostFor(own.subdomain);
    await seedPortalUser({ tenantId: own.tenantId, email: mail('typ'), roleIds: [CUSTOMER] });
    const { cookie } = await portalSignIn(mail('typ'), at);
    const mine = appWith();
    const id = newId();
    const procedures: [string, Record<string, unknown>][] = [
      ['records.list', {}],
      ['records.get', { id }],
      ['records.totals', { measures: [{ fn: 'count' }] }],
      ['records.labels', { ids: [id] }],
      ['records.computed', { ids: [id] }],
      ['records.create', { values: {} }],
      ['records.update', { id, expectedVersion: 1, values: {} }],
      ['records.remove', { id, expectedVersion: 1 }],
      ['files.info', { recordId: id, fieldId: id }],
      ['files.download', { recordId: id, fieldId: id, fileId: id }],
    ];
    for (const [procedure, input] of procedures) {
      const call = (typeId: string) =>
        callAs(mine, { host: at, cookie }, `portal.${procedure}`, { typeId, ...input });
      const never = await call(newId());
      expect([never.status, (never.data as { code?: string }).code], procedure).toEqual([
        404,
        'NOT_FOUND',
      ]);
      expect(await call(other), procedure).toEqual(never);
      expect(await call(shut), procedure).toEqual(never);
    }
    // The control: a type of theirs is listed.
    const listed = await callAs(mine, { host: at, cookie }, 'portal.records.list', {
      typeId: ACCOUNT,
    });
    expect(listed).toMatchObject({ status: 200, data: { rows: [] } });
  });
});

describe('permissionsVersion', () => {
  it('changes with the role list, the linked record and a publish, and with nothing else', async () => {
    const { portalUserId } = await seedPortalUser({
      tenantId: t.tenantId,
      email: mail('vera'),
      record: { typeId: ACCOUNT, id: ONE },
      roleIds: [READER, CUSTOMER, READER],
    });
    const stored = await tsql<{ role_ids: string[] }>(
      t,
      'select role_ids from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid',
      [portalUserId],
    );
    expect(stored[0]?.role_ids).toEqual([READER, CUSTOMER].sort());
    const vera = await portalSignIn(mail('vera'), host);
    const seen: number[] = [];
    const look = async () => {
      const { context, me } = await contextOf(vera);
      if (!context.portalUser) throw new Error('nobody');
      expect(me.permissionsVersion).toBe(
        portalPermissionsVersion(context.portalUser, context.configVersion),
      );
      return { context, version: me.permissionsVersion };
    };
    const change = (set: string, value: unknown) =>
      tsql(
        t,
        `update tenant.portal_users set ${set} where tenant_id = $1::uuid and id = $2::uuid`,
        [portalUserId, value],
      );
    seen.push((await look()).version);
    expect((await look()).version).toBe(seen[0]);

    // Each change is seen at the very next request, by the version and by the policy.
    await change('role_ids = $3::uuid[]', [CUSTOMER]);
    const oneRole = await look();
    seen.push(oneRole.version);
    expect(oneRole.context.config?.heldRoleIds).toEqual([CUSTOMER]);
    expect(readRule(oneRole.context)).toContain(ONE);
    await change('record_id = $3::uuid', TWO);
    const moved = await look();
    seen.push(moved.version);
    expect(readRule(moved.context)).toContain(TWO);
    expect(readRule(moved.context)).not.toContain(ONE);
    const published = await publishOps(getTenantDb(t.tenantId), [page(newId(), 'x_more')]);
    const after = await look();
    seen.push(after.version);
    expect(after.context.configVersion).toBe(published);
    expect(new Set(seen).size).toBe(4);
  });
});

describe('what a request sends to the tenant database', () => {
  it('first: the session, the version and its document; warm: the session and the version; then the label', async () => {
    resetLoaderCaches();
    await contextOf(bare1, { on: portalHostFor(bare.subdomain) });
    // The app has read the tenant's state and settings; the configuration is not loaded yet.
    const first = await counted(() => ask(ann));
    expect(first.result.status).toBe(200);
    expect(isSession(first.sent[0] as string)).toBe(true);
    expect(first.sent[1]).toBe(STATE);
    // The last two are the label of the user's record: the read's settings and its one statement.
    const isLabel = (sent: string[]) =>
      sent.at(-2)?.includes('set_config') === true && sent.at(-1)?.includes(' as label ') === true;
    expect(isLabel(first.sent)).toBe(true);
    expect(first.sent).toHaveLength(7);
    const warm = await counted(() => ask(ann));
    expect(warm.result.status).toBe(200);
    expect(isLabel(warm.sent)).toBe(true);
    expect(warm.sent).toHaveLength(4);
    expect(isSession(warm.sent[0] as string)).toBe(true);
    expect(warm.sent[1]).toBe(STATE);
    for (const text of [...first.sent, ...warm.sent]) {
      expect(text).not.toMatch(/user_roles|user_org_units|groups/);
    }
  });

  it('for a record out of reach what it sends for one that never was, and the same answer', async () => {
    const db = getTenantDb(t.tenantId);
    const schema = toSchemaView(effectiveConfig(await loadConfigInput(t.tenantId, [])));
    const system = createRecordStore({ db, schema, policy: systemPolicy(), actor });
    const theirs = await system.create(ACCOUNT, { values: { [NAME]: 'Of another company' } });
    const send = (procedure: string, id: string) => {
      const target = { typeId: ACCOUNT, id, ids: [id], expectedVersion: 1 };
      const values = { [NAME]: 'Mine' };
      const input = procedure === 'update' ? { ...target, values } : target;
      const at = { host, cookie: ann.cookie };
      return counted(() => callAs(app, at, `portal.records.${procedure}`, input));
    };
    // The first call may load the configuration.
    await send('get', newId());
    for (const procedure of ['get', 'labels', 'computed', 'update', 'remove']) {
      const hidden = await send(procedure, theirs.id);
      const never = await send(procedure, newId());
      expect(hidden, procedure).toEqual(never);
      expect(hidden.sent.length, procedure).toBeGreaterThan(2);
      expect(JSON.stringify(hidden.result), procedure).not.toContain(theirs.id);
    }
    // The control: the record is there.
    expect((await system.get(ACCOUNT, theirs.id))?.version).toBe(1);
  });

  it('nobody, a disabled user and a refused stage never get to the loader', async () => {
    const own = await createTestTenant();
    purge.push(own.tenantId);
    await provision(getTenantDb(own.tenantId), [...base, ...portalObjects]);
    const at = portalHostFor(own.subdomain);
    await seedPortalUser({ tenantId: own.tenantId, email: mail('dan'), roleIds: [CUSTOMER] });
    const dan = await portalSignIn(mail('dan'), at);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
         values ($1::uuid, $2, now())
         on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
        [own.tenantId, new Date(Date.now() - 15 * 86_400_000)],
      ),
    );
    const late = appWith();
    // Control: reading is allowed in this stage, and does load the configuration.
    const reads = await counted(() => ask(dan, { app: late, on: at }));
    expect(reads.result.status).toBe(200);
    expect(reads.sent).toContain(STATE);
    const change = await counted(() =>
      late.as(dan, at).call('portal.profileSet', { name: 'Dan again' }),
    );
    expect(change.result.status).toBe(402);
    expect(change.sent).not.toContain(STATE);
    const nobody = { cookie: '', portalUserId: '' };
    const forged = { cookie: `__Host-erp_portal=${'A'.repeat(43)}`, portalUserId: '' };
    for (const session of [nobody, forged]) {
      const refused = await counted(() => ask(session, { app: late, on: at }));
      expect(refused.result.status).toBe(401);
      expect(refused.sent).not.toContain(STATE);
    }
    await tsql(
      own,
      `update tenant.portal_users set status = 'disabled'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [dan.portalUserId],
    );
    const disabled = await counted(() => ask(dan, { app: late, on: at }));
    expect(disabled.result.status).toBe(401);
    expect(disabled.sent).not.toContain(STATE);
  });

  it('a refusal of the database cap while the access is loaded: 429 TENANT_BUSY, not reported', async () => {
    expect((await ask(ann)).status).toBe(200);
    report.mockClear();
    const before = contexts.length;
    probe.busyAt = STATE;
    const { status, me, res } = await ask(ann);
    probe.busyAt = null;
    expect(status).toBe(429);
    expect(me.code).toBe('TENANT_BUSY');
    expect(res.headers.get('Retry-After')).toBe('2');
    expect(report).not.toHaveBeenCalled();
    expect(contexts).toHaveLength(before);
  });

  it("a portal role that names user.portalRecord costs the tenant's members no statement", async () => {
    const owner = mail('owner');
    const staff: SeededTenant = await seedTenant({
      subdomain: `pacc${tag}`,
      plan: 'standard',
      users: [owner],
    });
    purge.push(staff.tenantId);
    const db = getTenantDb(staff.tenantId);
    await provision(db, base);
    await setUserRoles(db, actor, staff.users[owner] as string, [CLERK]);
    const session: TestSession = await signInAs(owner, staff.host);
    const client = testApp().as(session, staff.host);
    expect((await client.call('me.get')).status).toBe(200);
    const measure = async () => {
      resetLoaderCaches();
      const cold = await counted(() => client.call('me.get'));
      const warm = await counted(() => client.call('me.get'));
      expect([cold.result.status, warm.result.status]).toEqual([200, 200]);
      return { cold: cold.sent, warm: warm.sent };
    };
    const without = await measure();
    await publishOps(db, portalObjects);
    const withRole = await measure();
    expect(withRole).toEqual(without);
    expect(without.cold.length).toBeGreaterThan(without.warm.length);
    expect(without.warm).toContain(STATE);
  });
});
