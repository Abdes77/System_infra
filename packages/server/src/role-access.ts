// What a live role of the published configuration may do, with no user behind it
// (docs/design/part-08.md 2.36, 4.5): a workflow run with `runAs: role` acts so
// (`workflows/principal.ts`). This file imports nothing of `workflows/` or `auth/`.
import {
  ConfigConflictError,
  type EffectiveConfig,
  effectiveConfig,
  rolesOf,
  toSchemaView,
} from '@erp/config';
import { type LoadedConfig, loadConfigInput } from '@erp/config/server';
import type { Actor, TenantDb } from '@erp/db';
import { buildServicePolicy, type RoleDef } from '@erp/permissions';
import { createRecordStore, type RecordStore, type SchemaView } from '@erp/records';
import type { AccessPolicy } from '@erp/records/model';
import { withinOffer } from './limits/offer-kinds.ts';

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

export interface RoleAccess {
  /** The published configuration version the access was built from. */
  version: number;
  effective: EffectiveConfig;
  role: RoleDef;
  schema: SchemaView;
  /**
   * `buildServicePolicy([role])`: no condition on `user.id` allows anything. Narrowed to the kinds
   * of record the tenant's offer names (`limits/offer-kinds.ts`).
   */
  policy: AccessPolicy;
  /** The record store bound to the schema, the policy and the actor. */
  store: RecordStore;
  /** No user and no staff id; `requestId` is the one given. */
  actor: Actor;
}

/**
 * The access of the role `roleId` in the published configuration of the tenant of `db`, built
 * now; null for a tenant without a published configuration or without a live role of this id.
 */
export async function roleAccess(
  db: TenantDb,
  roleId: string,
  requestId: string,
): Promise<RoleAccess | null> {
  const published = await publishedConfig(db.tenantId);
  if (!published) return null;
  const { version, effective } = published;
  // One schema of the published stack: the role's tag rules are expanded with it and the store
  // reads with it (design part 12, 2.12).
  const schema = toSchemaView(effective);
  const roles = rolesOf(effective, [roleId], () => schema);
  const [role] = roles;
  if (!role) return null;
  const policy = await withinOffer(db.tenantId, buildServicePolicy(roles), schema);
  const actor: Actor = { userId: null, staffId: null, requestId };
  const store = createRecordStore({ db, schema, policy, actor });
  return { version, effective, role, schema, policy, store, actor };
}
