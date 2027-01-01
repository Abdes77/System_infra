// Containment of the two identities (KP1, docs/design/part-20.md 2.1, 2.7, 4.2, 4.3, 5.2;
// tenancy §6.7): a member's cookie is nobody on a portal host, a portal cookie is nobody on a
// workspace host or on another tenant's portal host; no member procedure and no `/api/auth/*` path
// exists on a portal host, and no portal path on a workspace host; a disabled or removed portal
// user's session is refused at the next request; in the read-only stage `portal.profileSet` is
// refused while `portal.me` answers; `portal.me` and `portal.profileSet` themselves (one
// `commitChange`, no address in the event). Both apps are called in process. Tenants of this file
// only; the fake inbox only through the helpers (`readFakeInboxSince`).
import { createHash } from 'node:crypto';
import { contract, contractToJson } from '@erp/api-contract';
import { commitVersion } from '@erp/config/server';
import { AUDIT_LOG_SOURCE, type DbTarget, getTenantDb, OUTBOX_SOURCE, platformApi } from '@erp/db';
import { createTestTenant, purgeTenant, type TestTenant, withConn } from '@erp/db/testing';
import { call, ORPCError } from '@orpc/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AUTH_ALLOWED, AUTH_BASE_PATH } from '../../src/auth/allow-list.ts';
import { permissionsVersion } from '../../src/context.ts';
import type { PortalContext, PortalUserInfo } from '../../src/portal/context.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalProcedures } from '../../src/portal/procedures.ts';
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

const DAY = 86_400_000;
const tag = Math.random().toString(36).slice(2, 8);
const mail = (name: string): string => `${name}-${tag}@containment.test`;

