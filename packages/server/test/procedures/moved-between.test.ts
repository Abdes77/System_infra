// Somebody is moved in the moment they hold no role (permissions.md §2.15): after they accepted an
// invitation and before its roles are written, and between the two halves of a removal that the
// sign-in store refuses. What they are given then is judged by where they are then.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import {
  createRoleCache,
  getUserRoleIds,
  saveGroup,
  setGroupMembers,
  setUserRoles,
} from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { listTenantMembers } from '../../src/auth/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import { answer, crmWorkspace, DEAL, type Workspace } from './support.ts';

/** Run once: after the next new member is recorded, and before the next membership is ended. */
const hooks = vi.hoisted(() => ({
  joined: null as ((userId: string) => Promise<void>) | null,
  removing: null as (() => Promise<void>) | null,
}));
vi.hoisted(() => vi.resetModules());
vi.mock('../../src/auth/changes.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/auth/changes.ts')>();
  return {
    ...real,
    recordChange: async (...args: Parameters<typeof real.recordChange>) => {
      await real.recordChange(...args);
      const next = hooks.joined;
      if (args[2] !== 'member.add' || !next) return;
      hooks.joined = null;
      await next((args[4] as { userId: string }).userId);
    },
  };
});
vi.mock('../../src/auth/index.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/auth/index.ts')>();
  return {
    ...real,
    removeMember: async (...args: Parameters<typeof real.removeMember>) => {
      const next = hooks.removing;
      hooks.removing = null;
      await next?.();
      return real.removeMember(...args);
    },
  };
});
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const actor = { userId: null, staffId: null, requestId: 'moved-between' };
const LESSER = newId();
const SCOPED = newId();
const PLAIN = newId();
const role = (id: string, grants: object, read?: object): ConfigObject =>
  ({
    id,
    kind: 'role',
    key: `x_role_${id.slice(-12)}`,
    rev: 1,
    body: { name: { en: 'Role' }, grants, rules: read ? { [DEAL]: { read } } : {} },
  }) as ConfigObject;
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let ws: Workspace;
let team: string;
const lesser = <T = { id: string; data?: { issues?: unknown } }>(path: string, input: unknown) =>
  answer<T>(app.as(ws.mover.session, ws.host).call(path, input));
/** The lesser admin puts them beside somebody else, which is free while they hold no role. */
const place = async (userId: string) => {
  const userIds = [userId, ws.members.sales.userId];
  const res = await lesser('org.groupMembersSet', { groupId: team, userIds });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
};

beforeAll(async () => {
  const when = {
    v: 1,
    root: { op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.colleagues' }] },
  };
  ws = await crmWorkspace(await seedPlan(['core', 'org.units']), [
    role(LESSER, { manageMembers: true }),
    role(SCOPED, {}, { allow: true, when }),
    role(PLAIN, {}),
  ]);
  team = (await saveGroup(ws.db, actor, { key: 'team', name: { en: 'Team' } })).id;
}, 120_000);
beforeEach(async () => {
  hooks.joined = null;
  hooks.removing = null;
  await setGroupMembers(ws.db, actor, team, []);
  await setUserRoles(ws.db, actor, ws.mover.userId, [LESSER, SCOPED, PLAIN]);
});

describe('accepting an invitation', () => {
  const join = async () => {
    const email = `${unique('new')}@example.test`;
    const made = await lesser('members.invite', { email, roleIds: [SCOPED] });
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const session = await signInAs(email, ws.host);
    const res = await app.fetch(
      new Request(`https://${ws.host}/api/auth/organization/accept-invitation`, {
        method: 'POST',
        headers: {
          origin: `https://${ws.host}`,
          'content-type': 'application/json',
          cookie: session.cookie,
        },
        body: JSON.stringify({ invitationId: made.data.id }),
      }),
    );
    expect(res.status).toBe(200);
    const members = await listTenantMembers(ws.tenantId);
    const userId = members.find((m) => m.email === email)?.userId as string;
    return getUserRoleIds(ws.db, userId);
  };

  it('gives the role to who is nowhere, and not to who was placed meanwhile', async () => {
    expect(await join()).toEqual([SCOPED]);
    hooks.joined = place;
    expect(await join()).toEqual([]);
    expect(hooks.joined).toBeNull();
  });
});

describe('a removal that the sign-in store refuses', () => {
  it('gives back the roles that are still covered where the person is now', async () => {
    // The person who owns the workspace is never removed.
    const members = await withConn('admin', 'platform', (c) =>
      c.query(
        `select user_id::text as id from auth.member
                where organization_id = $1::uuid and role like '%owner%'`,
        [ws.tenantId],
      ),
    );
    const owner = String(members[0]?.id);
    const both = [SCOPED, PLAIN].sort();
    await setUserRoles(ws.db, actor, owner, both);
    const remove = () => lesser('members.remove', { userId: owner });
    expect((await remove()).status).not.toBe(200);
    expect(await getUserRoleIds(ws.db, owner)).toEqual(both);

    hooks.removing = () => place(owner);
    expect((await remove()).status).not.toBe(200);
    expect(hooks.removing).toBeNull();
    expect(await getUserRoleIds(ws.db, owner)).toEqual([PLAIN]);
  });
});
