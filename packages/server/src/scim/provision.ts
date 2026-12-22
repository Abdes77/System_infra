// What a change of a directory user does to the person (docs/design/part-12.md 2.19, 2.21; SPEC
// Q12.61; step T12ES12b): an active user is a member of the tenant; one deactivated or deleted has no
// membership, session, open invitation, role, unit or group left there when the directory gets its
// answer. The person's account and what they have in other tenants are never touched.
//
// The membership and the sessions are in the platform database, everything else in the tenant's, so
// no transaction holds all of it. Instead:
// - The effects run before the row is written, the platform's first. A failure leaves the row as it
//   was, so the directory's next try does the same work again; of a removal it leaves no way in.
// - They run again after the row is written, by what the row says then (`settle`): of two requests at
//   once, whatever order they end in, the last write of the row decides.
// - Last, an active user gets the roles, units and groups the tenant's map gives their directory
//   groups (./mapping.ts).
import { type Actor, getTenantDb, platformApi } from '@erp/db';
import { recordChange } from '../auth/changes.ts';
import {
  type ClientAuth,
  cancelInvitationsOf,
  invitedHere,
  isMember,
  removeOrganizationMember,
} from '../auth/index.ts';
import { runtimeReader } from '../middleware/tenant-state.ts';
import { findPerson } from '../sso/identity.ts';
import { addMembership, requireSeat } from '../sso/membership.ts';
import { SsoRefused } from '../sso/refusal.ts';
import { ScimError } from './errors.ts';
import { recomputeMembers, removeAccess } from './mapping.ts';
import { type ScimContext, scimActor, storedUser, type UserHooks } from './users.ts';

export interface ProvisionOptions {
  auth?: ClientAuth | undefined;
  /** A seam of the tests: runs after the platform's writes, before what follows in the tenant. */
  betweenDatabases?: (() => Promise<void>) | undefined;
}

const noSeat = () =>
  new ScimError(403, 'The workspace has no free seat, or takes no new member at present');

/** Throws 403 when the tenant takes no new member. */
async function requireRoom(
  tenantId: string,
  invited: () => Promise<boolean>,
  auth: ClientAuth | undefined,
): Promise<void> {
  // Read now, not from the request path's cache.
  const state = await runtimeReader().get(tenantId);
  if (!state) throw noSeat();
  await requireSeat(tenantId, state, invited, auth);
}

/** The refusal of a full tenant in SCIM's shape. */
async function seated<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof SsoRefused && error.code === 'seat_limit') throw noSeat();
    throw error;
  }
}

/**
 * Makes the person a member, without roles; a member stays as they are. Throws `ScimError` 403 when
 * the tenant takes no new member.
 */
export async function provisionUser(
  tenantId: string,
  userId: string,
  actor: Actor,
  { auth, betweenDatabases }: ProvisionOptions = {},
): Promise<void> {
  if (await isMember(tenantId, userId, auth)) return;
  await seated(() => requireRoom(tenantId, () => invitedHere(tenantId, userId, auth), auth));
  // What an unfinished removal left behind is not given back with the membership.
  await removeAccess(tenantId, userId, actor);
  await seated(() => addMembership(tenantId, userId, auth, actor));
  await betweenDatabases?.();
}

/** The removal itself, of a person by their account. */
async function removePerson(
  tenantId: string,
  userId: string,
  actor: Actor,
  { auth, betweenDatabases }: ProvisionOptions,
): Promise<void> {
  let cancelled: { id: string; email: string }[] = [];
  let memberId: string | null = null;
  try {
    // An open invitation is a way in for someone who is no member, and the directory's own create
    // leaves it open.
    cancelled = await cancelInvitationsOf(tenantId, userId, auth);
    // The membership before the sessions, so a sign-in beside this request finds no member.
    memberId = await removeOrganizationMember(tenantId, userId, auth);
    await platformApi().signin_sessions_end_in_tenant(userId, tenantId);
  } finally {
    // Also when a later one failed: the next try finds nothing left and could not write them.
    if (memberId !== null) {
      await recordChange(tenantId, actor, 'member.remove', memberId, { userId });
    }
    for (const { id, email } of cancelled) {
      await recordChange(tenantId, actor, 'invitation.cancel', id, { email });
    }
  }
  await betweenDatabases?.();
  await removeAccess(tenantId, userId, actor);
}

/**
 * Takes the person of a directory user out of the tenant, whatever the row says (a deleted one too):
 * open invitation, membership, sessions, roles, units and groups. Everything is looked for again on every call, so a
 * repeated one finishes what a failure left. The row is the caller's to write.
 */
export async function deprovision(
  tenantId: string,
  directoryUserId: string,
  actor: Actor,
  options: ProvisionOptions = {},
): Promise<void> {
  const user = await storedUser(getTenantDb(tenantId), 'id', directoryUserId);
  if (user) await removePerson(tenantId, user.userId, actor, options);
}

/** Makes the person of a directory user a member again: the membership only (`provisionUser`). */
export async function reactivate(
  tenantId: string,
  directoryUserId: string,
  actor: Actor,
  options: ProvisionOptions = {},
): Promise<void> {
  const user = await storedUser(getTenantDb(tenantId), 'id', directoryUserId);
  if (user) await provisionUser(tenantId, user.userId, actor, options);
}

/** How often `settle` follows a row that changes under it. */
const SETTLE_ROUNDS = 5;

/**
 * Brings the person to what the row says now, and looks again afterwards: a request that acted on an
 * older state of the row sees the newer one here and follows it.
 */
async function settle(
  tenantId: string,
  directoryUserId: string,
  actor: Actor,
  options: ProvisionOptions,
): Promise<void> {
  const db = getTenantDb(tenantId);
  const activeNow = async () => (await storedUser(db, 'id', directoryUserId))?.active;
  let active = await activeNow();
  for (let round = 0; round < SETTLE_ROUNDS; round += 1) {
    if (active === undefined) return;
    await (active ? reactivate : deprovision)(tenantId, directoryUserId, actor, options);
    const next = await activeNow();
    if (next === active) return;
    active = next;
  }
  throw new Error('scim: the user kept changing while its effects were applied');
}

/** The hooks of ./users.ts that keep the tenant's members in step with its directory. */
export function provisioningHooks({
  betweenDatabases,
}: Pick<ProvisionOptions, 'betweenDatabases'> = {}): UserHooks {
  const optionsOf = (ctx: ScimContext): ProvisionOptions => ({ auth: ctx.auth, betweenDatabases });
  const recompute = (ctx: ScimContext, user: { id: string }) =>
    recomputeMembers(
      ctx.db,
      scimActor(ctx.tokenId),
      { by: 'id', ids: [user.id] },
      { auth: ctx.auth },
    );
  const follow: UserHooks['onUserActiveChanged'] = async (ctx, user) => {
    await settle(ctx.db.tenantId, user.id, scimActor(ctx.tokenId), optionsOf(ctx));
    await recompute(ctx, user);
  };
  return {
    async beforePersonMade(ctx, userName) {
      const { tenantId } = ctx.db;
      if ((await findPerson(userName, ctx.auth)) !== undefined) return;
      const invited = () => platformApi().signin_invitation_open(tenantId, userName);
      await seated(() => requireRoom(tenantId, invited, ctx.auth));
    },
    async beforeUserWritten(ctx, { userId, active }) {
      const apply = active ? provisionUser : removePerson;
      await apply(ctx.db.tenantId, userId, scimActor(ctx.tokenId), optionsOf(ctx));
    },
    onUserCreated: follow,
    onUserActiveChanged: follow,
    onUserKept: recompute,
    onUserDeleted: follow,
  };
}
