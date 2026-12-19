// `portalSettings.get` and `portalSettings.set` (T20AS11; docs/design/part-20.md 4.4, 4.6): who may
// call them, the defaults, the version rule, the title check, the cut of existing sessions by
// shorter limits (both kinds of session), switching off deleting every session and code of the
// tenant, the portal host answering 404 at once in the same process, `portalUrl` from the tenant's
// own subdomain on a custom domain, and no title text in the audit detail or the event.
import { AUDIT_LOG_SOURCE, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { portalHostFor, portalUrlFor } from '../../src/portal/domain.ts';
import { portalApp, seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

interface Settings {
  settings: {
    enabled: boolean;
    title: Record<string, string> | null;
    sessionHours: number;
    rememberDays: number | null;
  };
  version: number;
  portalUrl: string;
}
interface Issue {
  path: string;
  code: string;
}

const TITLE = 'Planted portal title 7c1e4a';
const app = testApp();
let ws: Workspace;
/** A tenant whose plan does not have the feature `portal`. */
let plain: { tenantId: string; host: string; cookie: string };
const customHosts: string[] = [];

async function grantPortal(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'portal',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || $2::jsonb`,
      [tenantId, JSON.stringify({ portal: true })],
    );
  });
}

/** Runs `sql` as the table owner inside the tenant's database, the tenant set. */
async function owned<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const rows = (await c.query(sql, params)) as T[];
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/** A portal user with one session of each kind and one code; the hours are counted from the start. */
async function seedSessions(): Promise<{ plainId: string; rememberId: string; shortId: string }> {
  const userId = newId();
  const ids = { plainId: newId(), rememberId: newId(), shortId: newId() };
  await owned(
    `insert into tenant.portal_users (tenant_id, id, email, name, status)
     values ($1::uuid, $2::uuid, $3, 'Portal user', 'active')`,
    [ws.tenantId, userId, `${unique('pu')}@example.test`],
  );
  const session = (id: string, remember: boolean, startedHoursAgo: number, endsInHours: number) =>
    owned(
      `insert into tenant.portal_sessions
         (tenant_id, id, portal_user_id, token_hash, host, remember, created_at, expires_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4, 'x.portal.example.test', $5,
               now() - make_interval(hours => $6::int), now() + make_interval(hours => $7::int))`,
      [ws.tenantId, id, userId, newId(), remember, startedHoursAgo, endsInHours],
    );
  await session(ids.plainId, false, 10, 50);
  await session(ids.rememberId, true, 10, 600);
  // Already ends sooner than any limit the tests set: it stays as it is.
  await session(ids.shortId, false, 1, 1);
  await owned(
    `insert into tenant.portal_codes (tenant_id, id, portal_user_id, code_hash, expires_at)
     values ($1::uuid, $2::uuid, $3::uuid, $4, now() + interval '10 minutes')`,
    [ws.tenantId, newId(), userId, newId()],
  );
  return ids;
}

/** How many hours each session lasts from its start; absent when it is gone. */
async function lifetimes(): Promise<Record<string, number>> {
  const rows = await owned<{ id: string; hours: string }>(
    `select id, (extract(epoch from expires_at - created_at) / 3600)::numeric(10,2)::text as hours
       from tenant.portal_sessions where tenant_id = $1::uuid`,
    [ws.tenantId],
  );
  return Object.fromEntries(rows.map((r) => [r.id, Number(r.hours)]));
}
const count = async (table: 'portal_sessions' | 'portal_codes'): Promise<number> =>
  Number((await owned<{ n: string }>(`select count(*)::text as n from tenant.${table}`, []))[0]?.n);

const as = (who: 'admin' | 'sales' | 'viewer' | 'limited', host = ws.host) =>
  app.as(ws.members[who].session, host);
const get = () => answer<Settings>(as('admin').call('portalSettings.get'));
const input = (over: Record<string, unknown> = {}) => ({
  enabled: true,
  title: { en: TITLE },
  sessionHours: 24,
  rememberDays: 30,
  ...over,
});
/** Reads the version, then sets. */
async function set(over: Record<string, unknown> = {}) {
  const { data } = await get();
  return answer<{ version: number }>(
    as('admin').call('portalSettings.set', { ...input(over), version: data.version }),
  );
}

beforeAll(async () => {
  ws = await crmWorkspace();
  await grantPortal(ws.tenantId);
  const email = `${unique('plain')}@example.test`;
  const seeded = await seedTenant({ subdomain: unique('pl'), plan: 'standard', users: [email] });
  const session = await signInAs(email, seeded.host);
  plain = { tenantId: seeded.tenantId, host: seeded.host, cookie: session.cookie };
}, 60_000);

afterAll(async () => {
  if (customHosts.length === 0) return;
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.tenant_domains where hostname = any($1::text[])', [customHosts]),
  );
});

describe('who may call', () => {
  it('refuses a member without manageMembers, on both procedures', async () => {
    for (const role of ['sales', 'viewer', 'limited'] as const) {
      expect((await as(role).call('portalSettings.get')).status, role).toBe(403);
      const body = { ...input(), version: 0 };
      expect((await as(role).call('portalSettings.set', body)).status, role).toBe(403);
    }
    expect((await get()).data.version).toBe(0);
  });

  it('answers NOT_FOUND while the feature portal is off', async () => {
    const client = app.as({ cookie: plain.cookie }, plain.host);
    expect((await client.call('portalSettings.get')).status).toBe(404);
    expect((await client.call('portalSettings.set', { ...input(), version: 0 })).status).toBe(404);
  });
});

describe('get and set', () => {
  it('gives the defaults with version 0 while there is no row', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.data.settings).toEqual({
      enabled: false,
      title: null,
      sessionHours: 12,
      rememberDays: 30,
    });
    expect(res.data.version).toBe(0);
  });

  it('writes the first row at version 1 and each change at the next version', async () => {
    const first = await set({ enabled: true });
    expect(first).toMatchObject({ status: 200, data: { version: 1 } });
    const read = await get();
    expect(read.data).toMatchObject({
      version: 1,
      settings: { enabled: true, title: { en: TITLE }, sessionHours: 24, rememberDays: 30 },
    });
    const second = await set({ title: null, rememberDays: null, sessionHours: 48 });
    expect(second.data.version).toBe(2);
    expect((await get()).data).toMatchObject({
      version: 2,
      settings: { enabled: true, title: null, sessionHours: 48, rememberDays: null },
    });
  });

  it('answers CONFLICT for a stale version and for version 0 once a row exists, changing nothing', async () => {
    const { data } = await get();
    const stale = await as('admin').call('portalSettings.set', {
      ...input({ sessionHours: 5 }),
      version: data.version - 1,
    });
    expect(stale.status).toBe(409);
    const zero = await as('admin').call('portalSettings.set', {
      ...input({ sessionHours: 5 }),
      version: 0,
    });
    expect(zero.status).toBe(409);
    const ahead = await as('admin').call('portalSettings.set', {
      ...input({ sessionHours: 5 }),
      version: data.version + 1,
    });
    expect(ahead.status).toBe(409);
    expect((await get()).data).toEqual(data);
  });

  it('refuses a title without English text or with a text over 100 characters', async () => {
    const { data } = await get();
    const issuesOf = async (title: unknown): Promise<[number, Issue[]]> => {
      const res = await as('admin').call('portalSettings.set', {
        ...input({ title }),
        version: data.version,
      });
      const body = res.data as { data?: { issues?: Issue[] } };
      return [res.status, body.data?.issues ?? []];
    };
    expect(await issuesOf({})).toEqual([422, [{ path: 'title', code: 'required' }]]);
    expect(await issuesOf({ en: '  ', fr: 'Portail' })).toEqual([
      422,
      [{ path: 'title', code: 'required' }],
    ]);
    expect(await issuesOf({ en: 'x'.repeat(101) })).toEqual([
      422,
      [{ path: 'title', code: 'too_long' }],
    ]);
    expect((await issuesOf({ en: 5 }))[0]).toBe(400);
    expect((await get()).data).toEqual(data);
  });

  it('refuses limits outside the ranges', async () => {
    const { data } = await get();
    for (const over of [
      { sessionHours: 0 },
      { sessionHours: 721 },
      { sessionHours: 1.5 },
      { rememberDays: 0 },
      { rememberDays: 91 },
    ]) {
      const res = await as('admin').call('portalSettings.set', {
        ...input(over),
        version: data.version,
      });
      expect([over, res.status]).toEqual([over, 400]);
    }
    expect((await get()).data).toEqual(data);
  });
});

describe('shorter limits cut existing sessions', () => {
  it('cuts each kind of session by its own limit and never lengthens one', async () => {
    await set({ enabled: true, sessionHours: 720, rememberDays: 90 });
    const ids = await seedSessions();
    expect(await lifetimes()).toMatchObject({
      [ids.plainId]: 60,
      [ids.rememberId]: 610,
      [ids.shortId]: 2,
    });
    await set({ sessionHours: 24, rememberDays: 2 });
    expect(await lifetimes()).toMatchObject({
      [ids.plainId]: 24,
      [ids.rememberId]: 48,
      [ids.shortId]: 2,
    });
    // Longer limits lengthen nothing.
    await set({ sessionHours: 100, rememberDays: 10 });
    expect(await lifetimes()).toMatchObject({
      [ids.plainId]: 24,
      [ids.rememberId]: 48,
      [ids.shortId]: 2,
    });
    // Without a "stay signed in" limit, a remember session follows the session hours.
    await set({ sessionHours: 5, rememberDays: null });
    expect(await lifetimes()).toMatchObject({
      [ids.plainId]: 5,
      [ids.rememberId]: 5,
      [ids.shortId]: 2,
    });
    expect(await count('portal_codes')).toBe(1);
  });
});

describe('switching off', () => {
  it('deletes every session and code of the tenant at once, and the portal host answers 404', async () => {
    const sub = ws.host.split('.')[0] as string;
    const portal = portalApp().as(null, portalHostFor(sub));
    expect((await set({ enabled: true })).status).toBe(200);
    await seedSessions();
    expect((await portal.get('/api/portal/bootstrap')).status).toBe(200);
    expect(await count('portal_sessions')).toBeGreaterThan(0);
    expect(await count('portal_codes')).toBeGreaterThan(0);
    const off = await set({ enabled: false });
    expect(off.status).toBe(200);
    expect(await count('portal_sessions')).toBe(0);
    expect(await count('portal_codes')).toBe(0);
    expect((await portal.get('/api/portal/bootstrap')).status).toBe(404);
    expect((await get()).data.settings.enabled).toBe(false);
    // On again: the portal answers, with no session left from before.
    await set({ enabled: true });
    expect((await portal.get('/api/portal/bootstrap')).status).toBe(200);
    expect(await count('portal_sessions')).toBe(0);
  });
});

describe('portalUrl', () => {
  it("is the address on the tenant's own subdomain, also on a custom domain", async () => {
    const sub = ws.host.split('.')[0] as string;
    const expected = portalUrlFor(sub, '/');
    expect((await get()).data.portalUrl).toBe(expected);
    const custom = `${unique('cd')}.customer.example.test`;
    customHosts.push(custom);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
         values ($1, $2::uuid, 'custom', 'active', now())`,
        [custom, ws.tenantId],
      ),
    );
    const session = await signInAs(ws.members.admin.email, custom);
    const res = await answer<Settings>(app.as(session, custom).call('portalSettings.get'));
    expect(res.status).toBe(200);
    expect(res.data.portalUrl).toBe(expected);
    expect(res.data.portalUrl).not.toContain(custom.split('.')[0] as string);
  });
});

describe('audit and events', () => {
  it('keep the title text out of the audit detail and the event payload', async () => {
    const { data } = await get();
    const res = await set({ title: { en: `${TITLE} again` }, sessionHours: 7 });
    expect(res.data.version).toBe(data.version + 1);
    const audit = await owned<{ detail: unknown; object_kind: string }>(
      `select detail, object_kind from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1::uuid and action = 'portal.settings.set'`,
      [ws.tenantId],
    );
    expect(audit.length).toBeGreaterThan(0);
    expect(JSON.stringify(audit)).not.toContain('Planted portal title');
    expect(audit.map((a) => a.detail)).toContainEqual({
      enabled: true,
      titleSet: true,
      sessionHours: 7,
      rememberDays: 30,
      version: res.data.version,
    });
    const events = await owned<{ payload: unknown }>(
      `select payload from ${OUTBOX_SOURCE} o
        where tenant_id = $1::uuid and topic = 'portal.settings.changed'`,
      [ws.tenantId],
    );
    expect(events.length).toBe(audit.length);
    expect(JSON.stringify(events)).not.toContain('Planted portal title');
    expect(events.map((e) => e.payload)).toContainEqual({ version: res.data.version });
  });
});
