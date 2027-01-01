// `pnpm worker:staff`: the staff worker (docs/design/part-02.md sections 2.7 and 4, "Processes").
// It runs the jobs of queue `staff` and writes its heartbeat every 10 seconds. The platform it opens as
// the admin role, and each tenant database by its reach (T12H, docs/contracts/tenancy.md §1.7);
// it does not dispatch (the client worker sends `staff.*` jobs to its queue). After it started it
// runs the fleet tick every 30 seconds (part 11, 2.9), in a second loop the rollout tick every
// 30 seconds (part 11, 2.23) and in a third the playbook runner (part 37, M9; without an AI model
// it says so and the worker goes on), all three unless FLEET_TICKS=off, and in a fourth loop the
// lifecycle tick (part 11, 2.9: deletions, exports, hourly parts) and after it the hourly look at the
// dated parts (part 11, 4.1) every 30 seconds, unless LIFECYCLE_TICKS=off. A fifth loop looks at every
// tenant database once a minute, whatever those two say, and logs as which role this host reaches each
// and why (T12HS04b), and a sixth takes the staff tasks that requests wait for, about once a second,
// whatever those two say (T12HS07a). Start it with
// `node --import tsx`. It refuses to start, with one line on stderr and exit code 1, under a
// database role that could see across tenants, or that still holds a right in a database whose rights
// `erp_ops` holds, or without the queue's connection URL. An `erp_ops` that is not safe is one line
// and refuses nothing.
import {
  assertSafeDbRole,
  setDbRole,
  setTransactionLimitMs,
  tellUnsafeOps,
  UnsafeDbRoleError,
} from '@erp/db';
import { assertDispatchConfigured } from '@erp/db/queue';
import { startWorker, stopOnSignal } from '@erp/jobs';
import {
  LIFECYCLE_WORKER_BUDGET_MS,
  LIFECYCLE_WORKER_EVERY_MS,
  ROLLOUT_WORKER_BUDGET_MS,
  ROLLOUT_WORKER_EVERY_MS,
  registerStaffJobs,
  runLifecycleWorkerTick,
  runRolloutTick,
  startDatabaseLooks,
  startFleetTicks,
  startPlaybookRunner,
  startStaffTaskLoop,
  withFleetTicks,
} from '@erp/server-admin';

setTransactionLimitMs(30000); // a worker's transaction limit (design part-02 2.10)
// Calls that name no role connect as the admin role, but for the tenants of a tick or a staff job.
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
void tellUnsafeOps();

registerStaffJobs();
const worker = await startWorker({
  role: 'admin',
  tenantRole: 'reach',
  kind: 'staff',
  queues: ['staff'],
  dispatch: false,
  build: process.env.BUILD_ID?.trim() || null,
});
// Read once at start: `off` keeps this process from running fleet, rollout and playbook work.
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
        startPlaybookRunner(),
      ];
// Read once at start: `off` keeps this process from running lifecycle work.
const lifecycleLoop =
  process.env.LIFECYCLE_TICKS?.trim().toLowerCase() === 'off'
    ? null
    : startFleetTicks({
        tick: (options) => runLifecycleWorkerTick(options),
        everyMs: LIFECYCLE_WORKER_EVERY_MS,
        budgetMs: LIFECYCLE_WORKER_BUDGET_MS,
      });
// One combined handle: the worker stops claiming at once and every loop stops beside it.
stopOnSignal(
  withFleetTicks(worker, [
    ...(ticks ?? []),
    lifecycleLoop,
    startDatabaseLooks(),
    startStaffTaskLoop(),
  ]),
);
