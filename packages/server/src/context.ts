// The access part of the request context (docs/ARCHITECTURE.md section 4, item 8): for a member
// of a tenant, `config`, `schema`, `policy` and `store` come from `loadAccess`; role assignments
// are cached 30 s per tenant and user by the role cache, the published configuration per tenant
// and version by the loader. Also the grant check of a procedure's `meta` and `permissionsVersion`.
import { createHash } from 'node:crypto';
import { ConfigConflictError, effectiveConfig, resolveConfig, toSchemaView } from '@erp/config';
import { type Access, loadAccess, loadConfigInput } from '@erp/config/server';
import { buildAccessPolicy, GRANT_KEYS } from '@erp/permissions';
import type { RoleCache } from '@erp/permissions/server';
import { createRecordStore } from '@erp/records';
import type { RequestContext } from './middleware/context.ts';

/** The request header that asks for the answer to come from the open draft (§8). */
export const PREVIEW_HEADER = 'x-config-preview';

/** The access of a tenant that has no configuration yet: no record type, no right, no grant. */
function emptyAccess(user: { id: string }, features: readonly string[]): Access {
  const input = { layers: [], doc: { schemaVersion: 1, objects: [] }, features };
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
 * `public` procedure) it is returned unchanged. The preview header is honoured only for a
 * tenant with the feature `builder` whose user holds `customize` in the published configuration.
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
  let preview = false;
  let access: Access;
  let configVersion = 0;
  try {
    access = await loadAccess(base);
    if (
      request.headers.get(PREVIEW_HEADER) === '1' &&
      ctx.features.includes('builder') &&
      access.config.grants.customize === true
    ) {
      preview = true;
      access = await loadAccess({ ...base, preview });
    }
    configVersion = (await loadConfigInput(tenant.id, { preview })).version;
  } catch (error) {
    if (!isNotProvisioned(error)) throw error;
    access = emptyAccess(base.user, ctx.features);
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
  };
}

/** Whether the user holds a grant through their roles; the check of a procedure's `meta.grant`. */
export async function holdsGrant(ctx: RequestContext, grant: string): Promise<boolean> {
  if (!(GRANT_KEYS as readonly string[]).includes(grant)) return false;
  return ctx.config?.grants[grant as (typeof GRANT_KEYS)[number]] === true;
}
