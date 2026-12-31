// T20DS03a: `portalLinks.options` and `portalLinks.create` (design part 20, 2.19 to 2.21, 4.4;
// permissions.md §5.9). Each refusal with its code and path and the order they are judged in; that
// `options` names what `create` accepts and nothing else; the ends of an expiry; the ceiling
// `portal.links`; what is judged again under the lock of role assignments; and that the token is in
// the answer's address, behind `#`, and nowhere else. One tenant.
import { inspect } from 'node:util';
import type { ConfigObject, DraftOp } from '@erp/config';
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { AUDIT_LOG_SOURCE, OUTBOX_SOURCE, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PREVIEW_HEADER } from '../../src/context.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { newPortalToken, portalTokenHash } from '../../src/portal/session.ts';
import { tenantPortalUrl } from '../../src/procedures/portal-settings.ts';
import { portalApp, type TestApp, testApp } from '../../src/testing.ts';
import type { UsageItem } from '../../src/usage.ts';
import { supportSession } from '../device/support.ts';
import { callAs } from '../isolation/api.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { answer, COMPANY, crmWorkspace, DEAL, objectOf, type Workspace } from './support.ts';

vi.mock('../../src/portal/session.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/portal/session.ts')>();
  return { ...real, newPortalToken: vi.fn(real.newPortalToken) };
});
vi.mock('../../src/procedures/portal-settings.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/procedures/portal-settings.ts')>();
  return { ...real, tenantPortalUrl: vi.fn(real.tenantPortalUrl) };
});

interface Issue {
  path: string;
  code: string;
}
interface Link {
  id: string;
  typeId: string;
  recordId: string;
  label: string | null;
  roleId: string;
  pageId: string;
  paramName: string;
  note: string | null;
  expiresAt: string;
}
interface Made {
  link: Link;
  url: string;
  shownTypeIds: string[];
  leftOutTypeIds: string[];
}
interface Options {
  roles: {
    id: string;
    shownTypeIds: string[];
    leftOutTypeIds: string[];
    pages: { id: string; paramNames: string[]; home: boolean }[];
  }[];
  unusable: { id: string; name: unknown; fault: string }[];
  minHours: number;
  maxDays: number;
  portalOn: boolean;
}

// ---------- the configuration ----------

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const DEAL_NAME = objectOf('field', 'name', DEAL).id;
const DEAL_STAGE = objectOf('field', 'stage', DEAL).id;
const DEAL_COMPANY = objectOf('field', 'company', DEAL).id;
const DEAL_CONTACT = objectOf('field', 'contact', DEAL).id;
const CONTACT = objectOf('record_type', 'contact').id;

const all = { allow: true };
const eq = (field: string, name: string) => ({
  allow: true,
  when: { v: 1, root: { op: 'eq', left: { field }, right: { var: name } } },
});
const ofRecord = eq('id', 'user.portalRecord');
const own = eq('ownerId', 'user.id');
const viaCompany = { allow: true, via: [{ field: DEAL_COMPANY }] };
const noExport = { actions: { export: { allow: false } } };

const object = (kind: string, key: string, body: Record<string, unknown>): ConfigObject =>
  ({ id: newId(), kind, key, rev: 1, body }) as unknown as ConfigObject;
const role = (key: string, rules: Record<string, unknown>, more: Record<string, unknown> = {}) =>
  object('role', key, { name: { en: key }, grants: {}, rules, ...more });
const portalRole = (key: string, rules: Record<string, unknown>, homePageId?: string) =>
  role(key, rules, { audience: 'portal', ...(homePageId ? { homePageId } : {}) });
const page = (key: string, roles: ConfigObject[], params: unknown[], id = newId()) => ({
  ...object('page', key, {
    title: { en: key },
    roles: roles.map((r) => r.id),
    params,
    vars: [],
    root: { id: newId(), type: 'text', v: 1, settings: { text: { en: key } } },
  }),
  id,
});
const idParam = (name: string, required = false) => ({ name, type: 'id', required });

const HOME_ID = newId();
const both = { [COMPANY]: { read: ofRecord }, [DEAL]: { read: viaCompany } };
/** The company itself and its deals; for a deal it shows nothing. */
const SHARED = portalRole('x_p_shared', both, HOME_ID);
/** The company itself; every deal, which a link leaves out. */
const UNTIED = portalRole('x_p_untied', { [COMPANY]: { read: ofRecord }, [DEAL]: { read: all } });
/** What the holder owns: a member's own rule says as much, by a variable. */
const OWNED = portalRole('x_p_owned', { [COMPANY]: { read: own } }, HOME_ID);
const SILENT = portalRole('x_p_silent', { [COMPANY]: { read: all, ...noExport } }, HOME_ID);
const NO_PARAM = portalRole('x_p_no_param', { [COMPANY]: { read: ofRecord } });
const NO_PAGE = portalRole('x_p_no_page', { [COMPANY]: { read: ofRecord } });
const DEALS = portalRole('x_p_deals', { [DEAL]: { read: all } }, HOME_ID);
const PORTAL_ROLES = [SHARED, UNTIED, OWNED, SILENT, NO_PARAM, NO_PAGE, DEALS];

const HOME = page(
  'x_home',
  [SHARED, UNTIED, OWNED, SILENT, DEALS],
  [idParam('company', true)],
  HOME_ID,
);
const SECOND = page(
  'x_second',
  [SHARED],
  [{ name: 'text', type: 'text' }, idParam('other'), idParam('company', true)],
);
const PLAIN = page('x_plain', [SHARED, NO_PARAM], []);
const PAGES = [HOME, SECOND, PLAIN];

const SHARER = role('x_m_sharer', { [COMPANY]: { read: all }, [DEAL]: { read: all } });
const NO_EXPORT = role('x_m_no_export', {
  [COMPANY]: { read: all, ...noExport },
  [DEAL]: { read: all },
});
/** Reads deals only through their company. */
const LINK_RULE = role('x_m_link_rule', { [COMPANY]: { read: all }, [DEAL]: { read: viaCompany } });
const OWN_RULE = role('x_m_own', { [COMPANY]: { read: own, create: all } });

