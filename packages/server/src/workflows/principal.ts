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
import {
  ConfigConflictError,
  type EffectiveConfig,
  effectiveConfig,
  rolesOf,
  toSchemaView,
} from '@erp/config';
import { type LoadedConfig, loadConfigInput } from '@erp/config/server';
import { type Actor, platformApi, type TenantDb } from '@erp/db';
import { buildServicePolicy } from '@erp/permissions';
import { createRecordStore, type RecordStore } from '@erp/records';
import type { AccessPolicy } from '@erp/records/model';
import { tenantMember } from '../auth/members.ts';
import { accessFor } from '../context.ts';
import { RunFailure } from './errors.ts';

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
}

/** The columns of a run's row `principalFor` reads. */
export interface PrincipalRun {
  id: string;
  principalKind: 'user' | 'role';
  principalUserId: string | null;
  principalRoleId: string | null;
}

/** The effective configuration of a loaded stack, computed once per loaded object. */
const effectives = new WeakMap<LoadedConfig, EffectiveConfig>();

/**
 * The tenant's **published** configuration (never a draft or a preview): its version and its live
 * objects. Null for a tenant without a configuration.
 */
export async function publishedConfig(
  tenantId: string,
): Promise<{ version: number; effective: EffectiveConfig } | null> {
  let loaded: LoadedConfig;
  try {
    loaded = await loadConfigInput(tenantId);
  } catch (error) {
    if (error instanceof ConfigConflictError && error.reason === 'not_provisioned') return null;
    throw error;
  }
  let effective = effectives.get(loaded);
  if (!effective) {
    effective = effectiveConfig(loaded);
    effectives.set(loaded, effective);
  }
  return { version: loaded.version, effective };
}

async function userPrincipal(
  db: TenantDb,
  userId: string | null,
  requestId: string,
): Promise<RunPrincipal> {
  if (userId === null) throw new RunFailure('principal_gone');
  const member = await tenantMember(db.tenantId, userId);
  if (!member) throw new RunFailure('principal_gone');
  const runtime = await platformApi().tenant_runtime(db.tenantId);
  const actor: Actor = { userId: member.userId, staffId: null, requestId };
  const { store, policy } = await accessFor({
    tenantId: db.tenantId,
    user: { id: member.userId },
    features: runtime?.features ?? [],
    db,
    actor,
  });
  return { kind: 'user', userId: member.userId, roleId: null, store, policy, actor };
}

async function rolePrincipal(
  db: TenantDb,
  roleId: string | null,
  requestId: string,
): Promise<RunPrincipal> {
  if (roleId === null) throw new RunFailure('role_gone');
  const published = await publishedConfig(db.tenantId);
  if (!published) throw new RunFailure('role_gone');
  const { effective } = published;
  // One schema of the published stack: the role's tag rules are expanded with it and the store
  // reads with it (design part 12, 2.12).
  const schema = toSchemaView(effective);
  const roles = rolesOf(effective, [roleId], () => schema);
  if (roles.length === 0) throw new RunFailure('role_gone');
  const policy = buildServicePolicy(roles);
  const actor: Actor = { userId: null, staffId: null, requestId };
  const store = createRecordStore({ db, schema, policy, actor });
  return { kind: 'role', userId: null, roleId, store, policy, actor };
}

/**
 * The principal `ref` names, built now, with `requestId` as its actor's request id. Throws
 * `RunFailure('principal_gone')` for a user who is not a member of the tenant now, and
 * `RunFailure('role_gone')` for a role the published configuration does not hold.
 */
export function principalOf(
  db: TenantDb,
  ref: PrincipalRef,
  requestId: string,
): Promise<RunPrincipal> {
  return ref.kind === 'user'
    ? userPrincipal(db, ref.userId, requestId)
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
    { kind: run.principalKind, userId: run.principalUserId, roleId: run.principalRoleId },
    `wf:${run.id}:${stepRunId}`,
  );
}
