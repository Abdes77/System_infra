// The sign-in rows of a tenant restore (docs/design/part-38.md §2.7, §2.10 point 4, §3.3 `access`;
// TRST1S07). One capture for the whole file (tag `admin-restore-auth`), taken "two minutes ago";
// before it each of A and C gets members (L a member, K an admin, R, D and E members), an old
// invitation and sessions; a user X belongs to A and to B with sessions in both. After it: L
// raised to admin, K lowered to member, R removed, D removed with its account, E removed (and
// named by an excluded-users provider, as an erased person), N added with a session, a new
// invitation; B gets a new member and invitation too, and is never run.
// - A: a dry run (the plan, nothing written), then a real run without `restoreRemovedAccess`;
// - C: a real run with `restoreRemovedAccess`, whose auth phase fails once and is resumed;
// - G: ownership moved to a member added after the point: the preview passes (a start with
//   `restoreRemovedAccess` gives the owner back), a real run without it refuses `no_owner_after`,
//   one with it restores the owner;
// - H: ownership moved likewise, the old owner named by the excluded-users provider: even the
//   preview refuses `no_owner_after`;
// - A again: its `auth` phase repeated with the plan it applied changes nothing.
// Captures and copies are dropped in `afterAll`.
import type { JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { roleRank } from '../../src/auth/tenant-restore.ts';
import { ACCESS_LISTS } from '../../src/restore/access.ts';
import {
  type AdvanceOptions,
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import { registerRestoreExcludedUsers } from '../../src/restore/replay.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const kit = restoreKit('admin-restore-auth');
const HOOK_MS = 120_000;
/** A case that runs a whole dry or real run (a snapshot of copies), under the load of `pnpm verify`. */
const RUN_CASE_MS = 120_000;
const hex = () => newId().replaceAll('-', '').slice(-10);
const REASON = `auth-reason-${hex()} restore sign-in rows`;

type Query = (text: string, params?: readonly unknown[]) => Promise<Record<string, unknown>[]>;
const platform = <T>(fn: (q: Query) => Promise<T>): Promise<T> =>
  withConn('admin', 'platform', (conn) => fn((text, params) => conn.query(text, params ?? [])));

let staff: RestoreStaff;
let a: RestoreTestTenant;
let b: RestoreTestTenant;
let c: RestoreTestTenant;
let g: RestoreTestTenant;
let h: RestoreTestTenant;
let takenAt: Date;
let at: Date;
let offExcluded: () => void = () => {};
/** When set, the excluded-users provider throws (an auth phase that fails). */
let providerThrows = false;

/** The people and rows of one tenant's case (user ids, member ids, invitation ids). */
interface Cast {
  l: string;
  k: string;
  rm: string;
  d: string;
  e: string;
  n: string;
  member: Record<string, string>;
  oldInvitation: string;
  newInvitation: string;
}

const castA = {} as Cast;
const castC = {} as Cast;
let x = '';
let xMemberB = '';
let gNewOwner = '';
let hNewOwner = '';
let bNewMember = '';
let bNewInvitation = '';

// ---- rows ----

async function newUser(q: Query, label: string): Promise<string> {
  const id = newId();
  await q(`insert into auth."user" (id, name, email) values ($1::uuid, $2, $3)`, [
    id,
    `Restore ${label}`,
    `${label}.${hex()}@restore-auth.test`,
  ]);
  return id;
}

async function addMember(
  q: Query,
  tenantId: string,
  userId: string,
  role: string,
): Promise<string> {
  const id = newId();
  await q(
    `insert into auth.member (id, organization_id, user_id, role, created_at)
     values ($1::uuid, $2::uuid, $3::uuid, $4, now())`,
    [id, tenantId, userId, role],
  );
  return id;
}

async function addInvitation(
  q: Query,
  tenantId: string,
  inviter: string,
  createdAt: Date,
): Promise<string> {
  const id = newId();
  await q(
    `insert into auth.invitation (id, organization_id, email, role, status, expires_at, created_at,
                                  inviter_id)
     values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '2 days',
             $4::timestamptz, $5::uuid)`,
    [id, tenantId, `invitee.${hex()}@restore-auth.test`, createdAt.toISOString(), inviter],
  );
  return id;
}

async function addSession(
  q: Query,
  userId: string,
  where: { tenantId?: string; activeOrganizationId?: string },
): Promise<void> {
  await q(
    `insert into auth.session (id, expires_at, token, updated_at, user_id, tenant_id,
                               active_organization_id)
     values ($1::uuid, now() + interval '1 day', $2, now(), $3::uuid, $4::uuid, $5::uuid)`,
    [newId(), `tok-${newId()}`, userId, where.tenantId ?? null, where.activeOrganizationId ?? null],
  );
}

/** Before the capture: L member, K admin, R, D and E members, an old invitation, a session. */
async function castBefore(q: Query, t: RestoreTestTenant, cast: Cast): Promise<void> {
  cast.member = {};
  for (const [name, role] of [
    ['l', 'member'],
    ['k', 'admin'],
    ['rm', 'member'],
    ['d', 'member'],
    ['e', 'member'],
  ] as const) {
    cast[name] = await newUser(q, name);
    cast.member[name] = await addMember(q, t.tenantId, cast[name], role);
  }
  cast.oldInvitation = await addInvitation(
    q,
    t.tenantId,
    t.ownerId,
    new Date(Date.now() - 10 * 60_000),
  );
  await addSession(q, t.ownerId, { tenantId: t.tenantId });
}

/** After the capture: the changes the restore point undoes (or must not undo). */
async function castAfter(q: Query, t: RestoreTestTenant, cast: Cast): Promise<void> {
  const set = (name: string, role: string) =>
    q('update auth.member set role = $2 where id = $1::uuid', [cast.member[name], role]);
  const remove = (name: string) =>
    q('delete from auth.member where id = $1::uuid', [cast.member[name]]);
  await set('l', 'admin');
  await set('k', 'member');
  await remove('rm');
  await remove('d');
  await q('delete from auth."user" where id = $1::uuid', [cast.d]);
  await remove('e');
  cast.n = await newUser(q, 'n');
  cast.member.n = await addMember(q, t.tenantId, cast.n, 'member');
  await addSession(q, cast.n, { tenantId: t.tenantId });
  cast.newInvitation = await addInvitation(q, t.tenantId, t.ownerId, new Date());
}

/** Every sign-in row naming the tenant, and the user and account rows of `users`. */
async function authState(
  tenantId: string,
  users: readonly string[] = [],
): Promise<Map<string, string>> {
  return platform(async (q) => {
    const out = new Map<string, string>();
    const read = async (name: string, where: string, param: unknown) => {
      const rows = await q(
        `select t.id::text as id, t.xmin::text as xmin, md5(t::text) as h
           from auth.${name} t where ${where}`,
        [param],
      );
      for (const r of rows) out.set(`${name}:${r.id}`, `${r.xmin}:${r.h}`);
    };
    await read('organization', 't.id = $1::uuid', tenantId);
    await read('member', 't.organization_id = $1::uuid', tenantId);
    await read('invitation', 't.organization_id = $1::uuid', tenantId);
    await read(
      'session',
      't.tenant_id = $1::uuid or t.active_organization_id = $1::uuid',
      tenantId,
    );
    await read('subscription', 't.reference_id = $1::uuid', tenantId);
    await read('"user"', 't.id = any($1::uuid[])', [...users]);
    await read('account', 't.user_id = any($1::uuid[])', [...users]);
    return out;
  });
}

/** The tenant's members: user id to role. */
async function membersOf(tenantId: string): Promise<Record<string, string>> {
  const rows = await platform((q) =>
    q('select user_id::text as user_id, role from auth.member where organization_id = $1::uuid', [
      tenantId,
    ]),
  );
  return Object.fromEntries(rows.map((r) => [String(r.user_id), String(r.role)]));
}

async function invitationsOf(tenantId: string): Promise<string[]> {
  const rows = await platform((q) =>
    q('select id::text as id from auth.invitation where organization_id = $1::uuid', [tenantId]),
  );
  return rows.map((r) => String(r.id)).sort();
}

async function sessionsOf(
  tenantId: string,
): Promise<{ userId: string; tenantId: string | null; active: string | null }[]> {
  const rows = await platform((q) =>
    q(
      `select user_id::text as user_id, tenant_id::text as tenant_id,
              active_organization_id::text as active
         from auth.session where tenant_id = $1::uuid or active_organization_id = $1::uuid`,
      [tenantId],
    ),
  );
  return rows.map((r) => ({
    userId: String(r.user_id),
    tenantId: r.tenant_id === null ? null : String(r.tenant_id),
    active: r.active === null ? null : String(r.active),
  }));
}

// ---- the engine ----

let ahead = 0;
/** A clock past every lease written so far: each call is a new worker after the last stopped. */
const later = (): (() => Date) => {
  ahead += 61_000;
  const offset = ahead;
  return () => new Date(Date.now() + offset);
};

const engine = (extra: Partial<AdvanceOptions> = {}): AdvanceOptions => ({
  leaseOwner: newId(),
  now: later(),
  source: kit.source,
  objectStore: null,
  ...extra,
});

async function runToEnd(runId: string): Promise<RestoreRun> {
  for (let i = 0; i < 20; i++) {
    const res = await advanceRun(runId, engine({ budgetMs: 20_000 }));
    if (res.done) break;
  }
  return (await loadRestoreRun(runId)) as RestoreRun;
}

async function preview(t: RestoreTestTenant): Promise<RestoreRun> {
  const { runId } = await requestRun(
    { tenantId: t.tenantId, at: at.toISOString(), reason: REASON },
    staff.actor(),
    { source: kit.source },
  );
  return runToEnd(runId);
}

async function realRun(t: RestoreTestTenant, restoreRemovedAccess: boolean): Promise<string> {
  const done = await preview(t);
  expect([done.state, done.errorCode]).toEqual(['done', null]);
  const { runId } = await requestRun(
    { previewRunId: done.id, confirmSubdomain: t.subdomain, restoreRemovedAccess },
    staff.actor(),
    { source: kit.source },
  );
  return runId;
}

const lists = (run: RestoreRun): JsonObject => {
  const access = run.report.access as JsonObject;
  return Object.fromEntries(ACCESS_LISTS.map((name) => [name, access[name] ?? null])) as JsonObject;
};
const sort = (ids: string[]) => [...ids].sort();

beforeAll(async () => {
  // The staff member and the tenants are independent of each other: made side by side.
  [staff, a, b, c, g, h] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('a'),
    seedRestoreTenant('b'),
    seedRestoreTenant('c'),
    seedRestoreTenant('g'),
    seedRestoreTenant('h'),
  ]);
  takenAt = new Date(Date.now() - 120_000);
  at = new Date(takenAt.getTime() + 30_000);

  await platform(async (q) => {
    await castBefore(q, a, castA);
    await castBefore(q, c, castC);
    // X in A (a member) and in B (an admin), with a session of each.
    x = await newUser(q, 'x');
    await addMember(q, a.tenantId, x, 'member');
    xMemberB = await addMember(q, b.tenantId, x, 'admin');
    await addSession(q, x, { activeOrganizationId: a.tenantId });
    await addSession(q, x, { tenantId: b.tenantId, activeOrganizationId: b.tenantId });
    await addSession(q, b.ownerId, { tenantId: b.tenantId });
  });

  await kit.capture(takenAt);

  await platform(async (q) => {
    await castAfter(q, a, castA);
    await castAfter(q, c, castC);
    // B moves on too, and is never run.
    bNewMember = await newUser(q, 'bn');
    await addMember(q, b.tenantId, bNewMember, 'member');
    bNewInvitation = await addInvitation(q, b.tenantId, b.ownerId, new Date());
    await addSession(q, x, { tenantId: b.tenantId });
    // G: ownership moved to a member added after the point.
    gNewOwner = await newUser(q, 'go');
    await addMember(q, g.tenantId, gNewOwner, 'owner');
    await q(
      `update auth.member set role = 'admin' where organization_id = $1::uuid and user_id = $2::uuid`,
      [g.tenantId, g.ownerId],
    );
    // H: the same, and its old owner is then an erased person (excluded below).
    hNewOwner = await newUser(q, 'ho');
    await addMember(q, h.tenantId, hNewOwner, 'owner');
    await q(
      `update auth.member set role = 'admin' where organization_id = $1::uuid and user_id = $2::uuid`,
      [h.tenantId, h.ownerId],
    );
  });

  // E is an erased person in A and in C.
  offExcluded = registerRestoreExcludedUsers(async (ctx) => {
    if (providerThrows) throw new Error('excluded users unavailable');
    if (ctx.tenantId === a.tenantId) return [castA.e];
    if (ctx.tenantId === c.tenantId) return [castC.e.toUpperCase()];
    if (ctx.tenantId === h.tenantId) return [h.ownerId];
    return [];
  });
}, HOOK_MS);

