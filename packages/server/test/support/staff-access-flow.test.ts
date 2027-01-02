// The staff-access flow end to end (T12GS05; autobuild/SPEC.md Q12.73, Q12.77, Q12.78, Q12.84,
// Q12.86, Q12.87, Q12.119), through the staff API and the tenant API in one process, with real
// sign-ins on both sides: a staff member of a custom role opens a workspace by a support link,
// exports the tenant and is sent to the workspace for its configuration; the workspace's admins are told by email and find
// every one of these touches in their own audit log, on the screen's procedure and in the export;
// and once the staff member is disabled, or their role loses `support.signin`, a link made just
// before opens nothing.
import { createHash } from 'node:crypto';
import { OUTBOX_SOURCE, processOutbox } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ADMIN_TEST_HOST,
  type StaffTestSession,
  signInStaff,
  staffApp,
} from '../../../server-admin/src/testing.ts';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { outboxHandlers } from '../../src/cron.ts';
import { csvLine, parseCsv, restore } from '../../src/procedures/csv.ts';
import { testApp } from '../../src/testing.ts';
import { cookieOf } from '../contract/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { inTenant } from '../print/support.ts';
import { crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';

const LINK = /^https:\/\/([^/]+)(\/api\/handoff\/redeem\?token=([0-9a-f]{64}))$/;
const ROLE = `t12gs05-flow-${newId().slice(-12)}`;
/** What the role holds: `tenants.write` is the permission of `tenants.export`. */
const PERMISSIONS = ['support.signin', 'tenants.write', 'config.edit'];
const seedActor = { userId: null, staffId: null, requestId: 'staff-access-flow-seed' };
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

interface Item {
  id: string;
  at: string;
  actorUserId: string | null;
  actorStaffId: string | null;
  staffName: string | null;
  action: string;
  objectKind: string;
  objectId: string;
  detail: Record<string, unknown>;
  requestId: string | null;
}

const staff = staffApp();
const signedIn: StaffTestSession[] = [];
let app: ReturnType<typeof testApp>;
let ws: Workspace;
let owner: StaffTestSession;
/** The two staff members of the custom role: one is disabled, the other's role is changed. */
let flora: StaffTestSession;
let remi: StaffTestSession;

const platform = <R extends Record<string, unknown>>(text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

async function signIn(roleKey: string): Promise<StaffTestSession> {
  const session = await signInStaff(roleKey);
  signedIn.push(session);
  return session;
}

/** Calls a staff procedure that must succeed. */
async function staffCall<T>(session: StaffTestSession, procedure: string, input: unknown) {
  const res = await staff.call(procedure, input, session.cookie);
  expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
}

/** The staff API past its gate, which needs `config.edit`: it sends staff to the support sign-in. */
async function sentToSignIn(session: StaffTestSession): Promise<void> {
  const input = { tenantId: ws.tenantId };
  const res = await staff.call('tenantConfig.draftGet', input, session.cookie);
  expect(res).toMatchObject({ status: 409, data: { data: { reason: 'use_support_signin' } } });
}

/** A support link of the staff member into the workspace as its sales member. */
async function supportLink(session: StaffTestSession): Promise<{ path: string; token: string }> {
  const { url } = await staffCall<{ url: string }>(session, 'support.start', {
    tenantId: ws.tenantId,
    userId: ws.members.sales.userId,
    reason: 'reason-kept-from-the-tenant',
    staffId: session.staffId,
  });
  const [, host, path, token] = LINK.exec(url) ?? [];
  expect(host).toBe(ws.host);
  return { path: path as string, token: token as string };
}

/** What stands of a staff member's support access: unused links, sessions, rows in the tenant. */
async function accessOf(session: StaffTestSession) {
  const links = await platform(
    'select 1 from platform.handoffs where staff_id = $1::uuid and used_at is null',
    [session.staffId],
  );
  const sessions = await platform('select 1 from auth.session where support_staff_id = $1::uuid', [
    session.staffId,
  ]);
  const rows = await inTenant(
    ws.tenantId,
    'select 1 from tenant.staff_access where staff_id = $1::uuid',
    [session.staffId],
  );
  return { links: links.length, sessions: sessions.length, rows: rows.length };
}

const admin = () => app.as(ws.members.admin.session, ws.host);

/** Every row `audit.list` gives the workspace's admin. */
async function listed(filter: Record<string, unknown> = {}): Promise<Item[]> {
  const items: Item[] = [];
  let cursor: string | null = null;
  do {
    const res = await admin().call('audit.list', { ...filter, ...(cursor ? { cursor } : {}) });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const page = res.data as { items: Item[]; nextCursor: string | null };
    items.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return items;
}

/** The rows of the admin's export in one format. */
async function exported(format: 'csv' | 'jsonl', query: Record<string, string>): Promise<Item[]> {
  const res = await admin().get(`/api/audit/export?${new URLSearchParams({ ...query, format })}`);
  const text = await res.text();
  expect(res.status, text).toBe(200);
  if (format === 'jsonl') {
    const lines = text.split('\n').filter((line) => line !== '');
    return lines.map((line) => JSON.parse(line) as Item);
  }
  const [header = [], ...rows] = parseCsv(text);
  expect(csvLine(header)).toContain('id,at,actorUserId,actorStaffId,staffName');
  return rows.map((row) => {
    const cells = Object.fromEntries(
      row.map((cell, i) => [header[i], cell === '' ? null : restore(cell)]),
    ) as unknown as Item;
    return { ...cells, detail: JSON.parse(cells.detail as unknown as string) };
  });
}

beforeAll(async () => {
  ws = await crmWorkspace();
  // A second admin, so that "one email per admin" says more than "one email".
  await setUserRoles(ws.db, seedActor, ws.mover.userId, [ROLE_IDS.admin]);
  await overrideFeatures(ws.tenantId, { 'audit.log': true });
  app = testApp();
  owner = await signIn('owner');
  await staffCall(owner, 'staffRoles.save', {
    key: ROLE,
    name: 'Flow support',
    permissions: PERMISSIONS,
  });
  flora = await signIn(ROLE);
  remi = await signIn(ROLE);
}, 120_000);

afterAll(async () => {
  if (ws) await purgeTenant(ws.tenantId);
  const ids = signedIn.map((s) => s.staffId);
  await platform('delete from staff.two_factor where user_id = any($1::uuid[])', [ids]);
  await platform('delete from staff."user" where id = any($1::uuid[])', [ids]);
  await platform('delete from staff.roles where key = $1', [ROLE]);
}, 60_000);

// The cases are one story: each continues where the one before ended.
describe('the staff-access flow, through the staff API and the tenant API', () => {
  /** The support session of the first link, as the staff member's browser on the tenant's host. */
  let support: { cookie: string };

  it('a support link opens the workspace: the row, its audit row, its event, one email per admin', async () => {
    const since = Date.now();
    const link = await supportLink(flora);
    const res = await app.as(null, ws.host).get(link.path);
    expect(res.status).toBe(302);
    support = { cookie: cookieOf(res) };
    const me = await app.as(support, ws.host).call('me.get');
    expect(me).toMatchObject({
      status: 200,
      data: { user: { id: ws.members.sales.userId }, support: { staffId: flora.staffId } },
    });

    const rows = await inTenant<{ id: string; staff_name: string; user_id: string }>(
      ws.tenantId,
      'select id::text, staff_name, user_id::text from tenant.staff_access where staff_id = $1::uuid',
      [flora.staffId],
    );
    expect(rows).toEqual([
      { id: expect.any(String), staff_name: ROLE, user_id: ws.members.sales.userId },
    ]);
    const accessId = rows[0]?.id as string;
    const events = await inTenant(
      ws.tenantId,
      `select o.payload from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.topic = 'staff_access.started'`,
      [ws.tenantId],
    );
    expect(events).toEqual([{ payload: { id: accessId } }]);
    expect(await listed({ action: 'staff_access.start' })).toEqual([
      expect.objectContaining({ objectKind: 'staff_access', objectId: accessId }),
    ]);

    // The event's handler, as the outbox runs it.
    const done = await processOutbox({ handlers: outboxHandlers, tenantId: ws.tenantId });
    expect(done.failed).toBe(0);
    for (const member of [ws.members.admin, ws.mover]) {
      const mail = await readFakeInboxSince(member.email, since);
      expect(mail, member.email).toHaveLength(1);
      expect(mail[0]?.text).toContain(ROLE);
      expect(mail[0]?.text).toContain(ws.members.sales.email);
      expect(JSON.stringify(mail)).not.toContain(flora.email);
      expect(JSON.stringify(mail)).not.toContain('reason-kept-from-the-tenant');
    }
    for (const member of [ws.members.sales, ws.members.viewer, ws.members.limited]) {
      expect(await readFakeInboxSince(member.email, since), member.role).toEqual([]);
    }
  });

  it('the staff export stands in the log the admins read and export', async () => {
    const from = new Date(Date.now() - 86_400_000).toISOString();
    const archive = await staff.fetch(
      new Request(`https://${ADMIN_TEST_HOST}/api/rpc/tenants/export`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: `https://${ADMIN_TEST_HOST}`,
          cookie: flora.cookie,
        },
        body: JSON.stringify({ json: { tenantId: ws.tenantId } }),
      }),
    );
    expect(archive.status).toBe(200);
    expect((await archive.arrayBuffer()).byteLength).toBeGreaterThan(0);
    // The request answers after some seconds even where the export goes on: its last row stands first.
    await vi.waitFor(
      async () => expect(await listed({ action: 'tenant.exported' })).toHaveLength(1),
      { timeout: 30_000, interval: 250 },
    );
    // The configuration is for the workspace itself: this touches nothing and leaves no row.
    await sentToSignIn(flora);

    const touch = { actorStaffId: flora.staffId, staffName: ROLE };
    const byStaff = { ...touch, actorUserId: null, objectKind: 'tenant', objectId: ws.tenantId };
    // Newest first, and exactly these: no other staff member touched the workspace.
    const expected = [
      // What the export tells once its file is whole (T12HS13): by the same staff member.
      {
        ...byStaff,
        action: 'tenant.exported',
        detail: { operationId: expect.any(String) },
      },
      {
        ...byStaff,
        action: 'staff_access.export',
        detail: { procedure: 'tenants.export', staffName: ROLE },
      },
      { ...touch, actorUserId: ws.members.sales.userId, action: 'staff_access.start' },
    ];
    const staffRows = await listed({ staffOnly: true });
    expect(staffRows).toHaveLength(expected.length);
    expect(staffRows).toMatchObject(expected);
    // Among all rows they are the only ones with a staff id, and they are not the only rows.
    const all = await listed();
    expect(all.filter((i) => i.actorStaffId !== null)).toEqual(staffRows);
    expect(all.length).toBeGreaterThan(staffRows.length);
    expect(JSON.stringify(all)).not.toContain(flora.email);

    // The export holds the same rows in both formats, and each export leaves its own row.
    const to = new Date().toISOString();
    const window = { from, to };
    const inWindow = await listed(window);
    expect(inWindow).toEqual(expect.arrayContaining(staffRows));
    for (const format of ['csv', 'jsonl'] as const) {
      expect(await exported(format, { ...window, staffOnly: 'true' }), format).toEqual(staffRows);
      const whole = await exported(format, window);
      expect(
        whole.filter((i) => i.action !== 'audit.export'),
        format,
      ).toEqual(inWindow);
    }
    const exports = await listed({ action: 'audit.export' });
    expect(exports).toHaveLength(4);
    for (const row of exports) {
      expect(row).toMatchObject({
        actorUserId: ws.members.admin.userId,
        actorStaffId: null,
        staffName: null,
        objectKind: 'audit',
        objectId: ws.tenantId,
      });
    }
    expect(exports.map((i) => i.detail)).toContainEqual({
      ...window,
      format: 'csv',
      filters: { staffOnly: true },
    });
  }, 60_000);

  it('a link made before its staff member is disabled opens nothing, and their session ends', async () => {
    const link = await supportLink(flora);
    expect(await accessOf(flora)).toEqual({ links: 1, sessions: 1, rows: 1 });
    await staffCall(owner, 'staffUsers.setDisabled', { staffId: flora.staffId, disabled: true });
    // The change itself deleted the link and the session of the first one.
    expect(await accessOf(flora)).toEqual({ links: 0, sessions: 0, rows: 1 });
    expect(
      await platform('select 1 from platform.handoffs where token_hash = $1', [sha256(link.token)]),
    ).toEqual([]);

    const res = await app.as(null, ws.host).get(link.path);
    expect([res.status, res.headers.getSetCookie()]).toEqual([404, []]);
    expect(await accessOf(flora)).toEqual({ links: 0, sessions: 0, rows: 1 });
    expect((await app.as(support, ws.host).call('me.get')).status).toBe(401);
    const start = {
      tenantId: ws.tenantId,
      userId: ws.members.sales.userId,
      reason: 'again',
      staffId: flora.staffId,
    };
    expect((await staff.call('support.start', start, flora.cookie)).status).toBe(401);
  });

  it('a link made before the role of its staff member loses support.signin opens nothing', async () => {
    const link = await supportLink(remi);
    expect(await accessOf(remi)).toEqual({ links: 1, sessions: 0, rows: 0 });
    await staffCall(owner, 'staffRoles.save', {
      key: ROLE,
      name: 'Flow support',
      permissions: PERMISSIONS.filter((p) => p !== 'support.signin'),
      version: 1,
    });
    expect(await accessOf(remi)).toEqual({ links: 0, sessions: 0, rows: 0 });

    const res = await app.as(null, ws.host).get(link.path);
    expect([res.status, res.headers.getSetCookie()]).toEqual([404, []]);
    expect(await accessOf(remi)).toEqual({ links: 0, sessions: 0, rows: 0 });
    // Still signed in as staff with what the role keeps, and refused a new link.
    const start = {
      tenantId: ws.tenantId,
      userId: ws.members.sales.userId,
      reason: 'again',
      staffId: remi.staffId,
    };
    expect((await staff.call('support.start', start, remi.cookie)).status).toBe(403);
    await sentToSignIn(remi);

    // The workspace's log names the one sign-in that happened, and none of the refused links.
    const starts = await listed({ action: 'staff_access.start' });
    expect(starts.map((i) => i.actorStaffId)).toEqual([flora.staffId]);
  });
});
