// T20DS03b: `portalLinks.list` and `portalLinks.revoke` (design part 20, 4.4, 4.6): who sees and ends
// which links, the pages, what each link is now and why it does not open, and what ends the links of
// somebody who is removed from the workspace. The directory feed is in ../scim/deprovision.test.ts,
// single sign-on in ../sso/session.test.ts. One tenant for the list, one per case of a removal.
//
// `failing` lets the write of an action fail after its statements ran, so what they wrote is undone.
import type { ConfigObject } from '@erp/config';
import { AUDIT_LOG_SOURCE, type Change, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { createRoleCache, getUserRoleIds, setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { isMember } from '../../src/auth/index.ts';
import { PREVIEW_HEADER } from '../../src/context.ts';
import { type TestApp, testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { callAs } from '../isolation/api.ts';
import { type LinkRow, removalAudit, revokedOf, seedLink } from '../portal/link-rows.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import {
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  objectOf,
  ROLE_IDS,
  type Workspace,
} from './support.ts';

/** The action whose write fails, and how many writes of it go through before. */
const failing = vi.hoisted(() => ({ action: '', after: 0 }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const commitChange: typeof real.commitChange = async (db, change: Change<never>) => {
    if (change.action !== failing.action) return real.commitChange(db, change);
    if (failing.after > 0) {
      failing.after -= 1;
      return real.commitChange(db, change);
    }
    failing.action = '';
    return real.commitChange(db, {
      ...change,
      events: () => {
        throw new Error(`the write of ${change.action} failed`);
      },
    });
  };
  return { ...real, commitChange };
});

type State = 'active' | 'expired' | 'revoked' | 'suspended';
interface Link {
  id: string;
  typeId: string;
  recordId: string;
  label: string | null;
  createdBy: string;
  revokedAt: string | null;
  state: State;
  suspendedBy: string | null;
}
interface Page {
  links: Link[];
  nextCursor: string | null;
}

// ---------- the configuration ----------

const all = { allow: true };
const ofRecord = {
  allow: true,
  when: { v: 1, root: { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } } },
};
const viaCompany = { allow: true, via: [{ field: objectOf('field', 'company', DEAL).id }] };
const object = (kind: string, key: string, id: string, body: Record<string, unknown>) =>
  ({ id, kind, key, rev: 1, body }) as unknown as ConfigObject;

const [SHARED_ID, HOME_ID, PLAIN_ID] = [newId(), newId(), newId()];
/** Shows the company and its deals; for a link to a deal it shows nothing. */
const SHARED = object('role', 'x_p_shared', SHARED_ID, {
  name: { en: 'x_p_shared' },
  audience: 'portal',
  grants: {},
  homePageId: HOME_ID,
  rules: { [COMPANY]: { read: ofRecord }, [DEAL]: { read: viaCompany } },
});
/** Reads deals only. */
const DEALS = object('role', 'x_p_deals', newId(), {
  name: { en: 'x_p_deals' },
  audience: 'portal',
  grants: {},
  rules: { [DEAL]: { read: all } },
});
const page = (key: string, id: string, params: unknown[]) =>
  object('page', key, id, {
    title: { en: key },
    roles: [SHARED_ID],
    params,
    vars: [],
    root: { id: newId(), type: 'text', v: 1, settings: { text: { en: key } } },
  });
const HOME = page('x_home', HOME_ID, [{ name: 'company', type: 'id', required: true }]);
const PLAIN = page('x_plain', PLAIN_ID, [{ name: 'text', type: 'text' }]);
/** Shares companies and deals; manages nobody. */
const SHARER = object('role', 'x_m_sharer', newId(), {
  name: { en: 'x_m_sharer' },
  grants: {},
  rules: { [COMPANY]: { read: all, create: all, delete: all }, [DEAL]: { read: all, create: all } },
});
/** Reads deals and no company. */
const BLIND = object('role', 'x_m_blind', newId(), {
  name: { en: 'x_m_blind' },
  grants: {},
  rules: { [DEAL]: { read: all } },
});

const seedActor = { userId: null, staffId: null, requestId: 'portal-links-ends' };
// Role assignments are cached 30 s per process; these tests change them and read them at once.
const roles = createRoleCache({ ttlMs: 0 });
const [HOUR, DAY] = [3_600_000, 86_400_000];
const tenants: string[] = [];

const onPlatform = (sql: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(sql, params));

/** The features of the tenant; an app made after it reads them. */
async function features(ws: Workspace, more: Record<string, boolean> = {}): Promise<TestApp> {
  await onPlatform(
    `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update set features = excluded.features`,
    [ws.tenantId, JSON.stringify({ portal: true, 'portal.links': true, ...more })],
  );
  return testApp({ roles });
}

async function rowsOf<T>(ws: Workspace, sql: string, params: unknown[] = []): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = (await c.query(sql, params)) as T[];
    await c.query('commit');
    return rows;
  });
}
const setPortal = (ws: Workspace, enabled: boolean) =>
  rowsOf(
    ws,
    `insert into tenant.portal_settings (tenant_id, enabled) values ($1::uuid, $2)
     on conflict (tenant_id) do update set enabled = excluded.enabled`,
    [ws.tenantId, enabled],
  );