const seedActor = { userId: null, staffId: null, requestId: 'portal-links' };
// Role assignments are cached 30 s per process; these tests change them and read them at once.
const roles = createRoleCache({ ttlMs: 0 });
const app = testApp({ roles });
let ws: Workspace;
let company: string;
let owned: string;
let deal: string;

type Who = 'admin' | 'sharer' | 'noExport' | 'linkRule' | 'own';
const memberOf = (who: Who) =>
  ({
    admin: ws.members.admin,
    sharer: ws.members.sales,
    noExport: ws.members.viewer,
    linkRule: ws.members.limited,
    own: ws.mover,
  })[who];
const call = <T>(who: Who, path: string, input: unknown, by: TestApp = app) =>
  answer<T>(by.as(memberOf(who).session, ws.host).call(path, input));
const issuesOf = (data: unknown): Issue[] | undefined =>
  (data as { data?: { issues?: Issue[] } }).data?.issues;
const codeOf = (data: unknown) => (data as { code?: string }).code;
const assign = (who: Who, given: ConfigObject[]) =>
  setUserRoles(
    ws.db,
    seedActor,
    memberOf(who).userId,
    given.map((r) => r.id),
  );

const [HOUR, DAY] = [3_600_000, 86_400_000];
const ahead = (ms: number) => new Date(Date.now() + ms).toISOString();
/** A valid call: the company through the role of the company and its deals. */
const valid = (more: Record<string, unknown> = {}) => ({
  typeId: COMPANY,
  recordId: company,
  roleId: SHARED.id,
  expiresAt: ahead(DAY),
  ...more,
});
const create = (who: Who, more: Record<string, unknown> = {}, by = app) =>
  call<Made>(who, 'portalLinks.create', valid(more), by);
async function made(who: Who, more: Record<string, unknown> = {}, by = app): Promise<Made> {
  const res = await create(who, more, by);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}
async function options(who: Who, more: Record<string, unknown> = {}, by = app): Promise<Options> {
  const input = { typeId: COMPANY, recordId: company, ...more };
  const res = await call<Options>(who, 'portalLinks.options', input, by);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

// ---------- the rows ----------

/** Runs `sql` as the table owner inside the tenant's database, the tenant set. */
async function rowsOf<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = (await c.query(sql, params)) as T[];
    await c.query('commit');
    return rows;
  });
}
/** Everything a create leaves: the links, the audit rows and the events, counted. */
const written = async () =>
  (
    await rowsOf<{ links: number; audit: number; events: number }>(
      `select (select count(*)::int from tenant.portal_links) as links,
              (select count(*)::int from ${AUDIT_LOG_SOURCE} a) as audit,
              (select count(*)::int from ${OUTBOX_SOURCE} o) as events`,
    )
  )[0];
/** Every audit row, event and link of the tenant as text. */
const everyRow = async () => {
  const text = async (from: string) =>
    (await rowsOf<{ row: string }>(`select to_jsonb(x)::text as row from ${from} x`))
      .map((r) => r.row)
      .join('\n');
  return {
    audit: await text(AUDIT_LOG_SOURCE),
    outbox: await text(OUTBOX_SOURCE),
    links: await text('tenant.portal_links'),
  };
};
const noLinks = () => rowsOf('delete from tenant.portal_links');

/** The call is refused with this one issue and writes nothing. */
async function refused(
  who: Who,
  more: Record<string, unknown>,
  path: string,
  code: string,
  by = app,
): Promise<void> {
  const before = await written();
  const res = await create(who, more, by);
  expect([res.status, issuesOf(res.data)], JSON.stringify(res.data)).toEqual([
    422,
    [{ path, code }],
  ]);
  expect(await written()).toEqual(before);
}

