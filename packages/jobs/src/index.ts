// @erp/jobs: background work behind a small interface (docs/design/part-02.md section 10).
// Imports `@erp/db` only; the runner and the dispatcher are added beside the registry.

export { cancelJob, enqueueJob, jobEvent } from './enqueue.ts';
export {
  configureJobs,
  defineJob,
  defineSchedule,
  type JobContext,
  type JobDef,
  type JobResult,
  jobByName,
  onEvent,
  type QueueName,
  registeredJobs,
  registeredSchedules,
  registerOutboxHandlers,
  type ScheduleDef,
  scrubMessage,
  subscribersOf,
} from './registry.ts';
