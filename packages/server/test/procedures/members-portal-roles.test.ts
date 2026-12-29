// T20BS03 (design part 20, 2.10; Q20.20): nobody hands a portal role to a member. `members.setRoles`
// and `members.invite` answer `portal_role` at `roleIds`, judged by the published configuration (never
// by a preview) and again under the lock of role assignments; nothing is written and no email is sent.
// A portal role that sits in `tenant.user_roles` all the same is taken away without any right on it,
// is not given back, and makes nobody a manager or an admin, whatever its stored body says. One
// tenant; the tests run in order.
import type { ConfigObject, DraftOp } from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  discardDraft,
  getDraft,
  publish,
  resetLoaderCaches,
} from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { ROLES_PER_USER_DEFAULT } from '@erp/permissions';
import { createRoleCache, getUserRoleIds, setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { PREVIEW_HEADER } from '../../src/context.ts';
import { delegationOf } from '../../src/delegation.ts';
import { tenantAdmins } from '../../src/tenant-admins.ts';
import { seedPortalUser, signInAs, testApp } from '../../src/testing.ts';
import { callAs } from '../isolation/api.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { unique } from '../request-path/support.ts';
import {
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  objectOf,
  ROLE_IDS,
  type Workspace,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** Runs once, at the next read of the members list: after the first look, before the lock. */
const hook = vi.hoisted(() => ({ beforeLock: null as (() => Promise<void>) | null }));
vi.mock('../../src/auth/index.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/auth/index.ts')>();
  return {
    ...real,
    listMembers: async (...args: Parameters<typeof real.listMembers>) => {
      const next = hook.beforeLock;
      hook.beforeLock = null;
      await next?.();
      return real.listMembers(...args);
    },
  };
});

const CUSTOMER = newId();
const PARTNER = newId();
const LESSER = newId();
const { admin: ADMIN, viewer: VIEWER, sales: SALES } = ROLE_IDS;
const seedActor = { userId: null, staffId: null, requestId: 'members-portal-roles' };
const read = { read: { allow: true } };
const role = (id: string, key: string, body: Record<string, unknown>) =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules: {}, ...body },
  }) as ConfigObject;
/** The draft operation that adds such a role. */
const addRole = (id: string, key: string, body: Record<string, unknown>) => {
  const { rev: _rev, ...object } = role(id, key, body) as unknown as Record<string, unknown>;
  return { op: 'add', object };
};
const customer = { audience: 'portal', rules: { [COMPANY]: read, [DEAL]: read } };

const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let ws: Workspace;
/** Holds `x_lesser`: manages members and reads deals, so does not cover `x_customer`. */
let lesser: Member;
let target: Member;

beforeAll(async () => {
  ws = await crmWorkspace('standard', [
    role(CUSTOMER, 'x_customer', customer),
    role(LESSER, 'x_lesser', { grants: { manageMembers: true }, rules: { [DEAL]: read } }),
  ]);
  lesser = ws.members.limited;
  target = ws.mover;
  await setUserRoles(ws.db, seedActor, lesser.userId, [LESSER]);
}, 120_000);
afterEach(() => {
  hook.beforeLock = null;
});
afterAll(async () => {
  resetLoaderCaches();
  await purgeTenant(ws.tenantId);
});

/** Statements on the rows of the tenant as the migrator, whom no rule of the server binds. */
async function raw(sql: string, params: unknown[]): Promise<Record<string, unknown>[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(sql, [ws.tenantId, ...params]);
    await c.query('commit');
    return rows;
  });
}
const rawRole = (userId: string, roleId: string) =>
  raw(
    `insert into tenant.user_roles (tenant_id, user_id, role_id)
     values ($1::uuid, $2::uuid, $3::uuid)`,
    [userId, roleId],
  );
