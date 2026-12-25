// Staff access is visible (item 1.13, docs/design/part-01.md 2.10 and 4.6): a support sign-in
// writes its row of `tenant.staff_access` before the session exists (no row, no session), the
// row carries the staff member's name and never an email address or a reason, and
// `staffAccess.list` shows the rows to members holding `manageMembers`, newest first, in pages.
import { createHash, randomBytes } from 'node:crypto';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SUPPORT_SESSION_SECONDS } from '../../src/auth/index.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import { cookieOf, unique } from '../contract/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { removeSupportStaff, supportStaffMember } from '../support/staff-member.ts';

afterAll(removeSupportStaff);

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const REDEEM = '/api/handoff/redeem?token=';

interface Ticket {
  token: string;
  handoffId: string;
}

/** A `support` hand-off as `support.start` writes it, valid 60 s. */
async function supportTicket(
  userId: string,
  tenantId: string,
  staffId: string,
  staffName: string | null,
): Promise<Ticket> {
  const token = randomBytes(32).toString('hex');
  const handoffId = newId();
  await supportStaffMember(staffId);
  await withConn('admin', 'platform', (c) =>
    c.query(
      `insert into platform.handoffs
         (id, token_hash, kind, user_id, tenant_id, staff_id, staff_name, expires_at)
       values ($1, $2, 'support', $3, $4, $5, $6, now() + interval '60 seconds')`,
      [handoffId, sha256(token), userId, tenantId, staffId, staffName],
    ),
  );
  return { token, handoffId };
}

/** Rows of a tenant table, read by the migrator with the tenant set. */
async function tenantRows(tenantId: string, sql: string, params: unknown[] = []) {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows;
  });
}

/** The `auth.session` rows a hand-off made. */
async function sessionsOf(handoffId: string) {
  return withConn('migrator', 'platform', (c) =>
    c.query('select id, expires_at from auth.session where handoff_id = $1::uuid', [handoffId]),
  );
}

const accessOf = (tenantId: string, handoffId: string) =>
  tenantRows(tenantId, 'select * from tenant.staff_access where handoff_id = $1::uuid', [
    handoffId,
  ]);

interface Item {
  id: string;
  staffName: string;
  userId: string;
  userName: string;
  startedAt: string;
  expiresAt: string;
}
interface Page {
  items: Item[];
  nextCursor: string | null;
}