/** The features and the limits of the tenant; an app made after it reads them. */
async function override(
  limits: Record<string, number> = {},
  features: Record<string, boolean> = {},
): Promise<TestApp> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, features, limits)
       values ($1::uuid, $2::jsonb, $3::jsonb)
       on conflict (tenant_id) do update
         set features = excluded.features, limits = excluded.limits`,
      [
        ws.tenantId,
        JSON.stringify({ portal: true, 'portal.links': true, ...features }),
        JSON.stringify(limits),
      ],
    ),
  );
  return testApp({ roles });
}
const setPortal = (enabled: boolean) =>
  rowsOf(
    `insert into tenant.portal_settings (tenant_id, enabled) values ($1::uuid, $2)
     on conflict (tenant_id) do update set enabled = excluded.enabled`,
    [ws.tenantId, enabled],
  );

/** Publishes these operations; written by the setup, so no publisher is judged. */
async function publishOps(...ops: unknown[]): Promise<void> {
  const draft = await getDraft(ws.db);
  const view = await applyDraftOps(ws.db, seedActor, {
    expectedRev: draft?.rev ?? 0,
    ops: ops as DraftOp[],
  });
  await publish(ws.db, seedActor, { baseVersion: view.baseVersion, expectedRev: view.rev });
}

/** How many transactions wait for the advisory lock of this tenant that `c` holds. */
const WAITING = `select count(*)::int as n from pg_locks w join pg_locks h
  on h.locktype = 'advisory' and h.granted and h.pid = pg_backend_pid()
  and (w.database, w.classid, w.objid, w.objsubid) = (h.database, h.classid, h.objid, h.objsubid)
  where w.locktype = 'advisory' and not w.granted`;

/**
 * Holds a lock of the tenant until every call waits for it, then runs `meanwhile` and lets go: what
 * the calls read before the lock is then older than what they judge by.
 */
async function underLock<T>(
  lock: 'tenant.user_roles' | 'tenant.portal_links',
  calls: (() => Promise<T>)[],
  meanwhile: (c: SqlRunner) => Promise<unknown>,
): Promise<T[]> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    await c.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
      `${lock}:${ws.tenantId}`,
    ]);
    const running = calls.map((run) => run());
    await vi.waitFor(
      async () => {
        const [row] = await c.query<{ n: number }>(WAITING);
        expect(Number(row?.n)).toBe(calls.length);
      },
      { timeout: 10_000, interval: 20 },
    );
    await meanwhile(c);
    await c.query('commit');
    return Promise.all(running);
  });
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', [
    ...PORTAL_ROLES,
    ...PAGES,
    ...[SHARER, NO_EXPORT, LINK_RULE, OWN_RULE],
  ]);
  await assign('sharer', [SHARER]);
  await assign('noExport', [NO_EXPORT]);
  await assign('linkRule', [LINK_RULE]);
  await assign('own', [OWN_RULE]);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      'insert into platform.features (key) select unnest($1::text[]) on conflict do nothing',
      [['portal', 'portal.links']],
    ),
  );
  await override();
  await setPortal(true);
  const record = async (who: Who, typeId: string, values: Record<string, unknown>) => {
    const res = await call<{ id: string }>(who, 'records.create', { typeId, values });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data.id;
  };
  company = await record('admin', COMPANY, { [COMPANY_NAME]: 'Shared company' });
  owned = await record('own', COMPANY, { [COMPANY_NAME]: 'Owned company' });
  deal = await record('admin', DEAL, {
    [DEAL_NAME]: 'Its deal',
    [DEAL_STAGE]: 'lead',
    [DEAL_COMPANY]: company,
  });
}, 60_000);
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(removeSupportStaff);
afterAll(async () => {
  await purgeTenant(ws.tenantId);
});

describe('a link that is made', () => {
  it('answers the row with its names, the address, and what else it shows; one audit row and one event per create', async () => {
    await noLinks();
    const before = await written();
    const expiresAt = ahead(5 * DAY);
    const { link, url, ...shown } = await made('sharer', { expiresAt, note: '  For the buyer ' });
    expect(link).toEqual({
      id: expect.any(String),
      typeId: COMPANY,
      recordId: company,
      label: 'Shared company',
      roleId: SHARED.id,
      roleName: { en: 'x_p_shared' },
      pageId: HOME.id,
      pageTitle: { en: 'x_home' },
      paramName: 'company',
      note: 'For the buyer',
      expiresAt,
      revokedAt: null,
      createdBy: memberOf('sharer').userId,
      createdAt: expect.any(String),
      state: 'active',
      suspendedBy: null,
    });
    expect(shown).toEqual({ shownTypeIds: [DEAL], leftOutTypeIds: [] });
    expect(await written()).toEqual({
      links: 1,
      audit: (before?.audit ?? 0) + 1,
      events: (before?.events ?? 0) + 1,
    });
    const [audit] = await rowsOf(
      `select action, object_kind, object_id::text as object_id, actor_user_id::text as actor, detail
         from ${AUDIT_LOG_SOURCE} a where object_id::text = $1`,
      [link.id],
    );
    expect(audit).toEqual({
      action: 'portal.link.create',
      object_kind: 'portal_link',
      object_id: link.id,
      actor: memberOf('sharer').userId,
      detail: {
        linkId: link.id,
        typeId: COMPANY,
        recordId: company,
        roleId: SHARED.id,
        pageId: HOME.id,
        expiresAt,
      },
    });
    const events = await rowsOf(
      `select topic, payload from ${OUTBOX_SOURCE} o where payload ->> 'linkId' = $1`,
      [link.id],
    );
    expect(events).toEqual([{ topic: 'portal.link.created', payload: { linkId: link.id } }]);
    expect(url).toContain('#');
  });

  it('the address carries the token in its fragment only', async () => {
    const { link, url } = await made('sharer');
    const address = new URL(url);
    expect(address.origin).toBe(`https://${portalHostFor(ws.host.split('.')[0] as string)}`);
    expect([address.pathname, address.search]).toEqual(['/l', '']);
    const token = address.hash.slice(1);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.split(token)).toHaveLength(2);
    expect(JSON.stringify(link)).not.toContain(token);
    const [row] = await rowsOf('select token_hash from tenant.portal_links where id = $1::uuid', [
      link.id,
    ]);
    expect(row).toEqual({ token_hash: portalTokenHash(token) });
  });

  it('takes the page and the parameter that are named, else the home page and the first required one', async () => {
    const second = await made('sharer', { pageId: SECOND.id });
    expect(second.link).toMatchObject({ pageId: SECOND.id, paramName: 'company' });
    const other = await made('sharer', { pageId: SECOND.id, paramName: 'other' });
    expect(other.link.paramName).toBe('other');
  });

  it('a role that reads untied types is not refused: the link leaves them out', async () => {
    const { shownTypeIds, leftOutTypeIds } = await made('sharer', {
      roleId: UNTIED.id,
      pageId: HOME.id,
    });
    expect({ shownTypeIds, leftOutTypeIds }).toEqual({ shownTypeIds: [], leftOutTypeIds: [DEAL] });
  });

  it('a note: empty is null, 200 characters are taken, 201 are too_long', async () => {
    expect((await made('sharer', { note: '   ' })).link.note).toBeNull();
    expect((await made('sharer')).link.note).toBeNull();
    // Characters, not UTF-16 units.
    const longest = '\u{1F600}'.repeat(200);
    expect((await made('sharer', { note: ` ${longest} ` })).link.note).toBe(longest);
    await refused('sharer', { note: 'x'.repeat(201) }, 'note', 'too_long');
  });

  it('a NUL and half a surrogate pair in the note are invalid', async () => {
    for (const note of ['a\u0000b', 'half \ud83d', '\udc00 half']) {
      await refused('sharer', { note }, 'note', 'invalid');
    }
  });
});

