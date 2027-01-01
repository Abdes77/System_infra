// The fair-use limits of the tenants' websites (track TWS1; autobuild/SPEC.md, "Decisions taken by
// default"). Pure and browser-safe, and a list of its own beside `CONFIG_LIMIT_KEYS`: checked where a
// site is made, never when one is read, so a lower number takes no site away.

import { limitOr } from './limits.ts';

/** The keys of the limits, in the plan and in an override, with their defaults. */
export const SITE_LIMIT_DEFAULTS = {
  /** Websites of the tenant, whatever their state: a site is never deleted. */
  'sites.max': 3,
  /** Entries of the tenant's forms in one UTC day; above it a sending is harder, never refused. */
  'sites.entries_day': 1_000,
} as const;

export interface SiteLimits {
  /** Websites of the tenant. */
  max: number;
  /** Entries in one UTC day. */
  entriesDay: number;
}

/** The limits of a tenant: a key's value when it counts (`isLimitValue`: 0 allows none), else its default. */
export function siteLimitsOf(limits: Readonly<Record<string, number>>): SiteLimits {
  const of = (key: keyof typeof SITE_LIMIT_DEFAULTS): number =>
    limitOr(Object.hasOwn(limits, key) ? limits[key] : undefined, SITE_LIMIT_DEFAULTS[key]);
  return { max: of('sites.max'), entriesDay: of('sites.entries_day') };
}
