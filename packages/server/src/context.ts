// The access part of the request context (docs/ARCHITECTURE.md section 4, item 8): for a member
// of a tenant, `config`, `schema`, `policy` and `store` come from `loadAccess`; role assignments
// are cached 30 s per tenant and user by the role cache, so are the user's attributes (only for a
// configuration with a role variable; design part 12, 2.8), the published configuration per
// tenant and version by the loader. `accessFor` builds them, for a request (`withAccess`) and for a job
// that reads as a member (`notifications/recipient.ts`). Only a request's store shares totals in
// memory and answers them from stored totals. Also the preview rules (configuration.md §8.2,
// §8.3), the grant check of a procedure's `meta` and `permissionsVersion`.
import { createHash } from 'node:crypto';
import {
  CONFIG_SCHEMA_VERSION,
  ConfigConflictError,
  effectiveConfig,
  resolveConfig,
  toSchemaView,
} from '@erp/config';
import { type Access, loadAccess, loadConfigInput, type PreviewOptions } from '@erp/config/server';
import type { Actor, TenantDb } from '@erp/db';
import {
  buildAccessPolicy,
  CONFIG_GRANT_KEYS,
  GRANT_KEYS,
  type GrantKey,
  type Grants,
  type UserAttributes,
} from '@erp/permissions';
import type { AttributeCache, RoleCache } from '@erp/permissions/server';
import {
  createRecordStore,
  createTotalsMemory,
  type RecordStore,
  type TotalsMemory,
} from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import { feedHeads } from './feed/heads.ts';
import { kindsKeyOf, offerKinds } from './limits/offer-kinds.ts';
import { noGrants, type RequestContext, type StoreDeps } from './middleware/context.ts';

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
 * `config.publish` sees the whole draft drawn, anyone else the published configuration with the
 * draft's pages, navigation items and theme; every preview is read-only unless the header is
 * `live` and the user holds `config.publish`. Records are read and written with the published
 * roles, record types and fields in every preview (`loadAccess`).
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

/** The feature whose tenants' requests keep and share totals in memory (design part-06 2.6). */
export const TOTALS_MEMORY_FEATURE = 'changes.feed';
/** The feature whose tenants' requests are answered from stored totals (design part-32). */
export const TOTALS_ROLLUPS_FEATURE = 'totals.rollups';

/** The process's one totals memory (design part-06 2.6, 4.1); keyed in `@erp/records`. */
const processTotals: TotalsMemory = createTotalsMemory();
let totalsMemory: TotalsMemory = processTotals;

/**
 * Test seam: the totals memory the stores of requests use from now on; null puts the process's
 * one back. A test that needs its own clock or counts computations passes its own memory.
 */
export function setTotalsMemoryForTests(memory: TotalsMemory | null): void {
  totalsMemory = memory ?? processTotals;
}

/** The access of a tenant that has no configuration yet: no record type, no right, no grant. */
export function emptyAccess(user: { id: string }, features: readonly string[]): Access {
  const input = {
    layers: [],
    doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] },
    features,
  };
  return {
    config: resolveConfig(input, [], user),
    schema: toSchemaView(effectiveConfig(input)),
    policy: buildAccessPolicy([], user),
    attributes: null,
  };
}

/** Whether a loader refused because the tenant has no configuration yet. */
export const isNotProvisioned = (error: unknown): boolean =>
  error instanceof ConfigConflictError && error.reason === 'not_provisioned';

/**
 * A number that changes whenever the roles a user holds, the configuration their rules come
 * from, or the attributes their role variables stand for (design part 12, 2.8) change: the first
 * 31 bits of a hash of the role ids, the configuration version and `attrsHash`. With `attrsHash`
 * `''` (no attributes were read) it is the hash of the first two alone, the number it was before
 * attributes existed, so no client clears its data on that release.
 */
export function permissionsVersion(
  roleIds: readonly string[],
  configVersion: number,
  attrsHash = '',
): number {
  const parts: unknown[] = [[...roleIds].sort(), configVersion];
  if (attrsHash !== '') parts.push(attrsHash);
  const digest = createHash('sha256').update(JSON.stringify(parts)).digest();
  return digest.readUInt32BE(0) & 0x7fffffff;
}

/**
 * A hash of a user's attributes (hex sha256 of their five values, each list sorted), `''` for
 * none: what `permissionsVersion` takes as `attrsHash`.
 */
