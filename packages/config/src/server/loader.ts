// The configuration loader (docs/contracts/configuration.md §5, §8; ARCHITECTURE.md §4 item 8):
// given a tenant and a user, the resolved configuration, the schema the record store needs and
// the user's access policy in one call. A field or record type added in a published
// configuration is usable at once: the schema is derived from the configuration, never stored.
// Server only.
import { getTenantDb, type TenantDb } from '@erp/db';
import {
  buildAccessPolicy,
  grantsOf,
  intersectPolicies,
  type PolicyUser,
  type RoleDef,
  RULE_ACTIONS,
  readOnlyPolicy,
  type UserAttributes,
  usesRoleVars,
} from '@erp/permissions';
import {
  type AttributeCache,
  createAttributeCache,
  createRoleCache,
  type RoleCache,
} from '@erp/permissions/server';
import type { AccessPolicy, SchemaView } from '@erp/records/model';
import {
  addedTypeIds,
  ConfigConflictError,
  type ConfigConflictReason,
  type ConfigInput,
  type ConfigLayer,
  type ConfigStack,
  type EffectiveConfig,
  effectiveConfig,
  heldRolesWithNewTypes,
  limitedPolicy,
  type Pin,
  parseConfigDoc,
  previewDoc,
  type ResolvedConfig,
  resolveConfig,
  rolesOf,
  type ThemeBody,
  toSchemaView,
} from '../index.ts';
import { getDraft, getPublished } from './store.ts';
import { layersOf, newRecordTypesOf, type TypesWrittenByOthers } from './tenant-store.ts';

export { rolesOf, toSchemaView };

/**
 * How a preview is answered (configuration.md §8.3): `full`, the whole open draft (a holder of
 * `config.publish`); `pages`, the published version with the draft's pages, navigation items and
 * theme laid over its document (`previewDoc`). `readOnly`: the access policy refuses every write.
 * `asRoles`: a preview as these roles (§8.3): the ids of live roles of the preview stack count,
 * others are ignored; with none of them left it is the preview of the user's own roles.
 */
export interface PreviewOptions {
  stack: 'full' | 'pages';
  readOnly: boolean;
  asRoles?: string[];
}

/** The stack a request is answered from: the published version, or a preview of the draft. */
export interface LoadedConfig extends ConfigStack {
  /** The published version; with a `full` preview of an open draft, the version it is based on. */
  version: number;
  /** The pins of that version or draft; a `pages` preview has the published pins. */
  pins: readonly Pin[];
  /** True when the stack holds entries of an open draft. */
  draft: boolean;
}
export interface LoadConfigOptions {
  /** Answer from the open draft; with no open draft the published version answers (§8.3). */
  preview?: PreviewOptions | undefined;
}

/** The published inputs kept per tenant and version; only the newest version of a tenant is kept. */
const PUBLISHED_MAX = 1000;
const published = new Map<string, LoadedConfig>();
/** The effective configuration of a loaded stack, computed once per loaded object. */
const effectives = new WeakMap<ConfigStack, EffectiveConfig>();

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
 * per process and whose input is kept per tenant and version; or, with `preview` and an open
 * draft, the stack of that preview (`full` or `pages`, see `PreviewOptions`). Throws
 * `ConfigConflictError` `not_provisioned` for a tenant without a configuration.
 */
export async function loadConfigInput(
  tenantId: string,
  options: LoadConfigOptions = {},
): Promise<LoadedConfig> {
  const db = getTenantDb(tenantId);
  const preview = options.preview;
  if (preview !== undefined) {
    const view = await getDraft(db);
    if (!view) throw notProvisioned();
    if (view.open && preview.stack === 'full') {
      const layers: ConfigLayer[] = await layersOf(view.pins);
      return {
        version: view.baseVersion,
        pins: view.pins,
        draft: true,
        layers,
        doc: view.doc,
      };
    }
    if (view.open) {
      // `pages`: the published layers and pins; of the draft only its pages, navigation items
      // and theme, so roles, record types and fields are the published ones.
      const base = await loadPublished(db);
      return {
        version: base.version,
        pins: base.pins,
        draft: true,
        layers: base.layers,
        doc: previewDoc(parseConfigDoc(base.doc), parseConfigDoc(view.doc)),
      };
    }
  }
  return loadPublished(db);
}

