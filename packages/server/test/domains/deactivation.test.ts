// Disconnecting a custom domain ends exactly the sessions created on it (docs/design/part-01.md 2.7
// and section 5, row 1.10; tenancy.md §6). The tenant's own removal (`domains.remove`, through
// `platform_api.domain_deactivate`) deletes the domain row and every session of the tenant whose
// `host` is that name. The cookie of such a session gets 401 on that name, also once the name is
// connected again; a session on the workspace's own subdomain, of the same person, still works.
// The session on the name is made through a request whose host has a port and upper case, so the
// stored host must be the normalised one for the deactivation to find it. The sessions of a
// hand-off redeemed on the name (the person's own and a support sign-in) end with it as well.
import { createHash, randomBytes } from 'node:crypto';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setMockDomains } from '../../src/adapters/hosting.ts';
import { removeCustomDomain } from '../../src/custom-domains.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { cookieOf } from '../contract/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import { removeSupportStaff, supportStaffMember } from '../support/staff-member.ts';

afterAll(removeSupportStaff);

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  setMockDomains({});
});

const app = testApp();
let a: Workspace;
let b: Workspace;

async function grant(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'domains.custom',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"domains.custom": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"domains.custom": true}'::jsonb`,
      [tenantId],
    );
  });
}

const host = (label = 'shop') => `${unique(label)}.example.test`;
const admin = (w: Workspace) => app.as(w.members.admin.session, w.host);
const call = <T>(w: Workspace, procedure: string, input?: unknown) =>
  answer<T>(admin(w).call(procedure, input));

/** Requests `name` for the workspace and activates it (the mock hosting verifies it). */
async function connect(w: Workspace, name: string): Promise<void> {
  expect((await call(w, 'domains.request', { hostname: name })).status).toBe(200);
  setMockDomains({ [name]: { verified: true } });
  const verified = await call<{ status: string }>(w, 'domains.verify', { hostname: name });
  expect(verified.data.status).toBe('active');
}

/** The hosts of the sessions of one user in one tenant. */
const hostsOf = async (userId: string, tenantId: string): Promise<string[]> =>
  (
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `select coalesce(host, '') as host from auth.session
          where user_id = $1::uuid and tenant_id = $2::uuid order by 1`,
        [userId, tenantId],
      ),
    )
  ).map((r) => String(r.host));

/** A hand-off for the user on the tenant, valid 60 s, as the platform writes it; its token. */
async function ticket(
  kind: 'self' | 'support',
  userId: string,
  tenantId: string,
  staffId: string | null,
): Promise<string> {
  const token = randomBytes(32).toString('hex');
  if (staffId) await supportStaffMember(staffId);
  await withConn('admin', 'platform', (c) =>
    c.query(
      `insert into platform.handoffs
         (id, token_hash, kind, user_id, tenant_id, staff_id, staff_name, expires_at)
       values ($1, $2, $3, $4, $5, $6, $7, now() + interval '60 seconds')`,
      [
        newId(),
        createHash('sha256').update(token).digest('hex'),
        kind,
        userId,
        tenantId,
        staffId,
        staffId ? 'Test staff' : null,
      ],
    ),
  );
  return token;
}

/** The hand-off sessions of one user in one tenant: the host, and whether staff opened it. */
const handoffSessions = async (userId: string, tenantId: string) =>
  (
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `select coalesce(host, '') as host, support_staff_id is not null as support
           from auth.session
          where user_id = $1::uuid and tenant_id = $2::uuid and handoff_id is not null
          order by 1, 2`,
        [userId, tenantId],
      ),
    )
  ).map((r) => ({ host: String(r.host), support: r.support === true }));

beforeAll(async () => {
  a = await crmWorkspace();
  b = await crmWorkspace();
  await grant(a.tenantId);
  await grant(b.tenantId);
}, 180_000);
beforeEach(() => setMockDomains({}));