export function attributesHash(attributes: UserAttributes | null): string {
  if (attributes === null) return '';
  const sorted = (list: readonly string[]) => [...list].sort();
  return createHash('sha256')
    .update(
      JSON.stringify([
        sorted(attributes.orgUnits),
        sorted(attributes.orgUnitsBelow),
        sorted(attributes.groups),
        sorted(attributes.colleagues),
        attributes.primaryOrgUnit,
      ]),
    )
    .digest('hex');
}

export interface AccessOptions {
  /** The cache of role assignments; default the loader's shared one. */
  roles?: RoleCache | undefined;
  /** The cache of user attributes (design part 12, 2.8); default the loader's shared one. */
  attributes?: AttributeCache | undefined;
}

/** What `accessFor` builds the access of: one member of one tenant, acting as `actor`. */
export interface AccessForInput {
  tenantId: string;
  /** The member; their roles are read by `loadAccess`, never given. */
  user: { id: string };
  /** The feature keys that are on for the tenant. */
  features: readonly string[];
  /** The tenant's database, which the record store reads and writes. */
  db: TenantDb;
  /** Who the record store acts for (its audit rows): the request's actor, or a job's. */
  actor: Actor;
  /**
   * The value of `PREVIEW_HEADER`, which asks for the answer to come from the open draft; absent
   * or null for no preview (a job never asks for one). Honoured only as `previewOptions` says.
   */
  previewHeader?: string | null | undefined;
  /** The value of `PREVIEW_ROLES_HEADER`, for a preview as roles (`previewRoles`). */
  previewRolesHeader?: string | null | undefined;
  /**
   * Whether a signed-in person's request asks: set by `withAccess` only, never by a job. It opens
   * two things about totals. The store may keep and share them in the process's totals memory
   * (design part-06 2.6): for a tenant with `TOTALS_MEMORY_FEATURE`, not in a preview. And it may
   * answer them from stored totals (design part-32 2.4): for a tenant with
   * `TOTALS_ROLLUPS_FEATURE`, in a preview also saying why stored totals did not (2.12).
   */
  fromRequest?: boolean | undefined;
}

/** The access parts of a context: what the member sees and may do, and their record store. */
export interface MemberAccess {
  config: Access['config'];
  /** A preview only: what `config.resolved` answers (`Access.drawn`); for nothing else. */
  drawn?: Access['config'];
  schema: Access['schema'];
  policy: Access['policy'];
  store: RecordStore;
  /**
   * Every dependency `store` was built with but its `db`, so a read on another handle of the same
   * tenant (the CSV export on the reporting copy) builds its store with exactly the same ones.
   */
  storeDeps: StoreDeps;
  /** The configuration version the access was resolved from; 0 for a tenant without one. */
  configVersion: number;
  /**
   * The member's own grants in the published configuration (all `false` for a tenant without
   * one), whatever a preview asks.
   */
  grants: Grants;
  /** `attributesHash` of the attributes the policy was built with; `''` when none were read. */
  attributesHash: string;
  /** `kindsKeyOf` the kinds of record `policy` is narrowed to; absent: it is narrowed to none. */
  kindsKey?: string;
}

/**
 * `permissionsVersion` of an access (permissions.md §7.5): the roles it holds, its configuration
 * version and the attributes it was built with. The one place that puts the three together: what
 * a request answers as its number and what a made file is recorded and judged by are the same.
 */
export function accessVersion(
  access: Pick<MemberAccess, 'config' | 'configVersion' | 'attributesHash'>,
): number {
  return permissionsVersion(access.config.heldRoleIds, access.configVersion, access.attributesHash);
}

/**
 * The access of one member, the one way it is built: `config`, `schema` and `policy` from
 * `loadAccess` (the roles the member holds, read through the role cache), and the record store
 * bound to them and to `actor`. A request (`withAccess`) and a job that reads as a member
 * (`recipientAccess`) both call it, so a job reads exactly what a request of that member would. It
 * is narrowed to the kinds of record the tenant's offer names (`limits/offer-kinds.ts`).
 */