const held = (m: Member) => getUserRoleIds(ws.db, m.userId);
const writes = async () =>
  Number(
    (
      await raw(
        `select count(*)::int as n from tenant.audit_log
          where tenant_id = $1::uuid and action like any($2::text[])`,
        [['roles.%', 'invitation.%']],
      )
    )[0]?.n,
  );

const call = (m: Member, path: string, input?: unknown, preview = false) =>
  callAs(
    app,
    {
      host: ws.host,
      cookie: m.session.cookie,
      ...(preview ? { headers: { [PREVIEW_HEADER]: 'live' } } : {}),
    },
    path,
    input,
  );
const setRoles = (m: Member, roleIds: string[], preview = false) =>
  call(m, 'members.setRoles', { userId: target.userId, roleIds }, preview);
const issuesOf = (res: { data: unknown }) =>
  (res.data as { data?: { issues?: unknown } }).data?.issues;
const portalRole = { path: 'roleIds', code: 'portal_role' };

/** Both procedures refuse `roleIds` with `issues`; no role, no invitation, no audit row, no email. */
async function bothRefuse(roleIds: string[], issues: unknown[], preview = false): Promise<void> {
  const before = { roles: await held(target), writes: await writes() };
  const since = Date.now();
  const email = `${unique('portal')}@example.test`;
  const set = await setRoles(ws.members.admin, roleIds, preview);
  expect([set.status, issuesOf(set)], JSON.stringify(set.data)).toEqual([422, issues]);
  const invited = await call(ws.members.admin, 'members.invite', { email, roleIds }, preview);
  expect([invited.status, issuesOf(invited)], JSON.stringify(invited.data)).toEqual([422, issues]);
  expect({ roles: await held(target), writes: await writes() }).toEqual(before);
  const listed = await call(ws.members.admin, 'members.list');
  const { invitations } = listed.data as { invitations: { email: string }[] };
  expect(invitations.filter((i) => i.email === email)).toEqual([]);
  expect(await readFakeInboxSince(email, since)).toEqual([]);
}

async function draftOps(ops: unknown[]) {
  const draft = await getDraft(ws.db);
  return applyDraftOps(ws.db, seedActor, { expectedRev: draft?.rev ?? 0, ops: ops as DraftOp[] });
}
async function discard() {
  const draft = await getDraft(ws.db);
  if (draft?.open) await discardDraft(ws.db, seedActor, { expectedRev: draft.rev });
}

describe('members.setRoles and members.invite refuse a portal role', () => {
  it('alone, and once per id beside a member role, an unknown id and too many ids', async () => {
    await bothRefuse([CUSTOMER], [portalRole]);
    await bothRefuse([VIEWER, CUSTOMER, CUSTOMER], [portalRole]);
    await bothRefuse([newId(), CUSTOMER], [{ path: 'roleIds', code: 'unknown_role' }, portalRole]);
    const many = Array.from({ length: ROLES_PER_USER_DEFAULT }, () => newId());
    const res = await setRoles(ws.members.admin, [CUSTOMER, ...many]);
    expect(issuesOf(res)).toEqual([
      ...many.map(() => ({ path: 'roleIds', code: 'unknown_role' })),
      portalRole,
      { path: 'roleIds', code: 'out_of_range' },
    ]);
  });

  it('before the delegation rule: an actor who does not cover it either gets the same answer', async () => {
    const res = await setRoles(lesser, [CUSTOMER, SALES]);
    expect([res.status, issuesOf(res)]).toEqual([422, [portalRole]]);
    const sales = await setRoles(lesser, [VIEWER, SALES]);
    expect(issuesOf(sales)).toEqual([{ path: `roleIds.${SALES}`, code: 'exceeds_own_rights' }]);
  });

  it('in a preview whose draft calls it a member role', async () => {
    // Written to the store itself: `builder.draftApply` refuses it.
    const { audience: _audience, ...members } = customer;
    const body = { name: { en: 'x_customer' }, grants: {}, ...members };
    await draftOps([{ op: 'update', id: CUSTOMER, body }]);
    await bothRefuse([CUSTOMER], [portalRole], true);
    await bothRefuse([VIEWER, CUSTOMER], [portalRole], true);
    await discard();
  });

  it('one published between the check and the lock is still refused', async () => {
    const publishOps = async (ops: unknown[]) => {
      const { baseVersion, rev } = await draftOps(ops);
      await publish(ws.db, seedActor, { baseVersion, expectedRev: rev });
    };
    // At the first look it is a member role; before the lock it is removed and its id published
    // again as a portal role (the only way an id changes its audience, configuration.md §4.4).
    const { audience: _audience, ...members } = customer;
    await publishOps([addRole(PARTNER, 'x_partner', members)]);
    let raced = false;
    hook.beforeLock = async () => {
      await publishOps([{ op: 'remove', id: PARTNER }]);
      await publishOps([addRole(PARTNER, 'x_partner', customer)]);
      raced = true;
    };
    const before = await held(target);
    const res = await setRoles(ws.members.admin, [VIEWER, PARTNER]);
    expect(raced).toBe(true);
    expect([res.status, issuesOf(res)], JSON.stringify(res.data)).toEqual([422, [portalRole]]);
    expect(await held(target)).toEqual(before);
  });
});

