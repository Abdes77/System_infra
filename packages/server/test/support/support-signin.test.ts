// The support sign-in on the tenant host (step S070, docs/ARCHITECTURE.md section 11): a `support`
// hand-off, made by the staff API with the admin role, is redeemed once into a session of that user
// that names the staff member and ends one hour after redemption, never extended; every change
// made in it is audited with both identities, and the client role cannot make such a hand-off.
import { createHash, randomBytes } from 'node:crypto';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { SUPPORT_SESSION_SECONDS } from '../../src/auth/index.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import { cookieOf, unique } from '../contract/support.ts';
import { answer, crmWorkspace, DEAL, NAME, PROBABILITY, STAGE } from '../procedures/support.ts';
import { removeSupportStaff, supportStaffMember } from './staff-member.ts';

afterAll(removeSupportStaff);

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.useRealTimers();
});

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const REDEEM = '/api/handoff/redeem?token=';

/** A `support` hand-off as `support.start` writes it (admin role), valid 60 s; its token. */
async function supportTicket(
  userId: string,
  tenantId: string,
  staffId: string,
  staffName = 'Test staff',
): Promise<string> {
  const token = randomBytes(32).toString('hex');
  await supportStaffMember(staffId);
  await withConn('admin', 'platform', (c) =>
    c.query(
      `insert into platform.handoffs
         (id, token_hash, kind, user_id, tenant_id, staff_id, staff_name, expires_at)
       values ($1, $2, 'support', $3, $4, $5, $6, now() + interval '60 seconds')`,
      [newId(), sha256(token), userId, tenantId, staffId, staffName],
    ),
  );
  return token;
}

interface SessionRow {
  tenant: string;
  staff: string | null;
  expires: Date;
  created: Date;
}

/** The session rows a user has from support hand-offs. */
async function supportSessions(userId: string): Promise<SessionRow[]> {
  return (await withConn('migrator', 'platform', (c) =>
    c.query(
      `select tenant_id::text as tenant, support_staff_id::text as staff,
              expires_at as expires, created_at as created
         from auth.session where user_id::text = $1 and support_staff_id is not null
        order by created_at`,
      [userId],
    ),
  )) as unknown as SessionRow[];
}

