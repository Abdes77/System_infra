// The fair-use limits of a configuration (docs/contracts/configuration.md §6.7). Pure and
// browser-safe. They are checked where a tenant writes (`applyOps`), never when a document is read.

/**
 * Whether a stored value of a limit counts. The one rule of every limit of a plan, an offer or an
 * override: a whole number of 0 or more is the limit, and 0 allows none. "No limit of its own" (the
 * default, or no quota for a key without one) is said by the key not being there: staff take it out
 * with `value: null`. Readers in packages that may not import this one say the same in their words.
 */
export const isLimitValue = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** A stored limit when it counts (`isLimitValue`), else the key's default. */
export const limitOr = (value: unknown, fallback: number): number =>
  isLimitValue(value) ? value : fallback;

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

/** The limits of a tenant: each key from the map when it counts (`isLimitValue`), else its default. */
export function configLimitsOf(limits: Readonly<Record<string, number>>): ConfigLimits {
  const pick = (member: keyof ConfigLimits): number => {
    const v = Object.hasOwn(limits, CONFIG_LIMIT_KEYS[member])
      ? limits[CONFIG_LIMIT_KEYS[member]]
      : undefined;
    return isLimitValue(v) ? v : DEFAULT_CONFIG_LIMITS[member];
  };
  return {
    objects: pick('objects'),
    rolesPerItem: pick('rolesPerItem'),
    pageNodes: pick('pageNodes'),
    navDepth: pick('navDepth'),
  };
}

/** The checklist templates a tenant may have that are not archived (docs/design/part-50.md 12). */
export const CHECKLIST_TEMPLATES_LIMIT = { key: 'checklists.templates', default: 200 } as const;

/** How many checklist templates that are not archived a tenant may have. */
export const checklistTemplatesLimitOf = (limits: Readonly<Record<string, number>>): number =>
  limitOr(
    Object.hasOwn(limits, CHECKLIST_TEMPLATES_LIMIT.key)
      ? limits[CHECKLIST_TEMPLATES_LIMIT.key]
      : undefined,
    CHECKLIST_TEMPLATES_LIMIT.default,
  );
