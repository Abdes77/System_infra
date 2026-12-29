// The sign-in rows of one tenant after a restore (docs/design/part-38.md §2.7, §2.10 point 4,
// §3.3 `access`; TRST1S07). The restore engine (`packages/server-admin/src/restore/access.ts`)
// plans and applies through these functions; only this folder names the `auth` tables.
//
// Access follows the restore point only where that narrows it:
// - members added after the point (live, not in the snapshot) are removed;
// - a member whose role is lower in the snapshot gets the snapshot's role;
// - members removed after the point, and members whose live role is lower than the snapshot's,
//   keep the live state unless the run has `restoreRemovedAccess` (then the snapshot's membership
//   is taken as it is);
// - never re-added or raised, whatever the options: a user whose account no longer exists live,
//   and every excluded user (erased persons, design 2.10);
// - invitations of the tenant made after the point are deleted, older ones stay as they are; one
//   that is not in the snapshot was made after it, whatever its time says (it is given before the
//   commit; docs/DECISIONS.md KR3-9);
// - every session of the tenant (`tenant_id` or `active_organization_id`) is deleted.
// `auth.organization`, `auth.subscription`, `auth.user`, `auth.account` and `auth.verification`
// are never written. Every statement that writes names the tenant's organization id in its
// `where` clause (or as the value it inserts), so a user who also belongs to another tenant keeps
// that membership and its sessions.
//
// Role order (docs/DECISIONS.md, TRST1S07): `owner` > `admin` > `member`; a comma-separated role
// counts as its highest part; an unknown role ranks lowest.
//
// The plan is made from the memberships and invitations of the snapshot (`TenantAccessPoint`), which
// the run keeps from before its swap: after the swap nothing of the snapshot is needed any more. It
// is applied as it is made, inside one transaction (`applyAccessPoint`), so somebody who joined
// meanwhile is seen, and nobody gets back what was not shown before the start (`giveBack`).
import type { SqlRunner } from '@erp/db';
import { lockTenant } from '../tenant-lock.ts';

/** The rank of each known role; anything else ranks 0. */
const RANKS: Readonly<Record<string, number>> = Object.freeze({ owner: 3, admin: 2, member: 1 });
/** The rank of the role `owner`. */
const OWNER_RANK = 3;

/** The rank of a role: its highest comma-separated part; unknown parts rank lowest (0). */
export function roleRank(role: string | null | undefined): number {
  if (typeof role !== 'string') return 0;
  let rank = 0;
  for (const part of role.split(',')) {
    const r = RANKS[part.trim().toLowerCase()] ?? 0;
    if (r > rank) rank = r;
  }
  return rank;
}

/** A membership as the plan holds it. */
export interface AccessMember {
  id: string;
  userId: string;
  role: string;
  /** ISO time. */
  createdAt: string;
}

/** A role set to the snapshot's: `from` is the live role the change expects. */
export interface AccessRoleChange {
  id: string;
  userId: string;
  from: string;
  to: string;
}

/** What the restore does to the tenant's sign-in rows; ids only, saved in the run's cursor. */
export interface TenantAccessPlan {
  /** Live memberships not in the snapshot: removed. */
  remove: { id: string; userId: string }[];
  /** Roles set to the snapshot's (lowered; raised only with `restoreRemovedAccess`). */
  setRole: AccessRoleChange[];
  /** Snapshot memberships added back (only with `restoreRemovedAccess`). */
  add: AccessMember[];
  /** Ids of the tenant's invitations made after the restore point: deleted. */
  invitations: string[];
  /** User ids of snapshot members that are not live and are not added back. */
  notRestored: string[];
  /**
   * Those of `notRestored` that no option adds back: the account is gone, or the user excluded.
   * Not there in a plan saved before the list existed: not known.
   */
  gone?: string[];
  /** User ids whose live role is lower than the snapshot's and is kept. */
  keptLive: string[];
  /** User ids holding a session of the tenant when the plan was made. */
  sessionUsers: string[];
  /** Whether a member of role `owner` is left once the plan is applied. */
  ownerAfter: boolean;
  /**
   * User ids of owners the plan leaves as they are although the snapshot does not have them as
   * owners, because nobody else would be one (only with `keepAnOwner`).
   */
  ownersKept?: string[];
}

