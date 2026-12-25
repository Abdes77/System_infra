// The sign-in side of a tenant restore in the engine (docs/design/part-38.md §2.7, §2.10 point 4,
// §3.3 `access`; TRST1S07). The plan and its statements are in `../auth/tenant-restore.ts` (the
// only folder of this package that names `auth` tables); this file wires them in:
// - `accessPlan(ctx)`: the plan of the run, from the live platform, the snapshot's platform, the
//   run's `restoreRemovedAccess` and every excluded-users provider of `replay.ts`;
// - `accessLists(plan)`: the report's `access` lists (user ids; invitation ids), which the dry
//   run's counting writes without changing anything;
// - `noOwnerAfter(ctx)`: the guard `no_owner_after` of the check phase;
// - `authPhase`: the phase between `swapping` and `finishing` of a real run. It saves its plan in
//   `phase_cursor` before applying it, so a stop after the commit applies the same plan again,
//   which changes nothing; a failure leaves the run in `auth` (the engine never ends a run
//   `failed` after its swap) and the next call resumes it.
import { authDb, getTenantDb, type Json, type JsonObject } from '@erp/db';
import {
  type AccessMember,
  type AccessRoleChange,
  applyTenantAccess,
  planTenantAccess,
  roleRank,
  type TenantAccessPlan,
} from '../auth/tenant-restore.ts';
import type { PhaseContext, RestorePhase } from './engine.ts';
import { restoreExcludedUsersProviders } from './replay.ts';

/** The lists of the report's `access` part this file fills, in report order. */
export const ACCESS_LISTS = [
  'membersRemoved',
  'membersNotRestored',
  'membersGone',
  'membersRestored',
  'rolesLowered',
  'rolesRaised',
  'rolesKeptLive',
  'invitationsRemoved',
  'sessionsEnded',
] as const;

type AccessLists = Record<Exclude<(typeof ACCESS_LISTS)[number], 'membersGone'>, string[]> & {
  /** Left out when the plan does not know it (`TenantAccessPlan.gone`). */
  membersGone?: string[];
};

const asObject = (value: Json | undefined): JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
const strings = (value: Json | undefined): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
const sorted = (values: Iterable<string>): string[] => [...new Set(values)].sort();

/** The users every registered provider names for the tenant (lower case). */
async function excludedUsers(ctx: PhaseContext): Promise<Set<string>> {
  const out = new Set<string>();
  const live = getTenantDb(ctx.run.tenantId, 'admin');
  for (const provider of restoreExcludedUsersProviders()) {
    const ids = await provider({ runId: ctx.run.id, tenantId: ctx.run.tenantId, live });
    for (const id of ids) {
      if (typeof id === 'string' && id !== '') out.add(id.toLowerCase());
    }
  }
  return out;
}

/**
 * The plan of the run's sign-in rows (reads only). `restoreRemovedAccess` is the run's option
 * unless given.
 */
export async function accessPlan(
  ctx: PhaseContext,
  restoreRemovedAccess: boolean = ctx.run.options.restoreRemovedAccess === true,
): Promise<TenantAccessPlan> {
  return planTenantAccess({
    tenantId: ctx.run.tenantId,
    at: ctx.run.at,
    live: authDb('admin'),
    snapshot: await ctx.snapshotPlatform(),
    restoreRemovedAccess,
    excludedUsers: await excludedUsers(ctx),
  });
}

/** The report's lists of a plan; `sessionsEnded` adds the users whose sessions were deleted. */
export function accessLists(plan: TenantAccessPlan, sessionsEnded: string[] = []): AccessLists {
  const lowered = (c: AccessRoleChange) => roleRank(c.to) < roleRank(c.from);
  return {
    membersRemoved: sorted(plan.remove.map((m) => m.userId)),
    membersNotRestored: sorted(plan.notRestored),
    ...(plan.gone === undefined ? {} : { membersGone: sorted(plan.gone) }),
    membersRestored: sorted(plan.add.map((m) => m.userId)),
    rolesLowered: sorted(plan.setRole.filter(lowered).map((c) => c.userId)),
    rolesRaised: sorted(plan.setRole.filter((c) => !lowered(c)).map((c) => c.userId)),
    rolesKeptLive: sorted(plan.keptLive),
    invitationsRemoved: sorted(plan.invitations),
    sessionsEnded: sorted([...plan.sessionUsers, ...sessionsEnded]),
  };
}

