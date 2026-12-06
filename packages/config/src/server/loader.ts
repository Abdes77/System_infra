// The configuration loader (docs/contracts/configuration.md §5, §8; ARCHITECTURE.md §4 item 8):
// given a tenant and a user, the resolved configuration, the schema the record store needs and
// the user's access policy in one call. A field or record type added in a published
// configuration is usable at once: the schema is derived from the configuration, never stored.
// Server only.
import { getTenantDb, type TenantDb } from '@erp/db';
import { buildAccessPolicy, type PolicyUser } from '@erp/permissions';
import { createRoleCache, type RoleCache } from '@erp/permissions/server';
import type { AccessPolicy, SchemaView } from '@erp/records/model';
import {
  ConfigConflictError,
  type ConfigConflictReason,
  type ConfigInput,
  type ConfigLayer,
  type ConfigStack,
  type EffectiveConfig,
  effectiveConfig,
  type Pin,
  type ResolvedConfig,
  resolveConfig,
  rolesOf,
  toSchemaView,
} from '../index.ts';
import { getDraft, getPublished, layersOf } from './tenant-store.ts';

export { rolesOf, toSchemaView };

/** The stack a request is answered from: the published version, or the draft in a preview. */
export interface LoadedConfig extends ConfigStack {
  /** The published version; with a preview of an open draft, the version the draft is based on. */
  version: number;
  /** The pins of that version or draft. */
  pins: readonly Pin[];
  /** True when the stack is an open draft. */
  draft: boolean;
}
export interface LoadConfigOptions {
  /** Answer from the open draft; with no open draft the published version answers (§8.3). */
  preview?: boolean;
}

/** The published inputs kept per tenant and version; only the newest version of a tenant is kept. */
const PUBLISHED_MAX = 1000;
const published = new Map<string, LoadedConfig>();
/** The effective configuration of a loaded stack, computed once per loaded object. */
const effectives = new WeakMap<LoadedConfig, EffectiveConfig>();

const notProvisioned = (): ConfigConflictError =>
  new ConfigConflictError('not_provisioned' satisfies ConfigConflictReason);

async function publishedVersion(db: TenantDb): Promise<number | null> {
  const rows = await db.read((tx) => tx.query(`select published_version from tenant.config_state`));
  return rows[0] ? Number(rows[0].published_version) : null;
}

function remember(tenantId: string, loaded: LoadedConfig): void {
  published.delete(tenantId);
  published.set(tenantId, loaded);
  while (published.size > PUBLISHED_MAX) {
    const oldest = published.keys().next().value;
    if (oldest === undefined) break;
    published.delete(oldest);
  }
}

async function loadPublished(db: TenantDb): Promise<LoadedConfig> {
  const version = await publishedVersion(db);
  if (version === null) throw notProvisioned();
  const hit = published.get(db.tenantId);
  if (hit && hit.version === version) return hit;
  const found = await getPublished(db);
  if (!found) throw notProvisioned();
  const loaded: LoadedConfig = {
    version: found.version,
    pins: found.pins,
    draft: false,
    layers: await layersOf(found.pins),
    doc: found.doc,
  };
  remember(db.tenantId, loaded);
  return loaded;
}

/**
 * The stack of the tenant: the published version, whose template documents are fetched once
 * per process and whose input is kept per tenant and version; or, with `preview`, the open
 * draft. Throws `ConfigConflictError` `not_provisioned` for a tenant without a configuration.
 */
export async function loadConfigInput(
  tenantId: string,
  options: LoadConfigOptions = {},
): Promise<LoadedConfig> {
  const db = getTenantDb(tenantId);
  if (options.preview === true) {
    const view = await getDraft(db);
    if (!view) throw notProvisioned();
    if (view.open) {
      const layers: ConfigLayer[] = await layersOf(view.pins);
      return {
        version: view.baseVersion,
        pins: view.pins,
        draft: true,
        layers,
        doc: view.doc,
      };
    }
  }
  return loadPublished(db);
}

function effectiveOf(loaded: LoadedConfig): EffectiveConfig {
  let effective = effectives.get(loaded);
  if (!effective) {
    effective = effectiveConfig(loaded);
    effectives.set(loaded, effective);
  }
  return effective;
}

export interface LoadAccessInput {
  tenantId: string;
  user: PolicyUser;
  /** The feature keys that are on for the tenant. */
  features: readonly string[];
  preview?: boolean;
  /** The cache of role assignments; default one shared by the process (30 s, R11). */
  roles?: RoleCache;
}
export interface Access {
  /** What this user sees (§5). */
  config: ResolvedConfig;
  /** Every record type and field, hidden ones included, as the record store takes them. */
  schema: SchemaView;
  /** What this user may do, by record type. */
  policy: AccessPolicy;
}

const sharedRoles = createRoleCache();

/** The configuration, the schema and the access policy of one user of one tenant. */
export async function loadAccess(input: LoadAccessInput): Promise<Access> {
  const { tenantId, user, features } = input;
  const db = getTenantDb(tenantId);
  const loaded = await loadConfigInput(tenantId, { preview: input.preview === true });
  const roleIds = user.id === null ? [] : await (input.roles ?? sharedRoles).get(db, user.id);
  const configInput: ConfigInput = { layers: loaded.layers, doc: loaded.doc, features };
  const config = resolveConfig(configInput, roleIds, user);
  const effective = effectiveOf(loaded);
  return {
    config,
    schema: toSchemaView(effective),
    policy: buildAccessPolicy(user.id === null ? [] : rolesOf(effective, roleIds), user),
  };
}

/** For tests: forget the published inputs and the shared role cache. */
export function resetLoaderCaches(): void {
  published.clear();
  sharedRoles.clear();
}
