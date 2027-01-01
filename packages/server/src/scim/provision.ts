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
import { type Actor, commitChange, getTenantDb, OUTBOX_SOURCE, platformApi } from '@erp/db';
import { recordChange } from '../auth/changes.ts';
import {
  type ClientAuth,
  cancelledInvitation,
  changeRecorded,
  type InvitationRef,
  invitationsOf,
  isMember,
  moveInvitation,
  removeOrganizationMember,
  type SeatsAsked,
  tenantMember,
  verifiedEmail,
} from '../auth/index.ts';
import { hostingRefusal } from '../middleware/hosting.ts';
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

/** Throws 403 when the tenant takes no new member; answers what `addMembership` asks again. */
async function requireRoom(
  tenantId: string,
  address: () => Promise<string | null>,
  auth: ClientAuth | undefined,
): Promise<SeatsAsked | undefined> {
  // Read now, not from the request path's cache.
  const state = await runtimeReader().get(tenantId);
  if (!state) throw noSeat();
  return requireSeat(tenantId, state, address, auth);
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
  const seats = await seated(() => requireRoom(tenantId, () => verifiedEmail(userId, auth), auth));
  // What an unfinished removal left behind is not given back with the membership.
  await removeAccess(tenantId, userId, actor, auth);
  await seated(() => addMembership(tenantId, userId, auth, actor, seats));
  await betweenDatabases?.();
}

// ---------- the records of a removal ----------
//
// The membership and the invitations go in the platform's database, their audit rows are in the
// tenant's. Each goes inside the tenant's transaction that writes its row (../auth/changes.ts), so a
// move never comes between them. A connection lost at the commit still would: a removal nobody
// recorded, and the next try finds nothing left to record. So what is about to go is noted first (`scim.access.remove`, which the audit
// log keeps too). A try that finds an active user who is no member looks in the notes, for as long as
// the outbox keeps them (two weeks), for a removal without its row, and writes it.

const NOTE = 'scim.access.remove';

const recordMember = (tenantId: string, actor: Actor, userId: string, memberId: string) =>
  recordChange(tenantId, actor, 'member.remove', memberId, { userId });
const recordInvitation = (tenantId: string, actor: Actor, { id, email }: InvitationRef) =>
  recordChange(tenantId, actor, 'invitation.cancel', id, { email });

/** Notes what a removal is about to take. */
async function noteRemoval(
  tenantId: string,
  userId: string,
  actor: Actor,
  what: { memberId: string | null; invitationIds: string[] },
): Promise<void> {
  const detail = { userId, ...what };
  await commitChange(getTenantDb(tenantId), {
    actor,
    action: NOTE,
    object: { kind: 'user', id: userId },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {},
    audit: () => detail,
    events: () => [{ topic: NOTE, payload: detail }],
  });
}

/** Writes what an earlier try removed from the person and could not record. */
async function recordLost(
  tenantId: string,
  userId: string,
  actor: Actor,
  auth: ClientAuth | undefined,
): Promise<void> {
  const lost = await getTenantDb(tenantId).read((tx) =>
    tx.query<{ topic: string; id: string }>(
      `with noted as (
         select o.payload from ${OUTBOX_SOURCE} o
          where o.tenant_id = $1::uuid and o.topic = '${NOTE}' and o.payload ->> 'userId' = $2),
       gone as (
         select 'member.remove' as topic, payload ->> 'memberId' as id from noted
         union
         select 'invitation.cancel', i.id
           from noted cross join lateral jsonb_array_elements_text(payload -> 'invitationIds') i(id))
       select g.topic, g.id from gone g
        where g.id is not null and not exists (
          select 1 from ${OUTBOX_SOURCE} o
           where o.tenant_id = $1::uuid and o.topic = g.topic and o.payload ->> 'id' = g.id)
        order by g.topic desc, g.id`,
      [tx.tenantId, userId],
    ),
  );
  for (const { topic, id } of lost) {
    // The caller has just found the person without a membership.
    if (topic === 'member.remove') await recordMember(tenantId, actor, userId, id);
    else {
      const cancelled = await cancelledInvitation(tenantId, id, auth);
      if (cancelled) await recordInvitation(tenantId, actor, cancelled);
    }
  }
}

/**
 * The removal itself, of a person by their account; `first`: the pass before the row is written, the
 * one with which a repeated request begins.
 */
async function removePerson(
  tenantId: string,
  userId: string,
  actor: Actor,
  { auth, betweenDatabases, first = false }: ProvisionOptions & { first?: boolean },
): Promise<void> {
  const member = await tenantMember(tenantId, userId, auth);
  // An open invitation is a way in for someone who is no member, and the directory's own create
  // leaves it open.
  const invitations = await invitationsOf(tenantId, userId, auth);
  if (member || invitations.length > 0) {
    await noteRemoval(tenantId, userId, actor, {
      memberId: member?.memberId ?? null,
      invitationIds: invitations.map(({ id }) => id),
    });
  } else if (first && (await storedUser(getTenantDb(tenantId), 'user_id', userId))?.active) {
    // The row is written last: it would not say `active` had the try before this one ended.
    await recordLost(tenantId, userId, actor, auth);
  }

  // Everything is tried, so that a failure leaves no way in: what is gone and not recorded is in the
  // note, so nothing is put back. Only a workspace on the move ends it at once: nothing more is taken.
  let failure: { error: unknown } | null = null;
  const attempt = async (step: () => Promise<unknown>): Promise<void> => {
    try {
      await step();
    } catch (error) {
      if (hostingRefusal(error)) throw error;
      failure ??= { error };
    }
  };
  for (const { id, email } of invitations) {
    const row = { actor, action: 'invitation.cancel', objectId: id, detail: { email } } as const;
    await attempt(() =>
      changeRecorded(tenantId, row, () => moveInvitation(id, 'pending', 'canceled', auth)),
    );
  }
  // The membership before the sessions, so a sign-in beside this request finds no member.
  await attempt(() => removeOrganizationMember(tenantId, userId, auth, actor));
  await attempt(() => platformApi().signin_sessions_end_in_tenant(userId, tenantId));
  if (failure) throw (failure as { error: unknown }).error;
  await betweenDatabases?.();
  await removeAccess(tenantId, userId, actor, auth);
}

/**
 * Takes the person of a directory user out of the tenant, whatever the row says (a deleted one too):
 * open invitation, membership, sessions, roles, units and groups. Everything is looked for again on
 * every call, so a repeated one finishes what a failure left. The row is the caller's to write.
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
      await seated(() => requireRoom(tenantId, async () => userName, ctx.auth));
    },
    async beforeUserWritten(ctx, { userId, active }) {
      const actor = scimActor(ctx.tokenId);
      const options = { ...optionsOf(ctx), first: true };
      const apply = active ? provisionUser : removePerson;
      await apply(ctx.db.tenantId, userId, actor, options);
    },
    onUserCreated: follow,
    onUserActiveChanged: follow,
    onUserKept: recompute,
    onUserDeleted: follow,
  };
}
