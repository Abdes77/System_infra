// @erp/jobs: background work behind a small interface (docs/design/part-02.md section 10).
// Imports `@erp/db` only.

export {
  ACCOUNT_WAIT_SECONDS,
  type AccountState,
  accountDecision,
  accountOpen,
  DEFAULT_JOB_ACCOUNT,
  JOB_ACCOUNTS,
  type JobAccount,
  jobFeatures,
} from './account.ts';
export { type ConsumeDeadOptions, consumeDead } from './dead.ts';
export {
  buildsOverlap,
  DISPATCH_MAX_TRIES,
  type DispatchCounts,
  type DispatchOptions,
  dispatchOnce,
  LIVE_BUILD_SECONDS,
} from './dispatch.ts';
export {
  DRAIN_LIVE_SECONDS,
  DRAIN_MIN_START_MS,
  type DrainOptions,
  type DrainResult,
  drainOnce,
} from './drain.ts';
export { cancelJob, enqueueJob, jobEvent } from './enqueue.ts';
export { FAILED_HOOK_MS, type FailedJob, runFailedHook } from './failed.ts';
export { type RebuildOptions, type RebuildResult, rebuildPointers } from './rebuild.ts';
export {
  accountOf,
  configureJobs,
  defineJob,
  defineSchedule,
  type FailedContext,
  type JobContext,
  type JobDef,
  type JobResult,
  jobByName,
  namedAccountOf,
  nameJobAccounts,
  nameJobDropped,
  onEvent,
  type QueueName,
  registeredJobs,
  registeredSchedules,
  registerOutboxHandlers,
  type ScheduleDef,
  scrubMessage,
  subscribersOf,
} from './registry.ts';
export {
  type JobErrorReporter,
  reportableError,
  settleReports,
  throttledReport,
} from './report.ts';
export { RUN_LIMIT_MS, type RunJobOptions, type RunOutcome, runJob } from './run.ts';
export {
  runSchedules,
  SCHEDULE_EVERY_MS,
  type ScheduleCounts,
  type ScheduleOptions,
  syncSchedules,
} from './schedules.ts';
export {
  BEAT_MS,
  DISPATCH_EVERY_MS,
  reportStray,
  STOP_GRACE_MS,
  type StartWorkerOptions,
  startWorker,
  stopOnSignal,
  type WorkerHandle,
} from './worker.ts';
