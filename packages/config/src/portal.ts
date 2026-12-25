// The audience of a role (configuration.md §2.8, §5.13; design part 20, 2.9, 2.10, 2.15): a portal
// role is held only by people of a tenant's customer portal, every other role only by its members.
// Every place that turns role ids into rights asks `rolesOf` with an audience; these are the two
// questions it asks of a body. Pure and browser-safe.
import type { FeatureKey } from './features.ts';

/** Who may hold a role. */
export type RoleAudience = 'members' | 'portal';

/** Whether a role body is a portal role's. */
export const isPortalRole = (body: { audience?: unknown }): boolean => body.audience === 'portal';

/**
 * Whether a member may hold a role: it names no audience, or `members`. Fail closed: a role with any
 * other value is held by no member (and, unless it is `portal`, by nobody of the portal either).
 */
export const isMemberRole = (role: { audience?: unknown }): boolean =>
  role.audience === undefined || role.audience === 'members';

/** The limit key of the most portal roles one portal user may hold (plan limits, staff override). */
export const PORTAL_ROLES_PER_USER_KEY = 'portal.rolesPerUser';
/** The default of `portal.rolesPerUser`. */
export const PORTAL_ROLES_PER_USER_DEFAULT = 20;
/**
 * The tenant's `portal.rolesPerUser` when it is a positive whole number, else the default. A rule of
 * one write (`portalUsers.invite`, `portalUsers.update`), not a measured amount of fair use.
 */
export function portalRolesPerUserLimit(
  limits: Readonly<Record<string, number>> | undefined,
): number {
  const value = limits?.[PORTAL_ROLES_PER_USER_KEY];
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : PORTAL_ROLES_PER_USER_DEFAULT;
}

/** The limit key of the longest life of a public link in days (plan limits, staff override). */
export const PORTAL_LINK_MAX_DAYS_KEY = 'portal.linkMaxDays';
/** The default of `portal.linkMaxDays`. */
export const PORTAL_LINK_MAX_DAYS_DEFAULT = 90;
/**
 * The tenant's `portal.linkMaxDays` when it is a positive whole number, else the default. A rule of
 * one write (`portalLinks.create`), like `portalRolesPerUserLimit`.
 */
export function portalLinkMaxDays(limits: Readonly<Record<string, number>> | undefined): number {
  const value = limits?.[PORTAL_LINK_MAX_DAYS_KEY];
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : PORTAL_LINK_MAX_DAYS_DEFAULT;
}

/** The features of the blocks a portal draws (design part 20, 2.15). */
export const PORTAL_BLOCK_FEATURES: readonly FeatureKey[] = ['core'];

/** The feature a view needs (configuration.md §5.11). */
export const VIEWS_FEATURE = 'views.core';

/**
 * The tenant's feature keys a portal reads, in the given order: `core`, every key that starts with
 * `portal` and the features of the blocks a portal draws.
 */
export function portalFeaturesOf(features: readonly string[]): string[] {
  const ofBlocks = new Set<string>(PORTAL_BLOCK_FEATURES);
  return features.filter((key) => key === 'core' || key.startsWith('portal') || ofBlocks.has(key));
}

/**
 * The feature keys the configuration of a portal is resolved with (`loadPortalAccess`, and a preview
 * as portal roles): `portalFeaturesOf` and `views.core`, each only when the tenant has it. So a page
 * of any other feature is no page of the portal, and no other feature changes what a portal shows.
 */
export function portalConfigFeatures(features: readonly string[]): string[] {
  const portal = portalFeaturesOf(features);
  return features.includes(VIEWS_FEATURE) ? [...new Set([...portal, VIEWS_FEATURE])] : portal;
}
