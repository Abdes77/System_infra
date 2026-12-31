/** An outbox row with this many attempts failed for good (`failEvent` of `@erp/db`). */
export const FAILED_ATTEMPTS = 10;
/** The condition of an event `o` of the outbox that will still run a job; `$2` is the job's topic. */
export const OPEN_JOB_EVENT = `o.topic = $2 and o.processed_at is null and o.attempts < ${FAILED_ATTEMPTS}`;
