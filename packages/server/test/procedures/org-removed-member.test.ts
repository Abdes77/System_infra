// `org.*`, `members.remove` and a member who is removed at the wrong moment or named by another
// spelling of their id (the Fable second look at T12BS05). Membership lives in the platform
// database and units and groups in the tenant's, so no single transaction covers both: the
// procedures check membership, write, and check again. A person who is no member of the
// workspace must never be left with units or groups, because they would get them back when
// invited again.
import { closeConnections, withConn } from '@erp/db/testing';
import { getUserRoleIds, setMembership, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Member, ROLE_IDS, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** Run once around the next membership read of a handler: `before` it, or `after` it answered. */
const gap = vi.hoisted(() => ({
  before: null as null | (() => Promise<void>),
  after: null as null | (() => Promise<void>),
}));

vi.mock('../../src/auth/index.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/auth/index.ts')>();
  const once = async (when: 'before' | 'after') => {
    const run = gap[when];
    gap[when] = null;
    if (run) await run();
  };
  const around =
    <A extends unknown[], R>(read: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      await once('before');
      const found = await read(...args);
      await once('after');
      return found;
    };
  return {
    ...real,
    findMember: around(real.findMember),
    listMembers: around(real.listMembers),
  };
});

const actor = { userId: null, staffId: null, requestId: 'org-removed-member' };
const app = testApp();
let ws: Workspace;
/** A second member who holds `manageMembers`. */
let second: Member;

beforeAll(async () => {
  ws = await crmWorkspace();
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'org.units',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"org.units": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"org.units": true}'::jsonb`,
      [ws.tenantId],
    );
  });
  // Before its first call: the roles of a member are cached.
  await setUserRoles(ws.db, actor, ws.members.limited.userId, [ROLE_IDS.admin]);
  second = ws.members.limited;
}, 120_000);

const call = <T = unknown>(m: Member, path: string, input?: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));
const admin = () => ws.members.admin;

/** The rows of units and groups a user has in the tenant, read as the table owner. */
async function orgRows(userId: string): Promise<{ units: number; groups: number }> {
  const [row] = await withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(
      `select (select count(*) from tenant.user_org_units where user_id = $1::uuid)::int as units,
              (select count(*) from tenant.user_group_members where user_id = $1::uuid)::int as groups`,
      [userId],
    );
    await c.query('rollback');
    return rows;
  });
  return { units: Number(row?.units), groups: Number(row?.groups) };
}

async function unitAndGroup(key: string): Promise<{ unitId: string; groupId: string }> {
  const unit = await call<{ id: string }>(admin(), 'org.unitSave', {
    parentId: null,
    kind: 'branch',
    name: { en: key },
  });
  expect(unit.status, JSON.stringify(unit.data)).toBe(200);
  const group = await call<{ id: string }>(admin(), 'org.groupSave', { key, name: { en: key } });
  expect(group.status, JSON.stringify(group.data)).toBe(200);
  return { unitId: unit.data.id, groupId: group.data.id };
}

/** The removal of a member by another holder of `manageMembers`, whole, in the middle of a request. */
const removeNow =
  (userId: string, by: Member = second) =>
  async () => {
    const removed = await call(by, 'members.remove', { userId });
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
  };

describe("another spelling of a member's id names nobody", () => {
  it('upper case: the org procedures and members.remove answer NOT_FOUND; the member stays, with their units and groups', async () => {
    const { unitId, groupId } = await unitAndGroup('spelling');
    const userId = ws.members.sales.userId;
    const set = await call(admin(), 'org.membershipSet', {
      userId,
      units: [{ orgUnitId: unitId, isPrimary: true }],
      groupIds: [groupId],
    });
    expect(set.status, JSON.stringify(set.data)).toBe(200);
    const upper = userId.toUpperCase();
    expect(upper).not.toBe(userId);
    const calls: [string, unknown][] = [
      // The sign-in library takes the spelling for the member; the tenant's tables do not.
      ['org.membershipGet', { userId: upper }],
      ['org.membershipSet', { userId: upper, units: [] }],
      ['org.groupMembersSet', { groupId, userIds: [upper] }],
      // It removed the membership and then failed on the units and groups, which stayed.
      ['members.remove', { userId: upper }],
    ];
    for (const [path, input] of calls) {
      const res = await call(admin(), path, input);
      expect([path, res.status], JSON.stringify(res.data)).toEqual([path, 404]);
    }
    const list = await call<{ members: { userId: string }[] }>(admin(), 'members.list');
    expect(list.data.members.map((m) => m.userId)).toContain(userId);
    expect(await orgRows(userId)).toEqual({ units: 1, groups: 1 });
  });

  it('members.remove: nobody removes themselves under an upper-case spelling of their own id', async () => {
    const own = second.userId;
    const exact = await call(second, 'members.remove', { userId: own });
    expect(exact.status, JSON.stringify(exact.data)).toBe(422);
    const res = await call(second, 'members.remove', { userId: own.toUpperCase() });
    expect(res.status, JSON.stringify(res.data)).toBe(404);
    const list = await call<{ members: { userId: string }[] }>(admin(), 'members.list');
    expect(list.data.members.map((m) => m.userId)).toContain(own);
  });
});