const assign = (ws: Workspace, who: Member, roleIds: string[]) =>
  setUserRoles(ws.db, seedActor, who.userId, roleIds);

/** `admin` manages members and is the owner; `sales` and `mover` share; `viewer` reads deals only. */
async function workspace(): Promise<Workspace> {
  const ws = await crmWorkspace('standard', [SHARED, DEALS, HOME, PLAIN, SHARER, BLIND]);
  tenants.push(ws.tenantId);
  await assign(ws, ws.members.sales, [SHARER.id]);
  await assign(ws, ws.mover, [SHARER.id]);
  await assign(ws, ws.members.viewer, [BLIND.id]);
  await onPlatform(
    'insert into platform.features (key) select unnest($1::text[]) on conflict do nothing',
    [['portal', 'portal.links']],
  );
  await features(ws);
  await setPortal(ws, true);
  return ws;
}

/** Everything a write leaves: the revoked links, the audit rows and the events, counted. */
const written = async (ws: Workspace) =>
  (
    await rowsOf<{ revoked: number; audit: number; events: number }>(
      ws,
      `select (select count(*)::int from tenant.portal_links where revoked_at is not null) as revoked,
              (select count(*)::int from ${AUDIT_LOG_SOURCE} a) as audit,
              (select count(*)::int from ${OUTBOX_SOURCE} o) as events`,
    )
  )[0];
const codeOf = (data: unknown) => (data as { code?: string }).code;

