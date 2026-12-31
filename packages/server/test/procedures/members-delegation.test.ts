// T12DS05: the delegation rule where roles are handed out (design part 12, 2.13; Q12.39) and the
// last member who can manage members. `members.setRoles`, `members.invite` and `members.remove`
// refuse a role the actor does not cover (`exceeds_own_rights`, removal counts), and a write that
// would leave no member holding `manageMembers` (`last_admin`), decided under the per-tenant lock
// of `setUserRoles`. One tenant, its members made once; the tests run in order and each says the
// state it starts from.
import { type ConfigObject, type DraftOp, effectiveConfig } from '@erp/config';
import { applyDraftOps, getDraft, loadConfigInput, publish, rolesOf } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import {
  createRoleCache,
  getMembership,
  getUserRoleIds,
  saveGroup,
  setGroupMembers,
  setUserRoles,
} from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { listTenantMembers, removeMember } from '../../src/auth/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { unique } from '../request-path/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { answer, crmWorkspace, DEAL, type Member, ROLE_IDS, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

afterAll(removeSupportStaff);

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
  /** Runs once, right after the next `removeMember` removed the member and before it answers. */
  afterRemoval: null as (() => Promise<void>) | null,
  /** Runs once, right before the next `removeMember`. */
  beforeRemoval: null as (() => Promise<void>) | null,
  /** Runs once, after the next new member is recorded and before the invitation's roles are written. */
  afterJoining: null as (() => Promise<void>) | null,
  /** While set, the sign-in store does not answer who is a member (asked without a session). */
  storeDown: false,
  /** While set, it hangs instead. */
  storeHangs: false,
}));

vi.mock('../../src/auth/index.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/auth/index.ts')>();
  const down = async () => {
    if (gate.storeHangs) await new Promise(() => {});
    if (gate.storeDown) throw new Error('the sign-in store does not answer');
  };
  return {
    ...real,
    isMember: async (...args: Parameters<typeof real.isMember>) => {
      await down();
      return real.isMember(...args);
    },
    tenantMember: async (...args: Parameters<typeof real.tenantMember>) => {
      await down();
      return real.tenantMember(...args);
    },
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
      if (gate.beforeRemoval) {
        const next = gate.beforeRemoval;
        gate.beforeRemoval = null;
        await next();
      }
      if (gate.afterRemoval) {
        const next = gate.afterRemoval;
        gate.afterRemoval = null;
        const removed = await real.removeMember(...args);
        await next();
        return removed;
      }
      if (!gate.removedMeanwhile) return real.removeMember(...args);
      gate.removedMeanwhile = false;
      await real.removeMember(...args);
      throw new real.MemberError('not_found', 'member_not_found', 'userId');
    },
  };
});

