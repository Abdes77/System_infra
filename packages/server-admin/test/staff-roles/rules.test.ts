// The rules of a staff change (T12AS03, docs/design/part-12.md 2.3 and 5.4): the pure rules, the
// editor's rights read fresh inside the transaction, the last-manager rule, and two owners demoting
// each other at the same time. The database cases run in a scratch platform database of their own
// (`scratch.ts`): in the shared test database many owners exist, so the last manager cannot be
// staged there. Each case starts from no staff users and only the roles `owner` and `support`.
import { STAFF_PERMISSIONS } from '@erp/api-contract-admin';
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  isStaffRoleKey as exportedIsStaffRoleKey,
  STAFF_ROLE_KEY as exportedRoleKey,
  staffCovers as exportedStaffCovers,
} from '@erp/server-admin';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  editorRights,
  isStaffRoleKey,
  lastManagerLeft,
  lockStaffChanges,
  type ManagerChange,
  ownAccount,
  ownerFixed,
  STAFF_CHANGE_LOCK_KEY,
  STAFF_ROLE_KEY,
  type StaffChangeRefusal,
  staffCovers,
  unknownPermissions,
} from '../../src/staff-rules.ts';
import {
  createScratchPlatform,
  SCRATCH_TIMEOUT_MS,
  type ScratchPlatform,
  scratchDatabases,
} from './scratch.ts';

describe('the pure rules', () => {
  it('names every refusal of a staff change', () => {
    const codes = [
      'invalid_key',
      'key_taken',
      'unknown_permission',
      'exceeds_own_rights',
      'owner_fixed',
      'in_use',
      'last_manager',
      'own_account',
      'unknown_role',
      'email_taken',
    ] as const satisfies readonly StaffChangeRefusal[];
    expect(new Set(codes).size).toBe(10);
  });

  it('exports staffCovers, STAFF_ROLE_KEY and isStaffRoleKey from the package', () => {
    expect(exportedStaffCovers).toBe(staffCovers);
    expect(exportedRoleKey).toBe(STAFF_ROLE_KEY);
    expect(exportedIsStaffRoleKey).toBe(isStaffRoleKey);
    expect(STAFF_ROLE_KEY.source).toBe('^[a-z][a-z0-9_-]{1,39}$');
  });

  it('refuses a malformed role key (invalid_key) and passes a well-formed one', () => {
    for (const key of ['ab', 'sales-lead_2', 'owner', `a${'b'.repeat(39)}`]) {
      expect(isStaffRoleKey(key), key).toBe(true);
    }
    for (const key of ['', 'a', 'Ab', '1ab', '-ab', 'a b', 'a.b', 'ünder', `a${'b'.repeat(40)}`]) {
      expect(isStaffRoleKey(key), key).toBe(false);
    }
    expect(isStaffRoleKey(42)).toBe(false);
    expect(isStaffRoleKey(undefined)).toBe(false);
  });

  it('covers a list only with every name of it held (exceeds_own_rights)', () => {
    const held = ['tenants.read', 'usage.read', 'staff.manage'];
    expect(staffCovers(held, [...held])).toBe(true);
    expect(staffCovers(held, ['usage.read'])).toBe(true);
    expect(staffCovers(held, [])).toBe(true);
    expect(staffCovers([], [])).toBe(true);
    expect(staffCovers(held, [...held, 'tenants.write'])).toBe(false);
    expect(staffCovers([], ['usage.read'])).toBe(false);
    expect(staffCovers(['usage.read'], ['usage.read', 'usage.read'])).toBe(true);
  });

  it('names the permissions outside STAFF_PERMISSIONS (unknown_permission)', () => {
    expect(unknownPermissions([...STAFF_PERMISSIONS])).toEqual([]);
    expect(unknownPermissions([])).toEqual([]);
    expect(unknownPermissions(['usage.read', 'tenants.delete', 'x', 'tenants.delete'])).toEqual([
      'tenants.delete',
      'x',
    ]);
    expect(unknownPermissions(['Usage.read'])).toEqual(['Usage.read']);
  });

  it('keeps owner fixed (owner_fixed)', () => {
    expect(ownerFixed('owner')).toBe(true);
    expect(ownerFixed('support')).toBe(false);
    expect(ownerFixed('owners')).toBe(false);
  });

  it('refuses a change of the own account (own_account)', () => {
    const me = newId();
    expect(ownAccount(me, me)).toBe(true);
    expect(ownAccount(me, newId())).toBe(false);
  });

  it('knows the own account whatever the letter case of either id', () => {
    // A uuid names the same row in upper and in lower case (`$1::uuid`), so the rule must too.
    const me = newId();
    expect(me.toUpperCase()).not.toBe(me);
    expect(ownAccount(me.toUpperCase(), me)).toBe(true);
    expect(ownAccount(me, me.toUpperCase())).toBe(true);
    expect(ownAccount(me.toUpperCase(), newId())).toBe(false);
  });
});

