// T12DS05: the delegation rule where roles are handed out (design part 12, 2.13; Q12.39) and the
// last member who can manage members. `members.setRoles`, `members.invite` and `members.remove`
// refuse a role the actor does not cover (`exceeds_own_rights`, removal counts), and a write that
// would leave no member holding `manageMembers` (`last_admin`), decided under the per-tenant lock
// of `setUserRoles`. One tenant, its members made once; the tests run in order and each says the
// state it starts from.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache, getUserRoleIds, setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { listTenantMembers } from '../../src/auth/index.ts';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { unique } from '../request-path/support.ts';
import { answer, crmWorkspace, DEAL, type Member, ROLE_IDS, type Workspace } from './support.ts';

/**
 * A barrier on the members list each role write of `members.*` reads just before it writes: with
 * `arm(n)`, the first `n` reads wait, once read, until all `n` arrived, so `n` concurrent calls
 * have all passed the request path, the delegation check and their members read before either
 * writes.
 */
const gate = vi.hoisted(() => ({
  size: 0,
  arrived: 0,
  release: (() => {}) as () => void,
  wait: Promise.resolve() as Promise<void>,
  /** The next `removeMember` removes the member, then fails `not_found` (removed meanwhile). */
  removedMeanwhile: false,
}));

vi.mock('../../src/auth/index.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/auth/index.ts')>();
  return {
    ...real,
    listMembers: async (...args: Parameters<typeof real.listMembers>) => {
      const found = await real.listMembers(...args);
      if (gate.size > 0) {
        gate.arrived += 1;
        if (gate.arrived >= gate.size) {
          gate.size = 0;
          gate.release();
        } else {
          await Promise.race([gate.wait, new Promise((r) => setTimeout(r, 5000))]);
        }
      }
      return found;
    },
    removeMember: async (...args: Parameters<typeof real.removeMember>) => {
      if (!gate.removedMeanwhile) return real.removeMember(...args);
      gate.removedMeanwhile = false;
      await real.removeMember(...args);
      throw new real.MemberError('not_found', 'member_not_found', 'userId');
    },
  };
});

function arm(n: number): void {
  gate.arrived = 0;
  gate.wait = new Promise<void>((resolve) => {
    gate.release = resolve;
  });
  gate.size = n;
}

const role = (id: string, key: string, body: Record<string, unknown>): ConfigObject =>
  ({ id, kind: 'role', key, rev: 1, body: { name: { en: key }, ...body } }) as ConfigObject;
/** A lesser admin: manages members, reads deals and nothing else. */
const LESSER = '0190f300-0000-7000-8000-00000000d501';
/** Reads deals: covered by the lesser admin. */
const READER = '0190f300-0000-7000-8000-00000000d502';
const extra = [
  role(LESSER, 'x_lesser', {
    grants: { manageMembers: true },
    rules: { [DEAL]: { read: { allow: true } } },
  }),
  role(READER, 'x_reader', { grants: {}, rules: { [DEAL]: { read: { allow: true } } } }),
];
const { admin: ADMIN, sales: SALES, viewer: VIEWER } = ROLE_IDS;

const seedActor = { userId: null, staffId: null, requestId: 'members-delegation' };
// Role assignments are cached 30 s per process; these tests change them and read them at once.
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let ws: Workspace;
/** The workspace's owner: holds `admin` (the greater admin) until the concurrent cases. */
let owner: Member;
/** Holds `x_lesser`. */
let lesser: Member;
/** The winner of the concurrent `remove + remove`. */
let survivor: Member;
beforeAll(async () => {
  ws = await crmWorkspace('standard', extra);
  owner = ws.members.admin;
  lesser = ws.members.limited;
  await assign(lesser, [LESSER]);
}, 60_000);

async function assign(m: Member | string, roleIds: string[]): Promise<void> {
  await setUserRoles(ws.db, seedActor, typeof m === 'string' ? m : m.userId, roleIds);
}
const held = (m: Member) => getUserRoleIds(ws.db, m.userId);
const call = (
  m: { session: { cookie: string } } | { cookie: string },
  path: string,
  input?: unknown,
) =>
  answer<{ data?: { issues?: unknown } }>(
    app.as('session' in m ? m.session : m, ws.host).call(path, input),
  );
const issuesOf = (res: { data: { data?: { issues?: unknown } } }) => res.data.data?.issues;
const exceeds = (...ids: string[]) =>
  ids.map((id) => ({ path: `roleIds.${id}`, code: 'exceeds_own_rights' }));

/** The role writes of the tenant so far: audit rows `roles.assign` and events `roles.assigned`. */
async function writes(): Promise<{ audit: number; events: number }> {
  const [row] = await withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(
      `select (select count(*) from tenant.audit_log where tenant_id = $1::uuid
                 and action = 'roles.assign')::int as audit,
              (select count(*) from tenant.outbox where tenant_id = $1::uuid
                 and topic = 'roles.assigned')::int as events`,
      [ws.tenantId],
    );
    await c.query('rollback');
    return rows;
  });
  return { audit: Number(row?.audit), events: Number(row?.events) };
}

