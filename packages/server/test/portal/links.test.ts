// A link request (T20DS04b; docs/design/part-20.md 2.19 to 2.21, 4.2, 4.3; permissions.md §5.9, "When
// it opens"): the header `x-portal-link` alone decides who asks, and every ground of a link is judged
// afresh on every request, in every process, with one answer for every reason that is missing.
// KP4 is read from the three cases of that name. Two apps stand for two processes: each has its own
// caches, and a row a case writes itself drops none of them. The tenant database is wrapped with a
// recorder, as in access.test.ts, so what a request sends is seen. No case waits: an end is written
// into the row, a limit is reached on a still clock. What the data procedures answer a link is in
// links-data.test.ts. Tenants of this file only.
import { inspect } from 'node:util';
import { contractToJson, type PortalProcedureMeta, portalContract } from '@erp/api-contract';
import { type ConfigObject, effectiveConfig, toSchemaView } from '@erp/config';
import { commitVersion, loadConfigInput } from '@erp/config/server';
import {
  AUDIT_LOG_SOURCE,
  type Change,
  commitChange,
  ForbiddenError,
  getTenantDb,
  OUTBOX_SOURCE,
  type TenantDb,
  type TenantReadTx,
  type UsageItem,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { createRecordStore, type RecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { call, type Router } from '@orpc/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryRateStore } from '../../src/limits/rate.ts';
import type { PortalAppDeps } from '../../src/portal/app.ts';
import type { PortalContext } from '../../src/portal/context.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalProcedures } from '../../src/portal/procedures.ts';
import { PORTAL_LINK_HEADER } from '../../src/portal/rate.ts';
import { portalImpl } from '../../src/portal/rpc.ts';
import { newPortalToken, portalTokenHash } from '../../src/portal/session.ts';
import { type PortalTestApp, portalApp, portalSignIn, seedPortalUser } from '../../src/testing.ts';
import { useLocalStore } from '../files/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { clock, errorOf, portalRequest, rateHeaders, setLimits } from './limits-support.ts';
import { type LinkRow, onTenant, seedFile, seedLink, tenantRows } from './link-rows.ts';

/** What the tenant databases were sent while `on`; `busyAt` refuses a statement with this text. */
const probe = vi.hoisted(() => ({ on: false, log: [] as string[], busyAt: null as string | null }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const realOf = new WeakMap<object, TenantDb>();
  const recording = <X extends TenantReadTx>(tx: X): X =>
    ({
      tenantId: tx.tenantId,
      storage: tx.storage,
      query: (text: string, params?: unknown[]) => {
        if (probe.on) probe.log.push(text);
        if (probe.busyAt !== null && text.includes(probe.busyAt)) throw new real.TenantBusyError(2);
        return tx.query(text, params as never);
      },
    }) as unknown as X;
  return {
    ...real,
    getTenantDb: (tenantId: string, role?: never) => {
      const db = real.getTenantDb(tenantId, role);
      const wrapped: TenantDb = {
        tenantId: db.tenantId,
        read: (fn) => db.read((tx) => fn(recording(tx))),
      };
      realOf.set(wrapped, db);
      return wrapped;
    },
    commitChange: <T>(db: TenantDb, change: Change<T>) =>
      real.commitChange(realOf.get(db) ?? db, change),
  };
});
/** Runs `fn` with the recorder on. */
async function sentBy<T>(fn: () => Promise<T>): Promise<{ result: T; sent: string[] }> {
  probe.log = [];
  probe.on = true;
  try {
    const result = await fn();
    return { result, sent: probe.log.map((text) => text.replace(/\s+/g, ' ').trim()) };
  } finally {
    probe.on = false;
  }
}
/** The kind of a statement; one that is none of these as it is. */
const kindOf = (text: string): string => {
  if (text.includes('tenant.portal_links')) return 'link';
  if (text.includes('from tenant.portal_sessions s')) return 'session';
  if (text === 'select published_version from tenant.config_state') return 'version';
  if (text.includes('set_config')) return 'settings';
  if (text.includes(' as label ')) return 'label';
  if (/^select 1 from tenant\.records\w* r /.test(text)) return 'allowed';
  return /^select r\.id.* from tenant\.records\w* r /.test(text) ? 'record' : text;
};

// `limits.enforce` absent leaves the mode to the environment: here it observes.
beforeEach(() => {
  vi.stubEnv('LIMITS_ENFORCE', '');
});
afterEach(() => {
  probe.on = false;
  probe.busyAt = null;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// ---------- the configuration ----------

const actor = { userId: null, staffId: null, requestId: 'portal-link-seed' };
const tag = newId().slice(-10);
const en = (text: string) => ({ en: text });
const entry = (id: string, kind: string, key: string, body: Record<string, unknown>) =>
  ({ id, kind, key, rev: 1, body }) as unknown as ConfigObject;
const all = { allow: true };

const [QUOTE, TITLE, STATUS, PAPERS] = [newId(), newId(), newId(), newId()];
const [VIEWER, SHARER, NO_EXPORT, DESK] = [newId(), newId(), newId(), newId()];
const [PAGE, PLAIN] = [newId(), newId()];
const recordType = (id: string, key: string, labelFieldId: string) =>
  entry(id, 'record_type', key, {
    name: en(key),
    pluralName: en(key),
    storage: 'json',
    labelFieldId,
  });
const text = (id: string, typeId: string, key: string, type = 'text') =>
  entry(id, 'field', key, { typeId, name: en(key), order: 1, type });
const role = (id: string, key: string, rules: Record<string, unknown>, audience?: 'portal') =>
  entry(id, 'role', key, {
    name: en(key),
    grants: {},
    rules,
    ...(audience ? { audience } : {}),
  });
const idParam = (name: string) => ({ name, type: 'id', required: true });
const page = (id: string, key: string, roles: string[], params: unknown[] = [idParam('quote')]) =>
  entry(id, 'page', key, {
    title: en(key),
    roles,
    params,
    vars: [],
    root: { id: newId(), type: 'text', v: 1, settings: { text: en(key) } },
  });
/** Every quote that is not `hidden`; a link narrows it to its own. */
const shown = {
  allow: true,
  when: { v: 1, root: { op: 'ne', left: { field: STATUS }, right: { value: 'hidden' } } },
};
const everything = { read: all, create: all, update: all, delete: all };
const types = [
  recordType(QUOTE, 'x_quote', TITLE),
  text(TITLE, QUOTE, 'x_title'),
  text(STATUS, QUOTE, 'x_status'),
  text(PAPERS, QUOTE, 'x_papers', 'attachment'),
];
const members = [
  role(SHARER, 'x_sharer', { [QUOTE]: everything }),
  role(NO_EXPORT, 'x_no_export', {
    [QUOTE]: { ...everything, actions: { export: { allow: false } } },
  }),
  role(DESK, 'x_desk', {}),
];
const viewer = role(VIEWER, 'x_viewer', { [QUOTE]: { read: shown } }, 'portal');
const base = [...types, ...members, viewer, page(PAGE, 'x_link_page', [VIEWER])];

// ---------- a workspace with links ----------

interface Workspace {
  tenantId: string;
  host: string;
  db: TenantDb;
  /** The member who makes the links; holds `SHARER`. */
  creator: string;
  /** The record they show, and the file it holds. */
  quote: string;
  paper: string;
}
const tenants: string[] = [];
async function workspace(objects: ConfigObject[] = base): Promise<Workspace> {
  const tenant = await createTestTenant();
  const { tenantId } = tenant;
  tenants.push(tenantId);
  const db = getTenantDb(tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 2, objects },
  });
  await overrideFeatures(tenantId, {
    portal: true,
    'portal.links': true,
    'files.attachments': true,
  });
  await onTenant(
    tenantId,
    'insert into tenant.portal_settings (tenant_id, enabled) values ($1::uuid, true)',
    [],
  );
  const creator = newId();
  await setUserRoles(db, actor, creator, [SHARER]);
  const paper = await seedFile(tenantId, 'paper.txt');
  const quote = await add(tenantId, QUOTE, TITLE, { [PAPERS]: [paper] });
  return { tenantId, host: portalHostFor(tenant.subdomain), db, creator, quote, paper };
}
/** A store that asks no rule. */
async function systemStore(tenantId: string): Promise<RecordStore> {
  const schema = toSchemaView(effectiveConfig(await loadConfigInput(tenantId, [])));
  return createRecordStore({ db: getTenantDb(tenantId), schema, policy: systemPolicy(), actor });
}
async function add(
  tenantId: string,
  typeId = QUOTE,
  titleId = TITLE,
  more: Record<string, string[]> = {},
): Promise<string> {
  const store = await systemStore(tenantId);
  return (await store.create(typeId, { values: { [titleId]: 'Quote 7', ...more } })).id;
}
/** Publishes the whole document as the next version. */
const publish = (w: Workspace, version: number, objects: ConfigObject[]) =>
  commitVersion(w.db, actor, {
    source: 'upgrade',
    expectedVersion: version,
    pins: [],
    doc: { schemaVersion: 2, objects },
  });

interface Link {
  id: string;
  token: string;
}
/** A link to the workspace's quote through `VIEWER` on `PAGE`, unless `over` says else. */
async function linkOf(
  w: Workspace,
  over: Partial<LinkRow> & { createdBy?: string } = {},
): Promise<Link> {
  const token = newPortalToken();
  const { createdBy = w.creator, ...row } = over;
  const id = await seedLink(w.tenantId, createdBy, {
    typeId: QUOTE,
    recordId: w.quote,
    roleId: VIEWER,
    pageId: PAGE,
    paramName: 'quote',
    ...row,
    token,
  });
  return { id, token };
}
const setLink = (w: Workspace, link: Link, set: string) =>
  onTenant(
    w.tenantId,
    `update tenant.portal_links set ${set} where tenant_id = $1::uuid and id = $2::uuid`,
    [link.id],
  );
/** The switch in the row only: no cache of this process is dropped. */
const setPortal = (w: Workspace, enabled: boolean) =>
  onTenant(
    w.tenantId,
    'update tenant.portal_settings set enabled = $2 where tenant_id = $1::uuid',
    [enabled],
  );
const setHosting = (w: Workspace, state: string | null) =>
  withConn('migrator', 'tenant', (c) =>
    c.query('select hosting.set_state($1::uuid, $2::text, null)', [w.tenantId, state]),
  );

/** The rows of the records, in whichever of the two tables the tenant's are. */
const recordsIn = (rows: Record<string, string>): string => `${rows.records}${rows.records_v2}`;

// ---------- requests ----------

/** An app with its own buckets on a clock that stands still. */
const newApp = (deps: PortalAppDeps = {}): PortalTestApp =>
  portalApp({ rateStore: memoryRateStore({ now: clock().now }), ...deps });

const metas = contractToJson(portalContract).procedures.map((p) => ({
  path: p.path,
  meta: p.meta as unknown as PortalProcedureMeta,
}));
const pathsOf = (access: PortalProcedureMeta['access']) =>
  metas.filter((p) => p.meta.access === access).map((p) => p.path);

interface Sent {
  /** The value of the header; an array sends the header once for each. */
  token: string | string[];
  cookie?: string | undefined;
  path?: string;
  input?: unknown;
  ip?: string;
}
/** The whole answer to a link request. */
function sendLink(app: PortalTestApp, w: Workspace, sent: Sent): Promise<Response> {
  const path = `/api/rpc/${(sent.path ?? 'portal.me').replaceAll('.', '/')}`;
  const request = portalRequest(w.host, path, {
    cookie: sent.cookie,
    body: { json: sent.input },
    ...(sent.ip ? { headers: { 'x-forwarded-for': sent.ip } } : {}),
  });
  for (const value of [sent.token].flat()) request.headers.append(PORTAL_LINK_HEADER, value);
  return app.fetch(request);
}
const statusOf = async (app: PortalTestApp, w: Workspace, token: string, path = 'portal.me') =>
  (await sendLink(app, w, { token, path })).status;

/** What a client can tell two refusals apart by, but for the request's own id. */
async function seenOf(res: Response) {
  return {
    status: res.status,
    body: await res.text(),
    headers: [...res.headers.keys()].sort(),
    limit: res.headers.get('RateLimit-Limit'),
  };
}
const NOT_FOUND = {
  status: 404,
  body: JSON.stringify({
    json: { defined: true, code: 'NOT_FOUND', status: 404, message: 'Not found' },
    meta: [],
  }),
  headers: expect.any(Array),
  limit: '600',
};
/** An input each procedure takes, about the workspace's quote. */
const inputOf = (w: Workspace, path: string): unknown => {
  const of = { typeId: QUOTE, id: w.quote };
  const file = { typeId: QUOTE, recordId: w.quote, fieldId: PAPERS };
  const inputs: Record<string, unknown> = {
    'portal.profileSet': { name: 'Somebody else' },
    'portal.records.list': { typeId: QUOTE },
    'portal.records.get': of,
    'portal.records.totals': { typeId: QUOTE, measures: [{ fn: 'count' }] },
    'portal.records.labels': { typeId: QUOTE, ids: [w.quote] },
    'portal.records.computed': { typeId: QUOTE, ids: [w.quote] },
    'portal.records.create': { typeId: QUOTE, values: { [TITLE]: 'New' } },
    'portal.records.update': { ...of, expectedVersion: 1, values: { [TITLE]: 'Changed' } },
    'portal.records.remove': { ...of, expectedVersion: 1 },
    'portal.files.info': file,
    'portal.files.download': { ...file, fileId: w.paper },
  };
  return inputs[path];
};

/** The workspace most cases share: none of them publishes, switches or limits anything there. */
let w: Workspace;
/** A portal user of it who may do what a link may not. */
let user: { cookie: string; portalUserId: string };
let live: Link;

beforeAll(async () => {
  w = await workspace();
  live = await linkOf(w);
  const email = `visitor-${tag}@portal-link.test`;
  await seedPortalUser({ tenantId: w.tenantId, email, name: 'Visitor', roleIds: [VIEWER] });
  user = await portalSignIn(email, w.host);
});
afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
});

