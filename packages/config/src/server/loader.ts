// The configuration loader (docs/contracts/configuration.md §5, §8; ARCHITECTURE.md §4 item 8):
// given a tenant and a user, the resolved configuration, the schema the record store needs and
// the user's access policy in one call. A field or record type added in a published
// configuration is usable at once: the schema is derived from the configuration, never stored.
// Server only.
import { getTenantDb, type SqlRunner, type TenantDb } from '@erp/db';
import {
  buildAccessPolicy,
  intersectPolicies,
  limitWrites,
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
  ConfigConflictError,
  type ConfigConflictReason,
  type ConfigInput,
  type ConfigLayer,
  type ConfigStack,
  type EffectiveConfig,
  effectiveConfig,
  type Pin,
  parseConfigDoc,
  previewDoc,
  type ResolvedConfig,
  rolesOf,
  type ThemeBody,
  toSchemaView,
} from '../index.ts';
import { policyShape } from '../member-policy.ts';
import { isMemberRole, portalConfigFeatures, type RoleAudience } from '../portal.ts';
import { portalPolicy } from '../portal-policy.ts';
import { copyStoredPages, type LiveSide, resolvePreview, resolveWithin } from '../resolve.ts';
import { getDraftShown, getPublished } from './store.ts';
import { layersOf } from './tenant-store.ts';

export { rolesOf, toSchemaView };

/**
 * How a preview is drawn (configuration.md §8.3): `full`, from the whole open draft (a holder of
 * `config.publish`); `pages`, from the published version with the draft's pages, navigation items
 * and theme laid over its document (`previewDoc`). Records are answered from the published
 * version either way (`loadAccess`). `readOnly`: the access policy refuses every write.
 * `asRoles`: a preview as these roles (§8.3): the ids of live roles of the preview stack count,
 * others are ignored; with none of them left it is the preview of the user's own roles. A portal
 * role counts only when no member role is among them; the preview is then drawn as the portal is.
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

/**
 * The published version as the transaction `tx` of the tenant sees it now; null for a tenant
 * without a configuration. For a write that judged by `loadConfigInput` before its lock and must
 * know, under it, that no publish came between (`members.*`).
 */
