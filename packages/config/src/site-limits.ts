// The fair-use limits of the tenants' websites (track TWS1; autobuild/SPEC.md, "Decisions taken by
// default"). Pure and browser-safe, and a list of its own beside `CONFIG_LIMIT_KEYS`: checked where a
// site is made, never when one is read, so a lower number takes no site away.

/** The keys of the limits, in the plan and in an override, with their defaults. */
export const SITE_LIMIT_DEFAULTS = {
  /** Websites of the tenant, whatever their state: a site is never deleted. */
  'sites.max': 3,
} as const;

export interface SiteLimits {
  /** Websites of the tenant. */
  max: number;
}

/** The limits of a tenant: a key's value when it is a positive whole number, else its default. */
export function siteLimitsOf(limits: Readonly<Record<string, number>>): SiteLimits {
  const value = Object.hasOwn(limits, 'sites.max') ? limits['sites.max'] : undefined;
  return {
    max:
      typeof value === 'number' && Number.isSafeInteger(value) && value > 0
        ? value
        : SITE_LIMIT_DEFAULTS['sites.max'],
  };
}