export async function accessFor(
  input: AccessForInput,
  options: AccessOptions = {},
): Promise<MemberAccess> {
  const { tenantId, user, features, db, actor } = input;
  const base = {
    tenantId,
    user: { id: user.id },
    features,
    recordTypes: await offerKinds(tenantId),
    ...(options.roles ? { roles: options.roles } : {}),
    ...(options.attributes ? { attributes: options.attributes } : {}),
  };
  const kindsKey = kindsKeyOf(base.recordTypes);
  let access: Access;
  let configVersion = 0;
  let grants: Grants = noGrants();
  let isPreview = false;
  try {
    access = await loadAccess(base);
    // Read once, from the published configuration, before a preview can replace `access`.
    grants = { ...access.config.grants };
    const preview = previewOptions(input.previewHeader ?? null, features, grants);
    isPreview = preview !== null;
    const asRoles = previewRoles(input.previewRolesHeader ?? null, preview, features);
    if (preview)
      access = await loadAccess({ ...base, preview: asRoles ? { ...preview, asRoles } : preview });
    // The published version: a preview's schema and policy come from it too (§8.3).
    configVersion = (await loadConfigInput(tenantId)).version;
  } catch (error) {
    if (!isNotProvisioned(error)) throw error;
    access = emptyAccess(base.user, features);
    grants = noGrants();
  }
  // The policy as the store applies it (permissions.md §3.10): the CSV export and `device.open`
  // read `policy` directly, so they see the same hidden and read-only computed fields.
  const policy = effectivePolicy(access.policy, access.schema);
  const storedTotals = input.fromRequest === true && features.includes(TOTALS_ROLLUPS_FEATURE);
  // The creator's primary unit when the attributes were read; absent otherwise, and the store
  // reads it itself, only for a create that needs it (`orgUnitDefault`).
  const storeDeps: StoreDeps = {
    schema: access.schema,
    policy,
    actor,
    ...(access.attributes ? { actorOrgUnitId: access.attributes.primaryOrgUnit } : {}),
    // Totals shared between callers with an equal key (tenant, type, version, query, compiled
    // read rule with its parameters, hidden fields): only for a request of a tenant with the
    // feature that is not a preview, whose read-only or intersected policy may differ from the
    // published one. `head` reads the process memory of the feed's heads only, never the database.
    ...(input.fromRequest === true && !isPreview && features.includes(TOTALS_MEMORY_FEATURE)
      ? {
          totals: {
            memory: totalsMemory,
            head: () => feedHeads.headOf(tenantId),
            version: configVersion,
          },
        }
      : {}),
    // Stored totals answer for the rule of this very policy, a preview's too. `isPreview` was
    // decided on the published grants (`previewOptions`): only its author is told why not.
    ...(storedTotals ? { rollups: true, explainTotals: isPreview } : {}),
  };
  const store = createRecordStore({ ...storeDeps, db });
  return {
    config: access.config,
    ...(access.drawn ? { drawn: access.drawn } : {}),
    schema: access.schema,
    policy,
    store,
    storeDeps,
    configVersion,
    grants,
    attributesHash: attributesHash(access.attributes),
    ...(kindsKey === undefined ? {} : { kindsKey }),
  };
}

/**
 * The context with its access parts. Without a tenant, a member and a database (an `app` or
 * `public` procedure) it is returned unchanged. `grants` are always the user's own grants of the
 * access loaded without preview: the published configuration (all `false` for a tenant without
 * one), whatever the preview header asks. Whether the request is a preview, and which stack is
 * drawn, is decided from those grants only (`previewOptions`); the record store of the request
 * works with the published schema and the user's published policy, never the draft's, and a
 * read-only preview refuses every record write. A preview as roles (`previewRoles`) is drawn as
 * those roles, with a read-only policy that never allows more than the user's own.
 */
export async function withAccess(
  ctx: RequestContext,
  request: Request,
  options: AccessOptions = {},
): Promise<RequestContext> {
  const { tenant, user, db } = ctx;
  if (!tenant || !user || !db) return ctx;
  const access = await accessFor(
    {
      tenantId: tenant.id,
      user: { id: user.id },
      features: ctx.features,
      db,
      actor: ctx.actor,
      previewHeader: request.headers.get(PREVIEW_HEADER),
      previewRolesHeader: request.headers.get(PREVIEW_ROLES_HEADER),
      fromRequest: true,
    },
    options,
  );
  return { ...ctx, ...access };
}

/**
 * Whether the user holds a grant in the published configuration; the check of a procedure's
 * `meta.grant`. Reads `ctx.grants` and nothing else (never `ctx.config`, which a preview fills
 * from the draft).
 */
export function grantHeld(ctx: RequestContext, grant: string): boolean {
  if (!(GRANT_KEYS as readonly string[]).includes(grant)) return false;
  return ctx.grants[grant as GrantKey] === true;
}

/** `grantHeld` as the request path asks it (`GateDeps.holdsGrant` may be a check that waits). */
export async function holdsGrant(ctx: RequestContext, grant: string): Promise<boolean> {
  return grantHeld(ctx, grant);
}