// ---------- the database side, in a scratch platform database ----------

let scratch: ScratchPlatform | undefined;
const db = (): ScratchPlatform => {
  if (!scratch) throw new Error('no scratch database');
  return scratch;
};
const query = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  db().admin.query<R>(text, params);

beforeAll(() => {
  scratch = createScratchPlatform('rules');
}, SCRATCH_TIMEOUT_MS);
afterAll(() => {
  scratch?.drop();
  expect(scratchDatabases('rules')).toEqual([]);
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  await query('delete from staff.two_factor');
  await query('delete from staff."user"');
  await query(`delete from staff.roles where key not in ('owner', 'support')`);
});

/** A staff user of this role, active unless `banned`. */
async function staffUser(roleKey: string | null, banned = false): Promise<string> {
  const id = newId();
  await query(
    `insert into staff."user" (id, name, email, role_key, banned) values ($1, $2, $3, $4, $5)`,
    [id, `User ${id.slice(-6)}`, `${id}@staff.test`, roleKey, banned],
  );
  return id;
}

async function role(key: string, permissions: string[]): Promise<string> {
  await query('insert into staff.roles (key, name, permissions) values ($1, $1, $2::text[])', [
    key,
    permissions,
  ]);
  return key;
}

/** The ids of the active staff users holding staff.manage, as the rule counts them. */
async function activeManagers(): Promise<string[]> {
  const rows = await query<{ id: string }>(
    `select u.id from staff."user" u left join staff.roles r on r.key = u.role_key
      where u.banned is not true
        and (u.role_key = 'owner' or coalesce('staff.manage' = any (r.permissions), false))
      order by u.id`,
  );
  return rows.map((r) => r.id);
}

const leftWithout = (change: ManagerChange): Promise<boolean> =>
  db().admin.transaction(async (tx) => {
    await lockStaffChanges(tx);
    return lastManagerLeft(tx, change);
  });

class Rollback extends Error {}
/** Runs `fn` in a transaction that is rolled back afterwards; returns what `fn` returned. */
async function rolledBack<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> {
  let out: T | undefined;
  await db()
    .admin.transaction(async (tx) => {
      out = await fn(tx);
      throw new Rollback();
    })
    .catch((error: unknown) => {
      if (!(error instanceof Rollback)) throw error;
    });
  return out as T;
}

describe('lockStaffChanges', () => {
  /** How many backends hold the lock of staff changes in this database now. */
  async function holders(): Promise<number> {
    const rows = await query<{ n: number }>(
      `select count(*)::int as n from pg_locks
        where locktype = 'advisory' and granted
          and database = (select oid from pg_database where datname = current_database())
          and ((classid::bigint << 32) | objid::bigint) = $1::bigint`,
      [STAFF_CHANGE_LOCK_KEY.toString()],
    );
    return rows[0]?.n ?? 0;
  }

  it('holds the lock until the transaction ends', async () => {
    await db().admin.transaction(async (tx) => {
      await lockStaffChanges(tx);
      expect(await holders()).toBe(1);
      // A second call in the same transaction is harmless.
      await lockStaffChanges(tx);
    });
    expect(await holders()).toBe(0);
  });

  it('refuses a runner that is not a transaction, where the lock would be gone at once', async () => {
    await expect(lockStaffChanges(db().admin)).rejects.toThrow(/inside a transaction/);
    expect(await holders()).toBe(0);
  });

  it.each(['repeatable read', 'serializable'])(
    'refuses a %s transaction, whose reads would not see what the lock waited for',
    async (level) => {
      const attempt = db().admin.transaction(async (tx) => {
        await tx.query(`set transaction isolation level ${level}`);
        await lockStaffChanges(tx);
      });
      await expect(attempt).rejects.toThrow(/read committed/);
      expect(await holders()).toBe(0);
    },
  );
});