describe('what refuses a link', () => {
  it('a support session and a preview make no link', async () => {
    const before = await written();
    const { userId, session } = memberOf('admin');
    // The premise: this member makes the link in a session of their own.
    const input = valid();
    const support = await supportSession(app, userId, ws);
    for (const [cookie, headers] of [
      [support.cookie, {}],
      [session.cookie, { [PREVIEW_HEADER]: '1' }],
      [session.cookie, { [PREVIEW_HEADER]: 'live' }],
      // Not honoured for a member without a grant of the configuration, and refused all the same.
      [memberOf('sharer').session.cookie, { [PREVIEW_HEADER]: '1' }],
    ] as const) {
      const res = await callAs(
        app,
        { host: ws.host, cookie, headers },
        'portalLinks.create',
        input,
      );
      expect([res.status, codeOf(res.data)], JSON.stringify(res.data)).toEqual([403, 'FORBIDDEN']);
    }
    expect(await written()).toMatchObject({ links: before?.links });
    await made('admin');
  });

  it('without the feature portal.links, or without portal, both procedures are NOT_FOUND', async () => {
    try {
      for (const off of ['portal', 'portal.links']) {
        const by = await override({}, { [off]: false });
        for (const path of ['portalLinks.create', 'portalLinks.options']) {
          const res = await call('sharer', path, valid(), by);
          expect([res.status, codeOf(res.data)], `${path} without ${off}`).toEqual([
            404,
            'NOT_FOUND',
          ]);
        }
      }
    } finally {
      await override();
    }
  });

  it('portal_off: the portal is switched off, or no portal domain is configured', async () => {
    try {
      await setPortal(false);
      await refused('sharer', {}, 'portal', 'portal_off');
      expect((await options('sharer')).portalOn).toBe(false);
      await rowsOf('delete from tenant.portal_settings');
      await refused('sharer', {}, 'portal', 'portal_off');
    } finally {
      await setPortal(true);
    }
    vi.mocked(tenantPortalUrl).mockResolvedValueOnce('');
    await refused('sharer', {}, 'portal', 'portal_off');
    vi.mocked(tenantPortalUrl).mockResolvedValueOnce('');
    expect((await options('sharer')).portalOn).toBe(false);
    expect((await options('sharer')).portalOn).toBe(true);
  });

  it('unknown_record: no record, another type, no id, a type nobody has, a record the member cannot read', async () => {
    for (const more of [
      { recordId: newId() },
      { recordId: deal },
      { recordId: 'x' },
      { recordId: company.toUpperCase() },
      { typeId: newId() },
      { typeId: '__proto__' },
    ]) {
      await refused('admin', more, 'recordId', 'unknown_record');
    }
    await refused('own', {}, 'recordId', 'unknown_record');
    await refused('own', { typeId: DEAL, recordId: deal }, 'recordId', 'unknown_record');
  });

  it('a creator without export makes no link through a role that refuses export', async () => {
    const before = await written();
    for (const roleId of [SILENT.id, SHARED.id]) {
      const res = await create('noExport', { roleId });
      expect([res.status, codeOf(res.data)]).toEqual([403, 'FORBIDDEN']);
    }
    expect(await written()).toEqual(before);
    expect((await made('sharer', { roleId: SILENT.id })).link.roleId).toBe(SILENT.id);
  });

  it('not_portal_role: a member role, an unknown one; role_cannot_read: no rule of the type', async () => {
    for (const roleId of [SHARER.id, newId(), 'nonsense', SHARED.id.toUpperCase()]) {
      await refused('admin', { roleId }, 'roleId', 'not_portal_role');
    }
    await refused('admin', { roleId: DEALS.id }, 'roleId', 'role_cannot_read');
  });

  it('a role with a rule the member holds only through a variable or a link rule is exceeds_own_rights', async () => {
    await refused('own', { recordId: owned, roleId: OWNED.id }, 'roleId', 'exceeds_own_rights');
    await refused('linkRule', {}, 'roleId', 'exceeds_own_rights');
  });

  it('a role that cannot read this record through a link is role_cannot_read', async () => {
    // It reads a deal through its company; for the link the company would have to be the deal.
    const ofDeal = { typeId: DEAL, recordId: deal, pageId: HOME.id };
    await refused('admin', ofDeal, 'roleId', 'role_cannot_read');
    expect((await made('admin', { ...ofDeal, roleId: DEALS.id })).link.recordId).toBe(deal);
    // One that reads what its holder owns: nobody owns a record as a link.
    await refused('admin', { recordId: owned, roleId: OWNED.id }, 'roleId', 'role_cannot_read');
  });

  it('unknown_page and page_has_no_record_param', async () => {
    for (const [more, path, code] of [
      [{ roleId: NO_PAGE.id }, 'pageId', 'unknown_page'],
      [{ pageId: newId() }, 'pageId', 'unknown_page'],
      [{ roleId: UNTIED.id, pageId: SECOND.id }, 'pageId', 'unknown_page'],
      [{ pageId: PLAIN.id }, 'paramName', 'page_has_no_record_param'],
      [{ pageId: SECOND.id, paramName: 'text' }, 'paramName', 'page_has_no_record_param'],
      [{ paramName: 'other' }, 'paramName', 'page_has_no_record_param'],
    ] as const) {
      await refused('admin', more, path, code);
    }
  });

  it('the checks answer in their order, one at a time', async () => {
    const ceiling = await override({ 'portal.links': 1, 'limits.enforce': 1 });
    try {
      await noLinks();
      await made('sharer', {}, ceiling);
      const issue = async (who: Who, input: Record<string, unknown>) => {
        const res = await create(who, input, ceiling);
        return issuesOf(res.data)?.map((i) => i.code) ?? codeOf(res.data);
      };
      // Everything is wrong at first; each step mends the first thing.
      const bad = {
        recordId: newId(),
        roleId: NO_EXPORT.id,
        pageId: newId(),
        expiresAt: ahead(0),
        note: '\u0000',
      };
      await setPortal(false);
      const asSupport = { host: ws.host, cookie: memberOf('sharer').session.cookie };
      const previewed = await callAs(
        ceiling,
        { ...asSupport, headers: { [PREVIEW_HEADER]: '1' } },
        'portalLinks.create',
        valid(bad),
      );
      expect(codeOf(previewed.data)).toBe('FORBIDDEN');
      expect(await issue('noExport', bad)).toEqual(['portal_off']);
      await setPortal(true);
      expect(await issue('noExport', bad)).toEqual(['unknown_record']);
      const known = { ...bad, recordId: company };
      expect(await issue('noExport', known)).toBe('FORBIDDEN');
      expect(await issue('linkRule', known)).toEqual(['not_portal_role']);
      expect(await issue('linkRule', { ...known, roleId: DEALS.id })).toEqual(['role_cannot_read']);
      const usable = { ...known, roleId: SHARED.id };
      expect(await issue('linkRule', usable)).toEqual(['exceeds_own_rights']);
      expect(await issue('sharer', usable)).toEqual(['unknown_page']);
      // The page is judged before the record is read through the role.
      const ofDeal = { ...usable, typeId: DEAL, recordId: deal };
      expect(await issue('sharer', { ...ofDeal, pageId: PLAIN.id })).toEqual([
        'page_has_no_record_param',
      ]);
      expect(await issue('sharer', { ...ofDeal, pageId: HOME.id })).toEqual(['role_cannot_read']);
      const paged = { ...usable, pageId: HOME.id };
      expect(await issue('sharer', paged)).toEqual(['expiry_out_of_range']);
      const timed = { ...paged, expiresAt: ahead(DAY) };
      expect(await issue('sharer', timed)).toEqual(['invalid']);
      expect(await issue('sharer', { ...timed, note: 'fine' })).toBe('QUOTA_EXCEEDED');
    } finally {
      await setPortal(true);
      await override();
    }
  });
});