/** The user ids of the current members, read from the sign-in library's store. */
const memberIds = async () => (await listTenantMembers(ws.tenantId)).map((m) => m.userId);

/** The current members who hold a role with `manageMembers`, from the database. */
async function managers(): Promise<string[]> {
  const out: string[] = [];
  for (const userId of await memberIds()) {
    const roles = await getUserRoleIds(ws.db, userId);
    if (roles.some((id) => id === ADMIN || id === LESSER)) out.push(userId);
  }
  return out;
}

/** A refused call wrote nothing: same role writes, and the given members hold what they held. */
async function refusedWithoutWrite(
  run: () => Promise<{ status: number; data: { data?: { issues?: unknown } } }>,
  issues: unknown,
  unchanged: Member[],
): Promise<void> {
  const before = await writes();
  const roles = await Promise.all(unchanged.map(held));
  const res = await run();
  expect([res.status, issuesOf(res)], JSON.stringify(res.data)).toEqual([422, issues]);
  expect(await writes()).toEqual(before);
  expect(await Promise.all(unchanged.map(held))).toEqual(roles);
}

describe('the delegation rule on members.setRoles, members.invite and members.remove', () => {
  it('a lesser admin adds a role they cover; a wider role is refused at that role and nothing is written', async () => {
    const target = ws.mover; // holds viewer
    const ok = await call(lesser, 'members.setRoles', {
      userId: target.userId,
      roleIds: [VIEWER, READER],
    });
    expect(ok.status, JSON.stringify(ok.data)).toBe(200);
    expect(await held(target)).toEqual([VIEWER, READER].sort());
    await refusedWithoutWrite(
      () =>
        call(lesser, 'members.setRoles', {
          userId: target.userId,
          roleIds: [VIEWER, READER, SALES],
        }),
      exceeds(SALES),
      [target],
    );
  });

  it('removing counts: a lesser admin cannot take a role they do not cover from a greater admin', async () => {
    await refusedWithoutWrite(
      () => call(lesser, 'members.setRoles', { userId: owner.userId, roleIds: [READER] }),
      exceeds(ADMIN),
      [owner],
    );
  });

  it('an invitation with a wider role is refused; one with a covered role is sent', async () => {
    const email = `${unique('wider')}@example.test`;
    const refused = await call(lesser, 'members.invite', { email, roleIds: [READER, SALES] });
    expect([refused.status, issuesOf(refused)]).toEqual([422, exceeds(SALES)]);
    const ok = await call(lesser, 'members.invite', { email, roleIds: [READER] });
    expect(ok.status, JSON.stringify(ok.data)).toBe(200);
    const list = await call(owner, 'members.list');
    const invitations = (
      list.data as unknown as { invitations: { email: string; roleIds: string[] }[] }
    ).invitations;
    expect(invitations.filter((i) => i.email === email).map((i) => i.roleIds)).toEqual([[READER]]);
  });

  it('a lesser admin cannot remove a greater admin: the member stays with their roles', async () => {
    const greater = ws.members.sales;
    await assign(greater, [ADMIN]);
    await refusedWithoutWrite(
      () => call(lesser, 'members.remove', { userId: greater.userId }),
      exceeds(ADMIN),
      [greater],
    );
    expect(await managers()).toContain(greater.userId);
    await assign(greater, [SALES]);
  });

  it('a removed id that names no live role may always be removed', async () => {
    const target = ws.mover;
    const gone = newId();
    await assign(target, [VIEWER, READER, gone]);
    const ok = await call(lesser, 'members.setRoles', {
      userId: target.userId,
      roleIds: [VIEWER, READER],
    });
    expect(ok.status, JSON.stringify(ok.data)).toBe(200);
    expect(await held(target)).toEqual([VIEWER, READER].sort());
  });

  it('a support session is checked as the member it entered', async () => {
    const target = ws.mover; // holds viewer and x_reader
    const asLesser = await supportSession(app, lesser.userId, ws);
    await refusedWithoutWrite(
      () =>
        call(asLesser, 'members.setRoles', {
          userId: target.userId,
          roleIds: [VIEWER, READER, SALES],
        }),
      exceeds(SALES),
      [target],
    );
    const asOwner = await supportSession(app, owner.userId, ws);
    const ok = await call(asOwner, 'members.setRoles', {
      userId: target.userId,
      roleIds: [VIEWER],
    });
    expect(ok.status, JSON.stringify(ok.data)).toBe(200);
    expect(await held(target)).toEqual([VIEWER]);
  });

  it('a removal the sign-in library refuses (the owner) gives the roles back', async () => {
    const other = ws.members.sales;
    await assign(other, [ADMIN]);
    const before = await held(owner);
    const res = await call(other, 'members.remove', { userId: owner.userId });
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect(await held(owner)).toEqual(before);
    expect(await managers()).toContain(owner.userId);
    await assign(other, [SALES]);
  });
});

