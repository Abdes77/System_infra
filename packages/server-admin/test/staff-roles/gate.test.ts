// The gate reads staff.roles (T12AS02, docs/design/part-12.md 2.1 and 2.2): the default reader of
// the staff API takes a role's permissions from its row, keeps only names of STAFF_PERMISSIONS,
// gives a key without a row nothing and `owner` everything, and caches each key per process. Test
// files share one database: only roles of unique keys are written, and removed afterwards.
import { STAFF_PERMISSIONS } from '@erp/api-contract-admin';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { adminTestApp } from '@erp/server-admin/testing';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as roleRows from '../../src/auth/role-rows.ts';
import {
  clearStaffRoleCache,
  STAFF_ROLE_CACHE_MS,
  tableRolePermissions,
} from '../../src/staff-roles.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

vi.mock('../../src/auth/role-rows.ts', async (original) => {
  const real = await original<typeof import('../../src/auth/role-rows.ts')>();
  return { ...real, readStaffRolePermissions: vi.fn(real.readStaffRolePermissions) };
});
const reads = vi.mocked(roleRows.readStaffRolePermissions);

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const suffix = Math.random().toString(36).slice(2, 10);
const keys: string[] = [];
/** A role of a unique key, inserted as erp_migrator. */
async function role(name: string, permissions: string[]): Promise<string> {
  const key = `t12a-${name}-${suffix}`;
  keys.push(key);
  await sql('insert into staff.roles (key, permissions) values ($1, $2::text[])', [
    key,
    permissions,
  ]);
  return key;
}
/**
 * A valid input of usage.daily for a tenant that does not exist: past the gate the handler answers
 * 404 (the gate itself answers 404 only for a path outside the contract, and this path is in it).
 */
const usageInput = { tenantId: newId(), from: '2026-01-01', to: '2026-01-02' };
const PAST_GATE = 404;
const session = (roleKey: string) => ({ staffId: 'staff-1', roleKey, secondFactor: true as const });

beforeEach(() => {
  clearStaffRoleCache();
  reads.mockClear();
});
afterAll(async () => {
  if (keys.length) await sql('delete from staff.roles where key = any($1::text[])', [keys]);
});