describe('a link that opens', () => {
  it('portal.linkOpen names the record, the page and its parameter, and counts one opening', async () => {
    const batches: UsageItem[][] = [];
    const app = newApp({ usage: async (batch) => void batches.push(batch) });
    const { status, data } = await app.asLink(live.token, w.host).call('portal.linkOpen');
    expect(status).toBe(200);
    expect(data).toEqual({
      link: {
        id: live.id,
        expiresAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
        typeId: QUOTE,
        recordId: w.quote,
        pageId: PAGE,
        paramName: 'quote',
      },
    });
    const opened = () => batches.flat().filter((item) => item.metric === 'portal_link_opens');
    expect(opened()).toMatchObject([{ tenantId: w.tenantId, value: 1 }]);
    // A refused opening and another procedure count none.
    expect(await statusOf(app, w, newPortalToken(), 'portal.linkOpen')).toBe(404);
    expect(await statusOf(app, w, live.token)).toBe(200);
    expect(opened()).toHaveLength(1);
  });

  it('portal.linkOpen is NOT_FOUND for a signed-in portal user without a link', async () => {
    const answer = await newApp().as(user, w.host).call('portal.linkOpen');
    expect(answer).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
    expect((await newApp().as(null, w.host).call('portal.linkOpen')).status).toBe(401);
  });

  it('portal.me of a link names no user, and names the link and its record', async () => {
    const { status, data } = await newApp().asLink(live.token, w.host).call('portal.me');
    expect(status).toBe(200);
    expect(data).toEqual({
      portalUser: null,
      link: { id: live.id, expiresAt: expect.any(String) },
      tenant: { id: w.tenantId, name: expect.any(String) },
      record: { typeId: QUOTE, id: w.quote, label: 'Quote 7' },
      features: expect.arrayContaining(['portal', 'portal.links']),
      permissionsVersion: expect.any(Number),
      configVersion: 1,
      locked: false,
    });
    expect(JSON.stringify(data)).not.toContain(w.creator);
  });

  it('permissionsVersion of a link changes with a publish', async () => {
    const own = await workspace();
    const link = await linkOf(own);
    const app = newApp();
    const versionOf = async (token: string) => {
      const { status, data } = await app.asLink(token, own.host).call('portal.me');
      expect(status).toBe(200);
      return data as { permissionsVersion: number; configVersion: number };
    };
    const first = await versionOf(link.token);
    expect(await versionOf(link.token)).toEqual(first);
    // Another link to the same record, and one to another record, are others.
    const [same, other] = [
      await linkOf(own),
      await linkOf(own, { recordId: await add(own.tenantId) }),
    ];
    const versions = [
      first.permissionsVersion,
      (await versionOf(same.token)).permissionsVersion,
      (await versionOf(other.token)).permissionsVersion,
    ];
    await publish(own, 1, [...base, page(PLAIN, 'x_plain', [VIEWER], [])]);
    const after = await versionOf(link.token);
    expect(after.configVersion).toBe(2);
    expect(new Set([...versions, after.permissionsVersion]).size).toBe(4);
  });
});