describe('the support sign-in on the tenant host', () => {
  const app = testApp();
  const owner = `${unique('owner')}@example.test`;
  const member = `${unique('member')}@example.test`;
  const outsider = `${unique('outsider')}@example.test`;
  let a: Awaited<ReturnType<typeof seedTenant>>;
  let b: Awaited<ReturnType<typeof seedTenant>>;
  const staffId = newId();

  beforeAll(async () => {
    a = await seedTenant({ subdomain: unique('sa'), plan: 'standard', users: [owner, member] });
    b = await seedTenant({ subdomain: unique('sb'), plan: 'standard', users: [outsider] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const userOf = (email: string) => a.users[email] as string;
  const redeem = (token: string, host = a.host) => app.as(null, host).get(REDEEM + token);

  it('the link works once: a session of that user, naming the staff member, for one hour', async () => {
    const userId = userOf(member);
    const inboxes = await Promise.all([owner, member].map(async (e) => readFakeInbox(e)));
    const token = await supportTicket(userId, a.tenantId, staffId);
    const before = Date.now();
    const res = await redeem(token);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/');
    const setCookie = res.headers.getSetCookie().join('\n');
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).not.toMatch(/domain=/i);
    expect(setCookie).toMatch(
      new RegExp(`Max-Age=(${SUPPORT_SESSION_SECONDS}|${SUPPORT_SESSION_SECONDS - 1})\\b`),
    );

    const [row] = await supportSessions(userId);
    expect(row).toMatchObject({ tenant: a.tenantId, staff: staffId });
    const lasts = (row as SessionRow).expires.getTime() - before;
    expect(lasts).toBeGreaterThan((SUPPORT_SESSION_SECONDS - 5) * 1000);
    expect(lasts).toBeLessThanOrEqual((SUPPORT_SESSION_SECONDS + 5) * 1000);

    // me.get reports it, and the user is who the staff member acts as.
    const me = await app.as({ cookie: cookieOf(res) }, a.host).call('me.get');
    expect(me.status).toBe(200);
    expect(me.data).toMatchObject({
      user: { id: userId },
      support: { staffId, expiresAt: (row as SessionRow).expires.toISOString() },
    });

    // The second use is refused, without a cookie or another session.
    const again = await redeem(token);
    expect([again.status, cookieOf(again)]).toEqual([404, '']);
    expect(await supportSessions(userId)).toHaveLength(1);

    // No mail went out in the request (the admins' mail is sent through the outbox, T01AS20).
    const after = await Promise.all([owner, member].map(async (e) => readFakeInbox(e)));
    expect(after.map((m) => m.length)).toEqual(inboxes.map((m) => m.length));
  });

  it('a session of a member signed in by themselves reports no support', async () => {
    const token = randomBytes(32).toString('hex');
    await withConn('admin', 'platform', (c) =>
      c.query(
        `insert into platform.handoffs (id, token_hash, kind, user_id, tenant_id, staff_id, expires_at)
         values ($1, $2, 'self', $3, $4, null, now() + interval '60 seconds')`,
        [newId(), sha256(token), userOf(owner), a.tenantId],
      ),
    );
    const res = await redeem(token);
    expect(res.status).toBe(302);
    const me = await app.as({ cookie: cookieOf(res) }, a.host).call('me.get');
    expect(me).toMatchObject({ status: 200, data: { support: null } });
  });

  it('the link is refused after 60 seconds', async () => {
    const userId = userOf(owner);
    const token = await supportTicket(userId, a.tenantId, staffId);
    const [stored] = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select extract(epoch from expires_at - now())::float8 as left from platform.handoffs
          where token_hash = $1`,
        [sha256(token)],
      ),
    );
    expect(Number(stored?.left)).toBeGreaterThan(55);
    expect(Number(stored?.left)).toBeLessThanOrEqual(60);
    // 61 seconds later.
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.handoffs set expires_at = expires_at - interval '61 seconds'
          where token_hash = $1`,
        [sha256(token)],
      ),
    );
    const count = (await supportSessions(userId)).length;
    const res = await redeem(token);
    expect([res.status, cookieOf(res)]).toEqual([404, '']);
    expect(await supportSessions(userId)).toHaveLength(count);
  });

  it("the link is refused on another tenant's hostname, and is spent", async () => {
    const userId = userOf(owner);
    const token = await supportTicket(userId, a.tenantId, staffId);
    const count = (await supportSessions(userId)).length;
    const wrong = await redeem(token, b.host);
    expect([wrong.status, cookieOf(wrong)]).toEqual([404, '']);
    const right = await redeem(token, a.host);
    expect([right.status, cookieOf(right)]).toEqual([404, '']);
    expect(await supportSessions(userId)).toHaveLength(count);
  });

  it('the link is refused for a user who is not a member of the tenant', async () => {
    const userId = b.users[outsider] as string;
    const token = await supportTicket(userId, a.tenantId, staffId);
    const res = await redeem(token);
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    expect(cookieOf(res)).toBe('');
    expect(await supportSessions(userId)).toHaveLength(0);
  });

  it('the session is refused at one hour plus one second, even when it was used throughout', async () => {
    const userId = userOf(member);
    const token = await supportTicket(userId, a.tenantId, staffId);
    const start = Date.now();
    const res = await redeem(token);
    expect(res.status).toBe(302);
    const client = app.as({ cookie: cookieOf(res) }, a.host);
    const rows = await supportSessions(userId);
    const expires = (rows.at(-1) as SessionRow).expires.getTime();

    vi.useFakeTimers({ toFake: ['Date'] });
    // Used every ten minutes, and in the last second: each use would refresh a normal session.
    for (const offset of [600, 1200, 1800, 2400, 3000, 3540, 3599]) {
      vi.setSystemTime(start + offset * 1000);
      const me = await client.call('me.get');
      expect(me.status, `after ${offset} s`).toBe(200);
      expect((me.data as { support: { expiresAt: string } }).support.expiresAt).toBe(
        new Date(expires).toISOString(),
      );
    }
    const stored = await supportSessions(userId);
    expect((stored.at(-1) as SessionRow).expires.getTime()).toBe(expires);

    vi.setSystemTime(start + (SUPPORT_SESSION_SECONDS + 1) * 1000);
    expect((await client.call('me.get')).status).toBe(401);
  });

  it('a support session ends one hour after it was created even if its row was moved later', async () => {
    const userId = userOf(member);
    const token = await supportTicket(userId, a.tenantId, staffId);
    const res = await redeem(token);
    const client = app.as({ cookie: cookieOf(res) }, a.host);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update auth.session set expires_at = now() + interval '30 days',
                created_at = now() - interval '3601 seconds'
          where user_id::text = $1 and support_staff_id is not null
            and created_at = (select max(created_at) from auth.session
                               where user_id::text = $1 and support_staff_id is not null)`,
        [userId],
      ),
    );
    expect((await client.call('me.get')).status).toBe(401);
  });

  it('the session refresh of the library leaves the expiry of a support session as it was', async () => {
    const userId = userOf(owner);
    const token = await supportTicket(userId, a.tenantId, staffId);
    const res = await redeem(token);
    const client = app.as({ cookie: cookieOf(res) }, a.host);
    const expires = (await supportSessions(userId)).at(-1)?.expires.getTime();
    // The library extends a session whose expiry is less than 30 days minus `updateAge` (one day)
    // away, which a one-hour expiry always is: every use asks for a refresh.
    expect((await client.call('me.get')).status).toBe(200);
    expect((await supportSessions(userId)).at(-1)?.expires.getTime()).toBe(expires);
  });

  it('the client role cannot insert a support hand-off; handoff_create makes only self ones', async () => {
    const insert = withConn('client', 'platform', (c) =>
      c.query(
        `insert into platform.handoffs
           (id, token_hash, kind, user_id, tenant_id, staff_id, staff_name, expires_at)
         values ($1, $2, 'support', $3, $4, $5, 'Test staff', now() + interval '60 seconds')`,
        [newId(), sha256(newId()), userOf(owner), a.tenantId, staffId],
      ),
    );
    await expect(insert).rejects.toMatchObject({ code: '42501' });
    const [ticket] = await withConn('client', 'platform', (c) =>
      c.query('select id::text as id from platform_api.handoff_create($1::uuid, $2::uuid)', [
        userOf(owner),
        a.tenantId,
      ]),
    );
    const [made] = await withConn('migrator', 'platform', (c) =>
      c.query('select kind, staff_id from platform.handoffs where id = $1', [ticket?.id]),
    );
    expect(made).toEqual({ kind: 'self', staff_id: null });
  });
});

describe('a change made in a support session', () => {
  it('is audited with the user and the staff member', async () => {
    const ws = await crmWorkspace();
    const app = testApp();
    const staffId = newId();
    const admin = ws.members.admin;
    const token = await supportTicket(admin.userId, ws.tenantId, staffId);
    const res = await app.as(null, ws.host).get(REDEEM + token);
    expect(res.status).toBe(302);
    const support = app.as({ cookie: cookieOf(res) }, ws.host);

    const created = await answer<{ id: string; version: number }>(
      support.call('records.create', {
        typeId: DEAL,
        values: { [NAME]: unique('support'), [STAGE]: 'lead' },
      }),
    );
    expect(created.status, JSON.stringify(created.data)).toBe(200);
    const updated = await support.call('records.update', {
      typeId: DEAL,
      id: created.data.id,
      expectedVersion: created.data.version,
      values: { [PROBABILITY]: 30 },
    });
    expect(updated.status, JSON.stringify(updated.data)).toBe(200);

    // The member's own session is audited without a staff member.
    const own = await app.as(admin.session, ws.host).call('records.update', {
      typeId: DEAL,
      id: created.data.id,
      expectedVersion: created.data.version + 1,
      values: { [PROBABILITY]: 35 },
    });
    expect(own.status, JSON.stringify(own.data)).toBe(200);

    // The admin role reads the audit log (the client role cannot), as the tenant.
    const rows = await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const found = await c.query(
        `select action, actor_user_id::text as user_id, actor_staff_id::text as staff_id
           from tenant.audit_log where object_id = $1 order by at, id`,
        [created.data.id],
      );
      await c.query('commit');
      return found;
    });
    expect(rows.map((r) => [r.user_id, r.staff_id])).toEqual([
      [admin.userId, staffId],
      [admin.userId, staffId],
      [admin.userId, null],
    ]);
  });
});
