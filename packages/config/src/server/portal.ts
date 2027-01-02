// The access of a person of a tenant's customer portal (configuration.md §5.13, §8.3; design part 20,
// 2.13): what `loadAccess` is for a member, built from the same pieces of `loader.ts`. Always the
// published version: there is no place for a preview, a header or an attribute, and neither
// `tenant.user_roles` nor the attributes of members are read. Server only.
import { getTenantDb } from '@erp/db';
import { buildAccessPolicy } from '@erp/permissions';
import type { AccessPolicy, SchemaView } from '@erp/records/model';
import type { ResolvedConfig } from '../index.ts';
import { portalConfigFeatures } from '../portal.ts';
import { portalPolicy, type StoredRead, storedReads } from '../portal-policy.ts';
import {
  effectiveOf,
  heldRolesOf,
  type LoadedConfig,
  loadPublished,
  type RecordTypeKeys,
  requestSchemaOf,
  resolvedFor,
  withinKinds,
} from './loader.ts';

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
  /** The kinds of record the tenant adds and changes now, by key; null or absent: all. */
  recordTypes?: RecordTypeKeys;
}

export interface PortalAccess {
  /**
   * What this portal user sees, nothing their own policy does not open; shared by everybody with the
   * same roles and the same rights, so it names nobody.
   */
  config: ResolvedConfig;
  /** Every record type and field, hidden ones included, as the record store takes them. */
  schema: SchemaView;
  /**
   * What this portal user may do, by record type; the stored fields made of records their roles are
   * not known to read are hidden in it (`portalPolicy`), as they are in `config`.
   */
  policy: AccessPolicy;
  /** The published version all three come from. */
  version: number;
}

/** The stored computed fields of a published stack, read once per loaded version. */
const storedOf = new WeakMap<LoadedConfig, StoredRead[]>();

/** `storedReads` of `schema`, the one of the version `live`. */
export function storedReadsOf(live: LoadedConfig, schema: SchemaView): readonly StoredRead[] {
  const stored = storedOf.get(live) ?? storedReads(schema);
  storedOf.set(live, stored);
  return stored;
}

/**
 * The configuration, the schema and the access policy of one portal user of one tenant, from the
 * published version. Throws `ConfigConflictError` `not_provisioned` for a tenant without one.
 */
export async function loadPortalAccess(input: LoadPortalAccessInput): Promise<PortalAccess> {
  const { tenantId, portalUser, features, recordTypes } = input;
  const live = await loadPublished(getTenantDb(tenantId));
  const held = heldRolesOf(live, portalUser.roleIds, 'portal');
  const schema = requestSchemaOf(live, effectiveOf(live));
  const built = buildAccessPolicy(held, { id: portalUser.id, portalRecord: portalUser.recordId });
  // Narrowed first: what is hidden is judged by the rules that are left.
  const narrowed = withinKinds(built, schema, recordTypes);
  const policy = portalPolicy(narrowed, schema, storedReadsOf(live, schema));
  return {
    config: resolvedFor(
      tenantId,
      live,
      held,
      { id: portalUser.id },
      portalConfigFeatures(features),
      'portal',
      policy,
      recordTypes,
    ),
    schema,
    policy,
    version: live.version,
  };
}