describe('a link that ends', () => {
  it('KP4 an expired link is refused at the first request after', async () => {
    const link = await linkOf(w);
    const apps = [newApp(), newApp()];
    for (const app of apps) expect(await statusOf(app, w, link.token)).toBe(200);
    await setLink(w, link, 'expires_at = now()');
    for (const app of apps) {
      expect(await seenOf(await sendLink(app, w, { token: link.token }))).toEqual(NOT_FOUND);
    }
  });

  it('KP4 revoked: refused at the next request in every app', async () => {
    const link = await linkOf(w);
    const apps = [portalApp(), portalApp()];
    for (const app of apps) expect(await statusOf(app, w, link.token)).toBe(200);
    await setLink(w, link, 'revoked_at = now()');
    for (const app of apps) {
      for (const path of ['portal.me', 'portal.linkOpen', 'portal.records.get']) {
        const res = await sendLink(app, w, { token: link.token, path, input: inputOf(w, path) });
        expect(await seenOf(res), path).toEqual(NOT_FOUND);
      }
    }
  });

  it('KP4 no tenant row changes on any link request', async () => {
    const [expired, revoked] = [
      await linkOf(w, { expiresAt: "now() - interval '1 minute'" }),
      await linkOf(w, { revokedAt: 'now()' }),
    ];
    // A download is signed by the local store.
    useLocalStore();
    const app = newApp();
    const before = await tenantRows(w.tenantId);
    // The premise: the tables a request could touch are read, and hold rows.
    for (const table of ['portal_links', 'portal_users', 'portal_sessions']) {
      expect(before[table], table).not.toBe('');
    }
    expect(recordsIn(before)).toContain(w.quote);
    const statuses = new Set<number>();
    const ofLive: Record<string, number[]> = {};
    for (const { path } of metas) {
      for (const token of [live.token, expired.token, revoked.token, newPortalToken(), 'x']) {
        for (const cookie of [undefined, user.cookie]) {
          const res = await sendLink(app, w, { token, cookie, path, input: inputOf(w, path) });
          statuses.add(res.status);
          if (token === live.token) ofLive[path] = [...(ofLive[path] ?? []), res.status];
        }
      }
    }
    expect([...statuses].sort()).toEqual([200, 401, 404]);
    // The premise: the open link was answered by everything a link reads, its configuration and a
    // download included.
    expect(ofLive).toEqual({
      ...Object.fromEntries(pathsOf('session').map((path) => [path, [401, 401]])),
      ...Object.fromEntries(pathsOf('session-or-link').map((path) => [path, [200, 200]])),
    });
    expect(await tenantRows(w.tenantId)).toEqual(before);
    // The control: a change of the portal user is seen by the same reading.
    const named = await app.as(user, w.host).call('portal.profileSet', { name: `Visitor ${tag}` });
    expect(named.status).toBe(200);
    expect(await tenantRows(w.tenantId)).not.toEqual(before);
  });

  it('the portal switched off is seen at the next link request in every app', async () => {
    const own = await workspace();
    const link = await linkOf(own);
    const email = `warm-${tag}@portal-link.test`;
    await seedPortalUser({ tenantId: own.tenantId, email });
    const session = await portalSignIn(email, own.host);
    const apps = [newApp(), newApp()];
    for (const app of apps) expect(await statusOf(app, own, link.token)).toBe(200);
    await setPortal(own, false);
    for (const app of apps) {
      expect(await seenOf(await sendLink(app, own, { token: link.token }))).toEqual(NOT_FOUND);
      // The gate of this app still has the settings it kept: the refusal is the link's own.
      expect((await app.as(session, own.host).call('portal.me')).status).toBe(200);
    }
  });
});

