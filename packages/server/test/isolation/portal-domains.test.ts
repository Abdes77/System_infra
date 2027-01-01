// K1, T20E (docs/design/part-20.md 5.2): a tenant's own portal names. B cannot request A's name,
// nor verify or remove it, and A's row and sessions stay as they were; a workspace hostname (A's
// subdomain host, A's active workspace custom domain) never becomes a portal name of A or B, and
// A's portal name never a workspace domain of A or B; after removal, and after removal and a new
// activation of the name, the old token is refused on the name and on A's default portal host, A
// keeps no session of that host, B's row with the same `host` string is untouched and A's session
// on its default host still works.
//
// T20ES04 (the hardening pass, design 5.4) adds: a session token planted for one of A's two hosts
// is refused on the other; the six functions as erp_client with B's id reach no row of A;
// `domain_activate` and `portal_domain_activate` never make one name active in both tables; a
// portal request and `provision_tenant` for one hostname, at the same time, leave it in one table
// (the second waits on the hostname lock, migration 2003); the reserved name `portal` and its
// look-alikes are refused by `signup.start`, `signup_create` and `provision_tenant`, and the guard
// of migration 2002 refuses a database where a tenant has it.
//
// "Another process" is this one with the drop of a removed name switched off: the name still
// resolves from the 30 s cache (as it does in every other process until its entry ages out), so
// the refusal on the name is the session read's (401), not the host's. Tenants and names of this
// file only.
import { readFileSync } from 'node:fs';
import { newId } from '@erp/db/id';
import { grantTenantFeature, pollUntil, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setMockDomains } from '../../src/adapters/hosting.ts';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { dropPortalDomain } from '../../src/portal/host.ts';
import { newPortalToken, portalCookieName, portalTokenHash } from '../../src/portal/session.ts';
import {
  portalApp,
  portalSignIn,
  seedPortalUser,
  signInAs,
  type TestSession,
  testApp,
} from '../../src/testing.ts';
import { crmWorkspace } from '../procedures/support.ts';
import { APP_HOST, unique } from '../request-path/support.ts';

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
/** Names the SQL cases make under this file's parent (deleted at the end). */
const sqlNames: string[] = [];
const sqlName = (label: string): string => {
  const hostname = `${label}.${run}.example.test`;
  sqlNames.push(hostname);
  return hostname;
};
const asMigrator = (text: string, params: unknown[] = []): Promise<Record<string, unknown>[]> =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const asClient = (text: string, params: unknown[] = []): Promise<Record<string, unknown>[]> =>
  withConn('client', 'platform', (c) => c.query(text, params));
/** The SQLSTATE and message a call is refused with, or `ok`. */
const refusal = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'ok',
    (e: { code?: string; message?: string }) => `${e.code}:${e.message}`,
  );
const PORTAL_REQUEST = 'select * from platform_api.portal_domain_request($1::uuid, $2::text)';
const PORTAL_ACTIVATE = 'select * from platform_api.portal_domain_activate($1::uuid, $2::text)';
const PROVISION =
  'select platform_api.provision_tenant($1::uuid, $2::uuid, $3::uuid, $4::text) as id';
/** The status of the name in each domain table, null where the table does not hold it. */
const holders = async (hostname: string) =>
  (
    await asMigrator(
      `select (select string_agg(status, ',') from platform.tenant_domains where hostname = $1)
                as workspace,
              (select string_agg(status, ',') from platform.portal_domains where hostname = $1)
                as portal`,
      [hostname],
    )
  )[0];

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

/** Signups and tenants the provisioning cases made; deleted again at the end. */
const provisioned = { signups: [] as string[], tenants: [] as string[] };

