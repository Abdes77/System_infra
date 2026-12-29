// `support.start` (step S070, docs/ARCHITECTURE.md sections 11 and 13): a staff member holding
// `support.signin` gets a one-time link into a tenant's workspace as one of its users. The row in
// `platform.handoffs` is a `support` one, valid 60 s, naming the staff member (id and display
// name: what the tenant's `staff_access` row shows, never the email or the reason); the staff audit
// keeps the reason; a role without the permission, a user outside the tenant and an unknown or closed
// tenant get nothing. The link opens the workspace on the tenant's host as that user.
import { createHash } from 'node:crypto';
import { STAFF_ROLES } from '@erp/api-contract-admin';
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, withConn } from '@erp/db/testing';
import { seedTenant, testApp } from '@erp/server/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { redeemUrl } from '../../src/procedures/support.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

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

/** Reads the tenant's rows as the migrator with the tenant set. */
async function tenantRows<T>(tenantId: string, read: (c: SqlRunner) => Promise<T>): Promise<T> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const result = await read(c);
    await c.query('commit');
    return result;
  });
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
    app.call('support.start', { staffId: session.staffId, ...input }, session.cookie);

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

  it("the tenant gets the staff member's name, never the email address or the reason", async () => {
    const userId = tenant.users[owner] as string;
    const reason = `Reason ${unique('r')}`;
    const res = await start(support, { tenantId: tenant.tenantId, userId, reason });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const [, , token] = ((res.data as { url: string }).url.match(LINK) ?? []) as string[];
    const [handoff] = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select h.id::text as id, h.staff_name, u.name as name
           from platform.handoffs h join staff."user" u on u.id = h.staff_id
          where h.token_hash = $1`,
        [sha256(token as string)],
      ),
    );
    // The display name of the staff member: their name, not the email address.
    expect(handoff?.staff_name).toBe(handoff?.name);
    expect(handoff?.staff_name).not.toContain('@');

    const redeemed = await testApp()
      .as(null, tenant.host)
      .get(`/api/handoff/redeem?token=${token as string}`);
    expect(redeemed.status).toBe(302);
    const written = await tenantRows(tenant.tenantId, (c) =>
      Promise.all([
        c.query('select * from tenant.staff_access where handoff_id = $1::uuid', [handoff?.id]),
        c.query(
          `select a.* from tenant.audit_log a join tenant.staff_access s on a.object_id = s.id::text
            where s.handoff_id = $1::uuid`,
          [handoff?.id],
        ),
        c.query(
          `select o.* from tenant.outbox o join tenant.staff_access s
              on o.payload->>'id' = s.id::text where s.handoff_id = $1::uuid`,
          [handoff?.id],
        ),
      ]),
    );
    expect(written.map((rows) => rows.length)).toEqual([1, 1, 1]);
    expect(written[0]?.[0]).toMatchObject({
      staff_id: support.staffId,
      staff_name: handoff?.name,
      user_id: userId,
    });
    const text = JSON.stringify(written);
    expect(text).not.toContain(support.email);
    expect(text).not.toContain(reason);
  });

  it('a staff member without a name gets a link the tenant host refuses: no row, no session', async () => {
    const nameless = await signInStaff('support');
    await withConn('migrator', 'platform', (c) =>
      c.query(`update staff."user" set name = '  ' where id = $1::uuid`, [nameless.staffId]),
    );
    const userId = tenant.users[member] as string;
    const res = await start(nameless, { tenantId: tenant.tenantId, userId, reason: 'No name' });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const [, , token] = ((res.data as { url: string }).url.match(LINK) ?? []) as string[];
    const [handoff] = await withConn('migrator', 'platform', (c) =>
      c.query('select id::text as id, staff_name from platform.handoffs where token_hash = $1', [
        sha256(token as string),
      ]),
    );
    expect(handoff?.staff_name).toBeNull();
    const redeemed = await testApp()
      .as(null, tenant.host)
      .get(`/api/handoff/redeem?token=${token as string}`);
    expect([redeemed.status, redeemed.headers.getSetCookie()]).toEqual([404, []]);
    const sessions = await withConn('migrator', 'platform', (c) =>
      c.query('select 1 from auth.session where handoff_id = $1::uuid', [handoff?.id]),
    );
    expect(sessions).toEqual([]);
    const rows = await tenantRows(tenant.tenantId, (c) =>
      c.query('select 1 from tenant.staff_access where handoff_id = $1::uuid', [handoff?.id]),
    );
    expect(rows).toEqual([]);
  });

  // Found by the Fable review of T01AS07: failed before the repair (the hand-off kept the address).
  it('a staff member whose name is their email address gets a hand-off without a name', async () => {
    const addressed = await signInStaff('support');
    await withConn('migrator', 'platform', (c) =>
      c.query(`update staff."user" set name = email where id = $1::uuid`, [addressed.staffId]),
    );
    const userId = tenant.users[member] as string;
    const res = await start(addressed, { tenantId: tenant.tenantId, userId, reason: 'Address' });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const [, , token] = ((res.data as { url: string }).url.match(LINK) ?? []) as string[];
    const [handoff] = await withConn('migrator', 'platform', (c) =>
      c.query('select id::text as id, staff_name from platform.handoffs where token_hash = $1', [
        sha256(token as string),
      ]),
    );
    expect(handoff?.staff_name).toBeNull();
    const redeemed = await testApp()
      .as(null, tenant.host)
      .get(`/api/handoff/redeem?token=${token as string}`);
    expect([redeemed.status, redeemed.headers.getSetCookie()]).toEqual([404, []]);
    const rows = await tenantRows(tenant.tenantId, (c) =>
      c.query('select 1 from tenant.staff_access where handoff_id = $1::uuid', [handoff?.id]),
    );
    expect(rows).toEqual([]);
  });

  // Order 501, point 3: two staff members in one browser share its session cookie.
  it('a reason typed by one staff member is never kept as another one’s: refused, nothing written', async () => {
    const typed = await signInStaff('support');
    const now = await signInStaff('support');
    const before = (await handoffsOf(tenant.tenantId)).length;
    const input = {
      tenantId: tenant.tenantId,
      userId: tenant.users[member],
      reason: `Typed by the first ${unique('r')}`,
    };
    const res = await start(now, { ...input, staffId: typed.staffId });
    expect(res.status, JSON.stringify(res.data)).toBe(409);
    expect(res.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'other_staff' } });
    // Nor without saying whose it is, as a page from before this rule asks.
    const unsaid = await start(now, { ...input, staffId: undefined });
    expect(unsaid.status).toBe(422);
    expect(unsaid.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'staffId', code: 'required' }] },
    });
    expect(await handoffsOf(tenant.tenantId)).toHaveLength(before);
    const kept = await withConn('migrator', 'platform', (c) =>
      c.query('select 1 from platform.staff_audit where detail::text like $1', [
        `%${input.reason}%`,
      ]),
    );
    expect(kept).toEqual([]);
    expect(await start(typed, input)).toMatchObject({ status: 200 });
    expect(await auditOf(now.staffId)).toEqual([]);
    expect(await auditOf(typed.staffId)).toHaveLength(1);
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
      {
        tenantId: tenant.tenantId,
        userId: tenant.users[member],
        reason: 'Curious',
        staffId: staff.staffId,
      },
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
    vi.stubEnv('APP_DOMAIN', saved);
  });

  it('is https on the hostname without a port for a hosted domain', () => {
    vi.stubEnv('APP_DOMAIN', 'erp.example');
    expect(redeemUrl('acme.erp.example', 'ab')).toBe(
      'https://acme.erp.example/api/handoff/redeem?token=ab',
    );
    vi.stubEnv('APP_DOMAIN', 'erp.example:8443');
    expect(redeemUrl('acme.erp.example', 'ab')).toBe(
      'https://acme.erp.example/api/handoff/redeem?token=ab',
    );
  });

  it('keeps the port of a local domain, over plain HTTP', () => {
    vi.stubEnv('APP_DOMAIN', 'localhost:3000');
    expect(redeemUrl('acme.localhost', 'ab')).toBe(
      'http://acme.localhost:3000/api/handoff/redeem?token=ab',
    );
  });
});
