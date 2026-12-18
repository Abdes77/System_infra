// The contract of stored totals (docs/design/part-32.md, 4.2): the reduction of a condition to
// per-field sets and ranges, the definition of a rollup, and what the matcher and the planner
// return. Browser-safe: types only. Later steps may add members, never rename one.
import type { AccessRule, Period } from '../contract.ts';

/** A stored value of the field's class: text, choice, id, date and date-time as strings. */
export type SetValue = string | number | boolean;

/** One end of a range: the value and whether the value itself is inside. */
export interface RangeBound {
  v: string | number;
  incl: boolean;
}

/**
 * What a condition says about one field: its value is one of `values` (sorted, unique; empty:
 * no record matches), or lies in the range (an absent end is open). A field without a value never
 * satisfies a constraint.
 */
export type FieldConstraint =
  | { kind: 'set'; values: SetValue[] }
  | { kind: 'range'; lo?: RangeBound; hi?: RangeBound };

/** Keyed by field ref (a custom field id or a system field name); every entry must hold. */
export type Constraints = Record<string, FieldConstraint>;

/** A stored rollup (`tenant.totals_rollups`, design 3.1). */
export interface RollupDef {
  id: string;
  typeId: string;
  dateField: string | null;
  grain: 'day' | 'hour' | 'none';
  /** At most `TOTALS_MAX_DIMS`; position `i` is column `k<i + 1>`. */
  dims: string[];
  /** Measured fields, at most `TOTALS_MAX_MEASURES`; `count` needs none. */
  measures: string[];
  defHash: string;
  state: 'building' | 'live' | 'disabled' | 'failed';
  rowCount: number;
  memberCount: number;
}

/** A group key of a totals query: a field, with a period for a date or date-time field. */
export interface GroupKey {
  field: string;
  period?: Period;
}

/** Why stored totals cannot answer, in the order the matcher checks. */
export type Advice = 'preparing' | 'behind' | 'scope' | 'filter' | 'group' | 'measure' | 'none';

/** What the store's answer path turns into SQL over the stored rows of one rollup. */
export interface RollupPlan {
  rollup: RollupDef;
  /**
   * Set when the caller's read and filter can match no record: the answer is zero totals, and
   * the filter is never dropped.
   */
  empty?: true;
  /**
   * The buckets to read, as ISO instants `YYYY-MM-DDTHH:00:00.000Z` built from the date text
   * (never through `Date` for years below 100); `to` is exclusive; `days` for a set of days on
   * grain `day`. When present, buckets never include the `-infinity` bucket of records without
   * a date value (design 2.9): an absent bound is open on that side among dated records only.
   */
  buckets?: { from?: string; to?: string; days?: string[] };
  /** A set on a dimension; `dim` is the 1-based position in `rollup.dims`. */
  dimSets: { dim: 1 | 2 | 3 | 4; values: SetValue[] }[];
  /** 0 to 2 keys, in query order: a dimension (1-based) or the bucket by a period. */
  groups: ({ dim: 1 | 2 | 3 | 4 } | { bucket: Period | 'day-key' })[];
  measures: { fn: 'count' | 'sum' | 'avg'; field?: string }[];
}

/** A definition the planner wants: a rollup before it is stored. */
export type PlannedRollup = Omit<RollupDef, 'id' | 'state' | 'rowCount' | 'memberCount'>;

/** A stored rollup as the planner sees it: who made it, and why it was switched off. */
export type ExistingRollup = RollupDef & { source: 'plan' | 'staff'; reason?: string | null };

/**
 * A role as the planner reads it: a structural subset of `RoleDef` of `@erp/permissions` (which
 * `@erp/records` must not import), its rules already passed through `expandRoleVars` with
 * placeholder attributes.
 */
export interface PlanRole {
  id: string;
  rules: Record<string, { read?: AccessRule }>;
}

/** What one published block needs from stored totals (design 2.17 step 1). */
export type TotalsShape =
  | { typeId: string; dateField: string | null; dims: string[]; measures: string[] }
  | {
      typeId: string | null;
      unplannable: 'settings' | 'type' | 'filter' | 'dateFields' | 'group' | 'measure';
    };
