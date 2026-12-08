// The plans of `list` over the shared record index (docs/design/part-01.md §2.3 fork 5, §4.7,
// §10). Index entries only ever supply candidate ids: the rows always come from record storage
// with the full filter, the read conditions and the full sort order, so a plan never changes a
// result, only how the page is found.
//
// - `lookup`: the first top-level `and` part of the filter is `eq` or `in` on a ready field and
//   the index holds at most `lookupMax` entries for those values; they are the candidates.
// - `walk`: the first sort key is a ready number, date or date-time field; the candidates are the
//   whole groups of equal values from the cursor up to the value of the N-th entry, N being
//   `walkSizes[0]`, then `walkSizes[1]`, then the scan.
// - `scan`: the plan of `list` without the index. `RECORD_INDEX=off` forces it.
//
// The limits and the counters below are test hooks (`packages/records/test/index-plan.test.ts`);
// they are module state, not part of `RecordStoreDeps`.
import type { ListQuery, SchemaView } from '../contract.ts';

export type ListPlan = 'lookup' | 'walk' | 'scan';

export interface IndexPlanLimits {
  /** The most index entries a lookup takes as candidates. */
  lookupMax: number;
  /** N of the walk: first the first size, then the second. */
  walkSizes: [number, number];
  /** A walk with more than `spreadFactor` × N candidates falls back to the scan. */
  spreadFactor: number;
}

const DEFAULT_WALK_SIZES: [number, number] = [2_000, 20_000];
export const DEFAULT_INDEX_PLAN_LIMITS: Readonly<IndexPlanLimits> = Object.freeze({
  lookupMax: 20_000,
  walkSizes: DEFAULT_WALK_SIZES,
  spreadFactor: 4,
});

/**
 * How many `list` calls each path answered. Every call counts exactly one of `lookup`, `walk1`
 * (the walk at the first size), `walk2` (the walk at the second size) and `scan`; a call that fell
 * back from a walk to the scan also counts exactly one reason: `walkTooFew` (the walk at the
 * second size matched fewer than `limit + 1` rows), `walkTooSpread` (more than `spreadFactor` × N
 * candidates) or `walkNotFilled` (fewer than N entries were left and they did not fill the page).
 */
export interface IndexPlanCounts {
  lookup: number;
  walk1: number;
  walk2: number;
  scan: number;
  walkTooFew: number;
  walkTooSpread: number;
  walkNotFilled: number;
}
export type IndexPlanPath = 'lookup' | 'walk1' | 'walk2' | 'scan';
export type WalkFallback = 'walkTooFew' | 'walkTooSpread' | 'walkNotFilled';

const copyLimits = (l: Readonly<IndexPlanLimits>): IndexPlanLimits => ({
  lookupMax: l.lookupMax,
  walkSizes: [l.walkSizes[0], l.walkSizes[1]],
  spreadFactor: l.spreadFactor,
});
const zeroCounts = (): IndexPlanCounts => ({
  lookup: 0,
  walk1: 0,
  walk2: 0,
  scan: 0,
  walkTooFew: 0,
  walkTooSpread: 0,
  walkNotFilled: 0,
});

let limits: IndexPlanLimits = copyLimits(DEFAULT_INDEX_PLAN_LIMITS);
let counts: IndexPlanCounts = zeroCounts();

const positiveInt = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0;

/** Test hook: replaces the limits given; the others keep their current value. */
export function setIndexPlanLimits(next: Partial<IndexPlanLimits>): void {
  const merged = copyLimits({ ...limits, ...next });
  const [n1, n2] = merged.walkSizes;
  if (
    !positiveInt(merged.lookupMax) ||
    !positiveInt(n1) ||
    !positiveInt(n2) ||
    n2 < n1 ||
    !positiveInt(merged.spreadFactor)
  ) {
    throw new Error('setIndexPlanLimits: limits are positive integers, walk sizes ascending');
  }
  limits = merged;
}

/** Test hook: back to 20,000, [2,000, 20,000] and 4. */
export function resetIndexPlanLimits(): void {
  limits = copyLimits(DEFAULT_INDEX_PLAN_LIMITS);
}

/** The limits in force. */
export function indexPlanLimits(): IndexPlanLimits {
  return copyLimits(limits);
}

/** Test hook: a copy of the counters since the last reset. */
export function indexPlanCounts(): IndexPlanCounts {
  return { ...counts };
}

/** Test hook: sets every counter to 0. */
export function resetIndexPlanCounts(): void {
  counts = zeroCounts();
}

/** Counts one `list` call: the path that answered it and, for a walk that fell back, the reason. */
export function countIndexPlan(path: IndexPlanPath, fallback?: WalkFallback): void {
  if (fallback !== undefined && path !== 'scan') {
    throw new Error('countIndexPlan: only a scan has a fallback reason');
  }
  counts[path]++;
  if (fallback !== undefined) counts[fallback]++;
}

/** True when `RECORD_INDEX=off` forces the scan; read at each call. */
export function recordIndexOff(): boolean {
  return process.env.RECORD_INDEX === 'off';
}

/**
 * The plan `list` tries for a query on a view. The planner itself is step T01BS05; until then
 * every query is answered by the scan.
 */
export function planList(_view: SchemaView, _query: ListQuery): ListPlan {
  return 'scan';
}
