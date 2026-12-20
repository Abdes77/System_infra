// `members.*` (step S041): who may call them, the seat limit, invitations that carry roles,
// role assignment and removal, and that one workspace cannot touch another's people.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache, getUserRoleIds } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { inviteMember } from '../../src/auth/index.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import { answer, crmWorkspace, ROLE_IDS, type Workspace } from './support.ts';

interface Listing {
  members: { userId: string; email: string; roleIds: string[]; joinedAt: string }[];
  invitations: { id: string; email: string; roleIds: string[] }[];
  seats: { used: number; limit: number | null };
}

let ws: Workspace;
// Role assignments are cached 30 s per process; these tests read them at once.
const app = () => testApp({ roles: createRoleCache({ ttlMs: 0 }) });
const admin = () => ws.members.admin;

beforeAll(async () => {
  ws = await crmWorkspace();
});

const as = (
  a: ReturnType<typeof app>,
  m: { session: { cookie: string; userId: string; host: string } },
) => a.as(m.session, ws.host);
const list = async (a: ReturnType<typeof app>) =>
  (await answer<Listing>(as(a, admin()).call('members.list'))).data;

async function setSeatLimit(limit: number): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update set limits = excluded.limits`,
      [ws.tenantId, JSON.stringify({ seats: limit })],
    ),
  );
}

describe('a member without manageMembers', () => {
  const cases: [string, unknown][] = [
    ['members.list', undefined],
    ['members.invite', { email: 'x@example.test', roleIds: [] }],
    ['members.revokeInvitation', { invitationId: newId() }],
    ['members.remove', { userId: newId() }],
    ['members.setRoles', { userId: newId(), roleIds: [] }],
  ];
  for (const role of ['sales', 'viewer', 'limited'] as const) {
    it(`${role} is refused by every member procedure`, async () => {
      const a = app();
      for (const [name, input] of cases) {
        const res = await as(a, ws.members[role]).call(name, input);
        expect([name, res.status]).toEqual([name, 403]);
      }
    });
  }
  it('nobody can call them without a session', async () => {
    const res = await app().as(null, ws.host).call('members.list');
    expect(res.status).toBe(401);
  });
});

describe('listing', () => {
  it('lists the members with their roles and the seats in use', async () => {
    const found = await list(app());
    expect(found.members.map((m) => m.userId).sort()).toEqual([...ROLE_NAMES_USERS()].sort());
    expect(found.members.find((m) => m.userId === admin().userId)?.roleIds).toEqual([
      ROLE_IDS.admin,
    ]);
    expect(found.invitations).toEqual([]);
    expect(found.seats).toEqual({ used: 5, limit: null });
  });
});

function ROLE_NAMES_USERS(): string[] {
  return [...Object.values(ws.members).map((m) => m.userId), ws.mover.userId];
}

describe('invitations', () => {
  it('invite sends an invitation that carries the roles; accepting it gives them', async () => {
    const a = app();
    const guest = `${unique('guest')}@example.test`;
    const made = await answer<{ id: string; email: string; roleIds: string[] }>(
      as(a, admin()).call('members.invite', {
        email: guest.toUpperCase(),
        roleIds: [ROLE_IDS.sales],
      }),
    );
    expect(made.status).toBe(200);
    expect(made.data).toMatchObject({ email: guest, roleIds: [ROLE_IDS.sales] });

    const open = await list(a);
    expect(open.invitations).toMatchObject([
      { id: made.data.id, email: guest, roleIds: [ROLE_IDS.sales] },
    ]);
    expect(open.seats.used).toBe(6);

    // The guest signs in on the workspace host and accepts through the allow-listed endpoint.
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
    expect(await getUserRoleIds(ws.db, session.userId)).toEqual([ROLE_IDS.sales]);

    const after = await list(a);
    expect(after.invitations).toEqual([]);
    expect(after.seats.used).toBe(6);
    expect(after.members.find((m) => m.userId === session.userId)?.roleIds).toEqual([
      ROLE_IDS.sales,
    ]);
    // The new member works in the workspace with the roles of the invitation.
    const me = await answer<{ roles: { id: string }[] }>(a.as(session, ws.host).call('me.get'));
    expect([me.status, me.data.roles.map((r) => r.id)]).toEqual([200, [ROLE_IDS.sales]]);
    // The library's own role of the member is a name it knows, not the tenant role ids.
    const roles = await withConn('migrator', 'platform', (c) =>
      c.query(`select role from auth.member where user_id::text = $1`, [session.userId]),
    );
    expect(roles).toEqual([{ role: 'member' }]);
  });

  it('refuses an unknown role, a bad address, a second invitation and a current member', async () => {
    const a = app();
    const call = (input: unknown) => as(a, admin()).call('members.invite', input);
    const unknownRole = await call({ email: `${unique('r')}@example.test`, roleIds: [newId()] });
    expect([unknownRole.status, JSON.stringify(unknownRole.data)]).toEqual([
      422,
      expect.stringContaining('unknown_role'),
    ]);
    expect((await call({ email: 'not-an-address', roleIds: [] })).status).toBe(422);
    const email = `${unique('twice')}@example.test`;
    expect((await call({ email, roleIds: [] })).status).toBe(200);
    expect((await call({ email, roleIds: [] })).status).toBe(422);
    const member = ws.members.viewer.email;
    expect((await call({ email: member, roleIds: [] })).status).toBe(422);
  });

  it('collapses repeated role ids and refuses more roles than a user may hold', async () => {
    const a = app();
    const call = (input: unknown) => as(a, admin()).call('members.invite', input);
    const twice = await answer<{ id: string; roleIds: string[] }>(
      call({
        email: `${unique('dup')}@example.test`,
        roleIds: [ROLE_IDS.sales, ROLE_IDS.sales, ROLE_IDS.viewer],
      }),
    );
    expect([twice.status, twice.data.roleIds]).toEqual([
      200,
      [ROLE_IDS.sales, ROLE_IDS.viewer].sort(),
    ]);
    await as(a, admin()).call('members.revokeInvitation', { invitationId: twice.data.id });
    const many = await call({
      email: `${unique('many')}@example.test`,
      roleIds: Array.from({ length: 201 }, () => newId()),
    });
    expect([many.status, JSON.stringify(many.data)]).toEqual([
      422,
      expect.stringContaining('out_of_range'),
    ]);
  });

  it('revokeInvitation frees the seat; an unknown invitation or one of another workspace is not found', async () => {
    const a = app();
    const email = `${unique('revoke')}@example.test`;
    const made = await answer<{ id: string }>(
      as(a, admin()).call('members.invite', { email, roleIds: [] }),
    );
    const before = (await list(a)).seats.used;
    const other = await seedTenant({
      subdomain: unique('other'),
      plan: 'standard',
      users: [`${unique('boss')}@example.test`],
    });
    const bossEmail = Object.keys(other.users)[0] as string;
    const boss = await signInAs(bossEmail, other.host);
    const foreign = await inviteMember(
      new Headers({ cookie: boss.cookie, host: other.host }),
      other.tenantId,
      `${unique('foreign')}@example.test`,
      [],
    );
    for (const invitationId of [foreign.id, newId()]) {
      const res = await as(a, admin()).call('members.revokeInvitation', { invitationId });
      expect(res.status).toBe(404);
    }
    const ok = await as(a, admin()).call('members.revokeInvitation', {
      invitationId: made.data.id,
    });
    expect([ok.status, ok.data]).toEqual([200, { id: made.data.id }]);
    const after = await list(a);
    expect(after.invitations.some((i) => i.id === made.data.id)).toBe(false);
    expect(after.seats.used).toBe(before - 1);
    const again = await as(a, admin()).call('members.revokeInvitation', {
      invitationId: made.data.id,
    });
    expect(again.status).toBe(404);
  });
});

describe('the seat limit', () => {
  it('refuses an invitation that would exceed limits.seats with SEAT_LIMIT and its numbers', async () => {
    const used = (await list(app())).seats.used;
    await setSeatLimit(used + 1);
    const a = app();
    const call = (email: string) => as(a, admin()).call('members.invite', { email, roleIds: [] });
    const last = await call(`${unique('last')}@example.test`);
    expect(last.status).toBe(200);
    const over = await call(`${unique('over')}@example.test`);
    expect(over.status).toBe(402);
    expect(over.data).toMatchObject({
      code: 'SEAT_LIMIT',
      data: { used: used + 1, limit: used + 1 },
    });
    const found = await list(a);
    expect(found.seats).toEqual({ used: used + 1, limit: used + 1 });
    // Revoking the open invitation gives the seat back.
    const open = found.invitations.find((i) => i.email.startsWith('last'));
    await as(a, admin()).call('members.revokeInvitation', { invitationId: open?.id });
    expect((await call(`${unique('again')}@example.test`)).status).toBe(200);
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.tenant_overrides where tenant_id = $1', [ws.tenantId]),
    );
  });
});

describe('roles and removal', () => {
  it('setRoles replaces the roles of a member; unknown roles and non-members are refused', async () => {
    const a = app();
    const target = ws.mover;
    const res = await answer(
      as(a, admin()).call('members.setRoles', {
        userId: target.userId,
        roleIds: [ROLE_IDS.sales, ROLE_IDS.viewer],
      }),
    );
    expect([res.status, res.data]).toEqual([
      200,
      { userId: target.userId, roleIds: [ROLE_IDS.sales, ROLE_IDS.viewer].sort() },
    ]);
    expect(await getUserRoleIds(ws.db, target.userId)).toEqual(
      [ROLE_IDS.sales, ROLE_IDS.viewer].sort(),
    );
    const me = await answer<{ roles: { id: string }[] }>(as(a, target).call('me.get'));
    expect(me.data.roles.map((r) => r.id).sort()).toEqual([ROLE_IDS.sales, ROLE_IDS.viewer].sort());

    const unknown = await as(a, admin()).call('members.setRoles', {
      userId: target.userId,
      roleIds: [newId()],
    });
    expect(unknown.status).toBe(422);
    const stranger = await as(a, admin()).call('members.setRoles', {
      userId: newId(),
      roleIds: [ROLE_IDS.viewer],
    });
    expect(stranger.status).toBe(404);
  });

  it('remove takes the person out of the workspace and clears their roles', async () => {
    const a = app();
    const target = ws.mover;
    const res = await answer(as(a, admin()).call('members.remove', { userId: target.userId }));
    expect([res.status, res.data]).toEqual([200, { userId: target.userId }]);
    expect((await as(a, target).call('me.get')).status).toBe(403);
    expect(await getUserRoleIds(ws.db, target.userId)).toEqual([]);
    expect((await list(a)).members.some((m) => m.userId === target.userId)).toBe(false);
    expect((await as(a, admin()).call('members.remove', { userId: target.userId })).status).toBe(
      404,
    );
  });

  it('a member cannot remove themselves', async () => {
    const res = await as(app(), admin()).call('members.remove', { userId: admin().userId });
    expect(res.status).toBe(422);
    expect((await list(app())).members.some((m) => m.userId === admin().userId)).toBe(true);
  });

  it('a member of workspace A cannot remove or re-role a user of workspace B', async () => {
    const a = app();
    const other = await seedTenant({
      subdomain: unique('b'),
      plan: 'standard',
      users: [`${unique('bob')}@example.test`],
    });
    const bobId = Object.values(other.users)[0] as string;
    for (const [name, input] of [
      ['members.remove', { userId: bobId }],
      ['members.setRoles', { userId: bobId, roleIds: [ROLE_IDS.viewer] }],
    ] as const) {
      const res = await as(a, admin()).call(name, input);
      expect([name, res.status]).toEqual([name, 404]);
    }
    const stillThere = await withConn('migrator', 'platform', (c) =>
      c.query(`select 1 from auth.member where organization_id::text = $1 and user_id::text = $2`, [
        other.tenantId,
        bobId,
      ]),
    );
    expect(stillThere).toHaveLength(1);
  });
});
