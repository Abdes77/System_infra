// The redeem's re-check of the staff member (T12GS01; requirements Q12.73, Q12.77, Q12.78, Q12.87):
// a `support` hand-off made before its staff member was disabled, or before their role lost
// `support.signin`, opens nothing on the tenant host: `404`, no `tenant.staff_access` row, no
// session, no cookie. The staff member is asked about twice, before the row is written and once the
// session exists (the token is already spent then), so a disable that commits in between leaves no
// session either. `platform_api.handoff_staff_allowed` answers one bit and changes nothing. Every
// tenant, staff user and role here is made by this file and removed afterwards.
import { createHash, randomBytes } from 'node:crypto';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setSupportRedeemHookForTests } from '../../src/routes/handoff.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import { cookieOf, unique } from '../contract/support.ts';

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const sql = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

const suffix = Math.random().toString(36).slice(2, 10);
const roles: string[] = [];
const staffIds: string[] = [];

afterAll(async () => {
  setSupportRedeemHookForTests(null);
  if (staffIds.length) await sql('delete from staff."user" where id = any($1::uuid[])', [staffIds]);
  if (roles.length) await sql('delete from staff.roles where key = any($1::text[])', [roles]);
});

/** A staff role of this file holding `support.signin`. */
async function signinRole(name: string): Promise<string> {
  const key = `t12gs01-${name}-${suffix}`;
  roles.push(key);
  await sql(`insert into staff.roles (key, name, permissions) values ($1, $1, $2::text[])`, [
    key,
    ['support.signin', 'tenants.read'],
  ]);
  return key;
}

/** An active staff user of the role. */
async function staffOf(roleKey: string): Promise<string> {
  const id = newId();
  staffIds.push(id);
  await sql(`insert into staff."user" (id, name, email, role_key) values ($1, $2, $3, $4)`, [
    id,
    `Staff ${id.slice(-6)}`,
    `${id}@staff.test`,
    roleKey,
  ]);
  return id;
}

/**
 * The key of the lock of staff changes (`STAFF_CHANGE_LOCK_KEY` of
 * packages/server-admin/src/auth/managers.ts and of the wrapper of `handoff_staff_allowed`); a staff change holds it
 * exclusively until it commits.
 */
const STAFF_CHANGE_LOCK_KEY = '7310028786351826534';

/** A promise with its resolve function. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** The backends that wait for the lock of staff changes in this database now. */
async function lockWaiters(): Promise<number> {
  const rows = await sql(
    `select 1 from pg_locks
      where locktype = 'advisory' and not granted and objsubid = 1
        and database = (select oid from pg_database where datname = current_database())
        and ((classid::bigint << 32) | objid::bigint) = $1::bigint`,
    [STAFF_CHANGE_LOCK_KEY],
  );
  return rows.length;
}

