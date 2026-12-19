// K1, T20E (docs/design/part-20.md 5.2): a tenant's own portal names. B cannot request A's name,
// nor verify or remove it, and A's row and sessions stay as they were; a workspace hostname (A's
// subdomain host, A's active workspace custom domain) never becomes a portal name of A or B, and
// A's portal name never a workspace domain of A or B; after removal, and after removal and a new
// activation of the name, the old token is refused on the name and on A's default portal host, A
// keeps no session of that host, B's row with the same `host` string is untouched and A's session
// on its default host still works.
//
// "Another process" is this one with the drop of a removed name switched off: the name still
// resolves from the 30 s cache (as it does in every other process until its entry ages out), so
// the refusal on the name is the session read's (401), not the host's. Tenants and names of this
// file only.
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setMockDomains } from '../../src/adapters/hosting.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { dropPortalDomain } from '../../src/portal/host.ts';
import {
  portalApp,
  portalSignIn,
  seedPortalUser,
  type TestSession,
  testApp,
} from '../../src/testing.ts';
import { crmWorkspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

const stale = vi.hoisted(() => ({ keep: false }));
vi.mock('../../src/portal/host.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/portal/host.ts')>();
  return {
    ...original,
    // While `stale.keep` is set, a removed name stays in this process's cache, as in another one.
    dropPortalDomain: (hostname: string) => {
      if (!stale.keep) original.dropPortalDomain(hostname);
    },
  };
});

afterEach(() => {
  stale.keep = false;
});

interface Side {
  tenantId: string;
  host: string;
  subdomain: string;
  owner: TestSession;
  portalUserId: string;
}

const run = unique('k1pd');
const app = testApp();
/** A's portal name, A's workspace custom domain, and B's planted session row's id. */
const names = { portal: `help.${run}.example.test`, workspace: `shop.${run}.example.test` };
const plantedB = newId();
let a: Side;
let b: Side;
let email: string;
let defaultHost: string;
let onName: { cookie: string };
let onDefault: { cookie: string };

/** A CRM workspace whose admin calls the member API, with an active portal user. */
async function side(label: string): Promise<Side> {
  const w = await crmWorkspace();
  for (const key of ['portal.domains', 'domains.custom']) {
    await grantTenantFeature(w.tenantId, key);
  }
  const user = `${label}-${run}@example.test`;
  const { portalUserId } = await seedPortalUser({
    tenantId: w.tenantId,
    email: user,
    status: 'active',
  });
  if (label === 'a') email = user;
  return {
    tenantId: w.tenantId,
    host: w.host,
    subdomain: w.host.split('.')[0] as string,
    owner: w.members.admin.session,
    portalUserId,
  };
}

/** A query in a tenant's database as the migrator. */
async function inTenant<T>(tenantId: string, text: string, params: unknown[]): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = (await c.query(text, params)) as T[];
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

interface SessionRow {
  id: string;
  portal_user_id: string;
  token_hash: string;
  host: string;
  remember: boolean;
  user_agent: string | null;
  created_at: Date;
  expires_at: Date;
}
const sessionsOf = (t: Side, host: string) =>
  inTenant<SessionRow>(
    t.tenantId,
    `select id, portal_user_id, token_hash, host, remember, user_agent, created_at, expires_at
       from tenant.portal_sessions where tenant_id = $1::uuid and host = $2 order by id`,
    [t.tenantId, host],
  );
async function plant(t: Side, row: SessionRow): Promise<void> {
  await inTenant(
    t.tenantId,
    `insert into tenant.portal_sessions
       (tenant_id, id, portal_user_id, token_hash, host, remember, user_agent, created_at, expires_at)
     values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9)`,
    [
      t.tenantId,
      row.id,
      row.portal_user_id,
      row.token_hash,
      row.host,
      row.remember,
      row.user_agent,
      row.created_at,
      row.expires_at,
    ],
  );
}

const call = (t: Side, procedure: string, input?: unknown) =>
  app.as(t.owner, t.host).call(procedure, input);
const portalNames = async (t: Side) =>
  (
    (await call(t, 'portalDomains.list')).data as {
      domains: { hostname: string; status: string }[];
    }
  ).domains;
const reasonOf = (data: unknown) => (data as { data?: { reason?: string } }).data?.reason;
const issuesOf = (data: unknown) =>
  (data as { data?: { issues?: { path: string; code: string }[] } }).data?.issues;

/** Requests and activates A's portal name (the mock verifies it). */
async function connectPortalName(): Promise<void> {
  expect((await call(a, 'portalDomains.request', { hostname: names.portal })).status).toBe(200);
  const verified = await call(a, 'portalDomains.verify', { hostname: names.portal });
  expect((verified.data as { status: string }).status).toBe('active');
}

beforeAll(async () => {
  [a, b] = await Promise.all([side('a'), side('b')]);
  defaultHost = portalHostFor(a.subdomain);
  setMockDomains({
    [names.portal]: { verified: true },
    [names.workspace]: { verified: true },
  });
  await connectPortalName();
  expect((await call(a, 'domains.request', { hostname: names.workspace })).status).toBe(200);
  const ws = await call(a, 'domains.verify', { hostname: names.workspace });
  expect((ws.data as { status: string }).status).toBe('active');
  onName = await portalSignIn(email, names.portal);
  onDefault = await portalSignIn(email, defaultHost);
  // B's session row whose `host` is A's portal name, written as erp_migrator.
  await plant(b, {
    id: plantedB,
    portal_user_id: b.portalUserId,
    token_hash: `k1-planted-${run}`,
    host: names.portal,
    remember: false,
    user_agent: null,
    created_at: new Date(),
    expires_at: new Date(Date.now() + 3_600_000),
  });
}, 60_000);