describe('the end of a link', () => {
  it('1 hour and the longest day are allowed as a client a second off sends them, a minute outside is refused', async () => {
    const SECOND_MS = 1000;
    for (const ms of [HOUR - SECOND_MS, HOUR, 90 * DAY, 90 * DAY + SECOND_MS]) {
      await made('sharer', { expiresAt: ahead(ms) });
    }
    for (const ms of [HOUR - 60 * SECOND_MS, 90 * DAY + 60 * SECOND_MS, 0, -DAY, 40_000 * DAY]) {
      await refused('sharer', { expiresAt: ahead(ms) }, 'expiresAt', 'expiry_out_of_range');
    }
  });

  it('portal.linkMaxDays 7 is obeyed, and told by options', async () => {
    const by = await override({ 'portal.linkMaxDays': 7 });
    try {
      await made('sharer', { expiresAt: ahead(7 * DAY) }, by);
      const over = { expiresAt: ahead(7 * DAY + 60_000) };
      await refused('sharer', over, 'expiresAt', 'expiry_out_of_range', by);
      expect(await options('sharer', {}, by)).toMatchObject({ minHours: 1, maxDays: 7 });
      // 0 counts, as in every limit: no new link.
      const none = await override({ 'portal.linkMaxDays': 0 });
      await refused('sharer', { expiresAt: ahead(HOUR) }, 'expiresAt', 'expiry_out_of_range', none);
      expect(await options('sharer', {}, none)).toMatchObject({ minHours: 1, maxDays: 0 });
    } finally {
      await override();
    }
    expect(await options('sharer')).toMatchObject({ minHours: 1, maxDays: 90 });
  });
});

describe('the ceiling portal.links', () => {
  it('two creates at once at a ceiling of 1, enforced, leave one link', async () => {
    const by = await override({ 'portal.links': 1, 'limits.enforce': 1 });
    try {
      await noLinks();
      const before = await written();
      const both = await Promise.all([create('sharer', {}, by), create('admin', {}, by)]);
      expect(both.map((r) => r.status).sort()).toEqual([200, 402]);
      expect(both.find((r) => r.status === 402)?.data).toMatchObject({
        code: 'QUOTA_EXCEEDED',
        data: { key: 'portal.links', used: 1, limit: 1 },
      });
      expect(await written()).toEqual({
        links: 1,
        audit: (before?.audit ?? 0) + 1,
        events: (before?.events ?? 0) + 1,
      });
    } finally {
      await override();
    }
  });

  it('the links are counted under a lock of the tenant: a create waits for one that is not done', async () => {
    const by = await override({ 'portal.links': 1, 'limits.enforce': 1 });
    try {
      await noLinks();
      const results = await underLock(
        'tenant.portal_links',
        [() => create('sharer', {}, by)],
        (c) =>
          c.query(
            `insert into tenant.portal_links
             (tenant_id, id, token_hash, record_type_id, record_id, role_id, page_id, param_name,
              expires_at, created_by)
           select $1::uuid, $2::uuid, 'other', $2::uuid, $2::uuid, $2::uuid, $2::uuid, 'id',
                  now() + interval '1 day', $2::uuid`,
            [ws.tenantId, newId()],
          ),
      );
      expect(results.map((r) => r.status)).toEqual([402]);
      expect((await written())?.links).toBe(1);
    } finally {
      await override();
    }
  });

  it('a revoked and an expired link make room', async () => {
    const by = await override({ 'portal.links': 1, 'limits.enforce': 1 });
    try {
      for (const end of ['revoked_at = now()', "expires_at = now() - interval '1 second'"]) {
        await noLinks();
        await made('sharer', {}, by);
        expect((await create('sharer', {}, by)).status).toBe(402);
        await rowsOf(`update tenant.portal_links set ${end}`);
        await made('sharer', {}, by);
      }
    } finally {
      await override();
    }
  });

  it('observed, it counts over.portal.links once and lets the link through', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await override({ 'portal.links': 1, 'limits.enforce': 0 });
    try {
      await noLinks();
      const items: UsageItem[] = [];
      const by = testApp({
        roles,
        usage: async (batch) => {
          items.push(...batch);
        },
      });
      const overs = () => items.filter((i) => i.metric === 'over.portal.links');
      await made('sharer', {}, by);
      expect(overs()).toEqual([]);
      await made('sharer', {}, by);
      expect(overs()).toEqual([expect.objectContaining({ tenantId: ws.tenantId, value: 1 })]);
      expect((await written())?.links).toBe(2);
    } finally {
      await override();
    }
  });
});

