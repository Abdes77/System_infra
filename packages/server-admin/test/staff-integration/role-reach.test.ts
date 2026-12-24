// A role change reaches a staff member who is signed in (T12AS09, docs/design/part-12.md 2.1): the
// gate keeps a role's permissions for `STAFF_ROLE_CACHE_MS`, and once that window has passed the
// next request of a real session (email code, then authenticator code) is decided by the row as it
// is now, in both directions: a permission taken away is refused, one given back is let through.
// The row is edited directly, as another process or `psql` would; only `Date.now` is moved, as in
// `../staff-roles/gate.test.ts`. Only a role of a unique key and its user are written, and removed.
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { clearStaffRoleCache, STAFF_ROLE_CACHE_MS } from '../../src/staff-roles.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

const KEY = `t12a-reach-${Math.random().toString(36).slice(2, 10)}`;
/** Past the gate, usage.daily of a tenant that does not exist answers 404. */
const usageInput = { tenantId: newId(), from: '2026-01-01', to: '2026-01-02' };

let session: StaffTestSession | undefined;

beforeAll(async () => {
  await sql('insert into staff.roles (key, permissions) values ($1, $2::text[])', [
    KEY,
    ['tenants.read', 'usage.read'],
  ]);
  session = await signInStaff(KEY);
});

afterAll(async () => {
  await sql(
    `delete from staff.two_factor where user_id in (select id from staff."user" where role_key = $1)`,
    [KEY],
  );
  await sql('delete from staff."user" where role_key = $1', [KEY]);
  await sql('delete from staff.roles where key = $1', [KEY]);
  clearStaffRoleCache();
});

describe('a role change and a signed-in staff member', () => {
  it('reaches the session once the cache window has passed, both ways', async () => {
    const cookie = session?.cookie ?? '';
    const staff = staffApp();
    const tenants = async () => (await staff.call('tenants.list', {}, cookie)).status;
    const now = Date.now();
    clearStaffRoleCache();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
      expect(await tenants()).toBe(200);

      // Taken away: the cached answer holds within the window, the row decides after it.
      await sql(`update staff.roles set permissions = '{usage.read}' where key = $1`, [KEY]);
      clock.mockReturnValue(now + STAFF_ROLE_CACHE_MS - 1);
      expect(await tenants()).toBe(200);
      clock.mockReturnValue(now + STAFF_ROLE_CACHE_MS);
      expect(await tenants()).toBe(403);
      // The same session is still signed in: what it still holds passes the gate.
      expect((await staff.call('usage.daily', usageInput, cookie)).status).toBe(404);

      // Given back: the same again.
      await sql(`update staff.roles set permissions = '{tenants.read,usage.read}' where key = $1`, [
        KEY,
      ]);
      clock.mockReturnValue(now + 2 * STAFF_ROLE_CACHE_MS - 1);
      expect(await tenants()).toBe(403);
      clock.mockReturnValue(now + 2 * STAFF_ROLE_CACHE_MS);
      expect(await tenants()).toBe(200);
    } finally {
      clock.mockRestore();
    }
  });
});
