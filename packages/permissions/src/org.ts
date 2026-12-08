// Org units of a tenant (design part 12, 2.5): the kinds, limits and shapes the client and the
// server share. Pure and safe for the browser; the store is `./server/org.ts`.

export const ORG_UNIT_KINDS = ['branch', 'department', 'team', 'warehouse', 'other'] as const;
export type OrgUnitKind = (typeof ORG_UNIT_KINDS)[number];

/** Levels of the tree; a root unit is level 1. */
export const ORG_DEPTH_MAX = 12;

/** The fair-use limits of a tenant when staff set none. */
export const ORG_LIMIT_DEFAULTS = {
  'org.unitsMax': 10000,
  'org.groupsMax': 1000,
  'org.unitsPerUser': 50,
} as const;

/** The tenant's limits; missing keys take `ORG_LIMIT_DEFAULTS`. */
export type OrgLimits = Readonly<Record<string, number>>;

export interface OrgUnit {
  id: string;
  parentId: string | null;
  kind: string;
  code: string | null;
  name: Record<string, string>;
  archived: boolean;
  version: number;
}

/** A save: without `id` a create, with `id` an update of that unit (then `version` is required). */
export interface OrgUnitInput {
  id?: string;
  parentId: string | null;
  kind: string;
  code?: string | null;
  name: Record<string, string>;
  archived?: boolean;
  version?: number;
}

/** One unit of a member (design part 12, 2.5): `includeBelow` also counts the units under it. */
export interface MembershipUnit {
  orgUnitId: string;
  isPrimary: boolean;
  includeBelow: boolean;
}
/** A unit as a save names it: `isPrimary` defaults to false, `includeBelow` to true. */
export interface MembershipUnitInput {
  orgUnitId: string;
  isPrimary?: boolean;
  includeBelow?: boolean;
}
/** A member's units (ascending by `orgUnitId`) and groups (ascending ids). */
export interface Membership {
  units: MembershipUnit[];
  groupIds: string[];
}

/** A named group of members; `memberIds` only when the list was asked `withMembers`. */
export interface UserGroup {
  id: string;
  key: string;
  name: Record<string, string>;
  archived: boolean;
  version: number;
  memberCount: number;
  memberIds?: string[];
}
/** A save: without `id` a create, with `id` an update of that group (then `version` is required). */
export interface UserGroupInput {
  id?: string;
  key: string;
  name: Record<string, string>;
  archived?: boolean;
  version?: number;
}

/** User ids in one `setGroupMembers` call. */
export const ORG_GROUP_MEMBERS_MAX = 10000;