describe('a member removed between the membership check and the write', () => {
  it('org.membershipSet: the removed member is NOT_FOUND and keeps no unit and no group', async () => {
    const { unitId, groupId } = await unitAndGroup('gap_membership');
    const userId = ws.members.viewer.userId;
    gap.after = removeNow(userId);
    const res = await call(admin(), 'org.membershipSet', {
      userId,
      units: [{ orgUnitId: unitId, isPrimary: true }],
      groupIds: [groupId],
    });
    expect(gap.after, 'the removal ran').toBeNull();
    expect(res.status, JSON.stringify(res.data)).toBe(404);
    expect(await orgRows(userId)).toEqual({ units: 0, groups: 0 });
  });

  it('org.groupMembersSet: the removed member is not in the group; the others are, and the answer says so', async () => {
    const { groupId } = await unitAndGroup('gap_group');
    const userId = ws.members.sales.userId;
    const stays = ws.mover.userId;
    gap.after = removeNow(userId);
    const res = await call<{ groupId: string; userIds: string[] }>(admin(), 'org.groupMembersSet', {
      groupId,
      userIds: [userId, stays],
    });
    expect(gap.after, 'the removal ran').toBeNull();
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ groupId, userIds: [stays] });
    expect(await orgRows(userId)).toEqual({ units: 0, groups: 0 });
    expect(await orgRows(stays)).toEqual({ units: 0, groups: 1 });
    const list = await call<{ groups: { id: string; memberIds?: string[] }[] }>(
      admin(),
      'org.groupsList',
    );
    expect(list.data.groups.find((g) => g.id === groupId)?.memberIds).toEqual([stays]);
  });
});

describe('what a removal left behind', () => {
  it('members.remove of someone who is no member answers NOT_FOUND and removes units and groups left in their name', async () => {
    // What a removal leaves when it fails between the two databases: the membership is gone,
    // the rows are not. The store does not look at membership, so it can make that state.
    const { unitId, groupId } = await unitAndGroup('left_behind');
    const gone = '0190f300-0000-7000-8000-00000000f001';
    await setMembership(ws.db, actor, gone, [{ orgUnitId: unitId, isPrimary: true }], {
      groupIds: [groupId],
    });
    expect(await orgRows(gone)).toEqual({ units: 1, groups: 1 });
    const res = await call(admin(), 'members.remove', { userId: gone });
    expect(res.status, JSON.stringify(res.data)).toBe(404);
    expect(await orgRows(gone)).toEqual({ units: 0, groups: 0 });
  });

  it('members.remove of someone who is no member also removes roles left in their name', async () => {
    // A removal that failed after ending the membership and before clearing the roles: an
    // invitation without roles, accepted later, would hand the old roles back (review of T12BS05).
    const gone = '0190f300-0000-7000-8000-00000000f002';
    await setUserRoles(ws.db, actor, gone, [ROLE_IDS.admin]);
    expect(await getUserRoleIds(ws.db, gone)).toEqual([ROLE_IDS.admin]);
    const res = await call(admin(), 'members.remove', { userId: gone });
    expect(res.status, JSON.stringify(res.data)).toBe(404);
    expect(await getUserRoleIds(ws.db, gone)).toEqual([]);
  });

  it("members.remove under an upper-case spelling of a member's id leaves their roles", async () => {
    // Still a member here, with the role given in `beforeAll`.
    const userId = second.userId;
    const before = await getUserRoleIds(ws.db, userId);
    expect(before.length).toBeGreaterThan(0);
    const res = await call(admin(), 'members.remove', { userId: userId.toUpperCase() });
    expect(res.status, JSON.stringify(res.data)).toBe(404);
    expect(await getUserRoleIds(ws.db, userId)).toEqual(before);
  });
});

describe('the caller removed while their own request runs', () => {
  it('org.membershipSet answers FORBIDDEN, not an error of the server, and writes nothing', async () => {
    const { unitId } = await unitAndGroup('caller_gone');
    // The workspace's owner cannot be removed; the second holder of `manageMembers` can.
    const caller = second;
    const userId = ws.mover.userId;
    const before = await orgRows(userId);
    gap.before = removeNow(caller.userId, admin());
    const res = await call(caller, 'org.membershipSet', {
      userId,
      units: [{ orgUnitId: unitId }],
    });
    expect(gap.before, 'the removal ran').toBeNull();
    expect(res.status, JSON.stringify(res.data)).toBe(403);
    expect(await orgRows(userId)).toEqual(before);
  });
});