/** The tenant's sign-in rows of the snapshot a plan is made from. */
export interface TenantAccessPoint {
  members: AccessMember[];
  /** Ids of the invitations the snapshot holds. */
  invitations: string[];
}

/** What the plan is made from. */
export interface TenantAccessInput {
  tenantId: string;
  /** The restore point. */
  at: Date;
  /** The live platform database (admin role). */
  live: SqlRunner;
  /** The platform database in the snapshot (`snapshotPlatformDb`). */
  snapshot: SqlRunner;
  restoreRemovedAccess: boolean;
  /** User ids never added back (lower case). */
  excludedUsers: ReadonlySet<string>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function checkTenant(fn: string, tenantId: string): void {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) {
    throw new TypeError(`${fn}: the tenant id must be a UUID`);
  }
}

const iso = (value: unknown): string => new Date(value as string | Date).toISOString();

/** The tenant's memberships in one database, by user id (lower case). */
async function membersOf(db: SqlRunner, tenantId: string): Promise<Map<string, AccessMember>> {
  const rows = await db.query(
    `select m.id::text as id, m.user_id::text as user_id, m.role, m.created_at
       from auth.member m
      where m.organization_id = $1::uuid
      order by m.user_id`,
    [tenantId],
  );
  const out = new Map<string, AccessMember>();
  for (const r of rows) {
    const userId = String(r.user_id).toLowerCase();
    out.set(userId, {
      id: String(r.id).toLowerCase(),
      userId,
      role: String(r.role),
      createdAt: iso(r.created_at),
    });
  }
  return out;
}

const sorted = (values: Iterable<string>): string[] => [...new Set(values)].sort();

/** The tenant's memberships and invitations in the snapshot. */
export async function readAccessPoint(
  snapshot: SqlRunner,
  tenantId: string,
): Promise<TenantAccessPoint> {
  checkTenant('readAccessPoint', tenantId);
  const members = [...(await membersOf(snapshot, tenantId)).values()];
  const known = await snapshot.query(
    'select i.id::text as id from auth.invitation i where i.organization_id = $1::uuid',
    [tenantId],
  );
  return { members, invitations: known.map((r) => String(r.id)) };
}

/**
 * What a plan gives back to a person, one text each: `member:<user>:<role>` for a membership added
 * again, `raise:<user>:<role now>:<role then>` for a role raised again. The preview shows these, and
 * only what it showed is given back.
 */
export function givenBack(plan: Pick<TenantAccessPlan, 'add' | 'setRole'>): string[] {
  return sorted([
    ...plan.add.map((m) => `member:${m.userId}:${m.role}`),
    ...plan.setRole
      .filter((c) => roleRank(c.to) > roleRank(c.from))
      .map((c) => `raise:${c.userId}:${c.from}:${c.to}`),
  ]);
}

/** What `planFromPoint` is made from. */
export interface PointAccessInput extends Omit<TenantAccessInput, 'snapshot'> {
  point: TenantAccessPoint;
  /** Only these (`givenBack`) are given back; everything the options allow when absent. */
  giveBack?: ReadonlySet<string>;
  /** Leaves the owners of now as they are when the plan would leave none. */
  keepAnOwner?: boolean;
}

/**
 * The plan of the tenant's sign-in rows: reads the memberships live and in the snapshot, the
 * accounts of the snapshot's members that are gone, the invitations created after the point and
 * the users holding a session of the tenant. Writes nothing.
 */
export async function planTenantAccess(input: TenantAccessInput): Promise<TenantAccessPlan> {
  const { snapshot, ...rest } = input;
  return planFromPoint({ ...rest, point: await readAccessPoint(snapshot, input.tenantId) });
}

