// The tenant picker and the host hand-off (step S041): `tenants.mine`, `tenants.handoff` and
// `GET /api/handoff/redeem`. The frozen contract test covers the main path; these tests cover
// the refusals and the shape of the session the redemption creates.
import { createHash, randomBytes } from 'node:crypto';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { seedTenant, signInAs, type TestSession, testApp } from '../src/testing.ts';
import { cookieOf, sessionTenants, unique } from './contract/support.ts';

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const REDEEM = /https:\/\/[^"\\]+\/api\/handoff\/redeem\?token=[0-9a-f]{64}/;

describe('the tenant picker and the hand-off', () => {
  const email = `${unique('picker')}@example.test`;
  const outsider = `${unique('outsider')}@example.test`;
  const app = testApp();
  let a: Awaited<ReturnType<typeof seedTenant>>;
  let b: Awaited<ReturnType<typeof seedTenant>>;
  let c: Awaited<ReturnType<typeof seedTenant>>;
  let appHost: string;
  let onApp: TestSession;

  beforeAll(async () => {
    a = await seedTenant({ subdomain: unique('pa'), plan: 'standard', users: [email] });
    b = await seedTenant({ subdomain: unique('pb'), plan: 'standard', users: [email] });
    c = await seedTenant({ subdomain: unique('pc'), plan: 'standard', users: [outsider] });
    appHost = `app.${a.host.slice(a.subdomain.length + 1)}`;
    onApp = await signInAs(email, appHost);
  });

  const client = () => app.as(onApp, appHost);
  const redeem = (url: string, host: string) => {
    const u = new URL(url);
    return app.as(null, host).get(u.pathname + u.search);
  };
  async function ticket(tenantId: string): Promise<string> {
    const res = await client().call('tenants.handoff', { tenantId });
    expect(res.status).toBe(200);
    return JSON.stringify(res.data).match(REDEEM)?.[0] ?? '';
  }

  it('tenants.mine lists the tenants of the signed-in user with their hostnames', async () => {
    const res = await client().call('tenants.mine');
    expect(res.status).toBe(200);
    const list = (res.data as { tenants: { id: string; host: string; name: string }[] }).tenants;
    expect(list.map((t) => t.id).sort()).toEqual([a.tenantId, b.tenantId].sort());
    expect(list.find((t) => t.id === a.tenantId)).toMatchObject({
      host: a.host,
      subdomain: a.subdomain,
    });
    expect(list.some((t) => t.id === c.tenantId)).toBe(false);
  });

  it('tenants.mine and tenants.handoff are not on a tenant host and need a session', async () => {
    const onTenant = await app.as(onApp, a.host).call('tenants.mine');
    expect(onTenant.status).toBe(404);
    const anonymous = await app.as(null, appHost).call('tenants.mine');
    expect(anonymous.status).toBe(401);
  });

  it('tenants.handoff for a tenant the user does not belong to is not found', async () => {
    const res = await client().call('tenants.handoff', { tenantId: c.tenantId });
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.data)).not.toMatch(REDEEM);
    const unknown = await client().call('tenants.handoff', { tenantId: newId() });
    expect(unknown.status).toBe(404);
  });

  it('a redeemed hand-off creates a session of that user for this tenant, linked to the hand-off', async () => {
    const url = await ticket(a.tenantId);
    const before = (await sessionTenants(onApp.userId)).length;
    const res = await redeem(url, a.host);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/');
    const cookie = res.headers.getSetCookie().join('\n');
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).not.toMatch(/domain=/i);
    expect((await sessionTenants(onApp.userId)).length).toBe(before + 1);
    const rows = await withConn('migrator', 'platform', (conn) =>
      conn.query(
        `select s.tenant_id::text as tenant, s.handoff_id::text as handoff, h.used_at is not null as used
           from auth.session s join platform.handoffs h on h.id = s.handoff_id
          where s.user_id::text = $1 and h.tenant_id::text = $2`,
        [onApp.userId, a.tenantId],
      ),
    );
    expect(rows).toEqual([{ tenant: a.tenantId, handoff: expect.any(String), used: true }]);
    const me = await app.as({ cookie: cookieOf(res) }, a.host).call('me.get');
    expect(me.status).toBe(200);
  });

  it('a token replayed twice is refused the second time, with no cookie and no session', async () => {
    const url = await ticket(b.tenantId);
    expect((await redeem(url, b.host)).status).toBe(302);
    const count = (await sessionTenants(onApp.userId)).length;
    const again = await redeem(url, b.host);
    expect([again.status, cookieOf(again)]).toEqual([404, '']);
    expect((await sessionTenants(onApp.userId)).length).toBe(count);
  });

  it("a token for tenant A redeemed on tenant B's host is refused and is spent", async () => {
    const url = await ticket(a.tenantId);
    const count = (await sessionTenants(onApp.userId)).length;
    const wrong = await redeem(url, b.host);
    expect([wrong.status, cookieOf(wrong)]).toEqual([404, '']);
    const right = await redeem(url, a.host);
    expect([right.status, cookieOf(right)]).toEqual([404, '']);
    expect((await sessionTenants(onApp.userId)).length).toBe(count);
  });

  it('an expired token, an unknown token and a malformed token are refused', async () => {
    const url = await ticket(a.tenantId);
    const token = new URL(url).searchParams.get('token') as string;
    await withConn('migrator', 'platform', (conn) =>
      conn.query(
        `update platform.handoffs set expires_at = now() - interval '1 second' where token_hash = $1`,
        [sha256(token)],
      ),
    );
    const base = `/api/handoff/redeem?token=`;
    const answers = await Promise.all([
      app.as(null, a.host).get(base + token),
      app.as(null, a.host).get(base + randomBytes(32).toString('hex')),
      app.as(null, a.host).get(`${base}not-a-token`),
      app.as(null, a.host).get('/api/handoff/redeem'),
      app.as(null, appHost).get(base + token),
    ]);
    expect(answers.map((r) => [r.status, cookieOf(r)])).toEqual(Array(5).fill([404, '']));
  });

  // A support hand-off on its own tenant's host opens a session (test/support covers it); on
  // another tenant's host it is refused like a self one.
  it("a support hand-off on another tenant's host is answered with 404 and creates no session", async () => {
    const token = randomBytes(32).toString('hex');
    await withConn('migrator', 'platform', (conn) =>
      conn.query(
        `insert into platform.handoffs
           (id, token_hash, kind, user_id, tenant_id, staff_id, staff_name, expires_at)
         values ($1, $2, 'support', $3, $4, $5, 'Test staff', now() + interval '60 seconds')`,
        [newId(), sha256(token), onApp.userId, a.tenantId, newId()],
      ),
    );
    const count = (await sessionTenants(onApp.userId)).length;
    const res = await app.as(null, b.host).get(`/api/handoff/redeem?token=${token}`);
    expect([res.status, cookieOf(res)]).toEqual([404, '']);
    expect((await sessionTenants(onApp.userId)).length).toBe(count);
  });

  it('a person who is no longer a member gets no session from a hand-off', async () => {
    const url = await ticket(b.tenantId);
    await withConn('migrator', 'platform', (conn) =>
      conn.query(
        `delete from auth.member where organization_id::text = $1 and user_id::text = $2`,
        [b.tenantId, onApp.userId],
      ),
    );
    const count = (await sessionTenants(onApp.userId)).length;
    const res = await redeem(url, b.host);
    expect([res.status, cookieOf(res)]).toEqual([403, '']);
    expect((await sessionTenants(onApp.userId)).length).toBe(count);
    const mine = await client().call('tenants.mine');
    expect((mine.data as { tenants: { id: string }[] }).tenants.map((t) => t.id)).toEqual([
      a.tenantId,
    ]);
  });
});
