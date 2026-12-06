// Organizations (docs/contracts/tenancy.md §7.2, §7.3): users cannot create one by any endpoint;
// provisionOrganization is the only creator; seeds, leaving, member limits and malformed ids.
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { AUTH_ALLOWED, AUTH_BLOCKED } from '../../src/auth/allow-list.ts';
import {
  authRouter,
  createAuth,
  findOrCreateUser,
  provisionOrganization,
} from '../../src/auth/index.ts';
import { seedTenant } from '../../src/testing.ts';
import { codeBox, cookieOf, post, sql, unique } from './support.ts';

const box = codeBox();
const auth = createAuth({ sendCode: box.sendCode, sendInvitation: async () => {} });
const router = authRouter(auth);

async function signIn(host: string, email: string) {
  await router.fetch(post(host, '/email-otp/send-verification-otp', { email, type: 'sign-in' }));
  const res = await router.fetch(
    post(host, '/sign-in/email-otp', { email, otp: box.codes.get(email) }),
  );
  expect(res.status).toBe(200);
  const { user } = (await res.json()) as { user: { id: string } };
  const cookie = cookieOf(res);
  return { cookie, userId: user.id, headers: new Headers({ cookie }) };
}

const organizations = async (slugOrId: string) =>
  sql('select id::text, name from auth.organization where slug = $1 or id::text = $1', [slugOrId]);

async function auditOf(tenant: { tenantId: string; target: 'tenant' | `tenant:${string}` }) {
  return withConn('admin', tenant.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    const rows = await c.query(
      `select action, object_id, actor_user_id::text as actor from tenant.audit_log order by at, action`,
    );
    await c.query('commit');
    return rows;
  });
}

describe('no endpoint lets a user create an organization (§7.2)', () => {
  // The routes of the organization plugin that create an organization (research file).
  const CREATING = ['POST /organization/create'];

  it('blocks every creating route and allows none of them', () => {
    for (const route of CREATING) {
      expect(AUTH_BLOCKED).toContain(route);
      expect(AUTH_ALLOWED).not.toContain(route);
    }
  });

  it('refuses through the router, through the library for a signed-in user, and on the server outside provisioning', async () => {
    const tenant = await createTestTenant();
    const user = await signIn(tenant.host, `${unique('maker')}@example.test`);
    const slug = unique('mine');
    for (const route of CREATING) {
      const res = await router.fetch(
        post(tenant.host, route.split(' ')[1] ?? '', { name: 'Mine', slug }, user.cookie),
      );
      expect(res.status).toBe(404);
    }
    const api = auth.api.createOrganization;
    await expect(
      api?.({ headers: user.headers, body: { name: 'Mine', slug } }),
    ).rejects.toBeDefined();
    await expect(
      api?.({ body: { name: 'Mine', slug, userId: user.userId } }),
    ).rejects.toBeDefined();
    expect(await organizations(slug)).toEqual([]);
    expect(await auditOf(tenant)).toEqual([]);
  });
});

describe('provisionOrganization', () => {
  it('creates the organization with the tenant id and its owner, audited once; a second call changes nothing', async () => {
    const tenant = await createTestTenant();
    const owner = await findOrCreateUser(`${unique('owner')}@example.test`, auth);
    await provisionOrganization(tenant.tenantId, 'Acme', owner, auth);
    await provisionOrganization(tenant.tenantId, 'Acme again', owner, auth);
    expect(await organizations(tenant.tenantId)).toEqual([{ id: tenant.tenantId, name: 'Acme' }]);
    const members = await sql(
      'select user_id::text as user from auth.member where organization_id = $1',
      [tenant.tenantId],
    );
    expect(members).toEqual([{ user: owner }]);
    const audit = await auditOf(tenant);
    expect(audit.map((r) => r.action).sort()).toEqual(['member.add', 'organization.create']);
    expect(audit.every((r) => r.actor === owner)).toBe(true);
    await purgeTenant(tenant.tenantId);
  });

  it('fails the call when the audit row cannot be written (no tenant behind the id)', async () => {
    const owner = await findOrCreateUser(`${unique('lone')}@example.test`, auth);
    const orphan = crypto.randomUUID();
    await expect(provisionOrganization(orphan, 'Nowhere', owner, auth)).rejects.toBeDefined();
  });
});

describe('seedTenant', () => {
  it('makes the owner and members; an address seen before is the same user; nobody is signed in', async () => {
    const shared = `${unique('shared')}@example.test`;
    const other = `${unique('other')}@example.test`;
    const a = await seedTenant({
      subdomain: unique('sa'),
      plan: unique('plan'),
      users: [shared, other],
    });
    const b = await seedTenant({
      subdomain: unique('sb'),
      plan: 'standard',
      users: [other, shared],
    });
    expect(b.users[shared]).toBe(a.users[shared]);
    expect(a.host).toBe(`${a.subdomain}.${process.env.APP_DOMAIN ?? 'erp.test'}`);
    const roles = await sql(
      `select organization_id::text as org, role from auth.member where user_id = $1 order by role`,
      [a.users[other]],
    );
    expect(roles).toEqual(
      [
        { org: a.tenantId, role: 'member' },
        { org: b.tenantId, role: 'owner' },
      ].sort((x, y) => x.role.localeCompare(y.role)),
    );
    const sessions = await sql('select id from auth.session where user_id = any($1::uuid[])', [
      [a.users[shared], a.users[other]],
    ]);
    expect(sessions).toEqual([]);
    const features = await sql(
      'select feature_key from platform.plan_features where plan_key = $1',
      ['standard'],
    );
    expect(features.length).toBeGreaterThan(0);
  });
});

describe('member changes', () => {
  it('leaving is audited as member.remove by the member who left', async () => {
    const tenant = await createTestTenant();
    const owner = await signIn(tenant.host, `${unique('own')}@example.test`);
    const guest = await signIn(tenant.host, `${unique('gst')}@example.test`);
    await provisionOrganization(tenant.tenantId, 'Leavers', owner.userId, auth);
    await auth.api.addMember?.({
      body: { userId: guest.userId, organizationId: tenant.tenantId, role: 'member' },
    });
    await auth.api.leaveOrganization?.({
      headers: guest.headers,
      body: { organizationId: tenant.tenantId },
    });
    const audit = await auditOf(tenant);
    expect(audit.filter((r) => r.action === 'member.remove')).toEqual([
      expect.objectContaining({ actor: guest.userId }),
    ]);
    await purgeTenant(tenant.tenantId);
  });

  it('the member limit comes from seatLimit', async () => {
    const limited = createAuth({ sendCode: box.sendCode, seatLimit: async () => 1 });
    const tenant = await createTestTenant();
    const owner = await findOrCreateUser(`${unique('lim')}@example.test`, limited);
    const second = await findOrCreateUser(`${unique('two')}@example.test`, limited);
    await provisionOrganization(tenant.tenantId, 'Small', owner, limited);
    await expect(
      limited.api.addMember?.({
        body: { userId: second, organizationId: tenant.tenantId, role: 'member' },
      }),
    ).rejects.toBeDefined();
    await purgeTenant(tenant.tenantId);
  });

  it('a malformed invitation id is "not found", not a server error', async () => {
    const tenant = await createTestTenant();
    const user = await signIn(tenant.host, `${unique('bad')}@example.test`);
    const res = await router.fetch(
      post(tenant.host, '/organization/accept-invitation', { invitationId: 'x' }, user.cookie),
    );
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });
});