/** No answer about links holds a token, its hash or an address. */
async function expectNoSecret(ws: Workspace, data: unknown): Promise<void> {
  const text = JSON.stringify(data);
  const hashes = await rowsOf<{ token_hash: string }>(
    ws,
    'select token_hash from tenant.portal_links',
  );
  expect(hashes.filter((h) => text.includes(h.token_hash))).toEqual([]);
  expect(text).not.toMatch(/"(url|token\w*|\w*hash)"|\/l#/i);
}

afterEach(() => {
  vi.restoreAllMocks();
  failing.action = '';
  failing.after = 0;
});
afterAll(removeSupportStaff);
afterAll(async () => {
  for (const id of tenants.splice(0)) await purgeTenant(id);
});

describe('the list and the end of one link', () => {
  let ws: Workspace;
  let app: TestApp;
  let company: string;
  let deal: string;

  const call = <T = unknown>(who: Member, path: string, input?: unknown, by = app) =>
    answer<T>(by.as(who.session, ws.host).call(path, input));
  async function list(who: Member, input?: Record<string, unknown>, by = app): Promise<Page> {
    const res = await call<Page>(who, 'portalLinks.list', input, by);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    await expectNoSecret(ws, res.data);
    return res.data;
  }
  const idsOf = (p: Page) => p.links.map((l) => l.id);
  const revoke = async (who: Member, id: string, by = app) => {
    const res = await call<Link>(who, 'portalLinks.revoke', { id }, by);
    await expectNoSecret(ws, res.data);
    return res;
  };
  /** A link that opens: to the company, through the shared role and its page. */
  const opens = (): Partial<LinkRow> => ({
    typeId: COMPANY,
    recordId: company,
    roleId: SHARED_ID,
    pageId: HOME_ID,
    paramName: 'company',
  });
  const seed = (who: Member, over: Partial<LinkRow> = {}) =>
    seedLink(ws.tenantId, who.userId, { ...opens(), ...over });
  const record = async (typeId: string, values: Record<string, unknown>) => {
    const res = await call<{ id: string }>(ws.members.admin, 'records.create', { typeId, values });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data.id;
  };
  const newCompany = (name: string) =>
    record(COMPANY, { [objectOf('field', 'name', COMPANY).id]: name });

  beforeAll(async () => {
    ws = await workspace();
    app = testApp({ roles });
    company = await newCompany('Shared company');
    deal = await record(DEAL, {
      [objectOf('field', 'name', DEAL).id]: 'Its deal',
      [objectOf('field', 'stage', DEAL).id]: 'lead',
      [objectOf('field', 'company', DEAL).id]: company,
    });
  }, 60_000);
  beforeEach(() => rowsOf(ws, 'delete from tenant.portal_links'));

  it('shows its creator their own links, a holder of manageMembers all of them, another member none', async () => {
    const { admin, sales, viewer } = ws.members;
    const made = await call<{ link: Link; url: string }>(sales, 'portalLinks.create', {
      typeId: COMPANY,
      recordId: company,
      roleId: SHARED_ID,
      expiresAt: new Date(Date.now() + DAY).toISOString(),
      note: 'For the buyer',
    });
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const theirs = await seed(ws.mover);
    const mine = await list(sales);
    // The row of the list is the row `create` answered, and nothing more.
    expect(mine).toEqual({ links: [made.data.link], nextCursor: null });
    expect(JSON.stringify(mine)).not.toContain(new URL(made.data.url).hash.slice(1));
    expect(idsOf(await list(admin))).toEqual([theirs, made.data.link.id]);
    expect(idsOf(await list(ws.mover, {}))).toEqual([theirs]);
    expect(await list(viewer)).toEqual({ links: [], nextCursor: null });
  });

  it('a label the caller cannot read is null, and the link is active all the same', async () => {
    const { viewer } = ws.members;
    const id = await seed(ws.members.sales);
    await assign(ws, viewer, [BLIND.id, ROLE_IDS.admin]);
    expect((await list(viewer)).links).toMatchObject([{ id, label: 'Shared company' }]);
    // Whoever cannot read companies may still have made a link to one before their role changed.
    await assign(ws, viewer, [BLIND.id]);
    const own = await seed(viewer);
    expect((await list(viewer)).links).toEqual([
      expect.objectContaining({ id: own, label: null, suspendedBy: 'exceeds_own_rights' }),
    ]);
  });

  it('5 links of one moment over pages of 2: each once, the newest id first', async () => {
    const { admin, sales } = ws.members;
    const ids: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const createdAt = "timestamptz '2026-12-01 10:00:00+00'";
      ids.push(await seed(i % 2 === 0 ? sales : ws.mover, { createdAt }));
    }
    const newest = [...ids].sort().reverse();
    const pages: string[][] = [];
    let cursor: string | null | undefined;
    while (cursor !== null) {
      const page: Page = await list(admin, { limit: 2, ...(cursor ? { cursor } : {}) });
      pages.push(idsOf(page));
      expect(page.nextCursor).toBe(pages.length < 3 ? page.links.at(-1)?.id : null);
      cursor = page.nextCursor;
    }
    expect(pages.map((p) => p.length)).toEqual([2, 2, 1]);
    expect(pages.flat()).toEqual(newest);
    // A page that ends with the last link says so.
    expect((await list(admin, { limit: 5 })).nextCursor).toBeNull();
    // Another member's link as the cursor shows none of theirs.
    const mine = newest.filter((id) => ids.indexOf(id) % 2 === 0);
    const theirs = newest.find((id) => !mine.includes(id)) as string;
    expect(idsOf(await list(sales, { cursor: theirs }))).toEqual(mine.filter((id) => id < theirs));
    expect(idsOf(await list(sales, { cursor: newId() }))).toEqual(mine);
  });

  it('a cursor that is no id is invalid_cursor; a limit outside 1 to 100 is refused', async () => {
    for (const cursor of ['x', '', `${newId()}'`]) {
      const res = await call(ws.members.sales, 'portalLinks.list', { cursor });
      expect([res.status, (res.data as { data?: unknown }).data]).toEqual([
        422,
        { issues: [{ path: 'cursor', code: 'invalid_cursor' }] },
      ]);
    }
    for (const limit of [0, 101]) {
      const res = await call(ws.members.sales, 'portalLinks.list', { limit });
      expect(res.status).toBe(400);
    }
  });

  it('keeps one type and one record; an id that names nothing finds nothing', async () => {
    const { admin, sales } = ws.members;
    const other = await newCompany('Other company');
    const ofCompany = await seed(sales);
    const ofOther = await seed(sales, { recordId: other });
    const ofDeal = await seed(sales, { typeId: DEAL, recordId: deal, roleId: DEALS.id });
    expect(idsOf(await list(admin, { typeId: COMPANY }))).toEqual([ofOther, ofCompany]);
    expect(idsOf(await list(admin, { typeId: DEAL }))).toEqual([ofDeal]);
    expect(idsOf(await list(admin, { recordId: other }))).toEqual([ofOther]);
    expect(idsOf(await list(admin, { typeId: COMPANY, recordId: company }))).toEqual([ofCompany]);
    for (const none of [{ typeId: DEAL, recordId: company }, { typeId: '__proto__' }]) {
      expect(await list(admin, none)).toEqual({ links: [], nextCursor: null });
    }
    expect(idsOf(await list(ws.mover, { recordId: company }))).toEqual([]);
  });

  it('leaves out what is expired or revoked without includeEnded; the database says what is expired', async () => {
    const { sales } = ws.members;
    // Everything that could suspend it, and it is ended all the same.
    const broken = { roleId: newId(), recordId: newId() };
    const expired = await seed(sales, { expiresAt: 'now()', ...broken });
    const revoked = await seed(sales, { revokedAt: 'now()', ...broken });
    const both = await seed(sales, { expiresAt: "now() - interval '1 day'", revokedAt: 'now()' });
    const active = await seed(sales, { expiresAt: "now() + interval '1 minute'" });
    expect(idsOf(await list(sales))).toEqual([active]);
    const { links } = await list(sales, { includeEnded: true });
    expect(links.map((l) => [l.id, l.state, l.suspendedBy])).toEqual([
      [active, 'active', null],
      [both, 'revoked', null],
      [revoked, 'revoked', null],
      [expired, 'expired', null],
    ]);
    expect(links.map((l) => l.revokedAt !== null)).toEqual([false, true, true, false]);
  });

  it('a link that does not open now is suspended, by the first cause that holds', async () => {
    const { admin, sales } = ws.members;
    const causes: [string, Partial<LinkRow>][] = [
      ['not_portal_role', { roleId: newId(), pageId: newId(), recordId: newId() }],
      ['not_portal_role', { roleId: SHARER.id }],
      ['role_cannot_read', { roleId: DEALS.id, pageId: newId() }],
      ['unknown_page', { pageId: newId(), recordId: newId() }],
      ['page_has_no_record_param', { paramName: 'gone', recordId: newId() }],
      ['page_has_no_record_param', { pageId: PLAIN_ID, paramName: 'text' }],
      // No such record, and one the role does not show once the link stands for it.
      ['record_gone', { recordId: newId() }],
      ['record_gone', { typeId: DEAL, recordId: deal }],
    ];
    const ids: string[] = [];
    for (const [, over] of causes) ids.unshift(await seed(sales, over));
    const told = (await list(admin)).links;
    expect(told.map((l) => l.id)).toEqual(ids);
    expect(told.map((l) => [l.state, l.suspendedBy]).reverse()).toEqual(
      causes.map(([cause]) => ['suspended', cause]),
    );
    await setPortal(ws, false);
    try {
      const off = (await list(admin)).links;
      expect(new Set(off.map((l) => l.suspendedBy))).toEqual(new Set(['portal_off']));
    } finally {
      await setPortal(ws, true);
    }
  });

  it('a link whose record is deleted is suspended', async () => {
    const { admin, sales } = ws.members;
    const recordId = await newCompany('Soon gone');
    const id = await seed(sales, { recordId });
    expect((await list(sales)).links).toMatchObject([{ id, state: 'active', label: 'Soon gone' }]);
    const which = { typeId: COMPANY, id: recordId, expectedVersion: 1 };
    const gone = await call(admin, 'records.remove', which);
    expect(gone.status, JSON.stringify(gone.data)).toBe(200);
    expect((await list(sales)).links).toMatchObject([
      { id, state: 'suspended', suspendedBy: 'record_gone', label: null },
    ]);
  });

  it('a creator who loses the role suspends the link, by the roles of each creator, and it opens again', async () => {
    const { admin, sales } = ws.members;
    const [theirs, movers] = [await seed(sales), await seed(ws.mover)];
    const states = async () =>
      Object.fromEntries((await list(admin)).links.map((l) => [l.id, l.suspendedBy]));
    try {
      const res = await call(admin, 'members.setRoles', { userId: sales.userId, roleIds: [] });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(await states()).toEqual({ [theirs]: 'exceeds_own_rights', [movers]: null });
      expect(await revokedOf(ws.tenantId, [theirs])).toEqual([false]);
    } finally {
      await assign(ws, sales, [SHARER.id]);
    }
    expect(await states()).toEqual({ [theirs]: null, [movers]: null });
  });

  it('is ended by its creator and by a holder of manageMembers, with one audit row and one event', async () => {
    const { admin, sales } = ws.members;
    for (const who of [sales, admin]) {
      const id = await seed(sales, { note: 'a private note' });
      const other = await seed(sales);
      const before = await written(ws);
      const res = await revoke(who, id);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data).toMatchObject({
        id,
        label: 'Shared company',
        roleName: { en: 'x_p_shared' },
        pageTitle: { en: 'x_home' },
        note: 'a private note',
        createdBy: sales.userId,
        revokedAt: expect.any(String),
        state: 'revoked',
        suspendedBy: null,
      });
      expect(await revokedOf(ws.tenantId, [id, other])).toEqual([true, false]);
      expect(await written(ws)).toEqual({
        revoked: (before?.revoked ?? 0) + 1,
        audit: (before?.audit ?? 0) + 1,
        events: (before?.events ?? 0) + 1,
      });
      const audit = await rowsOf(
        ws,
        `select action, object_kind, actor_user_id::text as actor, detail
           from ${AUDIT_LOG_SOURCE} a where object_id::text = $1`,
        [id],
      );
      expect(audit).toEqual([
        {
          action: 'portal.link.revoke',
          object_kind: 'portal_link',
          actor: who.userId,
          detail: {
            linkId: id,
            typeId: COMPANY,
            recordId: company,
            roleId: SHARED_ID,
            createdBy: sales.userId,
          },
        },
      ]);
      const events = await rowsOf(
        ws,
        `select topic, payload from ${OUTBOX_SOURCE} o where payload ->> 'linkId' = $1`,
        [id],
      );
      expect(events).toEqual([{ topic: 'portal.link.revoked', payload: { linkId: id } }]);

      // A second time: the same row, nothing written.
      const after = await written(ws);
      const again = await revoke(who === sales ? admin : sales, id.toUpperCase());
      expect(again).toEqual(res);
      expect(await written(ws)).toEqual(after);
    }
  });

  it('is not found for a stranger, an unknown id and no id, and nothing is written', async () => {
    const { sales, viewer, admin } = ws.members;
    const id = await seed(sales);
    const revoked = await seed(sales, { revokedAt: 'now()' });
    const before = await written(ws);
    for (const [who, asked] of [
      [viewer, id],
      [ws.mover, id],
      [ws.mover, revoked],
      [admin, newId()],
      [admin, 'x'],
    ] as const) {
      const res = await revoke(who, asked);
      expect([res.status, codeOf(res.data)]).toEqual([404, 'NOT_FOUND']);
    }
    expect(await written(ws)).toEqual(before);
  });

  it('two at once end it once; an expired and a suspended link can be ended too', async () => {
    const { admin, sales } = ws.members;
    const id = await seed(sales);
    const before = await written(ws);
    const both = await Promise.all([revoke(sales, id), revoke(admin, id)]);
    expect(both.map((r) => [r.status, r.data.state])).toEqual([
      [200, 'revoked'],
      [200, 'revoked'],
    ]);
    expect((await written(ws))?.audit).toBe((before?.audit ?? 0) + 1);
    for (const over of [{ expiresAt: 'now()' }, { roleId: newId(), recordId: newId() }]) {
      const res = await revoke(sales, await seed(sales, over));
      expect([res.status, res.data.state, res.data.suspendedBy]).toEqual([200, 'revoked', null]);
    }
  });

  it('a support session and a preview end a link: that is never harmful', async () => {
    const { admin } = ws.members;
    const support = await supportSession(app, admin.userId, ws);
    for (const [cookie, headers] of [
      [support.cookie, {}],
      [admin.session.cookie, { [PREVIEW_HEADER]: '1' }],
    ] as const) {
      const id = await seed(ws.members.sales);
      const res = await callAs(app, { host: ws.host, cookie, headers }, 'portalLinks.revoke', {
        id,
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(await revokedOf(ws.tenantId, [id])).toEqual([true]);
    }
  });

  it('a failed write leaves the link as it was', async () => {
    const id = await seed(ws.members.sales);
    const before = await written(ws);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    failing.action = 'portal.link.revoke';
    expect((await revoke(ws.members.sales, id)).status).toBe(500);
    expect(failing.action).toBe('');
    expect(await written(ws)).toEqual(before);
    expect((await list(ws.members.sales)).links).toMatchObject([{ id, state: 'active' }]);
  });

  it('the portal or the feature switched off ends no link', async () => {
    const { admin, sales } = ws.members;
    const id = await seed(sales);
    type Settings = { settings: Record<string, unknown>; version: number };
    const set = async (enabled: boolean) => {
      const { settings, version } = (await call<Settings>(admin, 'portalSettings.get')).data;
      const input = { ...settings, enabled, version };
      const res = await call(admin, 'portalSettings.set', input);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    };
    const seen = async (by = app) =>
      (await list(sales, {}, by)).links.map((l) => [l.id, l.state, l.suspendedBy]);
    try {
      await set(false);
      expect(await seen()).toEqual([[id, 'suspended', 'portal_off']]);
    } finally {
      await set(true);
    }
    expect(await seen()).toEqual([[id, 'active', null]]);
    try {
      for (const off of ['portal', 'portal.links']) {
        const by = await features(ws, { [off]: false });
        const res = await call(sales, 'portalLinks.list', {}, by);
        expect([res.status, codeOf(res.data)], off).toEqual([404, 'NOT_FOUND']);
        expect(await revokedOf(ws.tenantId, [id]), off).toEqual([false]);
      }
    } finally {
      await features(ws);
    }
    expect(await seen(testApp({ roles }))).toEqual([[id, 'active', null]]);
  });

  it('a link can be ended in every payment stage and with the features off', async () => {
    const { admin, sales } = ws.members;
    const pay = (days: number | null) =>
      onPlatform(
        `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
         values ($1::uuid, $2, now())
         on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
        [ws.tenantId, days === null ? null : new Date(Date.now() - days * DAY)],
      );
    const ends = async (by: TestApp, what: string) => {
      for (const who of [sales, admin]) {
        const id = await seed(sales);
        const res = await revoke(who, id, by);
        expect([res.status, res.data.state], what).toEqual([200, 'revoked']);
        expect(await revokedOf(ws.tenantId, [id]), what).toEqual([true]);
      }
    };
    try {
      // The list follows the stage, so each one is what it is called.
      for (const [stage, days, listed] of [
        ['ok', null, 200],
        ['past_due', 1, 200],
        ['restricted', 15, 200],
        ['shut', 31, 402],
      ] as const) {
        await pay(days);
        const by = testApp({ roles });
        expect((await call(sales, 'portalLinks.list', {}, by)).status, stage).toBe(listed);
        await ends(by, stage);
      }
      await pay(null);
      const by = await features(ws, { portal: false, 'portal.links': false });
      await ends(by, 'the features off');
    } finally {
      await pay(null);
      await features(ws);
    }
  });
});

describe('what ends the links of somebody who leaves', () => {
  let ws: Workspace;
  let app: TestApp;
  const call = (who: Member, path: string, input: unknown) =>
    answer(app.as(who.session, ws.host).call(path, input));
  const remove = (who: Member, by = ws.members.admin) =>
    call(by, 'members.remove', { userId: who.userId });
  /** Two open links of the person, one that expired and one of somebody else. */
  async function seedLinks(who: Member) {
    const open = [
      await seedLink(ws.tenantId, who.userId),
      await seedLink(ws.tenantId, who.userId, { expiresAt: "now() + interval '1 hour'" }),
    ];
    const kept = [
      await seedLink(ws.tenantId, who.userId, { expiresAt: 'now()' }),
      await seedLink(ws.tenantId, ws.members.limited.userId),
    ];
    return { open, kept };
  }
  const revoked = (ids: string[]) => revokedOf(ws.tenantId, ids);
  const member = (who: Member) => isMember(ws.tenantId, who.userId);
  /** Accepts a new invitation of the person that names these roles. */
  async function comeBack(who: Member, roleIds: string[]): Promise<void> {
    const invited = await call(ws.members.admin, 'members.invite', { email: who.email, roleIds });
    expect(invited.status, JSON.stringify(invited.data)).toBe(200);
    const res = await app.fetch(
      new Request(`https://${ws.host}/api/auth/organization/accept-invitation`, {
        method: 'POST',
        headers: {
          origin: `https://${ws.host}`,
          cookie: who.session.cookie,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ invitationId: (invited.data as { id: string }).id }),
      }),
    );
    expect(res.status, await res.text()).toBe(200);
  }

  beforeEach(async () => {
    ws = await workspace();
    app = testApp({ roles });
  }, 60_000);

  it('removing a member revokes the links they made', async () => {
    const { sales, admin } = ws.members;
    const { open, kept } = await seedLinks(sales);
    expect((await remove(sales)).status).toBe(200);
    expect(await revoked([...open, ...kept])).toEqual([true, true, false, false]);
    expect(await removalAudit(ws.tenantId, sales.userId)).toEqual([
      {
        actor: admin.userId,
        request: expect.any(String),
        detail: { userId: sales.userId, links: 2 },
      },
    ]);
    // Back in the workspace with the same role: nothing opens again.
    await comeBack(sales, [SHARER.id]);
    expect(await getUserRoleIds(ws.db, sales.userId)).toEqual([SHARER.id]);
    expect(await revoked(open)).toEqual([true, true]);
  });

  it('removing a member without roles revokes the links they made', async () => {
    const { sales } = ws.members;
    await assign(ws, sales, []);
    const { open, kept } = await seedLinks(sales);
    expect((await remove(sales)).status).toBe(200);
    expect(await revoked([...open, ...kept])).toEqual([true, true, false, false]);
    expect(await removalAudit(ws.tenantId, sales.userId)).toMatchObject([{ detail: { links: 2 } }]);
  });

  it('removing a member without links writes no row about links', async () => {
    const { sales } = ws.members;
    expect((await remove(sales)).status).toBe(200);
    expect(await removalAudit(ws.tenantId, sales.userId)).toEqual([]);
  });

  it('a refused removal ends no link', async () => {
    const { admin } = ws.members;
    await assign(ws, ws.mover, [ROLE_IDS.admin]);
    const { open } = await seedLinks(admin);
    // The sign-in library refuses to remove the owner, after the roles were taken; they come back.
    expect((await remove(admin, ws.mover)).status).not.toBe(200);
    expect(await member(admin)).toBe(true);
    expect(await getUserRoleIds(ws.db, admin.userId)).toEqual([ROLE_IDS.admin]);
    expect(await revoked(open)).toEqual([false, false]);
    // Nobody removes themselves.
    expect((await remove(admin, admin)).status).toBe(422);
    expect(await revoked(open)).toEqual([false, false]);
    expect(await removalAudit(ws.tenantId, admin.userId)).toEqual([]);
  });

  it('a removal whose last write fails leaves the links as they were, and the next try ends them', async () => {
    const { sales } = ws.members;
    const { open } = await seedLinks(sales);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // The first write takes the roles; the second one, once the membership has ended, the links.
    failing.action = 'roles.assign';
    failing.after = 1;
    expect((await remove(sales)).status).toBe(500);
    expect(failing.action).toBe('');
    expect(await member(sales)).toBe(false);
    expect(await getUserRoleIds(ws.db, sales.userId)).toEqual([]);
    expect(await revoked(open)).toEqual([false, false]);
    expect(await removalAudit(ws.tenantId, sales.userId)).toEqual([]);

    expect((await remove(sales)).status).toBe(404);
    expect(await revoked(open)).toEqual([true, true]);
    expect(await removalAudit(ws.tenantId, sales.userId)).toHaveLength(1);
  });

  it('an invitation accepted after a removal cut short gives no link back', async () => {
    const { sales } = ws.members;
    for (const roleIds of [[], [SHARER.id]]) {
      const { open } = await seedLinks(sales);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      failing.action = 'roles.assign';
      failing.after = 1;
      expect((await remove(sales)).status).toBe(500);
      expect(await revoked(open)).toEqual([false, false]);
      await comeBack(sales, roleIds);
      expect(await member(sales)).toBe(true);
      expect(await getUserRoleIds(ws.db, sales.userId)).toEqual(roleIds);
      expect(await revoked(open)).toEqual([true, true]);
    }
  });

  it('a link made while its creator is being removed is ended or refused, never left', async () => {
    // The creator has a request under way when they are removed: whichever comes first under the lock.
    const { sales, admin } = ws.members;
    const made = await call(admin, 'records.create', {
      typeId: COMPANY,
      values: { [objectOf('field', 'name', COMPANY).id]: 'Raced' },
    });
    const input = {
      typeId: COMPANY,
      recordId: (made.data as { id: string }).id,
      roleId: SHARED_ID,
      expiresAt: new Date(Date.now() + 2 * HOUR).toISOString(),
    };
    const [removed] = await Promise.all([
      remove(sales),
      ...[0, 1, 2].map(() => call(sales, 'portalLinks.create', input)),
    ]);
    expect(removed?.status).toBe(200);
    const left = await rowsOf(
      ws,
      'select id from tenant.portal_links where created_by = $1::uuid and revoked_at is null',
      [sales.userId],
    );
    expect(left).toEqual([]);
  });
});
