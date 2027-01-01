// The sign-in side of a tenant restore in the engine (docs/design/part-38.md §2.7, §2.10 point 4,
// §3.3 `access`; TRST1S07). The plan and its statements are in `../auth/tenant-restore.ts` (the
// only folder of this package that names `auth` tables); this file wires them in:
// - `accessPlan(ctx)`: the plan of the run, from the live platform, the snapshot's platform, the
//   run's `restoreRemovedAccess` and every excluded-users provider of `replay.ts`;
// - `accessLists(plan)`: the report's `access` lists (user ids; invitation ids), which the dry
//   run's counting writes without changing anything;
// - `noOwnerAfter(ctx)`: the guard `no_owner_after` of the check phase;
// - `keepAccessPoint(ctx)`: the snapshot's sign-in rows, kept in the run before its swap;
// - `checkAccessBeforeSwap`: the last look before the swap (docs/DECISIONS.md F12-1, F12-2);
// - `authPhase`: the phase between `swapping` and `finishing` of a real run. A failure leaves the
//   run in `auth` (the engine never ends a run `failed` after its swap) and the next call resumes
//   it; nothing it needs can be gone by then.
import {
  authDb,
  commitChange,
  countLeavingAnew,
  getTenantDb,
  type Json,
  type JsonObject,
} from '@erp/db';
import {
  type AccessMember,
  type AccessRoleChange,
  applyAccessPoint,
  applyTenantAccess,
  givenBack,
  planFromPoint,
  readAccessPoint,
  roleRank,
  type TenantAccessPlan,
  type TenantAccessPoint,
} from '../auth/tenant-restore.ts';
import type { PhaseContext, RestorePhase } from './engine.ts';
import { RestoreRefusal } from './errors.ts';
import { restoreExcludedUsersProviders } from './replay.ts';
import { confirmedAccess, unconfirmed } from './review.ts';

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

/** The lists that say how things are, not what was done. */
const STATE_LISTS: ReadonlySet<string> = new Set([
  'membersNotRestored',
  'membersGone',
  'rolesKeptLive',
]);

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

/** Where `RestoreRun.sourceRef` keeps what the auth phase needs of the snapshot. */
const POINT = 'accessPoint';

const pointJson = (point: TenantAccessPoint, excluded: Iterable<string>): JsonObject => ({
  members: point.members.map((m) => ({ ...m })),
  invitations: point.invitations,
  excluded: sorted(excluded),
});

interface SavedPoint {
  point: TenantAccessPoint;
  /** The excluded users as they were when the point was kept. */
  excluded: ReadonlySet<string>;
}

/** The sign-in rows of the snapshot kept in the run, or null when there are none. */
function savedPoint(ctx: PhaseContext): SavedPoint | null {
  const value = ctx.run.sourceRef[POINT];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const members = (Array.isArray(value.members) ? value.members : []).map((m) => asObject(m));
  return {
    point: {
      members: members.map((m) => ({
        id: String(m.id),
        userId: String(m.userId),
        role: String(m.role),
        createdAt: String(m.createdAt),
      })),
      invitations: strings(value.invitations),
    },
    excluded: new Set(strings(value.excluded)),
  };
}

/**
 * Keeps the snapshot's sign-in rows in the run (with its next save), unless they are there. The
 * phases up to the swap call it, so the auth phase works without the snapshot: after the swap the
 * copy may be gone (Neon ends it after 24 hours), and the run must still take the access away.
 */
export async function keepAccessPoint(ctx: PhaseContext): Promise<SavedPoint> {
  const kept = savedPoint(ctx);
  if (kept !== null) return kept;
  const point = await readAccessPoint(await ctx.snapshotPlatform(), ctx.run.tenantId);
  const excluded = await excludedUsers(ctx);
  ctx.run.sourceRef = { ...ctx.run.sourceRef, [POINT]: pointJson(point, excluded) };
  return { point, excluded };
}

const removedAccess = (ctx: PhaseContext): boolean => ctx.run.options.restoreRemovedAccess === true;

/**
 * The plan of the run's sign-in rows (reads only). `restoreRemovedAccess` is the run's option
 * unless given.
 */
export async function accessPlan(
  ctx: PhaseContext,
  restoreRemovedAccess: boolean = removedAccess(ctx),
): Promise<TenantAccessPlan> {
  return planFromPoint({
    tenantId: ctx.run.tenantId,
    at: ctx.run.at,
    live: authDb('admin'),
    point:
      savedPoint(ctx)?.point ??
      (await readAccessPoint(await ctx.snapshotPlatform(), ctx.run.tenantId)),
    restoreRemovedAccess,
    excludedUsers: await excludedUsers(ctx),
  });
}

/**
 * What a start with `restoreRemovedAccess` gives back to people, as the sign-in rows are now: the
 * preview's list `access.giveBack` (`givenBack`), which a real run started from it must not leave.
 */
export const wouldGiveBack = async (ctx: PhaseContext): Promise<string[]> =>
  givenBack(await accessPlan(ctx, true));

/**
 * The last look at the sign-in rows before the swap, on the rows kept in the run: refuses what the
 * preview did not show, and a tenant without an owner afterwards. What changes after this look is
 * met in the auth phase, which gives back nothing more and leaves an owner.
 */