vi.mock('../../src/auth/changes.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/auth/changes.ts')>();
  return {
    ...real,
    recordChange: async (...args: Parameters<typeof real.recordChange>) => {
      await real.recordChange(...args);
      const next = gate.afterJoining;
      if (args[2] !== 'member.add' || !next) return;
      gate.afterJoining = null;
      await next();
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
/** Manages members and nothing else: covered by the lesser admin. */
const SECOND = '0190f300-0000-7000-8000-00000000d503';
/** Publishes, and reads what `x_lesser` reads; `customize` does not imply `manageMembers`. */
const PUBLISHER = '0190f300-0000-7000-8000-00000000d504';
const extra = [
  role(SECOND, 'x_second', { grants: { manageMembers: true }, rules: {} }),
  role(PUBLISHER, 'x_publisher', {
    grants: { customize: true },
    rules: { [DEAL]: { read: { allow: true } } },
  }),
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

/** How many transactions wait for the role-assignment lock of this tenant that `c` holds. */
const WAITING = `select count(*)::int as n from pg_locks w join pg_locks h
  on h.locktype = 'advisory' and h.granted and h.pid = pg_backend_pid()
  and (w.database, w.classid, w.objid, w.objsubid) = (h.database, h.classid, h.objid, h.objsubid)
  where w.locktype = 'advisory' and not w.granted`;

/**
 * Runs the calls so that they get the role-assignment lock in the order given: the test holds the
 * lock while each comes to wait for it, so every read a call makes before the lock is made before
 * the first of them writes anything (PostgreSQL grants the waiters in their order).
 */
async function inLockOrder<T extends (() => ReturnType<typeof call>)[]>(...calls: T) {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select pg_advisory_xact_lock(hashtextextended('tenant.user_roles:' || $1, 0))`, [
      ws.tenantId,
    ]);
    const running: ReturnType<typeof call>[] = [];
    for (const run of calls) {
      running.push(run());
      await vi.waitFor(
        async () => {
          const [row] = await c.query<{ n: number }>(WAITING);
          expect(Number(row?.n)).toBe(running.length);
        },
        { timeout: 10_000, interval: 20 },
      );
    }
    await c.query('rollback');
    return Promise.all(running);
  });
}

describe('what a role write judges is read under the lock', () => {
  // `lesser` holds x_lesser, `second` x_second: the two members who manage members. `publisher`
  // drafts x_lesser without that grant.
  const second = () => ws.members.sales;
  const publisher = () => ws.members.viewer;
  const target = () => ws.mover;
  const managing = async () => {
    const held = await Promise.all([lesser, second()].map((m) => getUserRoleIds(ws.db, m.userId)));
    const loaded = await loadConfigInput(ws.tenantId);
    const effective = effectiveConfig({ layers: loaded.layers, doc: loaded.doc });
    const grants = rolesOf(effective, held.flat()).filter((r) => r.grants.manageMembers === true);
    return grants.map((r) => r.id).sort();
  };
  const body = (manageMembers: boolean) => ({
    name: { en: 'x_lesser' },
    grants: { manageMembers },
    rules: { [DEAL]: { read: { allow: true } } },
  });
  async function draftWith(manageMembers: boolean) {
    const before = await getDraft(ws.db);
    const op = { op: 'update', id: LESSER, body: body(manageMembers) } as unknown as DraftOp;
    const view = await applyDraftOps(ws.db, seedActor, {
      expectedRev: before?.rev ?? 0,
      ops: [op],
    });
    return { baseVersion: view.baseVersion, expectedRev: view.rev };
  }
  const demoteSecond = () =>
    call(lesser, 'members.setRoles', { userId: second().userId, roleIds: [READER] });
  const outcome = (res: Awaited<ReturnType<typeof call>>) => [res.status, issuesOf(res)];

  beforeEach(async () => {
    await assign(owner, [VIEWER]);
    await assign(lesser, [LESSER]);
    await assign(second(), [SECOND]);
    // Taking `manageMembers` from x_lesser needs it (T12D repair): the publisher holds the role too.
    await assign(publisher(), [PUBLISHER, LESSER]);
    await assign(target(), [READER]);
  });
  afterEach(async () => {
    await assign(publisher(), [PUBLISHER]);
    const live = await getDraft(ws.db);
    const lesserRole = live?.doc.objects.find((o) => o.id === LESSER)?.body as
      | { grants: { manageMembers: boolean } }
      | undefined;
    if (!live?.open && lesserRole?.grants.manageMembers) return;
    await publish(ws.db, seedActor, await draftWith(true));
  });

  it('a publish takes manageMembers from the one role first: setRoles is refused last_admin', async () => {
    const input = await draftWith(false);
    const [published, demoted] = await inLockOrder(
      () => call(publisher(), 'builder.publish', input),
      demoteSecond,
    );
    expect([outcome(published), outcome(demoted)]).toEqual([
      [200, undefined],
      [422, [{ path: 'roleIds', code: 'last_admin' }]],
    ]);
    expect(await managing()).toEqual([SECOND]);
  });

  it('the same with remove: last_admin, and the member stays with their role', async () => {
    const input = await draftWith(false);
    const [published, removed] = await inLockOrder(
      () => call(publisher(), 'builder.publish', input),
      () => call(lesser, 'members.remove', { userId: second().userId }),
    );
    expect([outcome(published), outcome(removed)]).toEqual([
      [200, undefined],
      [422, [{ path: 'userId', code: 'last_admin' }]],
    ]);
    expect(await managing()).toEqual([SECOND]);
    expect(await memberIds()).toContain(second().userId);
  });

  it('the role write comes first: the publish is refused last_admin', async () => {
    const input = await draftWith(false);
    const [demoted, published] = await inLockOrder(demoteSecond, () =>
      call(publisher(), 'builder.publish', input),
    );
    expect([outcome(demoted), outcome(published)]).toEqual([
      [200, undefined],
      [422, [{ path: `objects.${LESSER}`, code: 'last_admin' }]],
    ]);
    expect(await managing()).toEqual([LESSER]);
  });

  it('a role given to the target meanwhile is not taken away unjudged', async () => {
    await assign(owner, [ADMIN]);
    for (const [path, input] of [
      ['members.setRoles', { userId: target().userId, roleIds: [] }],
      ['members.remove', { userId: target().userId }],
    ] as const) {
      await assign(target(), [READER]);
      const [given, taken] = await inLockOrder(
        () =>
          call(owner, 'members.setRoles', { userId: target().userId, roleIds: [READER, ADMIN] }),
        () => call(lesser, path, input),
      );
      expect([outcome(given), outcome(taken)], path).toEqual([
        [200, undefined],
        [422, exceeds(ADMIN)],
      ]);
      expect(await held(target())).toEqual([ADMIN, READER].sort());
    }
  });

  it('an actor whose own role was taken meanwhile hands out nothing', async () => {
    await assign(owner, [ADMIN]);
    const [taken, given] = await inLockOrder(
      () => call(owner, 'members.setRoles', { userId: lesser.userId, roleIds: [] }),
      () =>
        call(lesser, 'members.setRoles', { userId: target().userId, roleIds: [READER, SECOND] }),
    );
    expect([outcome(taken), outcome(given)]).toEqual([
      [200, undefined],
      [422, exceeds(SECOND)],
    ]);
    expect(await held(target())).toEqual([READER]);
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

describe('a removal beside another role write of the same member', () => {
  // A workspace of its own: the cases above removed members of the first one.
  beforeAll(async () => {
    ws = await crmWorkspace('standard', extra);
    owner = ws.members.admin;
    await assign(ws.members.sales, [ADMIN]);
  }, 60_000);

  it('roles written after the removal took them do not stay with someone who is no member', async () => {
    const target = ws.mover;
    const [removed, written] = await inLockOrder(
      () => call(owner, 'members.remove', { userId: target.userId }),
      () => call(ws.members.sales, 'members.setRoles', { userId: target.userId, roleIds: [ADMIN] }),
    );
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
    // Written while they still were a member, or found that they are none any more.
    expect([200, 404]).toContain(written.status);
    expect(await memberIds()).not.toContain(target.userId);
    expect(await held(target)).toEqual([]);
  });

  it('roles given meanwhile are not overwritten when a refused removal gives back what it took', async () => {
    const lock = `select pg_advisory_xact_lock(hashtextextended('tenant.user_roles:' || $1, 0))`;
    const waiting = (c: { query: (sql: string) => Promise<unknown[]> }, n: number) =>
      vi.waitFor(
        async () => {
          const [row] = (await c.query(WAITING)) as { n: number }[];
          expect(Number(row?.n)).toBe(n);
        },
        { timeout: 10_000, interval: 20 },
      );
    // The order at the lock: the removal takes the owner's roles; the test holds the lock until
    // the library has refused and the roles are about to be given back; the new roles; the return.
    const [refused, given] = await withConn('admin', 'tenant', (first) =>
      withConn('admin', 'tenant', async (second) => {
        await first.query('begin');
        await first.query(lock, [ws.tenantId]);
        const removal = call(ws.members.sales, 'members.remove', { userId: owner.userId });
        await waiting(first, 1);
        await second.query('begin');
        const mine = second.query(lock, [ws.tenantId]);
        await waiting(first, 2);
        const roles = { userId: owner.userId, roleIds: [READER] };
        const write = call(ws.members.sales, 'members.setRoles', roles);
        await waiting(first, 3);
        await first.query('rollback');
        await mine;
        await waiting(second, 2);
        await second.query('rollback');
        return Promise.all([removal, write]);
      }),
    );
    expect(refused?.status, JSON.stringify(refused?.data)).not.toBe(200);
    expect(given?.status, JSON.stringify(given?.data)).toBe(200);
    expect(await memberIds()).toContain(owner.userId);
    expect(await held(owner)).toEqual([READER]);
  });
});

describe('roles and membership, whoever asked and in whatever order', () => {
  const LOCK = `select pg_advisory_xact_lock(hashtextextended('tenant.user_roles:' || $1, 0))`;
  type Conn = { query: (sql: string, params?: unknown[]) => Promise<unknown[]> };
  const waiting = (c: Conn, n: number) =>
    vi.waitFor(
      async () => {
        const [row] = (await c.query(WAITING)) as { n: number }[];
        expect(Number(row?.n)).toBe(n);
      },
      { timeout: 10_000, interval: 20 },
    );
  /** Runs `run` while the test holds the role-assignment lock of the tenant. */
  const locked = <T>(run: (c: Conn) => Promise<T>) =>
    withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(LOCK, [ws.tenantId]);
      try {
        return await run(c);
      } finally {
        await c.query('rollback');
      }
    });
  /**
   * Accepts the invitation, lets its first transaction under the lock through (the look for roles
   * left behind, before the membership) and runs `meanwhile` with the connection that holds the
   * lock while the second one, which writes the roles, waits.
   */
  const whileJoining = (
    guest: { cookie: string },
    invitationId: string,
    meanwhile: () => Promise<void>,
  ) =>
    withConn('admin', 'tenant', async (second) => {
      const { running, mine } = await locked(async (c) => {
        const accepted = accept(guest, invitationId);
        await waiting(c, 1);
        await second.query('begin');
        const lock = second.query(LOCK, [ws.tenantId]);
        await waiting(c, 2);
        return { running: accepted, mine: lock };
      });
      await mine;
      await waiting(second, 1);
      try {
        await meanwhile();
      } finally {
        await second.query('rollback');
      }
      return running;
    });
  /** Ends every session of the member, as signing out does. */
  const signOut = (m: Member) =>
    withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.session where user_id = $1::uuid', [m.userId]),
    );
  /** The library's part of a removal by the owner, without the rest of `members.remove`. */
  const removeInLibrary = (userId: string) =>
    removeMember(new Headers({ cookie: owner.session.cookie, host: ws.host }), ws.tenantId, userId);
  const accept = (session: { cookie: string }, invitationId: string) =>
    app.fetch(
      new Request(`https://${ws.host}/api/auth/organization/accept-invitation`, {
        method: 'POST',
        headers: {
          origin: `https://${ws.host}`,
          cookie: session.cookie,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ invitationId }),
      }),
    );
  const invite = async (email: string, roleIds: string[]) => {
    const made = await call(owner, 'members.invite', { email, roleIds });
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    return (made.data as unknown as { id: string }).id;
  };

  beforeEach(async () => {
    ws = await crmWorkspace('standard', extra);
    owner = ws.members.admin;
    await assign(ws.members.sales, [ADMIN]);
    await assign(ws.mover, [READER]);
  }, 60_000);

  // T12D repair, finding 3: an invitation is worth what whoever made it covers now.
  describe('an invitation whose inviter no longer covers its roles', () => {
    const inviter = () => ws.members.sales; // holds admin
    const inviteAs = async (m: Member, roleIds: string[]) => {
      const email = `${unique('later')}@example.test`;
      const made = await call(m, 'members.invite', { email, roleIds });
      expect(made.status, JSON.stringify(made.data)).toBe(200);
      return { email, id: (made.data as unknown as { id: string }).id };
    };
    const open = async () => {
      const list = await call(owner, 'members.list');
      return (list.data as unknown as { invitations: { id: string }[] }).invitations.map(
        (i) => i.id,
      );
    };
    /** The audit rows `invitation.cancel` and the events of the tenant, by invitation. */
    const cancellations = () =>
      withConn('admin', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
        const rows = await c.query<{ id: string; actor: string; detail: unknown; events: number }>(
          `select a.object_id as id, a.actor_user_id::text as actor, a.detail,
                  (select count(*) from tenant.outbox o where o.tenant_id = a.tenant_id
                     and o.topic = 'invitation.cancel' and o.payload->>'id' = a.object_id)::int
                    as events
             from tenant.audit_log a
            where a.tenant_id = $1::uuid and a.action = 'invitation.cancel'
              and a.object_kind = 'invitation'`,
          [ws.tenantId],
        );
        await c.query('rollback');
        return rows;
      });
    const row = (i: { id: string; email: string }, actor: string) => ({
      id: i.id,
      actor,
      detail: { email: i.email, reason: 'exceeds_own_rights' },
      events: 1,
    });
    /** The acceptance is refused as for any invitation that is not open; nobody joined. */
    const refusedFor = async (i: { id: string; email: string }) => {
      const guest = await signInAs(i.email, ws.host);
      const res = await accept(guest, i.id);
      expect([res.status, await res.json()]).toEqual([
        400,
        expect.objectContaining({ code: 'INVITATION_NOT_FOUND' }),
      ]);
      expect(await memberIds()).not.toContain(guest.userId);
      expect(await getUserRoleIds(ws.db, guest.userId)).toEqual([]);
    };
    const publishRole = async (id: string, body: Record<string, unknown>) => {
      const before = await getDraft(ws.db);
      const view = await applyDraftOps(ws.db, seedActor, {
        expectedRev: before?.rev ?? 0,
        ops: [{ op: 'update', id, body } as unknown as DraftOp],
      });
      await publish(ws.db, seedActor, { baseVersion: view.baseVersion, expectedRev: view.rev });
    };

    it('is cancelled with the role the inviter loses; one they still cover stays open', async () => {
      const wide = await inviteAs(inviter(), [ADMIN]);
      const narrow = await inviteAs(inviter(), [READER]);
      const bare = await inviteAs(inviter(), []);
      const others = await inviteAs(owner, [ADMIN]);
      const before = await writes();
      const res = await call(owner, 'members.setRoles', {
        userId: inviter().userId,
        roleIds: [LESSER],
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect((await open()).sort()).toEqual([narrow.id, bare.id, others.id].sort());
      expect(await cancellations()).toEqual([row(wide, owner.userId)]);
      expect(await writes()).toEqual({ audit: before.audit + 1, events: before.events + 1 });
      await refusedFor(wide);
      const guest = await signInAs(narrow.email, ws.host);
      expect((await accept(guest, narrow.id)).status).toBe(200);
      expect(await getUserRoleIds(ws.db, guest.userId)).toEqual([READER]);
    });

    it('stays open when the loss of the role is refused', async () => {
      const wide = await inviteAs(owner, [ADMIN]);
      await assign(inviter(), [LESSER]);
      const refused = await call(inviter(), 'members.setRoles', {
        userId: owner.userId,
        roleIds: [],
      });
      expect([refused.status, issuesOf(refused)]).toEqual([422, exceeds(ADMIN)]);
      // The library refuses to remove the workspace's owner: the roles come back, nothing is lost.
      await assign(inviter(), [ADMIN]);
      expect((await call(inviter(), 'members.remove', { userId: owner.userId })).status).toBe(422);
      expect(await open()).toEqual([wide.id]);
      expect(await cancellations()).toEqual([]);
    });

    it('is cancelled when the inviter is removed, and gives nothing before it is', async () => {
      const wide = await inviteAs(inviter(), [ADMIN]);
      const bare = await inviteAs(inviter(), []);
      const early = await inviteAs(inviter(), [READER]);
      // Between the end of the membership and the last steps of the removal.
      gate.afterRemoval = () => refusedFor(early);
      const res = await call(owner, 'members.remove', { userId: inviter().userId });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(gate.afterRemoval).toBeNull();
      expect(await open()).toEqual([bare.id]);
      expect((await cancellations()).map((c) => c.id).sort()).toEqual([wide.id, early.id].sort());
      await refusedFor(wide);
    });

    it('gives nothing once a publish made its role wider than the inviter, and is cancelled', async () => {
      await assign(inviter(), [LESSER]);
      const made = await inviteAs(inviter(), [READER]);
      const body = {
        name: { en: 'x_reader' },
        grants: { customize: true },
        rules: { [DEAL]: { read: { allow: true } } },
      };
      await publishRole(READER, body);
      expect(await open()).toEqual([made.id]);
      const guest = await signInAs(made.email, ws.host);
      await refusedFor(made);
      expect(await open()).toEqual([]);
      expect(await cancellations()).toEqual([row(made, guest.userId)]);
    });

    it('lost while the invitation is being accepted: the new member gets none of its roles', async () => {
      const made = await inviteAs(inviter(), [ADMIN]);
      const guest = await signInAs(made.email, ws.host);
      gate.afterJoining = () => assign(inviter(), [LESSER]);
      expect((await accept(guest, made.id)).status).toBe(200);
      expect(gate.afterJoining).toBeNull();
      expect(await memberIds()).toContain(guest.userId);
      expect(await getUserRoleIds(ws.db, guest.userId)).toEqual([]);
    });
  });

  it('somebody invited again before the removal ended keeps the roles of the new invitation', async () => {
    const target = ws.mover;
    gate.afterRemoval = async () => {
      const id = await invite(target.email, [SALES]);
      const res = await accept(target.session, id);
      expect(res.status, await res.text()).toBe(200);
      expect(await held(target)).toEqual([SALES]);
    };
    const removed = await call(ws.members.sales, 'members.remove', { userId: target.userId });
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
    expect(await memberIds()).toContain(target.userId);
    expect(await held(target)).toEqual([SALES]);
  });

  it('roles written for someone removed meanwhile go also when the writer signed out', async () => {
    const [target, writer] = [ws.mover, ws.members.sales];
    const written = await locked(async (c) => {
      const running = call(writer, 'members.setRoles', { userId: target.userId, roleIds: [ADMIN] });
      await waiting(c, 1);
      // The removal has looked for roles already and found none.
      await removeInLibrary(target.userId);
      await signOut(writer);
      return { running };
    });
    expect((await written.running).status).toBe(404);
    expect(await memberIds()).not.toContain(target.userId);
    expect(await held(target)).toEqual([]);
  });

  it('a removal refused because the actor signed out gives the roles back', async () => {
    const [target, actor] = [ws.mover, ws.members.sales];
    const { running } = await locked(async (c) => {
      const removal = call(actor, 'members.remove', { userId: target.userId });
      await waiting(c, 1);
      await signOut(actor);
      return { running: removal };
    });
    expect((await running).status).not.toBe(200);
    expect(await memberIds()).toContain(target.userId);
    expect(await held(target)).toEqual([READER]);
  });

  it('roles given back to someone removed meanwhile do not stay', async () => {
    const [target, actor] = [ws.mover, ws.members.sales];
    const { running } = await withConn('admin', 'tenant', async (second) => {
      const first = await locked(async (c) => {
        const removal = call(actor, 'members.remove', { userId: target.userId });
        await waiting(c, 1);
        await second.query('begin');
        const mine = second.query(LOCK, [ws.tenantId]);
        await waiting(c, 2);
        await signOut(actor);
        return { removal, mine };
      });
      await first.mine;
      // The removal took the roles, was refused and waits to give them back.
      await waiting(second, 1);
      expect(await held(target)).toEqual([]);
      await removeInLibrary(target.userId);
      await second.query('rollback');
      return { running: first.removal };
    });
    expect((await running).status).not.toBe(200);
    expect(await memberIds()).not.toContain(target.userId);
    expect(await held(target)).toEqual([]);
  });

  it('an invitation accepted while its member is removed leaves no roles behind', async () => {
    const email = `${unique('guest')}@example.test`;
    const id = await invite(email, [ADMIN]);
    const guest = await signInAs(email, ws.host);
    await whileJoining(guest, id, async () => {
      // A member already, whose roles are about to be written.
      expect(await memberIds()).toContain(guest.userId);
      await removeInLibrary(guest.userId);
    });
    expect(await memberIds()).not.toContain(guest.userId);
    expect(await getUserRoleIds(ws.db, guest.userId)).toEqual([]);
  });

  it('nor do they come back when a second invitation that names no roles was accepted by then', async () => {
    const email = `${unique('guest')}@example.test`;
    const id = await invite(email, [ADMIN]);
    const guest = await signInAs(email, ws.host);
    gate.afterJoining = async () => {
      await removeInLibrary(guest.userId);
      expect((await accept(guest, await invite(email, []))).status).toBe(200);
    };
    await accept(guest, id);
    expect(gate.afterJoining).toBeNull();
    expect(await memberIds()).toContain(guest.userId);
    expect(await getUserRoleIds(ws.db, guest.userId)).toEqual([]);
  });

  it('roles somebody gave a new member before the invitation wrote its own stay', async () => {
    const email = `${unique('guest')}@example.test`;
    const id = await invite(email, [ADMIN]);
    const guest = await signInAs(email, ws.host);
    gate.afterJoining = async () => {
      const roles = { userId: guest.userId, roleIds: [READER] };
      expect((await call(owner, 'members.setRoles', roles)).status).toBe(200);
    };
    expect((await accept(guest, id)).status).toBe(200);
    expect(gate.afterJoining).toBeNull();
    expect(await getUserRoleIds(ws.db, guest.userId)).toEqual([READER]);
  });

  it('roles a removal took are not given back to a later membership of the same person', async () => {
    const [target, actor] = [ws.mover, ws.members.sales];
    gate.beforeRemoval = async () => {
      expect(await held(target)).toEqual([]);
      await signOut(actor);
      await removeInLibrary(target.userId);
      expect((await accept(target.session, await invite(target.email, []))).status).toBe(200);
    };
    const refused = await call(actor, 'members.remove', { userId: target.userId });
    expect(refused.status).not.toBe(200);
    expect(await memberIds()).toContain(target.userId);
    expect(await held(target)).toEqual([]);
  });

  it('a role write whose look at the sign-in store fails writes nothing', async () => {
    const [target, writer] = [ws.mover, ws.members.sales];
    try {
      const { running } = await locked(async (c) => {
        const write = call(writer, 'members.setRoles', { userId: target.userId, roleIds: [ADMIN] });
        await waiting(c, 1);
        await removeInLibrary(target.userId);
        gate.storeDown = true;
        return { running: write };
      });
      expect((await running).status).toBe(500);
    } finally {
      gate.storeDown = false;
    }
    expect(await held(target)).not.toContain(ADMIN);
  });

  it('a sign-in store that hangs ends the write at the transaction limit and frees the lock', async () => {
    const write = () =>
      call(ws.members.sales, 'members.setRoles', { userId: ws.mover.userId, roleIds: [ADMIN] });
    vi.stubEnv('TENANT_TX_LIMIT_MS', '1000');
    gate.storeHangs = true;
    try {
      expect((await write()).status).toBeGreaterThanOrEqual(500);
    } finally {
      gate.storeHangs = false;
      vi.unstubAllEnvs();
    }
    expect(await held(ws.mover)).toEqual([READER]);
    expect((await write()).status).toBe(200);
    expect(await held(ws.mover)).toEqual([ADMIN]);
  });

  it('roles left in the name of a former member are gone when they join again', async () => {
    const target = ws.mover;
    // A removal cut short after the library's part.
    await removeInLibrary(target.userId);
    expect(await held(target)).toEqual([READER]);
    const id = await invite(target.email, []);
    expect((await accept(target.session, id)).status).toBe(200);
    expect(await memberIds()).toContain(target.userId);
    expect(await held(target)).toEqual([]);
  });

  it('groups given to somebody who joined again before the removal ended stay', async () => {
    const target = ws.mover;
    const name = { key: 'again', name: { en: 'again' } };
    const group = await saveGroup(ws.db, seedActor, name, { limits: {} });
    gate.afterRemoval = async () => {
      expect((await accept(target.session, await invite(target.email, [SALES]))).status).toBe(200);
      await setGroupMembers(ws.db, seedActor, group.id, [target.userId]);
    };
    const removed = await call(owner, 'members.remove', { userId: target.userId });
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
    expect(await memberIds()).toContain(target.userId);
    expect((await getMembership(ws.db, target.userId)).groupIds).toEqual([group.id]);
  });

  it('nor do the groups a removal cut short left behind come back with a new invitation', async () => {
    const target = ws.mover;
    const name = { key: 'left', name: { en: 'left' } };
    const group = await saveGroup(ws.db, seedActor, name, { limits: {} });
    await setGroupMembers(ws.db, seedActor, group.id, [target.userId]);
    // The membership has ended when the sign-in store stops answering: roles, units and groups stay.
    gate.afterRemoval = async () => {
      await assign(target, [READER]);
      gate.storeDown = true;
    };
    try {
      const cut = await call(owner, 'members.remove', { userId: target.userId });
      expect(cut.status).toBe(500);
    } finally {
      gate.storeDown = false;
    }
    expect(await memberIds()).not.toContain(target.userId);
    expect((await getMembership(ws.db, target.userId)).groupIds).toEqual([group.id]);
    const id = await invite(target.email, [SALES]);
    expect((await accept(target.session, id)).status).toBe(200);
    expect(await held(target)).toEqual([SALES]);
    expect(await getMembership(ws.db, target.userId)).toMatchObject({ units: [], groupIds: [] });
  });
});
