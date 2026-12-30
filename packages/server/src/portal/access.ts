// The access of a portal request (docs/design/part-20.md 2.13): what the signed-in portal user sees
// and may do, and the record store bound to it. Everything comes from the context, whose portal
// user `readPortalSession` read from their row in this request, in the host's tenant. This never
// gets the `Request`, so no header, body or query can reach it. A write of that store asks again, in
// its own transaction, whether the row still says what the access was built from (T20BS09), and
// whether the rules it is judged by take only what the writer reads (`rules.ts`, T20BS09b). The access
// of a public link is made in `link.ts`; nothing changed in its name is ever committed.
import { loadPortalAccess } from '@erp/config/server';
import { type Actor, ForbiddenError, registerPreCommitCheck } from '@erp/db';
import { createRecordStore, type RecordStore } from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import { emptyAccess, isNotProvisioned } from '../context.ts';
import { accountPackValues } from '../ledger/account-pack.ts';
import type { PortalContext, PortalUserInfo } from './context.ts';
import { onlyReadableRules, type PortalWrite } from './rules.ts';

/** What is known of a write of a portal store, by the actor made for it. */
interface Writer {
  /** The portal user, as the session read gave them. */
  user: PortalUserInfo;
  /** A create or an update, as it was sent; absent for a removal, which no rule judges. */
  write?: PortalWrite;
}
const writers = new WeakMap<Actor, Writer>();

/** The actors of public links: a link only reads, whatever its policy or a handler says. */
const readers = new WeakSet<Actor>();

/** `actor` as one whose changes are refused before they commit (`ForbiddenError`). */
export function readOnlyActor(actor: Actor): Actor {
  readers.add(actor);
  return actor;
}

/** The session a write came with is over, or its user is no longer active. */
export class PortalSessionEnded extends Error {}

/**
 * Before a write of a portal store commits: the user is still active and the session still lasts
 * (else `PortalSessionEnded`, as `portal.profileSet`), and they hold the same roles and stand for the
 * same record as when the request began (else `ForbiddenError`; the next request is judged by the new
 * ones). It runs once the write has its record's lock, and `for share` makes a disabling, an ending
 * or a change of the user that comes later wait for the write. Then the rules of the type: one that
 * takes something out of the writer's reach refuses the write (`onlyReadableRules`). A change of a
 * public link is always refused. Every other change passes.
 */
registerPreCommitCheck(async (change, tx) => {
  if (readers.has(change.actor)) throw new ForbiddenError();
  const writer = writers.get(change.actor);
  if (writer === undefined) return;
  const { user, write } = writer;
  const [now] = await tx.query<{ same: boolean }>(
    `select u.role_ids = $4::uuid[] and u.record_type_id is not distinct from $5::uuid
            and u.record_id is not distinct from $6::uuid as same
       from tenant.portal_users u
       join tenant.portal_sessions s on s.tenant_id = u.tenant_id and s.portal_user_id = u.id
      where u.tenant_id = $1::uuid and u.id = $2::uuid and u.status = 'active'
        and s.id = $3::uuid and s.expires_at > now()
        for share of u, s`,
    [tx.tenantId, user.id, user.sessionId, user.roleIds, user.recordTypeId, user.recordId],
  );
  if (now === undefined) throw new PortalSessionEnded();
  if (!now.same) throw new ForbiddenError();
  if (write !== undefined) await onlyReadableRules(tx, write);
});

/**
 * The context with its access parts; without a portal user the context as it is. A tenant without a
 * configuration gives the empty access (no type, no right) and version 0.
 */
export async function withPortalAccess(ctx: PortalContext): Promise<PortalContext> {
  const { portalUser, tenant, features, db, actor } = ctx;
  if (portalUser === null) return ctx;
  const { id, recordId, roleIds } = portalUser;
  const access = await loadPortalAccess({
    tenantId: tenant.id,
    portalUser: { id, recordId, roleIds },
    features,
  }).catch((error: unknown) => {
    if (!isNotProvisioned(error)) throw error;
    return { ...emptyAccess({ id }, features), version: 0 };
  });
  const { config, schema } = access;
  // The policy as the store applies it, as `accessFor` hands it out for a member.
  const policy = effectivePolicy(access.policy, schema);
  // No shared totals: they are for callers whose read rule and hidden fields are known to be the
  // same, and a portal store takes no part in that. No org unit: a portal user is in none.
  const storeOf = (writer: Actor) =>
    createRecordStore({
      db,
      schema,
      policy,
      actor: writer,
      actorOrgUnitId: null,
      systemValues: accountPackValues,
    });
  const own: Actor = { ...actor };
  writers.set(own, { user: portalUser });
  // Each create and update has an actor object of its own, by which the check finds what was sent.
  const writing = (typeId: string, values: PortalWrite['values'], recordId?: string) => {
    const writer: Actor = { ...actor };
    const id = recordId === undefined ? {} : { id: recordId };
    const write: PortalWrite = { actor: writer, schema, policy, typeId, values, ...id };
    writers.set(writer, { user: portalUser, write });
    return storeOf(writer);
  };
  const store: RecordStore = {
    ...storeOf(own),
    create: (typeId, input) => writing(typeId, input.values).create(typeId, input),
    update: (typeId, id, input) => writing(typeId, input.values, id).update(typeId, id, input),
  };
  return { ...ctx, config, schema, policy, store, configVersion: access.version };
}