describe('a link that does not open', () => {
  it('one NOT_FOUND for every reason', async () => {
    // Every reason that a publish makes has a link of its own; one publish makes them all.
    const [GONE, MEMBER, BLIND, OF_TYPE] = [newId(), newId(), newId(), newId()];
    const [NOTE, NOTE_TITLE] = [newId(), newId()];
    const [REMOVED, ROLELESS, PARAMLESS] = [newId(), newId(), newId()];
    const reads = { [QUOTE]: { read: shown } };
    const portal = (id: string, key: string, rules: Record<string, unknown> = reads) =>
      role(id, key, rules, 'portal');
    const allRoles = [VIEWER, GONE, MEMBER, BLIND, OF_TYPE];
    const noteType = [recordType(NOTE, 'x_note', NOTE_TITLE), text(NOTE_TITLE, NOTE, 'x_note_t')];
    const both = role(SHARER, 'x_sharer', { [QUOTE]: everything, [NOTE]: everything });
    const others = members.filter((m) => m.id !== SHARER);
    const own = await workspace([
      ...types,
      ...noteType,
      ...others,
      both,
      viewer,
      portal(GONE, 'x_gone'),
      portal(MEMBER, 'x_member'),
      portal(BLIND, 'x_blind'),
      portal(OF_TYPE, 'x_of_type', { [NOTE]: { read: all } }),
      page(PAGE, 'x_link_page', allRoles),
      page(REMOVED, 'x_removed', [VIEWER]),
      page(ROLELESS, 'x_roleless', [VIEWER]),
      page(PARAMLESS, 'x_paramless', [VIEWER]),
    ]);
    const elsewhere = await linkOf(w);
    const creators = { demoted: newId(), noExport: newId(), without: newId() };
    for (const id of Object.values(creators)) await setUserRoles(own.db, actor, id, [SHARER]);
    const note = await add(own.tenantId, NOTE, NOTE_TITLE);
    const links = {
      expired: await linkOf(own),
      revoked: await linkOf(own),
      'role deleted': await linkOf(own, { roleId: GONE }),
      'role made a member role': await linkOf(own, { roleId: MEMBER }),
      'role without read': await linkOf(own, { roleId: BLIND }),
      'type gone': await linkOf(own, { roleId: OF_TYPE, typeId: NOTE, recordId: note }),
      'creator demoted': await linkOf(own, { createdBy: creators.demoted }),
      'creator without export': await linkOf(own, { createdBy: creators.noExport }),
      'creator without roles': await linkOf(own, { createdBy: creators.without }),
      'page removed': await linkOf(own, { pageId: REMOVED }),
      'page without the role': await linkOf(own, { pageId: ROLELESS }),
      'page without the parameter': await linkOf(own, { pageId: PARAMLESS }),
    };
    const kept = await linkOf(own);
    const app = newApp();
    // The premise: each of them opens, before its reason is there.
    for (const [why, { token }] of Object.entries(links)) {
      expect(await statusOf(app, own, token), why).toBe(200);
    }
    await setLink(own, links.expired, "expires_at = now() - interval '1 second'");
    await setLink(own, links.revoked, 'revoked_at = now()');
    await setUserRoles(own.db, actor, creators.demoted, [DESK]);
    await setUserRoles(own.db, actor, creators.noExport, [NO_EXPORT]);
    await setUserRoles(own.db, actor, creators.without, []);
    const next = (more: ConfigObject[]) => [
      ...types,
      ...members,
      viewer,
      portal(BLIND, 'x_blind', { [QUOTE]: { read: { allow: false } } }),
      // No version keeps a rule of a type that is gone.
      portal(OF_TYPE, 'x_of_type', {}),
      page(PAGE, 'x_link_page', [VIEWER, BLIND, OF_TYPE]),
      page(ROLELESS, 'x_roleless', [BLIND]),
      page(PARAMLESS, 'x_paramless', [VIEWER], [idParam('other')]),
      ...more,
    ];
    await publish(own, 1, next([]));
    // The audience of a role never changes, so the id comes back as a new role, one of members.
    await publish(own, 2, next([role(MEMBER, 'x_member_again', { [QUOTE]: everything })]));
    expect(await statusOf(app, own, kept.token)).toBe(200);

    const tokens: [string, string][] = [
      ['unknown', newPortalToken()],
      ['malformed', 'not-a-token'],
      ['empty', ''],
      ["another tenant's token", elsewhere.token],
      ...Object.entries(links).map(([why, { token }]): [string, string] => [why, token]),
    ];
    const answers: [string, Awaited<ReturnType<typeof seenOf>>][] = [];
    for (const [why, token] of tokens) {
      for (const path of ['portal.me', 'portal.linkOpen']) {
        const res = await sendLink(app, own, { token, path });
        answers.push([`${why}, ${path}`, await seenOf(res)]);
      }
    }
    const [, first] = answers[0] as [string, unknown];
    expect(first).toEqual(NOT_FOUND);
    expect(answers).toEqual(answers.map(([why]) => [why, first]));
    // The other tenant's token opens there.
    expect(await statusOf(app, w, elsewhere.token)).toBe(200);
  });

  it("a link whose record is deleted, or left the role's rule, is 404 on every procedure", async () => {
    const store = await systemStore(w.tenantId);
    const [deleted, left] = [await add(w.tenantId), await add(w.tenantId)];
    const links = [
      await linkOf(w, { recordId: deleted }),
      await linkOf(w, { recordId: left }),
      await linkOf(w, { recordId: newId() }),
    ];
    const app = newApp();
    for (const { token } of links.slice(0, 2)) expect(await statusOf(app, w, token)).toBe(200);
    await store.remove(QUOTE, deleted, { expectedVersion: 1 });
    await store.update(QUOTE, left, { expectedVersion: 1, values: { [STATUS]: 'hidden' } });
    for (const path of pathsOf('session-or-link')) {
      for (const { token } of links) {
        const res = await sendLink(app, w, { token, path, input: inputOf(w, path) });
        expect(await seenOf(res), path).toEqual(NOT_FOUND);
      }
    }
  });

  it('a link opens again when its ground returns', async () => {
    const own = await workspace();
    const link = await linkOf(own);
    const app = newApp();
    const opens = async () => (await statusOf(app, own, link.token)) === 200;
    const store = await systemStore(own.tenantId);
    const status = (expectedVersion: number, value: string) =>
      store.update(QUOTE, own.quote, { expectedVersion, values: { [STATUS]: value } });
    const grounds: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
      ['the record', () => status(1, 'hidden'), () => status(2, 'open')],
      [
        "the creator's roles",
        () => setUserRoles(own.db, actor, own.creator, []),
        () => setUserRoles(own.db, actor, own.creator, [SHARER]),
      ],
      [
        'the role',
        () =>
          publish(
            own,
            1,
            base.map((o) => (o.id === VIEWER ? role(VIEWER, 'x_viewer', {}, 'portal') : o)),
          ),
        () => publish(own, 2, base),
      ],
      ['the portal', () => setPortal(own, false), () => setPortal(own, true)],
    ];
    expect(await opens()).toBe(true);
    for (const [what, take, give] of grounds) {
      await take();
      expect(await opens(), `without ${what}`).toBe(false);
      await give();
      expect(await opens(), `${what} is back`).toBe(true);
    }
  });

  it('with portal.links off every link request is 404 and a session still answers', async () => {
    const own = await workspace();
    const link = await linkOf(own);
    const email = `off-${tag}@portal-link.test`;
    await seedPortalUser({ tenantId: own.tenantId, email });
    const session = await portalSignIn(email, own.host);
    await overrideFeatures(own.tenantId, { 'portal.links': false });
    const app = newApp();
    expect((await app.as(session, own.host).call('portal.me')).status).toBe(200);
    for (const path of pathsOf('session-or-link')) {
      const { result, sent } = await sentBy(() =>
        sendLink(app, own, { token: link.token, path, input: inputOf(own, path) }),
      );
      expect(await seenOf(result), path).toEqual(NOT_FOUND);
      expect(sent, path).toEqual([]);
    }
    expect((await app.as(session, own.host).call('portal.linkOpen')).status).toBe(404);
  });
});

