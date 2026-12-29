// T12CS08: no fixed cap of roles per user. `members.setRoles` and `members.invite` refuse more
// than the tenant's `roles.perUser` (default 200, a limit override raises or lowers it); the
// invitation's acceptance assigns the roles it was checked with.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { ROLES_PER_USER_DEFAULT, ROLES_PER_USER_KEY, rolesPerUserLimit } from '@erp/permissions';
import { createRoleCache, getUserRoleIds } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

const EXTRA = 25;
// One more than the default limit, so that a refusal above it names known roles only.
const extraRoles: ConfigObject[] = Array.from(
  { length: ROLES_PER_USER_DEFAULT + 1 },
  (_, n) =>
    ({
      id: newId(),
      kind: 'role',
      key: `x_many_${n}`,
      rev: 1,
      body: { name: { en: `Many ${n}` }, grants: {}, rules: {} },
    }) as ConfigObject,
);
const extraIds = extraRoles.map((r) => r.id).sort();

let ws: Workspace;
// Role assignments are cached 30 s per process; these tests read them at once. A new app reads
// the limits again.
const app = () => testApp({ roles: createRoleCache({ ttlMs: 0 }) });

async function setOverride(limits: Record<string, number> | null): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    if (limits === null) {
      await c.query('delete from platform.tenant_overrides where tenant_id = $1', [ws.tenantId]);
      return;
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update set limits = excluded.limits`,
      [ws.tenantId, JSON.stringify(limits)],
    );
  });
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', extraRoles);
});

const asAdmin = (a: ReturnType<typeof app>) => a.as(ws.members.admin.session, ws.host);

describe('rolesPerUserLimit', () => {
  it('is 200 by default, takes a positive integer override and ignores anything else', () => {
    expect(ROLES_PER_USER_KEY).toBe('roles.perUser');
    expect(ROLES_PER_USER_DEFAULT).toBe(200);
    expect(rolesPerUserLimit({})).toBe(200);
    expect(rolesPerUserLimit(undefined)).toBe(200);
    expect(rolesPerUserLimit({ 'roles.perUser': 3 })).toBe(3);
    expect(rolesPerUserLimit({ 'roles.perUser': 1000 })).toBe(1000);
    expect(rolesPerUserLimit({ 'roles.perUser': 0 })).toBe(0);
    for (const bad of [-1, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(rolesPerUserLimit({ 'roles.perUser': bad })).toBe(200);
    }
  });
});

describe('members.setRoles and members.invite without a cap of 20', () => {
  it('setRoles accepts 21 roles', async () => {
    await setOverride(null);
    const ids = extraIds.slice(0, 21);
    const res = await answer<{ roleIds: string[] }>(
      asAdmin(app()).call('members.setRoles', { userId: ws.mover.userId, roleIds: ids }),
    );
    expect([res.status, res.data.roleIds]).toEqual([200, ids]);
    expect(await getUserRoleIds(ws.db, ws.mover.userId)).toEqual(ids);
    await asAdmin(app()).call('members.setRoles', { userId: ws.mover.userId, roleIds: [] });
  });

  it('refuses above a tenant override roles.perUser and accepts up to it', async () => {
    await setOverride({ [ROLES_PER_USER_KEY]: 3 });
    const a = app();
    const set = (roleIds: string[]) =>
      asAdmin(a).call('members.setRoles', { userId: ws.mover.userId, roleIds });
    const refused = await set(extraIds.slice(0, 4));
    expect([refused.status, JSON.stringify(refused.data)]).toEqual([
      422,
      expect.stringContaining('out_of_range'),
    ]);
    expect(await getUserRoleIds(ws.db, ws.mover.userId)).toEqual([]);
    const ok = await answer<{ roleIds: string[] }>(set(extraIds.slice(0, 3)));
    expect([ok.status, ok.data.roleIds]).toEqual([200, extraIds.slice(0, 3)]);
    // An invitation is checked with the same limit.
    const invite = await asAdmin(a).call('members.invite', {
      email: `${unique('cap')}@example.test`,
      roleIds: extraIds.slice(0, 4),
    });
    expect([invite.status, JSON.stringify(invite.data)]).toEqual([
      422,
      expect.stringContaining('out_of_range'),
    ]);
    await set([]);
    await setOverride(null);
  });

  it('an override that is no positive integer is ignored: the default holds', async () => {
    await setOverride({ [ROLES_PER_USER_KEY]: 2.5 });
    const res = await asAdmin(app()).call('members.setRoles', {
      userId: ws.mover.userId,
      roleIds: extraIds.slice(0, 5),
    });
    expect(res.status).toBe(200);
    await asAdmin(app()).call('members.setRoles', { userId: ws.mover.userId, roleIds: [] });
    await setOverride(null);
  });

  it('an invitation with 21 roles is accepted and the invitee holds all 21', async () => {
    await setOverride(null);
    const a = app();
    const guest = `${unique('many')}@example.test`;
    const ids = extraIds.slice(0, 21);
    const made = await answer<{ id: string; roleIds: string[] }>(
      asAdmin(a).call('members.invite', { email: guest, roleIds: ids }),
    );
    expect([made.status, made.data.roleIds]).toEqual([200, ids]);
    const session = await signInAs(guest, ws.host);
    const accept = await a.fetch(
      new Request(`https://${ws.host}/api/auth/organization/accept-invitation`, {
        method: 'POST',
        headers: {
          origin: `https://${ws.host}`,
          cookie: session.cookie,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ invitationId: made.data.id }),
      }),
    );
    expect(accept.status).toBe(200);
    expect(await getUserRoleIds(ws.db, session.userId)).toEqual(ids);
  });

  it('an invitation carrying 25 roles survives the round trip with a raised limit of 25', async () => {
    await setOverride({ [ROLES_PER_USER_KEY]: EXTRA });
    const a = app();
    const guest = `${unique('all')}@example.test`;
    const ids = extraIds.slice(0, EXTRA);
    const made = await answer<{ id: string; roleIds: string[] }>(
      asAdmin(a).call('members.invite', { email: guest, roleIds: ids }),
    );
    expect([made.status, made.data.roleIds]).toEqual([200, ids]);
    const listed = await answer<{ invitations: { id: string; roleIds: string[] }[] }>(
      asAdmin(a).call('members.list'),
    );
    expect(listed.data.invitations.find((i) => i.id === made.data.id)?.roleIds).toEqual(ids);
    await setOverride(null);
  });

  it('the default limit: 200 roles survive invitation and acceptance, 201 known roles are refused', async () => {
    await setOverride(null);
    const a = app();
    const ids = extraIds.slice(0, ROLES_PER_USER_DEFAULT);
    for (const [name, input] of [
      ['members.invite', { email: `${unique('over')}@example.test`, roleIds: extraIds }],
      ['members.setRoles', { userId: ws.mover.userId, roleIds: extraIds }],
    ] as const) {
      const refused = await asAdmin(a).call(name, input);
      expect([name, refused.status]).toEqual([name, 422]);
      // Every id is a role of the tenant: the count alone is refused.
      expect(JSON.stringify(refused.data)).toContain('out_of_range');
      expect(JSON.stringify(refused.data)).not.toContain('unknown_role');
    }
    expect(await getUserRoleIds(ws.db, ws.mover.userId)).toEqual([]);

    const guest = `${unique('full')}@example.test`;
    const made = await answer<{ id: string; roleIds: string[] }>(
      asAdmin(a).call('members.invite', { email: guest, roleIds: ids }),
    );
    expect([made.status, made.data.roleIds]).toEqual([200, ids]);
    const listed = await answer<{ invitations: { id: string; roleIds: string[] }[] }>(
      asAdmin(a).call('members.list'),
    );
    expect(listed.data.invitations.find((i) => i.id === made.data.id)?.roleIds).toEqual(ids);
    const session = await signInAs(guest, ws.host);
    const accept = await a.fetch(
      new Request(`https://${ws.host}/api/auth/organization/accept-invitation`, {
        method: 'POST',
        headers: {
          origin: `https://${ws.host}`,
          cookie: session.cookie,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ invitationId: made.data.id }),
      }),
    );
    expect(accept.status).toBe(200);
    expect(await getUserRoleIds(ws.db, session.userId)).toEqual(ids);
    // The request path answers a member who holds 200 roles.
    expect((await a.as(session, ws.host).call('me.get')).status).toBe(200);

    const set = await answer<{ roleIds: string[] }>(
      asAdmin(a).call('members.setRoles', { userId: ws.mover.userId, roleIds: ids }),
    );
    expect([set.status, set.data.roleIds]).toEqual([200, ids]);
    await asAdmin(a).call('members.setRoles', { userId: ws.mover.userId, roleIds: [] });
  });
});
