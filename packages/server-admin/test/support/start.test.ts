// `support.start` (step S070, docs/ARCHITECTURE.md sections 11 and 13): a staff member holding
// `support.signin` gets a one-time link into a tenant's workspace as one of its users. The row in
// `platform.handoffs` is a `support` one, valid 60 s, naming the staff member; the staff audit keeps
// the reason; a role without the permission, a user outside the tenant and an unknown or closed
// tenant get nothing. The link opens the workspace on the tenant's host as that user.
import { createHash } from 'node:crypto';
import { STAFF_ROLES } from '@erp/api-contract-admin';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { seedTenant, testApp } from '@erp/server/testing';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { redeemUrl } from '../../src/procedures/support.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const LINK = /^https:\/\/([^/]+)\/api\/handoff\/redeem\?token=([0-9a-f]{64})$/;

const app = staffApp();
/**
 * The staff API where the roles hold their seeded permissions except `support.signin`: a staff role
 * without that permission, without adding a role to `staff.roles` that other tests would see.
 */
const withoutSignin = (key: string): string[] =>
  (Object.hasOwn(STAFF_ROLES, key) ? [...STAFF_ROLES[key as keyof typeof STAFF_ROLES]] : []).filter(
    (p) => p !== 'support.signin',
  );
const appWithoutSignin = staffApp({ rolePermissions: withoutSignin });

async function handoffsOf(tenantId: string) {
  return withConn('migrator', 'platform', (c) =>
    c.query(
      `select kind, user_id::text as user_id, staff_id::text as staff_id, token_hash, used_at,
              extract(epoch from expires_at - now())::float8 as seconds_left
         from platform.handoffs where tenant_id = $1 order by expires_at`,
      [tenantId],
    ),
  );
}

async function auditOf(staffId: string) {
  return withConn('migrator', 'platform', (c) =>
    c.query(
      `select action, target, detail from platform.staff_audit where staff_id = $1 order by at, id`,
      [staffId],
    ),
  );
}