/** `planTenantAccess` from the snapshot's rows as they were kept. */
export async function planFromPoint(input: PointAccessInput): Promise<TenantAccessPlan> {
  const { tenantId, at, live, point, restoreRemovedAccess, excludedUsers, giveBack } = input;
  checkTenant('planFromPoint', tenantId);
  const allowed = (entry: string) => giveBack === undefined || giveBack.has(entry);
  const liveMembers = await membersOf(live, tenantId);
  const snapMembers = new Map(point.members.map((m) => [m.userId, m]));

  // The accounts of the snapshot's members that are not live members and still exist live.
  const missing = [...snapMembers.keys()].filter((u) => !liveMembers.has(u));
  const existing = new Set<string>();
  if (missing.length > 0) {
    const rows = await live.query(
      `select u.id::text as id from auth."user" u where u.id = any($1::uuid[])`,
      [missing],
    );
    for (const r of rows) existing.add(String(r.id).toLowerCase());
  }

  const gone: string[] = [];
  const plan: TenantAccessPlan = {
    remove: [],
    setRole: [],
    add: [],
    invitations: [],
    notRestored: [],
    keptLive: [],
    sessionUsers: [],
    ownerAfter: false,
  };
  const after = new Map<string, string>();
  for (const [userId, member] of liveMembers) {
    const then = snapMembers.get(userId);
    if (!then) {
      plan.remove.push({ id: member.id, userId });
      continue;
    }
    const liveRank = roleRank(member.role);
    const snapRank = roleRank(then.role);
    let role = member.role;
    if (snapRank < liveRank) {
      plan.setRole.push({ id: member.id, userId, from: member.role, to: then.role });
      role = then.role;
    } else if (snapRank > liveRank) {
      if (
        restoreRemovedAccess &&
        !excludedUsers.has(userId) &&
        allowed(`raise:${userId}:${member.role}:${then.role}`)
      ) {
        plan.setRole.push({ id: member.id, userId, from: member.role, to: then.role });
        role = then.role;
      } else {
        plan.keptLive.push(userId);
      }
    }
    after.set(userId, role);
  }
  for (const [userId, member] of snapMembers) {
    if (liveMembers.has(userId)) continue;
    if (
      restoreRemovedAccess &&
      existing.has(userId) &&
      !excludedUsers.has(userId) &&
      allowed(`member:${userId}:${member.role}`)
    ) {
      plan.add.push(member);
      after.set(userId, member.role);
    } else {
      plan.notRestored.push(userId);
      if (!existing.has(userId) || excludedUsers.has(userId)) gone.push(userId);
    }
  }

  const invitations = await live.query(
    `select i.id::text as id from auth.invitation i
      where i.organization_id = $1::uuid
        and (i.created_at > $2::timestamptz or i.id <> all($3::uuid[]))
      order by i.id`,
    [tenantId, at.toISOString(), point.invitations],
  );
  plan.invitations = invitations.map((r) => String(r.id).toLowerCase());

  const sessions = await live.query(
    `select distinct s.user_id::text as user_id from auth.session s
      where s.tenant_id = $1::uuid or s.active_organization_id = $1::uuid`,
    [tenantId],
  );
  plan.sessionUsers = sorted(sessions.map((r) => String(r.user_id).toLowerCase()));
  plan.notRestored = sorted(plan.notRestored);
  plan.gone = sorted(gone);
  plan.keptLive = sorted(plan.keptLive);
  plan.ownerAfter = [...after.values()].some((role) => roleRank(role) === OWNER_RANK);
  if (!plan.ownerAfter && input.keepAnOwner === true) {
    const owners = new Set(
      [...liveMembers.values()].filter((m) => roleRank(m.role) === OWNER_RANK).map((m) => m.userId),
    );
    if (owners.size > 0) {
      plan.remove = plan.remove.filter((m) => !owners.has(m.userId));
      plan.setRole = plan.setRole.filter((c) => !owners.has(c.userId));
      plan.ownersKept = sorted(owners);
      plan.ownerAfter = true;
    }
  }
  return plan;
}

/** What applying a plan changed (user ids, invitation ids). */
export interface AppliedTenantAccess {
  membersRemoved: string[];
  rolesChanged: string[];
  membersAdded: string[];
  invitationsRemoved: string[];
  sessionsEnded: string[];
}

const column = <T>(items: readonly T[], pick: (item: T) => string): string[] => items.map(pick);
const userIds = (rows: Record<string, unknown>[]): string[] =>
  sorted(rows.map((r) => String(r.user_id).toLowerCase()));

/**
 * Applies a plan to the live sign-in rows of the tenant in one transaction of the admin role.
 * Repeatable: each change applies only while the row is still as the plan found it (a member
 * removed by id, a role set where it still has the role the plan saw, a membership added only
 * when its account exists and the user is not a member, an invitation removed
 * by id, and only the tenant's own), and the tenant's sessions are deleted whatever their number. A second
 * call with the same plan changes nothing.
 */
