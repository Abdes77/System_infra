// The fixed numbers of the rules. They are part of the method, so no setting changes them, and the package
// does not export them.

/** Units each of two versions needs before a difference counts; not a setting. */
export const MIN_UNITS = 50;
/** Measure `share`: expected hits (or misses, if fewer) each version needs; not a setting. */
export const MIN_SHARE_HITS = 15;
/** Measure `amount`: values other than zero each version needs; not a setting. */
export const MIN_AMOUNT_HITS = 100;
/** Sample size at which the confidence bound of the lead is tightest (the `500` in `r²`); not a setting. */
export const BOUND_UNITS = 500;
/** Error allowed for naming a challenger worse or ahead by the winner goal, before dividing by the challengers; not a setting. */
export const WINNER_ERROR = 0.025;
/** Error allowed for a guard goal, and for the winner goal while watching; not a setting. */
export const HALVED_ERROR = 0.0125;
/** Chance below which the counts of a stage mean a broken split; not a setting. */
export const SPLIT_ERROR = 0.0001;
/** Chance below which the refusals of a version are no accident; not a setting. */
export const TOUCH_ERROR = 0.001;
/** Days a winner in use is watched; not a setting. */
export const WATCH_DAYS = 14;
/** Days a winner waits for staff before the test ends as declined; not a setting. */
export const WAIT_DAYS = 30;
/** Milliseconds (10 seconds) that what was read may differ from now before it is stale; not a setting. */
export const MAX_READ_AGE_MS = 10_000;
/** Refusals a version needs at least before they count as a touch; not a setting. */
export const MIN_REFUSALS = 3;
/** How many times as often as `a` a version must be refused before that counts as a touch; not a setting. */
export const REFUSAL_RATIO = 3;
/** Days above which a forecast gives no figure; not a setting. */
export const MAX_FORECAST_DAYS = 3650;
