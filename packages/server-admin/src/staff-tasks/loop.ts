// The loop of the staff worker over the staff tasks (track T12H). It hangs on no other loop, as that of
// the looks: requests wait for it, whatever FLEET_TICKS and LIFECYCLE_TICKS say.
import { startFleetTicks, type TickLoop } from '../fleet/tick.ts';
import { runStaffTasks, STAFF_TASKS_BUDGET_MS, STAFF_TASKS_EVERY_MS } from './runner.ts';

/** Takes the tasks that wait about once a second; `stop()` waits for a running pass. */
export const startStaffTaskLoop = (options: { everyMs?: number } = {}): TickLoop =>
  startFleetTicks({
    // The worker looks at its databases in a loop of its own (`startDatabaseLooks`).
    tick: ({ budgetMs }) => runStaffTasks({ budgetMs }),
    everyMs: options.everyMs ?? STAFF_TASKS_EVERY_MS,
    budgetMs: STAFF_TASKS_BUDGET_MS,
  });
