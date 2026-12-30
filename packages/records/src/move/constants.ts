// The numbers of a move (docs/design/part-33.md 2.7, 2.10, 2.12): when a record type gets its own
// table, how much one batch or range holds, and the times of the window. No database here.

/** From this many live records a json type is flagged and planned without anyone asking. */
export const TYPE_MOVE_FLAG_AT = 800_000;
/** From this many live records staff may ask for a type to be moved. */
export const TYPE_MOVE_STAFF_MIN = 25_000;
/** Records of one copy or backfill batch. */
export const TYPE_MOVE_BATCH = 2_000;
/** Ids of one range of the full check. */
export const TYPE_MOVE_CHECK_RANGE = 1_000;
/** The most noted rows a window checks; more are worked off before it opens. */
export const TYPE_MOVE_WINDOW_ROWS = 5_000;
/** Ids of one range in which the rows of both tables are only counted. */
export const TYPE_MOVE_COUNT_RANGE = 20_000;
/** How long the counts of a `ready` type are good for a window. */
export const TYPE_MOVE_COUNTS_FRESH_MS = 600_000;
/** How long a checked type waits for the vacuum of its table until its placement says so. */
export const TYPE_MOVE_VACUUM_WAIT_MS = 10_800_000;
/** Days after a move until the rows left in the shared table are deleted. */
export const TYPE_MOVE_CLEAN_AFTER_DAYS = 7;
/** The most fields of a type that get a column; the others stay in `extra`. */
export const TYPE_MOVE_MAX_COLUMNS = 400;
/** The time a window may take before it is abandoned. */
export const TYPE_MOVE_WINDOW_MAX_MS = 6_000;
/** The time the window waits for the tenant's exclusive lock. */
export const TYPE_MOVE_FENCE_MAX_MS = 2_000;
/**
 * What a run must have left before it opens the window: the two times above and a margin, and
 * less than the 12 s the minute route has.
 */
export const TYPE_MOVE_WINDOW_ROOM_MS = 9_500;
/** A `switching` older than this was left by a run that died. */
export const TYPE_MOVE_STALE_MS = 25_000;
/** The time after which no transaction from before a change of a column's state remains. */
export const TYPE_MOVE_SETTLE_MS = 35_000;
/** A value that does not fit its column is tried again after this long. */
export const TYPE_MOVE_UNFIT_RETRY_MS = 86_400_000;

export interface MoveLimits {
  /** `TYPE_MOVE_FLAG_AT`. */
  flagAt: number;
  /** `TYPE_MOVE_STAFF_MIN`. */
  staffMin: number;
}

/** A whole number above 0, else the default. */
const limit = (value: string | undefined, fallback: number): number => {
  const n = value !== undefined && /^\d+$/.test(value) ? Number(value) : 0;
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
};

/** The two thresholds in force; the environment is read at every call. */
export function moveLimits(): MoveLimits {
  return {
    flagAt: limit(process.env.TYPE_MOVE_FLAG_AT, TYPE_MOVE_FLAG_AT),
    staffMin: limit(process.env.TYPE_MOVE_STAFF_MIN, TYPE_MOVE_STAFF_MIN),
  };
}