describe('a member who has a portal role through a raw row', () => {
  it('the kept rule is that of the published version alone', async () => {
    const id = newId();
    const manages = { grants: { manageMembers: true }, rules: {} };
    const publishOps = async (ops: unknown[]) => {
      const { baseVersion, rev } = await draftOps(ops);
      return (await publish(ws.db, seedActor, { baseVersion, expectedRev: rev })).version;
    };
    const issue = { path: `roleIds.${id}`, code: 'exceeds_own_rights' };
    const given = { before: [], after: [id] };
    const before = await delegationOf(ws.tenantId);
    expect(before.uncovered([ADMIN], given)).toEqual([issue]);
    // An open draft changes nothing, and the rule is not made again while nothing is published.
    const { baseVersion, rev } = await draftOps([addRole(id, 'x_kept', manages)]);
    expect(await delegationOf(ws.tenantId)).toBe(before);
    const added = await publish(ws.db, seedActor, { baseVersion, expectedRev: rev });
    const now = await delegationOf(ws.tenantId);
    expect([now.version, now.managers.includes(id)]).toEqual([added.version, true]);
    expect(now.uncovered([ADMIN], given)).toEqual([]);
    expect(now.uncovered([VIEWER], given)).toEqual([issue]);
    // Narrowed, then removed: the next question is answered by that version.
    await publishOps([{ op: 'update', id, body: { name: { en: 'Kept' }, grants: {}, rules: {} } }]);
    const narrowed = await delegationOf(ws.tenantId);
    expect(narrowed.managers).not.toContain(id);
    expect(narrowed.uncovered([VIEWER], given)).toEqual([]);
    const version = await publishOps([{ op: 'remove', id }]);
    const gone = await delegationOf(ws.tenantId);
    expect(gone.version).toBe(version);
    expect(gone.uncovered([ADMIN], given)).toEqual([issue]);
  });

  it('the kept rule cannot be changed by who holds it', async () => {
    const rule = await delegationOf(ws.tenantId);
    const managers = [...rule.managers];
    const portal = new Set(rule.portalRoles);
    const set = rule.portalRoles as Set<string>;
    const changes: (() => unknown)[] = [
      () => (rule.managers as string[]).push(VIEWER),
      () => (rule.managers as string[]).splice(0),
      () => set.add(VIEWER),
      () => set.delete(CUSTOMER),
      () => set.clear(),
      () => Object.assign(rule, { uncovered: () => [] }),
      () => Object.assign(rule, { managers: [] }),
    ];
    for (const change of changes) expect(change, String(change)).toThrow(TypeError);
    const again = await delegationOf(ws.tenantId);
    expect([again.managers, again.portalRoles]).toEqual([managers, portal]);
  });

  it('two tenants at the same version have each their own rule', async () => {
    const made: { tenantId: string; id: string }[] = [];
    try {
      for (const key of ['x_one', 'x_two']) {
        const { tenantId } = await createTestTenant();
        const id = newId();
        made.push({ tenantId, id });
        await commitVersion(getTenantDb(tenantId), seedActor, {
          source: 'provision',
          expectedVersion: null,
          pins: [],
          doc: { schemaVersion: 1, objects: [role(id, key, { grants: { manageMembers: true } })] },
        });
      }
      const [one, two] = made as [(typeof made)[0], (typeof made)[0]];
      const first = await delegationOf(one.tenantId);
      const second = await delegationOf(two.tenantId);
      expect(second.version).toBe(first.version);
      for (const [rule, own, other] of [
        [first, one.id, two.id],
        [second, two.id, one.id],
        [await delegationOf(one.tenantId), one.id, two.id],
      ] as const) {
        expect(rule.managers).toEqual([own]);
        // The holder of its own role covers it; the other tenant's role is unknown and gives nothing.
        const refused = (actor: string, id: string) =>
          rule.uncovered([actor], { before: [], after: [id] }).map((i) => i.path);
        expect(refused(own, own)).toEqual([]);
        expect(refused(own, other)).toEqual([`roleIds.${other}`]);
        expect(refused(other, own)).toEqual([`roleIds.${own}`]);
      }
    } finally {
      for (const { tenantId } of made) await purgeTenant(tenantId);
    }
  });

  it('loses it by a setRoles of somebody who does not cover it', async () => {
    await rawRole(target.userId, CUSTOMER);
    expect(await held(target)).toEqual([VIEWER, CUSTOMER].sort());
    // Sent back with the rest it is refused, as for anyone.
    expect(issuesOf(await setRoles(lesser, [VIEWER, CUSTOMER]))).toEqual([portalRole]);
    const res = await setRoles(lesser, [VIEWER]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await held(target)).toEqual([VIEWER]);
  });

  it('is not given it back when their removal is refused', async () => {
    const owner = ws.members.admin;
    await rawRole(owner.userId, CUSTOMER);
    await setUserRoles(ws.db, seedActor, ws.members.sales.userId, [ADMIN]);
    // The sign-in library refuses to remove the owner; the roles taken before that come back.
    const res = await call(ws.members.sales, 'members.remove', { userId: owner.userId });
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect(await held(owner)).toEqual([ADMIN]);
    await setUserRoles(ws.db, seedActor, ws.members.sales.userId, [SALES]);
  });
});

