// The access part of the request context (docs/ARCHITECTURE.md section 4, item 8): for a member
// of a tenant, `config`, `schema`, `policy` and `store` come from `loadAccess`; role assignments
// are cached 30 s per tenant and user by the role cache, the published configuration per tenant
// and version by the loader. Also the preview rules (configuration.md §8.2, §8.3), the grant check
// of a procedure's `meta` and `permissionsVersion`.
import { createHash } from 'node:crypto';
import {
  CONFIG_SCHEMA_VERSION,
  ConfigConflictError,
  effectiveConfig,
  resolveConfig,
  toSchemaView,
} from '@erp/config';
import { type Access, loadAccess, loadConfigInput, type PreviewOptions } from '@erp/config/server';
import {
  buildAccessPolicy,
  CONFIG_GRANT_KEYS,
  GRANT_KEYS,
  type GrantKey,
  type Grants,
} from '@erp/permissions';
import type { RoleCache } from '@erp/permissions/server';
import { createRecordStore } from '@erp/records';
import { noGrants, type RequestContext } from './middleware/context.ts';

/** The request header that asks for the answer to come from the open draft (§8). */
export const PREVIEW_HEADER = 'x-config-preview';
/** The values of `PREVIEW_HEADER`: a read-only preview, and one with live actions (§8.3). */
export const PREVIEW_VALUES = { readOnly: '1', live: 'live' } as const;
/** The request header of a preview as roles: role ids separated by commas (§8.3). */
export const PREVIEW_ROLES_HEADER = 'x-config-preview-roles';
/** The most role ids `PREVIEW_ROLES_HEADER` may name. */
export const PREVIEW_ROLES_MAX = 50;
/** The feature that lets a preview be one as roles. */
export const ROLE_PREVIEW_FEATURE = 'builder.role_preview';
const ROLE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * configuration.md §8.2, §8.3: whether a request is a preview and how it is answered, from the
 * header, the tenant's features and the user's grants in the **published** configuration.
 * Null (the header ignored, no error) unless the header is `1` or `live`, the tenant has the
 * feature `builder` and the user holds one of the five `config.*` grants. A holder of
 * `config.publish` previews the whole draft, anyone else the published configuration with the
 * draft's pages, navigation items and theme; every preview is read-only unless the header is
 * `live` and the user holds `config.publish`.
 */
export function previewOptions(
  header: string | null,
  features: readonly string[],
  grants: Grants,
): PreviewOptions | null {
  if (header !== PREVIEW_VALUES.readOnly && header !== PREVIEW_VALUES.live) return null;
  if (!features.includes('builder')) return null;
  if (!CONFIG_GRANT_KEYS.some((key) => grants[key] === true)) return null;
  const publisher = grants['config.publish'] === true;
  return {
    stack: publisher ? 'full' : 'pages',
    readOnly: !(publisher && header === PREVIEW_VALUES.live),
  };
}

/**
 * configuration.md §8.3: the role ids of `PREVIEW_ROLES_HEADER`, for a request that is a preview
 * (`previewOptions`) of a tenant with the feature `builder.role_preview`. Null (the header
 * ignored, no error) for no header, no preview, no feature, or a value that is not 1 to 50
 * lower-case UUIDs separated by commas (space around an id is allowed); an id named twice counts
 * once. Whether an id names a live role is for `loadAccess` to say, on the preview stack.
 */
export function previewRoles(
  header: string | null,
  preview: PreviewOptions | null,
  features: readonly string[],
): string[] | null {
  if (header === null || preview === null) return null;
  if (!features.includes(ROLE_PREVIEW_FEATURE)) return null;
  const ids = header.split(',').map((part) => part.trim());
  if (ids.length > PREVIEW_ROLES_MAX || !ids.every((id) => ROLE_ID.test(id))) return null;
  return [...new Set(ids)];
}

/** The access of a tenant that has no configuration yet: no record type, no right, no grant. */
function emptyAccess(user: { id: string }, features: readonly string[]): Access {
  const input = {
    layers: [],
    doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] },
    features,
  };
  return {
    config: resolveConfig(input, [], user),
    schema: toSchemaView(effectiveConfig(input)),
    policy: buildAccessPolicy([], user),
  };
}

const isNotProvisioned = (error: unknown): boolean =>
  error instanceof ConfigConflictError && error.reason === 'not_provisioned';

/**
 * A number that changes whenever the roles a user holds, or the configuration their rules come
 * from, change: the first 31 bits of a hash of the role ids and the configuration version.
 */
export function permissionsVersion(roleIds: readonly string[], configVersion: number): number {
  const digest = createHash('sha256')
    .update(JSON.stringify([[...roleIds].sort(), configVersion]))
    .digest();
  return digest.readUInt32BE(0) & 0x7fffffff;
}

export interface AccessOptions {
  /** The cache of role assignments; default the loader's shared one. */
  roles?: RoleCache | undefined;
}

/**
 * The context with its access parts. Without a tenant, a member and a database (an `app` or
 * `public` procedure) it is returned unchanged. `grants` are always the user's own grants of the
 * access loaded without preview: the published configuration (all `false` for a tenant without
 * one), whatever the preview header asks. Whether the request is a preview, and which stack and
 * policy answer it, is decided from those grants only (`previewOptions`); the record store of
 * the request is built from the policy `loadAccess` returned for that stack, so a read-only
 * preview refuses every record write. A preview as roles (`previewRoles`) is answered with the
 * configuration of those roles and a read-only policy that never allows more than the user's own.
 */
export async function withAccess(
  ctx: RequestContext,
  request: Request,
  options: AccessOptions = {},
): Promise<RequestContext> {
  const { tenant, user, db } = ctx;
  if (!tenant || !user || !db) return ctx;
  const base = {
    tenantId: tenant.id,
    user: { id: user.id },
    features: ctx.features,
    ...(options.roles ? { roles: options.roles } : {}),
  };
  let access: Access;
  let configVersion = 0;
  let grants: Grants = noGrants();
  try {
    access = await loadAccess(base);
    // Read once, from the published configuration, before a preview can replace `access`.
    grants = { ...access.config.grants };
    const preview = previewOptions(request.headers.get(PREVIEW_HEADER), ctx.features, grants);
    const asRoles = previewRoles(request.headers.get(PREVIEW_ROLES_HEADER), preview, ctx.features);
    if (preview)
      access = await loadAccess({ ...base, preview: asRoles ? { ...preview, asRoles } : preview });
    configVersion = (await loadConfigInput(tenant.id, preview ? { preview } : {})).version;
  } catch (error) {
    if (!isNotProvisioned(error)) throw error;
    access = emptyAccess(base.user, ctx.features);
    grants = noGrants();
  }
  const store = createRecordStore({
    db,
    schema: access.schema,
    policy: access.policy,
    actor: ctx.actor,
  });
  return {
    ...ctx,
    config: access.config,
    schema: access.schema,
    policy: access.policy,
    store,
    configVersion,
    grants,
  };
}

/**
 * Whether the user holds a grant in the published configuration; the check of a procedure's
 * `meta.grant`. Reads `ctx.grants` and nothing else (never `ctx.config`, which a preview fills
 * from the draft).
 */
export async function holdsGrant(ctx: RequestContext, grant: string): Promise<boolean> {
  if (!(GRANT_KEYS as readonly string[]).includes(grant)) return false;
  return ctx.grants[grant as GrantKey] === true;
}
