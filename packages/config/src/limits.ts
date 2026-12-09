// The fair-use limits of a configuration (docs/contracts/configuration.md §6.7). Pure and
// browser-safe. They are checked where a tenant writes (`applyOps`), never when a document is read.

/** The four fair-use limits of one tenant. */
export interface ConfigLimits {
  /** Entries of the tenant document. */
  objects: number;
  /** Role ids in one `roles` list. */
  rolesPerItem: number;
  /** Nodes of one page. */
  pageNodes: number;
  /** Levels of the navigation, an item with no parent being level 1. */
  navDepth: number;
}

/** The limits where neither the plan nor an override sets one. */
export const DEFAULT_CONFIG_LIMITS: ConfigLimits = Object.freeze({
  objects: 5000,
  rolesPerItem: 500,
  pageNodes: 2000,
  navDepth: 8,
});

/** The keys of the limits in the plan and in an override, by member of `ConfigLimits`. */
export const CONFIG_LIMIT_KEYS = {
  objects: 'config.objects',
  rolesPerItem: 'config.rolesPerItem',
  pageNodes: 'config.pageNodes',
  navDepth: 'config.navDepth',
} as const satisfies Record<keyof ConfigLimits, string>;

/** The limits of a tenant: each key from the map when it is a positive integer, else its default. */
export function configLimitsOf(limits: Readonly<Record<string, number>>): ConfigLimits {
  const pick = (member: keyof ConfigLimits): number => {
    const v = Object.hasOwn(limits, CONFIG_LIMIT_KEYS[member])
      ? limits[CONFIG_LIMIT_KEYS[member]]
      : undefined;
    return typeof v === 'number' && Number.isInteger(v) && v > 0
      ? v
      : DEFAULT_CONFIG_LIMITS[member];
  };
  return {
    objects: pick('objects'),
    rolesPerItem: pick('rolesPerItem'),
    pageNodes: pick('pageNodes'),
    navDepth: pick('navDepth'),
  };
}
