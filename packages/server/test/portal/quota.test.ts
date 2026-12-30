// The ceiling of a tenant's portal users (T20CS02, spec Q20.36 and Q20.38, design part 20, 2.18):
// `portalUsers.invite` past `portal.users` is refused in `enforce` with `QUOTA_EXCEEDED` and leaves
// nothing behind, and goes through counted as `over.portal.users` in `observe`. Disabled users
// count; a removal and a raised override make room; concurrent invitations cannot pass the ceiling.
// `limits.status` lists both ceilings of the portal. Each case has tenants of its own.
import type { ConfigObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { AUDIT_LOG_SOURCE, getTenantDb, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { ceilingRefusal } from '../../src/limits/quota.ts';
import {
  PORTAL_CODES_PER_HOUR,
  PORTAL_SIGNIN_START_PATH,
  portalHostFor,
} from '../../src/portal/index.ts';
import { portalApp, seedPortalUser, seedTenant, signInAs, testApp } from '../../src/testing.ts';
import type { UsageItem } from '../../src/usage.ts';
import { unique } from '../request-path/support.ts';
import { setLimits } from './limits-support.ts';
import { seedLink } from './link-rows.ts';

const tenants: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  for (const id of tenants.splice(0)) await purgeTenant(id);
});

const address = (label = 'q') => `${unique(label)}@example.test`;

/** A role of the tenant itself that may manage members. */
const MANAGER: ConfigObject = {
  id: '0190f300-0000-7000-8000-000000002022',
  kind: 'role',
  key: 'x_ceiling_manager',
  rev: 1,
  body: { name: { en: 'Manager' }, grants: { manageMembers: true }, rules: {} },
};
/** A portal role that shows nothing, so every member covers it (track T20B). */
const VISITOR: ConfigObject = {
  id: '0190f300-0000-7000-8000-000000002023',
  kind: 'role',
  key: 'x_ceiling_visitor',
  rev: 1,
  body: { name: { en: 'Visitor' }, audience: 'portal', grants: {}, rules: {} },
};
const seedActor = { userId: null, staffId: null, requestId: 'portal-quota-seed' };

/**
 * A tenant with a portal, `users` invited portal users written directly and these limits, its owner
 * signed in. Every app made after it reads the limits.
 */
async function workspace(limits: Record<string, number>, users = 1) {
  const owner = address('owner');
  const tenant = await seedTenant({ subdomain: unique('pq'), plan: 'standard', users: [owner] });
  tenants.push(tenant.tenantId);
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, seedActor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 1, objects: [MANAGER, VISITOR] },
  });
  await setUserRoles(db, seedActor, tenant.users[owner] as string, [MANAGER.id]);
  const seeded: { id: string; email: string }[] = [];
  for (let i = 0; i < users; i += 1) {
    const email = address('seed');
    const { portalUserId } = await seedPortalUser({ tenantId: tenant.tenantId, email });
    seeded.push({ id: portalUserId, email });
  }
  await setLimits(tenant.tenantId, { 'email.external': 1000, ...limits });
  const session = await signInAs(owner, tenant.host);
  const written: UsageItem[] = [];
  /** A client of a new app (it reads the limits afresh) that keeps the usage it writes. */
  const client = () =>
    testApp({
      usage: async (batch) => {
        written.push(...batch);
      },
    }).as(session, tenant.host);
  const portalHost = portalHostFor(tenant.subdomain);
  return { tenantId: tenant.tenantId, portalHost, seeded, written, client, api: client() };
}

type Client = ReturnType<Awaited<ReturnType<typeof workspace>>['client']>;
const invite = (api: Client, email = address()) =>
  api.call('portalUsers.invite', { email, name: 'Portal person' });

/** A tenant's portal users, its audit rows and events, and those of the invitations alone. */
interface Written {
  users: number;
  audit: number;
  outbox: number;
  invites: number;
  invited: number;
}