afterAll(async () => {
  offExcluded();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('the role order', () => {
  it('ranks owner over admin over member, a list by its highest part, unknown lowest', () => {
    expect(roleRank('owner')).toBeGreaterThan(roleRank('admin'));
    expect(roleRank('admin')).toBeGreaterThan(roleRank('member'));
    expect(roleRank('member')).toBeGreaterThan(roleRank('viewer'));
    expect(roleRank('admin,member')).toBe(roleRank('admin'));
    expect(roleRank('member, owner')).toBe(roleRank('owner'));
    expect(roleRank('')).toBe(0);
    expect(roleRank(null)).toBe(0);
  });
});

describe('A: a dry run, then a real run without restoreRemovedAccess', () => {
  let bBefore: Map<string, string>;
  let dryLists: JsonObject;
  let run: RestoreRun;
  const expected = (): JsonObject => ({
    membersRemoved: [castA.n],
    membersNotRestored: sort([castA.rm, castA.d, castA.e]),
    // Not RM, who only left; ids only, as everywhere in the report.
    membersGone: sort([castA.d, castA.e]),
    membersRestored: [],
    rolesLowered: [castA.l],
    rolesRaised: [],
    rolesKeptLive: [castA.k],
    invitationsRemoved: [castA.newInvitation],
    sessionsEnded: sort([a.ownerId, x, castA.n]),
  });

  it(
    'the dry run lists the plan and changes no sign-in row',
    async () => {
      bBefore = await authState(b.tenantId, [x, b.ownerId, bNewMember]);
      const aBefore = await authState(a.tenantId, [x, a.ownerId]);
      const dry = await preview(a);
      expect([dry.state, dry.errorCode]).toEqual(['done', null]);
      dryLists = lists(dry);
      expect(dryLists).toEqual(expected());
      expect(JSON.stringify(dry.report)).not.toContain('@');
      expect(await authState(a.tenantId, [x, a.ownerId])).toEqual(aBefore);
    },
    RUN_CASE_MS,
  );

  it(
    'the real run goes through the auth phase to done',
    async () => {
      const runId = await realRun(a, false);
      run = await runToEnd(runId);
      expect([run.state, run.errorCode]).toEqual(['done', null]);
      expect(Number((run.report.durations as JsonObject).auth)).toBeGreaterThanOrEqual(0);
      expect(typeof (run.report.access as JsonObject).appliedAt).toBe('string');
    },
    RUN_CASE_MS,
  );

  it('removes the member added after the point', async () => {
    expect((await membersOf(a.tenantId))[castA.n]).toBeUndefined();
  });

  it('gives a member whose role was raised after the point the lower role of the snapshot', async () => {
    expect((await membersOf(a.tenantId))[castA.l]).toBe('member');
  });

  it('keeps a role lowered after the point (the higher role of the snapshot is not given back)', async () => {
    expect((await membersOf(a.tenantId))[castA.k]).toBe('member');
  });

  it('does not add back a member removed after the point', async () => {
    expect((await membersOf(a.tenantId))[castA.rm]).toBeUndefined();
  });

  it('keeps the owner and the member of A and B', async () => {
    const members = await membersOf(a.tenantId);
    expect(members[a.ownerId]).toBe('owner');
    expect(members[x]).toBe('member');
    expect(Object.keys(members).sort()).toEqual(sort([a.ownerId, x, castA.l, castA.k]));
  });

  it('deletes the invitation created after the point and keeps the older one', async () => {
    expect(await invitationsOf(a.tenantId)).toEqual([castA.oldInvitation]);
  });

  it('ends every session of A, whether by tenant or by active organization', async () => {
    expect(await sessionsOf(a.tenantId)).toEqual([]);
  });

  it('keeps X in B with its sessions, and every sign-in row naming B unchanged', async () => {
    expect((await membersOf(b.tenantId))[x]).toBe('admin');
    expect(await authState(b.tenantId, [x, b.ownerId, bNewMember])).toEqual(bBefore);
    expect(bBefore.has(`member:${xMemberB}`)).toBe(true);
    expect(bBefore.has(`invitation:${bNewInvitation}`)).toBe(true);
    const xSessions = (await sessionsOf(b.tenantId)).filter((s) => s.userId === x);
    expect(xSessions).toHaveLength(2);
  });

  it('reports what the run did, as the dry run said', () => {
    expect(lists(run)).toEqual(expected());
    expect(lists(run)).toEqual(dryLists);
  });

  it(
    'a repeated auth phase with the plan it applied changes nothing',
    async () => {
      const aBefore = await authState(a.tenantId, [x, a.ownerId]);
      const bAgain = await authState(b.tenantId, [x, b.ownerId, bNewMember]);
      // A stop after the auth phase's commit, before the run row was written: the run is back in
      // `auth` with the plan it saved.
      const plan = {
        remove: [{ id: castA.member.n, userId: castA.n }],
        setRole: [{ id: castA.member.l, userId: castA.l, from: 'admin', to: 'member' }],
        add: [],
        invitations: [castA.newInvitation],
        notRestored: sort([castA.rm, castA.d, castA.e]),
        gone: sort([castA.d, castA.e]),
        keptLive: [castA.k],
        sessionUsers: sort([a.ownerId, x, castA.n]),
        ownerAfter: true,
      };
      await platform((q) =>
        q(
          `update platform.tenant_restore_runs
            set state = 'auth', phase_cursor = $2::text::jsonb, finished_at = null,
                lease_owner = null, lease_until = null
          where id = $1::uuid`,
          [run.id, JSON.stringify({ plan })],
        ),
      );
      const again = await runToEnd(run.id);
      expect([again.state, again.errorCode]).toEqual(['done', null]);
      expect(await authState(a.tenantId, [x, a.ownerId])).toEqual(aBefore);
      expect(await authState(b.tenantId, [x, b.ownerId, bNewMember])).toEqual(bAgain);
      expect(lists(again)).toEqual(lists(run));
      expect((again.report.access as JsonObject).appliedAt).toBe(
        (run.report.access as JsonObject).appliedAt,
      );
      // A plan saved before `membersGone` existed, its report not written yet: the list is left out
      // (not known), it is not empty.
      const { gone: _gone, ...older } = plan;
      await platform((q) =>
        q(
          `update platform.tenant_restore_runs
              set state = 'auth', phase_cursor = $2::text::jsonb, finished_at = null,
                  lease_owner = null, lease_until = null, report = report - 'access'
            where id = $1::uuid`,
          [run.id, JSON.stringify({ plan: older })],
        ),
      );
      const old = await runToEnd(run.id);
      expect(lists(old)).toMatchObject({
        membersNotRestored: plan.notRestored,
        membersGone: null,
      });
    },
    RUN_CASE_MS,
  );
});

describe('C: a real run with restoreRemovedAccess', () => {
  let run: RestoreRun;

  it(
    'stays in auth when the auth phase fails, and the next call finishes it',
    async () => {
      const runId = await realRun(c, true);
      for (let i = 0; i < 400; i++) {
        const now = (await loadRestoreRun(runId)) as RestoreRun;
        if (now.state === 'swapping') break;
        expect(['done', 'failed', 'cancelled']).not.toContain(now.state);
        await advanceRun(runId, engine({ budgetMs: 0 }));
      }
      providerThrows = true;
      try {
        await expect(advanceRun(runId, engine({ budgetMs: 0 }))).rejects.toThrow();
      } finally {
        providerThrows = false;
      }
      const stopped = (await loadRestoreRun(runId)) as RestoreRun;
      expect([stopped.state, stopped.errorCode]).toEqual(['auth', null]);
      expect((await membersOf(c.tenantId))[castC.n]).toBe('member');
      run = await runToEnd(runId);
      expect([run.state, run.errorCode]).toEqual(['done', null]);
    },
    RUN_CASE_MS,
  );

  it('adds back the member removed after the point, and the higher role of the snapshot', async () => {
    const members = await membersOf(c.tenantId);
    expect(members[castC.rm]).toBe('member');
    expect(members[castC.k]).toBe('admin');
    expect(members[castC.l]).toBe('member');
    expect(members[castC.n]).toBeUndefined();
  });

  it('never adds back a deleted account', async () => {
    expect((await membersOf(c.tenantId))[castC.d]).toBeUndefined();
  });

  it('never adds back an excluded user', async () => {
    expect((await membersOf(c.tenantId))[castC.e]).toBeUndefined();
    expect((await membersOf(a.tenantId))[castA.e]).toBeUndefined();
  });

  it('reports what it did', async () => {
    expect(lists(run)).toEqual({
      membersRemoved: [castC.n],
      membersNotRestored: sort([castC.d, castC.e]),
      membersGone: sort([castC.d, castC.e]),
      membersRestored: [castC.rm],
      rolesLowered: [castC.l],
      rolesRaised: [castC.k],
      rolesKeptLive: [],
      invitationsRemoved: [castC.newInvitation],
      sessionsEnded: sort([c.ownerId, castC.n]),
    });
    expect(await invitationsOf(c.tenantId)).toEqual([castC.oldInvitation]);
    expect(await sessionsOf(c.tenantId)).toEqual([]);
  });
});

describe('the guard no_owner_after', () => {
  it(
    'refuses a real run that would leave the tenant without an owner, and changes nothing',
    async () => {
      const before = await authState(g.tenantId, [g.ownerId, gNewOwner]);
      // The preview passes: a start with restoreRemovedAccess gives the old owner its role back.
      const done = await preview(g);
      expect([done.state, done.errorCode]).toEqual(['done', null]);
      const { runId } = await requestRun(
        { previewRunId: done.id, confirmSubdomain: g.subdomain, restoreRemovedAccess: false },
        staff.actor(),
        { source: kit.source },
      );
      const run = await runToEnd(runId);
      expect([run.state, run.errorCode]).toEqual(['failed', 'no_owner_after']);
      expect(run.report.refusals).toEqual(['no_owner_after']);
      expect(await authState(g.tenantId, [g.ownerId, gNewOwner])).toEqual(before);

      // The same preview started with restoreRemovedAccess: the old owner is the owner again.
      const again = await requestRun(
        { previewRunId: done.id, confirmSubdomain: g.subdomain, restoreRemovedAccess: true },
        staff.actor(),
        { source: kit.source },
      );
      const restored = await runToEnd(again.runId);
      expect([restored.state, restored.errorCode]).toEqual(['done', null]);
      const members = await membersOf(g.tenantId);
      expect(members[g.ownerId]).toBe('owner');
      expect(members[gNewOwner]).toBeUndefined();
    },
    RUN_CASE_MS,
  );

  it(
    'refuses already in the preview when no start can leave an owner (the old owner is erased)',
    async () => {
      const before = await authState(h.tenantId, [h.ownerId, hNewOwner]);
      const run = await preview(h);
      expect([run.state, run.errorCode]).toEqual(['failed', 'no_owner_after']);
      expect(run.report.refusals).toEqual(['no_owner_after']);
      expect(await authState(h.tenantId, [h.ownerId, hNewOwner])).toEqual(before);
    },
    RUN_CASE_MS,
  );
});