describe('editorRights', () => {
  it('gives null for a missing editor, a banned one and an id that is not a uuid', async () => {
    const banned = await staffUser('owner', true);
    await rolledBack(async (tx) => {
      await lockStaffChanges(tx);
      expect(await editorRights(tx, newId())).toBeNull();
      expect(await editorRights(tx, banned)).toBeNull();
      expect(await editorRights(tx, 'staff-1')).toBeNull();
    });
  });

  it('gives owner every name of STAFF_PERMISSIONS whatever its row says', async () => {
    const owner = await staffUser('owner');
    const rights = await rolledBack(async (tx) => {
      await lockStaffChanges(tx);
      await tx.query(`update staff.roles set permissions = '{}' where key = 'owner'`);
      return editorRights(tx, owner);
    });
    expect(rights).toEqual([...STAFF_PERMISSIONS]);
  });

  it('keeps only the known names of a row, in the order of STAFF_PERMISSIONS', async () => {
    await role('mixed', ['usage.read', 'tenants.delete', 'tenants.read', 'Staff.manage']);
    const editor = await staffUser('mixed');
    const rights = await rolledBack((tx) => editorRights(tx, editor));
    expect(rights).toEqual(['tenants.read', 'usage.read']);
    expect(await rolledBack((tx) => editorRights(tx, editor))).toEqual(rights);
  });

  it('gives nothing for a role key without a row, or no role', async () => {
    const none = await staffUser(null);
    expect(await rolledBack((tx) => editorRights(tx, none))).toEqual([]);
  });

  it('sees a role shrunk inside the transaction at once (no cache)', async () => {
    await role('lead', ['staff.manage', 'tenants.read']);
    const editor = await staffUser('lead');
    const [before, after] = await rolledBack(async (tx) => {
      await lockStaffChanges(tx);
      const first = await editorRights(tx, editor);
      await tx.query(`update staff.roles set permissions = '{tenants.read}' where key = 'lead'`);
      return [first, await editorRights(tx, editor)];
    });
    expect(before).toEqual(['tenants.read', 'staff.manage']);
    expect(after).toEqual(['tenants.read']);
  });
});

describe('lastManagerLeft', () => {
  it('refuses demoting or disabling the one owner left', async () => {
    const owner = await staffUser('owner');
    const support = await staffUser('support');
    await role('lead', ['staff.manage']);
    expect(await leftWithout({ kind: 'user', staffId: owner, roleKey: 'support' })).toBe(true);
    expect(await leftWithout({ kind: 'user', staffId: owner, roleKey: 'nobody' })).toBe(true);
    expect(await leftWithout({ kind: 'disable', staffId: owner })).toBe(true);
    // Changes that keep a manager.
    expect(await leftWithout({ kind: 'user', staffId: owner, roleKey: 'lead' })).toBe(false);
    expect(await leftWithout({ kind: 'disable', staffId: support })).toBe(false);
    expect(await leftWithout({ kind: 'user', staffId: support, roleKey: 'support' })).toBe(false);
    expect(await leftWithout({ kind: 'role', key: 'owner', permissions: [] })).toBe(false);
    expect(await leftWithout({ kind: 'role', key: 'support', permissions: [] })).toBe(false);
    expect(await activeManagers()).toEqual([owner]);
  });

  it('refuses taking staff.manage from a custom role the only other manager holds', async () => {
    await staffUser('owner', true);
    await role('lead', ['staff.manage', 'tenants.read']);
    const lead = await staffUser('lead');
    await staffUser('support');
    expect(await leftWithout({ kind: 'role', key: 'lead', permissions: ['tenants.read'] })).toBe(
      true,
    );
    expect(await leftWithout({ kind: 'role', key: 'lead', permissions: [] })).toBe(true);
    expect(await leftWithout({ kind: 'disable', staffId: lead })).toBe(true);
    expect(await leftWithout({ kind: 'user', staffId: lead, roleKey: 'support' })).toBe(true);
    // Keeping staff.manage, or giving it to another role, is allowed.
    expect(
      await leftWithout({ kind: 'role', key: 'lead', permissions: ['staff.manage', 'usage.read'] }),
    ).toBe(false);
    expect(await leftWithout({ kind: 'role', key: 'support', permissions: ['tenants.read'] })).toBe(
      false,
    );
  });

  it('allows the same changes when a second active manager exists', async () => {
    const owner = await staffUser('owner');
    await role('lead', ['staff.manage', 'tenants.read']);
    const lead = await staffUser('lead');
    expect(await leftWithout({ kind: 'user', staffId: owner, roleKey: 'support' })).toBe(false);
    expect(await leftWithout({ kind: 'disable', staffId: owner })).toBe(false);
    expect(await leftWithout({ kind: 'role', key: 'lead', permissions: ['tenants.read'] })).toBe(
      false,
    );
    expect(await leftWithout({ kind: 'disable', staffId: lead })).toBe(false);
    expect(await leftWithout({ kind: 'user', staffId: lead, roleKey: 'support' })).toBe(false);
  });

  it('does not count a banned manager', async () => {
    const owner = await staffUser('owner');
    await staffUser('owner', true);
    await role('lead', ['staff.manage']);
    await staffUser('lead', true);
    expect(await leftWithout({ kind: 'user', staffId: owner, roleKey: 'support' })).toBe(true);
    expect(await leftWithout({ kind: 'disable', staffId: owner })).toBe(true);
    expect(await activeManagers()).toEqual([owner]);
  });

  it('finds no manager when there is none, whatever the change', async () => {
    await staffUser('support');
    expect(await leftWithout({ kind: 'role', key: 'support', permissions: [] })).toBe(true);
    expect(await leftWithout({ kind: 'role', key: 'support', permissions: ['staff.manage'] })).toBe(
      false,
    );
  });
});