/** One statement on a tenant's database as the migrator, inside the tenant's setting. */
async function tsql<R extends Record<string, unknown>>(
  tenantId: string,
  target: DbTarget,
  text: string,
  params: unknown[] = [],
): Promise<R[]> {
  return withConn('migrator', target, async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = await c.query<R>(text, params);
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/** Tenant A: a workspace with a member and a portal; B and R: portals only. */
let a: SeededTenant;
/** `seedTenant` makes its tenant in the default tenant database. */
const aTarget: DbTarget = 'tenant';
let b: TestTenant;
let restricted: TestTenant;
let member: TestSession;
let aPortalHost: string;
let bPortalHost: string;
let rPortalHost: string;
let portalA: { cookie: string; portalUserId: string };
let portalR: { cookie: string; portalUserId: string };

beforeAll(async () => {
  const owner = mail('owner');
  [a, b, restricted] = await Promise.all([
    seedTenant({ subdomain: `kpa${tag}`, plan: 'standard', users: [owner] }),
    createTestTenant(),
    createTestTenant(),
  ]);
  // A has a published configuration; the portals of B and R stay without one.
  await commitVersion(
    getTenantDb(a.tenantId),
    { userId: null, staffId: null, requestId: `seed-${tag}` },
    {
      source: 'provision',
      expectedVersion: null,
      pins: [],
      doc: { schemaVersion: 2, objects: [] },
    },
  );
  aPortalHost = portalHostFor(a.subdomain);
  bPortalHost = portalHostFor(b.subdomain);
  rPortalHost = portalHostFor(restricted.subdomain);
  await Promise.all([
    seedPortalUser({ tenantId: a.tenantId, email: mail('alice'), name: 'Alice' }),
    seedPortalUser({ tenantId: b.tenantId, email: mail('bob'), name: 'Bob' }),
    seedPortalUser({ tenantId: restricted.tenantId, email: mail('rita'), name: 'Rita' }),
  ]);
  [member, portalA, portalR] = await Promise.all([
    signInAs(owner, a.host),
    portalSignIn(mail('alice'), aPortalHost),
    portalSignIn(mail('rita'), rPortalHost),
  ]);
});

afterAll(async () => {
  for (const id of [a?.tenantId, b?.tenantId, restricted?.tenantId]) {
    if (id) await purgeTenant(id);
  }
});

type Me = {
  portalUser: { id: string; name: string; email: string } | null;
  link: unknown;
  tenant: { id: string; name: string };
  record: unknown;
  features: string[];
  permissionsVersion: number;
  configVersion: number;
  locked: boolean;
};

const codeOf = (data: unknown): string | undefined => (data as { code?: string }).code;

describe('the identities never mix', () => {
  it("a member's cookie on its tenant's portal host: portal.me 401", async () => {
    const res = await portalApp().as(member, aPortalHost).call('portal.me');
    expect(res.status).toBe(401);
    expect(codeOf(res.data)).toBe('UNAUTHENTICATED');
    // The member's own API still takes it: the cookie is valid, just not here.
    expect((await testApp().as(member, a.host).call('me.get')).status).toBe(200);
  });

  it("a portal cookie on its tenant's workspace host: me.get 401", async () => {
    const res = await testApp().as(portalA, a.host).call('me.get');
    expect(res.status).toBe(401);
    expect(codeOf(res.data)).toBe('UNAUTHENTICATED');
    expect((await portalApp().as(portalA, aPortalHost).call('portal.me')).status).toBe(200);
  });

  it("a portal cookie on another tenant's portal host: 401", async () => {
    const app = portalApp();
    const me = await app.as(portalA, bPortalHost).call('portal.me');
    expect(me.status).toBe(401);
    expect(codeOf(me.data)).toBe('UNAUTHENTICATED');
    const set = await app.as(portalA, bPortalHost).call('portal.profileSet', { name: 'Mallory' });
    expect(set.status).toBe(401);
  });

  it('no cookie, and a forged cookie, on a portal host: 401', async () => {
    const app = portalApp();
    expect((await app.as(null, aPortalHost).call('portal.me')).status).toBe(401);
    const forged = { cookie: `__Host-erp_portal=${'A'.repeat(43)}` };
    expect((await app.as(forged, aPortalHost).call('portal.me')).status).toBe(401);
  });
});

describe('the paths of one API do not exist on the other', () => {
  it('every procedure path of the tenant contract on a portal host: 404', async () => {
    const client = portalApp().as({ cookie: `${member.cookie}; ${portalA.cookie}` }, aPortalHost);
    const paths = contractToJson(contract).procedures.map((p) => p.path);
    expect(paths.length).toBeGreaterThan(100);
    const refused: string[] = [];
    for (const path of paths) {
      const res = await client.call(path, {});
      if (res.status !== 404) refused.push(`${path}: ${res.status}`);
    }
    expect(refused).toEqual([]);
  });

  it('every /api/auth/* path of AUTH_ALLOWED on a portal host: 404', async () => {
    const client = portalApp().as({ cookie: `${member.cookie}; ${portalA.cookie}` }, aPortalHost);
    for (const route of AUTH_ALLOWED) {
      const [method, path] = route.split(' ') as [string, string];
      const url = `${AUTH_BASE_PATH}${path}`;
      const res = method === 'GET' ? await client.get(url) : await client.post(url, {});
      expect(res.status, route).toBe(404);
    }
  });

  it('every portal path on a workspace host: 404', async () => {
    const app = testApp();
    const cookie = `${member.cookie}; ${portalA.cookie}`;
    const send = (method: 'GET' | 'POST', path: string) =>
      app.fetch(
        new Request(`https://${a.host}${path}`, {
          method,
          headers: {
            origin: `https://${a.host}`,
            cookie,
            ...(method === 'POST' ? { 'content-type': 'application/json' } : {}),
          },
          ...(method === 'POST' ? { body: JSON.stringify({ json: {} }) } : {}),
          redirect: 'manual',
        }),
      );
    const paths: ['GET' | 'POST', string][] = [
      ['GET', '/api/portal/bootstrap'],
      ['GET', '/api/portal/logo'],
      ['POST', '/api/portal/signin/start'],
      ['POST', '/api/portal/signin/verify'],
      ['POST', '/api/portal/signout'],
      ['POST', '/api/rpc/portal/me'],
      ['POST', '/api/rpc/portal/profileSet'],
    ];
    for (const [method, path] of paths) {
      expect((await send(method, path)).status, `${method} ${path}`).toBe(404);
    }
  });
});

describe('a portal user who loses access', () => {
  it("a disabled portal user's session: 401 at the next request", async () => {
    const email = mail('dora');
    await seedPortalUser({ tenantId: a.tenantId, email });
    const session = await portalSignIn(email, aPortalHost);
    const app = portalApp();
    expect((await app.as(session, aPortalHost).call('portal.me')).status).toBe(200);
    await tsql(
      a.tenantId,
      aTarget,
      `update tenant.portal_users set status = 'disabled' where tenant_id = $1::uuid and id = $2::uuid`,
      [a.tenantId, session.portalUserId],
    );
    expect((await app.as(session, aPortalHost).call('portal.me')).status).toBe(401);
    const set = await app.as(session, aPortalHost).call('portal.profileSet', { name: 'Dora' });
    expect(set.status).toBe(401);
  });

  it("a removed portal user's session: 401 at the next request", async () => {
    const email = mail('remy');
    await seedPortalUser({ tenantId: a.tenantId, email });
    const session = await portalSignIn(email, aPortalHost);
    const app = portalApp();
    expect((await app.as(session, aPortalHost).call('portal.me')).status).toBe(200);
    await tsql(
      a.tenantId,
      aTarget,
      'delete from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid',
      [a.tenantId, session.portalUserId],
    );
    expect((await app.as(session, aPortalHost).call('portal.me')).status).toBe(401);
  });
});

describe('portal.me and portal.profileSet', () => {
  it('portal.me: the portal user, the tenant, the portal features, versions, not locked', async () => {
    const res = await portalApp().as(portalA, aPortalHost).call('portal.me');
    expect(res.status).toBe(200);
    const me = res.data as Me;
    const [row] = await tsql<{ version: number }>(
      a.tenantId,
      aTarget,
      'select version from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid',
      [a.tenantId, portalA.portalUserId],
    );
    const [state] = await tsql<{ published_version: number }>(
      a.tenantId,
      aTarget,
      'select published_version from tenant.config_state where tenant_id = $1::uuid',
      [a.tenantId],
    );
    expect(state?.published_version).toBe(1);
    const rowHash = createHash('sha256')
      .update(JSON.stringify([null, row?.version]))
      .digest('hex');
    expect(me).toEqual({
      portalUser: { id: portalA.portalUserId, name: 'Alice', email: mail('alice') },
      link: null,
      tenant: { id: a.tenantId, name: `Test ${a.subdomain}` },
      record: null,
      features: ['core', 'portal'],
      permissionsVersion: permissionsVersion([], 1, rowHash),
      configVersion: 1,
      locked: false,
    });
  });

  it('portal.profileSet: trims the name, one audit row and one event of ids only', async () => {
    const email = mail('pat');
    await seedPortalUser({ tenantId: a.tenantId, email, name: 'Pat' });
    const session = await portalSignIn(email, aPortalHost);
    const client = portalApp().as(session, aPortalHost);
    const before = (await client.call('portal.me')).data as Me;
    const versionOf = async (): Promise<number | undefined> =>
      (
        await tsql<{ version: number }>(
          a.tenantId,
          aTarget,
          'select version from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid',
          [a.tenantId, session.portalUserId],
        )
      )[0]?.version;
    const versionBefore = await versionOf();

    const res = await client.call('portal.profileSet', { name: '  Pat Example  ' });
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ name: 'Pat Example' });

    const after = (await client.call('portal.me')).data as Me;
    expect(after.portalUser?.name).toBe('Pat Example');
    expect(after.permissionsVersion).not.toBe(before.permissionsVersion);
    expect(await versionOf()).toBe((versionBefore ?? 0) + 1);

    const audit = await tsql<{
      actor_user_id: string;
      object_id: string;
      detail: unknown;
      request_id: string;
    }>(
      a.tenantId,
      aTarget,
      `select actor_user_id, object_id, detail, request_id from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1::uuid and action = 'portal.user.profile' and object_id = $2`,
      [a.tenantId, session.portalUserId],
    );
    expect(audit).toEqual([
      {
        actor_user_id: session.portalUserId,
        object_id: session.portalUserId,
        detail: { portalUserId: session.portalUserId },
        // A portal request's own id (T20AS15, design 5.4).
        request_id: expect.stringMatching(/^p-[0-9a-f-]{36}$/),
      },
    ]);
    const events = await tsql<{ payload: unknown }>(
      a.tenantId,
      aTarget,
      `select payload from ${OUTBOX_SOURCE} o
        where tenant_id = $1::uuid and topic = 'portal.user.updated'
          and payload ->> 'portalUserId' = $2`,
      [a.tenantId, session.portalUserId],
    );
    expect(events).toEqual([{ payload: { portalUserId: session.portalUserId } }]);
    expect(JSON.stringify(events)).not.toContain('@');
  });

  it('portal.profileSet for a user disabled after the session read: 401, nothing written', async () => {
    // The stage read the session while the user was active; the write finds them disabled.
    const email = mail('dina');
    const { portalUserId } = await seedPortalUser({
      tenantId: a.tenantId,
      email,
      name: 'Dina',
      status: 'disabled',
    });
    const stale: PortalUserInfo = {
      id: portalUserId,
      name: 'Dina',
      email,
      status: 'active',
      recordTypeId: null,
      recordId: null,
      roleIds: [],
      version: 1,
      sessionId: portalUserId,
      expiresAt: new Date(Date.now() + DAY),
    };
    const context = {
      db: getTenantDb(a.tenantId),
      portalUser: stale,
      actor: { userId: portalUserId, staffId: null, requestId: `p-${tag}` },
    } as unknown as PortalContext;
    const error = await call(portalProcedures.profileSet, { name: 'Mallory' }, { context }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ORPCError);
    expect((error as ORPCError<string, unknown>).code).toBe('UNAUTHENTICATED');
    const [row] = await tsql<{ name: string; version: number }>(
      a.tenantId,
      aTarget,
      'select name, version from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid',
      [a.tenantId, portalUserId],
    );
    expect(row).toEqual({ name: 'Dina', version: 1 });
    const audit = await tsql(
      a.tenantId,
      aTarget,
      `select 1 from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1::uuid and action = 'portal.user.profile' and object_id = $2`,
      [a.tenantId, portalUserId],
    );
    expect(audit).toEqual([]);
  });

  it('portal.profileSet with a session ended after the session read: 401, nothing written', async () => {
    // The user is still active, but the session the stage read is gone (sign-out,
    // `portalUsers.sessionsEnd`, a new address): the write changes nothing (T20AS15).
    const email = mail('enid');
    await seedPortalUser({ tenantId: a.tenantId, email, name: 'Enid' });
    const session = await portalSignIn(email, aPortalHost);
    const client = portalApp().as(session, aPortalHost);
    const me = (await client.call('portal.me')).data as Me;
    expect(me.portalUser?.name).toBe('Enid');
    const [live] = await tsql<{ id: string; version: number }>(
      a.tenantId,
      aTarget,
      `select s.id::text as id, u.version from tenant.portal_sessions s
         join tenant.portal_users u on u.tenant_id = s.tenant_id and u.id = s.portal_user_id
        where s.tenant_id = $1::uuid and s.portal_user_id = $2::uuid`,
      [a.tenantId, session.portalUserId],
    );
    const read: PortalUserInfo = {
      id: session.portalUserId,
      name: 'Enid',
      email,
      status: 'active',
      recordTypeId: null,
      recordId: null,
      roleIds: [],
      version: live?.version ?? 0,
      sessionId: live?.id ?? '',
      expiresAt: new Date(Date.now() + DAY),
    };
    await tsql(
      a.tenantId,
      aTarget,
      'delete from tenant.portal_sessions where tenant_id = $1::uuid and id = $2::uuid',
      [a.tenantId, live?.id],
    );
    const context = {
      db: getTenantDb(a.tenantId),
      portalUser: read,
      actor: { userId: session.portalUserId, staffId: null, requestId: `p-${tag}-ended` },
    } as unknown as PortalContext;
    const error = await call(portalProcedures.profileSet, { name: 'Mallory' }, { context }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ORPCError);
    expect((error as ORPCError<string, unknown>).code).toBe('UNAUTHENTICATED');
    const [row] = await tsql<{ name: string; version: number }>(
      a.tenantId,
      aTarget,
      'select name, version from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid',
      [a.tenantId, session.portalUserId],
    );
    expect(row).toEqual({ name: 'Enid', version: live?.version });
    const audit = await tsql(
      a.tenantId,
      aTarget,
      `select 1 from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1::uuid and action = 'portal.user.profile' and object_id = $2`,
      [a.tenantId, session.portalUserId],
    );
    expect(audit).toEqual([]);
    expect((await client.call('portal.me')).status).toBe(401);
  });

  it('portal.profileSet refuses an empty and a too long name, and writes nothing', async () => {
    const client = portalApp().as(portalA, aPortalHost);
    for (const name of ['   ', 'x'.repeat(101)]) {
      const res = await client.call('portal.profileSet', { name });
      expect(res.status, JSON.stringify(name)).toBe(400);
    }
    expect(((await client.call('portal.me')).data as Me).portalUser?.name).toBe('Alice');
  });

  it('restricted: portal.profileSet TENANT_READ_ONLY while portal.me answers', async () => {
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
         values ($1::uuid, $2, now())
         on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
        [restricted.tenantId, new Date(Date.now() - 15 * DAY)],
      ),
    );
    expect((await platformApi().billing_stage(restricted.tenantId)).stage).toBe('restricted');
    // A new app: its tenant state is read fresh.
    const client = portalApp().as(portalR, rPortalHost);
    const me = await client.call('portal.me');
    expect(me.status).toBe(200);
    expect((me.data as Me).locked).toBe(false);
    const set = await client.call('portal.profileSet', { name: 'Rita Read' });
    expect(set.status).toBe(402);
    expect(codeOf(set.data)).toBe('TENANT_READ_ONLY');
    const [user] = await tsql<{ name: string }>(
      restricted.tenantId,
      restricted.target,
      'select name from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid',
      [restricted.tenantId, portalR.portalUserId],
    );
    expect(user?.name).toBe('Rita');
  });
});
