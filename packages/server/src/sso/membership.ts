// Whether a person who came in through single sign-on belongs to the tenant (docs/design/part-12.md
// 2.19, step T12ES07a). A member goes on. Anyone else is added on their first sign-on (`jit`) while a
// seat is free, with the connection's default roles; not while the tenant's directory feed is on: the
// directory then decides who is a member. Nor, once the feed is off, someone it had taken out.
import { effectiveConfig, rolesOf } from '@erp/config';
import { type LoadedConfig, loadConfigInput } from '@erp/config/server';
import { type Actor, getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { rolesPerUserLimit } from '@erp/permissions';
import { type RoleChange, removeOrgMember, setUserRoles } from '@erp/permissions/server';
import { APIError } from 'better-auth/api';
import type { RequestActor } from '../auth/changes.ts';
import {
  addOrganizationMember,
  type ClientAuth,
  clearLeftRoles,
  countSeats,
  invitedHere,
  isMember,
  type SeatsAsked,
  verifiedEmail,
} from '../auth/index.ts';
import { revokeLinksOf } from '../auth/left-roles.ts';
import { withDelegation } from '../delegation.ts';
import { adminRoleIds, publishedOf, withAdminRoles } from '../industry/roles.ts';
import type { TenantState } from '../middleware/context.ts';
import { runtimeReader } from '../middleware/tenant-state.ts';
import { recomputeMembers, rolesOfJoining } from '../scim/mapping.ts';
import { openConnection, type SsoConnection } from './connections.ts';
import { FEATURE_SCIM, FEATURE_SSO } from './features.ts';
import { SsoRefused } from './refusal.ts';

/**
 * Whether the tenant's directory feed (SCIM) decides its members: it holds `signin.scim` and has a
 * token that is not revoked. Tokens of a tenant without the key count for nothing.
 */
export async function scimTokensActive(
  db: TenantDb,
  features: readonly string[],
): Promise<boolean> {
  if (!features.includes(FEATURE_SCIM)) return false;
  return db.read(async (tx) => {
    const rows = await tx.query(
      `select 1 from tenant.scim_tokens
        where tenant_id = $1::uuid and revoked_at is null limit 1`,
      [tx.tenantId],
    );
    return rows.length > 0;
  });
}

/**
 * Whether the directory took the person out and never gave them back: their row is inactive or a
 * tombstone. That holds also once every token is revoked, whatever the tenant's features say then.
 */
async function removedByDirectory(db: TenantDb, userId: string): Promise<boolean> {
  const rows = await db.read((tx) =>
    tx.query(
      `select 1 from tenant.directory_users
        where tenant_id = $1::uuid and user_id = $2::uuid
          and (not active or deleted_at is not null)`,
      [tx.tenantId, userId],
    ),
  );
  return rows.length > 0;
}

/** The connection's default roles that the tenant still defines, at most what one person may hold. */
const defaultRoles = (
  { layers, doc }: LoadedConfig,
  roleIds: readonly string[],
  max: number,
): string[] =>
  rolesOf(effectiveConfig({ layers, doc }), roleIds)
    .map((r) => r.id)
    .slice(0, max);

/**
 * Throws `SsoRefused` (`seat_limit`) when the tenant takes no new member: no free seat, or a payment
 * stage that takes none. `address` answers the person's verified address, or null: `countSeats`
 * counts the open invitations too, and one for the person themselves already holds the seat they take
 * now, as when they accept it. Answers what `addMembership` asks again where the membership is
 * written, the invitation too, for others may take the seat in between;
 * undefined without a limit and an open invitation.
 */
export async function requireSeat(
  tenantId: string,
  state: Pick<TenantState, 'billing' | 'limits'>,
  address: () => Promise<string | null>,
  auth?: ClientAuth,
): Promise<SeatsAsked | undefined> {
  // As an invitation: a new member changes the bill, so a read-only or shut workspace takes none.
  const { stage } = state.billing;
  if (stage === 'restricted' || stage === 'shut') throw new SsoRefused('seat_limit');
  const limit = state.limits.seats;
  const email = await address();
  const invited = async () =>
    email !== null && (await platformApi().signin_invitation_open(tenantId, email));
  // Without a limit there is nothing to count: only an open invitation to close, if there is one.
  if (limit === undefined) {
    return (await invited()) ? { limit: Number.POSITIVE_INFINITY, email } : undefined;
  }
  const used = await countSeats(tenantId, auth);
  if (used > limit || (used === limit && !(await invited()))) throw new SsoRefused('seat_limit');
  return { limit, email };
}

/** The code of the library's refusal, or of the database's (`23505`, a row that exists). */
const codeOf = (error: unknown): unknown =>
  error instanceof APIError
    ? (error.body as { code?: unknown } | undefined)?.code
    : (error as { code?: unknown } | null)?.code;

/** Somebody else made the person a member meanwhile: they have their roles from there. */
class AlreadyMember extends Error {}

/**
 * Exactly these roles for somebody about to join: roles an unfinished removal left behind are not
 * given back. That they are no member yet is asked under the lock of role assignments
 * (../auth/left-roles.ts), so the roles of a member are never replaced here. Links they made that
 * such a removal left open end with the same write, as in `clearLeftRoles`: none is theirs again.
 * `judged` throws under the lock when the roles were worked out from a version that is not published
 * any more.
 */
async function giveRoles(
  db: TenantDb,
  userId: string,
  roleIds: readonly string[],
  auth: ClientAuth | undefined,
  judged: (change: RoleChange) => Promise<void> = async () => {},
): Promise<void> {
  const actor: Actor = { userId, staffId: null, requestId: newId() };
  const isMemberNow = () => isMember(db.tenantId, userId, auth);
  // So do the units and groups such a removal left: role rules read them.
  if (!(await isMemberNow())) await removeOrgMember(db, actor, userId);
  if (roleIds.length === 0) return clearLeftRoles(db, actor, userId, isMemberNow);
  await setUserRoles(db, actor, userId, roleIds, {
    decide: async (change) => {
      if (await isMemberNow()) throw new AlreadyMember();
      await judged(change);
      return { keepHeld: [], issues: [] };
    },
    alongside: async (tx) => {
      await revokeLinksOf(tx, actor, userId);
    },
  }).catch((error: unknown) => {
    if (!(error instanceof AlreadyMember)) throw error;
  });
}

/**
 * `giveRoles` of the connection's default roles. In a company with modules, whoever manages members by
 * them gets the roles for admins too, which count to no limit: the sign-on asks nobody's rights, as its
 * default roles were judged when they were saved, so only the system's own rule holds (`withAdminRoles`).
 */
async function giveDefaultRoles(
  db: TenantDb,
  userId: string,
  given: { roleIds: readonly string[]; rolesIn: (stack: LoadedConfig) => string[] },
  stack: LoadedConfig | null,
  auth: ClientAuth | undefined,
): Promise<void> {
  const { roleIds, rolesIn } = given;
  const roles = await rolesOfJoining(db, userId, roleIds);
  if (!stack || roles.length === 0 || adminRoleIds(await publishedOf(stack)).length === 0) {
    return giveRoles(db, userId, roles, auth);
  }
  await withDelegation(db.tenantId, async (delegation, stillPublished, now) => {
    // Nothing of an earlier membership counts: these roles take its place.
    const change = { before: [], after: rolesIn(now) };
    const all = withAdminRoles(db.tenantId, change, delegation, await publishedOf(now));
    await giveRoles(db, userId, all, auth, stillPublished);
  });
}

/**
 * Adds the membership; false when a request beside this one did. Throws `SsoRefused` (`seat_limit`)
 * when the last seat is gone by now: over the member limit, or as `seats` (the answer of
 * `requireSeat`) counts them.
 */
export async function addMembership(
  tenantId: string,
  userId: string,
  auth?: ClientAuth,
  actor?: RequestActor,
  seats?: SeatsAsked,
): Promise<boolean> {
  try {
    await addOrganizationMember(tenantId, userId, auth, actor, seats);
  } catch (error) {
    const code = codeOf(error);
    if (code === 'ORGANIZATION_MEMBERSHIP_LIMIT_REACHED') throw new SsoRefused('seat_limit');
    const raced = code === 'USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION' || code === '23505';
    if (raced && (await isMember(tenantId, userId, auth))) return false;
    throw error;
  }
  return true;
}

/**
 * Makes sure `userId` is a member of the tenant; `added` says whether this call made them one. The
 * limits and features are read now, not from the request path's cache. Throws `SsoRefused`:
 * `sso_not_member` (the directory feed is on, the connection adds nobody, or the directory took the
 * person out and no administrator invited them since), `seat_limit` (no free
 * seat, or a workspace whose payment stage takes no new member), `sso_connection_changed`.
 */
export async function ensureMembership(
  tenantId: string,
  userId: string,
  connection: Pick<SsoConnection, 'id' | 'version' | 'jit' | 'defaultRoleIds'>,
  auth?: ClientAuth,
): Promise<{ added: boolean }> {
  if (await isMember(tenantId, userId, auth)) return { added: false };
  const db = getTenantDb(tenantId);
  const state = await runtimeReader().get(tenantId);
  // Without `signin.sso` the connection serves for a saved rule alone (J-3). The directory's tokens
  // then count whether or not `signin.scim` is held: losing keys never lets more people join.
  const keys = state?.features.includes(FEATURE_SSO) ? state.features : [FEATURE_SCIM];
  if (!state || !connection.jit || (await scimTokensActive(db, keys))) {
    throw new SsoRefused('sso_not_member');
  }
  // An invitation is newer than what the directory said, for its removal cancels the open ones: an
  // administrator wants them back.
  if ((await removedByDirectory(db, userId)) && !(await invitedHere(tenantId, userId, auth))) {
    throw new SsoRefused('sso_not_member');
  }
  if (!(await db.read((tx) => openConnection(tx, connection)))) {
    throw new SsoRefused('sso_connection_changed');
  }
  const seats = await requireSeat(tenantId, state, () => verifiedEmail(userId, auth), auth);
  const { defaultRoleIds } = connection;
  const stack = defaultRoleIds.length > 0 ? await loadConfigInput(tenantId) : null;
  const rolesIn = (loaded: LoadedConfig) =>
    defaultRoles(loaded, defaultRoleIds, rolesPerUserLimit(state.limits));
  const roleIds = stack ? rolesIn(stack) : [];
  // Again, after the reads above: whoever is a member by now has their roles from whatever made them one.
  if (await isMember(tenantId, userId, auth)) return { added: false };
  // The roles come before the membership: should either write fail (`TenantBusyError` of the cap on
  // database work, say), the next sign-on does both again. The other way round it would find a member
  // and leave them without roles, or with those an unfinished removal left behind.
  // Someone the directory still manages (its tokens are revoked) has what its map gives instead.
  await giveDefaultRoles(db, userId, { roleIds, rolesIn }, stack, auth);
  const actor: Actor = { userId, staffId: null, requestId: newId() };
  await recomputeMembers(db, actor, { by: 'user_id', ids: [userId] }, { auth, joining: true });
  // False: a sign-on beside this one added them, and gave the roles too.
  return { added: await addMembership(tenantId, userId, auth, undefined, seats) };
}