afterAll(async () => {
  await call(a, 'portalDomains.remove', { hostname: names.portal });
  await call(a, 'domains.remove', { hostname: names.workspace });
  await inTenant(
    b.tenantId,
    'delete from tenant.portal_sessions where tenant_id = $1::uuid and id = $2::uuid',
    [b.tenantId, plantedB],
  );
});

const me = (session: { cookie: string }, host: string) =>
  portalApp().as(session, host).call('portal.me');

/** The old token is refused on the name and on A's default host; A's default session works. */
async function expectEnded(): Promise<void> {
  for (const host of [names.portal, defaultHost]) {
    const answer = await me(onName, host);
    expect(answer.status, host).toBe(401);
    expect((answer.data as { code?: string }).code, host).toBe('UNAUTHENTICATED');
  }
  expect(await sessionsOf(a, names.portal)).toEqual([]);
  expect((await sessionsOf(b, names.portal)).map((r) => r.id)).toEqual([plantedB]);
  expect((await me(onDefault, defaultHost)).status).toBe(200);
}

describe('T20E: own portal names', () => {
  it("T20E: B cannot request, verify or remove A's portal name; A's row and sessions are unchanged", async () => {
    const before = await sessionsOf(a, names.portal);
    expect(before).toHaveLength(1);
    const requested = await call(b, 'portalDomains.request', { hostname: names.portal });
    expect(requested.status).toBe(409);
    expect(reasonOf(requested.data)).toBe('hostname_taken');
    for (const path of ['portalDomains.verify', 'portalDomains.remove']) {
      const answer = await call(b, path, { hostname: names.portal });
      expect(answer.status, path).toBe(404);
      expect((answer.data as { code?: string }).code, path).toBe('NOT_FOUND');
    }
    expect(await portalNames(b)).toEqual([]);
    expect(await portalNames(a)).toEqual([
      expect.objectContaining({ hostname: names.portal, status: 'active' }),
    ]);
    expect(await sessionsOf(a, names.portal)).toEqual(before);
    expect((await me(onName, names.portal)).status).toBe(200);
  });

  it("T20E: a workspace hostname never becomes a portal name of A or B, and A's portal name never a workspace domain", async () => {
    for (const t of [a, b]) {
      // A's subdomain host and A's default portal host: at or under the platform's domains.
      for (const host of [a.host, defaultHost]) {
        const answer = await call(t, 'portalDomains.request', { hostname: host });
        expect(answer.status, host).toBe(422);
        expect(issuesOf(answer.data), host).toEqual([{ path: 'hostname', code: 'reserved' }]);
      }
      // A's active workspace custom domain: taken.
      const workspace = await call(t, 'portalDomains.request', { hostname: names.workspace });
      expect(workspace.status).toBe(409);
      expect(reasonOf(workspace.data)).toBe('hostname_taken');
      // A's portal name as a workspace domain: taken.
      const portal = await call(t, 'domains.request', { hostname: names.portal });
      expect(portal.status).toBe(409);
      expect(reasonOf(portal.data)).toBe('hostname_taken');
    }
    expect(await portalNames(b)).toEqual([]);
    expect((await portalNames(a)).map((d) => d.hostname)).toEqual([names.portal]);
    const workspaceNames = (t: Side) =>
      call(t, 'domains.list').then((r) =>
        (r.data as { domains: { hostname: string }[] }).domains.map((d) => d.hostname),
      );
    expect(await workspaceNames(a)).toEqual([names.workspace]);
    expect(await workspaceNames(b)).toEqual([]);
  });

  it("T20E: after removal the old token gets 401 on the name and on A's default host; A has no session of that host, B's row is untouched", async () => {
    // The name is in this process's cache; removal leaves it there, as another process would.
    expect((await me(onName, names.portal)).status).toBe(200);
    stale.keep = true;
    expect((await call(a, 'portalDomains.remove', { hostname: names.portal })).status).toBe(200);
    await expectEnded();
    stale.keep = false;
    dropPortalDomain(names.portal);
  });

  it('T20E: after removal and a new activation, the old token is still refused, and a session left on the name before it is gone', async () => {
    // A crash between the removal and the end of its sessions: A's row on the name is back.
    const left: SessionRow = {
      id: newId(),
      portal_user_id: (await sessionsOf(a, defaultHost))[0]?.portal_user_id as string,
      token_hash: `k1-left-${run}`,
      host: names.portal,
      remember: false,
      user_agent: null,
      created_at: new Date(),
      expires_at: new Date(Date.now() + 3_600_000),
    };
    await plant(a, left);
    await connectPortalName();
    await expectEnded();
    const [activation] = await inTenant<{ detail: { sessionsEnded?: number } }>(
      a.tenantId,
      `select detail from tenant.audit_log
        where tenant_id = $1::uuid and object_id = $2 and action = 'portal.domain.activate'
        order by at desc, id desc limit 1`,
      [a.tenantId, names.portal],
    );
    expect(activation?.detail.sessionsEnded).toBe(1);
  });
});
