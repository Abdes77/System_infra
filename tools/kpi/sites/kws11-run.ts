// KWS11 (./kws11.mjs): shares the work of one child among its lanes, each with websites of its own.
import { withConn } from '../../../packages/db/src/testing.ts';
import type { Task } from './kws11-child.ts';
import { watchStatements } from './kws11-hold.ts';
import { order } from './kws11-orders.ts';
import { historyOf } from './kws11-plan.ts';
import { pairs, races } from './kws11-races.ts';
import type { Tally } from './kws11-tally.ts';
import { MARKS, visit } from './kws11-visits.ts';
import { COUNTRIES, closeWorld, newApp, openLane, readLogs } from './kws11-world.ts';

export async function run(task: Task, script: string, tally: Tally): Promise<void> {
  watchStatements();
  const app = newApp(script);
  const waiting = pairs().filter(
    ([one, two]) => task.only === null || task.only.includes(`${one} / ${two}`),
  );
  const lanes = Array.from({ length: task.lanes }, (_, lane) =>
    openLane(async (here) => {
      if (task.part === 'races') {
        await withConn('migrator', 'tenant', (watcher) =>
          races(here, watcher, tally, () => waiting.shift()),
        );
      } else {
        for (let n = task.from + lane; n < task.to; n += task.lanes) {
          if (task.part === 'orders') {
            await order(here, app, tally, task.seed, n, COUNTRIES, task.only ?? undefined);
          } else await visit(here, app, tally, historyOf(task.seed, n, COUNTRIES));
        }
      }
      await readLogs(here, tally, MARKS);
    }),
  );
  try {
    await Promise.all(lanes);
  } finally {
    await Promise.allSettled(lanes);
    await closeWorld();
  }
}