export async function publishedVersionIn(tx: SqlRunner): Promise<number | null> {
  const rows = await tx.query(`select published_version from tenant.config_state`);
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

/** The published version of the tenant of `db`; throws `not_provisioned` without a configuration. */
export async function loadPublished(db: TenantDb): Promise<LoadedConfig> {
  const version = await db.read(publishedVersionIn);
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
    const view = await getDraftShown(db);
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

export function effectiveOf(loaded: ConfigStack): EffectiveConfig {
  let effective = effectives.get(loaded);
  if (!effective) {
    effective = effectiveConfig(loaded);
    effectives.set(loaded, effective);
  }
  return effective;
}

/**
 * The record types a tenant adds and changes records of, by their keys: the kinds its offer names
 * (design part 42, 4.4). Null or absent: all.
 */
export type RecordTypeKeys = readonly string[] | null | undefined;

/**
 * `policy` for a tenant whose offer names `recordTypes` (`limitWrites`, permissions.md §2.17). The
 * offer names keys, a policy is keyed by type id: `schema` finds them. A key never changes, so a
 * renamed type stays the kind it is; a key without a type in `schema` is nothing.
 */
export function withinKinds(
  policy: AccessPolicy,
  schema: SchemaView,
  recordTypes: RecordTypeKeys,
): AccessPolicy {
  if (recordTypes === null || recordTypes === undefined) return policy;
  const keys = new Set(recordTypes);
  return limitWrites(
    policy,
    schema.types.filter((type) => keys.has(type.key)).map((type) => type.id),
  );
}

export interface LoadAccessInput {
  tenantId: string;
  user: PolicyUser;
  /** The feature keys that are on for the tenant. */
  features: readonly string[];
  /** The kinds of record the tenant adds and changes now; a preview is held to them too. */
  recordTypes?: RecordTypeKeys;
  /** A preview (§8.3); absent: the published version. */
  preview?: PreviewOptions | undefined;
  /** The cache of role assignments; default one shared by the process (30 s, R11). */
  roles?: RoleCache;
  /**
   * The cache of the user's attributes (design part 12, 2.8; permissions.md §7.5); default one
   * shared by the process (30 s, 10,000 entries). Read only when `roleVarsUsed` of the stack.
   */
  attributes?: AttributeCache;
}
export interface Access {
  /** What this user sees (§5); in a preview without the fields only the draft has. */
  config: ResolvedConfig;
  /**
   * A preview only: what `config.resolved` answers, `config` with the fields only the draft has,
   * marked `unpublished` (§8.3). Nothing else may use it: the record store does not know them.
   */
  drawn?: ResolvedConfig;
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
 * with `id: null` holds no roles, so the held role ids stand for the user; so does, for a member
 * whose own policy opens less than their roles do, its shape in the key (`ownShape`). The same
 * holds for a portal user (`loadPortalAccess`): their linked record goes into the policy only, and
 * a shape holds no condition, so it never names them or their record.
 */
const resolvedCache = new Map<string, ResolvedConfig>();
let resolvedRuns = 0;
let resolvedHits = 0;

/**
 * Who a published configuration is resolved for: an audience, or a public link. A link is drawn as
 * the portal is, and an answer made for one is never that of a portal user or a member.
 */
type ResolvedReader = RoleAudience | 'link';

/**
 * The key of a resolved configuration: tenant id, published version, the reader (a member and a
 * portal user, both without roles, are shown different things; `link` marks a public link, whatever
 * its shape: no id of a link, no record id and no token is in a key), the feature keys sorted (each
 * once: `resolveConfig` reads them as a set) and the ids of the held roles sorted. It is the
 * JSON text of that list, so no two different inputs give one string: JSON writes
 * every string in quotes with its own quotes and backslashes escaped, so no id or feature key,
 * whatever characters it holds, can run into its neighbour or into the next part. `shape` is that
 * of a user whose policy opens less than their roles do (`ownShape`), and of every link: the sixth
 * of the list. `recordTypes`, the kinds of record the tenant adds and changes, sorted and each once,
 * is the seventh, there only when the tenant has such a list: an answer made for one list is never
 * that of another, nor of a tenant that has every kind.
 */
export function resolvedKey(
  tenantId: string,
  version: number,
  reader: ResolvedReader,
  features: readonly string[],
  heldRoleIds: readonly string[],
  shape: string | undefined,
  recordTypes?: RecordTypeKeys,
): string {
  const sorted = (list: readonly string[]) => [...new Set(list)].sort();
  const parts = [tenantId, version, reader, sorted(features), sorted(heldRoleIds)];
  if (recordTypes !== null && recordTypes !== undefined) {
    return JSON.stringify([...parts, shape ?? null, sorted(recordTypes)]);
  }
  return JSON.stringify(shape === undefined ? parts : [...parts, shape]);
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
  // The print path's templates (`pagesAsStored`) of the kept copy, frozen as the copy is.
  copyStoredPages(result, kept, (pages) => deepFreeze(structuredClone(pages)));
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
 * (`toSchemaView`, made when a held role first carries a tag rule) and, by the audience and the
 * sorted ids of the asked roles, those of them that audience holds with their tag rules expanded
 * (design part 12, 2.12), least recently used first, frozen. Keyed by the stack object, which
 * `loadConfigInput` keeps per tenant and published version: a new version, another tenant or a
 * preview (its own object each time) never reads another stack's entry, and an entry goes with its
 * stack.
 */
interface StackRoles {
  schema: SchemaView | undefined;
  roles: Map<string, readonly RoleDef[]>;
}
let stackRoles = new WeakMap<ConfigStack, StackRoles>();
let expansionRuns = 0;
let expansionHits = 0;

/**
 * `rolesOf` of the stack for these role ids and this audience, with the tag rules expanded with the
 * schema of the same stack, computed once per stack object, audience and role set (an id given
 * twice counts once).
 */
export function heldRolesOf(
  loaded: ConfigStack,
  roleIds: readonly string[],
  audience: RoleAudience,
): readonly RoleDef[] {
  let entry = stackRoles.get(loaded);
  if (!entry) {
    entry = { schema: undefined, roles: new Map() };
    stackRoles.set(loaded, entry);
  }
  const key = JSON.stringify([audience, [...new Set(roleIds)].sort()]);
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
  const roles = deepFreeze(structuredClone(rolesOf(effective, roleIds, schemaOf, audience)));
  entry.roles.set(key, roles);
  while (entry.roles.size > EXPANDED_MAX) {
    const oldest = entry.roles.keys().next().value;
    if (oldest === undefined) break;
    entry.roles.delete(oldest);
  }
  return roles;
}

/** The schema views `requestSchemaOf` keeps, by stack object. */
let taggedSchemas = new WeakMap<ConfigStack, SchemaView>();

/**
 * The schema a request's store works with. A view with tags and computed fields is a new object
 * with the tag unions (`withComputedTags`), and `plansOf` finds that union and the store's plans
 * by hashing the whole schema once per object: a copy of such a view is kept per stack object,
 * frozen, so this is not repeated per request (K3). Keyed as `stackRoles` above, and the same for
 * every role of the stack. Any other view is made anew, as before.
 */
export function requestSchemaOf(loaded: ConfigStack, effective: EffectiveConfig): SchemaView {
  const kept = taggedSchemas.get(loaded);
  if (kept) return kept;
  const view = toSchemaView(effective);
  const fields = view.types.flatMap((type) => type.fields);
  if (!fields.some((f) => f.computed !== undefined) || !fields.some((f) => f.tags !== undefined)) {
    return view;
  }
  const copy = deepFreeze(structuredClone(view));
  taggedSchemas.set(loaded, copy);
  return copy;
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
 * The configuration, the schema and the access policy of one user of one tenant. The data side
 * (`schema`, `policy`, `attributes`) always comes from the **published** version and the roles the
 * user holds in it, in a preview too (configuration.md §8.3): a preview takes from the draft only
 * what is drawn (`config`: pages, navigation, home page, views; `drawn`: also its new fields,
 * marked and empty), so no role, record type or field of a draft reads or writes a record. With a read-only preview the policy is `readOnlyPolicy` of
 * the user's policy. With a preview as roles (`preview.asRoles`, at least one of them a live role
 * of the preview stack) the configuration is drawn as those roles and the policy is
 * `readOnlyPolicy` of the intersection of the user's own policy and the policy of those roles as
 * published, whatever `readOnly` says: it never allows more than the user's own policy, a role
 * only the draft has allows nothing, and nothing is written. The user keeps their own id, so
 * "own records" are the user's. A preview as portal roles alone is drawn as the portal draws them
 * (§5.13, with `portalConfigFeatures`); the member stands for no record, so their
 * `user.portalRecord` is null, and like a portal user they have no attributes in those rules.
 * With `recordTypes` the policy is narrowed to those kinds (`withinKinds`) before anything is made
 * of it, so the configuration and a preview follow it.
 */
export async function loadAccess(input: LoadAccessInput): Promise<Access> {
  const { tenantId, features, recordTypes, preview } = input;
  // Only the id: attribute members a caller put on `input.user` are dropped here, so the policy's
  // attributes come from the tenant's own database and nowhere else (design part 12, 5.4).
  const user: PolicyUser = { id: input.user.id };
  const db = getTenantDb(tenantId);
  const live = await loadPublished(db);
  const roleIds = user.id === null ? [] : await (input.roles ?? sharedRoles).get(db, user.id);
  const attributes =
    user.id === null ? null : await holderAttributes(live, db, user.id, input.attributes);
  // The user the policies are built for; `resolveConfig` gets `user`, never the attributes.
  const member: PolicyUser = attributes === null ? user : { ...attributes, id: user.id };
  const effective = effectiveOf(live);
  // Their tag rules are expanded with the published schema.
  const held = user.id === null ? [] : heldRolesOf(live, roleIds, 'members');
  const schema = requestSchemaOf(live, effective);
  const policy = withinKinds(buildAccessPolicy(held, member), schema, recordTypes);
  if (preview === undefined) {
    const limited = recordTypes !== null && recordTypes !== undefined;
    const config =
      attributes === null && !limited
        ? resolvedFor(tenantId, live, held, user, features, 'members')
        : resolvedFor(tenantId, live, held, user, features, 'members', policy, recordTypes);
    return {
      config,
      schema,
      policy,
      attributes,
    };
  }

  // What is drawn. A preview neither reads nor writes the cache of resolved configurations.
  const drawn = await loadConfigInput(tenantId, { preview });
  const { roleIds: viewed, audience } =
    preview.asRoles && user.id !== null
      ? viewedRoles(effectiveOf(drawn), preview.asRoles)
      : { roleIds: [], audience: 'members' as const };
  const drawnInput: ConfigInput = {
    layers: drawn.layers,
    doc: drawn.doc,
    features: audience === 'portal' ? portalConfigFeatures(features) : features,
  };
  resolvedRuns += 1;
  const side: LiveSide = { effective, held };
  if (viewed.length > 0) {
    // Their rules as published: a role only the draft has is not among them and allows nothing.
    const theirs = heldRolesOf(live, viewed, audience);
    const viewer: PolicyUser = audience === 'portal' ? { id: user.id, portalRecord: null } : member;
    const built = buildAccessPolicy(theirs, viewer);
    const seen = audience === 'portal' ? portalPolicy(built, schema) : built;
    const both = intersectPolicies(policy, seen);
    const drawnBy = { ...side, viewed: theirs, member: both };
    return {
      ...resolvePreview(drawnInput, viewed, user, drawnBy, { audience }),
      schema,
      policy: readOnlyPolicy(both),
      attributes,
    };
  }
  return {
    ...resolvePreview(drawnInput, roleIds, user, { ...side, member: policy }),
    schema,
    policy: preview.readOnly ? readOnlyPolicy(policy) : policy,
    attributes,
  };
}

/**
 * The roles a preview as roles is drawn with (§8.3): the live roles of the preview stack among
 * `asked`, whoever they are for. When one of them is a member role the portal roles among them are
 * left out, because nobody holds both; when all are portal roles the audience is `portal`.
 */
function viewedRoles(
  drawn: EffectiveConfig,
  asked: readonly string[],
): { roleIds: string[]; audience: RoleAudience } {
  const schemaOf = () => toSchemaView(drawn);
  const live = rolesOf(drawn, asked, schemaOf, 'any').map((r) => r.id);
  const ofMembers = rolesOf(drawn, live, schemaOf, 'members').map((r) => r.id);
  if (ofMembers.length > 0 || live.length === 0) return { roleIds: ofMembers, audience: 'members' };
  return { roleIds: live, audience: 'portal' };
}

/** Whether a stack has a live member role with a role variable, computed once per stack object. */
const roleVarFlags = new WeakMap<ConfigStack, boolean>();

/**
 * Whether some live role of members allows an action with a condition that names a role variable
 * (design part 12, 2.7, 2.8), read from the raw rules as stored (`usesRoleVars`). For a
 * published version it is computed once per tenant and version (the stack object `loadConfigInput`
 * keeps). Without it no attribute is read. A portal role is skipped: no member holds it and a portal
 * user has no attributes, so it costs the tenant's members no read.
 */
export function roleVarsUsed(stack: ConfigStack): boolean {
  const known = roleVarFlags.get(stack);
  if (known !== undefined) return known;
  const flag = effectiveOf(stack).objects.some((o) => {
    if (o.kind !== 'role' || !isMemberRole(o.body)) return false;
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

/** The shape of the policy of a role set without attributes, by the array `heldRolesOf` keeps. */
const roleShapes = new WeakMap<readonly RoleDef[], string>();

/**
 * The shape of `policy`, built with a user's attributes, when it opens less than the roles do for
 * a user without any (a condition was refused for them), else undefined: nearly every member, who
 * then shares the result of their roles. For the portal the roles open what `portalPolicy` leaves,
 * as `policy` does.
 */
function ownShape(
  loaded: LoadedConfig,
  held: readonly RoleDef[],
  policy: AccessPolicy,
  audience: RoleAudience,
): string | undefined {
  let ofRoles = roleShapes.get(held);
  if (ofRoles === undefined) {
    // Any id: a shape holds no condition, so it names no user.
    const built = buildAccessPolicy(held, { id: 'anyone' });
    ofRoles = policyShape(
      audience === 'portal'
        ? portalPolicy(built, requestSchemaOf(loaded, effectiveOf(loaded)))
        : built,
    );
    roleShapes.set(held, ofRoles);
  }
  const own = policyShape(policy);
  return own === ofRoles ? undefined : own;
}

/**
 * The published configuration resolved for the held roles of an audience, within `policy` when it
 * was built with the user's attributes, narrowed to the tenant's kinds of record (`recordTypes`,
 * which `policy` already follows) or, for the portal, built with their linked record: from the
 * cache, or computed and kept. Never called for a preview. A link always gives its policy, and its
 * result is always resolved within it.
 */
export function resolvedFor(
  tenantId: string,
  loaded: LoadedConfig,
  held: readonly RoleDef[],
  user: PolicyUser,
  features: readonly string[],
  ...[reader, policy, recordTypes]:
    | [reader: RoleAudience, policy?: AccessPolicy]
    | [reader: RoleAudience | 'link', policy: AccessPolicy, recordTypes?: RecordTypeKeys]
): ResolvedConfig {
  const ids = held.map((r) => r.id);
  const audience = reader === 'link' ? 'portal' : reader;
  let shape: string | undefined;
  if (policy !== undefined) {
    shape = reader === 'link' ? policyShape(policy) : ownShape(loaded, held, policy, audience);
  }
  const key = resolvedKey(tenantId, loaded.version, reader, features, ids, shape, recordTypes);
  const hit = resolvedCache.get(key);
  if (hit) {
    resolvedCache.delete(key);
    resolvedCache.set(key, hit);
    resolvedHits += 1;
    return hit;
  }
  resolvedRuns += 1;
  const { layers, doc } = loaded;
  const stack = { layers, doc, features };
  const within = shape === undefined ? undefined : policy;
  return keepResolved(key, resolveWithin(stack, ids, user, within, { audience }));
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
  taggedSchemas = new WeakMap();
  expansionRuns = 0;
  expansionHits = 0;
  sharedRoles.clear();
  sharedAttributes.clear();
}