/** Polls until `found` holds; fails after `limitMs`. */
async function until(found: () => Promise<boolean>, what: string, limitMs = 10_000) {
  const end = Date.now() + limitMs;
  for (;;) {
    if (await found()) return;
    if (Date.now() > end) throw new Error(`${what} was never seen`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

const ban = (staffId: string) =>
  sql(`update staff."user" set banned = true, ban_reason = 'test' where id = $1`, [staffId]);

describe("the redeem's re-check of the staff member", () => {
  const app = testApp();
  const member = `${unique('member')}@example.test`;
  let ws: Awaited<ReturnType<typeof seedTenant>>;
  let role: string;

  beforeAll(async () => {
    ws = await seedTenant({ subdomain: unique('gs'), plan: 'standard', users: [member] });
    role = await signinRole('a');
  });

  const userId = () => ws.users[member] as string;

  /** A hand-off of `kind` written as the migrator, valid 60 s: its id and token. */
  async function ticket(kind: 'self' | 'support', staffId: string | null = null) {
    const token = randomBytes(32).toString('hex');
    const id = newId();
    await sql(
      `insert into platform.handoffs
         (id, token_hash, kind, user_id, tenant_id, staff_id, staff_name, expires_at)
       values ($1, $2, $3, $4, $5, $6, $7, now() + interval '60 seconds')`,
      [id, sha256(token), kind, userId(), ws.tenantId, staffId, staffId ? 'Test staff' : null],
    );
    return { id, token };
  }

  const redeem = (token: string) => app.as(null, ws.host).get(`/api/handoff/redeem?token=${token}`);

  /** What the redeem left: the tenant's rows and the sessions of the hand-off. */
  async function leftBy(handoffId: string) {
    const sessions = await sql('select 1 from auth.session where handoff_id = $1::uuid', [
      handoffId,
    ]);
    const access = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const rows = await c.query('select 1 from tenant.staff_access where handoff_id = $1::uuid', [
        handoffId,
      ]);
      await c.query('commit');
      return rows;
    });
    return { sessions: sessions.length, access: access.length };
  }

  /** The refusal of a support redeem: 404, no cookie, nothing left behind. */
  async function expectRefused(handoff: { id: string; token: string }) {
    const res = await redeem(handoff.token);
    expect([res.status, res.headers.getSetCookie()]).toEqual([404, []]);
    expect(await leftBy(handoff.id)).toEqual({ sessions: 0, access: 0 });
  }

  it('a staff member who may sign in is let in (302, a session, the row)', async () => {
    const staffId = await staffOf(role);
    const handoff = await ticket('support', staffId);
    expect(await platformApi('client').handoff_staff_allowed(handoff.id)).toBe(true);
    const res = await redeem(handoff.token);
    expect(res.status).toBe(302);
    expect(cookieOf(res)).not.toBe('');
    expect(await leftBy(handoff.id)).toEqual({ sessions: 1, access: 1 });
  });

  it('a staff member disabled after the hand-off was made is refused', async () => {
    const staffId = await staffOf(role);
    const handoff = await ticket('support', staffId);
    await ban(staffId);
    expect(await platformApi('client').handoff_staff_allowed(handoff.id)).toBe(false);
    await expectRefused(handoff);
  });

  it('a staff member whose role lost support.signin after the hand-off was made is refused', async () => {
    const shrinking = await signinRole('b');
    const staffId = await staffOf(shrinking);
    const handoff = await ticket('support', staffId);
    await sql(`update staff.roles set permissions = '{tenants.read}' where key = $1`, [shrinking]);
    expect(await platformApi('client').handoff_staff_allowed(handoff.id)).toBe(false);
    await expectRefused(handoff);
  });

  it('a staff member moved to a role without support.signin is refused', async () => {
    const without = `t12gs01-c-${suffix}`;
    roles.push(without);
    await sql(`insert into staff.roles (key, name, permissions) values ($1, $1, '{usage.read}')`, [
      without,
    ]);
    const staffId = await staffOf(role);
    const handoff = await ticket('support', staffId);
    await sql(`update staff."user" set role_key = $2 where id = $1`, [staffId, without]);
    await expectRefused(handoff);
  });

  it('an owner is allowed even when the owner row lacks the name', async () => {
    const ownerId = await staffOf('owner');
    const handoff = await ticket('support', ownerId);
    // Changed only inside a transaction that is rolled back: other files read the owner row.
    const allowed = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(
          `update staff.roles set permissions = array_remove(permissions, 'support.signin')
            where key = 'owner'`,
        );
        const [row] = await c.query<{ allowed: boolean }>(
          'select platform_api.handoff_staff_allowed($1::uuid) as allowed',
          [handoff.id],
        );
        return row?.allowed;
      } finally {
        await c.query('rollback');
      }
    });
    expect(allowed).toBe(true);
    // A banned owner is not.
    await ban(ownerId);
    expect(await platformApi('client').handoff_staff_allowed(handoff.id)).toBe(false);
  });

  it('answers false for an unknown id, a self hand-off and a tenant id, never an error', async () => {
    const self = await ticket('self');
    const api = platformApi('client');
    expect(await api.handoff_staff_allowed(newId())).toBe(false);
    expect(await api.handoff_staff_allowed(self.id)).toBe(false);
    expect(await api.handoff_staff_allowed(ws.tenantId)).toBe(false);
    // A support hand-off whose staff member is gone.
    expect(await api.handoff_staff_allowed((await ticket('support', newId())).id)).toBe(false);
  });

  it('a self hand-off redeems as before', async () => {
    const self = await ticket('self');
    const res = await redeem(self.token);
    expect(res.status).toBe(302);
    expect(cookieOf(res)).not.toBe('');
    expect((await leftBy(self.id)).sessions).toBe(1);
  });

  it('a disable that commits between the first check and the session leaves no session', async () => {
    const staffId = await staffOf(role);
    const handoff = await ticket('support', staffId);
    let ran = 0;
    setSupportRedeemHookForTests(async () => {
      ran += 1;
      await ban(staffId);
    });
    try {
      const res = await redeem(handoff.token);
      expect([res.status, res.headers.getSetCookie()]).toEqual([404, []]);
    } finally {
      setSupportRedeemHookForTests(null);
    }
    expect(ran).toBe(1);
    // The row of the attempted sign-in stays; the session is gone.
    expect(await leftBy(handoff.id)).toEqual({ sessions: 0, access: 1 });
    // The token was spent: a second try is refused too.
    expect((await redeem(handoff.token)).status).toBe(404);
  });

  it('a disable still running when the session is made is waited for: no session survives it', async () => {
    // The change has ended the staff member's sessions but not committed yet when the redeem makes
    // its session and asks again: the second check waits for the change (its lock), reads the
    // committed ban and deletes the session, which the change's own delete could not see.
    const staffId = await staffOf(role);
    const handoff = await ticket('support', staffId);
    const locked = deferred<void>();
    const release = deferred<void>();
    let changing: Promise<void> | undefined;
    setSupportRedeemHookForTests(async () => {
      changing = withConn('migrator', 'platform', async (c) => {
        await c.query('begin');
        try {
          await c.query('select pg_advisory_xact_lock($1::bigint)', [STAFF_CHANGE_LOCK_KEY]);
          await c.query(
            `update staff."user" set banned = true, ban_reason = 'test' where id = $1::uuid`,
            [staffId],
          );
          await c.query('delete from auth.session where support_staff_id = $1::uuid', [staffId]);
          await c.query(
            `delete from platform.handoffs
              where kind = 'support' and used_at is null and staff_id = $1::uuid`,
            [staffId],
          );
          locked.resolve();
          await release.promise;
          await c.query('commit');
        } catch (error) {
          await c.query('rollback');
          throw error;
        }
      });
      changing.catch(() => {});
      await Promise.race([locked.promise, changing]);
    });
    try {
      const before = await lockWaiters();
      const redeeming = redeem(handoff.token);
      await Promise.race([
        until(async () => (await lockWaiters()) > before, 'the redeem waiting for the change'),
        redeeming.then((res) => {
          throw new Error(`the redeem answered ${res.status} while the change was running`);
        }),
      ]);
      release.resolve();
      const res = await redeeming;
      expect([res.status, res.headers.getSetCookie()]).toEqual([404, []]);
    } finally {
      release.resolve();
      setSupportRedeemHookForTests(null);
      await changing?.catch(() => {});
    }
    expect(await leftBy(handoff.id)).toEqual({ sessions: 0, access: 1 });
  }, 15_000);
});
