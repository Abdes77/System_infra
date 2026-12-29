// The limits and timings of stored totals (docs/design/part-32.md, 2.16). Browser-safe.

/** A record type is planned for stored totals from this many records on. */
export const TOTALS_PLAN_FROM = 40000;
/** At most this many dimensions per rollup (columns `k1` to `k4`). */
export const TOTALS_MAX_DIMS = 4;
/** At most this many measured fields per rollup. */
export const TOTALS_MAX_MEASURES = 10;
/** At most this many rollups per record type. */
export const TOTALS_ROLLUPS_PER_TYPE = 8;
/** At most this many rollups per tenant. */
export const TOTALS_ROLLUPS_PER_TENANT = 24;
/** A rollup older than this is behind: the live path answers. */
export const TOTALS_MAX_AGE_SECONDS = 120;
/** The pause of the upkeep loop when no work is left. */
export const TOTALS_SYNC_SECONDS = 15;
/** Records read per backfill batch of the loop. */
export const TOTALS_BATCH = 1000;
/** A rollup must save at least one row per this many members, else it is switched off. */
export const TOTALS_MIN_SAVING = 4;
/** A planned rollup unneeded this long is switched off (reason `unused`). */
export const TOTALS_UNUSED_DAYS = 7;
/** A rollup not synced for this many days is rebuilt (the change log keeps 14). */
export const TOTALS_REBUILD_AFTER_DAYS = 12;
/** Records compared per run of the daily check. */
export const TOTALS_CHECK_RECORDS = 2000;
