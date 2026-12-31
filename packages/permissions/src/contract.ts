// Types and constants of docs/contracts/permissions.md. The document is the specification; this
// file is its TypeScript form. Implementing steps may add members, never rename or remove one.
// Safe for the browser: it imports types only, and nothing of `@erp/db` (the server-side types
// are in `server/contract.ts`).
import type { Expr } from '@erp/records/expr';
import type { AccessRule } from '@erp/records/model';

// ---------- roles and rules (permissions.md §1) ----------

export const GRANT_KEYS = [
  'customize',
  'manageMembers',
  'config.edit.pages',
  'config.edit.data',
  'config.edit.workflows',
  'config.edit.roles',
  'config.publish',
] as const;
export type GrantKey = (typeof GRANT_KEYS)[number];
/** The four edit permissions of the builder; `customize` implies each of them. */
export const CONFIG_EDIT_GRANT_KEYS = [
  'config.edit.pages',
  'config.edit.data',
  'config.edit.workflows',
  'config.edit.roles',
] as const;
/** The five builder permissions (the four edit keys and `config.publish`) that `customize` implies. */
export const CONFIG_GRANT_KEYS = [...CONFIG_EDIT_GRANT_KEYS, 'config.publish'] as const;
/** Only `true` grants; an absent key is `false`. */
export type RoleGrants = Partial<Record<GrantKey, boolean>>;
/** The grants of a user: what `grantsOf` returns. */
export type Grants = Record<GrantKey, boolean>;

export const RULE_ACTIONS = ['read', 'create', 'update', 'delete'] as const;
export type RuleAction = (typeof RULE_ACTIONS)[number];
/**
 * The most link-rule branches of one action (design part 12, 2.9, 2.10): a role's `via` lists 1 to
 * this many `{ field }`, and a policy action with more branches is `{ allow: false }`.
 */
export const VIA_BRANCHES_MAX = 20;
/**
 * The key of a named action (§1.3; design part 12, 2.14): a right finer than the four actions,
 * kept per type in `TypeRule.actions` and `TypePolicy.actions`.
 */
export const NAMED_ACTION_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
/** The most named actions of one type rule; a role's map with more gives nothing for any key. */
export const NAMED_ACTIONS_MAX = 20;
/**
 * The first built-in named action: CSV export and PDF download. A role without an `export` rule
 * exports what it reads; `{ allow: false }` removes it.
 */
export const EXPORT_ACTION = 'export';
/** `hidden`: neither seen nor written. `readonly`: seen, not written. */
export type FieldAccess = 'hidden' | 'readonly';

/** The rule of one role for one record type. An absent action is `{ allow: false }`. */
export interface TypeRule {
  read?: AccessRule;
  create?: AccessRule;
  update?: AccessRule;
  delete?: AccessRule;
  /** Keyed by the id of a custom field; a field without an entry is visible and editable. */
  fields?: Record<string, FieldAccess>;
  /**
   * Tag rules of this type (§1.3, §1.4; design part 12, 2.12), keyed by tag: every field of the
   * type carrying the tag gets the entry. `expandTagRules` turns them into `fields` entries; a rule
   * that still carries them gives nothing.
   */
  tags?: Record<string, FieldAccess>;
  /**
   * Named actions (§1.3; design part 12, 2.14), keyed by `NAMED_ACTION_PATTERN`, at most
   * `NAMED_ACTIONS_MAX`. An absent `export` is the role's `read`; any other absent key allows
   * nothing.
   */
  actions?: Record<string, AccessRule>;
}
/** Keyed by record type id. A type without an entry allows nothing. */
export type RoleRules = Record<string, TypeRule>;
/** A role as `buildAccessPolicy` takes it; the body of a `role` object embeds exactly this. */
export interface RoleDef {
  /** A lower-case UUID. */
  id: string;
  grants: RoleGrants;
  rules: RoleRules;
  /**
   * Tag rules of every type the role has a rule for (§1.4; design part 12, 2.12), keyed by tag.
   * `expandTagRules` turns them into `fields` entries; a role that still carries them gives nothing.
   */
  tagRules?: Record<string, FieldAccess>;
}
/**
 * The user a policy is built for; `id: null` (nobody signed in) allows nothing. The other members
 * are the user's attributes that the role variables of design part 12, 2.7 and part 20, 2.11 name
 * (§1.5, §2.1); an absent list counts as empty, an absent `primaryOrgUnit` or `portalRecord` as null.
 */
export interface PolicyUser {
  id: string | null;
  /** Ids of the units the user is assigned to (`user.orgUnits`). */
  orgUnits?: string[];
  /** Those, plus every unit below an assignment that includes them (`user.orgUnitsBelow`). */
  orgUnitsBelow?: string[];
  /** Ids of the user's groups (`user.groups`). */
  groups?: string[];
  /** Ids of the members of the user's units below and groups, the user included (`user.colleagues`). */
  colleagues?: string[];
  /** The id of the user's primary unit, or null (`user.primaryOrgUnit`). */
  primaryOrgUnit?: string | null;
  /**
   * The id of the record a portal user stands for, or null (`user.portalRecord`). It comes from
   * the portal user's own row and from nothing else; members never have it.
   */
  portalRecord?: string | null;
}

/** "Own records only" (§1.5). */
export const OWN_RECORDS: Expr = {
  v: 1,
  root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
};

// ---------- role assignments (permissions.md §7) ----------

/** The longest a cached list of role ids is used (R11). */
export const ROLE_CACHE_TTL_MS = 30_000;
export const ROLE_CACHE_MAX_ENTRIES = 10_000;
/**
 * The old fixed cap of roles per user. `setUserRoles` no longer checks it; the fair-use limit of a
 * tenant is `roles.perUser` (`ROLES_PER_USER_KEY`, `rolesPerUserLimit`).
 * @deprecated Use `roles.perUser` (`rolesPerUserLimit(limits)`); kept because a contract file
 * never removes a member.
 */
export const USER_ROLES_MAX = 20;
/** The limit key of the most roles one user may hold in a tenant (plan limits, staff override). */
export const ROLES_PER_USER_KEY = 'roles.perUser';
/** The default of `roles.perUser`. */
export const ROLES_PER_USER_DEFAULT = 200;
/**
 * The tenant's `roles.perUser` when it is a whole number of 0 or more (0: no role at all), else the
 * default. Browser-safe.
 */
export function rolesPerUserLimit(limits: Readonly<Record<string, number>> | undefined): number {
  const value = limits?.[ROLES_PER_USER_KEY];
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : ROLES_PER_USER_DEFAULT;
}