describe('the gate with the rows of staff.roles', () => {
  it('caches for 30 seconds', () => {
    expect(STAFF_ROLE_CACHE_MS).toBe(30_000);
  });

  it('follows a custom role, and an edit of it once the cache is cleared', async () => {
    const key = await role('reader', ['usage.read']);
    const app = adminTestApp({ session: session(key) });
    expect((await app.call('usage.daily', usageInput)).status).toBe(PAST_GATE);
    expect((await app.call('tenants.list', {})).status).toBe(403);

    await sql(`update staff.roles set permissions = '{usage.read,tenants.read}' where key = $1`, [
      key,
    ]);
    // Within the window the cached answer stays.
    expect((await app.call('tenants.list', {})).status).toBe(403);
    expect((await app.call('staff.me')).status).toBe(403);

    clearStaffRoleCache();
    expect((await app.call('tenants.list', {})).status).toBe(200);
    expect((await app.call('usage.daily', usageInput)).status).toBe(PAST_GATE);
    const me = await app.call('staff.me');
    expect(me.status).toBe(200);
    expect(me.data).toMatchObject({ roleKey: key, permissions: ['tenants.read', 'usage.read'] });
  });

  it('refuses a role key without a row every procedure, staff.me too', async () => {
    const app = adminTestApp({ session: session(`t12a-none-${suffix}`) });
    for (const path of ['staff.me', 'tenants.list', 'usage.daily', 'audit.list']) {
      const res = await app.call(path, {});
      expect(res.status, path).toBe(403);
      expect(res.data).toMatchObject({ code: 'FORBIDDEN' });
    }
    expect(await tableRolePermissions()(`t12a-none-${suffix}`)).toEqual([]);
  });

  it('ignores a name that is not a staff permission', async () => {
    const key = await role('typo', ['nothing.write', 'usage.read']);
    expect(await tableRolePermissions()(key)).toEqual(['usage.read']);
    const app = adminTestApp({ session: session(key) });
    expect((await app.call('staff.me')).status).toBe(403);
    expect((await app.call('usage.daily', usageInput)).status).toBe(PAST_GATE);
  });

  it('keeps the order of STAFF_PERMISSIONS', async () => {
    const key = await role('order', ['usage.read', 'tenants.read', 'audit.read']);
    expect(await tableRolePermissions()(key)).toEqual(['tenants.read', 'audit.read', 'usage.read']);
  });

  it('gives owner every name of STAFF_PERMISSIONS', async () => {
    expect(await tableRolePermissions()('owner')).toEqual([...STAFF_PERMISSIONS]);
    const me = await adminTestApp({ session: session('owner') }).call('staff.me');
    expect(me.status).toBe(200);
    expect(me.data).toMatchObject({ roleKey: 'owner', permissions: [...STAFF_PERMISSIONS] });
  });

  it('gives owner every name whatever its row says, and when the row is missing', async () => {
    reads.mockResolvedValueOnce(['usage.read', 'nothing.write']);
    expect(await tableRolePermissions()('owner')).toEqual([...STAFF_PERMISSIONS]);
    clearStaffRoleCache();
    reads.mockResolvedValueOnce(null);
    expect(await tableRolePermissions()('owner')).toEqual([...STAFF_PERMISSIONS]);
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it('asks the database once per key within the window, shared by concurrent reads', async () => {
    const key = await role('cached', ['usage.read']);
    const read = tableRolePermissions();
    const [a, b] = await Promise.all([read(key), read(key)]);
    expect(a).toEqual(['usage.read']);
    expect(b).toEqual(['usage.read']);
    expect(reads).toHaveBeenCalledTimes(1);
    // Another reader shares the per-process cache.
    expect(await tableRolePermissions()(key)).toEqual(['usage.read']);
    expect(reads).toHaveBeenCalledTimes(1);
    // A key without a row is cached too.
    await read(`t12a-missing-${suffix}`);
    await read(`t12a-missing-${suffix}`);
    expect(reads).toHaveBeenCalledTimes(2);
    clearStaffRoleCache();
    await read(key);
    expect(reads).toHaveBeenCalledTimes(3);
  });

  it('reads the row again after the window', async () => {
    const key = await role('expiry', ['usage.read']);
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
      const read = tableRolePermissions();
      await read(key);
      await sql(`update staff.roles set permissions = '{audit.read}' where key = $1`, [key]);
      clock.mockReturnValue(now + STAFF_ROLE_CACHE_MS - 1);
      expect(await read(key)).toEqual(['usage.read']);
      clock.mockReturnValue(now + STAFF_ROLE_CACHE_MS);
      expect(await read(key)).toEqual(['audit.read']);
      expect(reads).toHaveBeenCalledTimes(2);
    } finally {
      clock.mockRestore();
    }
  });

  it('keeps a read that was running at a clear out of the cache and away from later reads', async () => {
    // No row is needed: every query of this case is answered by the spy.
    const key = `t12a-race-${suffix}`;
    const release: ((row: string[] | null) => void)[] = [];
    const held = () => new Promise<string[] | null>((resolve) => release.push(resolve));
    reads.mockImplementationOnce(held).mockImplementationOnce(held);
    const read = tableRolePermissions();

    // The query of before a role write is still running when the write clears the cache.
    const before = read(key);
    clearStaffRoleCache();
    // A read after the clear asks again; it does not join the older query.
    const after = read(key);
    expect(reads).toHaveBeenCalledTimes(2);

    // The older query answers last-known data: its own caller gets it, the cache does not, and
    // the newer query stays the one later reads share.
    release[0]?.(['usage.read']);
    expect(await before).toEqual(['usage.read']);
    const joined = read(key);
    expect(reads).toHaveBeenCalledTimes(2);
    release[1]?.(['tenants.read']);
    expect(await after).toEqual(['tenants.read']);
    expect(await joined).toEqual(['tenants.read']);
    expect(await read(key)).toEqual(['tenants.read']);
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it('caches nothing from a read that a clear overtook', async () => {
    const key = `t12a-overtaken-${suffix}`;
    let release: (row: string[] | null) => void = () => {};
    reads.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    const read = tableRolePermissions();
    const before = read(key);
    clearStaffRoleCache();
    release(['usage.read', 'tenants.read']);
    expect(await before).toEqual(['tenants.read', 'usage.read']);
    // The role was saved with less in the meantime: the next read sees the row of now.
    reads.mockResolvedValueOnce(['usage.read']);
    expect(await read(key)).toEqual(['usage.read']);
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it('reads the row again when the clock was set back, instead of keeping the answer longer', async () => {
    const key = `t12a-clock-${suffix}`;
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
      const read = tableRolePermissions();
      reads.mockResolvedValueOnce(['usage.read', 'tenants.read']);
      expect(await read(key)).toEqual(['tenants.read', 'usage.read']);
      // One hour back: the age of the cached answer cannot be told any more.
      clock.mockReturnValue(now - 3_600_000);
      reads.mockResolvedValueOnce(['usage.read']);
      expect(await read(key)).toEqual(['usage.read']);
      expect(reads).toHaveBeenCalledTimes(2);
      // The answer read at the new time is cached for the window as usual.
      clock.mockReturnValue(now - 3_600_000 + STAFF_ROLE_CACHE_MS - 1);
      expect(await read(key)).toEqual(['usage.read']);
      expect(reads).toHaveBeenCalledTimes(2);
    } finally {
      clock.mockRestore();
    }
  });

  it('answers a list no caller can change', async () => {
    const key = `t12a-frozen-${suffix}`;
    reads.mockResolvedValueOnce(['usage.read']);
    const read = tableRolePermissions();
    const first = (await read(key)) as string[];
    expect(() => first.push('staff.manage')).toThrow(TypeError);
    expect(await read(key)).toEqual(['usage.read']);
    const owner = (await read('owner')) as string[];
    expect(() => owner.pop()).toThrow(TypeError);
    expect(await read('owner')).toEqual([...STAFF_PERMISSIONS]);
  });

  it('does not cache a database error, which the gate answers with 500', async () => {
    const key = await role('fails', ['usage.read']);
    reads.mockRejectedValueOnce(new Error('database down'));
    const reported: unknown[] = [];
    const app = adminTestApp({ session: session(key), reportError: (e) => reported.push(e) });
    const res = await app.call('usage.daily', {});
    expect(res.status).toBe(500);
    expect(reported).toHaveLength(1);
    expect((await app.call('usage.daily', usageInput)).status).toBe(PAST_GATE);
    expect(reads).toHaveBeenCalledTimes(2);
  });
});