/**
 * The refusal of the check phase when the plan leaves the tenant without an owner. A real run
 * checks the plan of its own options. A dry run has no options yet (`restoreRemovedAccess` is
 * chosen at `start`), so it refuses only when no start can leave an owner: it checks the plan with
 * `restoreRemovedAccess` (an owner removed or lowered after the point, then given back, is an
 * owner); the real run checks again with what it was started with.
 */
export async function noOwnerAfter(ctx: PhaseContext): Promise<string | null> {
  const plan = await accessPlan(ctx, ctx.run.dryRun ? true : undefined);
  return plan.ownerAfter ? null : 'no_owner_after';
}

// ---- the plan in the cursor ----

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ids = (value: Json | undefined): string[] => strings(value).filter((s) => UUID.test(s));

function planJson(plan: TenantAccessPlan): JsonObject {
  return {
    remove: plan.remove.map((m) => ({ id: m.id, userId: m.userId })),
    setRole: plan.setRole.map((c) => ({ id: c.id, userId: c.userId, from: c.from, to: c.to })),
    add: plan.add.map((m) => ({
      id: m.id,
      userId: m.userId,
      role: m.role,
      createdAt: m.createdAt,
    })),
    invitations: plan.invitations,
    notRestored: plan.notRestored,
    ...(plan.gone === undefined ? {} : { gone: plan.gone }),
    keptLive: plan.keptLive,
    sessionUsers: plan.sessionUsers,
    ownerAfter: plan.ownerAfter,
  };
}

/** The plan saved in the cursor, or null when there is none (or it is not a plan). */
function savedPlan(value: Json | undefined): TenantAccessPlan | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const p = value as JsonObject;
  const list = (v: Json | undefined): JsonObject[] =>
    Array.isArray(v) ? v.map((x) => asObject(x)) : [];
  const text = (v: Json | undefined): string => (typeof v === 'string' ? v : '');
  const good = (id: string) => UUID.test(id);
  const remove = list(p.remove)
    .map((m) => ({ id: text(m.id), userId: text(m.userId) }))
    .filter((m) => good(m.id) && good(m.userId));
  const setRole: AccessRoleChange[] = list(p.setRole)
    .map((c) => ({ id: text(c.id), userId: text(c.userId), from: text(c.from), to: text(c.to) }))
    .filter((c) => good(c.id) && good(c.userId) && c.from !== '' && c.to !== '');
  const add: AccessMember[] = list(p.add)
    .map((m) => ({
      id: text(m.id),
      userId: text(m.userId),
      role: text(m.role),
      createdAt: text(m.createdAt),
    }))
    .filter(
      (m) =>
        good(m.id) && good(m.userId) && m.role !== '' && Number.isFinite(Date.parse(m.createdAt)),
    );
  return {
    remove,
    setRole,
    add,
    invitations: ids(p.invitations),
    notRestored: ids(p.notRestored),
    ...(Array.isArray(p.gone) ? { gone: ids(p.gone) } : {}),
    keptLive: ids(p.keptLive),
    sessionUsers: ids(p.sessionUsers),
    ownerAfter: p.ownerAfter === true,
  };
}

/**
 * The `auth` phase of a real run: the plan (saved in the cursor first), applied in one platform
 * transaction; the report's `access` lists become what the run did (and `appliedAt` the moment).
 * When an earlier pass of this phase already wrote them, the lists are joined, so a repeated
 * phase keeps the report as it was. On to `finishing`.
 */
export const authPhase: RestorePhase = async (ctx) => {
  let plan = savedPlan(ctx.run.phaseCursor.plan);
  if (plan === null) {
    plan = await accessPlan(ctx);
    await ctx.saveCursor({ ...ctx.run.phaseCursor, plan: planJson(plan) });
  }
  const done = await applyTenantAccess(authDb('admin'), ctx.run.tenantId, plan);
  const lists = accessLists(plan, done.sessionsEnded);
  const before = asObject(ctx.run.report.access);
  const applied = typeof before.appliedAt === 'string';
  const access: JsonObject = { ...before };
  for (const name of ACCESS_LISTS) {
    const list = lists[name];
    if (list === undefined) continue;
    access[name] = applied ? sorted([...strings(before[name]), ...list]) : list;
  }
  access.appliedAt = applied ? (before.appliedAt as string) : ctx.now().toISOString();
  ctx.run.report = { ...ctx.run.report, access };
  return { next: 'finishing' };
};
