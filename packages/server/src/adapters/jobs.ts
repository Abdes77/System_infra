// Background jobs: a job is an outbox row with topic `job.<name>`, written in the caller's
// commitChange transaction and delivered by the queue (`@erp/jobs`).
export { enqueueJob } from '@erp/jobs';