describe('two owners demoting each other at the same time', () => {
  /** A promise with its resolve function. */
  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => {
      resolve = r;
    });
    return { promise, resolve };
  }

  /** Polls `pg_locks` until `pid` waits for the lock of staff changes; fails after `limitMs`. */
  async function waitUntilWaiting(pid: number, limitMs = 15_000): Promise<void> {
    const until = Date.now() + limitMs;
    for (;;) {
      const rows = await query<{ n: number }>(
        `select count(*)::int as n from pg_locks
          where pid = $1 and locktype = 'advisory' and not granted
            and ((classid::bigint << 32) | objid::bigint) = $2::bigint`,
        [pid, STAFF_CHANGE_LOCK_KEY.toString()],
      );
      if ((rows[0]?.n ?? 0) > 0) return;
      if (Date.now() > until) throw new Error(`backend ${pid} was never seen waiting`);
      await new Promise((r) => setTimeout(r, 25));
    }
  }

  /** Demotes `staffId` to support when that leaves a manager; true when it was refused. */
  async function demote(tx: SqlRunner, staffId: string): Promise<boolean> {
    const refused = await lastManagerLeft(tx, { kind: 'user', staffId, roleKey: 'support' });
    if (!refused) {
      await tx.query(`update staff."user" set role_key = 'support' where id = $1`, [staffId]);
    }
    return refused;
  }

  it('decides the second demotion after the first commits, and refuses it', async () => {
    const a = await staffUser('owner');
    const b = await staffUser('owner');
    expect(await activeManagers()).toEqual([a, b].sort());

    const applied = deferred<void>();
    const release = deferred<void>();
    // T1: lock, check "demote B" (allowed), apply it, and keep the transaction open.
    const t1 = db().admin.transaction(async (tx) => {
      await lockStaffChanges(tx);
      const refused = await demote(tx, b);
      applied.resolve();
      await release.promise;
      return refused;
    });
    try {
      await Promise.race([
        applied.promise,
        t1.then(() => {
          throw new Error('T1 ended before it was released');
        }),
      ]);

      // T2, started without await: lock (it waits for T1), then check "demote A".
      const pid = deferred<number>();
      const t2 = db().admin.transaction(async (tx) => {
        const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
        pid.resolve(Number(row?.pid));
        await lockStaffChanges(tx);
        return demote(tx, a);
      });
      t2.catch(() => {});
      await waitUntilWaiting(await pid.promise);

      release.resolve();
      expect(await t1).toBe(false);
      // T2 decides after T1's commit: demoting A would leave no manager.
      expect(await t2).toBe(true);
    } finally {
      release.resolve();
      await t1.catch(() => {});
    }
    expect(await activeManagers()).toEqual([a]);
  }, 30_000);

  it('stops a second demotion that reads from a snapshot taken before it waited', async () => {
    const a = await staffUser('owner');
    const b = await staffUser('owner');

    const applied = deferred<void>();
    const release = deferred<void>();
    const t1 = db().admin.transaction(async (tx) => {
      await lockStaffChanges(tx);
      const refused = await demote(tx, b);
      applied.resolve();
      await release.promise;
      return refused;
    });
    try {
      await Promise.race([
        applied.promise,
        t1.then(() => {
          throw new Error('T1 ended before it was released');
        }),
      ]);

      // T2 fixes its snapshot (repeatable read) before it waits: after the wait it would still
      // read A and B as owners, find a manager left and demote A too.
      const pid = deferred<number>();
      const t2 = db().admin.transaction(async (tx) => {
        await tx.query('set transaction isolation level repeatable read');
        const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
        pid.resolve(Number(row?.pid));
        await lockStaffChanges(tx);
        return demote(tx, a);
      });
      t2.catch(() => {});
      await waitUntilWaiting(await pid.promise);

      release.resolve();
      expect(await t1).toBe(false);
      await expect(t2).rejects.toThrow(/read committed/);
    } finally {
      release.resolve();
      await t1.catch(() => {});
    }
    expect(await activeManagers()).toEqual([a]);
  }, 30_000);
});