describe('what is judged again under the lock of role assignments', () => {
  it('a role taken away between the check and the write makes no link', async () => {
    await noLinks();
    const before = await written();
    try {
      const [res] = await underLock('tenant.user_roles', [() => create('sharer')], (c) =>
        c.query('delete from tenant.user_roles where tenant_id = $1::uuid and user_id = $2::uuid', [
          ws.tenantId,
          memberOf('sharer').userId,
        ]),
      );
      expect([res?.status, issuesOf(res?.data)]).toEqual([
        422,
        [{ path: 'roleId', code: 'exceeds_own_rights' }],
      ]);
      expect(await written()).toEqual(before);
    } finally {
      await assign('sharer', [SHARER]);
    }
  });

  it('a publish between the checks and the write leaves no link that cannot open', async () => {
    const late = portalRole('x_p_late', { [COMPANY]: { read: ofRecord } });
    const latePage = page('x_late', [late], [idParam('company', true)]);
    const added = ({ id, kind, key, body }: ConfigObject) => ({
      op: 'add',
      object: { id, kind, key, body },
    });
    await publishOps(added(late), added(latePage));
    const more = { roleId: late.id, pageId: latePage.id };
    const raced = async (...ops: unknown[]) => {
      const links = (await written())?.links;
      const [res] = await underLock('tenant.user_roles', [() => create('sharer', more)], () =>
        publishOps(...ops),
      );
      const left = ((await written())?.links ?? 0) - (links ?? 0);
      return [res?.status, issuesOf(res?.data)?.[0]?.code, left];
    };
    const paged = (body: object) => ({
      op: 'update',
      id: latePage.id,
      body: { ...latePage.body, ...body },
    });
    const ruled = (rules: object) => ({
      op: 'update',
      id: late.id,
      body: { ...late.body, rules },
    });

    // A publish that takes nothing from the link: it is judged again and made.
    expect(await raced(paged({ title: { en: 'Renamed' } }))).toEqual([200, undefined, 1]);
    expect(await raced(paged({ params: [idParam('renamed', true)] }))).toEqual([200, undefined, 1]);
    const [newest] = await rowsOf(
      'select param_name from tenant.portal_links where role_id = $1::uuid order by id desc limit 1',
      [late.id],
    );
    expect(newest).toEqual({ param_name: 'renamed' });
    expect(await raced(paged({ params: [] }))).toEqual([422, 'page_has_no_record_param', 0]);
    await publishOps(paged({}));
    expect(await raced(ruled({ [DEAL]: { read: all } }))).toEqual([422, 'role_cannot_read', 0]);
    await publishOps(ruled({ [COMPANY]: { read: ofRecord } }));
    expect(await raced(ruled({ [COMPANY]: { read: ofRecord, delete: all } }))).toEqual([
      422,
      'exceeds_own_rights',
      0,
    ]);
    await publishOps(ruled({ [COMPANY]: { read: ofRecord } }));
    expect(await raced({ op: 'remove', id: latePage.id }, { op: 'remove', id: late.id })).toEqual([
      422,
      'not_portal_role',
      0,
    ]);
  });
});

describe('the secret', () => {
  it('neither the token nor its hash is in the audit row, the outbox, a log or an error report', async () => {
    const said: unknown[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => {
        said.push(args);
      });
    }
    const reported: unknown[] = [];
    const by = testApp({
      roles,
      reportError: (error, info) => {
        reported.push(error, info);
      },
    });
    await noLinks();
    vi.mocked(newPortalToken).mockClear();
    const note = 'a note nobody else reads';
    const good = await made('sharer', { note }, by);
    const token = new URL(good.url).hash.slice(1);

    const late = await create('sharer', { note, expiresAt: ahead(0) }, by);
    expect(late.status).toBe(422);
    // A write that throws: PostgreSQL refuses the second row of one token and quotes its hash.
    vi.mocked(newPortalToken).mockReturnValueOnce(token);
    const thrown = await create('sharer', { note }, by);
    expect(thrown.status).toBe(500);
    expect(reported.length).toBeGreaterThan(0);

    const tokens = vi.mocked(newPortalToken).mock.results.map((r) => r.value as string);
    expect(tokens).toHaveLength(3);
    const secrets = [...tokens, ...tokens.map(portalTokenHash), '/l#', note];
    const rows = await everyRow();
    const seen = {
      audit: rows.audit,
      outbox: rows.outbox,
      console: inspect(said, { depth: 12, showHidden: true }),
      reports: inspect(reported, { depth: 12, showHidden: true }),
      refused: JSON.stringify([late.data, thrown.data]),
    };
    for (const [where, text] of Object.entries(seen)) {
      expect(
        secrets.filter((secret) => text.includes(secret)),
        where,
      ).toEqual([]);
    }
    // The table holds the hash only, of the one link that was made.
    expect((await written())?.links).toBe(1);
    expect(rows.links).toContain(portalTokenHash(token));
    expect(tokens.filter((t) => rows.links.includes(t))).toEqual([]);
  });
});

