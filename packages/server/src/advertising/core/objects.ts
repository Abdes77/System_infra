// The row of `tenant.ads_objects` as the code reads it (Q41.1111, Q41.1115): our copy of one object at
// a platform. The type only; what reads and writes it are later steps.
import type { JsonObject } from '@erp/db';
import type { WireReview } from '../wire.ts';

/** All columns. Instants are ISO texts in UTC, days `YYYY-MM-DD`, money whole minor units of the account's currency. */
export interface AdsObjectRow {
  tenantId: string;
  id: string;
  accountId: string;
  kind: 'campaign' | 'ad_group' | 'ad' | 'keyword' | 'lead_form' | 'conversion';
  externalId: string;
  parentId: string | null;
  marker: string | null;
  /** Made by us. */
  ours: boolean;
  planId: string | null;
  /** The whole path: `c1`, `c1/g1`, `c1/g1/a1`, for a keyword `c1/g1/<match>:<text>`. */
  planKey: string | null;
  /** `ready`: a conversion only. */
  status: 'active' | 'paused' | 'removed' | 'ready';
  review: WireReview;
  reviewReasons: string[];
  /** Null, here and in `lifetimeMinor`: no budget of that kind here, or one nobody could read. */
  dailyMinor: number | null;
  lifetimeMinor: number | null;
  sharedBudgetId: string | null;
  /** The last day at the platform, and the last day of the launched plan. */
  endDay: string | null;
  planLastDay: string | null;
  /** The last change of the budget or the status, the highest budget before it, and whether it moved the end day. */
  budgetSince: string | null;
  budgetPreviousMax: number | null;
  endDayMoved: boolean;
  /** The instants of the budget edits of the last 24 hours. */
  edits: string[];
  /** Who paused it last; null: nobody, or it was started since. */
  pausedBy: 'plan' | 'policy' | 'staff' | 'safety' | 'platform' | null;
  finalUrl: string | null;
  contentHash: string | null;
  data: JsonObject;
  firstSeenAt: string;
  /** Null: in no list yet. */
  seenAt: string | null;
  /** When a change of ours was last recorded. */
  changedAt: string | null;
  /** Set: we cannot vouch that it is paused, so it counts as active. */
  unconfirmedSince: string | null;
  /** The day of the last alarm about a budget nobody can read. */
  budgetAlarmOn: string | null;
  createdAt: string;
  updatedAt: string;
}