afterAll(async () => {
  await call(a, 'portalDomains.remove', { hostname: names.portal });
  await call(a, 'domains.remove', { hostname: names.workspace });
  await inTenant(
    b.tenantId,
    'delete from tenant.portal_sessions where tenant_id = $1::uuid and id = $2::uuid',
    [b.tenantId, plantedB],
  );
  // The names, signups and tenants the SQL cases made (no tenant database rows: provisioning
  // here writes platform rows only).
  const { signups, tenants } = provisioned;
  await asMigrator('delete from platform.portal_domains where hostname = any($1::text[])', [
    sqlNames,
  ]);
  await asMigrator('delete from platform.tenant_domains where hostname = any($1::text[])', [
    sqlNames,
  ]);
  await asMigrator('delete from platform.funnel_events where signup_id = any($1::uuid[])', [
    signups,
  ]);
  await asMigrator('delete from platform.signups where id = any($1::uuid[])', [signups]);
  for (const table of ['tenant_billing', 'tenant_domains']) {
    await asMigrator(`delete from platform.${table} where tenant_id = any($1::uuid[])`, [tenants]);
  }
  await asMigrator('delete from platform.tenants where id = any($1::uuid[])', [tenants]);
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

/** A workspace subdomain of the shape of a test tenant's, and its address under a parent of its own. */
function paidName(parent: string): { subdomain: string; hostname: string } {
  const subdomain = `t${newId().replaceAll('-', '').slice(-14)}`;
  return { subdomain, hostname: sqlName(`${subdomain}.${parent}`) };
}

/** A `paid` signup for `subdomain`, written as erp_migrator (deleted at the end). */
async function paidSignup(subdomain: string): Promise<string> {
  const id = newId();
  provisioned.signups.push(id);
  await asMigrator(
    `insert into platform.signups
       (id, email, user_id, company_name, subdomain, plan_key, seats, status, created_at)
     select $1::uuid, $2, null, 'T20E', $3, t.plan_key, 1, 'paid', now()
       from platform.tenants t where t.id = $4::uuid`,
    [id, `signup-${run}@example.test`, subdomain, a.tenantId],
  );
  return id;
}

/** Deletes the platform rows `provision_tenant` wrote for `tenantId`. */
async function dropProvisioned(tenantId: string): Promise<void> {
  await asMigrator('update platform.signups set tenant_id = null where tenant_id = $1::uuid', [
    tenantId,
  ]);
  await asMigrator(
    'update platform.funnel_events set tenant_id = null where tenant_id = $1::uuid',
    [tenantId],
  );
  for (const table of ['tenant_billing', 'tenant_domains']) {
    await asMigrator(`delete from platform.${table} where tenant_id = $1::uuid`, [tenantId]);
  }
  await asMigrator('delete from platform.tenants where id = $1::uuid', [tenantId]);
}

/**
 * Connection 1 runs `first` in an open transaction; connection 2 runs `second` and waits on the
 * hostname's lock (seen in pg_locks); connection 1 commits; connection 2's outcome. Both as
 * erp_client.
 */
async function race(first: [string, unknown[]], second: [string, unknown[]]): Promise<string> {
  return withConn('client', 'platform', async (c1) => {
    await c1.query('begin');
    let open = true;
    try {
      await c1.query(first[0], first[1]);
      let seen: (pid: number) => void = () => {};
      const pid = new Promise<number>((resolve) => {
        seen = resolve;
      });
      const outcome = withConn('client', 'platform', async (c2) => {
        const [row] = await c2.query<{ pid: number }>('select pg_backend_pid() as pid');
        seen(Number(row?.pid));
        return refusal(c2.query(second[0], second[1]));
      });
      const waiting = await pid;
      await pollUntil(
        async () =>
          (
            await asMigrator(
              `select 1 from pg_catalog.pg_locks
                where pid = $1 and locktype = 'advisory' and not granted`,
              [waiting],
            )
          ).length > 0,
      );
      await c1.query('commit');
      open = false;
      return await outcome;
    } finally {
      if (open) await c1.query('rollback');
    }
  });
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

  it("T20E: a session token planted for one of A's hosts is refused on the other: default host and custom name, both ways", async () => {
    for (const [own, other] of [
      [defaultHost, names.portal],
      [names.portal, defaultHost],
    ] as const) {
      const token = newPortalToken();
      const id = newId();
      await plant(a, {
        id,
        portal_user_id: a.portalUserId,
        token_hash: portalTokenHash(token),
        host: own,
        remember: false,
        user_agent: null,
        created_at: new Date(),
        expires_at: new Date(Date.now() + 3_600_000),
      });
      const planted = { cookie: `${portalCookieName('https://portal.test/')}=${token}` };
      expect((await me(planted, own)).status, own).toBe(200);
      const refused = await me(planted, other);
      expect(refused.status, other).toBe(401);
      expect((refused.data as { code?: string }).code, other).toBe('UNAUTHENTICATED');
      await inTenant(
        a.tenantId,
        'delete from tenant.portal_sessions where tenant_id = $1::uuid and id = $2::uuid',
        [a.tenantId, id],
      );
    }
  });

  it("T20E: the six functions as erp_client with B's id reach no row of A; resolve answers an active name as resolve_host answers A's own address", async () => {
    const pendingA = sqlName('six-pending');
    await asClient(PORTAL_REQUEST, [a.tenantId, pendingA]);
    const rowsOfA = () =>
      asMigrator(
        `select hostname, status, requested_at, verified_at, checked_at, failing_since
           from platform.portal_domains where tenant_id = $1::uuid order by hostname`,
        [a.tenantId],
      );
    const before = await rowsOfA();
    expect(before.map((r) => [r.hostname, r.status])).toEqual(
      [
        [names.portal, 'active'],
        [pendingA, 'pending'],
      ].sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
    );
    expect(await asClient(PORTAL_REQUEST, [b.tenantId, null])).toEqual([]);
    for (const hostname of [names.portal, pendingA]) {
      expect(await refusal(asClient(PORTAL_REQUEST, [b.tenantId, hostname])), hostname).toBe(
        'P0001:HOSTNAME_TAKEN',
      );
      expect(await refusal(asClient(PORTAL_ACTIVATE, [b.tenantId, hostname])), hostname).toBe(
        'P0001:DOMAIN_NOT_FOUND',
      );
      for (const ok of [true, false]) {
        const recorded = asClient(
          'select platform_api.portal_domain_check_record($1::uuid, $2::text, $3::boolean)',
          [b.tenantId, hostname, ok],
        );
        expect(await refusal(recorded), hostname).toBe('P0001:DOMAIN_NOT_FOUND');
      }
      const ended = asClient('select platform_api.portal_domain_deactivate($1::uuid, $2::text)', [
        b.tenantId,
        hostname,
      ]);
      expect(await refusal(ended), hostname).toBe('P0001:DOMAIN_NOT_FOUND');
    }
    expect(
      await asClient('select * from platform_api.portal_domain_due($1::uuid)', [b.tenantId]),
    ).toEqual([]);
    const resolve = (hostname: string) =>
      asClient('select * from platform_api.portal_domain_resolve($1::text)', [hostname]);
    expect(await resolve(pendingA)).toEqual([]);
    // Public, as `resolve_host` is (CF-2): the tenant of an active name, nothing of its rows.
    const resolved = await resolve(names.portal);
    expect(resolved).toHaveLength(1);
    expect(resolved).toEqual(
      await asClient(
        'select tenant_id, status, database_id, region, name, branding from platform_api.resolve_host($1::text)',
        [a.host],
      ),
    );
    expect(await rowsOfA()).toEqual(before);
    expect(await portalNames(b)).toEqual([]);
    await asClient('select platform_api.portal_domain_deactivate($1::uuid, $2::text)', [
      a.tenantId,
      pendingA,
    ]);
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
  it('T20E: domain_activate and portal_domain_activate never make one name active in both tables', async () => {
    const portalPending = sqlName('act-portal');
    const workspacePending = sqlName('act-workspace');
    await asClient(PORTAL_REQUEST, [a.tenantId, portalPending]);
    await asClient('select * from platform_api.domain_request($1::uuid, $2::text)', [
      a.tenantId,
      workspacePending,
    ]);
    for (const t of [a, b]) {
      for (const remove of [false, true]) {
        for (const hostname of [portalPending, names.portal]) {
          const list = await asClient(
            'select * from platform_api.domain_activate($1::uuid, $2::text, $3::boolean)',
            [t.tenantId, hostname, remove],
          );
          expect(
            list.map((r) => r.hostname),
            hostname,
          ).not.toContain(hostname);
        }
      }
      for (const hostname of [workspacePending, names.workspace]) {
        expect(await refusal(asClient(PORTAL_ACTIVATE, [t.tenantId, hostname])), hostname).toBe(
          'P0001:DOMAIN_NOT_FOUND',
        );
      }
    }
    expect(await holders(portalPending)).toEqual({ workspace: null, portal: 'pending' });
    expect(await holders(names.portal)).toEqual({ workspace: null, portal: 'active' });
    expect(await holders(workspacePending)).toEqual({ workspace: 'pending', portal: null });
    expect(await holders(names.workspace)).toEqual({ workspace: 'active', portal: null });
    await asClient('select platform_api.portal_domain_deactivate($1::uuid, $2::text)', [
      a.tenantId,
      portalPending,
    ]);
    await asClient('select * from platform_api.domain_activate($1::uuid, $2::text, true)', [
      a.tenantId,
      workspacePending,
    ]);
  });

  it('T20E: a portal request and provision_tenant for one hostname: the second waits on the hostname lock, then finds it taken (both orders)', async () => {
    // Each name under a parent of its own: a committed subdomain row makes its parent reserved.
    const first = paidName('pv');
    const tenantId = newId();
    provisioned.tenants.push(tenantId);
    const signup = await paidSignup(first.subdomain);
    expect(
      await race(
        [PROVISION, [signup, tenantId, newId(), first.hostname]],
        [PORTAL_REQUEST, [b.tenantId, first.hostname]],
      ),
    ).toBe('P0001:HOSTNAME_TAKEN');
    expect(await holders(first.hostname)).toEqual({ workspace: 'active', portal: null });
    // The workspace is not kept: other suites sweep every active tenant.
    await dropProvisioned(tenantId);

    const second = paidName('pw');
    const late = await paidSignup(second.subdomain);
    expect(
      await race(
        [PORTAL_REQUEST, [b.tenantId, second.hostname]],
        [PROVISION, [late, newId(), newId(), second.hostname]],
      ),
    ).toBe('P0001:SUBDOMAIN_TAKEN');
    expect(await holders(second.hostname)).toEqual({ workspace: null, portal: 'pending' });
    expect(
      await asMigrator(
        `select s.status, (select count(*)::int from platform.tenants t
                            where t.subdomain = s.subdomain) as tenants
           from platform.signups s where s.id = $1::uuid`,
        [late],
      ),
    ).toEqual([{ status: 'paid', tenants: 0 }]);
    await asClient('select platform_api.portal_domain_deactivate($1::uuid, $2::text)', [
      b.tenantId,
      second.hostname,
    ]);
  });

  it('T20E: the reserved name portal and its look-alikes: signup.start, signup_create and provision_tenant refuse them; the guard of migration 2002 refuses a tenant that has it', async () => {
    const looks = ['portal', 'p0rtal', 'porta1', 'por-tal', 'p0rta1'];
    const owner = `${unique('owner')}@example.test`;
    const userId = await findOrCreateUser(owner);
    const session = await signInAs(owner, APP_HOST);
    const [plan] = await asMigrator('select plan_key from platform.tenants where id = $1::uuid', [
      a.tenantId,
    ]);
    for (const subdomain of looks) {
      const started = await app
        .as(session, APP_HOST)
        .call('signup.start', { workspaceName: 'Acme Ltd', seats: 3, subdomain });
      expect(started.status, subdomain).toBe(422);
      expect(issuesOf(started.data), subdomain).toEqual([{ path: 'subdomain', code: 'reserved' }]);
      const created = asClient(
        'select * from platform_api.signup_create($1::uuid, $2, $3::uuid, $4, $5, $6, $7::int)',
        [newId(), owner, userId, 'Acme Ltd', subdomain, plan?.plan_key, 1],
      );
      expect(await refusal(created), subdomain).toBe('P0001:RESERVED_SUBDOMAIN');
      // A paid signup that holds the name anyway (written as erp_migrator): never a workspace.
      const signup = await paidSignup(subdomain);
      const made = asClient(PROVISION, [
        signup,
        newId(),
        newId(),
        `${subdomain}.pr${run}.example.test`,
      ]);
      expect(await refusal(made), subdomain).toBe('P0001:RESERVED_SUBDOMAIN');
    }
    expect(
      await asMigrator(
        `select (select count(*)::int from platform.tenants where subdomain = any($1::text[]))
                  as tenants,
                (select count(*)::int from platform.signups
                  where subdomain = any($1::text[]) and not (id = any($2::uuid[]))) as signups`,
        [looks, provisioned.signups],
      ),
    ).toEqual([{ tenants: 0, signups: 0 }]);

    // The guard of 2002, as written there: it passes, and refuses once a tenant has `portal`.
    const migration = readFileSync(
      new URL('../../../db/migrations/platform/2002_portal_domains.sql', import.meta.url),
      'utf8',
    );
    const guard = /do \$guard\$[\s\S]*?\$guard\$;/.exec(migration)?.[0] ?? '';
    expect(guard).toContain("t.subdomain = 'portal'");
    const outcome = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        const clean = await refusal(c.query(guard));
        await c.query(
          `insert into platform.tenants
             (id, name, subdomain, status, region, database_id, plan_key, created_at)
           select $1::uuid, 'T20E guard', 'portal', 'active', t.region, t.database_id, t.plan_key,
                  now()
             from platform.tenants t where t.id = $2::uuid`,
          [newId(), a.tenantId],
        );
        return [clean, await refusal(c.query(guard))];
      } finally {
        await c.query('rollback');
      }
    });
    expect(outcome).toEqual([
      'ok',
      'P0001:a tenant has the subdomain portal, which is reserved for portal addresses',
    ]);
  });
});