describe('the header alone decides', () => {
  it("a link header with another user's cookie is a link request only", async () => {
    const app = newApp();
    const { result, sent } = await sentBy(() =>
      sendLink(app, w, { token: live.token, cookie: user.cookie }),
    );
    expect(result.status).toBe(200);
    expect(result.headers.getSetCookie()).toEqual([]);
    const { json } = (await result.json()) as { json: unknown };
    expect(json).toMatchObject({ portalUser: null, link: { id: live.id } });
    expect(JSON.stringify(json)).not.toContain(user.portalUserId);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.filter((s) => s.includes('portal_sessions'))).toEqual([]);
  });

  it('an empty, doubled or malformed header with a valid cookie is 404', async () => {
    const app = newApp();
    // The premise: the cookie alone is somebody.
    expect((await app.as(user, w.host).call('portal.me')).status).toBe(200);
    const values: string[] = ['', ' ', 'x', `${live.token}x`, `${live.token.slice(1)}=`];
    for (const token of [...values, [live.token, live.token], [live.token, '']]) {
      for (const path of ['portal.me', 'portal.records.list']) {
        const { result, sent } = await sentBy(() =>
          sendLink(app, w, { token, cookie: user.cookie, path, input: inputOf(w, path) }),
        );
        expect(await seenOf(result), JSON.stringify(token)).toEqual(NOT_FOUND);
        expect(result.headers.getSetCookie()).toEqual([]);
        expect(sent.filter((s) => s.includes('portal_sessions'))).toEqual([]);
      }
    }
  });

  it('every procedure with access session answers 401 to a link header and changes no row', async () => {
    const app = newApp();
    const paths = pathsOf('session');
    expect(paths).toContain('portal.profileSet');
    expect(paths).toContain('portal.records.create');
    await app.as(user, w.host).call('portal.me');
    const before = await tenantRows(w.tenantId);
    for (const path of paths) {
      for (const token of [live.token, newPortalToken(), '']) {
        const { result, sent } = await sentBy(() =>
          sendLink(app, w, { token, cookie: user.cookie, path, input: inputOf(w, path) }),
        );
        expect([result.status, (await errorOf(result)).code], path).toEqual([
          401,
          'UNAUTHENTICATED',
        ]);
        // Neither the session nor the link was read.
        expect(sent, path).toEqual([]);
      }
    }
    expect(await tenantRows(w.tenantId)).toEqual(before);
  });

  it("a write through the link's store never commits", async () => {
    const contexts: PortalContext[] = [];
    const app = newApp({ router: capturing(contexts) });
    expect(await statusOf(app, w, live.token)).toBe(200);
    const [context] = contexts as [PortalContext];
    const { store, schema, db } = context;
    if (!store || !schema) throw new Error('no access');
    expect(context.actor).toEqual({
      userId: live.id,
      staffId: null,
      requestId: context.requestId,
    });
    const before = await tenantRows(w.tenantId);
    const values = { [TITLE]: 'By a link' };
    // Its own policy refuses it.
    await expect(store.create(QUOTE, { values })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    // And so does the commit when no policy would: a store that asks no rule, a change of a handler.
    const unruled = (by: PortalContext['actor']) =>
      createRecordStore({ db, schema, policy: systemPolicy(), actor: by, actorOrgUnitId: null });
    const free = unruled(context.actor);
    const quote = { expectedVersion: 1 };
    await expect(free.create(QUOTE, { values })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(free.update(QUOTE, w.quote, { ...quote, values })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(free.remove(QUOTE, w.quote, quote)).rejects.toBeInstanceOf(ForbiddenError);
    const change = commitChange(db, {
      actor: context.actor,
      action: 'portal.test',
      object: { kind: 'portal_link', id: live.id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await tx.query('delete from tenant.portal_sessions where tenant_id = $1::uuid', [
          tx.tenantId,
        ]);
      },
      audit: () => ({}),
      events: () => [],
    });
    await expect(change).rejects.toBeInstanceOf(ForbiddenError);
    expect(await tenantRows(w.tenantId)).toEqual(before);
    // The control: the same create in the name of nobody in particular commits.
    const made = await unruled({ ...context.actor }).create(QUOTE, { values });
    expect(recordsIn(await tenantRows(w.tenantId))).toContain(made.id);
  });

  it('a handler that writes refuses a link whatever its meta says', async () => {
    const contexts: PortalContext[] = [];
    expect(await statusOf(newApp({ router: capturing(contexts) }), w, live.token)).toBe(200);
    const [context] = contexts as [PortalContext];
    // Everything a handler could ask for is there but the portal user.
    expect(context).toMatchObject({ portalUser: null, link: { id: live.id } });
    for (const part of ['config', 'schema', 'policy', 'store'] as const) {
      expect(context[part], part).not.toBeNull();
    }
    const before = await tenantRows(w.tenantId);
    const { records, profileSet } = portalProcedures;
    const values = { [TITLE]: 'By a link' };
    const quote = { typeId: QUOTE, id: w.quote, expectedVersion: 1 };
    const refused = { code: 'UNAUTHENTICATED' };
    await expect(
      call(records.create, { typeId: QUOTE, values }, { context }),
    ).rejects.toMatchObject(refused);
    await expect(call(records.update, { ...quote, values }, { context })).rejects.toMatchObject(
      refused,
    );
    await expect(call(records.remove, quote, { context })).rejects.toMatchObject(refused);
    await expect(call(profileSet, { name: 'A link' }, { context })).rejects.toMatchObject(refused);
    expect(await tenantRows(w.tenantId)).toEqual(before);
    // The control: called the same way, one that reads answers.
    const read = await call(records.get, { typeId: QUOTE, id: w.quote }, { context });
    expect(read?.id).toBe(w.quote);
  });

  it('a batch path is 404 with a link header', async () => {
    const app = newApp();
    for (const path of ['__batch__', 'portal.__batch__', 'portal.nothing', 'me.get']) {
      const res = await sendLink(app, w, { token: live.token, cookie: user.cookie, path });
      expect(await seenOf(res), path).toEqual(NOT_FOUND);
    }
  });
});

/** The portal's router, whose `portal.me` keeps its context first. */
function capturing(contexts: PortalContext[]): Router<never, PortalContext> {
  return portalImpl.router({
    portal: {
      ...portalProcedures,
      me: portalImpl.portal.me.handler(async ({ context }) => {
        contexts.push(context);
        return call(portalProcedures.me, undefined, { context });
      }),
    },
  }) as unknown as Router<never, PortalContext>;
}

describe('the limits of link requests', () => {
  it('a link over its own limit is 429 in observe too, and another link is served', async () => {
    const own = await workspace();
    await setLimits(own.tenantId, { 'rate.perLink': 2 });
    const [busy, other] = [await linkOf(own), await linkOf(own)];
    const app = newApp();
    const statuses: number[] = [];
    for (let i = 0; i < 3; i += 1) statuses.push(await statusOf(app, own, busy.token));
    expect(statuses).toEqual([200, 200, 429]);
    // Charged once the row is read, before anything of the access is loaded.
    const { result, sent } = await sentBy(() => sendLink(app, own, { token: busy.token }));
    expect(result.status).toBe(429);
    expect(rateHeaders(result)).toMatchObject({ limit: '2', remaining: '0' });
    expect(await errorOf(result)).toMatchObject({
      code: 'RATE_LIMITED',
      data: { scope: 'portal' },
    });
    expect(sent.map(kindOf)).toEqual(['link']);
    expect(await statusOf(app, own, other.token)).toBe(200);
  });

  it('a link request never draws on rate.portal', async () => {
    const own = await workspace();
    await setLimits(own.tenantId, { 'rate.portal': 1, 'limits.enforce': 1 });
    const { token } = await linkOf(own);
    const app = newApp();
    for (let i = 0; i < 3; i += 1) expect(await statusOf(app, own, token)).toBe(200);
  });

  it('a malformed token runs no query', async () => {
    const app = newApp();
    expect(await statusOf(app, w, live.token)).toBe(200);
    for (const token of ['', 'x', live.token.slice(1), `${live.token}, ${live.token}`]) {
      const { result, sent } = await sentBy(() => sendLink(app, w, { token }));
      expect(result.status).toBe(404);
      expect(sent).toEqual([]);
    }
    const unknown = await sentBy(() => sendLink(app, w, { token: newPortalToken() }));
    expect(unknown.sent.map(kindOf)).toEqual(['link']);
  });

  it('an empty address or tenant bucket is 429 before any query names portal_links', async () => {
    for (const key of ['rate.links', 'rate.linksTenant']) {
      const own = await workspace();
      await setLimits(own.tenantId, { [key]: 1 });
      const { token } = await linkOf(own);
      const app = newApp();
      expect(await statusOf(app, own, token), key).toBe(200);
      const { result, sent } = await sentBy(() => sendLink(app, own, { token }));
      expect(result.status, key).toBe(429);
      expect(
        sent.filter((s) => s.includes('portal_links')),
        key,
      ).toEqual([]);
    }
  });
});

describe('what an answer and a request leave behind', () => {
  it('the token is nowhere but in the header', async () => {
    const lines: string[] = [];
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, level).mockImplementation((...args) => void lines.push(inspect(args)));
    }
    const own = await workspace();
    const link = await linkOf(own);
    const unknown = newPortalToken();
    const batches: UsageItem[][] = [];
    const reports: string[] = [];
    let fails = false;
    const router = portalImpl.router({
      portal: {
        ...portalProcedures,
        me: portalImpl.portal.me.handler(async ({ context }) => {
          // An error that carries all a handler has.
          if (fails) throw Object.assign(new Error('the handler broke'), { context });
          return call(portalProcedures.me, undefined, { context });
        }),
      },
    }) as unknown as Router<never, PortalContext>;
    const app = newApp({
      router,
      usage: async (batch) => void batches.push(batch),
      reportError: (error, info) =>
        void reports.push(inspect([error, info], { depth: 6, showHidden: true })),
    });
    const answers: string[] = [];
    const statuses: number[] = [];
    const ask = async (token: string, path?: string) => {
      const res = await sendLink(app, own, { token, ...(path ? { path } : {}) });
      statuses.push(res.status);
      answers.push(inspect([...res.headers]), await res.text());
    };
    await ask(link.token);
    await ask(link.token, 'portal.linkOpen');
    await ask(unknown);
    fails = true;
    await ask(link.token);
    // One that fails outside a handler, at the statement that looks for the link.
    probe.busyAt = 'tenant.portal_links';
    await ask(link.token);
    probe.busyAt = null;
    expect(statuses).toEqual([200, 200, 404, 500, 429]);
    expect(reports).toHaveLength(1);
    const [audit] = await onTenant<{ rows: string | null }>(
      own.tenantId,
      `select string_agg(a::text, chr(10)) as rows from ${AUDIT_LOG_SOURCE} a where $1::uuid is not null`,
      [],
    );
    const [events] = await onTenant<{ rows: string | null }>(
      own.tenantId,
      `select string_agg(o::text, chr(10)) as rows from ${OUTBOX_SOURCE} o where $1::uuid is not null`,
      [],
    );
    // The premise: there are rows to look through (the setup wrote some).
    expect(audit?.rows).toBeTruthy();
    expect(events?.rows).toBeTruthy();
    const rows = Object.values(await tenantRows(own.tenantId));
    const places = { lines, reports, answers, rows, audit, events, usage: batches };
    for (const [place, held] of Object.entries(places)) {
      const text = inspect(held, { depth: 8, maxArrayLength: null, maxStringLength: null });
      for (const token of [link.token, unknown]) expect(text, place).not.toContain(token);
    }
    // Nor is its hash, outside the row of the link.
    const outside = inspect([lines, reports, answers, audit, events, batches], {
      depth: 8,
      maxStringLength: null,
    });
    for (const t of [link.token, unknown]) expect(outside).not.toContain(portalTokenHash(t));
  });

  it("a link's answers are not cached or indexed", async () => {
    const own = await workspace();
    await setLimits(own.tenantId, { 'rate.perLink': 1 });
    const { token } = await linkOf(own);
    const app = newApp();
    const answers = [
      await sendLink(app, own, { token }),
      await sendLink(app, own, { token, path: 'portal.profileSet', input: { name: 'x' } }),
      await sendLink(app, own, { token: newPortalToken() }),
      await sendLink(app, own, { token }),
    ];
    expect(answers.map((res) => res.status)).toEqual([200, 401, 404, 429]);
    for (const res of answers) {
      expect(res.headers.get('cache-control'), `${res.status}`).toBe('private, no-store');
      expect(res.headers.get('referrer-policy'), `${res.status}`).toBe('no-referrer');
      expect(res.headers.get('x-robots-tag'), `${res.status}`).toBe('noindex, nofollow');
      expect(res.headers.getSetCookie()).toEqual([]);
    }
  });

  it('a link on a tenant that is moved answers 503 TENANT_MOVING', async () => {
    const own = await workspace();
    const { token } = await linkOf(own);
    const report = vi.fn();
    const [warm, fresh] = [newApp({ reportError: report }), newApp({ reportError: report })];
    expect(await statusOf(warm, own, token)).toBe(200);
    await setHosting(own, 'restored');
    try {
      for (const app of [warm, fresh]) {
        const res = await sendLink(app, own, { token });
        expect(res.status).toBe(503);
        expect(res.headers.get('Retry-After')).toBe('30');
        expect((await errorOf(res)).code).toBe('TENANT_MOVING');
      }
    } finally {
      await setHosting(own, null);
    }
    expect(report).not.toHaveBeenCalled();
    expect(await statusOf(warm, own, token)).toBe(200);
  });

  it('a link of a tenant another region serves is answered as an unknown host, before its row is read', async () => {
    const { token } = await linkOf(w);
    const app = newApp();
    expect(await statusOf(app, w, token)).toBe(200);
    vi.stubEnv('APP_REGION', 'na');
    const misrouted = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const nobody = { ...w, host: portalHostFor(`nobody-${newId()}`) };
      for (const own of [app, newApp()]) {
        const unknown = await seenOf(await sendLink(own, nobody, { token }));
        expect(unknown).toMatchObject({ status: 404, body: NOT_FOUND.body });
        for (const path of ['portal.me', 'portal.linkOpen', 'portal.config']) {
          const { result, sent } = await sentBy(() => sendLink(own, w, { token, path }));
          expect(await seenOf(result), path).toEqual(unknown);
          expect(sent.filter((text) => text.includes('portal_links'))).toEqual([]);
        }
      }
      expect(inspect(misrouted.mock.calls)).not.toContain(token);
    } finally {
      misrouted.mockRestore();
      vi.unstubAllEnvs();
    }
    expect(await statusOf(app, w, token)).toBe(200);
  });

  it('a busy tenant answers a link 429 TENANT_BUSY, wherever its request had come', async () => {
    const report = vi.fn();
    const app = newApp({ reportError: report });
    expect(await statusOf(app, w, live.token)).toBe(200);
    for (const at of ['tenant.portal_links', 'tenant.config_state', 'select 1 from']) {
      probe.busyAt = at;
      const res = await sendLink(app, w, { token: live.token });
      expect([res.status, (await errorOf(res)).code], at).toEqual([429, 'TENANT_BUSY']);
      expect(res.headers.get('Retry-After')).toBe('2');
    }
    expect(report).not.toHaveBeenCalled();
  });
});