/** What a tenant holds, counted as the table owner. */
async function written(tenantId: string) {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const [row] = await c.query<Written>(
        `select
           (select count(*)::int from tenant.portal_users where tenant_id = $1::uuid) as users,
           (select count(*)::int from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1::uuid) as audit,
           (select count(*)::int from ${OUTBOX_SOURCE} o where o.tenant_id = $1::uuid) as outbox,
           (select count(*)::int from ${AUDIT_LOG_SOURCE} a
             where a.tenant_id = $1::uuid and a.action = 'portal.user.invite') as invites,
           (select count(*)::int from ${OUTBOX_SOURCE} o
             where o.tenant_id = $1::uuid and o.topic = 'portal.user.invited') as invited`,
        [tenantId],
      );
      await c.query('commit');
      return row as Written;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

const refusal = (used: number, limit: number) => ({
  code: 'QUOTA_EXCEEDED',
  status: 402,
  data: { key: 'portal.users', used, limit },
});
const overs = (items: UsageItem[]) => items.filter((i) => i.metric === 'over.portal.users');

describe('the ceiling of portal users, enforced', () => {
  it('refuses the invitation at the ceiling with { key, used, limit } and writes nothing', async () => {
    const w = await workspace({ 'portal.users': 2, 'limits.enforce': 1 });
    const under = address();
    const since = Date.now();
    expect((await invite(w.api, under)).status).toBe(200);
    // The control: under the ceiling an invitation is sent, and nothing is counted as over.
    expect(await readFakeInboxSince(under, since)).toHaveLength(1);
    const before = await written(w.tenantId);
    expect(before.users).toBe(2);

    const refused = address();
    const res = await invite(w.api, refused);
    expect(res.status, JSON.stringify(res.data)).toBe(402);
    expect(res.data).toMatchObject({ defined: true, ...refusal(2, 2) });
    expect((res.data as { data: unknown }).data).toStrictEqual(refusal(2, 2).data);
    expect(await written(w.tenantId)).toEqual(before);
    expect(await readFakeInboxSince(refused, since)).toEqual([]);
    expect(overs(w.written)).toEqual([]);
  });

  it('counts a disabled portal user; a removal makes room', async () => {
    const w = await workspace({ 'portal.users': 2, 'limits.enforce': 1 }, 2);
    const id = w.seeded[0]?.id;
    expect((await w.api.call('portalUsers.disable', { id })).status).toBe(200);
    const res = await invite(w.api);
    expect(res.data).toMatchObject(refusal(2, 2));
    expect((await w.api.call('portalUsers.remove', { id })).status).toBe(200);
    expect((await invite(w.api)).status).toBe(200);
    expect((await written(w.tenantId)).users).toBe(2);
  });

  it('a raised override lets the invitation through', async () => {
    const w = await workspace({ 'portal.users': 2, 'limits.enforce': 1 }, 2);
    expect((await invite(w.api)).status).toBe(402);
    await setLimits(w.tenantId, { 'portal.users': 3 });
    const raised = w.client();
    expect((await invite(raised)).status).toBe(200);
    expect((await invite(raised)).data).toMatchObject(refusal(3, 3));
  });

  it('three invitations at once with one place left: one is made, two are refused', async () => {
    const w = await workspace({ 'portal.users': 2, 'limits.enforce': 1 });
    const answers = await Promise.all([invite(w.api), invite(w.api), invite(w.api)]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 402, 402]);
    for (const a of answers.filter((x) => x.status === 402)) {
      expect(a.data).toMatchObject(refusal(2, 2));
    }
    // Only the one that was made left an audit row and an event.
    expect(await written(w.tenantId)).toMatchObject({ users: 2, invites: 1, invited: 1 });
  });

  it('invitations with and without portal roles share the one ceiling, also at once; a refused role is told first', async () => {
    const w = await workspace({ 'portal.users': 3, 'limits.enforce': 1 });
    const withRoles = (roleIds: string[]) =>
      w.api.call('portalUsers.invite', { email: address(), name: 'Portal person', roleIds });
    const answers = await Promise.all([
      withRoles([VISITOR.id]),
      invite(w.api),
      withRoles([VISITOR.id]),
      invite(w.api),
      withRoles([VISITOR.id]),
    ]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 200, 402, 402, 402]);
    expect(await written(w.tenantId)).toMatchObject({ users: 3, invites: 2, invited: 2 });
    const full = await withRoles([VISITOR.id]);
    expect([full.status, full.data]).toEqual([402, expect.objectContaining(refusal(3, 3))]);
    // The checks of T20B come before the ceiling, as those of the address do.
    const member = await withRoles([MANAGER.id]);
    expect(member.status, JSON.stringify(member.data)).toBe(422);
    expect(member.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'roleIds', code: 'not_portal_role' }] },
    });
    expect((await written(w.tenantId)).users).toBe(3);
  });

  it('an address already taken still answers VALIDATION at the ceiling', async () => {
    const w = await workspace({ 'portal.users': 1, 'limits.enforce': 1 });
    const res = await invite(w.api, w.seeded[0]?.email);
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect(res.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'email', code: 'taken' }] },
    });
  });
});

describe('the ceiling of portal users, observed', () => {
  it("lets the invitation through and counts over.portal.users once in the request's usage", async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const w = await workspace({ 'portal.users': 2, 'limits.enforce': 0 });
    expect((await invite(w.api)).status).toBe(200);
    expect(overs(w.written)).toEqual([]);
    expect((await invite(w.api)).status).toBe(200);
    expect((await written(w.tenantId)).users).toBe(3);
    expect(overs(w.written)).toEqual([expect.objectContaining({ tenantId: w.tenantId, value: 1 })]);
  });
});