describe('`uncovered` for a person of the portal', () => {
  // permissions.md §2.14, `linked`: a link rule follows the read rules of its reader, so the same
  // link rule may show a portal user more than it shows the actor.
  it('a link rule of a portal role is held only by an unconditional rule', async () => {
    const [LINKER, SAME, LINKED] = [newId(), newId(), newId()];
    const via = [{ field: objectOf('field', 'company', DEAL).id }];
    const rules = { [DEAL]: { read: { allow: true, via } } };
    const publishOps = async (ops: unknown[]) => {
      const { baseVersion, rev } = await draftOps(ops);
      await publish(ws.db, seedActor, { baseVersion, expectedRev: rev });
    };
    await publishOps([
      addRole(LINKER, 'x_linker', { rules }),
      addRole(SAME, 'x_same', { rules }),
      addRole(LINKED, 'x_linked', { audience: 'portal', rules }),
    ]);
    const { uncovered } = await delegationOf(ws.tenantId);
    const issue = { path: `roleIds.${LINKED}`, code: 'exceeds_own_rights' };
    const [given, taken] = [
      { before: [], after: [LINKED] },
      { before: [LINKED], after: [] },
    ];
    // The very same rule covers a member role, and not a portal role.
    expect(uncovered([LINKER], { before: [], after: [SAME] })).toEqual([]);
    expect(uncovered([LINKER], given, 'portal')).toEqual([issue]);
    expect(uncovered([LINKER], taken, 'portal')).toEqual([issue]);
    // `x_lesser` reads every deal.
    expect(uncovered([LESSER], given, 'portal')).toEqual([]);
    await publishOps([LINKER, SAME, LINKED].map((id) => ({ op: 'remove', id })));
  });
});