describe('what a request costs', () => {
  it('requests without the header cost what they did', async () => {
    const app = newApp();
    const asUser = app.as(user, w.host);
    const get = { typeId: QUOTE, id: w.quote };
    // Warm: the tenant's state, its settings and its configuration are kept.
    for (const [path, input] of [['portal.me'], ['portal.records.get', get]] as const) {
      expect((await asUser.call(path, input)).status, path).toBe(200);
    }
    // The portal user of this file stands for no record, so theirs is written for the count.
    await onTenant(
      w.tenantId,
      `update tenant.portal_users set record_type_id = $3::uuid, record_id = $4::uuid
        where tenant_id = $1::uuid and id = $2::uuid`,
      [user.portalUserId, QUOTE, w.quote],
    );
    const me = await sentBy(() => asUser.call('portal.me'));
    expect(me.result).toMatchObject({ status: 200, data: { record: { label: 'Quote 7' } } });
    expect(me.sent.map(kindOf)).toEqual(['session', 'version', 'settings', 'label']);
    const read = await sentBy(() => asUser.call('portal.records.get', get));
    expect(read.result).toMatchObject({ status: 200, data: { id: w.quote } });
    expect(read.sent.map(kindOf)).toEqual(['session', 'version', 'settings', 'record']);

    // A link: its row in place of the session, and the settings and the read of its record.
    expect(await statusOf(app, w, live.token)).toBe(200);
    const link = await sentBy(() => sendLink(app, w, { token: live.token }));
    expect(link.result.status).toBe(200);
    expect(link.sent.map(kindOf)).toEqual([
      'link',
      'version',
      'settings',
      'allowed',
      'settings',
      'label',
    ]);
    expect(link.sent.length - me.sent.length).toBeLessThanOrEqual(2);
  });
});