export async function applyTenantAccess(
  db: { transaction<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> },
  tenantId: string,
  plan: TenantAccessPlan,
): Promise<AppliedTenantAccess> {
  checkTenant('applyTenantAccess', tenantId);
  return db.transaction(async (tx) => {
    await lockAccess(tx, tenantId);
    return writePlan(tx, tenantId, plan);
  });
}

/**
 * The locks of a change of the tenant's sign-in rows: the tenant's row first, as every staff
 * transaction (`../tenant-lock.ts`), so the deletion of the tenant never waits for this one in a
 * ring; then the organization's row, which holds off new members and invitations, and the
 * memberships.
 */
async function lockAccess(tx: SqlRunner, tenantId: string): Promise<void> {
  await lockTenant(tx, tenantId);
  await tx.query('select 1 from auth.organization o where o.id = $1::uuid for update', [tenantId]);
  await tx.query(
    'select 1 from auth.member m where m.organization_id = $1::uuid order by m.id for update',
    [tenantId],
  );
}

/**
 * Makes the plan of the sign-in rows as they are now and applies it, in one transaction. With
 * `keepAnOwner`, so the tenant always has an owner after it when it has one now.
 */
export async function applyAccessPoint(
  db: { transaction<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> },
  input: Omit<PointAccessInput, 'live' | 'keepAnOwner'>,
): Promise<{ plan: TenantAccessPlan; done: AppliedTenantAccess }> {
  checkTenant('applyAccessPoint', input.tenantId);
  return db.transaction(async (tx) => {
    await lockAccess(tx, input.tenantId);
    const plan = await planFromPoint({ ...input, live: tx, keepAnOwner: true });
    return { plan, done: await writePlan(tx, input.tenantId, plan) };
  });
}

async function writePlan(
  tx: SqlRunner,
  tenantId: string,
  plan: TenantAccessPlan,
): Promise<AppliedTenantAccess> {
  const removed = await tx.query(
    `delete from auth.member m
        where m.organization_id = $1::uuid and m.id = any($2::uuid[])
       returning m.user_id::text as user_id`,
    [tenantId, column(plan.remove, (m) => m.id)],
  );
  const changed = await tx.query(
    `update auth.member m set role = v.role_to
         from unnest($2::uuid[], $3::text[], $4::text[]) as v(id, role_from, role_to)
        where m.organization_id = $1::uuid and m.id = v.id and m.role = v.role_from
       returning m.user_id::text as user_id`,
    [
      tenantId,
      column(plan.setRole, (c) => c.id),
      column(plan.setRole, (c) => c.from),
      column(plan.setRole, (c) => c.to),
    ],
  );
  const added = await tx.query(
    `insert into auth.member (id, organization_id, user_id, role, created_at)
       select v.id, $1::uuid, v.user_id, v.role, v.created_at
         from unnest($2::uuid[], $3::uuid[], $4::text[], $5::timestamptz[])
              as v(id, user_id, role, created_at)
        where exists (select 1 from auth."user" u where u.id = v.user_id)
          and not exists (
                select 1 from auth.member m
                 where m.organization_id = $1::uuid and m.user_id = v.user_id)
       on conflict do nothing
       returning user_id::text as user_id`,
    [
      tenantId,
      column(plan.add, (m) => m.id),
      column(plan.add, (m) => m.userId),
      column(plan.add, (m) => m.role),
      column(plan.add, (m) => m.createdAt),
    ],
  );
  const invitations = await tx.query(
    `delete from auth.invitation i
        where i.organization_id = $1::uuid and i.id = any($2::uuid[])
       returning i.id::text as id`,
    [tenantId, plan.invitations],
  );
  const sessions = await tx.query(
    `delete from auth.session s
        where s.tenant_id = $1::uuid or s.active_organization_id = $1::uuid
       returning s.user_id::text as user_id`,
    [tenantId],
  );
  return {
    membersRemoved: userIds(removed),
    rolesChanged: userIds(changed),
    membersAdded: userIds(added),
    invitationsRemoved: sorted(invitations.map((r) => String(r.id).toLowerCase())),
    sessionsEnded: userIds(sessions),
  };
}
