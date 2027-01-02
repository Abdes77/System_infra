// Staff tasks (track T12H): how a staff request has work done in a tenant's data without opening its
// database. `runStaffTask` asks, `runStaffTasks` does, `kinds.ts` is the closed list of what can be done.
import './kinds/index.ts';

export { contractError, failedInPass, reportedByRunner } from './errors.ts';
export {
  registerStaffTaskKind,
  type StaffTaskAnswer,
  type StaffTaskContext,
  type StaffTaskKind,
  staffTaskKinds,
} from './kinds.ts';
export { startStaffTaskLoop } from './loop.ts';
export {
  answerOfStaffTask,
  backgroundRuns,
  needBackground,
  repeatedStaffTask,
  runStaffTask,
  STAFF_TASK_HEADER,
  type StaffTaskQuestion,
  seenWithin,
  startStaffTask,
} from './request.ts';
export {
  runStaffTasks,
  type StaffTasksOptions,
  type StaffTasksSummary,
  staffTasksDidWork,
} from './runner.ts';
export {
  ONLY_STAFF_TASKS,
  passByCall,
  passesEnded,
  passHere,
  startPass,
  startPassesBy,
} from './start.ts';
export { endOverdueTasks } from './store.ts';
