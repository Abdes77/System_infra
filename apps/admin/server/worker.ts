// `pnpm worker:staff`: the staff worker (docs/design/part-02.md sections 2.7 and 4, "Processes").
// It runs the jobs of queue `staff` as the admin role and writes its heartbeat every 10 seconds;
// it does not dispatch (the client worker sends `staff.*` jobs to its queue). After it started it
// runs the fleet tick every 30 seconds (part 11, 2.9), in a second loop the rollout tick every
// 30 seconds (part 11, 2.23), in a third the runner of the proposals (part 43: it asks the AI what to
// test next; without an AI model it asks nothing) and in a fourth the playbook runner (part 37, M9;
// without an AI model it says so and the worker goes on), all four unless FLEET_TICKS=off, and in a
// fifth loop the lifecycle tick (part 11, 2.9: deletions, exports, hourly parts) every 30 seconds,
// unless LIFECYCLE_TICKS=off. Start it with
// `node --import tsx`. It refuses to start, with one line on stderr and exit code 1, under a
// database role that could see across tenants or without the queue's connection URL.
import { assertSafeDbRole, setDbRole, setTransactionLimitMs, UnsafeDbRoleError } from '@erp/db';
import { assertDispatchConfigured } from '@erp/db/queue';
import { startWorker, stopOnSignal } from '@erp/jobs';
import {
  LIFECYCLE_WORKER_BUDGET_MS,
  LIFECYCLE_WORKER_EVERY_MS,
  ROLLOUT_WORKER_BUDGET_MS,
  ROLLOUT_WORKER_EVERY_MS,
  registerStaffJobs,
  runLifecycleTick,
  runRolloutTick,
  startFleetTicks,
  startPlaybookRunner,
  startProposalRunner,
  withFleetTicks,
} from '@erp/server-admin';

setTransactionLimitMs(30000); // a worker's transaction limit (design part-02 2.10)
// Calls that name no role connect as the admin role.
setDbRole('admin');
try {
  await assertSafeDbRole('admin');
  assertDispatchConfigured();
} catch (error) {
  const reason =
    error instanceof UnsafeDbRoleError
      ? `unsafe database role (${error.reason})`
      : error instanceof Error
        ? error.message
        : String(error);
  console.error(`staff worker refuses to start: ${reason}`);
  process.exit(1);
}

registerStaffJobs();
const worker = await startWorker({
  role: 'admin',
  kind: 'staff',
  queues: ['staff'],
  dispatch: false,
  build: process.env.BUILD_ID?.trim() || null,
});
// Read once at start: `off` keeps this process from running fleet, rollout, proposal and playbook work.
const ticks =
  process.env.FLEET_TICKS?.trim().toLowerCase() === 'off'
    ? null
    : [
        startFleetTicks(),
        startFleetTicks({
          tick: (options) => runRolloutTick(options),
          everyMs: ROLLOUT_WORKER_EVERY_MS,
          budgetMs: ROLLOUT_WORKER_BUDGET_MS,
        }),
        startProposalRunner(),
        startPlaybookRunner(),
      ];
// Read once at start: `off` keeps this process from running lifecycle work.
const lifecycleLoop =
  process.env.LIFECYCLE_TICKS?.trim().toLowerCase() === 'off'
    ? null
    : startFleetTicks({
        tick: (options) => runLifecycleTick(options),
        everyMs: LIFECYCLE_WORKER_EVERY_MS,
        budgetMs: LIFECYCLE_WORKER_BUDGET_MS,
      });
// One combined handle: the worker stops claiming at once and every loop stops beside it.
stopOnSignal(withFleetTicks(worker, [...(ticks ?? []), lifecycleLoop]));