describe('a portal role whose stored body grants manageMembers', () => {
  const [FAKE, TWIN] = [newId(), newId()];
  beforeAll(async () => {
    const grants = { manageMembers: true };
    const view = await draftOps([
      addRole(FAKE, 'x_fake', { audience: 'portal' }),
      addRole(TWIN, 'x_twin', { grants }),
    ]);
    const { version } = await publish(ws.db, seedActor, {
      baseVersion: view.baseVersion,
      expectedRev: view.rev,
    });
    // No check lets such a role through: the stored document is changed as the migrator.
    const rows = await raw(
      `update tenant.config_versions set doc = jsonb_set(doc, '{objects}', (
         select jsonb_agg(case when o->>'id' = $3
                               then jsonb_set(o, '{body,grants}', $4::jsonb) else o end)
           from jsonb_array_elements(doc->'objects') o))
        where tenant_id = $1::uuid and version = $2::int returning version`,
      [version, FAKE, JSON.stringify(grants)],
    );
    expect(rows).toHaveLength(1);
    resetLoaderCaches();
  });

  const adminIds = async () => (await tenantAdmins(ws.tenantId)).map((a) => a.userId);

  it('makes nobody a manager or an admin; a member role with the same grant does', async () => {
    await setUserRoles(ws.db, seedActor, target.userId, []);
    await rawRole(target.userId, FAKE);
    const list = await call(target, 'members.list');
    expect(list.status).toBe(403);
    expect((await setRoles(target, [VIEWER])).status).toBe(403);
    const delegation = await delegationOf(ws.tenantId);
    expect(delegation.portalRoles).toEqual(new Set([CUSTOMER, PARTNER, FAKE]));
    expect(delegation.managers).not.toContain(FAKE);
    expect(delegation.managers).toContain(TWIN);
    expect(await adminIds()).not.toContain(target.userId);

    await setUserRoles(ws.db, seedActor, target.userId, [TWIN]);
    expect((await call(target, 'members.list')).status).toBe(200);
    expect(await adminIds()).toContain(target.userId);
  });

  it('does not count as the last holder of manageMembers', async () => {
    await setUserRoles(ws.db, seedActor, target.userId, []);
    await rawRole(target.userId, FAKE);
    await setUserRoles(ws.db, seedActor, lesser.userId, [VIEWER]);
    const own = { userId: ws.members.admin.userId, roleIds: [VIEWER] };
    const res = await call(ws.members.admin, 'members.setRoles', own);
    expect(issuesOf(res)).toEqual([{ path: 'roleIds', code: 'last_admin' }]);
  });

  it('`uncovered`: the actor is a member, and a role of the other audience is judged as gone', async () => {
    const { uncovered } = await delegationOf(ws.tenantId);
    const issue = (id: string) => ({ path: `roleIds.${id}`, code: 'exceeds_own_rights' });
    const given = { before: [], after: [CUSTOMER] };
    const taken = { before: [CUSTOMER], after: [] };
    // For members a portal role is refused whoever gives it, and free to take away.
    expect(uncovered([ADMIN], given)).toEqual([issue(CUSTOMER)]);
    expect(uncovered([], taken)).toEqual([]);
    // For portal users it is judged by the actor's member roles.
    expect(uncovered([ADMIN], given, 'portal')).toEqual([]);
    expect(uncovered([LESSER], given, 'portal')).toEqual([issue(CUSTOMER)]);
    expect(uncovered([LESSER], taken, 'portal')).toEqual([issue(CUSTOMER)]);
    // The very role among the actor's ids counts for nothing.
    expect(uncovered([CUSTOMER], given, 'portal')).toEqual([issue(CUSTOMER)]);
    // And a member role is not for portal users.
    expect(uncovered([ADMIN], { before: [], after: [VIEWER] }, 'portal')).toEqual([issue(VIEWER)]);
    expect(uncovered([], { before: [VIEWER], after: [] }, 'portal')).toEqual([]);
  });
});

