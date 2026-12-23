// The access of a person of a tenant's customer portal (configuration.md §5.12, §8.3; design part 20,
// 2.13): what `loadAccess` is for a member, built from the same pieces of `loader.ts`. Always the
// published version: there is no place for a preview, a header or an attribute, and neither
// `tenant.user_roles` nor the attributes of members are read. Server only.
import { getTenantDb } from '@erp/db';
import { buildAccessPolicy } from '@erp/permissions';
import type { AccessPolicy, SchemaView } from '@erp/records/model';
import type { ResolvedConfig } from '../index.ts';
import { portalConfigFeatures } from '../portal.ts';
import { effectiveOf, heldRolesOf, loadPublished, requestSchemaOf, resolvedFor } from './loader.ts';

export interface LoadPortalAccessInput {
  tenantId: string;
  /** The columns of the portal user's own row, as the request's session read gave them. */
  portalUser: {
    id: string;
    /** The record they stand for (`user.portalRecord`), or null. */
    recordId: string | null;
    /** Only the published portal roles among them count. */
    roleIds: readonly string[];
  };
  /** The feature keys that are on for the tenant; `portalConfigFeatures` of them are used. */
  features: readonly string[];
}

export interface PortalAccess {
  /** What this portal user sees; shared by everybody with the same roles, so it names nobody. */
  config: ResolvedConfig;
  /** Every record type and field, hidden ones included, as the record store takes them. */
  schema: SchemaView;
  /** What this portal user may do, by record type. */
  policy: AccessPolicy;
  /** The published version all three come from. */
  version: number;
}

/**
 * The configuration, the schema and the access policy of one portal user of one tenant, from the
 * published version. Throws `ConfigConflictError` `not_provisioned` for a tenant without one.
 */
export async function loadPortalAccess(input: LoadPortalAccessInput): Promise<PortalAccess> {
  const { tenantId, portalUser, features } = input;
  const live = await loadPublished(getTenantDb(tenantId));
  const held = heldRolesOf(live, portalUser.roleIds, 'portal');
  return {
    config: resolvedFor(
      tenantId,
      live,
      held,
      { id: portalUser.id },
      portalConfigFeatures(features),
      'portal',
    ),
    schema: requestSchemaOf(live, effectiveOf(live)),
    policy: buildAccessPolicy(held, { id: portalUser.id, portalRecord: portalUser.recordId }),
    version: live.version,
  };
}