/** The live theme of a loaded published stack, computed once per loaded object (null: none). */
const themes = new WeakMap<LoadedConfig, ThemeBody | null>();

/**
 * The live `theme` object of the tenant's published version, never of a draft: the one with the
 * smallest id, as the stack rules keep it (a valid stack has at most one). Kept with the
 * published input of the tenant and its version, frozen. Null for a tenant without a
 * configuration or without a live theme.
 */
export async function loadTheme(tenantId: string): Promise<ThemeBody | null> {
  let loaded: LoadedConfig;
  try {
    loaded = await loadPublished(getTenantDb(tenantId));
  } catch (error) {
    if (error instanceof ConfigConflictError && error.reason === 'not_provisioned') return null;
    throw error;
  }
  if (themes.has(loaded)) return themes.get(loaded) ?? null;
  const live = effectiveOf(loaded)
    .objects.filter((o) => o.kind === 'theme')
    .sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  const first = live[0];
  const theme = first ? deepFreeze(structuredClone(first.body as ThemeBody)) : null;
  themes.set(loaded, theme);
  return theme;
}

function effectiveOf(loaded: ConfigStack): EffectiveConfig {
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
  /** A preview (§8.3); absent: the published version. */
  preview?: PreviewOptions | undefined;
  /** The cache of role assignments; default one shared by the process (30 s, R11). */
  roles?: RoleCache;
  /**
   * The cache of the user's attributes (design part 12, 2.8; permissions.md §7.5); default one
   * shared by the process (30 s, 10,000 entries). Read only when `roleVarsUsed` of the stack.
   */
  attributes?: AttributeCache;
  /**
   * Read for a `full` preview whose draft adds record types (§8.4). Absent: no such type counts as
   * new, so the preview may not use it.
   */
  typesWrittenByOthers?: TypesWrittenByOthers | undefined;
}
export interface Access {
  /** What this user sees (§5). */
  config: ResolvedConfig;
  /** Every record type and field, hidden ones included, as the record store takes them. */
  schema: SchemaView;
  /** What this user may do, by record type. */
  policy: AccessPolicy;
  /**
   * The user's attributes the policy was built with (`getUserAttributes` of the tenant's own
   * database, through the attribute cache); null when none were read: nobody signed in, or no
   * live role of the stack has a condition with a role variable.
   */
  attributes: UserAttributes | null;
}

const sharedRoles = createRoleCache();
/** The process-wide cache of user attributes: 30 s and 10,000 entries, like `sharedRoles`. */
const sharedAttributes = createAttributeCache();

/** The most resolved configurations kept per process; the least recently used goes first. */
const RESOLVED_MAX = 500;
/** A resolved configuration larger than this as JSON (bytes) is computed again each time. */
const RESOLVED_MAX_BYTES = 2 * 1024 * 1024;
/**
 * The resolved configurations of published requests, least recently used first (a `Map` keeps
 * insertion order and a hit moves its entry to the end). Never read and never written for a
 * preview. Nothing in a result depends on the user beyond `id === null` (`resolveConfig` reads
 * `user` only through `buildAccessPolicy`, which gives an empty policy for `null`), and a user
 * with `id: null` holds no roles, so the held role ids stand for the user.
 */
const resolvedCache = new Map<string, ResolvedConfig>();
let resolvedRuns = 0;
let resolvedHits = 0;

/**
 * The key of a resolved configuration: tenant id, published version, the feature keys sorted
 * (each once: `resolveConfig` reads them as a set) and the ids of the held roles sorted. It is
 * the JSON text of that list of four, so no two different inputs give one string: JSON writes
 * every string in quotes with its own quotes and backslashes escaped, so no id or feature key,
 * whatever characters it holds, can run into its neighbour or into the next part.
 */
