// The user's own order and hiding over the role's app (docs/design/part-47.md, section 5): the
// shape that is stored, and the operations a request sends to change it.
import type { ResolvedNavItem, ResolvedPage } from '../contract.ts';

/** The most ids an `order` and a `hidden` may hold. */
export const PERSONAL_ORDER_IDS = 500;

/**
 * Of one container: the ids in the user's order, and those left out (the order of these says
 * nothing). At most `PERSONAL_ORDER_IDS` each.
 */
export interface PersonalOrder {
  order: string[];
  hidden: string[];
}

/**
 * Key: `root` or a nav item id for the menu; `<nodeId>/<slot>` (`children` or a slot's name) or
 * `<nodeId>#<list>` (a list of `PERSONAL_LISTS`) for a page.
 */
export type PersonalLayout = Record<string, PersonalOrder>;

/** What a layout is laid over: the menu or a page, as the user's roles give it. */
export type PersonalBase = { nav: readonly ResolvedNavItem[] } | { page: ResolvedPage };

export type PersonalOp =
  | { op: 'hide'; container: string; id: string }
  | { op: 'show'; container: string; id: string }
  /** `after` null: first. */
  | { op: 'place'; container: string; id: string; after: string | null };
