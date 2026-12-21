// The slice of bulk work (docs/design/part-06.md 2.11 and 4.2, "Jobs"): a job on the `bulk` queue
// does at most `BULK_BATCH_ROWS` rows, for at most `SLICE_MS` milliseconds, in one run, stores its
// cursor and returns `{ again: { afterSeconds: 0 } }` until the work is done. So one run stays far
// inside the runner's limit of 20 seconds, a crash loses at most one slice of progress, and the
// queue's one run per tenant at a time lets other tenants' work in between. The job
// `records.import` (`../jobs/records-import.ts`) is the first to use them.

/** The most rows one run of a bulk job handles. */
export const BULK_BATCH_ROWS = 1000;

/** The time one run of a bulk job works before it continues with `again`, in milliseconds. */
export const SLICE_MS = 4000;
