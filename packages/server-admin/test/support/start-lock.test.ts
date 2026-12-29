// The staff lock in `support.start` (T12GS01; requirements Q12.73, Q12.77, Q12.78, Q12.87): a start
// takes the lock of staff changes in its shared form and reads the caller's rights fresh, so a
// staff member who is disabled, whose role loses `support.signin`, or who is moved to a role
// without it gets no hand-off made while the change commits or before it. Both orders of each
// change are run one step after the other (never `Promise.all`): (a) the change holds the
// exclusive lock, the start is seen waiting and then refused; (b) the start holds its shared lock
// after its insert, the change is seen waiting and then ends the hand-off. Two starts do not wait
// for each other. Every role, staff user and tenant here is made by this file.
import { authDb, platformApi, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, setStaffChangeWaitForTests, withConn } from '@erp/db/testing';
import { seedTenant } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { staffAuditScope } from '../../src/audit.ts';
import type { AdminContext } from '../../src/procedures/base.ts';
import { saveStaffRole } from '../../src/procedures/staff-roles.ts';
import { changeStaffUser } from '../../src/procedures/staff-users.ts';
import { createSupportHandoff } from '../../src/procedures/support.ts';
import {
  lockStaffChanges,
  lockStaffChangesShared,
  STAFF_CHANGE_LOCK_KEY,
} from '../../src/staff-rules.ts';
import { adminTestApp } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const KEY = STAFF_CHANGE_LOCK_KEY.toString();
const sql = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

const suffix = Math.random().toString(36).slice(2, 10);
const roles: string[] = [];
const staffIds: string[] = [];
let counter = 0;

afterAll(async () => {
  if (staffIds.length) {
    await sql(`delete from platform.handoffs where staff_id = any($1::uuid[])`, [staffIds]);
    await sql(`delete from staff."user" where id = any($1::uuid[])`, [staffIds]);
  }
  if (roles.length) await sql('delete from staff.roles where key = any($1::text[])', [roles]);
});

/** A role of this file. */
async function roleOf(permissions: string[]): Promise<string> {
  counter += 1;
  const key = `t12gs01-${counter}-${suffix}`;
  roles.push(key);
  await sql('insert into staff.roles (key, name, permissions) values ($1, $1, $2::text[])', [
    key,
    permissions,
  ]);
  return key;
}

/** An active staff user of the role. */
async function staffOf(roleKey: string): Promise<string> {
  const id = newId();
  staffIds.push(id);
  await sql('insert into staff."user" (id, name, email, role_key) values ($1, $2, $3, $4)', [
    id,
    `Staff ${id.slice(-6)}`,
    `${id}@staff.test`,
    roleKey,
  ]);
  return id;
}

/** A promise with its resolve function. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** Waits until `ready` settles; fails when `work` ends first. */
async function reached(ready: Promise<unknown>, work: Promise<unknown>, what: string) {
  await Promise.race([
    ready,
    work.then(() => {
      throw new Error(`${what} ended before it was released`);
    }),
  ]);
}

/** The backends that wait for the lock of staff changes in this database now. */
async function waiters(): Promise<number[]> {
  const rows = await sql<{ pid: number }>(
    `select pid from pg_locks
      where locktype = 'advisory' and not granted and objsubid = 1
        and database = (select oid from pg_database where datname = current_database())
        and ((classid::bigint << 32) | objid::bigint) = $1::bigint`,
    [KEY],
  );
  return rows.map((r) => Number(r.pid));
}

