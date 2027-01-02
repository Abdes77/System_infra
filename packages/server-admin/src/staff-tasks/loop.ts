// The loops of the staff worker over what requests wait for (track T12H): one over the staff tasks, one over the
// due steps of restore runs, one over the one-off upgrades, and one over the exports and deletions staff asked for
// (`asked.ts`), whose slices may take long and hold up none of the others. They hang on no other loop, as that of the looks: requests wait for them, whatever FLEET_TICKS and LIFECYCLE_TICKS say.
import { startFleetTicks, type TickLoop } from '../fleet/tick.ts';
import {
  runOperations,
  runRestoreSteps,
  runStaffTasks,
  runUpgrades,
  STAFF_TASKS_BUDGET_MS,
  STAFF_TASKS_EVERY_MS,
} from './runner.ts';

/** Takes what waits about once a second; `stop()` waits for the running passes. */
export function startStaffTaskLoop(options: { everyMs?: number } = {}): TickLoop {
  const every = {
    everyMs: options.everyMs ?? STAFF_TASKS_EVERY_MS,
    budgetMs: STAFF_TASKS_BUDGET_MS,
  };
  const loops = [
    // The worker looks at its databases in a loop of its own (`startDatabaseLooks`).
    startFleetTicks({
      ...every,
      tick: ({ budgetMs }) => runStaffTasks({ budgetMs, asked: false }),
    }),
    startFleetTicks({ ...every, tick: runRestoreSteps }),
    startFleetTicks({ ...every, tick: runUpgrades }),
    startFleetTicks({ ...every, tick: runOperations }),
  ];
  return {
    stop: async () => {
      await Promise.all(loops.map((loop) => loop.stop()));
    },
  };
}