describe('portalLinks.options', () => {
  it.each([
    ['admin', 'the company'],
    ['sharer', 'the company'],
    ['linkRule', 'the company'],
    ['own', 'the owned company'],
    ['sharer', 'the deal'],
  ] as const)('options names what create accepts and nothing else (%s, %s)', async (who, what) => {
    const target = {
      'the company': { typeId: COMPANY, recordId: company },
      'the owned company': { typeId: COMPANY, recordId: owned },
      'the deal': { typeId: DEAL, recordId: deal },
    }[what];
    const told = await options(who, target);
    const named = told.roles.flatMap((r) =>
      r.pages.flatMap((p) => [
        ...p.paramNames.map((name) => [r.id, p.id, name].join()),
        ...(p.home ? [`${r.id},home`] : []),
      ]),
    );
    const tries: { pageId?: string; paramName?: string }[] = [
      {},
      { pageId: HOME.id, paramName: 'company' },
      ...['company', 'other', 'text'].map((paramName) => ({ pageId: SECOND.id, paramName })),
      { pageId: PLAIN.id, paramName: 'company' },
    ];
    const accepted: string[] = [];
    const faults = new Map<string, Set<unknown>>();
    for (const { id: roleId } of [...PORTAL_ROLES, SHARER]) {
      const codes = new Set<unknown>();
      faults.set(roleId, codes);
      for (const { pageId, paramName } of tries) {
        const res = await create(who, { ...target, roleId, pageId, paramName });
        if (res.status !== 200) codes.add(issuesOf(res.data)?.[0]?.code);
        else accepted.push(pageId ? [roleId, pageId, paramName].join() : `${roleId},home`);
      }
    }
    expect(named.sort()).toEqual(accepted.sort());
    for (const { id, fault } of told.unusable) expect(faults.get(id)).toContain(fault);
  });

  it('options says why a role cannot be used and what a link shows besides its record', async () => {
    const mine = await options('sharer');
    const [shared, untied] = [SHARED, UNTIED].map((r) => mine.roles.find((x) => x.id === r.id));
    expect(shared).toEqual({
      id: SHARED.id,
      name: { en: 'x_p_shared' },
      shownTypeIds: [DEAL],
      leftOutTypeIds: [],
      pages: expect.arrayContaining([
        { id: HOME.id, title: { en: 'x_home' }, paramNames: ['company'], home: true },
        { id: SECOND.id, title: { en: 'x_second' }, paramNames: ['other', 'company'], home: false },
      ]),
    });
    expect(shared?.pages).toHaveLength(2);
    expect(untied).toMatchObject({ shownTypeIds: [], leftOutTypeIds: [DEAL] });

    const faults = (told: Options) => told.unusable.map(({ id, fault }) => [id, fault]).sort();
    // A role that reads the type and that `create` refuses is named with its reason; one that does
    // not read the type (DEALS) and a member role are in neither list.
    expect(faults(mine)).toEqual(
      [
        [OWNED.id, 'role_cannot_read'],
        [NO_PARAM.id, 'page_has_no_record_param'],
        [NO_PAGE.id, 'unknown_page'],
      ].sort(),
    );
    const listed = [...mine.roles, ...mine.unusable].map((r) => r.id);
    expect(listed).not.toContain(DEALS.id);
    expect(listed).not.toContain(SHARER.id);

    // The most common reason: a member limited to their own records.
    const limited = await options('own', { recordId: owned });
    expect(limited.roles).toEqual([]);
    expect(new Set(limited.unusable.map((r) => r.fault))).toEqual(new Set(['exceeds_own_rights']));
    // A role that reads the type and not this record.
    const ofDeal = await options('admin', { typeId: DEAL, recordId: deal });
    expect(faults(ofDeal)).toContainEqual([SHARED.id, 'role_cannot_read']);
    expect(ofDeal.roles.map((r) => r.id)).toEqual(expect.arrayContaining([DEALS.id, UNTIED.id]));
  });

  it('options refuses a record the caller cannot read or export', async () => {
    const ask = (who: Who, more: Record<string, unknown>) =>
      call(who, 'portalLinks.options', {
        typeId: COMPANY,
        recordId: company,
        ...more,
      });
    for (const [who, more] of [
      ['admin', { recordId: newId() }],
      ['admin', { typeId: newId() }],
      ['own', {}],
    ] as const) {
      const res = await ask(who, more);
      expect([res.status, issuesOf(res.data)]).toEqual([
        422,
        [{ path: 'recordId', code: 'unknown_record' }],
      ]);
    }
    const res = await ask('noExport', {});
    expect([res.status, codeOf(res.data)]).toEqual([403, 'FORBIDDEN']);
  });
});

