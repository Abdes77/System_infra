// @erp/jobs: background work behind a small interface (docs/design/part-02.md section 10).
// Imports `@erp/db` only.

export {
  ACCOUNT_WAIT_SECONDS,
  type AccountState,
  accountDecision,
  accountOpen,
  DEFAULT_JOB_ACCOUNT,
  goesOn,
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
  servesNoteFresh,
} from './drain.ts';
export { cancelJob, enqueueJob, jobEvent } from './enqueue.ts';
export { FAILED_HOOK_MS, type FailedJob, runFailedHook } from './failed.ts';
export {
  answersWithin,
  BEAT_MS,
  DISPATCH_EVERY_MS,
  parseServesNote,
  type ServesNote,
  type ServingKind,
  servesCursor,
} from './lane.ts';
export {
  type RebuildOptions,
  type RebuildResult,
  type RebuildTopics,
  rebuildPointers,
} from './rebuild.ts';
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
  type ScheduleAmong,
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
  wakingSchedules,
} from './schedules.ts';
export {
  ASK_AGAIN_MS,
  type Asleep,
  databaseAsleep,
  decideSleep,
  IDLE_AFTER_MS,
  isAsleep,
  MAX_SLEEP_MS,
  type MayWaitTimes,
  MIN_SLEEP_MS,
  mayAsk,
  mayWaitDue,
  parseDrainWatch,
  parseSleepNote,
  parseSleepSwitch,
  readSleepNote,
  readSleepSwitch,
  SLEEP_SWITCH_CURSOR,
  type SleepDecision,
  type SleepNote,
  type SleepReason,
  type SleepSwitch,
  sleepAllowed,
  sleepCursor,
  sleepsNow,
  type Touch,
  wakeReason,
  writeSleepNote,
} from './sleep.ts';
export {
  DATABASES_EVERY_MS,
  reportStray,
  STOP_GRACE_MS,
  type StartWorkerOptions,
  startWorker,
  stopOnSignal,
  TOUCH_POLL_MS,
  type WorkerHandle,
} from './worker.ts';
