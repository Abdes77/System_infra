// Whose rights a workflow run uses (docs/design/part-08.md 2.36, 4.5; decision 012). A run's
// principal is checked again at every step: `principalFor` builds it from the run's row each
// time, `principalOf` builds it without a run (to read a trigger's history as the run would).
// - `user` (`runAs: trigger`): the person who caused the trigger. Membership is read now from the
//   sign-in library (`tenantMember`), never from the people cache, and the store is built by
//   `accessFor`, the code a request of that person runs, with the tenant's features: the run
//   reads exactly what a request of theirs would. Not a member now: `RunFailure('principal_gone')`.
// - `role` (`runAs: role`): the live role of the **published** configuration (never a draft), the
//   policy `buildServicePolicy([role])` (no condition on `user.id` allows anything), the published
//   schema, and a record store whose actor has no user and no staff id. No such role now:
//   `RunFailure('role_gone')`.
import { type Actor, platformApi, type TenantDb } from '@erp/db';
import type { RecordStore } from '@erp/records';
import type { AccessPolicy } from '@erp/records/model';
import { tenantMember } from '../auth/members.ts';
import { type AccessOptions, accessFor } from '../context.ts';
import { roleAccess } from '../role-access.ts';
import { RunFailure } from './errors.ts';

export { publishedConfig } from '../role-access.ts';

export interface RunPrincipal {
  kind: 'user' | 'role';
  userId: string | null;
  roleId: string | null;
  /** The record store the run reads and writes with. */
  store: RecordStore;
  policy: AccessPolicy;
  /** The actor of the store's audit rows; `requestId` is the one given (`wf:<run>:<step run>`). */
  actor: Actor;
}

/** Who a principal is, as a run's row names it. */
export interface PrincipalRef {
  kind: 'user' | 'role';
  userId: string | null;
  roleId: string | null;
  /** Kind `user` only: the staff member of the support session the person acts in, if any. */
  staffId?: string | null;
}

/** The columns of a run's row `principalFor` reads. */
export interface PrincipalRun {
  id: string;
  principalKind: 'user' | 'role';
  principalUserId: string | null;
  principalRoleId: string | null;
  /** The staff member of the support session that started the run; null without one. */
  startedByStaff: string | null;
}

/**
 * `staffId` is the staff member of the support session that started the run, when one did: the
 * person's writes carry it, as that session's requests do (repair F4). It gives no right.
 */
async function userPrincipal(
  db: TenantDb,
  userId: string | null,
  requestId: string,
  staffId: string | null,
  caches: AccessOptions,
): Promise<RunPrincipal> {
  if (userId === null) throw new RunFailure('principal_gone');
  const member = await tenantMember(db.tenantId, userId);
  if (!member) throw new RunFailure('principal_gone');
  const runtime = await platformApi().tenant_runtime(db.tenantId);
  const actor: Actor = { userId: member.userId, staffId, requestId };
  const person = { tenantId: db.tenantId, user: { id: member.userId } };
  const features = runtime?.features ?? [];
  const { store, policy } = await accessFor({ ...person, features, db, actor }, caches);
  return { kind: 'user', userId: member.userId, roleId: null, store, policy, actor };
}

async function rolePrincipal(
  db: TenantDb,
  roleId: string | null,
  requestId: string,
): Promise<RunPrincipal> {
  if (roleId === null) throw new RunFailure('role_gone');
  const access = await roleAccess(db, roleId, requestId);
  if (!access) throw new RunFailure('role_gone');
  const { store, policy, actor } = access;
  return { kind: 'role', userId: null, roleId, store, policy, actor };
}

/**
 * The principal `ref` names, built now, with `requestId` as its actor's request id. Throws
 * `RunFailure('principal_gone')` for a user who is not a member of the tenant now, and
 * `RunFailure('role_gone')` for a role the published configuration does not hold. `caches` replaces the
 * process's caches of a user's roles and attributes, whose entries are up to 30 seconds old.
 */
export function principalOf(
  db: TenantDb,
  ref: PrincipalRef,
  requestId: string,
  caches: AccessOptions = {},
): Promise<RunPrincipal> {
  return ref.kind === 'user'
    ? userPrincipal(db, ref.userId, requestId, ref.staffId ?? null, caches)
    : rolePrincipal(db, ref.roleId, requestId);
}

/** The principal of `run` for its step run `stepRunId`: request id `wf:<run id>:<step run id>`. */
export function principalFor(
  db: TenantDb,
  run: PrincipalRun,
  stepRunId: string,
): Promise<RunPrincipal> {
  return principalOf(
    db,
    {
      kind: run.principalKind,
      userId: run.principalUserId,
      roleId: run.principalRoleId,
      // Only a run that acts as a person carries the session's staff member; a role is nobody's.
      staffId: run.principalKind === 'user' ? run.startedByStaff : null,
    },
    `wf:${run.id}:${stepRunId}`,
  );
}