describe('an invitation that names a portal role', () => {
  it('is cancelled when it is accepted: nobody becomes a member with it', async () => {
    const invited = async () => {
      const email = `${unique('guest')}@example.test`;
      const res = await call(ws.members.admin, 'members.invite', { email, roleIds: [VIEWER] });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return { id: (res.data as { id: string }).id, session: await signInAs(email, ws.host) };
    };
    const accept = ({ id, session }: Awaited<ReturnType<typeof invited>>) =>
      app.fetch(
        new Request(`https://${ws.host}/api/auth/organization/accept-invitation`, {
          method: 'POST',
          headers: {
            origin: `https://${ws.host}`,
            cookie: session.cookie as string,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ invitationId: id }),
        }),
      );
    const [bad, good] = [await invited(), await invited()];
    // `members.invite` refuses such a role: the open invitation is changed as the migrator.
    const [row] = await withConn('migrator', 'platform', (c) =>
      c.query('update auth.invitation set role = $2 where id = $1::uuid returning role', [
        bad.id,
        CUSTOMER,
      ]),
    );
    expect(row).toEqual({ role: CUSTOMER });
    expect((await accept(bad)).status).toBe(400);
    expect(await getUserRoleIds(ws.db, bad.session.userId)).toEqual([]);
    const list = async () =>
      (await call(ws.members.admin, 'members.list')).data as {
        members: { userId: string }[];
        invitations: { id: string }[];
      };
    const after = await list();
    expect(after.members.map((m) => m.userId)).not.toContain(bad.session.userId);
    expect(after.invitations.map((i) => i.id)).not.toContain(bad.id);
    // The control: the one left as it was makes a member with its role.
    expect((await accept(good)).status).toBe(200);
    expect(await getUserRoleIds(ws.db, good.session.userId)).toEqual([VIEWER]);
  });
});

describe('access.explain', () => {
  it('names no portal role of a member and knows no portal user', async () => {
    await overrideFeatures(ws.tenantId, { 'access.explain': true });
    // Made after the override: an app keeps a tenant's features for 30 s.
    const fresh = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
    const explain = (userId: string, typeId = DEAL) =>
      callAs(fresh, { host: ws.host, cookie: ws.members.admin.session.cookie }, 'access.explain', {
        userId,
        typeId,
      });
    interface Explained {
      roles: { roleId: string }[];
      total: { actions: { action: string; allow: boolean }[] };
    }
    const seen = async (userId: string) => {
      const res = await explain(userId);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const { roles, total } = res.data as Explained;
      const reads = total.actions.find((x) => x.action === 'read')?.allow;
      return { roles: roles.map((r) => r.roleId), reads };
    };
    await setUserRoles(ws.db, seedActor, target.userId, []);
    await rawRole(target.userId, CUSTOMER);
    expect(await seen(target.userId)).toEqual({ roles: [], reads: false });
    const { portalUserId } = await seedPortalUser({
      tenantId: ws.tenantId,
      email: `${unique('outside')}@example.test`,
      roleIds: [CUSTOMER],
    });
    expect(await explain(portalUserId)).toEqual(await explain(newId()));
    expect((await explain(portalUserId)).status).toBe(404);
    // The control: a member role is named, with what it gives.
    expect(await seen(ws.members.sales.userId)).toEqual({ roles: [SALES], reads: true });
  });
});