describe('last_admin: a workspace keeps a member who can manage members', () => {
  it('the last holder of manageMembers cannot take their own role; with a second holder one may', async () => {
    // The owner holds admin, the lesser admin x_lesser: the lesser admin may step down.
    const down = await call(lesser, 'members.setRoles', { userId: lesser.userId, roleIds: [] });
    expect(down.status, JSON.stringify(down.data)).toBe(200);
    expect(await managers()).toEqual([owner.userId]);
    await refusedWithoutWrite(
      () => call(owner, 'members.setRoles', { userId: owner.userId, roleIds: [VIEWER] }),
      [{ path: 'roleIds', code: 'last_admin' }],
      [owner],
    );
  });

  it('a leftover user_roles row of someone who is no member does not count as a holder', async () => {
    const ghost = newId();
    await assign(ghost, [ADMIN]);
    expect(await getUserRoleIds(ws.db, ghost)).toEqual([ADMIN]);
    await refusedWithoutWrite(
      () => call(owner, 'members.setRoles', { userId: owner.userId, roleIds: [VIEWER] }),
      [{ path: 'roleIds', code: 'last_admin' }],
      [owner],
    );
    await assign(ghost, []);
  });
});

/** Runs two calls at once past the barrier: exactly one is refused, with `last_admin` at `path`. */
async function oneRefused(
  calls: [() => ReturnType<typeof call>, () => ReturnType<typeof call>],
  paths: [string, string],
): Promise<number> {
  arm(2);
  const results = await Promise.all(calls.map((c) => c()));
  const statuses = results.map((r) => r.status).sort();
  expect(statuses, JSON.stringify(results.map((r) => r.data))).toEqual([200, 422]);
  const loser = results.findIndex((r) => r.status === 422);
  expect(issuesOf(results[loser] as (typeof results)[number])).toEqual([
    { path: paths[loser], code: 'last_admin' },
  ]);
  expect(await managers()).toHaveLength(1);
  return loser;
}

describe('concurrent role writes: exactly one of each pair is refused', () => {
  // From here the owner holds no manageMembers: the two members of each pair are the only holders.
  it('setRoles + setRoles: two admins demoting each other', async () => {
    const [a, b] = [ws.members.sales, ws.members.viewer];
    await assign(owner, [VIEWER]);
    await assign(a, [ADMIN]);
    await assign(b, [ADMIN]);
    const before = await writes();
    await oneRefused(
      [
        () => call(a, 'members.setRoles', { userId: b.userId, roleIds: [VIEWER] }),
        () => call(b, 'members.setRoles', { userId: a.userId, roleIds: [VIEWER] }),
      ],
      ['roleIds', 'roleIds'],
    );
    expect((await writes()).audit).toBe(before.audit + 1);
  });

  it('remove + remove: two admins removing each other', async () => {
    const [a, b] = [ws.members.sales, ws.members.viewer];
    await assign(a, [ADMIN]);
    await assign(b, [ADMIN]);
    const loser = await oneRefused(
      [
        () => call(a, 'members.remove', { userId: b.userId }),
        () => call(b, 'members.remove', { userId: a.userId }),
      ],
      ['userId', 'userId'],
    );
    // The winner removed the loser; the loser's call took nothing from the winner.
    const [winner, removed] = loser === 0 ? [b, a] : [a, b];
    const ids = await memberIds();
    expect([ids.includes(winner.userId), ids.includes(removed.userId)]).toEqual([true, false]);
    expect(await held(winner)).toEqual([ADMIN]);
    expect(await held(removed)).toEqual([]);
    survivor = winner;
  });

  it('remove + setRoles: one admin removes the other while being demoted by them', async () => {
    const [a, b] = [survivor, ws.mover];
    await assign(b, [ADMIN]);
    const loser = await oneRefused(
      [
        () => call(a, 'members.remove', { userId: b.userId }),
        () => call(b, 'members.setRoles', { userId: a.userId, roleIds: [VIEWER] }),
      ],
      ['userId', 'roleIds'],
    );
    if (loser === 0) {
      // The demotion went first: the removal is refused and changed nothing.
      expect([await held(a), await held(b)]).toEqual([[VIEWER], [ADMIN]]);
    } else {
      // The removal went first: the demotion is refused; the removed member holds nothing.
      expect([await held(a), await held(b)]).toEqual([[ADMIN], []]);
    }
  });
});

describe('a removal the sign-in library refuses after the roles went', () => {
  it('someone removed meanwhile (not_found) does not get their roles back', async () => {
    const admins = [survivor, ws.mover];
    const roles = await Promise.all(admins.map(held));
    const actor = admins[roles.findIndex((r) => r.includes(ADMIN))] as Member;
    await assign(lesser, [VIEWER]);
    gate.removedMeanwhile = true;
    const res = await call(actor, 'members.remove', { userId: lesser.userId });
    expect(res.status, JSON.stringify(res.data)).toBe(404);
    expect(gate.removedMeanwhile).toBe(false);
    expect(await memberIds()).not.toContain(lesser.userId);
    expect(await held(lesser)).toEqual([]);
  });
});