/** Polls `pg_locks` until `found` holds; fails after `limitMs`. */
async function until(found: () => Promise<boolean>, what: string, limitMs = 10_000) {
  const end = Date.now() + limitMs;
  for (;;) {
    if (await found()) return;
    if (Date.now() > end) throw new Error(`${what} was never seen`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

const pidOf = async (tx: SqlRunner): Promise<number> =>
  Number((await tx.query<{ pid: number }>('select pg_backend_pid() as pid'))[0]?.pid);

/** The hand-offs of the staff member nobody redeemed. */
const unredeemed = async (staffId: string): Promise<number> =>
  (
    await sql(
      `select 1 from platform.handoffs where kind = 'support' and used_at is null and staff_id = $1`,
      [staffId],
    )
  ).length;

const auditRows = async (staffId: string): Promise<number> =>
  (await sql('select 1 from platform.staff_audit where staff_id = $1', [staffId])).length;

describe('the staff lock in support.start', () => {
  const member = `member.${newId().slice(-10)}@example.test`;
  let tenant: Awaited<ReturnType<typeof seedTenant>>;
  let editor: string;
  let without: string;

  beforeAll(async () => {
    tenant = await seedTenant({
      subdomain: `gsl${newId().replaceAll('-', '').slice(-10)}`,
      plan: 'standard',
      users: [member],
    });
    editor = await staffOf('owner');
    without = await roleOf(['tenants.read']);
  });

  const input = () => ({
    tenantId: tenant.tenantId,
    userId: tenant.users[member] as string,
    reason: 'Ticket',
  });

  /** The context the gate builds; its permissions are left empty: the start must not read them. */
  const contextOf = (staffId: string, roleKey: string): AdminContext => {
    const requestId = newId();
    return {
      requestId,
      staff: { staffId, roleKey, secondFactor: true },
      permissions: [],
      audit: staffAuditScope({ staffId, procedure: 'support.start', input: input(), requestId }),
    };
  };

  /** A staff member of a fresh role holding `support.signin`. */
  async function supporter() {
    const roleKey = await roleOf(['support.signin', 'tenants.read']);
    return { roleKey, staffId: await staffOf(roleKey) };
  }
  type Supporter = Awaited<ReturnType<typeof supporter>>;

  /** The three changes that take `support.signin` away, on the caller's transaction. */
  const changes: Record<string, (tx: SqlRunner, s: Supporter) => Promise<{ ok: boolean }>> = {
    'staffUsers.setDisabled': (tx, s) =>
      changeStaffUser(tx, editor, { kind: 'setDisabled', staffId: s.staffId, disabled: true }),
    'staffRoles.save without support.signin': (tx, s) =>
      saveStaffRole(tx, editor, {
        key: s.roleKey,
        name: s.roleKey,
        permissions: ['tenants.read'],
        version: 1,
      }),
    'staffUsers.setRole to a role without it': (tx, s) =>
      changeStaffUser(tx, editor, { kind: 'setRole', staffId: s.staffId, roleKey: without }),
  };

  describe.each(Object.keys(changes))('%s', (name) => {
    const change = changes[name] as (typeof changes)[string];

    it('(a) committing while the start waits: the start is refused, nothing is made', async () => {
      const s = await supporter();
      const locked = deferred<void>();
      const release = deferred<void>();
      const changing = authDb('admin').transaction(async (tx) => {
        const result = await change(tx, s);
        locked.resolve();
        await release.promise;
        return result;
      });
      try {
        await reached(locked.promise, changing, 'the change');
        const before = new Set(await waiters());
        const app = adminTestApp({ session: { ...contextOf(s.staffId, s.roleKey).staff } });
        const starting = app.call('support.start', { ...input(), staffId: s.staffId });
        let settled = false;
        void starting.finally(() => {
          settled = true;
        });
        await until(
          async () => (await waiters()).some((pid) => !before.has(pid)),
          'the start waiting for the lock',
        );
        expect(settled).toBe(false);
        release.resolve();
        expect((await changing).ok).toBe(true);
        const res = await starting;
        expect(res.status).toBe(403);
        expect(res.data).toMatchObject({ code: 'FORBIDDEN' });
      } finally {
        release.resolve();
        await changing.catch(() => {});
      }
      expect(await unredeemed(s.staffId)).toBe(0);
      expect(await auditRows(s.staffId)).toBe(0);
    }, 15_000);

    it('(b) a change while the start holds its lock: it waits, then ends the hand-off', async () => {
      const s = await supporter();
      const made = deferred<void>();
      const release = deferred<void>();
      const starting = authDb('admin').transaction(async (tx) => {
        const result = await createSupportHandoff(
          tx,
          contextOf(s.staffId, s.roleKey),
          input(),
          newId(),
        );
        made.resolve();
        await release.promise;
        return result;
      });
      try {
        await reached(made.promise, starting, 'the start');
        const pid = deferred<number>();
        const changing = authDb('admin').transaction(async (tx) => {
          pid.resolve(await pidOf(tx));
          return change(tx, s);
        });
        changing.catch(() => {});
        const waiting = await pid.promise;
        await until(async () => (await waiters()).includes(waiting), 'the change waiting');
        release.resolve();
        expect(await starting).toMatchObject({ ok: true, hostname: tenant.host });
        expect((await changing).ok).toBe(true);
      } finally {
        release.resolve();
        await starting.catch(() => {});
      }
      expect(await unredeemed(s.staffId)).toBe(0);
    }, 15_000);
  });

  it('two starts do not wait for each other: both hold the shared lock at once', async () => {
    const a = await supporter();
    const b = await supporter();
    const release = deferred<void>();
    const pids = [deferred<number>(), deferred<number>()];
    const starts = [a, b].map((s, i) =>
      authDb('admin').transaction(async (tx) => {
        (pids[i] as (typeof pids)[number]).resolve(await pidOf(tx));
        const result = await createSupportHandoff(
          tx,
          contextOf(s.staffId, s.roleKey),
          input(),
          newId(),
        );
        await release.promise;
        return result;
      }),
    );
    for (const s of starts) s.catch(() => {});
    try {
      const both = await Promise.all(pids.map((p) => p.promise));
      // A staff change of another file may hold the lock for a moment: retried until both hold it.
      await until(async () => {
        const rows = await sql<{ pid: number }>(
          `select distinct pid from pg_locks
            where pid = any($1::int[]) and locktype = 'advisory' and granted
              and mode = 'ShareLock' and objsubid = 1
              and ((classid::bigint << 32) | objid::bigint) = $2::bigint`,
          [both, KEY],
        );
        return rows.length === 2;
      }, 'both starts holding the shared lock');
      release.resolve();
      for (const s of starts) expect(await s).toMatchObject({ ok: true });
    } finally {
      release.resolve();
      await Promise.allSettled(starts);
    }
    expect(await unredeemed(a.staffId)).toBe(1);
    expect(await unredeemed(b.staffId)).toBe(1);
  }, 15_000);

  it('lockStaffChangesShared refuses a runner that is not a transaction', async () => {
    await expect(lockStaffChangesShared(authDb('admin'))).rejects.toThrow(/inside a transaction/);
  });

  it('lockStaffChangesShared refuses a transaction that is not read committed', async () => {
    const attempt = authDb('admin').transaction(async (tx) => {
      await tx.query('set transaction isolation level repeatable read');
      await lockStaffChangesShared(tx);
    });
    await expect(attempt).rejects.toThrow(/read committed/);
  });

  it('a start gives up when a staff change does not end: an internal error, no hand-off', async () => {
    const s = await supporter();
    const locked = deferred<void>();
    const release = deferred<void>();
    // On a connection of its own, as an operator's session or a stalled process would hold it.
    const holding = withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query('select pg_advisory_xact_lock($1::bigint)', [KEY]);
      locked.resolve();
      await release.promise;
      await c.query('rollback');
    });
    // Short, so the staff changes of other test files are held up less; 3 seconds otherwise.
    expect(setStaffChangeWaitForTests(400)).toBe(3000);
    try {
      await reached(locked.promise, holding, 'the holder');
      const app = adminTestApp({ session: { ...contextOf(s.staffId, s.roleKey).staff } });
      const starting = app.call('support.start', { ...input(), staffId: s.staffId });
      const late = new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('the start still waits')), 5000).unref();
      });
      const res = await Promise.race([starting, late]);
      expect(res.status).toBe(500);
      expect(res.data).toMatchObject({ code: 'INTERNAL_SERVER_ERROR' });
      expect(JSON.stringify(res.data)).not.toMatch(/lock/i);
    } finally {
      setStaffChangeWaitForTests(null);
      release.resolve();
      await holding;
    }
    expect(await unredeemed(s.staffId)).toBe(0);
    expect(await auditRows(s.staffId)).toBe(0);
  }, 15_000);

  it('the limit of the wait does not stay in force after the lock', async () => {
    const waits = async (before: string | null) =>
      authDb('admin').transaction(async (tx) => {
        if (before !== null) await tx.query(`set local lock_timeout = '${before}'`);
        const read = async () =>
          (await tx.query<{ v: string }>(`select current_setting('lock_timeout') as v`))[0]?.v;
        const had = await read();
        await lockStaffChangesShared(tx);
        return [had, await read()];
      });
    expect(await waits(null)).toEqual(['0', '0']);
    expect(await waits('7s')).toEqual(['7s', '7s']);
  });

  it("the redeem's question (handoff_staff_allowed) waits for a running staff change", async () => {
    // The wrapper of @erp/db takes the same lock in its shared form before it asks, so the redeem
    // of the tenant host reads what a running staff change commits (review of T12GS01a).
    const locked = deferred<void>();
    const release = deferred<void>();
    const change = authDb('admin').transaction(async (tx) => {
      await lockStaffChanges(tx);
      locked.resolve();
      await release.promise;
    });
    let asking: Promise<boolean> | undefined;
    try {
      await reached(locked.promise, change, 'the staff change');
      const before = (await waiters()).length;
      asking = platformApi('admin').handoff_staff_allowed(newId());
      await Promise.race([
        until(async () => (await waiters()).length > before, 'the question waiting for the change'),
        asking.then(() => {
          throw new Error('the question was answered while the change was running');
        }),
      ]);
    } finally {
      release.resolve();
      await change;
    }
    expect(await asking).toBe(false);
  }, 15_000);

  it('a start by a staff member who is disabled already is refused without a hand-off', async () => {
    const s = await supporter();
    await sql(`update staff."user" set banned = true where id = $1`, [s.staffId]);
    const result = await authDb('admin').transaction((tx) =>
      createSupportHandoff(tx, contextOf(s.staffId, s.roleKey), input(), newId()),
    );
    expect(result).toEqual({ ok: false, error: 'FORBIDDEN' });
    expect(await unredeemed(s.staffId)).toBe(0);
    expect(await auditRows(s.staffId)).toBe(0);
  });
});