describe('T20D attacks 6 and 8: making and listing links', () => {
  interface Listed {
    links: { id: string; note: string | null; state: string; suspendedBy: string | null }[];
    nextCursor: string | null;
  }
  const list = async (who: Who, input: Record<string, unknown> = {}) => {
    const res = await call<Listed>(who, 'portalLinks.list', input);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data;
  };
  const tokenOf = ({ url }: Made) => url.slice(url.indexOf('#') + 1);
  /** What the link answers at the portal of the workspace, asked of an app of its own. */
  const opened = async ({ url }: Made) =>
    (
      await portalApp()
        .asLink(tokenOf({ url } as Made), new URL(url).host)
        .call('portal.me')
    ).status;

  it('T20D attack 6: a portal switched off while a link is made leaves it suspended, and it opens nothing until the portal is on', async () => {
    await noLinks();
    let result: Made | undefined;
    try {
      const [res] = await underLock('tenant.user_roles', [() => create('sharer')], () =>
        setPortal(false),
      );
      expect(res?.status, JSON.stringify(res?.data)).toBe(200);
      result = res?.data as Made;
      expect((await list('sharer')).links).toMatchObject([
        { id: result.link.id, state: 'suspended', suspendedBy: 'portal_off' },
      ]);
      expect(await opened(result)).toBe(404);
    } finally {
      await setPortal(true);
    }
    expect((await list('sharer')).links).toMatchObject([{ state: 'active', suspendedBy: null }]);
    expect(await opened(result as Made)).toBe(200);
  });

  it('T20D attack 6: markup is text, and 10,000 characters are refused in every field', async () => {
    await noLinks();
    const markup = '<img src=x onerror=alert(1)>"\'--';
    const { link } = await made('sharer', { note: markup });
    expect(link.note).toBe(markup);
    expect((await list('sharer')).links.map((l) => l.note)).toEqual([markup]);
    await refused('sharer', { paramName: markup }, 'paramName', 'page_has_no_record_param');
    await refused('sharer', { pageId: markup }, 'pageId', 'unknown_page');
    await refused('sharer', { roleId: markup }, 'roleId', 'not_portal_role');
    await refused('sharer', { recordId: markup }, 'recordId', 'unknown_record');
    await refused('sharer', { typeId: markup }, 'recordId', 'unknown_record');
    const before = await written();
    const long = 'x'.repeat(10_000);
    for (const key of [
      'typeId',
      'recordId',
      'roleId',
      'pageId',
      'paramName',
      'note',
      'expiresAt',
    ]) {
      const res = await create('sharer', { [key]: long });
      expect([400, 422], `${key} ${res.status}`).toContain(res.status);
      expect(JSON.stringify(res.data).length, key).toBeLessThan(2_000);
    }
    expect(await written()).toEqual(before);
  });

  it('T20D attack 3: a role whose rule is at the very bound is told as one that cannot read, and makes no link', async () => {
    // The other way round (review of T20DS05): 20,000 parameters are within the store's bound, and
    // the record a link joins to the rule is one more. The store refuses the link's rule whole, so
    // the role is no choice and a create through it is refused as `role_cannot_read`, never an error
    // of the server and never a link.
    const named = (count: number) => ({
      allow: true,
      when: {
        v: 1,
        root: {
          op: 'or',
          args: Array.from({ length: Math.ceil(count / 200) }, (_, n) => ({
            op: 'in',
            left: { field: COMPANY_NAME },
            right: Array.from({ length: Math.min(200, count - n * 200) }, (_, i) => ({
              value: n + i === 0 ? 'Shared company' : `company ${n * 200 + i}`,
            })),
          })),
        },
      },
    });
    const edge = portalRole('x_p_edge', { [COMPANY]: { read: named(20_000) } });
    const under = portalRole('x_p_under', { [COMPANY]: { read: named(19_999) } });
    const its = page('x_edge', [edge, under], [idParam('company', true)]);
    await publishOps(
      ...[edge, under, its].map(({ id, kind, key, body }) => ({
        op: 'add',
        object: { id, kind, key, body },
      })),
    );
    try {
      const told = await options('admin');
      expect(told.unusable.find((r) => r.id === edge.id)).toMatchObject({
        fault: 'role_cannot_read',
      });
      expect(told.roles.some((r) => r.id === edge.id)).toBe(false);
      await refused('admin', { roleId: edge.id, pageId: its.id }, 'roleId', 'role_cannot_read');
      // The control: one parameter fewer, and the same role is a choice and makes a link.
      expect(told.roles.some((r) => r.id === under.id)).toBe(true);
      await made('admin', { roleId: under.id, pageId: its.id });
    } finally {
      await publishOps(...[its, edge, under].map(({ id }) => ({ op: 'remove', id })));
    }
    // Two roles of about 20,000 values are published and taken out again: about 7 s when measured.
  }, 60_000);

  it('T20D attack 8: 1,000 links are listed by pages of at most 100, in their order', async () => {
    await noLinks();
    const { link } = await made('sharer');
    await rowsOf(
      `insert into tenant.portal_links
         (tenant_id, id, token_hash, record_type_id, record_id, role_id, page_id, param_name,
          expires_at, created_by)
       select tenant_id, gen_random_uuid(), 'many-' || n, record_type_id, record_id, role_id, page_id,
              param_name, expires_at, created_by
         from tenant.portal_links, generate_series(1, 999) n where tenant_id = $1::uuid`,
      [ws.tenantId],
    );
    const ids = (
      await rowsOf<{ id: string }>(
        'select id::text as id from tenant.portal_links where tenant_id = $1::uuid order by id desc',
        [ws.tenantId],
      )
    ).map((r) => r.id);
    expect(ids).toHaveLength(1_000);
    expect(ids).toContain(link.id);
    const pageOf = async (cursor?: string) => {
      const { links, nextCursor } = await list('sharer', { limit: 100, ...(cursor && { cursor }) });
      expect(links.every((l) => l.state === 'active')).toBe(true);
      return { ids: links.map((l) => l.id), nextCursor };
    };
    // The most one request may cost, and the end of the list.
    expect(await pageOf()).toEqual({ ids: ids.slice(0, 100), nextCursor: ids[99] });
    expect(await pageOf(ids[979])).toEqual({ ids: ids.slice(980), nextCursor: null });
    const more = await call('sharer', 'portalLinks.list', { limit: 101 });
    expect([400, 422]).toContain(more.status);
  });
});

// The same title as above on purpose: its last case, in a block of its own, because publishing a role
// of 20,000 ids and taking it out again takes as long as all it asks of them.
describe('T20D attacks 6 and 8: making and listing links', () => {
  const DEAL_VIA = { allow: true, via: [{ field: DEAL_COMPANY }, { field: DEAL_CONTACT }] };
  const ids = (count: number) => ({
    allow: true,
    when: {
      v: 1,
      root: {
        op: 'or',
        args: Array.from({ length: count / 200 }, () => ({
          op: 'in',
          left: { field: 'id' },
          right: Array.from({ length: 200 }, () => ({ value: newId() })),
        })),
      },
    },
  });
  const rules = (count: number) => ({
    [COMPANY]: { read: ofRecord },
    [CONTACT]: { read: ids(count) },
    [DEAL]: { read: DEAL_VIA },
  });
  const large = portalRole('x_p_large', rules(20_000));
  const small = portalRole('x_p_small', rules(200));
  const its = page('x_sized', [large, small], [idParam('company', true)]);
  beforeAll(async () => {
    // The 1,000 links of the case before stand over the ceiling `portal.links`.
    await noLinks();
    await publishOps(
      ...[large, small, its].map(({ id, kind, key, body }) => ({
        op: 'add',
        object: { id, kind, key, body },
      })),
    );
  });
  afterAll(async () => {
    await publishOps(...[its, large, small].map(({ id }) => ({ op: 'remove', id })));
  });

  it('T20D attack 3: a rule the store refuses for the role is left out where links are made, as where they open', async () => {
    const told = await options('admin');
    for (const [given, shownTypeIds, leftOutTypeIds] of [
      [large, [], [CONTACT, DEAL].sort()],
      [small, [DEAL], [CONTACT]],
    ] as const) {
      const row = { shownTypeIds, leftOutTypeIds };
      expect(told.roles.find((r) => r.id === given.id)).toMatchObject(row);
      const more = { roleId: given.id, pageId: its.id };
      expect(await made('admin', more)).toMatchObject(row);
    }
  });
});