describe('limits.status and the ceilings of the portal', () => {
  it('lists portal.users and portal.links with their count, ended links left out, each with its limit', async () => {
    const w = await workspace({ 'portal.users': 3, 'portal.links': 7 }, 2);
    await seedLink(w.tenantId, newId());
    await seedLink(w.tenantId, newId());
    await seedLink(w.tenantId, newId(), { expiresAt: 'now()' });
    await seedLink(w.tenantId, newId(), { revokedAt: 'now()' });
    const res = await w.api.call('limits.status');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const { items } = res.data as { items: { key: string }[] };
    expect(items.slice(-2)).toEqual([
      { key: 'portal.users', used: 2, limit: 3, period: 'now', billedBeyond: false },
      { key: 'portal.links', used: 2, limit: 7, period: 'now', billedBeyond: false },
    ]);
  });
});

describe('the ceiling of public links (for portalLinks.create)', () => {
  it('is 1,000 by default: under it null, at it the refusal when enforced', async () => {
    const ctx = { tenantId: newId(), limits: { 'limits.enforce': 1 } };
    await expect(ceilingRefusal(ctx, 'portal.links', 999)).resolves.toBeNull();
    await expect(ceilingRefusal(ctx, 'portal.links', 1000)).resolves.toEqual({
      key: 'portal.links',
      used: 1000,
      limit: 1000,
    });
  });
});

// ---------- the attacks of T20CS03 (docs/THREAT_MODEL.md, "Portal fair use") ----------

describe('attacks on the ceiling', () => {
  it('T20C attack 20: invitations, a removal, a new address and a disabling at once: no failure, never past the ceiling', async () => {
    const w = await workspace({ 'portal.users': 4, 'limits.enforce': 1, 'db.concurrent': 20 }, 3);
    const [gone, moved, off] = w.seeded as [{ id: string }, { id: string }, { id: string }];
    // The new address of `moved` is also one that is being invited.
    const contested = address('contested');
    const [removed, updated, disabled, ...invited] = await Promise.all([
      w.api.call('portalUsers.remove', { id: gone.id }),
      w.api.call('portalUsers.update', { id: moved.id, version: 1, email: contested }),
      w.api.call('portalUsers.disable', { id: off.id }),
      invite(w.api, contested),
      ...Array.from({ length: 5 }, () => invite(w.api)),
    ]);
    expect([removed.status, disabled.status]).toEqual([200, 200]);
    // The address went to one of the two; the other is told so, or met the ceiling.
    expect([200, 422]).toContain(updated.status);
    for (const res of invited) expect([200, 402, 422]).toContain(res.status);
    if (invited[0]?.status === 200) expect(updated.status).toBe(422);

    // Six wanted in where one place was left and one came free.
    const made = invited.filter((res) => res.status === 200).length;
    const after = await written(w.tenantId);
    expect(after).toMatchObject({ users: 2 + made, invites: made, invited: made });
    expect(made).toBeGreaterThanOrEqual(1);
    expect(made).toBeLessThanOrEqual(2);
    // One more is let in only while a place is left.
    expect((await invite(w.api)).status).toBe(made === 2 ? 402 : 200);
  });

  it('T20C attack 21: a removal makes room only once it is committed', async () => {
    const w = await workspace({ 'portal.users': 2, 'limits.enforce': 1 }, 2);
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      try {
        await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
        await c.query(
          'delete from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid',
          [w.tenantId, w.seeded[0]?.id],
        );
        expect((await invite(w.api)).data).toMatchObject(refusal(2, 2));
        await c.query('commit');
      } catch (error) {
        await c.query('rollback');
        throw error;
      }
    });
    expect((await invite(w.api)).status).toBe(200);
  });
});

describe('attacks of a member on the sign-in throttle', () => {
  it('T20C attack 22: disabling and enabling a portal user, or a new address and back, gives no sixth code in the hour', async () => {
    const w = await workspace({});
    const { id, email } = w.seeded[0] as { id: string; email: string };
    const portal = portalApp().as(null, w.portalHost);
    const start = async () =>
      expect((await portal.post(PORTAL_SIGNIN_START_PATH, { email })).status).toBe(200);
    const began = Date.now();
    for (let i = 0; i < PORTAL_CODES_PER_HOUR; i += 1) await start();
    expect(await readFakeInboxSince(email, began)).toHaveLength(PORTAL_CODES_PER_HOUR);

    // Each of these deletes the user's codes.
    for (const status of ['disable', 'enable'] as const) {
      expect((await w.api.call(`portalUsers.${status}`, { id })).status).toBe(200);
    }
    await start();
    for (const [version, next] of [address('moved'), email].entries()) {
      const res = await w.api.call('portalUsers.update', { id, version: version + 3, email: next });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    }
    await start();
    expect(await readFakeInboxSince(email, began)).toHaveLength(PORTAL_CODES_PER_HOUR);
  });
});