describe('removing a custom domain ends the sessions created on it', () => {
  it('the old cookie gets 401 on that name; the session on the subdomain still works', async () => {
    const name = host();
    await connect(a, name);
    const person = a.members.admin;
    // Signed in on the custom name, through a request with a port and upper case in the host.
    const onName = await signInAs(person.email, `${name.toUpperCase()}:8443`);
    expect(await hostsOf(person.userId, a.tenantId)).toContain(name);
    expect((await app.as(onName, name).call('domains.list')).status).toBe(200);

    const removed = await call(a, 'domains.remove', { hostname: name });
    expect(removed.status).toBe(200);
    expect(await hostsOf(person.userId, a.tenantId)).not.toContain(name);

    // The name no longer resolves; once it is connected again, the old cookie is refused.
    expect((await app.as(onName, name).call('domains.list')).status).toBe(404);
    await connect(a, name);
    expect((await app.as(onName, name).call('domains.list')).status).toBe(401);
    expect((await app.as(onName, name).call('me.get')).status).toBe(401);

    // The same person's session on the workspace's own subdomain still works, on both hosts.
    expect((await admin(a).call('domains.list')).status).toBe(200);
    expect((await app.as(person.session, name).call('domains.list')).status).toBe(200);
    expect(await hostsOf(person.userId, a.tenantId)).toContain(a.host);
    await call(a, 'domains.remove', { hostname: name });
  });

  it('ends no session of another tenant, and none of another name of the tenant', async () => {
    const name = host();
    const kept = host('kept');
    await connect(a, name);
    await connect(a, kept);
    const onName = await signInAs(a.members.sales.email, name);
    const onKept = await signInAs(a.members.sales.email, kept);
    const ofB = await signInAs(b.members.admin.email, b.host);

    expect(
      await removeCustomDomain(a.tenantId, { userId: null, staffId: null, requestId: 't' }, name),
    ).toBe(true);
    await connect(a, name);
    expect((await app.as(onName, name).call('me.get')).status).toBe(401);
    expect((await app.as(onKept, kept).call('me.get')).status).toBe(200);
    expect((await app.as(ofB, b.host).call('me.get')).status).toBe(200);
    for (const n of [name, kept]) await call(a, 'domains.remove', { hostname: n });
  });

  it('a hand-off and a support sign-in redeemed on the name end with it; one on the subdomain stays', async () => {
    const name = host();
    await connect(a, name);
    const person = a.members.viewer;
    const staffId = newId();
    const redeem = async (kind: 'self' | 'support', at: string) => {
      const token = await ticket(
        kind,
        person.userId,
        a.tenantId,
        kind === 'support' ? staffId : null,
      );
      const res = await app.as(null, at).get(`/api/handoff/redeem?token=${token}`);
      expect(res.status).toBe(302);
      return { cookie: cookieOf(res) };
    };
    // Redeemed on the custom name, through requests with a port and upper case in the host.
    const self = await redeem('self', `${name.toUpperCase()}:8443`);
    const support = await redeem('support', `${name.toUpperCase()}:8443`);
    const supportOnSubdomain = await redeem('support', a.host);
    expect(await handoffSessions(person.userId, a.tenantId)).toEqual([
      { host: a.host, support: true },
      { host: name, support: false },
      { host: name, support: true },
    ]);
    for (const session of [self, support]) {
      expect((await app.as(session, name).call('me.get')).status).toBe(200);
    }

    expect(
      await removeCustomDomain(a.tenantId, { userId: null, staffId: null, requestId: 't' }, name),
    ).toBe(true);
    expect(await handoffSessions(person.userId, a.tenantId)).toEqual([
      { host: a.host, support: true },
    ]);
    await connect(a, name);
    for (const session of [self, support]) {
      expect((await app.as(session, name).call('me.get')).status).toBe(401);
    }
    expect((await app.as(supportOnSubdomain, a.host).call('me.get')).status).toBe(200);
    await call(a, 'domains.remove', { hostname: name });
  });

  it('another tenant cannot remove the name, so its sessions stay', async () => {
    const name = host();
    await connect(a, name);
    const onName = await signInAs(a.members.viewer.email, name);
    expect((await call(b, 'domains.remove', { hostname: name })).status).toBe(404);
    expect(
      await removeCustomDomain(b.tenantId, { userId: null, staffId: null, requestId: 't' }, name),
    ).toBe(false);
    expect((await app.as(onName, name).call('me.get')).status).toBe(200);
    await call(a, 'domains.remove', { hostname: name });
  });
});