describe('staff access', () => {
  const app = testApp();
  let ws: Workspace;
  let other: Awaited<ReturnType<typeof seedTenant>>;
  const outsider = `${unique('outsider')}@example.test`;

  beforeAll(async () => {
    ws = await crmWorkspace();
    other = await seedTenant({ subdomain: unique('sx'), plan: 'standard', users: [outsider] });
  }, 120_000);

  const list = (input?: unknown) =>
    answer<Page & { code?: string }>(
      app.as(ws.members.admin.session, ws.host).call('staffAccess.list', input),
    );
  const redeem = (token: string, host = ws.host) => app.as(null, host).get(REDEEM + token);

  it('a support sign-in writes the row first: name, user, start and the session end', async () => {
    const staffId = newId();
    const user = ws.members.sales;
    const ticket = await supportTicket(user.userId, ws.tenantId, staffId, 'Dana Support');
    const before = Date.now();
    const res = await redeem(ticket.token);
    expect(res.status).toBe(302);
    expect(cookieOf(res)).not.toBe('');

    const [row] = await accessOf(ws.tenantId, ticket.handoffId);
    expect(row).toMatchObject({
      tenant_id: ws.tenantId,
      handoff_id: ticket.handoffId,
      staff_id: staffId,
      staff_name: 'Dana Support',
      user_id: user.userId,
    });
    const started = new Date(row?.started_at as Date).getTime();
    const expires = new Date(row?.expires_at as Date).getTime();
    expect(started).toBeGreaterThanOrEqual(before - 1000);
    expect(expires - started).toBe(SUPPORT_SESSION_SECONDS * 1000);
    // The row's end is the session's end.
    const [session] = await sessionsOf(ticket.handoffId);
    expect(new Date(session?.expires_at as Date).getTime()).toBe(expires);

    // Audited with both identities, and the event for the admins' mail (T01AS20) names the row.
    const audit = await tenantRows(
      ws.tenantId,
      `select action, object_kind, object_id, actor_user_id::text as user_id,
              actor_staff_id::text as staff_id
         from tenant.audit_log where object_id = $1`,
      [row?.id],
    );
    expect(audit).toEqual([
      {
        action: 'staff_access.start',
        object_kind: 'staff_access',
        object_id: row?.id,
        user_id: user.userId,
        staff_id: staffId,
      },
    ]);
    const events = await tenantRows(
      ws.tenantId,
      `select payload from tenant.outbox where topic = 'staff_access.started'
          and payload->>'id' = $1`,
      [row?.id],
    );
    expect(events).toEqual([{ payload: { id: row?.id } }]);
  });

  it('the row holds no email address and no reason: its columns are the design 3.2 ones', async () => {
    const columns = await withConn('migrator', 'tenant', (c) =>
      c.query(
        `select column_name::text as name from information_schema.columns
          where table_schema = 'tenant' and table_name = 'staff_access' order by ordinal_position`,
      ),
    );
    expect(columns.map((c) => c.name)).toEqual([
      'tenant_id',
      'id',
      'handoff_id',
      'staff_id',
      'staff_name',
      'user_id',
      'started_at',
      'expires_at',
    ]);
  });

  it('no session when the row cannot be written: an error, no cookie, no session row', async () => {
    const staffId = newId();
    const ticket = await supportTicket(ws.members.viewer.userId, ws.tenantId, staffId, 'Kim');
    // A row of this hand-off already exists: the insert fails on `unique (tenant_id, handoff_id)`.
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      await c.query(
        `insert into tenant.staff_access
           (tenant_id, id, handoff_id, staff_id, staff_name, user_id, started_at, expires_at)
         values ($1, $2, $3, $4, 'Earlier', $5, now(), now() + interval '1 hour')`,
        [ws.tenantId, newId(), ticket.handoffId, staffId, ws.members.viewer.userId],
      );
      await c.query('commit');
    });
    const res = await redeem(ticket.token);
    expect(res.status).toBe(500);
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(await sessionsOf(ticket.handoffId)).toEqual([]);
    // Only the row written before; the failed write left nothing.
    expect((await accessOf(ws.tenantId, ticket.handoffId)).map((r) => r.staff_name)).toEqual([
      'Earlier',
    ]);
    // The token is spent.
    const again = await redeem(ticket.token);
    expect([again.status, cookieOf(again)]).toEqual([404, '']);
  });

  it('no session and no row when the hand-off has no staff name (null or blank)', async () => {
    for (const name of [null, '  ']) {
      const ticket = await supportTicket(ws.members.viewer.userId, ws.tenantId, newId(), name);
      const res = await redeem(ticket.token);
      expect([res.status, cookieOf(res)], String(name)).toEqual([404, '']);
      expect(await sessionsOf(ticket.handoffId)).toEqual([]);
      expect(await accessOf(ws.tenantId, ticket.handoffId)).toEqual([]);
    }
  });

  // Found by the Fable review of T01AS07: a staff user entered with the address as the name
  // (or a hand-off row written with one) showed the tenant that address in the row, the list
  // and the email to its admins. Failed before the repair (302 and a row).
  it('no session and no row when the staff name holds an email address', async () => {
    for (const name of ['dana@staff.example', 'Dana <dana.lee@staff.example>']) {
      const ticket = await supportTicket(ws.members.viewer.userId, ws.tenantId, newId(), name);
      const res = await redeem(ticket.token);
      expect([res.status, cookieOf(res)], name).toEqual([404, '']);
      expect(await sessionsOf(ticket.handoffId)).toEqual([]);
      expect(await accessOf(ws.tenantId, ticket.handoffId)).toEqual([]);
    }
    // A name with an `@` that is no address is a name.
    const ticket = await supportTicket(
      ws.members.viewer.userId,
      ws.tenantId,
      newId(),
      'Dana @ desk',
    );
    expect((await redeem(ticket.token)).status).toBe(302);
    expect((await accessOf(ws.tenantId, ticket.handoffId)).map((r) => r.staff_name)).toEqual([
      'Dana @ desk',
    ]);
  });

  it('handoff_staff names the staff member of a support hand-off only', async () => {
    const staffId = newId();
    const ticket = await supportTicket(ws.members.viewer.userId, ws.tenantId, staffId, 'Lee');
    expect(await platformApi('client').handoff_staff(ticket.handoffId)).toEqual({
      staffId,
      staffName: 'Lee',
    });
    expect(await platformApi('client').handoff_staff(newId())).toBeNull();
    const self = await platformApi('client').handoff_create(ws.members.viewer.userId, ws.tenantId);
    expect(await platformApi('client').handoff_staff(self.id)).toBeNull();
  });

  it('staffAccess.list is refused without manageMembers', async () => {
    for (const member of [ws.members.sales, ws.members.viewer]) {
      const res = await answer<{ code: string }>(
        app.as(member.session, ws.host).call('staffAccess.list', {}),
      );
      expect([res.status, res.data.code], member.role).toEqual([403, 'FORBIDDEN']);
    }
    const anonymous = await app.as(null, ws.host).call('staffAccess.list', {});
    expect(anonymous.status).toBe(401);
  });

  it('staffAccess.list: newest first, in pages, with the names of staff and member', async () => {
    const staffId = newId();
    const made: string[] = [];
    for (const [i, member] of [ws.members.limited, ws.mover, ws.members.limited].entries()) {
      const ticket = await supportTicket(member.userId, ws.tenantId, staffId, `Page staff ${i}`);
      expect((await redeem(ticket.token)).status).toBe(302);
      made.push(ticket.handoffId);
    }
    const all = await tenantRows(
      ws.tenantId,
      'select id::text as id, handoff_id::text as handoff_id from tenant.staff_access order by started_at desc, id desc',
    );
    const newest = [...made]
      .reverse()
      .map((h) => all.find((r) => r.handoff_id === h)?.id as string);
    expect(all.slice(0, 3).map((r) => r.id)).toEqual(newest);

    const first = await list({ limit: 2 });
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    expect(first.data.items.map((i) => i.id)).toEqual(newest.slice(0, 2));
    expect(first.data.nextCursor).toBe(newest[1]);
    expect(first.data.items[0]).toMatchObject({
      staffName: 'Page staff 2',
      userId: ws.members.limited.userId,
    });
    expect(first.data.items[0]?.userName).not.toBe('');
    const item = first.data.items[0] as Item;
    expect(Date.parse(item.expiresAt) - Date.parse(item.startedAt)).toBe(
      SUPPORT_SESSION_SECONDS * 1000,
    );

    const second = await list({ limit: 2, cursor: first.data.nextCursor });
    expect(second.status).toBe(200);
    expect(second.data.items[0]?.id).toBe(newest[2]);

    // Walking every page from the start gives every row once, newest first, the last page
    // without a cursor; without `limit` a page has at most 50 rows.
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await list(cursor ? { cursor, limit: 2 } : { limit: 2 });
      expect(page.status).toBe(200);
      seen.push(...page.data.items.map((i) => i.id));
      cursor = page.data.nextCursor;
    } while (cursor);
    expect(seen).toEqual(all.map((r) => r.id));
    const whole = await list();
    expect(whole.data.items.map((i) => i.id)).toEqual(all.slice(0, 50).map((r) => r.id));
  });

  it('staffAccess.list refuses a bad cursor and a limit outside 1 to 100', async () => {
    const unknown = await list({ cursor: newId() });
    expect([unknown.status, unknown.data.code]).toEqual([422, 'VALIDATION']);
    const malformed = await list({ cursor: 'not-a-cursor' });
    expect([malformed.status, malformed.data.code]).toEqual([422, 'VALIDATION']);
    for (const limit of [0, 101, 1.5]) {
      const res = await list({ limit });
      expect(res.status, String(limit)).toBeGreaterThanOrEqual(400);
      expect(res.status, String(limit)).toBeLessThan(500);
    }
    expect((await list({ limit: 100 })).status).toBe(200);
  });

  it("another tenant's rows are invisible: not listed, and its row is no cursor", async () => {
    const outsiderId = other.users[outsider] as string;
    const ticket = await supportTicket(outsiderId, other.tenantId, newId(), 'Other staff');
    expect((await redeem(ticket.token, other.host)).status).toBe(302);
    const [theirs] = await accessOf(other.tenantId, ticket.handoffId);
    expect(theirs).toBeDefined();
    const mine = await list({ limit: 100 });
    expect(JSON.stringify(mine.data)).not.toContain(String(theirs?.id));
    expect(JSON.stringify(mine.data)).not.toContain('Other staff');
    const asCursor = await list({ cursor: String(theirs?.id) });
    expect([asCursor.status, asCursor.data.code]).toEqual([422, 'VALIDATION']);
    expect(JSON.stringify(asCursor.data)).not.toContain('Other staff');
  });
});