describe('support.start', () => {
  const owner = `${unique('owner')}@example.test`;
  const member = `${unique('member')}@example.test`;
  const outsider = `${unique('outsider')}@example.test`;
  let tenant: Awaited<ReturnType<typeof seedTenant>>;
  let other: Awaited<ReturnType<typeof seedTenant>>;
  let support: StaffTestSession;

  beforeAll(async () => {
    tenant = await seedTenant({
      subdomain: unique('sup'),
      plan: 'standard',
      users: [owner, member],
    });
    other = await seedTenant({ subdomain: unique('oth'), plan: 'standard', users: [outsider] });
    support = await signInStaff('support');
  });

  const start = (session: StaffTestSession, input: Record<string, unknown>) =>
    app.call('support.start', input, session.cookie);

  it('the support and owner roles hold support.signin; the test role does not', () => {
    expect(STAFF_ROLES.support).toContain('support.signin');
    expect(STAFF_ROLES.owner).toContain('support.signin');
    expect(withoutSignin('support')).not.toContain('support.signin');
    expect(withoutSignin('support')).toContain('tenants.read');
  });

  it('support may start it: a support hand-off for 60 s, audited with the reason, a link on the tenant host', async () => {
    const userId = tenant.users[member] as string;
    const res = await start(support, { tenantId: tenant.tenantId, userId, reason: 'Ticket 4711' });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const [, host, token] = ((res.data as { url: string }).url.match(LINK) ?? []) as string[];
    expect(host).toBe(tenant.host);

    const rows = await handoffsOf(tenant.tenantId);
    const row = rows.find((r) => r.token_hash === sha256(token as string));
    expect(row).toMatchObject({ kind: 'support', user_id: userId, staff_id: support.staffId });
    expect(row?.used_at).toBeNull();
    expect(Number(row?.seconds_left)).toBeGreaterThan(50);
    expect(Number(row?.seconds_left)).toBeLessThanOrEqual(60);

    const audit = await auditOf(support.staffId);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'support.start',
      target: `tenant:${tenant.tenantId}`,
      detail: { input: { tenantId: tenant.tenantId, userId, reason: 'Ticket 4711' } },
    });
    // The token is shown once: it is nowhere in the audit.
    expect(JSON.stringify(audit)).not.toContain(token as string);

    // The tenant host redeems it into a session of that user that names the staff member.
    const client = testApp();
    const redeemed = await client
      .as(null, tenant.host)
      .get(`/api/handoff/redeem?token=${token as string}`);
    expect(redeemed.status).toBe(302);
    const cookie = redeemed.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    const me = await client.as({ cookie }, tenant.host).call('me.get');
    expect(me).toMatchObject({
      status: 200,
      data: { user: { id: userId }, support: { staffId: support.staffId } },
    });
    const again = await client
      .as(null, tenant.host)
      .get(`/api/handoff/redeem?token=${token as string}`);
    expect(again.status).toBe(404);
  });

  it('owner may start it too', async () => {
    const ownerStaff = await signInStaff('owner');
    const res = await start(ownerStaff, {
      tenantId: tenant.tenantId,
      userId: tenant.users[owner],
      reason: 'Check the setup',
    });
    expect(res.status).toBe(200);
    expect((res.data as { url: string }).url).toMatch(LINK);
  });

  it('a staff role without support.signin may not: 403, no hand-off, no audit row', async () => {
    const before = (await handoffsOf(tenant.tenantId)).length;
    const staff = await signInStaff('support');
    const res = await appWithoutSignin.call(
      'support.start',
      { tenantId: tenant.tenantId, userId: tenant.users[member], reason: 'Curious' },
      staff.cookie,
    );
    expect(res.status).toBe(403);
    expect(res.data).toMatchObject({ code: 'FORBIDDEN' });
    expect(await handoffsOf(tenant.tenantId)).toHaveLength(before);
    expect(await auditOf(staff.staffId)).toHaveLength(0);
    // The role still reaches what it holds.
    expect((await appWithoutSignin.call('staff.me', undefined, staff.cookie)).status).toBe(200);
  });

  it('a user who is not a member, an unknown and a closed tenant are not found; nothing is written', async () => {
    const closed = await createTestTenant({ subdomain: unique('cls'), status: 'closed' });
    const auditBefore = (await auditOf(support.staffId)).length;
    const answers = await Promise.all([
      start(support, {
        tenantId: tenant.tenantId,
        userId: other.users[outsider],
        reason: 'Not here',
      }),
      start(support, { tenantId: newId(), userId: tenant.users[member], reason: 'Unknown' }),
      start(support, { tenantId: closed.tenantId, userId: tenant.users[member], reason: 'Closed' }),
    ]);
    expect(answers.map((r) => r.status)).toEqual([404, 404, 404]);
    expect(
      (await handoffsOf(tenant.tenantId)).filter((r) => r.user_id === other.users[outsider]),
    ).toHaveLength(0);
    expect(await handoffsOf(closed.tenantId)).toHaveLength(0);
    expect(await auditOf(support.staffId)).toHaveLength(auditBefore);
  });

  it('a blank reason and malformed ids are invalid input', async () => {
    const blank = await start(support, {
      tenantId: tenant.tenantId,
      userId: tenant.users[member],
      reason: '   ',
    });
    expect(blank.status).toBe(422);
    expect(blank.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'reason', code: 'required' }] },
    });
    const malformed = await start(support, { tenantId: 'x', userId: 'y', reason: 'Ticket' });
    expect(malformed.status).toBe(422);
    expect(
      (malformed.data as { data: { issues: { path: string }[] } }).data.issues.map((i) => i.path),
    ).toEqual(['tenantId', 'userId']);
  });
});

describe('redeemUrl', () => {
  const saved = process.env.APP_DOMAIN;
  afterEach(() => {
    // Assigning `undefined` to `process.env` would store the text "undefined".
    if (saved === undefined) delete process.env.APP_DOMAIN;
    else process.env.APP_DOMAIN = saved;
  });

  it('is https on the hostname without a port for a hosted domain', () => {
    process.env.APP_DOMAIN = 'erp.example';
    expect(redeemUrl('acme.erp.example', 'ab')).toBe(
      'https://acme.erp.example/api/handoff/redeem?token=ab',
    );
    process.env.APP_DOMAIN = 'erp.example:8443';
    expect(redeemUrl('acme.erp.example', 'ab')).toBe(
      'https://acme.erp.example/api/handoff/redeem?token=ab',
    );
  });

  it('keeps the port of a local domain, over plain HTTP', () => {
    process.env.APP_DOMAIN = 'localhost:3000';
    expect(redeemUrl('acme.localhost', 'ab')).toBe(
      'http://acme.localhost:3000/api/handoff/redeem?token=ab',
    );
  });
});
