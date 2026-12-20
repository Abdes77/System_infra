// Frozen contract test: docs/contracts/permissions.md §7 (R11, R33). Role assignments are tenant
// data written through the write path, and the cache in front of them, with an injected clock,
// never serves a list older than its time to live.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { ROLE_CACHE_TTL_MS, USER_ROLES_MAX } from '../../src/index.ts';
import { createRoleCache, getUserRoleIds, setUserRoles } from '../../src/server/index.ts';
import { actorOf, errorOf, issuesIn, OTHER, USER } from './support.ts';

const [R1, R2, R3] = [1, 2, 3].map((n) => `0190e000-0000-7000-8000-00000000000${n}`) as [
  string,
  string,
  string,
];
const ADMIN = '018f3c00-0000-7000-8000-0000000000ad';
const actor = actorOf(ADMIN);

describe('role assignments and their cache', () => {
  let a: TestTenant;
  let b: TestTenant;
  let dbA: TenantDb;
  let dbB: TenantDb;
  const admin = (text: string, params: unknown[] = []) =>
    inTenant('admin', a.target, a.tenantId, (c) => c.query(text, params));
  const trace = async () =>
    (
      await admin(`select (select count(*) from tenant.audit_log)::int as audit,
        (select count(*) from tenant.outbox)::int as outbox,
        (select count(*) from tenant.user_roles)::int as roles`)
    )[0];

  beforeAll(async () => {
    [a, b] = [await createTestTenant(), await createTestTenant()];
    [dbA, dbB] = [getTenantDb(a.tenantId), getTenantDb(b.tenantId)];
  });
  afterAll(async () => {
    await purgeTenant(a.tenantId);
    await purgeTenant(b.tenantId);
  });

  it('setUserRoles replaces the set of one user in one tenant (§7.2, §7.3)', async () => {
    expect(await getUserRoleIds(dbA, USER)).toEqual([]);
    expect(await getUserRoleIds(dbA, 'not-a-uuid')).toEqual([]);
    expect(await setUserRoles(dbA, actor, USER, [R2, R1, R2])).toEqual([R1, R2]);
    expect(await getUserRoleIds(dbA, USER)).toEqual([R1, R2]);
    expect(await setUserRoles(dbA, actor, USER, [R3, R2])).toEqual([R2, R3]);
    expect(await getUserRoleIds(dbA, USER)).toEqual([R2, R3]);
    expect(await getUserRoleIds(dbA, OTHER)).toEqual([]);
    expect(await getUserRoleIds(dbB, USER)).toEqual([]);
    expect(await setUserRoles(dbA, actor, USER, [])).toEqual([]);
    expect(await getUserRoleIds(dbA, USER)).toEqual([]);
    // The limit counts different ids.
    const most = Array.from({ length: USER_ROLES_MAX }, () => newId()).sort();
    expect(await setUserRoles(dbB, actor, OTHER, [...most, ...most])).toEqual(most);
  });

  it('each assignment is one change: an audit row and the event (§7.3, R33)', async () => {
    const user = newId();
    await setUserRoles(dbA, actor, user, [R2, R1]);
    await setUserRoles(dbA, actor, user, [R3]);
    const audit = await admin(
      `select action, object_kind, actor_user_id::text as actor, detail::text
       from tenant.audit_log where object_id = $1 order by at, id`,
      [user],
    );
    const row = { action: 'roles.assign', object_kind: 'user', actor: ADMIN };
    expect(audit.map((r) => ({ ...r, detail: JSON.parse(String(r.detail)) }))).toEqual([
      { ...row, detail: { before: [], after: [R1, R2] } },
      { ...row, detail: { before: [R1, R2], after: [R3] } },
    ]);
    const events = await admin(
      `select topic, payload::text from tenant.outbox where payload->>'userId' = $1
       order by created_at, id`,
      [user],
    );
    expect(events.map((r) => ({ ...r, payload: JSON.parse(String(r.payload)) }))).toEqual([
      { topic: 'roles.assigned', payload: { userId: user, roleIds: [R1, R2] } },
      { topic: 'roles.assigned', payload: { userId: user, roleIds: [R3] } },
    ]);
  });

  const tooMany = Array.from({ length: USER_ROLES_MAX + 1 }, () => newId());
  it.each([
    ['a user id that is no UUID', 'nobody', [R1], { path: 'userId', code: 'invalid_id' }],
    [
      'a role id in upper case',
      OTHER,
      [R1, R2.toUpperCase()],
      { path: 'roleIds', code: 'invalid_id' },
    ],
    ['a role id that is no UUID', OTHER, ['admin'], { path: 'roleIds', code: 'invalid_id' }],
    [
      'more roles than options.max',
      OTHER,
      tooMany,
      { path: 'roleIds', code: 'out_of_range' },
      { max: USER_ROLES_MAX },
    ],
  ])(
    'setUserRoles refuses %s and writes nothing (§7.3)',
    async (_name, userId, roleIds, issue, options?) => {
      const before = await trace();
      const error = await errorOf(() => setUserRoles(dbA, actor, userId, roleIds, options));
      expect(issuesIn(error)).toEqual([issue]);
      expect(await trace()).toEqual(before);
    },
  );

  it('setUserRoles has no cap without options.max (§7.3)', async () => {
    expect(await setUserRoles(dbA, actor, OTHER, tooMany)).toEqual([...tooMany].sort());
    expect(await getUserRoleIds(dbA, OTHER)).toEqual([...tooMany].sort());
  });

  it('the cache serves a list for ttlMs, then loads it again (§7.4)', async () => {
    const user = newId();
    let t = 1_000_000;
    const cache = createRoleCache({ ttlMs: 1000, now: () => t });
    await setUserRoles(dbA, actor, user, [R1]);
    expect(await cache.get(dbA, user)).toEqual([R1]);
    await setUserRoles(dbA, actor, user, [R2]);
    t += 999;
    expect(await cache.get(dbA, user)).toEqual([R1]);
    t += 1;
    expect(await cache.get(dbA, user)).toEqual([R2]);
    // Each call returns its own array.
    (await cache.get(dbA, user)).push('changed by the caller');
    expect(await cache.get(dbA, user)).toEqual([R2]);
    await setUserRoles(dbA, actor, user, [R3]);
    cache.clear();
    expect(await cache.get(dbA, user)).toEqual([R3]);
  });

  it('entries of tenants and of users never mix; a failed load is not kept (§7.4)', async () => {
    const [u, v] = [newId(), newId()];
    const cache = createRoleCache({ now: () => 0 });
    await setUserRoles(dbA, actor, u, [R1]);
    await setUserRoles(dbB, actor, u, [R2]);
    await setUserRoles(dbA, actor, v, [R3]);
    for (let round = 0; round < 2; round++) {
      expect(await cache.get(dbA, u)).toEqual([R1]);
      expect(await cache.get(dbB, u)).toEqual([R2]);
      expect(await cache.get(dbA, v)).toEqual([R3]);
      expect(await cache.get(dbB, v)).toEqual([]);
    }
    let down = true;
    const flaky: TenantDb = {
      tenantId: dbA.tenantId,
      read: (fn) => (down ? Promise.reject(new Error('database down')) : dbA.read(fn)),
    };
    const fresh = createRoleCache({ now: () => 0 });
    expect(await errorOf(() => fresh.get(flaky, u))).toMatchObject({ message: 'database down' });
    down = false;
    expect(await fresh.get(flaky, u)).toEqual([R1]);
  });

  it('beyond maxEntries the entries loaded longest ago are dropped (§7.4)', async () => {
    const [u, v, w] = [newId(), newId(), newId()];
    let t = 0;
    const cache = createRoleCache({ ttlMs: 60_000, now: () => t++, maxEntries: 2 });
    for (const user of [u, v, w]) {
      await setUserRoles(dbA, actor, user, [R1]);
      expect(await cache.get(dbA, user)).toEqual([R1]);
    }
    for (const user of [u, w]) await setUserRoles(dbA, actor, user, [R2]);
    // w is still held; u was dropped when w was loaded and is read again.
    expect(await cache.get(dbA, w)).toEqual([R1]);
    expect(await cache.get(dbA, u)).toEqual([R2]);
  });

  it('with the default time to live a role change is served after 30 seconds (§7.5, R11)', async () => {
    expect(ROLE_CACHE_TTL_MS).toBe(30_000);
    const user = newId();
    let t = Date.parse('2026-01-01T00:00:00.000Z');
    const cache = createRoleCache({ now: () => t });
    await setUserRoles(dbA, actor, user, [R1]);
    expect(await cache.get(dbA, user)).toEqual([R1]);
    // The worst case: the change comes right after the list was loaded.
    await setUserRoles(dbA, actor, user, [R2]);
    t += ROLE_CACHE_TTL_MS - 1;
    expect(await cache.get(dbA, user)).toEqual([R1]);
    t += 1;
    expect(await cache.get(dbA, user)).toEqual([R2]);
    // No request in between: the list is still at most 30 seconds old.
    await setUserRoles(dbA, actor, user, [R3]);
    t += 10 * ROLE_CACHE_TTL_MS;
    expect(await cache.get(dbA, user)).toEqual([R3]);
  });
});