export async function checkAccessBeforeSwap(
  ctx: PhaseContext,
  kept: SavedPoint,
  giveBack: ReadonlySet<string>,
): Promise<void> {
  const plan = await planFromPoint({
    tenantId: ctx.run.tenantId,
    at: ctx.run.at,
    live: authDb('admin'),
    point: kept.point,
    restoreRemovedAccess: removedAccess(ctx),
    excludedUsers: kept.excluded,
  });
  const more = unconfirmed(givenBack(plan), giveBack);
  if (more.length > 0) throw new RestoreRefusal('access_review_required', more);
  if (!plan.ownerAfter) throw new RestoreRefusal('no_owner_after');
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
    ...(plan.ownersKept === undefined ? {} : { ownersKept: plan.ownersKept }),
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
    ...(Array.isArray(p.ownersKept) ? { ownersKept: ids(p.ownersKept) } : {}),
  };
}

/** Nobody the plan names was noted as gone: nothing is written. */
class NobodyNoted extends Error {}

/**
 * Counts the 30 days after which the own things of somebody who left are deleted anew for everybody
 * whose membership the plan gives back or takes away (`countLeavingAnew`). The swap has put back the
 * note of the restore point, and who came back since then would be forgotten by the leaving before.
 * In one change that names nobody, as the daily sweep's (`personalBatch` of `@erp/server`), in the
 * order of the ids, in which the sweep locks the same rows. Safe to do again.
 */
async function countLeaversAnew(ctx: PhaseContext, plan: TenantAccessPlan): Promise<void> {
  const users = sorted([
    ...[...plan.add, ...plan.remove].map((m) => m.userId),
    ...(plan.ownersKept ?? []),
  ]);
  if (users.length === 0) return;
  await commitChange(getTenantDb(ctx.run.tenantId, 'admin'), {
    actor: { userId: null, staffId: null, requestId: ctx.run.id },
    action: 'personal.changed',
    object: { kind: 'personal', id: 'restore' },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      let noted = false;
      for (const userId of users) noted = (await countLeavingAnew(tx, userId)) || noted;
      if (!noted) throw new NobodyNoted();
    },
    audit: () => ({ did: 'mark' }),
    events: () => [{ topic: 'personal.swept', payload: {} }],
  }).catch((error: unknown) => {
    if (!(error instanceof NobodyNoted)) throw error;
  });
}

/**
 * Applies the access of `plan` with `apply` and counts the leavers anew. That comes first, so no
 * sweep meets somebody taken out with the old note; but it writes to the tenant's database, and
 * access that must end never waits for that one: when it fails, the access is applied all the same
 * and the note is tried once more after it. A second failure keeps the run in `auth`, and the next
 * call does it again from the plan in the cursor.
 */
async function applyCounted<T>(
  ctx: PhaseContext,
  plan: TenantAccessPlan,
  apply: () => Promise<T>,
): Promise<T> {
  const counted = await countLeaversAnew(ctx, plan).then(
    () => true,
    () => false,
  );
  const done = await apply();
  if (!counted) await countLeaversAnew(ctx, plan);
  return done;
}

/**
 * The `auth` phase of a real run: the plan is made of the sign-in rows as they are and applied in
 * one platform transaction, so somebody who joined after the swap is seen, nobody gets back what
 * the preview did not show, and the tenant keeps an owner. It is made from the rows kept in the
 * run (`keepAccessPoint`), never from the snapshot. The plan is saved in the cursor first: a stop
 * after the commit finds nothing left to do, and the report still says what was done. The report's
 * `access` lists become what the run did (and `appliedAt` the moment); when an earlier pass
 * already wrote them, the lists are joined. On to `finishing`.
 */
export const authPhase: RestorePhase = async (ctx) => {
  const db = authDb('admin');
  const earlier = savedPlan(ctx.run.phaseCursor.plan);
  const kept = savedPoint(ctx);
  let plans: TenantAccessPlan[];
  let sessionsEnded: string[];
  if (kept === null && earlier !== null) {
    // A run that came here before the rows were kept: its plan is all there is.
    plans = [earlier];
    const apply = () => applyTenantAccess(db, ctx.run.tenantId, earlier);
    sessionsEnded = (await applyCounted(ctx, earlier, apply)).sessionsEnded;
  } else {
    const input = {
      tenantId: ctx.run.tenantId,
      at: ctx.run.at,
      point: (kept ?? (await keepAccessPoint(ctx))).point,
      restoreRemovedAccess: removedAccess(ctx),
      excludedUsers: await excludedUsers(ctx),
      giveBack: (await confirmedAccess(ctx.run)).giveBack,
    };
    let planned = earlier;
    if (planned === null) {
      planned = await planFromPoint({ ...input, live: db, keepAnOwner: true });
      await ctx.saveCursor({ ...ctx.run.phaseCursor, plan: planJson(planned) });
    }
    const { plan, done } = await applyCounted(ctx, planned, () => applyAccessPoint(db, input));
    plans = earlier === null ? [plan] : [earlier, plan];
    sessionsEnded = done.sessionsEnded;
  }
  const before = asObject(ctx.run.report.access);
  const applied = typeof before.appliedAt === 'string';
  const access: JsonObject = { ...before };
  // What the last plan names; an earlier pass adds what it did to people and invitations.
  const all = plans.map((plan) => accessLists(plan, sessionsEnded));
  const last = all[all.length - 1] as AccessLists;
  for (const name of ACCESS_LISTS) {
    if (last[name] === undefined) continue;
    const list = STATE_LISTS.has(name) ? last[name] : all.flatMap((lists) => lists[name] ?? []);
    access[name] = applied ? sorted([...strings(before[name]), ...list]) : sorted(list);
  }
  const ownersKept = sorted(plans.flatMap((plan) => plan.ownersKept ?? []));
  if (ownersKept.length > 0) access.ownersKept = ownersKept;
  access.appliedAt = applied ? (before.appliedAt as string) : ctx.now().toISOString();
  ctx.run.report = { ...ctx.run.report, access };
  return { next: 'finishing' };
};