function resolvedKey(
  tenantId: string,
  version: number,
  features: readonly string[],
  heldRoleIds: readonly string[],
): string {
  const sorted = (list: readonly string[]) => [...new Set(list)].sort();
  return JSON.stringify([tenantId, version, sorted(features), sorted(heldRoleIds)]);
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/**
 * Keeps a result and returns what to hand out. A kept result is a deep copy, frozen: the result
 * of `resolveConfig` shares parts (page trees, conditions) with the loaded documents, and nobody
 * who holds the answer may change what the next request gets. A result over the size limit is
 * returned as it is and not kept.
 */
function keepResolved(key: string, result: ResolvedConfig): ResolvedConfig {
  if (Buffer.byteLength(JSON.stringify(result)) > RESOLVED_MAX_BYTES) return result;
  const kept = deepFreeze(structuredClone(result));
  resolvedCache.set(key, kept);
  while (resolvedCache.size > RESOLVED_MAX) {
    const oldest = resolvedCache.keys().next().value;
    if (oldest === undefined) break;
    resolvedCache.delete(oldest);
  }
  return kept;
}

/** The most expanded role sets kept per stack; the least recently used goes first. */
const EXPANDED_MAX = 500;
/**
 * What a loaded stack keeps for its roles: the schema of that stack with its tag unions
 * (`toSchemaView`, made when a held role first carries a tag rule) and, by the sorted ids of the
 * held roles, those roles with their tag rules expanded (design part 12, 2.12), least recently
 * used first, frozen. Keyed by the stack object, which `loadConfigInput` keeps per tenant and
 * published version: a new version, another tenant or a preview (its own object each time) never
 * reads another stack's entry, and an entry goes with its stack.
 */
interface StackRoles {
  schema: SchemaView | undefined;
  roles: Map<string, readonly RoleDef[]>;
}
let stackRoles = new WeakMap<ConfigStack, StackRoles>();
let expansionRuns = 0;
let expansionHits = 0;

/**
 * `rolesOf` of the stack for these role ids, with the tag rules expanded with the schema of the
 * same stack, computed once per stack object and role set (an id given twice counts once).
 */
function heldRolesOf(loaded: ConfigStack, roleIds: readonly string[]): readonly RoleDef[] {
  let entry = stackRoles.get(loaded);
  if (!entry) {
    entry = { schema: undefined, roles: new Map() };
    stackRoles.set(loaded, entry);
  }
  const key = JSON.stringify([...new Set(roleIds)].sort());
  const hit = entry.roles.get(key);
  if (hit) {
    entry.roles.delete(key);
    entry.roles.set(key, hit);
    expansionHits += 1;
    return hit;
  }
  expansionRuns += 1;
  const effective = effectiveOf(loaded);
  const kept = entry;
  const schemaOf = (): SchemaView => {
    kept.schema ??= toSchemaView(effective);
    return kept.schema;
  };
  // A deep copy, frozen: an unexpanded role shares its rules with the loaded documents.
  const roles = deepFreeze(structuredClone(rolesOf(effective, roleIds, schemaOf)));
  entry.roles.set(key, roles);
  while (entry.roles.size > EXPANDED_MAX) {
    const oldest = entry.roles.keys().next().value;
    if (oldest === undefined) break;
    entry.roles.delete(oldest);
  }
  return roles;
}

/**
 * How often `loadAccess` expanded the tag rules of a role set and how often the per-stack cache
 * answered, since the last reset (T12DS11 measures K3 with it).
 */
export function roleExpansionStats(): { expanded: number; hits: number } {
  return { expanded: expansionRuns, hits: expansionHits };
}

/** How often `resolveConfig` ran for `loadAccess` and how often the cache answered, since the last reset. */
export function loaderStats(): { resolved: number; hits: number } {
  return { resolved: resolvedRuns, hits: resolvedHits };
}

/**
 * The configuration, the schema and the access policy of one user of one tenant. The user's
 * policy on the whole draft (a `full` preview of an open draft) is the one of `withinLiveRoles`:
 * never more than their published roles allow. With a read-only preview the policy is
 * `readOnlyPolicy` of the user's policy on the preview stack.
 * With a preview as roles (`preview.asRoles`, at least one of them a live role of the preview
 * stack) the configuration is resolved as those roles and the policy is `readOnlyPolicy` of the
 * intersection of the user's own policy and the policy of those roles, both on the preview
 * stack, whatever `readOnly` says: it never allows more than the user's own policy, and nothing
 * is written. The user keeps their own id, so "own records" are the user's. The configuration of a
 * `full` preview names the record types, fields and actions of that policy (before it is made
 * read-only), so nothing in it offers what the store then refuses to this user.
 */
export async function loadAccess(input: LoadAccessInput): Promise<Access> {
  const { tenantId, features } = input;
  // Only the id: attribute members a caller put on `input.user` are dropped here, so the policy's
  // attributes come from the tenant's own database and nowhere else (design part 12, 5.4).
  const user: PolicyUser = { id: input.user.id };
  const db = getTenantDb(tenantId);
  const loaded = await loadConfigInput(tenantId, { preview: input.preview });
  const roleIds = user.id === null ? [] : await (input.roles ?? sharedRoles).get(db, user.id);
  // The published stack beside an open draft previewed whole: the live roles bound the policy.
  const live = input.preview?.stack === 'full' && loaded.draft ? await loadPublished(db) : null;
  const attributes =
    user.id === null
      ? null
      : ((await holderAttributes(loaded, db, user.id, input.attributes)) ??
        (live ? await holderAttributes(live, db, user.id, input.attributes) : null));
  // The user the policies are built for; `resolveConfig` gets `user`, never the attributes.
  const member: PolicyUser = attributes === null ? user : { ...attributes, id: user.id };
  const configInput: ConfigInput = { layers: loaded.layers, doc: loaded.doc, features };
  const effective = effectiveOf(loaded);
  const held = user.id === null ? [] : heldRolesOf(loaded, roleIds);
  const schema = toSchemaView(effective);
  const own = buildAccessPolicy(held, member);
  const liveHeld = live && user.id !== null ? heldRolesOf(live, roleIds) : [];
  const policy =
    live === null
      ? own
      : await withinLiveRoles(
          { policy: own, schema },
          effective,
          live,
          liveHeld,
          member,
          db,
          input,
        );
  const viewed =
    input.preview?.asRoles && user.id !== null ? heldRolesOf(loaded, input.preview.asRoles) : [];
  if (viewed.length > 0) {
    resolvedRuns += 1;
    const both = intersectPolicies(policy, buildAccessPolicy(viewed, member));
    const viewedIds = viewed.map((r) => r.id);
    return {
      // A `pages` preview has the published roles, and its configuration is theirs as it is.
      config:
        input.preview?.stack === 'full'
          ? resolveConfig(configInput, viewedIds, user, {
              policy: both,
              roles: [...viewed, ...held, ...liveHeld],
            })
          : resolveConfig(configInput, viewedIds, user),
      schema,
      policy: readOnlyPolicy(both),
      attributes,
    };
  }
  if (live !== null) resolvedRuns += 1;
  return {
    config:
      live === null
        ? resolvedFor(input, loaded, configInput, roleIds, held, user)
        : resolveConfig(configInput, roleIds, user, { policy, roles: [...held, ...liveHeld] }),
    schema,
    policy: input.preview?.readOnly === true ? readOnlyPolicy(policy) : policy,
    attributes,
  };
}

/**
 * configuration.md §8.4: the user's policy on the whole draft within what their published roles
 * allow (`limitedPolicy`). On a record type only the draft has, the published roles count as the
 * publish check counts them (§7.14): one that grants `config.edit.data` allows the four actions
 * when no version ever held the type and nobody else ever wrote a record of it. That is read from
 * the database only when the draft adds such a type and the user could use it.
 */
async function withinLiveRoles(
  draft: { policy: AccessPolicy; schema: SchemaView },
  draftConfig: EffectiveConfig,
  live: LoadedConfig,
  liveHeld: readonly RoleDef[],
  member: PolicyUser,
  db: TenantDb,
  { typesWrittenByOthers }: Pick<LoadAccessInput, 'typesWrittenByOthers'>,
): Promise<AccessPolicy> {
  const liveConfig = effectiveOf(live);
  const liveSchema = toSchemaView(liveConfig);
  const added = addedTypeIds(liveConfig, draftConfig).filter((id) =>
    Object.hasOwn(draft.policy.types, id),
  );
  const created =
    added.length > 0 &&
    member.id !== null &&
    typesWrittenByOthers !== undefined &&
    grantsOf(liveHeld)['config.edit.data']
      ? await newRecordTypesOf(db, added, member.id, typesWrittenByOthers)
      : [];
  if (created.length === 0) {
    const policy = buildAccessPolicy(liveHeld, member);
    return limitedPolicy(draft, { policy, schema: liveSchema });
  }
  // Without their `rules`: what a new type checks on a save is the draft's, never a live rule.
  const newTypes = draft.schema.types
    .filter((t) => created.includes(t.id))
    .map(({ rules: _rules, ...type }) => type);
  const schema: SchemaView = { ...liveSchema, types: [...liveSchema.types, ...newTypes] };
  const heldIds = liveHeld.map((r) => r.id);
  const roles = heldRolesWithNewTypes(liveConfig, heldIds, created, () => schema);
  return limitedPolicy(draft, { policy: buildAccessPolicy(roles, member), schema });
}

/** Whether a stack has a live role with a role variable, computed once per stack object. */
const roleVarFlags = new WeakMap<ConfigStack, boolean>();

/**
 * Whether some live role of the stack allows an action with a condition that names a role
 * variable (design part 12, 2.7, 2.8), read from the raw rules as stored (`usesRoleVars`). For a
 * published version it is computed once per tenant and version (the stack object `loadConfigInput`
 * keeps); a preview computes it on its own stack. Without it no attribute is read.
 */
export function roleVarsUsed(stack: ConfigStack): boolean {
  const known = roleVarFlags.get(stack);
  if (known !== undefined) return known;
  const flag = effectiveOf(stack).objects.some((o) => {
    if (o.kind !== 'role') return false;
    const rules: unknown = (o.body as { rules?: unknown }).rules;
    if (typeof rules !== 'object' || rules === null) return false;
    return Object.values(rules).some((rule: unknown) => {
      if (typeof rule !== 'object' || rule === null) return false;
      const fields = rule as Record<string, unknown>;
      const named: unknown = Object.hasOwn(fields, 'actions') ? fields.actions : undefined;
      const candidates: unknown[] = RULE_ACTIONS.map((action) =>
        Object.hasOwn(fields, action) ? fields[action] : undefined,
      );
      // Named actions (design part 12, 2.14) carry conditions as the four do.
      if (typeof named === 'object' && named !== null) candidates.push(...Object.values(named));
      return candidates.some((r) => {
        if (typeof r !== 'object' || r === null) return false;
        const { allow, when } = r as { allow?: unknown; when?: unknown };
        return allow === true && usesRoleVars(when);
      });
    });
  });
  roleVarFlags.set(stack, flag);
  return flag;
}

/**
 * The attributes of `userId` that a policy on `stack` needs: `getUserAttributes` of `db` (the
 * tenant's own database) through the attribute cache (default the process-wide one, 30 s) when
 * `roleVarsUsed(stack)`, else null and nothing is read. The request path, a job reading as a
 * member and the workflow publish check all read them here.
 */
export async function holderAttributes(
  stack: ConfigStack,
  db: TenantDb,
  userId: string,
  cache: AttributeCache = sharedAttributes,
): Promise<UserAttributes | null> {
  if (!roleVarsUsed(stack)) return null;
  return cache.get(db, userId);
}

/**
 * The resolved configuration for the held roles: from the cache, or computed and kept. A preview
 * never reads or writes the cache, whatever its members.
 */
function resolvedFor(
  input: LoadAccessInput,
  loaded: LoadedConfig,
  configInput: ConfigInput,
  roleIds: readonly string[],
  held: readonly { id: string }[],
  user: PolicyUser,
): ResolvedConfig {
  if (input.preview !== undefined || loaded.draft) {
    resolvedRuns += 1;
    return resolveConfig(configInput, roleIds, user);
  }
  const key = resolvedKey(
    input.tenantId,
    loaded.version,
    input.features,
    held.map((r) => r.id),
  );
  const hit = resolvedCache.get(key);
  if (hit) {
    resolvedCache.delete(key);
    resolvedCache.set(key, hit);
    resolvedHits += 1;
    return hit;
  }
  resolvedRuns += 1;
  return keepResolved(key, resolveConfig(configInput, roleIds, user));
}

/**
 * For tests: forget the published inputs, the resolved configurations, the expanded roles, the
 * shared role cache and the shared attribute cache.
 */
export function resetLoaderCaches(): void {
  published.clear();
  resolvedCache.clear();
  resolvedRuns = 0;
  resolvedHits = 0;
  stackRoles = new WeakMap();
  expansionRuns = 0;
  expansionHits = 0;
  sharedRoles.clear();
  sharedAttributes.clear();
}
